'use strict';
const {chromium}=require('playwright'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  for(const [width,height] of [[320,640],[360,732],[412,870],[1280,850]]){
   const page=await browser.newPage({viewport:{width,height},locale:'ko-KR'});
   page.setDefaultTimeout(3200);
   const errors=[]; page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>{
    const u=new URL(route.request().url()),f=u.pathname.slice(1);
    if(u.hostname==='localhost'&&['app.js','index.html','style.css','mark.svg'].includes(f))return route.fulfill({path:path.join(__dirname,'../docs',f)});
    return route.abort()
   });
   await page.goto('http://localhost/index.html');
   await page.click('#manage');assert(!(await page.isVisible('#tossPanel')));await page.keyboard.press('Escape');
   await page.evaluate(()=>{
    mode='cloud';auth={device:false};syncTime='오후 2:10:00';
    const date=month+'-02';
    overview={schema:1,month,checked:date+' 14:10',accounts:[{label:'신한은행',amount:5321000},{label:'토스뱅크',amount:7012345}],payments:[],balances:{'토스뱅크':{amount:7012345,at:Date.now()-86400000}},clubExcluded:true};
    records=[{merchant:'가상 문구점',date,amount:1425600,kind:'지출',source:'신한카드',cat:'기타',created:1,id:'1'.repeat(32)},
     {merchant:'예시 입금',date,amount:3540000,kind:'수입',source:'기타',cat:'기타 수입',created:2,id:'2'.repeat(32)},
     {merchant:'이전 결제',date:move(-1)+'-01',amount:1550000,kind:'지출',source:'기타',cat:'기타',created:0,id:'3'.repeat(32)}];
    render();showVisual();
   });
   const visible=sel=>page.isVisible(sel);
   const layout=async()=>assert(await page.evaluate(()=>{
    const box=sel=>document.querySelector(sel).getBoundingClientRect();
    return document.documentElement.scrollWidth<=innerWidth&&box('.spending').top<155&&box('.bankTotal').bottom<box('#nav').top&&box('#manage').right<=innerWidth
   }));
   await layout();assert.equal(await page.innerText('.spending strong'),'1,425,600원');
   for(const sel of ['#openImport','#visual','#tossManage','#manageReview','.reviewBar','#needsReview'])assert(!(await visible(sel)));
   const snap=name=>page.screenshot({path:path.join(process.env.TEMP,'bul214-'+name+'-'+width+'.png')});
   await snap('home');await page.click('#manage');
   for(const sel of ['#openImport','#visual','#tossManage','#manageReview','#lastSync'])assert(await visible(sel));
   assert(await page.evaluate(()=>{const d=document.getElementById('toolsDialog');return d.scrollWidth<=d.clientWidth}));
   await snap('manage');await page.click('#tossManage');assert(!(await visible('#toolsDialog')));
   assert(await visible('.bankBar [data-bank="토스뱅크"][aria-pressed="true"]'));
   await page.click('nav [data-page="0"]');await page.click('#manage');
   await page.click('#visual');assert(await visible('#pcSync'));assert(await visible('#vSettings'));assert(!(await visible('#toolsDialog')));
   await page.click('#vSettings .cross');await page.click('#manage');await page.click('#openImport');
   assert(await visible('#importDialog'));assert(!(await visible('#toolsDialog')));await page.click('#importDialog .cross');
   await page.evaluate(()=>{records.push({...records[0],created:4,id:'4'.repeat(32)});render()});
   assert(await visible('#needsReview'));assert(await visible('.reviewBar'));await layout();
   await page.click('.reviewBar');assert.equal(await page.locator('.reviewLine').count(),2);
   await page.click('#manage');await page.click('#manageReview');assert(!(await visible('#toolsDialog')));
   assert.deepEqual(errors,[]);await page.close();console.log('PASS dashboard and management sheet',width,height)
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
