// Chromium + real Firestore emulator. No service account, CLI login or production endpoints.
'use strict';
const { chromium }=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'), project='demo-bul-synthetic', owner='syntheticOwner000000001';
const db='/v1/projects/'+project+'/databases/(default)/documents', collection=db+'/users/'+owner+'/entries';
const summary=db+'/users/'+owner+'/summaries/visual';
const jar=process.env.FIRESTORE_EMULATOR_JAR;
assert(jar&&fs.existsSync(jar),'Set FIRESTORE_EMULATOR_JAR to the local Firestore emulator jar');
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'bul-cloud-'));
const rules=fs.readFileSync(path.join(root,'firestore.rules'),'utf8');
assert(rules.includes('REPLACE_WITH_PRIVATE_OWNER_UID'));
fs.writeFileSync(path.join(scratch,'demo.rules'),rules.replace('REPLACE_WITH_PRIVATE_OWNER_UID',owner));
let em,browser,endpoint,tests=0,failed=0,errors=[];
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function start(){
 const server=net.createServer();
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 const port=server.address().port;
 await new Promise(resolve=>server.close(resolve));
 endpoint='http://127.0.0.1:'+port;
 let logs='';
 em=spawn(process.env.JAVA_EXE||'java',['-jar',path.resolve(jar),'--host','127.0.0.1','--port',String(port),'--project_id',project,'--rules','demo.rules'],{cwd:scratch,windowsHide:true});
 em.on('error',e=>{logs+=e.message});
 for(const stream of [em.stdout,em.stderr])stream.on('data',s=>{logs=(logs+s).slice(-16000)});
 for(let i=0;i<150&&!logs.includes('Dev App Server is now running')&&em.exitCode===null;i++)await sleep(150);
 assert(logs.includes('Dev App Server is now running'),logs.slice(-600));
 const chrome=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
 browser=await chromium.launch({...(fs.existsSync(chrome)?{executablePath:chrome}:{}),headless:true});
}
// Emulator test identities only. Access tokens from the browser never leave the test.
function identity(uid){
 const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),now=Math.floor(Date.now()/1000);
 return enc({alg:'none',typ:'JWT'})+'.'+enc({user_id:uid,sub:uid,iat:now,exp:now+600,auth_time:now,
  iss:'https://securetoken.google.com/'+project,aud:project,firebase:{identities:{},sign_in_provider:'password'}})+'.'
}
function api(dest,method='GET',body,uid=owner){
 assert(dest.startsWith(db)&&!dest.includes('..'));
 const url=new URL(endpoint+dest);
 assert.equal(url.origin,endpoint);
 return fetch(url,{method,body,redirect:'error',signal:AbortSignal.timeout(8000),
  headers:{'Content-Type':'application/json',...(uid?{Authorization:'Bearer '+identity(uid)}:{})}})
}
async function list(){
 const r=await api(collection+'?pageSize=500');assert.equal(r.status,200);
 const data=await r.json();assert(!data.nextPageToken);return data.documents||[]
}
async function clean(){
 // Reset both collections. The summary also carries synthetic row references.
 assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint)&&project==='demo-bul-synthetic');
 const res=await fetch(endpoint+'/emulator'+db,{method:'DELETE',redirect:'error'});
 assert.equal(res.status,200)
}
const date=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
function fake(i){
 const entry={amount:1000+i,created:1700000000000+i,date:date(),merchant:'테스트 '+i,kind:'지출',source:'신한카드',cat:'기타'};
 return {fields:Object.fromEntries(Object.entries(entry).map(([k,v])=>[k,typeof v==='string'?{stringValue:v}:{integerValue:String(v)}]))}
}
const id=i=>i.toString(16).padStart(32,'0');
async function seed(i){assert.equal((await api(collection+'?documentId='+id(i),'POST',JSON.stringify(fake(i)))).status,200)}
async function client(mobile=false,overview=null){
 const ctx=await browser.newContext({viewport:{width:mobile?390:1280,height:880},locale:'ko-KR',serviceWorkers:'block'});
 const p=await ctx.newPage(),fx={writes:0,reads:0,acks:[],renewals:0};
 p.setDefaultTimeout(3800);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('dialog',d=>fx.allowSeparate?d.accept():d.dismiss());
 await ctx.route('**/*',async r=>{
  try{
   const q=r.request(),url=new URL(q.url()),file=url.pathname.slice(1);
   if(url.origin==='http://localhost'&&['app.js','style.css','index.html','mark.svg'].includes(file)){
    if(file==='app.js'){
     // Replace the project and key in memory. All requests are intercepted or rejected.
     const body=fs.readFileSync(path.join(root,'docs',file),'utf8').replace(/apiKey='[^']+'/,"apiKey='demo-key'").replaceAll('/projects/bul-money/','/projects/'+project+'/');
     assert(body.includes('/projects/'+project+'/'));
     return r.fulfill({contentType:'application/javascript',body})
    }
    return r.fulfill({path:path.join(root,'docs',file)})
   }
   if(url.hostname==='identitytoolkit.googleapis.com'&&url.search==='?key=demo-key')
    return r.fulfill({json:{localId:owner,email:'demo@example.invalid',idToken:'demo-id',refreshToken:'fake-refresh'}});
   if(url.hostname==='securetoken.googleapis.com'&&url.search==='?key=demo-key'){
    fx.renewals++;
    if(fx.renewError)return r.fulfill({status:fx.renewError,json:{error:{message:'fixture'}}});
    return r.fulfill({json:{id_token:'demo-renewed',refresh_token:'fake-refresh',user_id:owner}})
   }
   assert.equal(url.hostname,'firestore.googleapis.com');
   assert.match(q.headers().authorization,/^Bearer demo-(id|renewed)$/);
   const read=q.method()==='GET',body=q.postData()||undefined;
   if(url.pathname===summary&&read){
    if(fx.summaryOffline)return r.abort();
    const resp=await api(summary);
    return r.fulfill({status:resp.status,contentType:'application/json',body:await resp.text()})
   }
   assert(url.pathname.startsWith(collection)||url.pathname===db+':commit');
   if(body){assert(!/password|fake-refresh|demo-id|demo@example/.test(body));assert(!body.includes('projects/bul-money/'))}
   if(read){
    fx.reads++;
    if(fx.many){
     assert.equal(url.searchParams.get('pageSize'),'500');
     const next=url.searchParams.get('pageToken');
     if(next)assert.equal(next,'test+token/=');
     const rows=Array.from({length:next?1:500},(_,i)=>{
      const n=next?501:i+1;
      return {...fake(n),name:collection.slice(4)+'/'+id(n),updateTime:'2025-10-25T01:02:03.000Z'}
     });
     return r.fulfill({json:{documents:rows,...(next?{}:{nextPageToken:'test+token/='})}})
    }
    if(fx.disconnect)return r.abort('internetdisconnected');
    if(fx.unavailable)return r.fulfill({status:503,json:{error:{status:'UNAVAILABLE'}}});
    if(fx.repeatRow){
     const doc={...fake(5),name:collection.slice(4)+'/'+id(5),updateTime:'2025-10-25T01:02:03.000Z'};
     return r.fulfill({json:{documents:[doc,doc]}})
    }
    if(fx.small)url.searchParams.set('pageSize','1');
    if(fx.dropPage&&url.searchParams.has('pageToken'))return r.abort('internetdisconnected');
    if(fx.invalid)return r.fulfill({json:{documents:[{name:'bad',fields:{}}]}});
    if(fx.missingVersion)return r.fulfill({json:{documents:[{...fake(5),name:collection.slice(4)+'/'+id(5)}]}});
    if(fx.emptyBody)return r.fulfill({json:{error:{status:'DATA_LOSS'}}});
   }else{
    fx.writes++;
    if(fx.forbidden)return r.fulfill({status:403,json:{error:{status:'PERMISSION_DENIED'}}});
    if(fx.offline)return r.abort('internetdisconnected');
   }
   const response=await api(url.pathname+url.search,q.method(),body);
   const result=await response.text();
   if(!response.ok&&process.env.DEBUG_EMULATOR)console.log(q.method(),response.status,result.slice(0,210));
   if(!read){
    fx.acks.push(response.status);
    if(fx.loseAck&&response.ok){fx.loseAck=false;fx.disconnect=!!fx.blockCheck;return r.abort('connectionreset')}
   }
   return r.fulfill({status:response.status,contentType:'application/json',body:result})
  }catch(e){errors.push(e.message);await r.abort().catch(()=>{})}
 });
 if(overview)await p.addInitScript(data=>{
  window.mockOverview=data;
  window.BookSession={available:()=>false,remember:()=>true,overview:()=>JSON.stringify(window.mockOverview)}
 },overview);
 await p.goto('http://localhost/index.html');
 await p.click('#connect');await p.fill('#email','demo@example.invalid');await p.fill('#password','not-a-real-password');await p.click('#login button');
 await p.waitForSelector('#settings',{state:'hidden'});
 return {p,fx,mobile}
}
async function refresh({p}){
 await p.click('#connect');await p.click('#refresh');await p.waitForFunction(()=>!busy);
 const message=await p.innerText('#notice');await p.keyboard.press('Escape');return message
}
async function draft({p,mobile},amount=1000){
 if(mobile){
  // Entry point used by the Android WebView. Also exercise the newer share contract when present.
  const ok=await p.evaluate(({amount,day,b64})=>window.onReviewedAlert?
   window.onReviewedAlert('신한카드','지출',amount,day):window.reviewSharedText(b64),
   {amount,day:date(),b64:Buffer.from('신한카드 승인 '+amount+'원').toString('base64')});
  assert(ok)
 }else{await p.click('#create');await p.fill('#amount',String(amount))}
 await p.selectOption('#kind','지출');await p.selectOption('#source','신한카드');await p.selectOption('#cat','기타');
 await p.fill('#merchant','가상 상점');assert.equal(await p.inputValue('#amount'),String(amount))
}
async function save({p}){
 await p.click('#submit');await p.waitForFunction(()=>!busy);
 return p.isVisible('#editor')
}
async function edit({p},amount){
 await p.locator('.item').first().click();await p.fill('#amount',String(amount))
}
async function remove({p}){
 await p.click('#remove');await p.click('#yes');await p.waitForFunction(()=>!busy)
}
async function test(label,fn){
 tests++;
 try{await clean();errors=[];await fn();assert.deepEqual(errors,[]);console.log('PASS',label)}
 catch(e){failed++;console.log('FAIL',label,e.message.slice(0,210),errors.slice(0,1))}
 finally{for(const ctx of browser.contexts())await ctx.close()}
}
async function run(){
 await start();
 await test('private club labels across advance, reimbursement, refund, search, mobile refresh and sign out',async()=>{
  const t=Date.now()-12000,stamp=n=>new Date(n+32400000).toISOString().slice(0,16).replace('T',' '),month=stamp(t).slice(0,7);
  const data={schema:1,asOf:t,checked:stamp(t),month,totals:{[month]:0},web:true,payments:[],accounts:[{label:'신한은행',amount:77000}]};
  const kinds=['대납','정산 입금','대납 환불'];
  for(let i=0;i<3;i++){
   const doc=fake(i);
   doc.fields.kind.stringValue=kinds[i];doc.fields.cat.stringValue=i===1?'클럽 B':'클럽 A';
   assert.equal((await api(collection+'?documentId='+id(i),'POST',JSON.stringify(doc))).status,200)
  }
  const original=await list(),phone=await client(true,data),pc=await client(),p=pc.p;
  const open=async page=>{await page.click('#connect');await page.click('#clubsEdit')};
  await open(phone.p);await open(p);
  await p.fill('#clubFirst','파랑');await p.fill('#clubSecond','파랑');await p.click('#clubsSave');
  assert.match(await p.innerText('#clubsError'),/서로 다른/);
  await p.fill('#clubSecond','초록');await p.click('#clubsSave');await p.waitForFunction(()=>!busy);
  assert.equal(await p.isVisible('#clubsDialog'),false);
  await phone.p.click('#clubsSave');await phone.p.waitForFunction(()=>!busy);
  assert.match(await phone.p.innerText('#clubsError'),/변경/);await phone.p.keyboard.press('Escape');
  await phone.p.evaluate(x=>window.mockOverview=x,{...data,asOf:t+1000,checked:stamp(t+1000)});
  await refresh(phone);await refresh(pc);
  for(const page of [phone.p,p]){
   assert.equal(await page.innerText('.hero strong'),'0원');
   const labels=await page.innerText('#content');
   assert.match(labels,/파랑 · 대납/);assert.match(labels,/초록 · 정산 입금/);assert.match(labels,/파랑 · 대납 환불/);
   assert.doesNotMatch(labels,/클럽 [AB]/);
   await page.evaluate(()=>nav(2));assert.match(await page.innerText('#content'),/파랑 · 대납/);
   await page.evaluate(()=>nav(1));await page.fill('#search','초록');
   assert.equal(await page.locator('#entries .item').count(),1);
   await page.click('#entries .item');assert.equal(await page.inputValue('#cat'),'클럽 B');
   for(const kind of kinds){
    await page.selectOption('#kind',kind);
    assert.deepEqual((await page.locator('#cat option').allTextContents()).slice(0,2),['파랑','초록'])
   }
   await page.keyboard.press('Escape')
  }
  assert.deepEqual(await list(),original);
  await p.click('#connect');await p.click('#logout');await p.waitForFunction(()=>!busy);
  assert.doesNotMatch(await p.textContent('body'),/파랑|초록/)
 });
 await test('bank checkpoint, new phone withdrawal, interest, refresh, legacy summary and stale writer',async()=>{
  const day=date(),t=Date.now()-120000,month=new Date(t+32400000).toISOString().slice(0,7);
  const stamp=n=>new Date(n+32400000).toISOString().slice(0,16).replace('T',' ');
  const data={schema:1,asOf:t,checked:stamp(t),month,totals:{[month]:0},web:true,payments:[],
   accounts:[{label:'신한은행',amount:3000},{label:'토스뱅크',amount:9999}]};
  const put=async(i,kind,amount,merchant)=>{
   const doc=fake(i),f=doc.fields;
   f.created.integerValue=String(Date.now());f.source.stringValue='토스뱅크';
   f.amount.integerValue=String(amount);f.kind.stringValue=kind;f.cat.stringValue=kind==='수입'?'이자':kind;
   f.merchant.stringValue=merchant;
   assert.equal((await api(collection+'?documentId='+id(i),'POST',JSON.stringify(doc))).status,200)
  };
  await put(1,'카드대금',500,'과거 카드');
  const phone=await client(true,data),pc=await client(),p=pc.p;
  await p.evaluate(async()=>{if(!auth.saved)await rememberBrowser(auth)});
  const open=async c=>{await c.p.click('[data-balance="토스뱅크"]');await c.p.fill('#balanceAmount','8,000')};
  await open(phone);await open(pc);await p.click('#balanceSave');await p.waitForFunction(()=>!busy);
  assert.equal(await p.innerText('.bankTotal'),'11,000원');assert.equal((await list()).length,1);
  await phone.p.click('#balanceSave');await phone.p.waitForFunction(()=>!busy);
  assert.match(await phone.p.innerText('#balanceError'),/새 정보/);await phone.p.keyboard.press('Escape');
  await put(2,'카드대금',2000,'테스트 카드');
  await p.evaluate(()=>watchLedger());assert.equal(await p.innerText('.bankTotal'),'9,000원');
  assert.equal(await p.innerText('.hero strong'),'0원');
  await put(3,'이체',300,'출금 · 테스트 이체');await put(4,'수입',50,'테스트 이자');
  await p.evaluate(()=>watchLedger());assert.equal(await p.innerText('.bankTotal'),'8,750원');
  await refresh(pc);assert.equal(await p.innerText('.bankTotal'),'8,750원');
  await phone.p.evaluate(n=>window.mockOverview=n,{...data,asOf:t+1000,checked:stamp(t+1000)});
  await refresh(phone);assert.equal(await phone.p.innerText('.bankTotal'),'8,750원');
  const old={...data,asOf:t+5000,checked:stamp(t+5000)};
  assert.equal((await api(summary,'PATCH',JSON.stringify({fields:{asOf:{integerValue:String(old.asOf)},payload:{stringValue:JSON.stringify(old)}}}))).status,200);
  await p.reload();await p.waitForSelector('.bankTotal');await p.waitForFunction(()=>!busy);
  assert.equal(await p.innerText('.bankTotal'),'8,750원');
  assert.equal(JSON.parse((await (await api(summary)).json()).fields.payload.stringValue).balances['토스뱅크'].amount,8000);
  await open(pc);pc.fx.offline=true;await p.click('#balanceSave');await p.waitForFunction(()=>!busy);
  assert.match(await p.innerText('#balanceError'),/저장/);assert.equal(await p.innerText('.bankTotal'),'8,750원');
  assert.equal((await list()).length,4)
 });
 await test('cash direction by bank, cross-month recalculation and uncertain transfer',async()=>{
  const {p}=await client();
  const v=await p.evaluate(()=>{
   const b={amount:5000,at:Date.parse('2024-02-29T14:59:00Z'),seen:['known']};
   const row=(id,kind,extra={})=>({id,kind,date:'2024-03-01',created:b.at+60001,source:'토스뱅크',merchant:'샘플',amount:100,...extra});
   const rows=[row('prior','지출',{date:'2024-02-28'}),row('known','카드대금'),row('card','지출',{source:'신한카드'}),
    row('other','수입',{source:'신한은행'}),row('late','카드대금'),row('late','카드대금'),row('refund','대납 환불'),
    row('transfer','이체'),row('skipped','지출',{cat:'제외·기타'}),row('future','지출',{date:'2024-03-02'}),
    row('party','이체'),row('club','이체',{merchant:'모임통장 · 출금'}),row('saving','저축')];
   return bankEstimate('토스뱅크',b,rows,{bankKeys:{party:'to'+'1'.repeat(32)}},'2024-03-01')
  });
  assert.deepEqual(v,{amount:4800,count:4,unknown:1})
 });
 await test('owner-only mobile summary, web parity, stale and partial updates, cross-user denial',async()=>{
  const d=date(),month=d.slice(0,7),now=Date.now()-180000;
  const time=t=>new Date(t+32400000).toISOString().slice(0,16).replace('T',' ');
  const payment={amount:3100,card:'예시카드',key:require('node:crypto').createHash('sha256').update(d+'|3100|테스트1').digest('hex'),merchant:'private-example'};
  const data={schema:1,asOf:now,checked:time(now),month,totals:{[month]:3100},web:true,
   accounts:[{label:'예시은행',amount:670010,accountNumber:'do-not-include'}],payments:[payment],private:'do-not-include'};
  const doc=fake(1);doc.fields.amount.integerValue='3100';doc.fields.source.stringValue='기타';
  assert.equal((await api(collection+'?documentId='+id(1),'POST',JSON.stringify(doc))).status,200);
  const phone=await client(true,data);const get=async()=>{const r=await api(summary);assert.equal(r.status,200);return r.json()};
  const saved=await get();assert(!JSON.stringify(saved).match(/private-example|do-not-include|accountNumber/));
  const web=await client();assert.equal(await web.p.innerText('.bankTotal'),'670,010원');
  assert.match(await web.p.innerText('.cardLine'),/3,100원/);
  assert.match(await web.p.innerText('.item'),/예시카드/);
  assert.equal(await web.p.innerText('.hero strong'),'3,100원');assert.equal(web.fx.writes,0);
  await web.p.click('#manage');await web.p.click('#visual');await web.p.click('#vSettings .cross');
  assert.equal(web.fx.writes,0);
  const body=t=>JSON.stringify({fields:{...saved.fields,asOf:{integerValue:String(t)}}});
  for(const who of [null,'otherOwner'])for(const method of ['GET','PATCH','DELETE']){
   assert.equal((await api(summary,method,method==='PATCH'?body(now+11):undefined,who)).status,403)
  }
  for(const t of [now-1,now,Date.now()+86400000])assert.equal((await api(summary,'PATCH',body(t))).status,403);
  assert.equal((await api(summary,'PATCH',JSON.stringify(fake(1)))).status,403);
  assert.equal((await api(summary.replace('/visual',''))).status,403);
  assert.equal((await api(summary+'2','PATCH',body(now+1))).status,403);
  await phone.p.evaluate(()=>{window.mockOverview.accounts[0].amount=123;window.mockOverview.totals[window.mockOverview.month]=4000});
  await refresh(phone);assert.equal((await get()).updateTime,saved.updateTime);
  await phone.p.evaluate(s=>window.mockOverview=s,{...data,checked:time(now+60000),asOf:now+60000,accounts:[{label:'예시은행',amount:770010}]});
  await refresh(phone);web.fx.summaryOffline=true;await refresh(web);assert.equal(await web.p.innerText('.bankTotal'),'670,010원');
  web.fx.summaryOffline=false;await refresh(web);assert.equal(await web.p.innerText('.bankTotal'),'770,010원');
  await phone.p.evaluate(s=>window.mockOverview=s,data);
  await refresh(phone);assert.equal(await phone.p.innerText('.bankTotal'),'770,010원');
  assert.equal((await list()).length,1);
  await web.p.click('#connect');await web.p.click('#logout');await web.p.waitForFunction(()=>!busy);
  assert.equal(await web.p.locator('.bankTotal').count(),0)
 });
 await test('PC requests one real phone refresh, additive card merge, independent bank, idempotent ledger',async()=>{
  const day=date(),m=day.slice(0,7),t=Date.now()-30000;
  const stamp=n=>new Date(n+32400000).toISOString().slice(0,16).replace('T',' ');
  const pay=(name,n,i)=>({date:day,merchant:name,amount:n,card:'예시카드',id:id(i),
    key:require('node:crypto').createHash('sha256').update(day+'|'+n+'|'+name).digest('hex')});
  const x=pay('예시매장',1200,82),y=pay('신규매장',2700,83);
  const seed={schema:1,web:true,month:m,checked:stamp(t),asOf:t,payments:[x,x],totals:{[m]:2400},accounts:[{label:'샘플은행',amount:999}]};
  const phone=await client(true,seed),pc=await client();
  const read=async()=>JSON.parse((await (await api(summary)).json()).fields.payload.stringValue);
  await pc.p.click('#manage');await pc.p.click('#visual');await pc.p.click('#pcSync');
  await pc.p.waitForFunction(()=>document.querySelector('#pcMessage').innerText.includes('보냈어요'));
  const queued=await read();assert.equal(queued.checked,seed.checked);assert.equal(queued.asOf,t);
  assert(queued.request.id);assert.equal(queued.reply,undefined);assert.equal((await list()).length,0);
  const update={...seed,asOf:t+1,checked:stamp(t+1),bankChecked:stamp(t+1),cardChecked:stamp(t+1),
   cardsFresh:true,banksFresh:true,payments:[x,y],accounts:[{label:'샘플은행',amount:5000}],totals:{[m]:3900}};
  await phone.p.evaluate(async u=>{
   window.mockOverview=u;window.sent=0;
   const b={webStatus:()=>JSON.stringify({enabled:true}),webRequest:q=>{sent++;mockOverview.reply=q}};
   await checkPhoneRequests(b,{enabled:true});await sync()
  },update);
  assert.equal(await phone.p.evaluate(()=>sent),1);
  await pc.p.waitForFunction(()=>!pcWaiting,null,{timeout:12000});
  assert.match(await pc.p.innerText('#pcMessage'),/조회 완료/);
  assert.equal(await pc.p.innerText('.bankTotal'),'5,000원');
  const updated=await read();assert.equal(updated.reply,queued.request.id);
  assert.equal(updated.totals[m],5100);assert.equal(updated.retained,1);
  assert(!JSON.stringify(updated).includes('신규매장'));assert.equal((await list()).length,1);
  assert.equal((await list())[0].fields.amount.integerValue,'2700');
  await phone.p.evaluate(async()=>{mockOverview.asOf++;mockOverview.accounts[0].amount=6000;
   mockOverview.cardsFresh=false;mockOverview.reply='';await sync();await sync()});
  const bankOnly=await read();assert.equal(bankOnly.totals[m],5100);assert.equal(bankOnly.accounts[0].amount,6000);
  assert.equal((await list()).length,1);
  await phone.p.evaluate(async()=>{mockOverview.asOf++;mockOverview.banksFresh=false;mockOverview.cardsFresh=true;
   mockOverview.accounts[0].amount=100;await sync()});
  assert.equal((await read()).accounts[0].amount,6000);assert.equal((await list()).length,1);
 });
 await test('separate cards, group refund, transfer and bank income survive replay and offline retry',async()=>{
  const day=date(),m=day.slice(0,7),t=Date.now()-20000;
  const checked=new Date(t+32400000).toISOString().slice(0,16).replace('T',' ');
  const movement=(n,merchant,kind='이체')=>({date:day,amount:n*10,merchant,kind,cat:kind==='수입'?'유튜브':kind,source:'기타',id:id(n)});
  const club=movement(41,'모임통장 · 회원 환불'),incoming=movement(42,'예시영상','수입'),transfer=movement(43,'출금 · 예시');
  const seed={schema:1,web:true,month:m,checked,asOf:t,payments:[],totals:{[m]:0},accounts:[{label:'샘플은행',amount:7500}]};
  const phone=await client(true,seed);
  const payments=[1,2].map(n=>({date:day,merchant:'예시'+n,amount:n*100,card:n===1?'신한카드':'신한카드 2',id:id(n),
    key:require('node:crypto').createHash('sha256').update(day+'|'+n*100+'|예시'+n).digest('hex')}));
  const update={...seed,asOf:t+1,bankChecked:checked,cardChecked:checked,clubExcluded:true,banksFresh:true,cardsFresh:true,
   payments,totals:{[m]:300},movements:[club,incoming,transfer,club,{...incoming,id:id(44),amount:-55}]};
  await phone.p.evaluate(u=>window.mockOverview=u,update);
  phone.fx.summaryOffline=true;await refresh(phone);assert.equal((await list()).length,0);
  phone.fx.summaryOffline=false;await refresh(phone);
  await phone.p.evaluate(()=>{mockOverview.asOf++});await refresh(phone);
  assert.equal((await list()).length,5);
  const data=JSON.parse((await (await api(summary)).json()).fields.payload.stringValue);
  assert.equal(data.bankSeen.length,3);assert(!JSON.stringify(data).includes('예시영상'));
  const pc=await client();
  assert.equal(await pc.p.innerText('.bankTotal'),'7,500원');
  assert.equal(await pc.p.innerText('.hero strong'),'300원');
  assert.equal(await pc.p.innerText('.hero .lime'),'420원');
  assert(!await pc.p.locator('#content').innerText().then(x=>x.includes('회원 환불')));
  await pc.p.evaluate(()=>nav(1));
  await pc.p.click('[data-filter="이체"]');assert.equal(await pc.p.locator('#entries .item').count(),1);
  await pc.p.click('[data-filter="모임통장"]');assert.match(await pc.p.innerText('#entries'),/회원 환불/);
  await pc.p.click('[data-filter="지출"]');assert.match(await pc.p.innerText('#entries'),/신한카드 2/);
  await api(collection+'/'+transfer.id,'DELETE');
  await phone.p.evaluate(()=>{mockOverview.asOf++});await refresh(phone);assert.equal((await list()).length,4)
 });
 await test('numbered bank parties, untouched calendar recovery, atomic learn, scope, forget and replay',async()=>{
  const day=date(),m=day.slice(0,7),t=Date.now()-4500,checked=new Date(t+32400000).toISOString().slice(0,16).replace('T',' ');
  const party='so'+id(161),make=(n,key=party)=>({id:id(n),date:day,amount:1000+n,party:key,source:'신한은행',merchant:'출금 · 샘플',kind:'이체',cat:'이체'});
  for(const n of [1,2]){
   const doc=fake(n);
   doc.fields.merchant.stringValue='샘플';doc.fields.source.stringValue='기타';
   doc.fields.created.integerValue=String(Date.parse(day));
   assert.equal((await api(collection+'?documentId='+id(n),'POST',JSON.stringify(doc))).status,200);
   if(n===2){doc.fields.merchant.stringValue='직접 수정';assert.equal((await api(collection+'/'+id(n),'PATCH',JSON.stringify(doc))).status,200)}
  }
  const data={schema:1,web:true,month:m,checked,asOf:t,payments:[],totals:{[m]:0},accounts:[
   {label:'신한은행',amount:8000},{label:'토스뱅크',amount:1000}],bankChecked:checked,cardChecked:checked,banksFresh:true,cardsFresh:true,
   movements:[make(1),make(1),make(2)]};
  const phone=await client(true,data),pc=await client(),p=pc.p;
  const get=async()=>JSON.parse((await (await api(summary)).json()).fields.payload.stringValue);
  const byId=async n=>(await list()).find(x=>x.name.endsWith('/'+id(n))).fields;
  const more=async rows=>{await phone.p.evaluate(rows=>{mockOverview.asOf++;mockOverview.movements.push(...rows)},rows);await refresh(phone)};
  assert.equal((await list()).length,2);assert.equal((await byId(1)).source.stringValue,'신한은행');
  assert.equal((await byId(2)).merchant.stringValue,'직접 수정');assert.equal((await byId(2)).source.stringValue,'기타');
  assert.equal(await phone.p.innerText('.hero strong'),'1,002원');
  await p.click('.bankLine[data-bank="신한은행"]');await p.click('[data-edit="'+id(1)+'"]');
  assert.equal(await p.inputValue('#bankScope'),'learn');assert(await p.isVisible('#bankScope'));
  await p.selectOption('#kind','지출');await p.selectOption('#cat','보험');
  pc.fx.offline=true;assert(await save(pc));assert(!(await get()).bankRules);assert.equal((await byId(1)).cat.stringValue,'이체');
  pc.fx.offline=false;assert.equal(await save(pc),false);
  assert.equal((await get()).bankRules[party].cat,'보험');assert(!JSON.stringify(await get()).includes('샘플'));
  await more([make(3),make(4,'so'+id(162)),{...make(5,'si'+id(161)),merchant:'입금 · 샘플'},{...make(6,'to'+id(161)),source:'토스뱅크'}]);
  assert.equal((await byId(3)).cat.stringValue,'보험');
  for(const n of [4,5,6])assert.equal((await byId(n)).cat.stringValue,'이체');
  await refresh(pc);await p.click('[data-edit="'+id(3)+'"]');await p.selectOption('#bankScope','once');await p.selectOption('#cat','생활');assert.equal(await save(pc),false);
  await more([make(7)]);assert.equal((await byId(7)).cat.stringValue,'보험');assert.equal((await byId(3)).cat.stringValue,'생활');
  await p.click('[data-edit="'+id(1)+'"]');await p.selectOption('#bankScope','forget');assert.equal(await save(pc),false);
  await more([make(8)]);await more([]);assert.equal((await byId(8)).cat.stringValue,'이체');assert.equal((await list()).length,8)
 });
 await test('bank detail, manual category precedence, own transfer, top-up and group privacy across devices',async()=>{
  const day=date(),m=day.slice(0,7),t=Date.now()-5000;
  const checked=new Date(t+32400000).toISOString().slice(0,16).replace('T',' ');
  const row=(i,source,merchant,kind='이체',cat=kind)=>({date:day,id:id(i),amount:i*100,source,merchant,kind,cat});
  const data={schema:1,web:true,month:m,checked,asOf:t,payments:[],totals:{[m]:0},accounts:[
   {label:'신한은행',amount:120000},{label:'토스뱅크',amount:90000}],bankChecked:checked,cardChecked:checked,clubExcluded:true,banksFresh:true,cardsFresh:true,
   movements:[row(1,'신한은행','출금 · 예시 임대인'),row(2,'토스뱅크','타계좌'),row(3,'신한은행','코트비환불','대납 환불','기타 대납'),
    row(4,'신한은행','공동 선결제'),row(5,'토스뱅크','충전','지출','네이버페이 충전'),row(6,'기타','모임통장 · 회원 환불')]};
  const phone=await client(true,data),p=phone.p;
  await p.setViewportSize({width:360,height:800});
  assert.equal(await p.innerText('.hero strong'),'500원');
  assert.equal(await p.innerText('.bankTotal'),'210,000원');
  await p.click('.bankLine[data-bank="신한은행"]');
  assert.equal(await p.locator('#entries .item').count(),3);
  await p.click('[data-filter="미분류"]');
  assert.equal(await p.locator('#entries .item').count(),2);
  await p.click('[data-edit="'+id(1)+'"]');
  assert.equal(await p.inputValue('#source'),'신한은행');
  assert(await p.isVisible('#cat'));assert(await p.isVisible('#bankPreset'));
  for(const [i,cat] of ['아파트 월세','사무실 월세','지역화폐 충전','네이버페이 충전','당근페이 충전','토스페이 충전'].entries()){
   await p.selectOption('#bankPreset',String(i+1));assert.equal(await p.inputValue('#cat'),cat);assert.equal(await p.inputValue('#kind'),'지출')
  }
  await p.selectOption('#bankPreset','2');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&$('editor').scrollWidth<=$('editor').clientWidth+1));
  assert.equal(await save(phone),false);
  assert.equal(await p.locator('#entries .item').count(),1);
  await p.click('[data-edit="'+id(4)+'"]');await p.selectOption('#kind','대납');await p.selectOption('#cat','클럽 B');assert.equal(await save(phone),false);
  await p.click('[data-edit="'+id(3)+'"]');await p.selectOption('#kind','이체');await p.selectOption('#cat','코트 환불');assert.equal(await save(phone),false);
  await p.click('.bankBar [data-bank="토스뱅크"]');assert.equal(await p.locator('#entries .item').count(),2);
  await p.click('[data-edit="'+id(2)+'"]');await p.selectOption('#bankPreset','0');assert.equal(await save(phone),false);
  await p.evaluate(()=>{mockOverview.asOf++;mockOverview.movements[0].kind='지출';mockOverview.movements[0].cat='기타'});await refresh(phone);
  const pc=await client();assert.equal(await pc.p.innerText('.hero strong'),'600원');assert.equal(await pc.p.innerText('.hero .lime'),'0원');
  assert.equal(await pc.p.innerText('.bankTotal'),'210,000원');
  const docs=await list();assert.equal(docs.length,6);
  const cat=n=>docs.find(x=>x.name.endsWith('/'+id(n))).fields.cat.stringValue;
  assert.deepEqual([1,2,3,4].map(cat),['사무실 월세','본인 계좌 이동','코트 환불','클럽 B']);
  await pc.p.click('.bankLine[data-bank="신한은행"]');assert.match(await pc.p.innerText('#entries'),/사무실 월세/);
  await pc.p.click('[data-edit="'+id(1)+'"]');await pc.p.selectOption('#cat','아파트 월세');assert.equal(await save(pc),false);
  await refresh(phone);await p.click('.bankBar [data-bank="신한은행"]');assert.match(await p.innerText('#entries'),/아파트 월세/);
  await p.click('nav [data-page="2"]');assert.equal(await p.locator('.slot b').first().innerText(),'400원');
  await p.click('nav [data-page="3"]');assert.match(await p.innerText('#content'),/아파트 월세/);assert.match(await p.innerText('#content'),/네이버페이 충전/)
 });
 async function pairRow(i,name='시범라운지점',amount=4100,kind='지출',day=date()){
  const d=fake(i);
  d.fields.merchant.stringValue=name;d.fields.date.stringValue=day;d.fields.amount.integerValue=String(amount);
  d.fields.kind.stringValue=kind;if(kind==='이체')d.fields.cat.stringValue=kind;
  assert.equal((await api(collection+'?documentId='+id(i),'POST',JSON.stringify(d))).status,200)
 }
 async function decide(p,selector){
  await p.click(selector);await p.click('#reviewYes');await p.waitForFunction(()=>!busy)
 }
 await test('review without mutation, explicit exclusion, stale peer, cross-client restore',async()=>{
  await pairRow(1);await pairRow(2,'시범 라운지');
  const a=await client(),b=await client(true);
  for(const {p,fx} of [a,b]){
   assert.equal(await p.innerText('.hero strong'),'8,200원');await p.click('.reviewBar');
   assert.equal(await p.locator('.reviewGroup').count(),1);
   assert.equal(fx.writes,0)
  }
  await a.p.click('[data-target="1"]');await a.p.click('#reviewCancel');assert.equal(a.fx.writes,0);
  await decide(a.p,'[data-target="1"]');
  assert.equal(await a.p.isVisible('#reviewConfirm'),false,await a.p.textContent('#reviewError'));
  await decide(b.p,'[data-target="0"]');
  assert(await b.p.innerText('#reviewError'));await b.p.click('#reviewCancel');
  const docs=await list();assert.equal(docs.length,2);
  assert.deepEqual(docs.map(d=>d.fields.cat.stringValue).sort(),['기타','제외·기타']);
  await refresh(b);await b.p.click('nav [data-page="0"]');
  assert.equal(await b.p.innerText('.hero strong'),'4,100원');
  await b.p.click('#manage');await b.p.click('#manageReview');await b.p.click('[data-review-mode="out"]');await decide(b.p,'[data-target="0"]');
  await refresh(a);await a.p.click('nav [data-page="0"]');
  assert.equal(await a.p.innerText('.hero strong'),'8,200원');
  assert((await list()).every(d=>d.fields.cat.stringValue==='기타'))
 });
 await test('review triplicate, network loss, legitimate repeats, new copy after review',async()=>{
  for(let i=1;i<=3;i++)await pairRow(i);
  const {p,fx}=await client(true);await p.setViewportSize({width:360,height:760});await p.click('.reviewBar');
  assert.equal(await p.locator('.reviewLine').count(),3);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  fx.offline=true;await decide(p,'[data-target="2"]');assert(await p.innerText('#reviewError'));
  assert((await list()).every(d=>d.fields.cat.stringValue==='기타'));
  fx.offline=false;await p.click('#reviewCancel');await decide(p,'[data-target="2"]');
  assert.equal(await p.locator('.reviewLine').count(),2);
  await decide(p,'.reviewGroup .link');assert.equal(await p.locator('.reviewLine').count(),0);
  await p.click('[data-review-mode="ok"]');assert.equal(await p.locator('.reviewLine').count(),2);
  await pairRow(4);await refresh({p});await p.click('[data-review-mode="pending"]');
  assert.equal(await p.locator('.reviewLine').count(),3);
  await p.click('[data-review-mode="ok"]');await decide(p,'[data-decide="0"]');
  assert.equal(await p.locator('.reviewLine').count(),1)
 });
 await test('review all months, no matching by amount alone or transfers, no cross-date pair',async()=>{
  await pairRow(1);await pairRow(2,'시범라운지점',4100,'이체');await pairRow(3,'시범라운지점',4100,'환불');
  await pairRow(4,'다른가게');await pairRow(5,'시범라운지점',4200);
  await pairRow(6,'시범라운지점',4100,'지출','2023-01-02');
  const {p}=await client();await p.click('nav [data-page="1"]');await p.click('#manage');await p.click('#manageReview');
  assert.equal(await p.locator('.reviewGroup').count(),0);
  await pairRow(7,'(주)시범 라운지점',4100,'지출','2023-01-02');await refresh({p});
  assert.equal(await p.locator('.reviewGroup').count(),1);assert.match(await p.innerText('.reviewGroup'),/2023-01-02/)
 });
 await test('forecast stays separate from cash and survives phone refresh, repeat import, outage and stale input',async()=>{
  const month=date().slice(0,7),now=Date.now()-10000;
  const data=t=>({schema:1,web:true,asOf:t,checked:new Date(t+32400000).toISOString().slice(0,16).replace('T',' '),month,
   accounts:[{label:'가상은행',amount:800000}],payments:[],totals:{[month]:0}});
  await pairRow(1,'가상아파트 관리비',214300);
  const phone=await client(true,data(now)),web=await client(),p=web.p;
  const code='BM2,202404080501,20240406,2415700,1400000,20240406,432100,202404080502,2,1,10,2,20240406,202403,3,600000,300000,240000,150000,120000,45000';
  await p.click('nav [data-page="4"]');await p.click('#openPlan');
  await p.fill('#planCode',code+',extra');assert(await p.isDisabled('#planSave'));
  await p.fill('#planCode',code);web.fx.offline=true;await p.click('#planSave');await p.waitForFunction(()=>!busy);
  assert.match(await p.textContent('#planState'),/실패/);
  web.fx.offline=false;await p.click('#planSave');await p.waitForSelector('#planDialog',{state:'hidden'});
  assert.equal(await p.innerText('.forecast strong'),'2,415,700원');
  const get=async()=>JSON.parse((await (await api(summary)).json()).fields.payload.stringValue);
  const r=await get();
  assert.equal(r.costs.totals[2],214300);assert.equal(r.forecast,code);assert(!JSON.stringify(r).includes('가상아파트'));
  const rev=r.rev;
  await p.click('#openPlan');await p.fill('#planCode',code);await p.click('#planSave');await p.waitForFunction(()=>!busy);
  assert.equal((await get()).rev,rev);
  await p.click('#openPlan');await p.fill('#planCode',code.replace('080501','080500'));await p.click('#planSave');await p.waitForFunction(()=>!busy);
  assert.match(await p.textContent('#planState'),/최근/);await p.keyboard.press('Escape');
  await phone.p.evaluate(x=>window.mockOverview=x,data(now+5000));
  await refresh(phone);assert.equal((await get()).forecast,code);assert.equal((await list()).length,1);
  assert.equal(await phone.p.innerText('.bankTotal'),'800,000원');
  assert.equal(await phone.p.innerText('.hero strong'),'214,300원');
  assert.equal(await phone.p.innerText('.metrics .lime'),'0원');
  await phone.p.click('nav [data-page="4"]');
  assert.equal(await phone.p.innerText('.forecast strong'),'2,415,700원');
  for(const width of [360,412,1280]){
   await phone.p.setViewportSize({width,height:840});
   assert(await phone.p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(width===360)await phone.p.screenshot({path:path.join(os.tmpdir(),'bul-plan-360.png')})
  }
 });
 await test('variable bills, repeating payees, partial refunds and excluded spending',async()=>{
  const {p}=await client();
  const result=await p.evaluate(()=>{
   let i=0;
   const bill=(merchant,amount,day='03-03',kind='지출',cat='기타')=>({id:String(++i),merchant,amount,date:'2024-'+day,kind,cat,source:'신한은행'});
   const entries=[bill('예시아파트 관리비',20100),bill('예시아파트 관리비',400,'03-04','환불'),
    bill('예시아파트 관리비',8000,'03-08','지출','제외·기타'),bill('관리비',9000,'03-03','대납'),bill('아파트 월세',3000,'03-03','이체','이체'),
    bill('신청',50000,'03-02','지출','사무실 월세'),bill('지로_건강보험공단',900000,'03-04','지출','보험'),
    bill('매일공방',2100,'01-05'),bill('매일공방',3200,'02-06'),bill('매일공방',2200,'03-04'),
    bill('가상손해보험',7710),bill('KT',4510),bill('구독료',1200)];
   const c=estimateCosts(personalRows(entries,null),'2024-03');
   return [c.sums,c.maybe.length,c.unclassified]
  });
  assert.deepEqual(result,[[0,50000,19700,7710,4510,1200,0],1,1])
 });
 await test('owner-defined fixed amounts, vendor rules, phone persistence and removal',async()=>{
  const now=Date.now()-5000;
  const snap=t=>({schema:1,web:true,asOf:t,checked:new Date(t+32400000).toISOString().slice(0,16).replace('T',' '),month:date().slice(0,7),
   accounts:[{label:'가상은행',amount:1100}],payments:[],totals:{[date().slice(0,7)]:0}});
  await pairRow(1,'가상정기상점',13400);await pairRow(2,'가상정기상점',15000);
  const mobile=await client(true,snap(now)),web=await client(),p=web.p;
  await p.click('nav [data-page="4"]');
  const set=async(t,scope)=>{
   await p.click('#chooseRule');await p.click('[data-cost-id="'+id(1)+'"]');
   await p.selectOption('#ruleKind',t);await p.selectOption('#ruleRange',scope);await p.click('#ruleSave');
   await p.waitForSelector('#ruleDetail',{state:'hidden'})
  };
  await set('5','2');assert.equal(await p.innerText('.planNumber'),'13,400원');
  await set('3','1');assert.equal(await p.innerText('.planNumber'),'28,400원');
  await mobile.p.evaluate(v=>window.mockOverview=v,snap(now+3000));await refresh(mobile);
  await mobile.p.click('nav [data-page="4"]');assert.equal(await mobile.p.innerText('.planNumber'),'28,400원');
  await refresh(web);await set('8','0');assert.equal(await p.innerText('.planNumber'),'확인된 내역 없음');
  assert((await list()).every(d=>d.fields.cat.stringValue==='기타'))
 });
 await test('owner rules, malformed amount and unauthenticated access',async()=>{
  await seed(1);const dest=collection+'/'+id(1);
  for(const who of [null,'anotherSyntheticUser'])for(const method of ['GET','DELETE','PATCH'])
   assert.equal((await api(dest,method,method==='PATCH'?JSON.stringify(fake(1)):undefined,who)).status,403);
  const bad=fake(2);bad.fields.amount.integerValue='0';
  assert.equal((await api(collection+'?documentId='+id(2),'POST',JSON.stringify(bad))).status,403);
  assert.equal((await list()).length,1)
 });
 await test('Android review to web, edit back, delete, token refresh',async()=>{
  const a=await client(true),b=await client();
  await draft(a);assert.equal(a.fx.writes,0);assert.equal(await save(a),false);
  await b.p.evaluate(()=>{auth.expire=0});assert.equal(await refresh(b),'');assert.equal(b.fx.renewals,1);
  assert.match(await b.p.innerText('.item'),/1,000/);
  await edit(b,1500);assert.equal(await save(b),false);await refresh(a);assert.match(await a.p.innerText('.item'),/1,500/);
  await edit(a,1500);await remove(a);await refresh(b);assert.equal(await b.p.locator('.item').count(),0);assert.equal((await list()).length,0)
 });
 await test('two stale clients create same payment concurrently',async()=>{
  const a=await client(),b=await client(true);
  await Promise.all([draft(a),draft(b)]);await Promise.all([save(a),save(b)]);
  assert.equal((await list()).length,1,'two clients created two copies of one payment')
 });
 await test('confirmed second identical purchase is retained',async()=>{
  const a=await client();await draft(a);await save(a);await draft(a);
  assert(await save(a));assert.equal((await list()).length,1);
  a.fx.allowSeparate=true;assert.equal(await save(a),false);assert.equal((await list()).length,2)
 });
 await test('independent purchases with same amount in different stores',async()=>{
  const a=await client(),b=await client(true);
  await draft(a);await draft(b);await b.p.fill('#merchant','다른 가상 상점');
  await Promise.all([save(a),save(b)]);assert.equal((await list()).length,2)
 });
 await test('temporary token outage keeps session and last successful view',async()=>{
  await seed(1);const a=await client();await a.p.evaluate(()=>{auth.expire=0});a.fx.renewError=503;
  const notice=await refresh(a);assert(notice);assert.doesNotMatch(notice,/로그인이 만료/);
  assert.match(await a.p.innerText('.item'),/1,001/);a.fx.renewError=0;assert.equal(await refresh(a),'');assert.equal(a.fx.renewals,2)
 });
 await test('501 generated documents across the default 500-row page boundary',async()=>{
  const a=await client();a.fx.many=true;const before=a.fx.reads;
  assert.equal(await refresh(a),'');assert.equal(a.fx.reads-before,2);
  assert.equal(await a.p.evaluate(()=>records.length),501);assert.match(await a.p.innerText('.hero strong'),/626,751/)
 });
 await test('connection lost AFTER commit then retry',async()=>{
  const a=await client(true);await draft(a);a.fx.loseAck=true;
  const open=await save(a);assert.equal((await list()).length,1);
  if(open)assert.equal(await save(a),false);
  assert.equal((await list()).length,1,'retry created a second document')
 });
 await test('network failure BEFORE commit, retained form and retry',async()=>{
  const a=await client();await draft(a);a.fx.offline=true;
  assert(await save(a));assert.equal((await list()).length,0);assert.equal(await a.p.inputValue('#merchant'),'가상 상점');
  a.fx.offline=false;assert.equal(await save(a),false);assert.equal((await list()).length,1)
 });
 await test('lost response and offline readback, retry uses same ID',async()=>{
  const a=await client();await draft(a);Object.assign(a.fx,{loseAck:true,blockCheck:true});
  assert(await save(a));assert.equal((await list()).length,1);
  a.fx.disconnect=false;assert.equal(await save(a),false);assert.equal((await list()).length,1)
 });
 await test('network loss after edit and delete',async()=>{
  await seed(1);const a=await client();await edit(a,2500);a.fx.loseAck=true;
  assert.equal(await save(a),false);assert.equal((await list())[0].fields.amount.integerValue,'2500');
  await edit(a,2500);a.fx.loseAck=true;await remove(a);assert.equal((await list()).length,0);
  assert.equal(await a.p.locator('.item').count(),0)
 });
 await test('true permission denial remains a permission error',async()=>{
  await seed(1);const a=await client();await edit(a,1400);a.fx.forbidden=true;
  assert(await save(a));assert.match(await a.p.innerText('#warning'),/거부/);assert.equal((await list())[0].fields.amount.integerValue,'1001')
 });
 for(const op of ['edit','delete'])await test('stale '+op+' cannot overwrite newer version',async()=>{
  await seed(1);const a=await client(),b=await client(true);
  await edit(b,3000);await edit(a,2000);assert.equal(await save(a),false);
  if(op==='edit')await save(b);else await remove(b);
  const data=await list();assert.equal(data.length,1);assert.equal(data[0].fields.amount.integerValue,'2000');
  assert.match(await b.p.innerText('#warning'),/다른 기기|변경|충돌/,'wrong conflict message, HTTP '+b.fx.acks.at(-1))
 });
 await test('deleted document cannot be resurrected',async()=>{
  await seed(1);const a=await client(),b=await client(true);
  await edit(a,2000);await edit(b,3000);await remove(a);await save(b);assert.equal((await list()).length,0);
  assert.match(await b.p.innerText('#warning'),/다른 기기|변경|충돌/)
 });
 await test('pagination, interrupted second page, retry and totals',async()=>{
  await seed(1);const a=await client();await seed(2);await seed(3);
  a.fx.small=true;a.fx.dropPage=true;assert(await refresh(a));assert.equal(await a.p.locator('.item').count(),1);
  a.fx.dropPage=false;assert.equal(await refresh(a),'');assert.equal(await a.p.locator('.item').count(),3);
  assert.match(await a.p.innerText('.hero strong'),/3,006/);await refresh(a);assert.equal(await a.p.locator('.item').count(),3)
 });
 for(const type of ['invalid','missingVersion','emptyBody','repeatRow','unavailable'])await test('keep last good snapshot on '+type,async()=>{
  await seed(1);const a=await client();a.fx[type]=true;
  assert(await refresh(a),'invalid response silently accepted');assert.match(await a.p.innerText('.item'),/1,001/);
  a.fx[type]=false;assert.equal(await refresh(a),'')
 });
 console.log(tests-failed+'/'+tests+' passed');if(failed)process.exitCode=1
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 if(browser)await browser.close();
 if(em&&em.exitCode===null){em.kill();await Promise.race([new Promise(done=>em.once('exit',done)),sleep(1500)])}
 fs.rmSync(scratch,{force:true,recursive:true})
});
