const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const ffmpeg=require('@ffmpeg-installer/ffmpeg').path;
const {cinemaArgs}=require('../electron/cinema.cjs');

test('native dissolve keeps both transitions and all 90 frames',async t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'miki-dissolve-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const run=args=>execFileSync(ffmpeg,['-loglevel','error',...args]);
  const clips=['red','blue','green'].map((color,i)=>{
    const file=path.join(dir,i+'.mp4');
    run(['-f','lavfi','-i','color='+color+':s=64x36:d=1:r=30','-c:v','libx264',file]);
    return {bytes:fs.readFileSync(file),seconds:1,start:i*30,length:30,fade:i?8:0,playFrames:i===2?30:38};
  });
  const args=await cinemaArgs({clips},{width:64,height:36,fps:30,duration:3},async(_,n)=>path.join(dir,n));
  const rgb=run([...args,'-pix_fmt','rgb24','-f','rawvideo','-']);
  const frame=64*36*3;
  assert.equal(rgb.length,90*frame);
  const pixel=n=>rgb.subarray(n*frame,n*frame+3);
  assert.ok(pixel(29)[0]>240);
  assert.ok(pixel(34)[0]>100 && pixel(34)[2]>100);
  assert.ok(pixel(39)[2]>240);
  assert.ok(pixel(64)[1]>50 && pixel(64)[2]>100);
  assert.ok(pixel(89)[1]>115 && pixel(89)[2]<10);
});
