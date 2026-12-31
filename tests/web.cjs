const {chromium}=require("playwright"),path=require("path"),assert=require("assert"),fs=require("fs");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
 for(const width of [390,1280]){
 const page=await browser.newPage({viewport:{width,height:820},locale:'ko-KR'});
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async r=>{
   let p=new URL(r.request().url());if(p.hostname!=='localhost')return r.abort();
   let f=p.pathname.slice(1);if(!['app.js','style.css','index.html','mark.svg'].includes(f))return r.abort();
   return r.fulfill({path:path.join(__dirname,'../docs',f)});
 });
 await page.goto('http://localhost/index.html');
 page.setDefaultTimeout(3000);
 const click=id=>page.locator(id).click();
 assert(await page.locator('.hero').count());
 await click('#connect');await click('summary');await page.fill('#devicePass','local-test-sample');await click('#device');await page.locator('#settings').waitFor({state:'hidden'});
 for(let [kind,amount,m] of [['수입','100000','채널 수입 예시'],['대납','7000','코트 예약'],['정산 입금','5000','코트 정산'],['지출','9000','카페'],['카드대금','9000','카드 출금'],['이체','10000','내 계좌'],['환불','1000','취소']]){
 await click('#create');await page.fill('#amount',amount);await page.fill('#merchant',m);await page.selectOption('#kind',kind);await click('#submit');
 }
 assert.equal(await page.textContent('.hero strong'),'8,000원');assert(!await page.evaluate(()=>localStorage.getItem('bul-money.v1').includes('카페')));
 await click('nav [data-page="2"]');
 assert.equal(await page.locator('.slot b').first().textContent(),'2,000원');
 await click('nav [data-page="0"]');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:path.join(process.env.TEMP||'/tmp','bul-check-'+width+'.png')});
 await click('nav [data-page="1"]');
 assert.equal(await page.locator('.item').count(),7);
 await click('.item:first-child');await click('#remove');await click('#yes');
 assert.equal(await page.locator('.item').count(),6);
 await page.reload();await click('#connect');await click('summary');await page.fill('#devicePass','local-test-sample');await click('#device');await page.locator('#settings').waitFor({state:'hidden'});
 assert.equal(await page.textContent('.hero strong'),'9,000원');
 const sample='[신한카드] 승인 2025.12.03 14:00 9,000원 가상가맹점 누적 100,000원';
 const share=async s=>page.evaluate(b=>window.reviewSharedText(b),Buffer.from(s).toString('base64'));
 assert(await share(sample));
 assert.equal(await page.inputValue('#amount'),'9000');assert.equal(await page.inputValue('#source'),'신한카드');
 assert.equal(await page.inputValue('#date'),'2025-12-03');assert.equal(await page.inputValue('#merchant'),'');
 assert.equal(await share('토스 8,000원 출금'),false);await click('#editor .cross');
 await click('#manage');await click('#openImport');await page.fill('#snippet','인증번호 123456 출금 100원');await click('#parse');
 assert.equal(await page.inputValue('#snippet'),'');assert(await page.isVisible('#importError'));
 await page.fill('#snippet','토스뱅크 입금 15,000원 잔액 89,000원');await click('#parse');
 assert.equal(await page.inputValue('#amount'),'15000');assert.equal(await page.inputValue('#source'),'토스뱅크');
 assert.equal(await page.inputValue('#kind'),'');await click('#editor .cross');
 await click('#manage');await click('#openImport');await page.fill('#snippet','카카오페이 2,500원 결제취소');await click('#parse');
 assert.equal(await page.inputValue('#kind'),'환불');assert.equal(await page.inputValue('#source'),'카카오페이');
 await page.fill('#merchant','시범거래');await click('#submit');await page.waitForSelector('#editor',{state:'hidden'});
 await click('nav [data-page="1"]');assert.equal(await page.locator('.item').count(),7);
 await click('#manage');await click('#openImport');await page.screenshot({path:path.join(process.env.TEMP||'/tmp','bul-paste-'+width+'.png')});
 await click('#importDialog .cross');
 await click('nav [data-page="0"]');
 const before=await page.innerText('.hero strong');
 page.on('dialog',d=>d.accept());
 for(let j=0;j<2;j++){
  await click('#create');await page.fill('#amount','7123');await page.fill('#merchant','가상 공방');
  await page.selectOption('#kind','지출');await click('#submit');await page.waitForSelector('#editor',{state:'hidden'})
 }
 await click('.reviewBar');assert.equal(await page.locator('.reviewLine').count(),2);
 await page.screenshot({path:path.join(process.env.TEMP||'/tmp','bul-review-'+width+'.png')});
 await click('[data-target="1"]');await click('#reviewYes');await page.waitForSelector('#reviewConfirm',{state:'hidden'});
 assert(!await page.evaluate(()=>localStorage.getItem('bul-money.v1').includes('가상 공방')));
 await page.reload();await click('#connect');await click('summary');await page.fill('#devicePass','local-test-sample');await click('#device');await page.locator('#settings').waitFor({state:'hidden'});
 const val=v=>Number(v.replace(/[^0-9-]/g,''));
 assert.equal(val(await page.innerText('.hero strong')),val(before)+7123);
 await click('#manage');await click('#manageReview');await click('[data-review-mode="out"]');
 assert.equal(await page.locator('.reviewLine').count(),1);await click('[data-target="0"]');await click('#reviewYes');
 await page.waitForSelector('#reviewConfirm',{state:'hidden'});await click('nav [data-page="0"]');
 assert.equal(val(await page.innerText('.hero strong')),val(before)+14246);
 assert.deepStrictEqual(errors,[]);
 console.log(width,'passed')
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
