'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 try{
  const p=await browser.newPage();
  await p.route('**/*',r=>{
   const u=new URL(r.request().url()),f=u.pathname.slice(1);
   if(u.hostname==='localhost'&&['app.js','style.css','index.html','mark.svg'].includes(f))return r.fulfill({path:path.resolve(__dirname,'../docs',f)});
   return r.abort()
  });
  await p.goto('http://localhost/index.html');
  const t=await p.evaluate(async()=>{
   const date=month+'-01',x={id:'a'.repeat(32),date,amount:4200,source:'기타',kind:'지출',cat:'기타',merchant:'예시카페',created:1};
   const y={...x,id:'b'.repeat(32)},key=await rowKey(x),card='신한카드';
   const payment={key,amount:x.amount,card,sameMinute:true};
   const now=new Date(Date.now()+32400000).toISOString().slice(0,16).replace('T',' ');
   const fake=payments=>checkedSummary({schema:1,month,checked:now,web:true,accounts:[{label:'예시',amount:1}],payments,totals:{[month]:payments.reduce((s,p)=>s+p.amount,0)}});
   const data=fake([payment,payment]);
   const hit={key,card,amount:x.amount,date,merchant:x.merchant,sameMinute:true};
   const out={...y,cat:'제외·기타'};
   records=[x,out];overview=data;matchedCards=new Map([[x.id,hit],[y.id,hit]]);
   const html=(d,rows)=>{overview=d;records=rows;const el=document.createElement('div');el.innerHTML=cards(personalRows(rows,d),true);return el.querySelector('h2+b')?.textContent};
   const list=[sameMinutePair([x,y]),html(data,[x,out]),html(data,[x,y]),html(fake([payment]),[x,out]),
     html(fake([payment,payment,{...payment,key:'0'.repeat(64)}]),[x,out]),html(fake([{...payment,card:'현대카드'}]),[x,out])];
   matchedCards.set(y.id,{...hit,sameMinute:false});list.push(sameMinutePair([x,y]));
   matchedCards.set(y.id,{...hit,card:'현대카드'});list.push(sameMinutePair([x,y]));
   matchedCards.clear();list.push(html(data,[x,out]));
   return list
  });
  assert.deepEqual(t,[true,'4,200원','8,400원','4,200원','8,400원','4,200원',false,false,'8,400원']);
  console.log('PASS card exclusions, restore, upstream exclusion, unmatched amounts, card and minute boundaries');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
