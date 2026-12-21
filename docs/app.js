'use strict';
// Public Firebase web identifier, never an Admin credential.
const apiKey='AIzaSyDAeXb7_I6_r1kT9KV4YiJQT693vkNcWfY', base='https://firestore.googleapis.com/v1/projects/bul-money/databases/(default)/documents/users/';

const $=s=>document.getElementById(s), txt=v=>String(v).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const won=n=>Math.round(n).toLocaleString('ko-KR')+'원', dateK=(ms=Date.now())=>new Date(ms+32400000).toISOString().slice(0,10);
const labels=['한눈에','거래 내역','대납 정산','월간 분석'];
const types=['지출','수입','이체','카드대금','대납','정산 입금','환불','저축','가족 자금','대납 환불'];
const methods=['신한카드','신한은행','토스뱅크','현대카드','카카오페이','네이버페이','현금','기타'];
const cats={'수입':['유튜브','협찬','배당','이자','기타 수입'],'지출':['식비','쇼핑','생활','교통','주거','교육','보험','테니스','제작비','구독','기타'],'대납':['클럽 A','클럽 B','가족','기타 대납']};
cats['환불']=cats['지출'];cats['정산 입금']=cats['대납'];cats['대납 환불']=cats['대납'];
const opts=list=>list.map(s=>'<option>'+txt(s)+'</option>').join('');
const paths=['M3 11 12 3l9 8v10h-6v-7H9v7H3z','M5 3h14v18l-4-2-3 2-3-2-4 2zM8 8h8M8 12h6','M3 8h17l-4-4M21 16H4l4 4','M4 20V10m8 10V4m8 16V7','M12 4v16M5 13l7 7 7-7','M12 20V4M5 11l7-7 7 7','M4 4h16v16H4zM4 9h16M9 4v16','M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 6v6l4 2'];
function icon(i,size=20){return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[i]+'"/></svg>'}
let vault=null,salt=null;
let month=dateK().slice(0,7), tab=0, filter='전체', records=[], mode='', auth=null, active=null, pending=null, busy=false, syncTime='', generation=0;
const storage='bul-money.v1',report=s=>$('status').textContent=s;
const total=(list,kind)=>list.filter(r=>r.kind===kind).reduce((s,r)=>s+r.amount,0);
const expense=a=>total(a,'지출')-total(a,'환불');
const owing=a=>total(a,'대납')-total(a,'정산 입금')-total(a,'대납 환불');
function valid(r){return /^[a-f0-9]{32}$/.test(r.id)&&types.includes(r.kind)&&Number.isSafeInteger(r.amount)&&r.amount>=1&&r.amount<=999999999999&&methods.includes(r.source)&&typeof r.merchant==='string'&&r.merchant.length<=48&&r.merchant.trim().length&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&!isNaN(Date.parse(r.date))&&new Date(r.date).toISOString().startsWith(r.date)&&(cats[r.kind]||[r.kind]).includes(r.cat)&&Number.isSafeInteger(r.created)}
function move(n){const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,7)}
function nav(t){tab=t;filter='전체';render();window.scrollTo(0,0)}
function slot(i,label,amount){return '<div class="slot"><div class="label">'+icon(i)+txt(label)+'</div><b>'+won(amount)+'</b></div>'}
function empty(msg,desc){return '<div class="empty">'+icon(1,36)+'<b>'+msg+'</b><small>'+desc+'</small></div>'}
function items(a){return a.map(r=>{
 const pos=['수입','환불','정산 입금','대납 환불'].includes(r.kind),neg=['지출','대납'].includes(r.kind);
 return '<button class="item" data-edit="'+r.id+'"><span class="ico">'+icon(pos?4:neg?5:2)+'</span><span class="desc"><strong>'+txt(r.merchant)+'</strong><small>'+r.date.slice(5).replace('-','.')+' · '+txt(r.source)+' · '+txt(r.cat)+(r.cat!==r.kind?' · '+txt(r.kind):'')+'</small></span><b class="'+(pos?'pos':neg?'':'other')+'">'+(pos?'+':neg?'−':'')+won(r.amount)+'</b></button>'
}).join('')||empty('표시할 거래가 없어요',mode?'거래를 기록하거나 다른 달을 선택해 보세요.':'계정을 연결하거나 이 기기에서 시작하세요.')}
function chart(){
 const months=Array.from({length:6},(_,i)=>move(i-5)), v=months.map(m=>expense(records.filter(r=>r.date.startsWith(m)))),top=Math.max(...v,1);
 return '<section class="box"><div class="row"><h2>월별 생활비</h2><small>최근 6개월</small></div><div class="chart">'+months.map((m,i)=>'<div class="col" title="'+won(v[i])+'"><div style="height:'+Math.max(4,105*v[i]/top)+'px"></div>'+Number(m.slice(5))+'월</div>').join('')+'</div><div class="row"><small>지난달 대비</small><b>'+(v[5]>v[4]?'+':'')+won(v[5]-v[4])+'</b></div></section>'
}
function render(){
 $('nav').innerHTML=labels.map((s,i)=>'<button data-page="'+i+'" class="'+(i===tab?'on':'')+'">'+icon(i)+s+'</button>').join('');
 $('connect').className=mode==='cloud'?'live':'';
 $('connect').querySelector('span').textContent=mode==='cloud'?'내 계정':mode?'기기 모드':'계정 연결';
 $('month').textContent=month.slice(0,4)+'년 '+Number(month.slice(5))+'월';
 const a=records.filter(r=>r.date.startsWith(month)).sort((x,y)=>y.date.localeCompare(x.date)||y.created-x.created);
 const income=total(a,'수입'),spend=expense(a),all=records.filter(r=>r.date.slice(0,7)<=month);
 const hero='<section class="hero"><div class="row"><span>수입에서 생활비를 뺀 금액</span><span class="tag">월간 요약</span></div><strong>'+won(income-spend)+'</strong><div class="metrics"><div><span>실제 수입</span><b class="lime">'+won(income)+'</b></div><div><span>개인 지출</span><b>'+won(spend)+'</b></div></div></section>';
 const club='<section class="box"><div class="row"><h2>따로 보는 돈</h2><button class="link" data-page="2">정산 보기 ›</button></div>'+slot(2,'누적 대납 차액',owing(all))+slot(6,'이번 달 저축',total(a,'저축'))+slot(1,'이번 달 카드대금',total(a,'카드대금'))+'</section>';
 if(!mode)report('아직 연결된 장부가 없습니다. 계정 연결에서 기록 방법을 선택하세요.');
 else if(mode==='local') report('이 기기에만 저장 중 · 다른 기기에서는 보이지 않아요.');
 else if(syncTime) report('최근 동기화 '+syncTime+' · 불양TV 개인 장부');
 const box=$('content');
 if(tab===0)box.innerHTML='<div class="grid">'+hero+club+'<section class="box"><div class="row"><h2>최근 거래</h2><button class="link" data-page="1">모두 보기 ›</button></div>'+items(a.slice(0,5))+'</section>'+chart()+'</div>';
 if(tab===1){
 box.innerHTML='<section class="box tall"><div class="row"><h2>거래 내역</h2><small>'+a.length+'건</small></div><input class="search" id="search" type="search" placeholder="내용, 결제 수단, 분류 검색"><div class="segment">'+['전체',...types].map(s=>'<button data-filter="'+s+'" class="'+(s===filter?'on':'')+'">'+s+'</button>').join('')+'</div><div id="entries"></div></section>';
 const show=()=>{$('entries').innerHTML=items(a.filter(r=>(filter==='전체'||filter===r.kind)&&[r.merchant,r.source,r.cat].some(f=>f.includes($('search').value.trim()))))};
 $('search').oninput=show;show()
 }
 if(tab===2)box.innerHTML='<div class="grid"><section class="box"><h2>대납과 정산</h2><p class="muted">기록을 시작한 뒤 선택한 달까지의 대납에서 환불과 정산 입금을 뺀 차액입니다. 시차나 누락이 있으면 실제 받을 금액과 다를 수 있어요.</p>'+cats['대납'].map(s=>slot(2,s,owing(all.filter(r=>r.cat===s)))).join('')+'</section><section class="box"><h2>이달의 정산 거래</h2>'+items(a.filter(r=>cats[r.kind]===cats['대납']))+'</section></div>';
 if(tab===3){
 const groups=cats['지출'].map(c=>[c,expense(a.filter(r=>r.cat===c))]).filter(x=>x[1]).sort((x,y)=>y[1]-x[1]);
 box.innerHTML='<div class="grid"><section class="box"><h2>분류별 개인 지출</h2>'+(groups.map(([c,n])=>'<div class="catrow"><div class="row"><span>'+c+'</span><b>'+won(n)+'</b></div><div class="stripe"><div style="width:'+Math.min(100,Math.max(0,n*100/Math.max(1,spend)))+'%"></div></div></div>').join('')||empty('개인 지출 기록이 없어요','이체, 카드대금, 대납은 제외합니다.'))+'</section>'+chart()+'<section class="box"><h2>수입 구성</h2>'+cats['수입'].map(c=>slot(4,c,total(a.filter(r=>r.cat===c),'수입'))).join('')+'</section></div>'
 }
}

