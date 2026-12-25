// Run after the web build. Use an isolated Electron profile with all external network requests blocked.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
app.setPath('userData',fs.mkdtempSync(path.resolve('release','workspace-')));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_,done)=>done({cancel:true}));
  for(const [width,height] of [[1440,900],[390,844],[844,390],[320,640]]) {
    const win=new BrowserWindow({width,height,show:false,useContentSize:true,webPreferences:{sandbox:true,backgroundThrottling:false,offscreen:true}});
    const page=win.webContents;
    const wait=()=>new Promise(resolve=>setTimeout(resolve,350));
    const run=code=>page.executeJavaScript(code);
    const snap=async label=>{
      page.invalidate();
      await wait();
      const img=await page.capturePage({x:0,y:0,width,height});
      fs.writeFileSync(path.resolve('release','workspace-'+label+'-'+width+'.png'),img.toPNG());
    };
    await win.loadFile(path.resolve('dist/index.html'));
    await new Promise(resolve=>setTimeout(resolve,1900));
    const click=async selector=>{
      await run('document.querySelector('+JSON.stringify(selector)+').click()');
      await wait();
    };
    // Test the viewport fallback without resizing the hidden Electron window.
    await run("void Object.defineProperty(document,'fullscreenEnabled',{value:false, configurable:true})");
    if(width>=1024) {
      await click('[aria-label="Collapse sidebar"]');
      assert.equal(await run("document.querySelector('.app-rail').dataset.slim"),'true');
      assert.ok(await run("document.querySelector('.rail-brand img').naturalWidth>0"));
      await snap('compact');
      await click('[aria-label="Expand sidebar"]');
      await click('[aria-label="Quick commands"]');
      await click('[aria-label="AI models"]');
      assert.equal(await run('document.querySelectorAll(".rail-options").length'),1);
      await run("document.querySelector('main').dispatchEvent(new Event('pointerdown',{bubbles:true}))");
      await wait();
      assert.equal(await run("document.querySelector('.app-rail').dataset.slim"),'true');
      assert.equal(await run('document.querySelectorAll(".rail-options").length'),0);
      await click('[aria-label="Quick commands"]');
      await click('.app-rail [aria-label="Command Center"]');
      assert.equal(await run("document.querySelector('.app-rail').dataset.slim"),'true');
      await click('[aria-label="Expand sidebar"]');
    } else {
      await click('[aria-label="Open navigation menu"]');
      await snap('drawer');
      await click('[aria-label="Quick commands"]');
      await click('.rail-close');
      await click('[aria-label="Open navigation menu"]');
      assert.equal(await run("document.querySelectorAll('.rail-options').length"),0);
      await click('.app-rail [aria-label="Command Center"]');
      assert.equal(await run("document.querySelector('.app-rail').dataset.open"),'false');
    }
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
    await click('.hero-avatar');
    if(width===1440) {
      await click('.stage-talk');
      assert.ok(await run("!!document.querySelector('[aria-label=\"Operator sign in\"]')"));
      await click('[aria-label="Operator sign in"] button');
    }
    for(const label of ['Bloom','Atlas','Pulse']) {
      await click('.avatar-stage [data-name='+label+']');
      assert.equal(await run('document.querySelector(".avatar-stage .voice-orb .miki-avatar").dataset.art'), label);
      assert.equal(await run('document.querySelector(".rail-profile .miki-avatar").dataset.art'), label);
      const clipped=await run(`[...document.querySelectorAll('.avatar-stage button')].some(button=>{
        const r=button.getBoundingClientRect();
        return r.left<0 || r.top<0 || r.right>innerWidth || r.bottom>innerHeight;
      })`);
      assert.equal(clipped,false);
      await snap(label+'-full');
    }
    await click('.stage-actions button');
    assert.ok(await run("!!document.querySelector('.agent-sheet')"));
    await click('.agent-sheet button');
    await click('.stage-controls button');
    assert.equal(await run("document.querySelector('.avatar-stage').dataset.still"),'true');
    await run(width<1024?'history.back()':'window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
    await wait();
    assert.equal(await run("!!document.querySelector('.avatar-stage')"),false);
    await run('document.querySelector(".work-shortcuts button").click()');
    await wait();
    await snap('studio');
    assert.equal(await run('document.querySelectorAll(".miki-motion button").length'),3);
    await run('document.querySelector(".miki-motion button:last-of-type").click()');
    await wait();
    assert.equal(await run('document.querySelector(".miki-motion [aria-pressed=true]").innerText'),'Lip Sync');
    await click('button[aria-label="Open studio avatar fullscreen"]');
    await click('.stage-exit');
    assert.ok(await run("!!document.querySelector('.miki-motion')"));
    if(width===1440) {
      await click('.app-rail [aria-label="AI Core"]');
      await click('section button[aria-pressed=false]');
      assert.equal(await run("document.querySelector('.inline-avatar .miki-avatar').dataset.voice"),'listening');
      assert.equal(await run("document.querySelector('.rail-profile .miki-avatar').dataset.voice"),'idle');
      await click('.inline-avatar button[aria-label="Open fullscreen avatar"]');
      assert.equal(await run("document.querySelector('.avatar-stage .voice-orb .miki-avatar').dataset.voice"),'idle');
      await click('.stage-exit');
      // Exercise the browser's fullscreen API separately from the overlay fallback.
      await run('delete document.fullscreenEnabled');
      if (await run('document.fullscreenEnabled')) {
        await page.executeJavaScript("document.querySelector('.rail-profile button').click()",true);
        await wait();
        assert.ok(await run('document.fullscreenElement===document.documentElement'));
        await run('document.exitFullscreen()');
        await wait();
        assert.equal(await run("!!document.querySelector('.avatar-stage')"),false);
        console.log('Native fullscreen exit OK');
      }
    }
    console.log(width,'avatar controls OK');
    win.destroy();
  }
  app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
app.on('window-all-closed',()=>{});
