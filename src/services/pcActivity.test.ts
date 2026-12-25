import test from 'node:test';
import assert from 'node:assert/strict';
import { isPcActivityQuery, pcActivity, pcActivityReply } from './pcActivity';
import { DEFAULT_VIDEO_SPEC, type VideoRenderJob } from './videoStudio';
import { pcVideoPayload, readPcVideo } from './pcVideo';
import { classifyDeviceCommandRisk } from './approvalGate';

test('recognises questions about active tasks in Bangla, Banglish and English',()=>{
  for (const q of ['পিসিতে কী কী কাজ চলছে?', 'amar pc te ki kaj choltese', 'which apps are running on my PC?',
      'কম্পিউটারে কী কী অ্যাপ খোলা আছে', 'pc te ki ki kaj cholche']) assert.ok(isPcActivityQuery(q),q);
  for (const q of ['close running apps','open chrome on my pc?', 'what is a PC?', 'ভিডিও বানাও']) assert.ok(!isPcActivityQuery(q),q);
});

const now=Date.now();
const input={locked:false,update:'downloading',percent:48,tasks:[{id:'chat-private'}],
  video:{status:'preparing',stage:'Ollama private topic',progress:5,outputPath:'private'} as VideoRenderJob,
  windows:[{ProcessName:'Code',MainWindowTitle:'private'},{ProcessName:'Code'},{ProcessName:'C:/private'}]};
const activity=pcActivity(input);
const heartbeat={deviceId:'home' as const,platform:'desktop-electron',lastSeenAt:new Date(now-15000).toISOString(),
  telemetry:{activity,cpuPercent:40,ramPercent:60}};

test('only fresh activity for the chosen device is reported, with no prompts, titles or paths',()=>{
  assert.doesNotMatch(JSON.stringify(activity),/private/);
  assert.deepEqual(activity.apps,['Code']);
  const reply=pcActivityReply('home',heartbeat,now);
  for (const pattern of [/Ollama/,/5%/,/Code/,/CPU 40%/,/48%/]) assert.match(reply,pattern);
  assert.doesNotMatch(pcActivityReply('office',heartbeat,now),/Ollama|Code/);
  assert.doesNotMatch(pcActivityReply('home',heartbeat,now+60000),/Ollama|Code/);
  const locked=pcActivity({...input,locked:true});
  assert.deepEqual(locked,{locked:true});
  assert.match(pcActivityReply('home',{...heartbeat,telemetry:{activity:locked}},now),/PIN/);
});

test('PC video requests need approval and cannot set PC files, owner voices or arbitrary durations',()=>{
  const payload=pcVideoPayload({...DEFAULT_VIDEO_SPEC,topic:'Sunrise',durationSec:30});
  assert.equal(classifyDeviceCommandRisk('start_pc_video',payload),'medium');
  const spec=readPcVideo({...payload,voiceEngine:'local-cloned',sourcePath:'private',outputPath:'private'});
  assert.equal(spec.topic,'Sunrise');
  assert.equal(spec.voiceEngine,'cloud-tts');
  assert.doesNotMatch(JSON.stringify(spec),/private/);
  for(const durationSec of [0,901,NaN,1.5,'30']) assert.throws(()=>readPcVideo({...payload,durationSec}));
  assert.throws(()=>readPcVideo({...payload,motionMode:'foo'}));
  assert.throws(()=>pcVideoPayload({...spec,voiceEngine:'local-cloned'}));
});
