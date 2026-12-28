const { BrowserWindow, session } = require('electron');
const { randomUUID } = require('node:crypto');
const { getPage } = require('./liveWeb.cjs');

async function readInChromium(rawUrl) {
  const url = new URL(rawUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid public webpage URL.');
  const isolated = session.fromPartition('miki-web-' + randomUUID(), { cache: false });
  const cancel = new AbortController();
  let requests = 0;
  let timer;
  let window;
  const requestPage = async (request) => {
    if (request.method !== 'GET' || ++requests > 100) return new Response(null, { status: 403 });
    try {
      const requested = new URL(request.url);
      const page = await getPage(requested, cancel.signal);
      if (page.url.href !== requested.href) return Response.redirect(page.url.href);
      const headers = new Headers({ 'Content-Type': page.type.split(';')[0] + '; charset=utf-8' });
      for (const name of ['access-control-allow-origin', 'access-control-expose-headers', 'content-security-policy', 'x-content-type-options']) {
        if (typeof page.headers?.[name] === 'string') headers.set(name, page.headers[name]);
      }
      return new Response(page.raw, { headers });
    } catch {
      return new Response(null, { status: 502 });
    }
  };

  try {
    isolated.setPermissionCheckHandler(() => false);
    isolated.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    isolated.on('will-download', (event) => event.preventDefault());
    isolated.webRequest.onBeforeRequest((details, answer) => {
      answer({ cancel: !/^(https?:|data:|blob:)/i.test(details.url) });
    });
    isolated.protocol.handle('https', requestPage);
    isolated.protocol.handle('http', requestPage);
    window = new BrowserWindow({
      show: false,
      webPreferences: { session: isolated, sandbox: true, nodeIntegration: false, contextIsolation: true, offscreen: true },
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        cancel.abort();
        reject(new Error('Chromium page reading timed out.'));
      }, 15000);
    });
    const rendered = async () => {
      await window.loadURL(url.href);
      for (let attempt = 0; attempt < 6; attempt++) {
        const data = await window.webContents.executeJavaScript(
          "(() => { document.querySelectorAll('script,style,nav,footer,aside,[hidden]').forEach(el => el.remove()); const candidates = [...document.querySelectorAll('article,main,[role=main]')]; const article = candidates.sort((a,b) => (b.innerText || '').length - (a.innerText || '').length)[0]; return { title: document.title || location.hostname, url: location.href, text: ((article || document.body)?.innerText || '').trim() }; })()",
        );
        if (data.text.length >= 250 || attempt === 5) return data;
        await new Promise((resolve) => setTimeout(resolve, 600));
        if (cancel.signal.aborted) throw new Error('Chromium page reading timed out.');
      }
    };
    const data = await Promise.race([rendered(), timeout]);
    if (!data?.text || /^(?:access denied|just a moment|verify you are human)\b/i.test(data.title)) {
      throw new Error('Chromium could not extract public page text.');
    }
    return {
      ok: true,
      output: [data.title, data.url, '', data.text.slice(0, 250000)].join('\n'),
      data: { ...data, text: data.text.slice(0, 250000), truncated: data.text.length > 250000 },
    };
  } finally {
    clearTimeout(timer);
    cancel.abort();
    window?.destroy();
    isolated.protocol.unhandle('http');
    isolated.protocol.unhandle('https');
    await isolated.clearStorageData();
  }
}

module.exports = { readInChromium };
