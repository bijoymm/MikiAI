// Run after the web build. Use an isolated Electron profile with all external network requests blocked.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.resolve('release','workspace-')));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_,done)=>done({cancel:true}));
  for(const [width,height] of [[1440,900],[390,844]]) {
    const win=new BrowserWindow({width,height,show:false,useContentSize:true,webPreferences:{sandbox:true,backgroundThrottling:false}});
    const page=win.webContents;
    const wait=()=>new Promise(resolve=>setTimeout(resolve,350));
    const run=code=>page.executeJavaScript(code);
    const snap=async label=>{
      await wait();
      const img=(await page.capturePage()).resize({width:Math.min(width,1060)});
      fs.writeFileSync(path.resolve('release','workspace-'+label+'-'+width+'.png'),img.toPNG());
    };
    await win.loadFile(path.resolve('dist/index.html'));
    await new Promise(resolve=>setTimeout(resolve,1900));
    for(const label of ['Bloom','Atlas','Pulse']){
      await run('document.querySelector("[data-name='+label+']").click()');
      await wait();
      const data=await run('({design:document.querySelector("[data-design]").dataset.design, saved:localStorage.getItem("miki.design"), overflow:document.body.scrollWidth-innerWidth})');
      console.log(width,label,JSON.stringify(data));
      assert.equal(data.design,label);
      assert.equal(data.saved,label);
      await snap(label);
      assert.ok(data.overflow<=1);
    }
    await run('document.querySelector(".work-shortcuts button").click()');
    await wait();
    await snap('studio');
    assert.equal(await run('document.querySelectorAll(".miki-motion button").length'),3);
    await run('document.querySelector(".miki-motion button:last-of-type").click()');
    await wait();
    assert.equal(await run('document.querySelector(".miki-motion [aria-pressed=true]").innerText'),'Lip Sync');
    win.destroy();
  }
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
app.on('window-all-closed',()=>{});
