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
 assert.equal(await page.textContent('.hero strong'),'92,000원');assert(!await page.evaluate(()=>localStorage.getItem('bul-money.v1').includes('카페')));
 assert.equal(await page.locator('.slot b').first().textContent(),'2,000원');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:path.join(process.env.TEMP||'/tmp','bul-check-'+width+'.png')});
 await click('nav [data-page="1"]');
 assert.equal(await page.locator('.item').count(),7);
 await click('.item:first-child');await click('#remove');await click('#yes');
 assert.equal(await page.locator('.item').count(),6);
 await page.reload();await click('#connect');await click('summary');await page.fill('#devicePass','local-test-sample');await click('#device');await page.locator('#settings').waitFor({state:'hidden'});
 assert.equal(await page.textContent('.hero strong'),'91,000원');
 await page.evaluate(()=>window.onReviewedAlert('신한카드','지출',9000,'2026-12-03'));
 assert.equal(await page.inputValue('#amount'),'9000');
 assert.deepStrictEqual(errors,[]);
 console.log(width,'passed')
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
