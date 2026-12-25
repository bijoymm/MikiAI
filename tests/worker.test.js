import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../miki-cloud-fallback.js';

const env = {
  SUPABASE_URL: 'https://auth.example.test', SUPABASE_ANON_KEY: 'public-test',
  MIKI_OPERATOR_ID: 'owner', MIKI_BRIDGE_TOKEN: 'registration-test', GEMINI_API_KEY: 'fake',
};
const request = (path, token, body) => new Request('https://worker.example.test' + path, {
  method: body ? 'POST' : 'GET', headers: token ? { Authorization: 'Bearer ' + token } : {},
  body: body && JSON.stringify(body),
});

test('Live voice authenticates before setup and only forwards session frames after setup', async t => {
  class Socket {
    listeners = {};
    sent = [];
    readyState = 1;
    accept() {}
    addEventListener(type, handler) { this.listeners[type] = handler; }
    send(value) { this.sent.push(JSON.parse(value)); }
    receive(frame) { return this.listeners.message({ data: JSON.stringify(frame) }); }
    close() { this.readyState = 3; }
  }
  const browser = new Socket();
  const upstream = new Socket();
  const original = globalThis.Response;
  globalThis.WebSocketPair = class { constructor() { return [new Socket(), browser]; } };
  globalThis.Response = class { constructor(_, init) { this.status = init.status; } };
  t.after(() => {
    delete globalThis.WebSocketPair;
    globalThis.Response = original;
    browser.listeners.close?.();
  });
  t.mock.timers.enable({apis:['setTimeout']});
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url).includes('/auth/v1/user')) return original.json({ id: 'owner' });
    assert.equal(init.headers['x-goog-api-key'], env.GEMINI_API_KEY);
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(init.redirect, 'manual');
    return { status: 101, webSocket: upstream };
  });
  const req = new Request('https://worker.example.test/live?voice=Charon', { headers: { Upgrade: 'websocket' } });
  assert.equal((await worker.fetch(req, env)).status, 101);
  assert.equal(fetch.mock.callCount(), 0);
  await browser.receive({ type: 'auth', token: 'test-only' });
  assert.equal(upstream.sent.length, 1);
  const { setup } = upstream.sent[0];
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Charon');
  assert.equal(setup.tools[0].functionDeclarations[0].name, 'run_agent');
  upstream.receive({ setupComplete: {} });
  t.mock.timers.tick(25000);
  assert.equal(upstream.readyState,1);
  assert.equal(fetch.mock.calls[1].arguments[1].signal.aborted,false);
  assert.deepEqual(browser.sent, [{ setupComplete: {} }]);
  const input = { realtimeInput: { text: 'hello' } };
  await browser.receive(input);
  assert.deepEqual(upstream.sent[1], input);
  await browser.receive({ setup: {} });
  assert.equal(browser.readyState, 3);
  assert.equal(upstream.readyState, 3);
});

test('registry fails closed, keeps Home and Office separate and requires authenticated reads', async t => {
  const kv = new Map();
  const config = { ...env, MIKI_KV: { get: key => kv.get(key), put: (key, url) => kv.set(key, url) } };
  const send = (device, url, token = env.MIKI_BRIDGE_TOKEN) =>
    worker.fetch(request('/register-pc', token, { device, url }), config);
  assert.equal((await send('home', 'wss://home.trycloudflare.com', 'invalid')).status, 403);
  assert.equal((await send('home', 'wss://untrusted.example.test')).status, 400);
  for (const device of ['home', 'office']) {
    assert.equal((await send(device, 'wss://' + device + '.trycloudflare.com')).status, 200);
  }
  assert.equal((await worker.fetch(request('/pc-urls'), config)).status, 401);
  t.mock.method(globalThis, 'fetch', async (_, init) =>
    Response.json({ id: init.headers.Authorization === 'Bearer valid' ? 'owner' : 'other' }));
  assert.equal((await worker.fetch(request('/pc-urls', 'other'), config)).status, 401);
  const res = await worker.fetch(request('/pc-urls', 'valid'), config);
  assert.deepEqual(await res.json(), {
    ok: true, home: 'wss://home.trycloudflare.com', office: 'wss://office.trycloudflare.com',
  });
});

test('chat checks the operator before Gemini, and returns actual model and reply', async t => {
  const post = token => worker.fetch(request('/', token, { prompt: 'test' }), env);
  assert.equal((await post()).status, 401);
  assert.equal((await worker.fetch(request('/live'), env)).status, 426);
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (String(url) === env.SUPABASE_URL + '/auth/v1/user') return Response.json({ id: 'owner' });
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(JSON.parse(init.body).store, false);
    return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Ready' }] }] });
  });
  const data = await (await post('valid')).json();
  assert.equal(data.reply, 'Ready');
  assert.equal(data.providerUsed, data.model);
});

test('operator verification allows only the configured Supabase subject', async t => {
  const check = token => worker.fetch(request('/operator',token), env);
  assert.equal((await check()).status,401);
  t.mock.method(globalThis,'fetch',async (url,init) => {
    assert.equal(String(url),env.SUPABASE_URL+'/auth/v1/user');
    assert.equal(init.headers.apikey, env.SUPABASE_ANON_KEY);
    assert.equal(init.redirect, 'manual');
    return Response.json({id:init.headers.Authorization === 'Bearer ok' ? 'owner' : 'guest'});
  });
  assert.equal((await check('guest')).status,401);
  assert.deepEqual(await (await check('ok')).json(),{id:'owner'});
});

test('operator lookup refuses a redirect without sending credentials to another host', async t => {
  const lookup = t.mock.method(globalThis, 'fetch', async () =>
    Response.redirect('https://untrusted.example.test/user', 302));
  const response = await worker.fetch(request('/operator', 'test-only'), env);
  assert.equal(response.status, 401);
  assert.equal(lookup.mock.callCount(), 1);
  const [url, init] = lookup.mock.calls[0].arguments;
  assert.equal(String(url), env.SUPABASE_URL + '/auth/v1/user');
  assert.equal(init.redirect, 'manual');
});

test('Omni route requires a session, approval and 3–15 seconds, never forwards supplied raw audio',async t=>{
  let generated=0;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if (String(url).includes('/auth/v1/user')) return Response.json({id:'owner'});
    const body=JSON.parse(init.body);
    assert.equal(body.model,'gemini-omni-1.2-flash');
    assert.equal(body.response_format.duration,'8s');
    assert.equal(body.response_format.aspect_ratio,'9:16');
    assert.equal(init.body.includes('private-example'),false);
    assert.equal(body.store,false);
    generated++;
    return Response.json({steps:[{type:'model_output',content:[{type:'video',data:'mp4',mime_type:'video/mp4'}]}]});
  });
  const payload={imageBase64:'AAA',mimeType:'image/png',seconds:8,prompt:'Wave',dialogue:'Hello',portrait:true,
    approved:true,audioBase64:'private-example'};
  const send=extra=>worker.fetch(request('/video','valid',{...payload,...extra}),env);
  assert.equal((await worker.fetch(request('/video',null,payload),env)).status,401);
  assert.equal((await send({approved:false})).status,400);
  assert.equal((await send({seconds:16})).status,400);
  assert.equal((await (await send({})).json()).videoBase64,'mp4');
  assert.equal(generated,1);
});