async function request(url,method='GET',body,bearer){
 const res=await fetch(url,{method,headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},cache:'no-store',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
 if(!res.ok){const e=Error('HTTP '+res.status);e.status=res.status;throw e}
 return res.json()
}
function error(e){return e.status===403?'장부 접근이 거부됐어요. 소유자 설정과 Firestore 규칙을 확인해 주세요.':e.status===400?'이메일과 앱 비밀번호 또는 Firebase 설정을 확인해 주세요.':e.status===401?'로그인이 만료됐어요. 장부를 닫고 다시 로그인하세요.':e.status===404?'아직 데이터베이스가 준비되지 않았어요.':e.status===409||e.status===412?'다른 기기에서 거래가 바뀌었어요. 다시 동기화해 주세요.':'처리하지 못했어요. 네트워크와 장부 설정을 확인하세요.'}
function unpack(doc){
 const r={}; for(const [k,f] of Object.entries(doc.fields||{}))if(['amount','created','kind','source','cat','merchant','date'].includes(k))r[k]=f.integerValue!==undefined?Number(f.integerValue):f.stringValue;
 r.id=doc.name.split('/').pop();r.version=doc.updateTime;
 if(!valid(r))throw Error('invalid row');return r
}
async function token(){
 const a=auth;
 if(Date.now()>=a.expire){
 const res=await fetch('https://securetoken.googleapis.com/v1/token?key='+apiKey,{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',refresh_token:a.refresh}),signal:AbortSignal.timeout(15000)});if(!res.ok)throw Object.assign(Error(),{status:401});const t=await res.json();
 if(a!==auth)throw Error('closed');
 Object.assign(a,{id:t.id_token,refresh:t.refresh_token,expire:Date.now()+3300000})
 }
 return a.id
}
const encode=new TextEncoder();
const randomBytes=len=>crypto.getRandomValues(new Uint8Array(len));
async function openVault(pass){
 const prior=localStorage.getItem(storage);
 const saltBytes=prior?new Uint8Array(JSON.parse(prior).salt):randomBytes(16);
 const material=await crypto.subtle.importKey('raw',encode.encode(pass),'PBKDF2',false,['deriveKey']);
 vault=await crypto.subtle.deriveKey({name:'PBKDF2',salt:saltBytes,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 salt=saltBytes;
 if(!prior){if(localStorage.getItem(storage))throw Error();await persist([])}
}
async function persist(rows){
 const iv=randomBytes(12), data=await crypto.subtle.encrypt({name:'AES-GCM',iv},vault,encode.encode(JSON.stringify(rows)));
 localStorage.setItem(storage,JSON.stringify({salt:Array.from(salt),iv:Array.from(iv),data:Array.from(new Uint8Array(data))}))
}
async function localData(){
 const entry=JSON.parse(localStorage.getItem(storage));
 const decrypted=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(entry.iv)},vault,new Uint8Array(entry.data));
 const rows=JSON.parse(new TextDecoder().decode(decrypted));
 if(!Array.isArray(rows)||!rows.every(valid))throw Error('local');return rows
}
async function reload(){
 const g=generation;
 if(mode==='local'){const data=await localData();if(g!==generation)return;records=data}
 if(mode==='cloud'){
  const uri=auth.uri,rows=[];let cursor='';
  const tok=await token();
  do{
   let page=await request(uri+'?pageSize=500'+(cursor?'&pageToken='+encodeURIComponent(cursor):''),'GET',null,tok);
   rows.push(...(page.documents||[]).map(unpack));cursor=page.nextPageToken;
  }while(cursor&&g===generation);
  if(g!==generation)return;
  records=rows;syncTime=new Date().toLocaleTimeString('ko-KR')
 }
 render()
}
async function sync(){
 if(busy||!mode)return;
 busy=true;try{await reload();$('notice').textContent=''}catch(e){syncTime='';report(error(e));$('notice').textContent=error(e)}finally{busy=false}
}
function closeBook(){
 generation++;auth=null;vault=null;salt=null;mode='';records=[];active=null;syncTime='';tab=0;$('login').reset();$('form').reset();$('ident').textContent='';render()
}
function settings(){
 $('signin').hidden=!!mode;$('signed').hidden=!mode;$('refresh').hidden=mode!=='cloud';
 $('ident').textContent=mode==='cloud'?'Firebase에 연결됨 · '+auth.email:'이 기기에만 저장 중';
 $('notice').textContent='';$('devicePass').value='';$('localForm').open=false;
 try{$('device').textContent=localStorage.getItem(storage)?'장부 잠금 해제':'새 기기 장부 만들기'}catch{}
 $('settings').showModal()
}
function connected(){ $('settings').close();$('login').reset();if(pending)edit() }
$('localLogin').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;
 try{await openVault($('devicePass').value);records=await localData();if(!$('settings').open){closeBook();return}mode='local';render();connected()}
 catch{vault=null;$('notice').textContent='기기 암호 또는 브라우저 저장소를 확인해 주세요.'}
 finally{$('devicePass').value='';busy=false}};
$('login').onsubmit=async e=>{
 e.preventDefault();if(busy)return;busy=true;$('notice').textContent='확인 중…';
 try{
 const info=await request('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+apiKey,'POST',{email:$('email').value.trim(),password:$('password').value,returnSecureToken:true});
 if(!$('settings').open)return;
 auth={email:info.email,id:info.idToken,refresh:info.refreshToken,expire:Date.now()+3300000,uri:base+encodeURIComponent(info.localId)+'/entries'};
 mode='cloud';await reload();connected()
 }catch(e){closeBook();$('notice').textContent=error(e)}finally{busy=false;$('password').value=''}
};
$('logout').onclick=()=>{if(!busy){closeBook();$('settings').close()}};
$('settings').onclose=()=>{$('password').value='';$('devicePass').value=''};
$('refresh').onclick=sync;
$('connect').onclick=settings;
$('help').onclick=()=>$('info').showModal();
function updateCats(){
 const k=$('kind').value;
 $('cat').innerHTML=opts(cats[k]||[k]);$('catlabel').hidden=!cats[k];
 $('hint').textContent=({'이체':'본인 계좌 이동·간편결제 충전은 지출에 더하지 않습니다.','대납':'공동 비용을 먼저 냈을 때 선택하세요.','정산 입금':'대납 차액에서만 차감합니다.','환불':'개인 지출에서 차감합니다. 공용 비용은 대납 환불로 기록하세요.','카드대금':'승인 내역과 중복되지 않도록 개인 지출에서 제외합니다.'})[k]||''
}
$('kind').innerHTML=opts(types);$('source').innerHTML=opts(methods);$('kind').onchange=updateCats;
function edit(r){
 if(!mode){settings();return}
 active=r||null;
 $('warning').textContent='';$('editTitle').textContent=r?'거래 수정':pending?'알림 확인':'거래 기록';$('remove').hidden=!r;
 $('origin').textContent=mode==='cloud'?'저장을 누르면 이 항목을 개인 Firebase 장부에 반영합니다.':'이 기기의 브라우저 저장소에 기록합니다.';
 $('amount').value=r?.amount||pending?.amount||'';$('merchant').value=r?.merchant||'';
 $('date').value=r?.date||pending?.date||dateK();
 $('source').value=r?.source||pending?.source||methods[0];
 $('kind').value=r?.kind||pending?.kind||types[0];updateCats();if(r)$('cat').value=r.cat;
 $('editor').showModal()
}
$('create').onclick=()=>edit();
$('editor').onclose=()=>{pending=null;active=null};
$('merchant').onchange=()=>{
 if(active)return;
 const s=$('merchant').value;
 if(/코트 예약|코트비|테니스공/.test(s)&&$('kind').value==='지출'){
 $('kind').value='대납';updateCats();$('cat').value=/테니스공/.test(s)?'클럽 A':'기타 대납';$('hint').textContent='클럽 대납으로 추정했어요. 소속과 금액을 확인하세요.'
 }else if(/구글|Google Ireland|유튜브/i.test(s)&&$('kind').value==='수입')$('cat').value='유튜브';
 else if(/레슨|테니스|클럽회비/.test(s)&&$('kind').value==='지출')$('cat').value='테니스'
};
function uid(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')}
async function change(r,del){
 if(busy){$('warning').textContent='동기화가 끝나면 다시 눌러 주세요.';return}
 if(!valid(r)||/(\d[\s-]*){10,}|비밀번호|인증번호|OTP/i.test(r.merchant)){$('warning').textContent='내용과 금액을 확인하고 개인정보를 제외해 주세요.';return}
 busy=true;$('submit').disabled=true;$('remove').disabled=true;
 try{
 let list=mode==='local'?await localData():records;
 if(mode==='cloud'){
 const cond=active?'updateTime='+encodeURIComponent(active.version):'exists=false';
 const uri=auth.uri+'/'+r.id+'?currentDocument.'+cond;
 const fields={};for(const k of ['amount','created','date','merchant','kind','source','cat'])fields[k]=typeof r[k]==='number'?{integerValue:String(r[k])}:{stringValue:r[k]};
 const resp=await request(uri,del?'DELETE':'PATCH',del?null:{fields},await token());if(!del)r=unpack(resp)
 }
 let updated=list.filter(x=>x.id!==r.id);if(!del)updated.push(r);
 if(mode==='local')await persist(updated);
 records=updated;$('editor').close();month=r.date.slice(0,7);filter='전체';render()
 }catch(e){$('warning').textContent=error(e)}finally{busy=false;$('submit').disabled=false;$('remove').disabled=false}
}
$('form').onsubmit=e=>{
 e.preventDefault();const val=$('amount').value.replaceAll(',','').trim();
 if(!/^\d{1,12}$/.test(val)){$('warning').textContent='원 단위 정수 금액을 확인하세요.';return}
 const r={id:active?.id||uid(),created:active?.created||Date.now(),amount:Number(val)};
 for(const k of ['date','kind','source','cat','merchant'])r[k]=$(k).value.trim();
 if(!active&&records.some(x=>x.date===r.date&&x.amount===r.amount&&x.source===r.source&&x.kind===r.kind)&&!window.confirm('같은 날짜, 결제 수단, 구분, 금액의 거래가 있어요. 별도 거래가 맞나요?'))return;
 change(r,false)
};
$('remove').onclick=()=>$('confirm').showModal();$('cancel').onclick=()=>$('confirm').close();
$('yes').onclick=()=>{$('confirm').close();if(active)change(active,true)};
$('prev').onclick=()=>{month=move(-1);render()};$('next').onclick=()=>{month=move(1);render()};$('month').onclick=()=>{month=dateK().slice(0,7);render()};
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.classList.contains('cross')){if(!busy)b.closest('dialog').close();return}
 if(b.dataset.page!==undefined)nav(+b.dataset.page);
 if(b.dataset.filter){filter=b.dataset.filter;render()}
 if(b.dataset.edit)edit(records.find(x=>x.id===b.dataset.edit))
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&mode&&!document.querySelector('dialog[open]'))sync()});
window.addEventListener('storage',e=>{if(e.key===storage&&mode==='local')sync()});
window.onReviewedAlert=(source,kind,amount,date)=>{
 if(!methods.includes(source)||!types.includes(kind)||!Number.isSafeInteger(amount)||amount<1||amount>999999999999||!/^\d{4}-\d{2}-\d{2}$/.test(date)||document.querySelector('dialog[open]'))return false;
 pending={source,kind,amount,date};edit();return true
};
render();
