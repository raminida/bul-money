// Offline browser session regression. All service calls use synthetic responses.
const {chromium}=require('playwright'),path=require('path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
 const ctx=await browser.newContext(),errors=[];
 let state='ok',logins=0,refreshes=0;
 ctx.setDefaultTimeout(5000);
 ctx.on('page',page=>page.on('pageerror',e=>errors.push(String(e))));
 await ctx.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url()),file=url.pathname.split('/').pop();
  if(url.hostname==='localhost'&&['app.js','index.html','mark.svg','style.css'].includes(file))
   return route.fulfill({path:path.join(process.env.BUL_WEB_DOCS||path.join(__dirname,'../docs'),file)});
  if(url.hostname==='identitytoolkit.googleapis.com'){
   logins++;return route.fulfill({json:{localId:'test-user',refreshToken:'fake-refresh',idToken:'fake-id',email:'example@example.invalid'}})
  }
  if(url.hostname==='securetoken.googleapis.com'){
   refreshes++;if(state==='offline')return route.abort();
   if(state==='expired')return route.fulfill({status:400,json:{error:{message:'TOKEN_EXPIRED'}}});
   return route.fulfill({json:{refresh_token:'fake-refresh-'+refreshes,id_token:'renewed',user_id:state==='other'?'wrong':'test-user'}})
  }
  if(url.hostname==='firestore.googleapis.com'&&req.method()==='GET'&&url.pathname.includes('/test-user/entries'))return route.fulfill({json:{}});
  return route.abort()
 });
 async function open(){const p=await ctx.newPage();await p.goto('http://localhost/bul-money/index.html');return p}
 const joined=p=>p.waitForFunction(()=>document.querySelector('#connect span').textContent==='내 계정'&&!document.querySelector('#shell').inert&&!document.querySelector('#settings').open);
 const login=async(p,on)=>{
  await p.click('#connect');await p.fill('#email','example@example.invalid');await p.fill('#password','example-only');
  await p.setChecked('#keepLogin',on);await p.click('#login button');await joined(p)
 };
 const loggedOut=p=>p.waitForFunction(()=>document.querySelector('#connect span').textContent==='계정 연결'&&!document.querySelector('#settings').open);
 let p=await open();await login(p,false);await p.reload();await loggedOut(p);
 await login(p,true);await p.reload();await joined(p);
 assert.equal(logins,2);assert.equal(refreshes,1);
 assert.deepEqual(await p.evaluate(async()=>{
  const r=await browserRecord();
  return [localStorage.length,sessionStorage.length,r.key.extractable,r.cipher instanceof ArrayBuffer,document.querySelector('#password').value]
 }),[0,0,false,true,'']);
 await p.close();p=await open();await joined(p);
 const q=await open();await joined(q);await q.click('#connect');await q.click('#logout');await loggedOut(p);await loggedOut(q);
 assert.equal(await p.evaluate(()=>browserRecord()),undefined);
 await q.close();await login(p,true);state='offline';await p.reload();await p.waitForSelector('#retryAccount');
 state='ok';await p.click('#retryAccount');await joined(p);
 for(const test of ['expired','other']){
  state=test;await p.reload();await p.waitForSelector('#resumeNote');
  assert.equal(await p.evaluate(()=>browserRecord()),undefined);state='ok';await login(p,true)
 }
 assert.deepEqual(errors,[]);console.log('PASS opt-in/out, refresh, encrypted browser storage, tab reopen, cross-tab logout, offline recovery, expired login, UID mismatch');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
