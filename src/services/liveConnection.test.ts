import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { GeminiLiveAudioClient } from './geminiLiveAudio';

function session(t: TestContext) {
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const sockets: Socket[]=[];
  let processors=0, stopped=0, closed=0, token=0;
  const states:string[]=[];
  const track={stop:()=>stopped++,label:'Test'};
  const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
  const node=()=>({connect(){},disconnect(){}});
  class Audio {
    sampleRate=16000;
    state='running';
    createMediaStreamSource=node;
    createScriptProcessor(){processors++;return node()}
    createGain(){return {...node(),gain:{value:0}}}
    async close(){}
  }
  class Socket {
    static OPEN=1;
    readyState=1;
    frames:Record<string,unknown>[]=[];
    onopen?:()=>void;
    onmessage?:(event:{data:string})=>void;
    onclose?:(event:{code:number})=>void;
    constructor(){sockets.push(this)}
    send(data:string){this.frames.push(JSON.parse(data))}
    close(){this.readyState=3}
    disconnect(code:number){this.close();this.onclose?.({code})}
    receive(data:unknown){this.onmessage?.({data:JSON.stringify(data)})}
    connect(){this.onopen?.();this.receive({setupComplete:{}})}
  }
  for(const [name,value] of Object.entries({
    window:{AudioContext:Audio},WebSocket:Socket,navigator:{mediaDevices:{getUserMedia:async()=>stream}}
  })){
    const original=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>{
      if(original)Object.defineProperty(globalThis,name,original);
      else Reflect.deleteProperty(globalThis,name);
    });
  }
  const client=new GeminiLiveAudioClient({
    voiceGender:'female', onStateChange:state=>states.push(state), onClose:()=>closed++,
  },async()=> 'test-'+ ++token);
  const advance=async(ms:number)=>{t.mock.timers.tick(ms);await Promise.resolve();await Promise.resolve()};
  return {client,sockets,states,advance,counts:()=>[processors,stopped,closed]};
}

test('voice stays open after multiple turns, reconnects once with a fresh token and reuses one mic',async t=>{
  const {client,sockets,advance,counts,states}=session(t);
  await client.start();
  const first=sockets[0];
  first.connect();
  for(let i=0;i<6;i++){
    first.receive({serverContent:{turnComplete:true}});
    await advance(8000);
  }
  assert.equal(sockets.length,1);
  assert.equal(states.at(-1),'listening');
  first.disconnect(1000);
  await advance(751);
  assert.equal(sockets.length,2);
  const next=sockets[1];
  next.connect();
  assert.deepEqual(next.frames,[{type:'auth',token:'test-2'}]);
  first.disconnect(1006);
  await advance(2000);
  assert.equal(sockets.length,2);
  assert.deepEqual(counts(),[1,0,0]);
  next.disconnect(1006);
  client.stop();
  await advance(60000);
  assert.equal(sockets.length,2);
  assert.deepEqual(counts(),[1,1,1]);
});

test('voice never reconnects after an operator authorization failure',async t=>{
  const {client,sockets,advance,counts}=session(t);
  await client.start();
  sockets[0].disconnect(1008);
  await advance(60000);
  assert.equal(sockets.length,1);
  assert.deepEqual(counts(),[0,1,1]);
});

test('voice retries are bounded on a persistently unavailable network',async t=>{
  const {client,sockets,advance,counts}=session(t);
  await client.start();
  for(let i=0;i<5;i++){
    sockets[i].disconnect(1011);
    await advance(8000);
  }
  assert.equal(sockets.length,5);
  assert.deepEqual(counts(),[0,1,1]);
});
