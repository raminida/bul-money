'use strict';
// Public Firebase web identifier, never an Admin credential.
const apiKey='AIzaSyDAeXb7_I6_r1kT9KV4YiJQT693vkNcWfY', base='https://firestore.googleapis.com/v1/projects/bul-money/databases/(default)/documents/users/';

const $=s=>document.getElementById(s), txt=v=>String(v).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const won=n=>Math.round(n).toLocaleString('ko-KR')+'원', dateK=(ms=Date.now())=>new Date(ms+32400000).toISOString().slice(0,10);
const labels=['한눈에','거래 내역','카드·정산','월간 분석','수입 예측'];
const types=['지출','수입','이체','카드대금','대납','정산 입금','환불','저축','가족 자금','대납 환불'];
const methods=['신한카드','신한은행','토스뱅크','현대카드','카카오페이','네이버페이','현금','기타'];
const cats={'수입':['유튜브','협찬','배당','이자','기타 수입'],'지출':['식비','쇼핑','생활','교통','주거','교육','보험','테니스','제작비','구독','기타'],'대납':['클럽 A','클럽 B','가족','기타 대납']};
const bankNames=['신한은행','토스뱅크'];
const isBank=source=>bankNames.includes(source);
const bankExpenses=['아파트 월세','사무실 월세','지역화폐 충전','네이버페이 충전','당근페이 충전','토스페이 충전'];
cats['지출'].splice(-1,0,...bankExpenses);
cats['이체']=['이체','본인 계좌 이동','코트 환불','충전금 사용','기타 이체'];
const bankPresets=[
 ['이체','본인 계좌 이동'],...bankExpenses.map(c=>['지출',c]),
 ['대납','기타 대납'],['대납 환불','기타 대납'],['이체','코트 환불'],['이체','충전금 사용'],['정산 입금','기타 대납']
];
const pendingBank=r=>isBank(r.source)&&r.kind==='이체'&&r.cat==='이체';
cats['환불']=cats['지출'];cats['정산 입금']=cats['대납'];cats['대납 환불']=cats['대납'];
const opts=list=>list.map(s=>'<option>'+txt(s)+'</option>').join('');
const paths=['M3 11 12 3l9 8v10h-6v-7H9v7H3z','M5 3h14v18l-4-2-3 2-3-2-4 2zM8 8h8M8 12h6','M3 8h17l-4-4M21 16H4l4 4','M4 20V10m8 10V4m8 16V7','M12 4v16M5 13l7 7 7-7','M12 20V4M5 11l7-7 7 7','M4 4h16v16H4zM4 9h16M9 4v16','M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M12 6v6l4 2'];
function icon(i,size=20){return '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[i]+'"/></svg>'}
let vault=null,salt=null;
let month=dateK().slice(0,7), tab=0, filter='전체', records=[], mode='', auth=null, active=null, pending=null, busy=false, syncTime='', generation=0;
const storage='bul-money.v1',report=s=>$('status').textContent=s;
const total=(list,kind)=>list.filter(r=>r.kind===kind).reduce((s,r)=>s+r.amount,0);
const outKind=k=>k==='지출'||k==='대납';
const expense=a=>total(a,'지출')-total(a,'환불');
// Apply owner rules to the view without changing stored fields, versions or identity.
function ledgerView(r){
 // Bank entries are classified at import. Saved decisions take precedence over name hints.
 if(isBank(r.source))return r;
 const text=r.merchant.replace(/[\s·\-()]/g,'');
 const court=/코트예약|코트대납|코트비환불/.test(text);
 if(court&&['수입','환불','지출'].includes(r.kind))
  return {...r,kind:r.kind==='지출'?'대납':'대납 환불',cat:'기타 대납'};
 if(r.kind!=='수입')return r;
 if(/카카오(?:뱅크|은행)?모임(?:통장|계좌)/.test(text))return {...r,kind:'정산 입금',cat:'기타 대납'};
 if(/클럽정산|코트비정산/.test(text))return {...r,kind:'정산 입금',cat:'기타 대납'};
 if(mode==='cloud'&&auth?.device&&session?.settlement?.(r.merchant))return {...r,kind:'정산 입금',cat:'클럽 B'};
 return r
}
const owing=a=>total(a,'대납')-total(a,'정산 입금')-total(a,'대납 환불');
// Preserve entry identity and the original category across reviews and reimports.
const reviewFlag=r=>r.kind==='지출'&&typeof r.cat==='string'?(r.cat.startsWith('제외·')?'out':r.cat.startsWith('유지·')?'ok':''):'';
const unflag=r=>reviewFlag(r)?{...r,cat:r.cat.slice(3)}:r;
let reviewMode='pending',decision=null,reviewList=[];
const nameKey=r=>r.merchant.normalize('NFKC').toLowerCase().replace(/주식회사|\(주\)/g,'').replace(/[^\p{L}\p{N}]/gu,'');
function sameShop(x,y){
 const a=nameKey(x),b=nameKey(y),n=Math.min(a.length,b.length);
 if(!n)return false;
 if(a===b)return true;
 return n>=4&&n>=.7*Math.max(a.length,b.length)&&(a.startsWith(b)||b.startsWith(a))&&!/\d/.test((a.length>b.length?a:b).slice(n))
}
function sameMinutePair(g){
 if(g.length!==2)return false;
 const [x,y]=g,[a,b]=g.map(r=>matchedCards.get(r.id));
 return !!(x.id!==y.id&&a?.sameMinute&&b?.sameMinute&&a.key===b.key&&a.card===b.card&&
  x.date===y.date&&x.amount===y.amount&&x.merchant===y.merchant&&
  g.every(r=>!isBank(r.source)&&r.kind==='지출'&&cardOf(r)===a.card&&
   matchedCards.get(r.id).merchant===r.merchant&&matchedCards.get(r.id).date===r.date&&matchedCards.get(r.id).amount===r.amount))
}
function reviewGroups(viewed){
 const flags=new Map(records.map(r=>[r.id,reviewFlag(r)])),buckets=new Map(),pending=[],out=[],ok=[];
 for(const r of viewed){
  const flag=flags.get(r.id);
  if(flag==='out'){out.push([r]);continue}
  if(flag==='ok')ok.push([r]);
  if(r.kind!=='지출')continue;
  const key=r.date+'|'+r.amount;
  if(!buckets.has(key))buckets.set(key,[]);
  buckets.get(key).push(r)
 }
 for(const bucket of buckets.values()){
  if(bucket.length<2)continue;
  const sets=[];
  for(const r of bucket.sort((x,y)=>nameKey(y).length-nameKey(x).length||x.id.localeCompare(y.id))){
   const set=sets.find(g=>g.every(t=>sameShop(t,r)));
   if(set)set.push(r);else sets.push([r])
  }
  for(const g of sets)if(g.length>1&&g.some(r=>!flags.get(r.id)))pending.push(g)
 }
 for(const groups of [pending,out,ok])groups.sort((x,y)=>y[0].date.localeCompare(x[0].date));
 return {pending,out,ok,flags}
}
function reviewPanel(groups){
 const titles={pending:'확인 필요',out:'제외됨',ok:'정상'};
 reviewList=groups[reviewMode];
 const tabs=Object.keys(titles).map(k=>'<button data-review-mode="'+k+'" aria-pressed="'+(reviewMode===k)+'">'+titles[k]+' '+groups[k].length+(k==='pending'?'묶음':'건')+'</button>').join('');
 const panels=reviewList.map((g,i)=>{
  const check=reviewMode==='pending',r=g[0];
  const rows=g.map((t,j)=>{
   const label=check?'이 건 제외':reviewMode==='out'?'복원':'다시 검토';
   return '<div class="reviewLine"><div><b>'+txt(t.merchant)+'</b><small>'+(check?(j+1)+'번 · ':'')+txt(cardOf(t)||t.source)+' · '+txt(displayCat(t))+(check&&groups.flags.get(t.id)==='ok'?' · 정상 확인함':'')+'</small></div><button class="secondary" data-decide="'+i+'" data-target="'+j+'">'+label+'</button></div>'
  }).join('');
  return '<article class="box reviewGroup"><div class="row"><b>'+r.date+'</b><strong>'+won(r.amount)+(check?' × '+g.length:'')+'</strong></div>'+(check&&sameMinutePair(g)?'<p class="muted">같은 카드 · 같은 분에 기록된 결제 2건</p>':'')+rows+(check?'<button class="link" data-decide="'+i+'">모두 정상 결제</button>':'')+'</article>'
 }).join('');
 const info=reviewMode==='pending'?'날짜와 금액이 같고 상호가 같거나 일부만 짧게 표시된 개인 지출입니다. 시각 표시가 없는 경우에는 날짜만 확인됐어요. 카드 승인 내역과 비교해 주세요.':reviewMode==='out'?'제외한 지출 합계 '+won(groups.out.reduce((s,[r])=>s+r.amount,0))+' · 복원하면 해당 월 지출에 다시 더해요.':'각각 결제한 것으로 확인한 거래입니다. 다시 검토해도 금액은 바뀌지 않아요.';
 return '<section class="reviewPanel"><div class="row"><h2>중복 검토 · 전체 기간</h2><button class="link" data-page="1">거래 내역 ›</button></div><div class="reviewTabs">'+tabs+'</div><p>'+info+'</p>'+(mode==='cloud'?'<small>처음 저장하기 전에 휴대폰 앱도 1.9.0 이상으로 업데이트해 주세요. 이전 버전에서는 검토한 장부를 읽지 못할 수 있어요.</small>':'')+'<div class="reviewGrid">'+(panels||empty('해당 거래가 없어요','다른 검토 상태도 확인해 보세요.'))+'</div></section>'
}
function askReview(b){
 if(busy){report('동기화가 끝나면 다시 눌러 주세요.');return}
 const group=reviewList[+b.dataset.decide],target=b.dataset.target;
 if(!group||!mode||tab!==5)return;
 const rows=group.map(t=>records.find(r=>r.id===t.id)),selected=target===undefined?null:rows[+target];
 if(rows.some(r=>!r||r.kind!=='지출'))return;
 const flag=reviewMode==='pending'?(selected?'out':'ok'):'';
 if(flag==='out'&&rows.length<2)return;
 decision={rows,selected,flag,g:generation};
 const restore=reviewMode==='out',r=selected||rows[0];
 $('reviewTitle').textContent=flag==='out'?'이 한 건을 지출에서 제외할까요?':flag==='ok'?'모두 실제 결제인가요?':restore?'지출에 다시 포함할까요?':'정상 표시를 해제할까요?';
 $('reviewItem').textContent=r.date+' · '+(flag==='out'?(+target+1)+'번 · ':'')+r.merchant+' · '+(selected?(cardOf(r)||r.source):rows.length+'건')+' · '+won(r.amount);
 $('reviewEffect').textContent=(flag==='out'?'해당 월 지출이 '+won(r.amount)+' 줄어듭니다. 나머지 '+(rows.length-1)+'건은 유지합니다.':restore?'해당 월 지출이 '+won(r.amount)+' 늘어납니다.':'지출 합계는 그대로입니다.')+' 원본 가계부와 카드 승인 내역은 변경하지 않습니다.';
 $('reviewYes').textContent=flag==='out'?'지출에서 제외':flag==='ok'?'모두 정상':restore?'복원':'다시 검토';
 $('reviewError').textContent='';$('reviewConfirm').showModal()
}
async function saveReview(){
 if(busy||!decision||decision.g!==generation||!mode)return;
 const {rows,selected,flag,g}=decision,button=$('reviewYes');
 busy=true;button.disabled=true;$('reviewCancel').disabled=true;
 try{
  const changed=new Map(),list=mode==='local'?await localData():records;
  for(const old of rows){
   const current=list.find(t=>t.id===old.id);
   if(!current||current.version!==old.version||entryKeys.some(k=>current[k]!==old[k]))throw Object.assign(Error(),{status:412});
   const cat=selected&&selected.id!==old.id?old.cat:(flag==='out'?'제외·':flag==='ok'?'유지·':'')+unflag(old).cat;
   changed.set(old.id,{...old,cat})
  }
  if(g!==generation)return;
  if(mode==='cloud'){
   // Guard retained rows atomically so two clients cannot exclude opposite copies.
   const path=decodeURIComponent(new URL(auth.uri).pathname.slice(4))+'/';
   const writes=rows.map(r=>({update:{name:path+r.id,fields:{cat:{stringValue:changed.get(r.id).cat}}},updateMask:{fieldPaths:['cat']},currentDocument:{updateTime:r.version}}));
   const bearer=await token();
   if(g!==generation)return;
   const result=await request(base.slice(0,-'/users/'.length)+':commit','POST',{writes},bearer);
   if(result?.writeResults?.length!==rows.length)incomplete();
   rows.forEach((r,i)=>{
    const v=result.writeResults[i].updateTime;
    if(!Number.isFinite(Date.parse(v)))incomplete();
    changed.get(r.id).version=v
   })
  }
  const next=list.map(r=>changed.get(r.id)||r);
  if(mode==='local')await persist(next);
  if(g!==generation)return;
  records=next;decision=null;$('reviewConfirm').close();render();
  report(flag==='out'?'지출에서 1건 제외했어요. 제외됨에서 복원할 수 있어요.':'검토 결과를 저장했어요.')
 }catch(e){
  if(g===generation)$('reviewError').textContent=error(e)+' 저장 여부를 확인하려면 창을 닫고 동기화해 주세요.'
 }finally{busy=false;button.disabled=false;$('reviewCancel').disabled=false}
}
$('reviewCancel').onclick=()=>$('reviewConfirm').close();
$('reviewConfirm').oncancel=e=>{if(busy)e.preventDefault()};
$('reviewConfirm').onclose=()=>{decision=null};
$('reviewYes').onclick=saveReview;
function valid(r){return /^[a-f0-9]{32}$/.test(r.id)&&types.includes(r.kind)&&Number.isSafeInteger(r.amount)&&r.amount>=1&&r.amount<=999999999999&&methods.includes(r.source)&&typeof r.merchant==='string'&&r.merchant.length<=48&&r.merchant.trim().length&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&!isNaN(Date.parse(r.date))&&new Date(r.date).toISOString().startsWith(r.date)&&(cats[r.kind]||[r.kind]).includes(unflag(r).cat)&&Number.isSafeInteger(r.created)}
function move(n){const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,7)}
function nav(t){bankFilter='';tab=t;cardFilter='';filter='전체';render();window.scrollTo(0,0)}
function slot(i,label,amount){return '<div class="slot"><div class="label">'+icon(i)+txt(label)+'</div><b>'+won(amount)+'</b></div>'}
function empty(msg,desc){return '<div class="empty">'+icon(1,36)+'<b>'+msg+'</b><small>'+desc+'</small></div>'}
let overview=null,matchedCards=new Map(),cardFilter='',bankFilter='';
// Stable category keys keep older phones, saved rules and existing records compatible.
const defaultClubs=cats['대납'].slice(0,2);
function checkClubs(names){
 if(!Array.isArray(names)||names.length!==2||names.some(n=>typeof n!=='string'||n!==n.trim()||!/^[가-힣A-Za-z0-9 ·_-]{1,16}$/.test(n))||
    names[0].toLowerCase()===names[1].toLowerCase())throw Error('club names');
 return names.slice()
}
function clubLabel(cat){
 const i=cats['대납'].indexOf(cat);
 return i===0||i===1?(overview?.clubNames||defaultClubs)[i]:cat
}
let initialClubs='';
function clearClubs(){
 initialClubs='';$('clubsForm').reset();$('clubsError').textContent=''
}
$('clubsEdit').onclick=()=>{
 if(busy||mode!=='cloud'||!overview)return;
 clearClubs();
 initialClubs=JSON.stringify(overview.clubNames||null);
 const names=overview.clubNames||defaultClubs;
 $('clubFirst').value=names[0];$('clubSecond').value=names[1];
 $('settings').close();$('clubsDialog').showModal()
};
$('clubsDialog').onclose=clearClubs;
$('clubsDialog').oncancel=e=>{if(busy)e.preventDefault()};
$('clubsForm').onsubmit=async e=>{
 e.preventDefault();
 if(busy||mode!=='cloud'||!initialClubs)return;
 let names;
 try{names=checkClubs([$('clubFirst').value.trim(),$('clubSecond').value.trim()])}
 catch{$('clubsError').textContent='서로 다른 이름을 한글, 영문, 숫자 등 16자 이내로 입력하세요.';return}
 const a=auth,g=generation;
 busy=true;$('clubsSave').disabled=true;$('clubsError').textContent='';
 try{
  const bearer=await token(),state=await summaryRead(a,bearer);
  if(auth!==a||g!==generation)return;
  const cloud=state.cloud;
  if(!cloud||JSON.stringify(cloud.clubNames||null)!==initialClubs)throw Object.assign(Error(),{status:412});
  const next={...cloud,clubNames:names};
  if(!next.balances&&overview?.balances)next.balances=overview.balances;
  const saved=await summaryCommit(state,next,bearer);
  if(auth!==a||g!==generation)return;
  overview=saved.payload;summaryVersion++;$('clubsDialog').close();render();
  await ownerCache(a,names,'clubs')
 }catch(err){
  if(g===generation)$('clubsError').textContent=err.status===412?'다른 곳에서 변경됐어요. 닫고 동기화한 뒤 확인하세요.':'저장을 확인하지 못했어요. 연결 상태를 확인하고 동기화하세요.'
 }finally{busy=false;$('clubsSave').disabled=false}
};
function displayCat(r){
 if(cats[r.kind]===cats['대납']&&cats['대납'].slice(0,2).includes(r.cat))return clubLabel(r.cat);
 if(pendingBank(r))return '미분류';
 if(r.kind==='대납'||r.kind==='대납 환불')return '대납';
 if(r.cat!=='기타')return r.cat;
 if(/OPEN\s*AI|CHATGPT/i.test(r.merchant))return '제작비';
 if(/MICROSOFT|ONEDRIVE/i.test(r.merchant))return '구독';
 if(/코리아세븐|세븐일레븐|지에스25|GS25/i.test(r.merchant))return '편의점';
 return '기타'
}
function cardOf(r){
 if(isBank(r.source))return '';
 const hit=matchedCards.get(r.id);
 if(hit&&hit.date===r.date&&hit.amount===r.amount&&hit.merchant===r.merchant&&outKind(r.kind)){
  if(!r.source.endsWith('카드')||hit.card===r.source||(r.source==='신한카드'&&/^신한카드 [1-9]$/.test(hit.card))||(r.source==='현대카드'&&hit.card.startsWith('현대')))return hit.card
 }
 return r.source.endsWith('카드')?r.source:''
}
let summaryMessage='',summaryVersion=0;
// A phone-generated opaque key distinguishes even two identical masked labels.
const partyId=k=>typeof k==='string'&&/^[st][io][a-f0-9]{32}$/.test(k);
const sameBank=(key,source)=>partyId(key)&&source===(key[0]==='s'?'신한은행':'토스뱅크');
const originalImports=new WeakSet();
function checkedBankMap(value,rules){
 const out={};
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>(rules?300:600))throw Error('bank map');
 for(const [key,v] of Object.entries(value)){
  if(rules){
   if(!partyId(key)||!types.includes(v?.kind)||!(cats[v.kind]||[v.kind]).includes(v.cat)||v.cat==='이체')throw Error('bank rule');
   out[key]={kind:v.kind,cat:v.cat}
  }else{
   if(!/^[a-f0-9]{32}$/.test(key)||!partyId(v))throw Error('bank party');
   out[key]=v
  }
 }
 return out
}
function checkedSummary(input){
 if(!input||input.schema!==1||typeof input.month!=='string'||typeof input.checked!=='string'||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)||!input.checked.startsWith(input.month+'-')||
    !/^\d{4}-\d\d-\d\d [0-2]\d:[0-5]\d$/.test(input.checked))throw Error('invalid snapshot');
 const minute=Date.parse(input.checked.replace(' ','T')+':00+09:00'),stamp=input.asOf??minute;
 if(!Number.isSafeInteger(minute)||!Number.isSafeInteger(stamp)||stamp<minute||stamp>=minute+60000||stamp>Date.now()+300000)throw Error('time');
 const validAmount=n=>Number.isSafeInteger(n)&&n>=0&&n<=9999999999999;
 const label=v=>typeof v==='string'&&/^[가-힣a-zA-Z0-9 ·_-]{1,24}$/.test(v)&&!/\d{3}/.test(v);
 if(!Array.isArray(input.accounts)||!input.accounts.length||input.accounts.length>30||
    !Array.isArray(input.payments)||input.payments.length>1800||
    (!input.payments.length&&input.web!==true))throw Error('size');
 const names=new Set();
 const accounts=input.accounts.map(({label:name,amount})=>{
  if(!label(name)||names.has(name)||!validAmount(amount))throw Error('account');
  names.add(name);return {label:name,amount}
 });
 const payments=input.payments.map(({card,key,amount,sameMinute})=>{
  if(!label(card)||typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key)||!validAmount(amount)||!amount)throw Error('card');
  return sameMinute===true?{card,key,amount,sameMinute:true}:{card,key,amount}
 });
 const total=payments.reduce((n,p)=>n+p.amount,0);
 if(!validAmount(total)||total!==input.totals?.[input.month])throw Error('total');
 const tag=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v)?v:'';
 const checkedTime=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(v)&&Number.isFinite(Date.parse(v.replace(' ','T')+':00+09:00'))?v:input.checked;
 const extra={};
 if(input.clubNames!==undefined)extra.clubNames=checkClubs(input.clubNames);
 if(input.balances!==undefined)extra.balances=cleanBalances(input.balances);
 if(input.bankKeys!==undefined)extra.bankKeys=checkedBankMap(input.bankKeys,false);
 if(input.bankRules!==undefined)extra.bankRules=checkedBankMap(input.bankRules,true);
 if(input.rules!==undefined)extra.rules=cleanRules(input.rules);
 if(input.forecast!==undefined){decodePlan(input.forecast);extra.forecast=input.forecast}
 if(input.costs!==undefined)extra.costs=checkedCosts(input.costs);
 if(input.clubExcluded===true)extra.clubExcluded=true;
 if(input.bankSeen!==undefined){
  if(!Array.isArray(input.bankSeen)||input.bankSeen.length>1800||
     input.bankSeen.some(v=>typeof v!=='string'||!/^[a-f0-9]{32}[bior]$/.test(v)))throw Error('bank references');
  extra.bankSeen=[...new Set(input.bankSeen)]
 }
 if(input.bankChecked||input.cardChecked){
  extra.bankChecked=checkedTime(input.bankChecked);
  extra.cardChecked=input.cardChecked===''?'':checkedTime(input.cardChecked);
  extra.banksFresh=input.banksFresh===true;extra.cardsFresh=input.cardsFresh===true;
  extra.retained=Number.isInteger(input.retained)&&input.retained>=0&&input.retained<=payments.length?input.retained:0
 }
 if(input.request&&tag(input.request.id)&&Number.isSafeInteger(input.request.at))extra.request={id:input.request.id,at:input.request.at};
 if(tag(input.reply))extra.reply=input.reply;
 if(Number.isSafeInteger(input.rev)&&input.rev>=stamp&&input.rev<=Date.now()+300000)extra.rev=input.rev;
 return {schema:1,asOf:stamp,month:input.month,checked:input.checked,web:input.web===true,
         accounts,payments,totals:{[input.month]:total},...extra}
}
function summaryPath(a){
 const path=a.uri.replace(/\/entries$/,'/summaries/visual');
 if(path===a.uri)throw Error('summary path');
 return path
}
async function summaryRead(a,bearer){
 const path=summaryPath(a),name=decodeURIComponent(new URL(path).pathname.slice(4));
 let doc,cloud;
 try{doc=await request(path,'GET',null,bearer)}catch(e){if(e.status!==404)throw e}
 if(doc){
  if(doc.name!==name||!doc.updateTime)throw Error('reference');
  cloud=checkedSummary(JSON.parse(doc.fields.payload.stringValue));
  if(String(cloud.rev??cloud.asOf)!==doc.fields.asOf.integerValue)throw Error('version')
 }
 return {name,doc,cloud}
}
async function summaryCommit(state,next,bearer,extra=[]){
 const {cloud,name,doc}=state;
 const version=Math.max(next.asOf,(cloud?.rev??cloud?.asOf??0)+1);
 const payload={...next,rev:version};
 const fields={asOf:{integerValue:String(version)},payload:{stringValue:JSON.stringify(payload)}};
 const currentDocument=doc?{updateTime:doc.updateTime}:{exists:false};
 const result=await request(base.slice(0,-'/users/'.length)+':commit','POST',
   {writes:[{update:{name,fields},currentDocument},...extra]},bearer);
 if(result?.writeResults?.length!==1+extra.length)incomplete();
 return {payload,versions:result.writeResults.slice(1)}
}
function rowKey(r){
 const name=r.merchant.replace(/[^가-힣A-Za-z0-9]/g,'').toLowerCase();
 return crypto.subtle.digest('SHA-256',encode.encode(r.date+'|'+r.amount+'|'+name))
  .then(b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join(''))
}
const payId=p=>p.key+'|'+p.card;
function mergeCards(next,old){
 if(!old||next.month!==old.month||!next.bankChecked)return next;
 const remaining=new Map(),payments=next.payments.slice();
 for(const p of payments)remaining.set(payId(p),(remaining.get(payId(p))||0)+1);
 let retained=next.retained||0;
 for(const p of old.payments){
  const k=payId(p),count=remaining.get(k)||0;
  if(count)remaining.set(k,count-1);else {payments.push(p);retained++}
 }
 const totals={[next.month]:payments.reduce((s,p)=>s+p.amount,0)};
 const balance=next.banksFresh?{}:{accounts:old.accounts,clubExcluded:old.clubExcluded,bankChecked:old.bankChecked||old.checked};
 return checkedSummary({...next,...balance,payments,totals,retained})
}
// Only new, validated phone details become ledger records. Raw detail fields never enter the summary.
async function newCharges(a,next,old,details,rows){
 if(!details||!next.bankChecked||!next.cardsFresh||!old)return [];
 const count=new Map(),prior=new Map(),seen=new Map(),adds=[];
 const inc=(m,k)=>{const n=(m.get(k)||0)+1;m.set(k,n);return n};
 if(old.month===next.month)for(const p of old.payments)inc(prior,payId(p));
 for(const r of rows)if(!isBank(r.source)&&outKind(r.kind)&&r.date.startsWith(next.month))inc(count,await rowKey(r));
 const ids=new Set(rows.map(r=>r.id)),occurrences=new Map();
 for(let i=0;i<next.payments.length;i++){
  const p=next.payments[i],d=details[i],k=payId(p),ordinal=inc(occurrences,p.key);
  if(inc(seen,k)<=(prior.get(k)||0)||ordinal<=(count.get(p.key)||0))continue;
  if(!d||d.key!==p.key||!d.id||ids.has(d.id)||typeof d.merchant!=='string'||!d.date?.startsWith(next.month)||d.date>dateK())continue;
  const source=p.card.includes('신한')?'신한카드':p.card.includes('현대')?'현대카드':'기타';
  const row=ledgerView({id:d.id,date:d.date,merchant:d.merchant,amount:p.amount,source,kind:'지출',cat:'기타',created:next.asOf});
  if(!valid(row)||await rowKey(row)!==p.key)continue;
  const name=decodeURIComponent(new URL(a.uri).pathname.slice(4))+'/'+row.id;
  const fields={};for(const f of entryKeys)fields[f]=typeof row[f]==='number'?{integerValue:String(row[f])}:{stringValue:row[f]};
  ids.add(row.id);
  adds.push({row,write:{update:{name,fields},currentDocument:{exists:false}}})
 }
 return adds
}
const groupLabels={i:'모임통장 · 입금',o:'모임통장 · 출금',r:'모임통장 · 회원 환불'};
const groupCode=r=>r.kind==='이체'&&Object.keys(groupLabels).find(k=>groupLabels[k]===r.merchant);
// One stable daily ID across the phone's calendar and the web reader.
// Only opaque references travel in the summary. A removed or edited row stays that way.
function addMovements(a,next,old,movements,rows,adds){
 const seen=new Map((old?.month===next.month?old.bankSeen||[]:[]).map(v=>[v.slice(0,32),v[32]]));
 const keys=new Map(Object.entries(old?.bankKeys||{})),rules=old?.bankRules||{};
 if(old?.bankRules)next.bankRules=rules;
 if(next.web&&next.banksFresh&&Array.isArray(movements)){
  const previous=new Map(rows.map(r=>[r.id,r]));
  const ids=new Set([...rows,...adds.map(x=>x.row)].map(r=>r.id));
  for(const d of movements){
   if(!d||typeof d.date!=='string'||!d.date.startsWith(next.month+'-')||d.date>dateK())continue;
   const {id,date,amount,merchant,source,kind,cat}=d;
   const row={id,date,amount,merchant,source,kind,cat,created:next.asOf};
   if(typeof id!=='string'||!valid(row)||!['신한은행','토스뱅크','기타'].includes(source))continue;
   const code=groupCode(row)||'b',party=sameBank(d.party,source)?d.party:'';
   if(code!=='b'&&!next.clubExcluded)continue;
   const prior=previous.get(id);
   if(party&&(!prior||prior.source===source||prior.source==='기타')){
    if(keys.has(id)&&keys.get(id)!==party)continue;
    keys.delete(id);keys.set(id,party)
   }
   if(seen.has(id))continue;
   if(seen.size>=1800||adds.length>=450)break;
   seen.set(id,code);
   // A pristine all-day calendar import may have won the create race.
   // Never overwrite a subsequent edit, a review, a deletion, or an identified card.
   const repair=party&&prior&&originalImports.has(prior)&&prior.source==='기타'&&
    prior.date===date&&prior.amount===amount&&prior.created===Date.parse(date+'T00:00:00Z')&&
    (party[1]==='o'?prior.kind==='지출'&&prior.cat==='기타':prior.kind==='수입'&&prior.cat==='기타 수입');
   if(ids.has(id)&&!repair)continue;
   if(repair)row.created=prior.created;
   if(party&&rules[party])Object.assign(row,rules[party]);
   const name=decodeURIComponent(new URL(a.uri).pathname.slice(4))+'/'+id;
   const fields={};for(const f of entryKeys)fields[f]=typeof row[f]==='number'?{integerValue:String(row[f])}:{stringValue:row[f]};
   const currentDocument=repair?{updateTime:prior.version}:{exists:false};
   ids.add(id);adds.push({row,write:{update:{name,fields},currentDocument}})
  }
 }
 if(keys.size)next.bankKeys=Object.fromEntries([...keys].slice(-600));
 if(seen.size)next.bankSeen=[...seen].map(([id,code])=>id+code)
}
function mergedEntries(rows,adds,versions){
 const result=new Map(rows.map(r=>[r.id,r]));
 adds.forEach(({row},i)=>result.set(row.id,versions?{...row,version:versions[i].updateTime}:row));
 return [...result.values()]
}
async function exchangeSummary(a,local,g,seq,rows,details,movements){
 const live=()=>mode==='cloud'&&a===auth&&generation===g&&seq===summaryVersion;
 const bearer=await token();
 for(let attempt=0;attempt<2&&live();attempt++){
  const state=await summaryRead(a,bearer),cloud=state.cloud;
  if(!live())return;
  if(!local||!a.device||(cloud&&local.asOf<=cloud.asOf))return preserveSettings(a,state,bearer,live);
  const next=mergeCards(local,cloud);
  if(cloud?.clubNames||overview?.clubNames)next.clubNames=cloud?.clubNames||overview.clubNames;
  if(cloud?.balances||overview?.balances)next.balances=cloud?.balances||overview.balances;
  if(cloud?.request&&cloud.request.id!==next.reply&&Date.now()-cloud.request.at<120000)next.request=cloud.request;
  if(!next.reply&&cloud?.reply)next.reply=cloud.reply;
  const adds=await newCharges(a,next,cloud,details,rows);
  addMovements(a,next,cloud,movements,rows,adds);
  if(cloud?.rules)next.rules=cloud.rules;
  if(cloud?.forecast||cloud?.rules){
   if(cloud.forecast)next.forecast=cloud.forecast;
   next.costs=costSnapshot(personalRows(mergedEntries(rows,adds),next),dateK().slice(0,7),next.rules)
  }
  if(!live())return;
  try{
   const result=await summaryCommit(state,next,bearer,adds.map(e=>e.write));
   if(!live())return;
    if(adds.length)rows.splice(0,rows.length,...mergedEntries(rows,adds,result.versions));
   return result.payload
  }catch(e){if(e.status!==412||attempt)throw e}
 }
}
async function readOverview(rows){
 if(mode!=='cloud'||!auth||session&&!auth.device)return;
 const current=generation,a=auth,seq=++summaryVersion;
 let data=overview,local,details,movements,notice='';
 if(a.device&&session?.overview){
  try{
   const value=session.overview();
   if(value){const parsed=JSON.parse(value);local=checkedSummary(parsed);details=parsed.payments;movements=parsed.movements}
   if(local&&(!data||local.asOf>data.asOf))data={...local,balances:data?.balances,clubNames:data?.clubNames}
  }catch{notice='기기 요약을 확인하지 못했어요.'}
 }
 try{
  const cloud=await exchangeSummary(a,local,current,seq,rows,details,movements);
  if(cloud&&(!data||cloud.asOf>=data.asOf))data=cloud;
  if(!cloud&&!local)notice='휴대폰에서 보낸 요약이 아직 없어요.'
 }catch(e){
  notice=e.status===403?'요약 접근 권한을 확인해 주세요.':e.status===412?'더 최근 요약이 있어요. 다시 동기화해 주세요.':'요약 갱신 실패 · 마지막 확인 금액을 유지해요.'
 }
 if(current!==generation||auth!==a||seq!==summaryVersion)return;
 summaryMessage=notice;
 if(!data)return;
 try{
  const byKey=new Map(),result=new Map();
  for(const p of data.payments){
   const v=byKey.get(p.key)||{card:p.card,left:0,amount:p.amount,minutes:0};
   if(v.amount!==p.amount)v.card='';
   if(p.sameMinute)v.minutes++;
   if(v.card!==p.card)v.card='';
   v.left++;v.paired=v.left===2&&v.minutes===2;byKey.set(p.key,v)
  }
  const candidates=rows.filter(r=>!isBank(r.source)&&outKind(r.kind)&&r.date.startsWith(data.month));
  // Spend the available source slots on kept rows first if Visual already removed a copy.
  candidates.sort((a,b)=>Number(reviewFlag(a)==='out')-Number(reviewFlag(b)==='out'));
  const keys=await Promise.all(candidates.map(async r=>{
   const name=r.merchant.replace(/[^가-힣A-Za-z0-9]/g,'').toLowerCase();
   const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(r.date+'|'+r.amount+'|'+name)));
   return Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
  }));
  candidates.forEach((r,i)=>{
   const pay=byKey.get(keys[i]);
   if(pay?.card&&pay.amount===r.amount&&pay.left>0){pay.left--;result.set(r.id,{key:keys[i],sameMinute:pay.paired,card:pay.card,amount:r.amount,date:r.date,merchant:r.merchant})}
  });
  if(mode==='cloud'&&auth===a&&current===generation&&seq===summaryVersion){overview=data;matchedCards=result;}
 }catch{ /* Missing private reference must never prevent opening the ledger. */ }
}
function items(a){return a.map(r=>{
 const pos=['수입','환불','정산 입금','대납 환불'].includes(r.kind),neg=outKind(r.kind);
 const pay=cardOf(r)||(r.source==='기타'?'':r.source);
 const cat=displayCat(r);
 const tags=[...new Set([pay,cat==='기타'||cat==='기타 수입'?'':cat,r.kind].filter(Boolean))];
 return '<button class="item" data-edit="'+r.id+'"><span class="ico">'+icon(pos?4:neg?5:2)+'</span><span class="desc"><strong>'+txt(r.merchant)+'</strong><small>'+txt([r.date.slice(5).replace('-','.'),...tags].join(' · '))+'</small></span><b class="'+(pos?'pos':neg?'':'other')+'">'+(pos?'+':neg?'−':'')+won(r.amount)+'</b></button>'
}).join('')||empty('표시할 거래가 없어요',mode?'거래를 기록하거나 다른 달을 선택해 보세요.':'계정을 연결하거나 이 기기에서 시작하세요.')}
function monthValue(m,book){
 const rows=book.filter(r=>r.date.startsWith(m)&&['지출','대납','환불','대납 환불'].includes(r.kind));
 return rows.length?expense(rows):null
}
function chart(book){
 const months=Array.from({length:6},(_,i)=>move(i-5)),v=months.map(m=>monthValue(m,book)),top=Math.max(...v,1);
 return '<section class="box"><div class="row"><h2>월별 지출</h2><small>최근 6개월</small></div><div class="chart">'+months.map((m,i)=>'<div class="col" title="'+(v[i]===null?'기록 없음':won(v[i]))+'"><div style="height:'+Math.max(4,105*v[i]/top)+'px"></div>'+Number(m.slice(5))+'월</div>').join('')+'</div><div class="row"><small>전월 지출</small><b>'+(v[4]===null?'기록 없음':won(v[4]))+'</b></div></section>'
}
function bankLine(r){
 if(!isBank(r.label))return slot(6,r.label,r.amount);
 return '<button class="slot bankLine" data-bank="'+r.label+'" aria-label="'+r.label+' 거래 내역"><span class="label">'+icon(6)+r.label+'</span><b>'+won(r.amount)+'</b><span aria-hidden="true">›</span></button>'
}
// A checkpoint describes an observed balance, never an income or expense.
function cleanBalances(data){
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('balances');
 const out={};
 for(const [name,b] of Object.entries(data)){
  if(!isBank(name)||!Number.isSafeInteger(b?.amount)||b.amount<0||b.amount>9999999999999||
     !Number.isSafeInteger(b.at)||b.at<=0||b.at>Date.now()+300000||!Array.isArray(b.seen)||
     b.seen.length>500||b.seen.some(id=>typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)))throw Error('balance');
  out[name]={amount:b.amount,at:b.at,seen:[...new Set(b.seen)]}
 }
 return out
}
function flowOf(r,data){
 const key=data.bankKeys?.[r.id];
 if(sameBank(key,r.source))return key[1]==='o'?-1:1;
 if(/^출금\s*·/.test(r.merchant))return -1;
 if(/^입금\s*·/.test(r.merchant))return 1;
 if(['카드대금','지출','저축','대납'].includes(r.kind))return -1;
 if(['수입','정산 입금','환불','대납 환불'].includes(r.kind)||r.cat==='코트 환불')return 1;
 return 0
}
function bankEstimate(name,b,rows,data,today=dateK()){
 const day=dateK(b.at),seen=new Set(b.seen);
 let amount=b.amount,count=0,unknown=0;
 for(const r of rows){
  if(r.source!==name||r.date<day||r.date>today||seen.has(r.id)||reviewFlag(r)==='out'||groupCode(r))continue;
  seen.add(r.id);
  if(r.date===day&&r.created<=b.at){
   // A late all-day import has no intraday position relative to this checkpoint.
   if(r.created===Date.parse(day+'T00:00:00Z'))unknown++;
   continue
  }
  const sign=flowOf(r,data);
  if(!sign){unknown++;continue}
  amount+=sign*r.amount;count++
 }
 return {amount,count,unknown}
}
const kMinute=ms=>new Date(ms+32400000).toISOString().slice(0,16).replace('T',' ');
function banks(){
 const data=overview,rows=data?personalRows(records,data):[],pins=data?.balances||{};
 const list=(data?.accounts||[]).slice();
 for(const label of Object.keys(pins))if(!list.some(r=>r.label===label))list.push({label});
 if(!list.length)return '<section class="box bank"><h2>통장 총잔액</h2><p class="muted">'+txt(mode==='cloud'?(summaryMessage||'휴대폰에서 확인한 잔액이 아직 없어요.'):mode?'기기 모드에서는 통장 잔액을 불러오지 않아요.':'계정 연결 후 휴대폰에서 확인한 잔액을 볼 수 있어요.')+'</p></section>';
 let sum=0,unknown=0;
 const lines=list.map(r=>{
  const label=r.label,b=pins[label],v=b?bankEstimate(label,b,rows,data):r;
  sum+=v.amount;unknown+=v.unknown||0;
  const note=b?'확인 '+kMinute(b.at)+' · 이후 '+v.count+'건'+(v.unknown?' · 확인 필요 '+v.unknown+'건':''):'비주얼 '+(data.bankChecked||data.checked);
  return bankLine({label,amount:v.amount})+'<div class="balanceNote"><small>'+txt(note)+'</small>'+
   (isBank(label)?'<button type="button" class="link" data-balance="'+label+'" aria-label="'+label+' 기준 잔액 설정">잔액 설정</button>':'')+'</div>'
 }).join('');
 return '<section class="box bank"><div class="row"><h2>통장 총잔액</h2><small>'+list.length+'개 계좌'+(Object.keys(pins).length?' · 장부 추정':'')+'</small></div><b class="bankTotal">'+won(sum)+'</b>'+lines+
  (unknown?'<p class="balanceWarn">입출금 방향이나 시간이 불확실한 '+unknown+'건은 계산에서 뺐어요. 은행 잔액을 확인해 주세요.</p>':'')+
  '<small>'+txt(summaryMessage||(Object.keys(pins).length?'누락된 거래는 잔액에 반영되지 않아요.':'비주얼 가계부 기준'))+(data.clubExcluded?' · 모임통장 제외':'')+'</small></section>'
}
let editingBalance=null;
function openBalance(name){
 if(busy||!isBank(name)||mode!=='cloud'||!overview)return;
 editingBalance={name,prior:overview.balances?.[name]?.at};
 $('balanceTitle').textContent=name+' 기준 잔액 설정';
 $('balanceAmount').value='';$('balanceError').textContent='';
 $('balanceDialog').showModal()
}
$('balanceDialog').oncancel=e=>{if(busy)e.preventDefault()};
$('balanceDialog').onclose=()=>{editingBalance=null;$('balanceAmount').value=''};
$('balanceForm').onsubmit=async e=>{
 e.preventDefault();
 if(!editingBalance||busy||mode!=='cloud')return;
 const {name,prior}=editingBalance,a=auth,g=generation,raw=$('balanceAmount').value.trim();
 const amount=Number(raw.replaceAll(',',''));
 if(!/^(?:\d{1,13}|\d{1,3}(?:,\d{3}){1,4})$/.test(raw)||amount>9999999999999){
  $('balanceError').textContent='현재 잔액을 원 단위 숫자로 입력해 주세요.';return
 }
 const at=Date.now();
 busy=true;$('balanceSave').disabled=true;$('balanceError').textContent='';
 try{
  await reload();
  if(g!==generation||a!==auth)return;
  const bearer=await token(),state=await summaryRead(a,bearer),cloud=state.cloud;
  if(g!==generation||a!==auth)return;
  if(!cloud||summaryMessage||cloud.balances?.[name]?.at!==prior)throw Object.assign(Error(),{status:412});
  const seen=records.filter(r=>r.date===dateK(at)&&r.created<=at&&r.source===name).map(r=>r.id);
  const balances=cleanBalances({...cloud.balances,[name]:{amount,at,seen}});
  const saved=await summaryCommit(state,{...cloud,balances},bearer);
  if(g!==generation||a!==auth)return;
  overview=saved.payload;summaryVersion++;$('balanceDialog').close();render();
  await ownerCache(a,balances)
 }catch(err){
  if(g===generation)$('balanceError').textContent=err.status===412?'새 정보가 있어요. 창을 닫고 동기화한 뒤 다시 확인해 주세요.':'저장을 확인하지 못했어요. 동기화 후 잔액을 확인해 주세요.'
 }finally{busy=false;$('balanceSave').disabled=false}
};
// Older phone snapshots omit new fields. Keep a recovery copy only with a remembered,
// encrypted browser login, bound to that user and removed with that same login.
async function ownerCache(a,value,slot='balance'){
 if(!a.saved||!browserVault)return;
 try{
  const old=await browserRecord();
  if(a!==auth||old?.version!==a.saved)return;
  const params={name:'AES-GCM',additionalData:encode.encode(slot+'-v1/'+a.uid)};
  const saved=old[slot],clubs=slot==='clubs',check=clubs?checkClubs:cleanBalances;
  const prior=saved?check(JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({...params,iv:saved.iv},old.key,saved.cipher)))):undefined;
  if(!value)return prior;
  if(clubs?JSON.stringify(prior)===JSON.stringify(value):bankNames.every(k=>(value[k]?.at||0)<=(prior?.[k]?.at||0)))return;
  const iv=randomBytes(12),cipher=await crypto.subtle.encrypt({...params,iv},old.key,encode.encode(JSON.stringify(value)));
  if(a===auth)await browserRecord({...old,[slot]:{iv,cipher}},a.saved)
 }catch{ /* The cloud document is authoritative. */ }
}
async function preserveSettings(a,state,bearer,live){
 const c=state.cloud;
 if(!c||!live())return;
 const local={...await ownerCache(a),...overview?.balances};
 const names=c.clubNames||overview?.clubNames||await ownerCache(a,undefined,'clubs');
 if(!live())return;
 const missing=bankNames.filter(k=>local[k]&&!c.balances?.[k]);
 let result=c;
 if(missing.length||(names&&!c.clubNames)){
  const next={...c};
  if(missing.length)next.balances={...local,...c.balances};
  if(names)next.clubNames=names;
  result=(await summaryCommit(state,next,bearer)).payload
 }
 if(result.balances&&live())await ownerCache(a,result.balances);
 if(result.clubNames&&live())await ownerCache(a,result.clubNames,'clubs');
 return result
}
// Only deduct an excluded entry when the same card summary has a matching
// payment left after allocating all kept charges. No fuzzy shop or amount matches.
function cardAdjustments(data,active,excluded){
 const left=new Map(),skip=new Set();
 data.payments.forEach((p,i)=>{
  const k=payId(p)+'|'+p.amount;
  if(!left.has(k))left.set(k,[]);
  left.get(k).push(i)
 });
 function take(r){
  const hit=matchedCards.get(r.id);
  if(!hit||hit.date!==r.date||hit.amount!==r.amount||hit.merchant!==r.merchant||cardOf(r)!==hit.card)return;
  return left.get(payId(hit)+'|'+r.amount)?.pop()
 }
 for(const r of active)if(outKind(r.kind))take(r);
 for(const r of excluded){const slot=take(r);if(slot!==undefined)skip.add(slot)}
 return skip
}
function cards(a,detail=false){
 const snapshot=month===overview?.month;
 const sums=new Map();
 const add=(label,value)=>sums.set(label,(sums.get(label)||0)+value);
 const webTotal=snapshot&&overview.web===true;
 const excluded=records.filter(r=>reviewFlag(r)==='out'&&r.date.startsWith(month)&&!isBank(r.source));
 const skip=webTotal?cardAdjustments(overview,a,excluded):new Set();
 let deducted=0;
 if(webTotal){overview.payments.forEach((p,i)=>{if(skip.has(i))deducted+=p.amount;else add(p.card,p.amount)})}
 else for(const r of a)if(cardOf(r)&&['대납','지출','환불','대납 환불'].includes(r.kind))add(cardOf(r),outKind(r.kind)?r.amount:-r.amount);
 const groups=[...sums].sort((a,b)=>b[1]-a[1]),sum=groups.reduce((n,g)=>n+g[1],0);
 const rows=a.filter(r=>!!cardOf(r)&&['대납','지출','환불','대납 환불'].includes(r.kind));
 const gap=snapshot?overview.payments.length-[...rows,...excluded].filter(r=>matchedCards.has(r.id)).length:0;
 if(!sums.has(cardFilter))cardFilter='';
 const heading='<div class="row"><h2>카드별 이용액</h2>'+(groups.length?'<b>'+won(sum)+'</b>':'')+'</div>';
 const body=groups.map(([k,n],i)=>'<button class="cardLine" data-card="'+txt(k)+'"><span class="paymentMark p'+(i%3)+'">'+icon(1,20)+'</span><span>'+txt(k)+'</span><b>'+won(n)+'</b><span aria-hidden="true">›</span></button>').join('');
 const unknown=a.filter(r=>outKind(r.kind)&&!cardOf(r)&&['기타','네이버페이','카카오페이'].includes(r.source)).length;
 const info=(webTotal?'비주얼 웹 카드 이용액 · 대납 포함':'장부에서 카드가 확인된 거래 · 대납 포함')+(snapshot?'<br>비주얼 카드명 확인 '+txt((overview.cardChecked??overview.checked)||'대기 중')+(overview.retained?' · 기존 '+overview.retained+'건 보존':''):'')+
 (skip.size?'<br>중복 제외 '+skip.size+'건 · '+won(deducted)+' 차감':'')+(webTotal&&excluded.length>skip.size?'<br>원본과 연결되지 않은 제외 건은 카드 합계에서 추가로 빼지 않았어요.':'')+(unknown?'<br>결제 수단 확인 필요 '+unknown+'건':'');
 return '<section class="box cards">'+heading+(body||'<p class="muted">카드가 확인된 거래가 없어요.</p>')+'<small>'+info+'</small>'+
 (gap>0?'<p class="cardGap">비주얼 내역 중 장부와 미연결 '+gap+'건 · '+(webTotal?'카드 합계에만 반영했어요.':'카드 합계에서 제외했어요.')+'</p>':'')+
 (detail&&groups.length?'<div class="row detailHead"><h3>'+txt(cardFilter||'카드 전체')+' · 장부 내역</h3>'+(cardFilter?'<button class="link" data-card="">전체 보기</button>':'')+'</div>'+items(rows.filter(r=>!cardFilter||cardOf(r)===cardFilter)):'')+'</section>'
}
// Only aggregate numbers cross the Studio/ledger boundary. Dates are Korean calendar dates.
const planDay=x=>String(x).replace(/^(\d{4})(\d\d)(\d\d).*$/,'$1-$2-$3');
const planStamp=x=>planDay(x)+' '+String(x).slice(8,10)+':'+String(x).slice(10);
const dayShift=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
function decodePlan(raw){
 const bad=()=>{throw Error('invalid report')};
 if(typeof raw!=='string'||raw.length>400||!/^BM2,(?:-?\d{1,13},){19}\d{1,13}$/.test(raw))bad();
 const a=raw.split(',').slice(1).map(Number);
 if(a.some((x,i)=>!Number.isSafeInteger(x)||x<(i===3?-1:0)))bad();
 for(const i of [0,1,4,6,11]){
  const d=planDay(a[i]);
  if(String(a[i]).length!==([0,6].includes(i)?12:8)||!/^\d{4}-\d\d-\d\d$/.test(d)||dayShift(d,0)!==d||d>dateK())bad()
 }
 for(const i of [0,6])if(!/ (?:[01]\d|2[0-3]):[0-5]\d$/.test(planStamp(a[i])))bad();
 if(planDay(a[1])>planDay(a[0])||planDay(a[4])>planDay(a[0])||planDay(a[11])>planDay(a[6])||
  a.slice(7,11).some(x=>x>10000)||a[7]+a[8]>a[9]||!/^\d{4}(0[1-9]|1[0-2])$/.test(String(a[12]))||
  a[13]<1||a[13]>12||a[13]>a[12]%100)bad();
 return a
}
// References point only to existing owner entries. No merchant, date or amount in a rule.
function cleanRules(rules){
 if(!Array.isArray(rules)||rules.length>500||rules.some(s=>typeof s!=='string'||!/^[a-f0-9]{32}[012][0-7]$/.test(s))||new Set(rules.map(s=>s.slice(0,32))).size!==rules.length)throw Error('rules');
 return rules.slice()
}
function costResolver(book,rules){
 const rows=new Map(book.filter(r=>r.kind==='지출').map(r=>[r.id,r]));
 const single=new Map(),price=new Map(),vendors=new Map();
 for(const rule of rules||[]){
  const r=rows.get(rule.slice(0,32));if(!r)continue;
  const k=nameKey(r),t=Number(rule[33]);
  if(rule[32]==='0')single.set(r.id,t);
  else if(k&&rule[32]==='1')vendors.set(k,t);
  else if(k&&rule[32]==='2')price.set(k+'|'+r.amount,t)
 }
 return r=>single.get(r.id)??price.get(nameKey(r)+'|'+r.amount)??vendors.get(nameKey(r))??costType(r)
}
let activeRule=null;
function ruleEditor(){
 const book=personalRows(records,overview).filter(r=>r.kind==='지출'&&r.date.startsWith(month)).sort((a,b)=>b.date.localeCompare(a.date)||a.merchant.localeCompare(b.merchant));
 const current=costResolver(personalRows(records,overview),overview?.rules);
 $('ruleRows').innerHTML=book.map(r=>{
  const t=current(r);
  return '<button class="selectCost" data-cost-id="'+r.id+'"><span>'+txt(r.merchant)+'<small>'+r.date.slice(5)+' · '+txt(r.source)+' · '+txt(fixedNames[t]||'일반 지출')+'</small></span><b>'+won(r.amount)+' ›</b></button>'
 }).join('')||'<p>이 달의 개인 지출이 없습니다.</p>';
 $('ruleList').showModal()
}
function ruleDetail(id){
 if(busy||mode!=='cloud')return;
 const book=personalRows(records,overview);
 const r=book.find(x=>x.id===id&&x.kind==='지출');if(!r)return;
 const rules=overview?.rules||[],prior=rules.find(v=>v.startsWith(id));
 activeRule={id,rules:JSON.stringify(rules),g:generation};
 $('ruleCaption').textContent=r.merchant+' · '+won(r.amount)+' · '+r.date;
 $('ruleKind').innerHTML=[...fixedNames,'일반 지출','자동 판단으로 복귀'].map((v,i)=>'<option value="'+i+'">'+txt(v)+'</option>').join('');
 const t=costResolver(book,rules)(r);
 $('ruleKind').value=String(t<0?7:t);
 $('ruleRange').value=prior?prior[32]:'0';
 $('ruleState').textContent='';
 $('ruleList').close();$('ruleDetail').showModal()
}
$('ruleSave').onclick=async()=>{
 if(!activeRule||busy||mode!=='cloud'||activeRule.g!==generation)return;
 const {id,rules,g}=activeRule,a=auth,live=()=>auth===a&&generation===g;
 const scope=$('ruleRange').value,t=$('ruleKind').value;
 busy=true;$('ruleSave').disabled=true;
 try{
  const bearer=await token();if(!live())return;
  const state=await summaryRead(a,bearer);if(!live())return;
  if(!state.cloud||JSON.stringify(state.cloud.rules||[])!==rules)throw Error('conflict');
  const book=personalRows(records,state.cloud);
  const r=book.find(x=>x.id===id&&x.kind==='지출');if(!r)throw Error('missing');
  const next=(state.cloud.rules||[]).filter(v=>!v.startsWith(id));
  if(t!=='8')next.push(id+scope+t);
  const payload={...state.cloud,rules:cleanRules(next),costs:costSnapshot(book,dateK().slice(0,7),next)};
  const saved=await summaryCommit(state,payload,bearer);
  if(!live())return;
  overview=saved.payload;$('ruleDetail').close();render();report('고정비 분류를 반영했어요. 거래 원본은 유지됩니다.')
 }catch{if(live())$('ruleState').textContent='저장을 확인하지 못했습니다. 다시 동기화해 주세요.'}
 finally{busy=false;$('ruleSave').disabled=false}
};
$('ruleDetail').onclose=()=>{activeRule=null;$('ruleCaption').textContent=''};
$('ruleDetail').oncancel=e=>{if(busy)e.preventDefault()};
$('ruleList').onclose=()=>{$('ruleRows').textContent=''};
const fixedNames=['주거 월세','사무실 월세','관리비','보험료','통신비','구독·회비','기타 주거 고정비'];
function costType(r){
 const n=nameKey(r),cat=r.cat;
 if(/일괄|연체|미납|지로건강보험공단|보험금|보험환급|해지환급/.test(n))return -1;
 if(cat==='사무실 월세'||/사무실월세|사무실임대료/.test(n))return 1;
 if(cat==='아파트 월세'||/아파트월세|주택월세|주거월세/.test(n))return 0;
 if(/아파트관리비|주택관리비|공동관리비|^관리비|^apt관리비|사무실관리비/.test(n))return 2;
 if(cat==='보험'||/손해보험|화재보험|생명보험|국민건강|건강보험료|보험료|삼성화재|^fb보험|^cm보험/.test(n))return 3;
 if(/^(kt|skt|lguplus|엘지유플러스|에스케이텔레콤|케이티)(통신료|통신비|요금|자동납부|이동통신|휴대폰|인터넷|무선|유선|\d)*$|통신요금|휴대폰요금/.test(n))return 4;
 if(displayCat(r)==='구독'||/월정액|정기구독|멤버십|월회비|구독료|정기결제|와우회원/.test(n))return 5;
 return -1
}
function estimateCosts(book,m,rules=[]){
 const resolve=costResolver(book,rules);
 const expenses=book.filter(r=>r.kind==='지출'&&r.date.slice(0,7)<=m);
 const active=book.filter(r=>r.date.startsWith(m));
 const freq=new Map(),key=r=>nameKey(r).replace(/(?:20\d\d)?(?:0?[1-9]|1[0-2])월(?:분)?$/,'');
 const prior=Array.from({length:4},(_,i)=>{const d=new Date(m+'-01T00:00Z');d.setUTCMonth(d.getUTCMonth()-i);return d.toISOString().slice(0,7)});
 for(const r of expenses){
  const k=key(r),mo=r.date.slice(0,7);
  if(!prior.includes(mo)||k.length<2)continue;
  if(!freq.has(k))freq.set(k,new Map());
  const months=freq.get(k);
  if(!months.has(mo))months.set(mo,[]);
  months.get(mo).push(Number(r.date.slice(-2)))
 }
 const sums=fixedNames.map(()=>0),hits=fixedNames.map(()=>[]),maybe=[],other=[],remaining=new Map();
 for(const r of active.filter(t=>t.kind==='지출')){
  const k=key(r),t=resolve(r);
  if(t===7){other.push(r);continue}
  if(t>=0){
   hits[t].push(r);sums[t]+=r.amount;
   const id=r.source+'|'+k;
   if(!remaining.has(id))remaining.set(id,[]);
   remaining.get(id).push({t,left:r.amount});continue
  }
  other.push(r);
  const months=freq.get(k),days=months?[...months.values()].flat():[];
  const cyclic=months?.size>=3&&days.length===months.size&&Math.max(...days)-Math.min(...days)<=10;
  if((cyclic&&!/페이|편의점|마트|토큰|충전|연체|지로건강보험공단/.test(k))||/월세|월납|정기납부/.test(k))maybe.push(r)
 }
 for(const r of active.filter(t=>t.kind==='환불')){
  let n=r.amount;
  for(const x of remaining.get(r.source+'|'+key(r))||[]){
   const used=Math.min(x.left,n);
   if(!used)continue;
   x.left-=used;n-=used;sums[x.t]-=used;hits[x.t].push(r)
  }
  if(n)other.push({...r,amount:n})
 }
 const fixed=sums.reduce((v,n)=>v+n,0),spend=expense(active),unclassified=active.filter(pendingBank).length;
 const parts=[['식비','편의점'],['쇼핑'],['테니스'],['제작비']].map(names=>expense(other.filter(r=>names.includes(displayCat(r)))));
 const stats=[spend,fixed,spend-fixed,unclassified,maybe.length,...parts,sums[0],sums[1],sums[3],sums[4]];
 return {m,sums,hits,maybe,stats,fixed,spend,unclassified}
}
function costSnapshot(book,m,rules){
 const c=estimateCosts(book,m,rules);
 return {month:m,totals:c.sums,stats:c.stats}
}
function checkedCosts(c){
 if(!c||!/^\d{4}-(0[1-9]|1[0-2])$/.test(c.month)||!Array.isArray(c.totals)||![6,7].includes(c.totals.length)||!Array.isArray(c.stats)||c.stats.length!==13||
 c.totals.some(n=>!Number.isSafeInteger(n)||n<0)||c.stats.some(n=>!Number.isSafeInteger(n))||
 c.totals.reduce((s,n)=>s+n,0)!==c.stats[1]||c.stats[0]!==c.stats[1]+c.stats[2])throw Error('aggregate');
 return {month:c.month,totals:c.totals,stats:c.stats}
}
function personalRows(rows,data){
 const club=new Set((data?.bankSeen||[]).filter(k=>groupLabels[k[32]]).map(k=>k.slice(0,32)));
 return rows.filter(r=>!club.has(r.id)&&reviewFlag(r)!=='out').map(r=>ledgerView(unflag(r))).filter(r=>!groupCode(r))
}
function planHero(v){
 if(!v)return '<section class="box">'+empty('수익 보고서 대기 중','개인 장부에 저장된 최근 30일 수익을 여기에 표시합니다.')+'</section>';
 const [checked,end,cur,prev,through,cum,up,n,last,n28,thisMonth,latest]=v,d=planDay(end),delta=cur-prev;
 const stale=dayShift(planDay(checked),1)<dateK()||dayShift(d,4)<dateK();
 const trend=prev<0?'직전 30일 미확인':(delta>=0?'+':'−')+won(Math.abs(delta))+(prev?' ('+(delta>=0?'+':'')+(100*delta/prev).toFixed(1)+'%)':'');
 return '<section class="hero forecast"><div class="row"><span>최근 30일 예상 수익</span><span class="tag">'+(stale?'이전 보고서':'입금 전 추정')+'</span></div><strong>'+won(cur)+'</strong><span>'+dayShift(d,-29)+' ~ '+d+'</span><div class="metrics"><div><span>하루 평균</span><b>'+won(cur/30)+'</b></div><div><span>직전 30일 대비</span><b class="lime">'+trend+'</b></div></div><small>수익 조회 '+planStamp(checked)+' · 실제 수입과 잔액에 합산하지 않아요.</small></section>'+
 '<section class="box forecastInfo"><h2>수익과 공개 추이</h2>'+planRow('직전 30일',prev<0?'미확인':won(prev))+planRow(planDay(through).slice(0,7)+' 누적 · '+Number(String(through).slice(-2))+'일까지',won(cum))+planRow('조회 전 7일 / 직전 7일',n+'편 / '+last+'편')+planRow('최근 28일 / '+Number(String(up).slice(4,6))+'월 공개',n28+'편 / '+thisMonth+'편')+'<small>최근 공개 '+planDay(latest)+' · 조회 '+planStamp(up)+'<br>일반 동영상 공개 기준입니다.</small></section>'
}
function planRow(name,value){return '<div class="costLine"><span>'+txt(name)+'</span><b>'+txt(value)+'</b></div>'}
function costPanel(book,v){
 const c=estimateCosts(book,month,overview?.rules),now=dateK().slice(0,7),current=month===now?c:estimateCosts(book,now,overview?.rules);
 const lines=c.sums.map((n,i)=>c.hits[i].length?'<details><summary>'+planRow(fixedNames[i]+' ›',won(n))+'</summary>'+items(c.hits[i])+'</details>':planRow(fixedNames[i],'미확인')).join('');
 let base='';
 if(v){
  const end=String(v[12]),n=v[13],avg=v.slice(14).reduce((x,y)=>x+y,0)/n;
  base='<section class="box"><h2>과거 정기 지출 월평균</h2><strong class="planNumber">'+won(avg)+'</strong><small>'+end.slice(0,4)+'년 '+(Number(end.slice(4))-n+1)+'~'+Number(end.slice(4))+'월 · '+n+'개월</small>'+
   ['관리비','기타 보험','국민건강','카드 보험','통신비','정기 결제 추정'].map((s,i)=>planRow(s,won(v[i+14]/n))).join('')+
   '<small>월세·연체분 일괄 납부를 제외한 부분 합계입니다. 이번 달 지출에 다시 더하지 않아요.</small></section>'
 }
 const signal=['MR2',now.replace('-',''),...current.stats].join(',');
 return '<div class="grid planGrid">'+planHero(v)+'<section class="box"><h2>'+month+' 고정비</h2><strong class="planNumber">'+(c.hits.some(h=>h.length)?won(c.fixed):'확인된 내역 없음')+'</strong><small>장부에 반영된 개인 지출만 집계합니다. 항목을 눌러 거래를 확인하세요.</small>'+(mode==='cloud'&&overview?'<button class="secondary wide" id="chooseRule">고정비 직접 지정</button>':'')+lines+
 '<small>은행 미분류 '+c.unclassified+'건 · 같은 달 같은 결제 수단과 상호의 환불을 차감합니다. 미확인은 납부액을 특정하지 못한 항목입니다.</small></section>'+base+
 '<section class="box"><h2>반복 지출 후보 '+c.maybe.length+'건</h2><p class="muted">최근 4개월 중 3개월 이상 비슷한 날짜에 한 번씩 결제한 곳을 금액과 관계없이 찾습니다. 후보는 고정비 합계에서 제외합니다.</p>'+
 (c.maybe.length?items(c.maybe):'<small>아직 확인할 후보가 없습니다.</small>')+'</section>'+
 '<section class="box"><h2>보고서 연결</h2><p class="muted">최근 30일 수익은 조회일 기준입니다. 상단에서 월을 바꾸면 해당 월의 고정비를 볼 수 있어요.</p>'+
 (mode==='cloud'&&!session?'<button class="secondary wide" id="openPlan">아침 보고서 반영</button><details class="planExport"><summary>프로젝트 분석용 집계</summary><small>이번 달 금액과 건수만 담았습니다.</small><code>'+signal+'</code></details>':'<small>PC에서 반영한 보고서를 개인 계정으로 불러옵니다.</small>')+'</section></div>'
}
function showPlan(){
 if(mode!=='cloud'||session||busy)return;
 $('planCode').value='';$('planState').textContent='';$('planSave').disabled=true;$('planDialog').showModal()
}
$('planCode').oninput=()=>{
 $('planSave').disabled=true;
 try{
  const v=decodePlan($('planCode').value.trim());
  $('planState').textContent=planDay(v[1])+'까지 30일 '+won(v[2])+' · 최근 7일 '+v[7]+'편 · 정기 지출 기준 '+v[13]+'개월';
  $('planSave').disabled=busy
 }catch{$('planState').textContent='보고서 형식과 날짜를 확인하세요.'}
};
$('planSave').onclick=async()=>{
 if(busy||mode!=='cloud'||session)return;
 const a=auth,g=generation,live=()=>auth===a&&generation===g&&mode==='cloud';
 const raw=$('planCode').value.trim();
 busy=true;$('planSave').disabled=true;$('planCode').disabled=true;$('planState').textContent='저장 중…';
 try{
  const v=decodePlan(raw),bearer=await token();
  if(!live())return;
  for(let i=0;i<3;i++){
   const state=await summaryRead(a,bearer);
   if(!live())return;
   if(!state.cloud)throw Error('missing');
   const old=state.cloud.forecast&&decodePlan(state.cloud.forecast);
   if(old&&[0,1,4,6].some(k=>v[k]<old[k]))throw Error('older');
   const costs=costSnapshot(personalRows(records,state.cloud),dateK().slice(0,7),state.cloud.rules);
   if(state.cloud.forecast===raw&&JSON.stringify(costs)===JSON.stringify(state.cloud.costs))break;
   try{await summaryCommit(state,{...state.cloud,forecast:raw,costs},bearer);break}
   catch(e){if(i>=2||e.status!==412)throw e}
  }
  if(!live())return;
  const saved=(await summaryRead(a,bearer)).cloud;
  if(!live())return;
  if(saved?.forecast!==raw||!saved.costs)throw Error('readback');
  overview=saved;$('planDialog').close();render();report('아침 보고서 반영 완료 · '+planStamp(v[0]))
 }catch(e){
  if(live())$('planState').textContent=e.message==='older'?'더 최근 보고서가 있어요. 저장하지 않았습니다.':e.message==='missing'?'휴대폰에서 먼저 비주얼 요약을 갱신하세요.':'저장 확인 실패 · 동기화 후 다시 확인해 주세요.'
 }finally{busy=false;$('planCode').disabled=false;$('planSave').disabled=false}
};
$('planDialog').onclose=()=>{$('planCode').value='';$('planState').textContent=''};
$('planDialog').oncancel=e=>{if(busy)e.preventDefault()};

function render(){
 $('nav').innerHTML=labels.map((s,i)=>'<button data-page="'+i+'" class="'+(i===tab?'on':'')+'">'+(i===4?'<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18l6-7 4 4 8-10m-7 0h7v7"/></svg>':icon(i))+s+'</button>').join('');
 $('connect').className=mode==='cloud'?'live':'';
 $('connect').querySelector('span').textContent=mode==='cloud'?'내 계정':mode?'기기 모드':'계정 연결';
 $('month').textContent=month.slice(0,4)+'년 '+Number(month.slice(5))+'월';
 const clubIds=new Map((overview?.bankSeen||[]).filter(k=>groupLabels[k[32]]).map(k=>[k.slice(0,32),groupLabels[k[32]]]));
 const viewed=records.map(r=>clubIds.has(r.id)?{...r,kind:'이체',cat:'이체',merchant:clubIds.get(r.id),source:'기타'}:ledgerView(unflag(r)));
 const grouped=viewed.filter(r=>groupCode(r)&&r.date.startsWith(month)).sort((x,y)=>y.date.localeCompare(x.date));
 if(filter==='모임통장'&&!grouped.length)filter='전체';
 const review=reviewGroups(viewed);
 const count=review.pending.length;
 $('needsReview').hidden=!mode||!count;
 $('manage').setAttribute('aria-label',count?'관리, 중복 검토 '+count+'묶음':'관리');
 $('manageReview').hidden=!mode;
 $('tossPanel').hidden=mode!=='cloud';
 $('manageReview').dataset.show=count?'pending':review.out.length?'out':'pending';
 $('reviewCount').textContent=count?'확인 필요 '+count+'묶음':review.out.length?'제외됨 '+review.out.length+'건 · 복원':'확인할 거래 없음';
 const book=viewed.filter(r=>!groupCode(r)&&review.flags.get(r.id)!=='out');
 const a=book.filter(r=>r.date.startsWith(month)).sort((x,y)=>y.date.localeCompare(x.date)||y.created-x.created);
 const income=total(a,'수입'),spend=monthValue(month,book)??0,all=book.filter(r=>r.date.slice(0,7)<=month);
 const previous=monthValue(move(-1),book),delta=spend-previous;
 const compare=previous===null||monthValue(month,book)===null?'비교 자료 없음':delta===0?'변동 없음':(delta>0?'+':'−')+won(Math.abs(delta));
 const hero='<section class="hero spending"><div class="row"><span>월간 지출</span><span class="tag">대납 제외</span></div><strong>'+won(spend)+'</strong><div class="metrics"><div><span>수입</span><b class="lime">'+won(income)+'</b></div><div><span>전월 대비</span><b>'+compare+'</b></div></div>'+
 (previous===null?'':'<small>전월 '+won(previous)+'</small>')+'</section>';
 if(!mode)report('아직 연결된 장부가 없습니다. 계정 연결에서 기록 방법을 선택하세요.');
 else if(mode==='local')report('이 기기에만 저장 중 · 다른 기기에서는 보이지 않아요.');
 else if(syncTime)report('');
 $('lastSync').textContent=mode==='cloud'?(syncTime?'최근 동기화 '+syncTime:'동기화 시각 확인 중'):mode?'이 기기에만 저장 중':'계정 연결 전';
 if(!window.VisualLink)showPC();
 const box=$('content');
 if(tab===5){box.innerHTML=reviewPanel(review);return}
 reviewList=[];
 if(tab===4){box.innerHTML=costPanel(book,overview?.forecast?decodePlan(overview.forecast):null);return}
 if(tab===0)box.innerHTML='<div class="grid overviewGrid">'+hero+banks()+cards(a)+'<section class="box"><div class="row"><h2>최근 거래</h2><button class="link" data-page="1">모두 보기 ›</button></div>'+items(a.slice(0,5))+'</section></div>';
 if(tab===1){
 const current=bankFilter?a.filter(r=>r.source===bankFilter):a;
 const waiting=current.filter(pendingBank).length;
 const filters=['전체',...(waiting?['미분류']:[]),...(!bankFilter&&grouped.length?['모임통장']:[]),...types];
 if(!filters.includes(filter))filter='전체';
 const banksBar='<div class="bankBar" role="group" aria-label="은행 선택">'+['',...bankNames].map(v=>'<button data-bank="'+v+'" aria-pressed="'+(bankFilter===v)+'">'+(v||'전체 거래')+'</button>').join('')+'</div>';
 box.innerHTML='<section class="box tall"><div class="row"><h2>거래 내역</h2><small></small></div>'+banksBar+
  '<input class="search" id="search" type="search" placeholder="내용, 카드, 분류 검색"><div class="segment">'+filters.map(s=>'<button data-filter="'+s+'" class="'+(s===filter?'on':'')+'">'+s+(s==='미분류'?' '+waiting:'')+'</button>').join('')+'</div><div id="entries"></div></section>';
 const show=()=>{
  const group=filter==='모임통장',query=$('search').value.trim().toLowerCase();
  const matches=(group?grouped:current).filter(r=>(group||filter==='전체'||filter===r.kind||(filter==='미분류'&&pendingBank(r)))&&[r.merchant,r.source,r.cat,cardOf(r),displayCat(r)].some(f=>f.toLowerCase().includes(query)));
  box.querySelector('h2+small').textContent=matches.length+'건';
  const note=group?'개인 수입·지출과 잔액에서 제외한 모임 거래예요.':filter==='미분류'?'용도를 정하기 전까지 수입·지출에서 제외해요. 거래를 눌러 분류하세요.':bankFilter?'거래를 누르면 구분과 분류를 바꿀 수 있어요.':filter==='이체'?'이체는 수입·지출에 포함하지 않아요.':'';
  $('entries').innerHTML=(note?'<p class="muted">'+note+'</p>':'')+items(matches);
  if(group)for(const e of $('entries').querySelectorAll('[data-edit]')){e.removeAttribute('data-edit');e.disabled=true}
 };
 $('search').oninput=show;show()
 }
 if(tab===2){
 const net=owing(all);
 box.innerHTML='<div class="grid">'+cards(a,true)+'<section class="box"><h2>대납 정산</h2>'+slot(2,net<0?'초과 입금 기록':'돌려받을 금액',Math.abs(net))+'<p class="muted">선택한 달까지 기록한 대납에서 환불과 정산 입금을 뺀 금액이에요. 대납은 지출에서, 정산과 대납 환불은 수입에서 제외해요.</p>'+slot(2,'이번 달 대납',total(a,'대납'))+slot(4,'정산 입금',total(a,'정산 입금'))+slot(4,'대납 환불',total(a,'대납 환불'))+slot(1,'카드대금 납부',total(a,'카드대금'))+items(a.filter(r=>cats[r.kind]===cats['대납']))+'</section></div>'
 }
 if(tab===3){
 const groups=[...new Set(a.map(displayCat))].map(c=>[c,expense(a.filter(r=>displayCat(r)===c))]).filter(x=>x[1]).sort((x,y)=>y[1]-x[1]);
 box.innerHTML='<div class="grid"><section class="box"><h2>분류별 지출</h2>'+(groups.map(([c,n])=>'<div class="catrow"><div class="row"><span>'+txt(c)+'</span><b>'+won(n)+'</b></div><div class="stripe"><div style="width:'+Math.min(100,Math.max(0,n*100/Math.max(1,spend)))+'%"></div></div></div>').join('')||empty('분류별 거래가 없어요','이체, 저축, 카드대금은 제외합니다.'))+'</section>'+chart(book)+'<section class="box"><h2>수입 구성</h2>'+cats['수입'].map(c=>slot(4,c,total(a.filter(r=>r.cat===c),'수입'))).join('')+'</section></div>'
 }
 if(mode&&review.pending.length&&tab<=2){
  const link='<button class="reviewBar check" data-page="5" data-show="pending"><span>중복 의심 거래 '+review.pending.length+'묶음</span><span>검토하기 ›</span></button>';
  if(tab===0)box.querySelector('.hero').insertAdjacentHTML('beforeend',link);
  else box.insertAdjacentHTML('afterbegin',link)
 }

}

async function request(url,method='GET',body,bearer){
 const res=await fetch(url,{method,headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},cache:'no-store',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
 if(!res.ok){
  const e=Error('HTTP '+res.status);e.status=res.status;
  if(url.endsWith('/documents:commit')){
   const code=await res.json().then(x=>x.error?.status).catch(()=>null);
   if(['FAILED_PRECONDITION','ALREADY_EXISTS','ABORTED','NOT_FOUND'].includes(code))e.status=412
  }
  throw e
 }
 return res.json()
}
function error(e){return e.incomplete?'동기화 응답에 빠지거나 중복된 정보가 있어요. 전체 내역을 다시 동기화해 주세요.':e.status===403?'장부 접근이 거부됐어요. 소유자 설정과 Firestore 규칙을 확인해 주세요.':e.status===400?'이메일과 앱 비밀번호 또는 Firebase 설정을 확인해 주세요.':e.status===401?'로그인이 만료됐어요. 장부를 닫고 다시 로그인하세요.':e.status===404?'아직 데이터베이스가 준비되지 않았어요.':e.status===409||e.status===412?'다른 기기에서 거래가 바뀌었어요. 다시 동기화해 주세요.':'처리하지 못했어요. 네트워크와 장부 설정을 확인하세요.'}
const entryKeys=['amount','created','kind','source','cat','merchant','date'];
function incomplete(){throw Object.assign(Error('Incomplete snapshot'),{incomplete:true})}
function unpack(doc){
 if(!doc||typeof doc.name!=='string'||typeof doc.updateTime!=='string'||!Number.isFinite(Date.parse(doc.updateTime))||
    !doc.fields||Object.keys(doc.fields).length!==entryKeys.length)incomplete();

 const r={}; for(const [k,f] of Object.entries(doc.fields||{}))if(['amount','created','kind','source','cat','merchant','date'].includes(k))r[k]=f.integerValue!==undefined?Number(f.integerValue):f.stringValue;
 r.id=doc.name.split('/').pop();r.version=doc.updateTime;
 if(doc.createTime===doc.updateTime)originalImports.add(r);
 if(!valid(r)||r.created<=0)incomplete();return r
}
const session=window.BookSession;
// Browser only. Use an origin-scoped IndexedDB record with a non-exportable key.
// No email, password, transaction, ID token or refresh token in Web Storage.
// A different page running on the same origin is still a trusted principal.
const browserVault=(()=>{try{return !session&&window.isSecureContext&&location.protocol!=='file:'&&
 !!window.crypto?.subtle&&!!window.indexedDB}catch{return false}})();
const peer=browserVault&&typeof BroadcastChannel==='function'?new BroadcastChannel('bul-money-auth-v1'):null;
function browserRecord(value,expected){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('bul-money-auth-v1',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('auth');
  open.onerror=open.onblocked=()=>reject(Error('storage'));
  open.onsuccess=()=>{
   const db=open.result;
   try{
    const tx=db.transaction('auth',value===undefined?'readonly':'readwrite'),store=tx.objectStore('auth');
    const read=store.get('current');let result;
    read.onsuccess=()=>{
     result=read.result;
     if(value===undefined)return;
     if(expected!==undefined&&result?.version!==expected){result=false;return}
     if(value===null)store.delete('current');else store.put(value,'current');
     result=true
    };
    tx.oncomplete=()=>{db.close();resolve(result)};
    tx.onabort=()=>{db.close();reject(Error('storage'))}
   }catch(e){db.close();reject(e)}
  }
 })
}
async function rememberBrowser(a,prior){
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const iv=randomBytes(12),version=uid();
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encode.encode(JSON.stringify([a.uid,a.refresh])));
 const saved=await browserRecord({key,iv,cipher,version},prior);
 if(saved)a.saved=version;
 return saved
}
async function forgetBrowser(version){
 if(!browserVault)return true;
 try{
  const removed=await browserRecord(null,version);
  if(removed)peer?.postMessage('logout');
  return removed
 }catch{return false}
}
if(peer)peer.onmessage=e=>{
 if(e.data!=='logout'||!auth?.saved)return;
 for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
 closeBook();report('다른 탭에서 로그아웃했어요.')
};
async function restoreBrowser(){
 if(!browserVault||busy||mode||document.querySelector('dialog[open]'))return;
 const g=generation;let prior;
 try{prior=await browserRecord()}catch{return}
 if(!prior||g!==generation||busy||mode||document.querySelector('dialog[open]'))return;
 restoring=true;busy=true;retryOnResume=false;
 $('shell').inert=true;$('content').hidden=true;
 report('저장된 로그인으로 장부를 여는 중…');
 try{
  let user,refresh;
  try{
   const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:prior.iv},prior.key,prior.cipher);
   [user,refresh]=JSON.parse(new TextDecoder().decode(bytes));
   if(!/^[a-zA-Z0-9_-]{1,128}$/.test(user)||!refresh)throw Error()
  }catch{throw Object.assign(Error(),{status:401})}
  if(g!==generation)return;
  auth={uid:user,refresh,expire:0,saved:prior.version,uri:base+encodeURIComponent(user)+'/entries'};
  mode='cloud';await reload();
  if(g===generation)$('resumePanel').hidden=true
 }catch(e){
  if(g!==generation)return;
  if(e.status===401||e.status===403)await forgetBrowser(auth?.saved||prior.version);
  closeBook();
  retryOnResume=e.status!==401&&e.status!==403;
  $('resumePanel').hidden=false;$('retryAccount').hidden=!retryOnResume;
  $('resumeNote').textContent=retryOnResume?'연결을 확인하지 못했어요. 인터넷 연결 후 다시 시도하세요.':'로그인이 만료되었거나 접근 권한이 없어요. 다시 로그인하세요.'
 }finally{busy=false;restoring=false;$('shell').inert=false;$('content').hidden=false}
}

let renewIndex=0,restoring=false,retryOnResume=false,queuedShare='';
async function deviceToken(){
 const n=++renewIndex,until=Date.now()+35000;
 session.renew(n);
 do{
  await new Promise(resolve=>setTimeout(resolve,120));
  const result=session.take(n);
  if(!result)continue;
  const t=JSON.parse(result);
  if(!t.uid||!t.id)throw Object.assign(Error(),{status:t.status||503});
  return t
 }while(Date.now()<until);
 throw Object.assign(Error(),{status:503})
}
async function token(){
 const a=auth;
 if(Date.now()>=a.expire){
 if(a.device){
  const t=await deviceToken();
  if(a!==auth||t.uid!==a.uid)throw Object.assign(Error(),{status:401});
  a.id=t.id;a.expire=Date.now()+3300000;
  return a.id
 }
 const res=await fetch('https://securetoken.googleapis.com/v1/token?key='+apiKey,{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',refresh_token:a.refresh}),signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Object.assign(Error(),{status:res.status===400?401:res.status});
 const t=await res.json();
 if(!t.id_token||!t.refresh_token)incomplete();
 if(a.saved&&t.user_id!==a.uid)throw Object.assign(Error(),{status:401});
 if(a!==auth)throw Error('closed');
 const changed=a.refresh!==t.refresh_token;
 Object.assign(a,{id:t.id_token,refresh:t.refresh_token,expire:Date.now()+3300000});
 if(a.saved){
  if(changed&&!await rememberBrowser(a,a.saved)){
   const active=await browserRecord();
   if(!active)throw Object.assign(Error(),{status:401});
   // Another tab may have refreshed first. Do not overwrite its newer session.
  }
  if(a!==auth||!await browserRecord())throw Error('closed')
 }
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
  const uri=auth.uri,rows=[],pages=new Set(),names=new Set();let cursor='';
  const prefix=decodeURIComponent(new URL(uri).pathname.slice('/v1/'.length))+'/';
  const tok=await token();
  do{
   const page=await request(uri+'?pageSize=500'+(cursor?'&pageToken='+encodeURIComponent(cursor):''),'GET',null,tok);
   if(!page||typeof page!=='object'||Array.isArray(page)||page.error||
      ('documents' in page&&!Array.isArray(page.documents))||
      ('nextPageToken' in page&&typeof page.nextPageToken!=='string')||
      (!('documents' in page)&&Object.keys(page).length))incomplete();
   for(const doc of page.documents||[]){
    const row=unpack(doc);
    if(doc.name!==prefix+row.id||names.has(row.id))incomplete();
    names.add(row.id);rows.push(row)
   }
   cursor=page.nextPageToken;
   if(cursor&&pages.has(cursor))incomplete();
   if(cursor)pages.add(cursor)
  }while(cursor&&g===generation);
  if(g!==generation)return;
  await readOverview(rows);
  if(g!==generation)return;
  records=rows;syncTime=new Date().toLocaleTimeString('ko-KR')
 }
 render()
}
async function sync(){
 if(busy||!mode)return;
 busy=true;try{await reload();$('notice').textContent=''}catch(e){syncTime='';report(error(e));$('notice').textContent=error(e)}finally{busy=false}
}
let visualCount=-1,webCheck=0,webRevision=0;
function webPanel(bridge,signed){
 const available=signed&&auth?.device&&bridge.webStatus;
 $('webPanel').hidden=!available;
 if(!available)return;
 const w=JSON.parse(bridge.webStatus());
 $('webMessage').textContent=(w.message||(overview&&summaryMessage))||(w.enabled?'웹 자동 확인 켜짐':'캘린더와 별도로 연결해 주세요.');
 $('webStart').disabled=w.busy;
 $('webStart').textContent=w.enabled?'웹 다시 연결':'비주얼 웹 연결';
 $('webStop').hidden=!w.enabled;
 if(!w.busy&&w.revision!==webRevision&&!busy&&!$('editor').open){
  webRevision=w.revision;
  const g=generation,rows=records;
  if(bridge.webRequest){sync();return}
  readOverview(rows).then(()=>{if(g===generation&&records===rows&&!$('editor').open)render()})
 }
 checkPhoneRequests(bridge,w);
 if(w.enabled&&!w.busy&&!busy&&!document.hidden&&!$('editor').open&&Date.now()-webCheck>=300000){
  webCheck=Date.now();bridge.webRefresh(false)
 }
}
$('webStart').onclick=()=>{webCheck=Date.now();window.VisualLink.webRefresh(true)};
$('webStop').onclick=()=>window.VisualLink.webStop();

let pcWaiting='',pcResult='',phonePoll=0,checkingPhone=false;
const freshRequest=q=>q&&Date.now()-q.at<120000&&q.at<=Date.now()+30000;
async function checkPhoneRequests(bridge,w){
 if(!bridge.webRequest||!w.enabled||w.busy||busy||document.hidden||$('editor').open||!auth?.device||
    checkingPhone||Date.now()-phonePoll<9500)return;
 const a=auth,g=generation;
 checkingPhone=true;phonePoll=Date.now();
 try{
  const bearer=await token();
  if(g!==generation||a!==auth)return;
  const {cloud}=await summaryRead(a,bearer),q=cloud?.request;
  if(!freshRequest(q)||q.id===cloud.reply||g!==generation||a!==auth||busy||document.hidden||$('editor').open)return;
  const current=JSON.parse(bridge.webStatus());
  if(!current.enabled||current.busy)return;
  webCheck=Date.now();bridge.webRequest(q.id)
 }catch{}finally{checkingPhone=false}
}
function showPC(){
 const signed=mode==='cloud',seen=signed&&overview?.checked;
 $('visual').hidden=false;$('mobilePanel').hidden=true;$('pcPanel').hidden=false;
 $('visual').classList.toggle('live',!!seen&&!summaryMessage);
 $('visualState').textContent=signed?summaryMessage||(seen?'휴대폰 확인 '+seen:'휴대폰 요약 대기 중'):'개인 장부에 연결해 주세요';
 $('vAction').textContent=signed?'관리':'연결';
 $('pcState').textContent=signed?'카드별 이용액 · 통장 잔액':'개인 장부 연결';
 $('pcMessage').textContent=signed?(pcResult||summaryMessage||(seen?'휴대폰에서 확인한 요약을 불러왔어요.':'아직 확인된 요약이 없어요.')):'같은 Firebase 계정으로 로그인하면 휴대폰의 요약을 볼 수 있어요.';
 $('pcChecked').textContent=seen?'잔액 '+(overview.bankChecked||seen)+' · 카드 '+((overview.cardChecked??seen)||'대기 중')+(overview.retained?' · 기존 '+overview.retained+'건 보존':''):'';
 $('pcSync').textContent=pcWaiting?'휴대폰 응답 대기 중…':signed?'지금 동기화':mode?'내 계정':'계정 연결';
 $('pcSync').disabled=!!pcWaiting;
}
$('pcSync').onclick=async()=>{
 if(mode!=='cloud'){$('vSettings').close();settings();return}
 if(busy||pcWaiting)return;
 const a=auth,g=generation,live=()=>a===auth&&g===generation&&mode==='cloud';
 let id=uid();pcWaiting=id;pcResult='휴대폰에 새 조회를 요청하고 있어요.';showPC();
 try{
  const bearer=await token();
  if(!live())return;
  let acknowledged=false;
  for(let attempt=0;attempt<3;attempt++){
   const state=await summaryRead(a,bearer);
   if(!live())return;
   if(!state.cloud){pcResult='먼저 휴대폰 앱에서 비주얼 웹을 연결해 주세요.';await sync();return}
   if(freshRequest(state.cloud.request)){id=state.cloud.request.id;pcWaiting=id;break}
   try{await summaryCommit(state,{...state.cloud,request:{id,at:Date.now()}},bearer);break}
   catch(e){if(e.status!==412||attempt===2)throw e}
  }
  if(!live())return;
  pcResult='조회 요청을 보냈어요. 휴대폰에서 불양TV 머니를 열어 두세요.';showPC();
  const until=Date.now()+60000;
  while(live()&&Date.now()<until){
   await new Promise(r=>setTimeout(r,2400));
   if(!live())return;
   const {cloud}=await summaryRead(a,bearer);
   if(!live())return;
   if(cloud?.reply===id){acknowledged=true;break}
  }
  if(!live())return;
  await sync();
  if(!live())return;
  pcResult=!acknowledged?'아직 휴대폰 응답이 없어요. 앱을 열고 다시 확인해 주세요.':
   !syncTime||summaryMessage||overview?.reply!==id?'휴대폰은 응답했지만 PC에서 새 요약을 불러오지 못했어요.':
   '휴대폰 조회 완료 · '+(overview.banksFresh?'잔액 갱신':'잔액 보류')+' · '+(overview.cardsFresh?'카드 갱신':'카드 보류')
 }catch(e){if(live())pcResult='동기화 요청을 확인하지 못했어요. 인터넷 연결과 로그인을 확인해 주세요.'}
 finally{if(live()){pcWaiting='';showPC()}}
};
$('manage').onclick=()=>$('toolsDialog').showModal();
$('toolsDialog').addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(b&&['openImport','visual','manageReview','tossManage'].includes(b.id))$('toolsDialog').close();
},true);
function showVisual(){
 const bridge=window.VisualLink;
 if(!bridge){showPC();return}
 const v=JSON.parse(bridge.status()),signed=mode==='cloud';
 webPanel(bridge,signed);
 $('visual').hidden=false;
 $('visual').classList.toggle('live',!!v.on);
 $('visualState').textContent=v.on?v.busy?'동기화 중…':signed?v.message:'자동 연결 켜짐 · 계정 연결 후 확인':'수입과 지출을 자동으로 가져오세요';
 $('vAction').textContent=v.on?'관리':'연결';
 $('vEnable').hidden=!!v.on;
 $('vEnable').disabled=!!v.connecting;
 $('vEnable').textContent=v.connecting?'연결 확인 중…':signed?'자동 연결하기':'개인 장부 로그인';
 $('vRefresh').hidden=!v.on||!signed;
 $('vRefresh').disabled=!!v.busy;
 $('vDisable').hidden=!v.on;
 $('vStatus').textContent=v.on?'자동 연결 켜짐':v.connecting?'연결 확인 중':'자동 연결 꺼짐';
 $('vReport').textContent=v.on&&signed?v.message:v.on?'연결된 계정으로 로그인하면 결과를 볼 수 있어요.':signed?(v.feedback||'Firebase 로그인 완료 · 자동 연결하기를 눌러 주세요.'):mode==='local'?'기기 모드입니다. 장부를 닫은 뒤 Firebase로 로그인하세요.':'개인 장부에서만 연결할 수 있어요.';
 $('vTime').textContent=v.on&&signed&&v.time?'마지막 확인 '+new Date(v.time).toLocaleString('ko-KR'):'';
 if(signed&&v.on&&!v.busy&&!busy&&!$('editor').open&&v.count!==visualCount){
  const refresh=visualCount>=0;visualCount=v.count;if(refresh){webCheck=0;sync()}
 }
 if(!v.on)visualCount=0;
}
let visualTimer;
function visualPoll(){
 clearTimeout(visualTimer);
 if(!document.hidden)showVisual();
 if(!window.VisualLink)return;
 visualTimer=setTimeout(visualPoll,$('vSettings').open||window.VisualLink?.webRequest?1000:12000)
}
$('visual').onclick=()=>{$('vSettings').showModal();visualPoll()};
$('vEnable').onclick=()=>{
 if(mode!=='cloud'){ $('vSettings').close();settings();return }
 window.VisualLink.connect(auth.device?'':auth.refresh);showVisual()
};
$('vRefresh').onclick=()=>{window.VisualLink.refresh();$('vReport').textContent='기기에서 확인 중…'};
$('vDisable').onclick=()=>{window.VisualLink.stop();showVisual()};
function closeBook(){
 $('toolsDialog').close();
 $('clubsDialog').close();clearClubs();$('cat').replaceChildren();
 $('balanceDialog').close();editingBalance=null;$('balanceAmount').value='';
 $('ruleList').close();$('ruleDetail').close();activeRule=null;
 $('planDialog').close();
 decision=null;reviewList=[];reviewMode='pending';$('reviewConfirm').close();
 for(const id of ['reviewItem','reviewEffect','reviewError'])$(id).textContent='';
 pcWaiting=pcResult="";phonePoll=webCheck=webRevision=0;overview=null;matchedCards.clear();cardFilter='';bankFilter='';filter='전체';summaryVersion++;summaryMessage='';
 $('resumePanel').hidden=true;retryOnResume=false;
 generation++;auth=null;vault=null;salt=null;mode='';records=[];active=null;syncTime='';tab=0;$('login').reset();$('form').reset();$('ident').textContent='';render()
}
async function restoreBook(){
 if(!session)return restoreBrowser();
 if(!session||busy||mode||document.querySelector('dialog[open]')||!session.available())return;
 restoring=true;busy=true;retryOnResume=false;
 $('shell').inert=true;$('content').hidden=true;$('resumePanel').hidden=true;
 $('connect').querySelector('span').textContent='연결 중';
 report('저장된 계정으로 개인 장부를 여는 중…');
 try{
  const t=await deviceToken();
  auth={device:true,uid:t.uid,id:t.id,expire:Date.now()+3300000,uri:base+encodeURIComponent(t.uid)+'/entries'};
  mode='cloud';await reload()
 }catch(e){
  closeBook();
  const expired=e.status===401;
  retryOnResume=!expired&&e.status!==403;
  $('resumePanel').hidden=false;
  report('개인 장부를 열지 못했어요.');
  $('resumeNote').textContent=expired?'인증이 만료됐어요. 계정 연결에서 다시 로그인해 주세요.':e.status===403?error(e):'로그인은 유지 중이에요. 인터넷 연결을 확인하고 다시 연결해 주세요.';
  $('retryAccount').hidden=expired;
 }finally{
  busy=false;restoring=false;$('shell').inert=false;$('content').hidden=false;showVisual();
  if(queuedShare){const share=queuedShare;queuedShare='';window.reviewSharedText(share)}
 }
}
$('retryAccount').onclick=restoreBook;
$('forgetAccount').onclick=async()=>{if(!busy&&!session){const ok=await forgetBrowser();closeBook();if(!ok)report('브라우저 저장소를 확인해 주세요.');return}if(!busy&&session){window.VisualLink?.webStop?.();const ok=session.forget();closeBook();showVisual();if(!ok)report('로그인 정보 삭제에 실패했어요. 기기 저장소를 확인해 주세요.')}};
function settings(){
 $('clubsEdit').hidden=mode!=='cloud'||!overview;
 if(restoring)return;
 $('signin').hidden=!!mode;$('signed').hidden=!mode;$('refresh').hidden=mode!=='cloud';
 $('ident').textContent=mode==='cloud'?'Firebase에 연결됨'+(auth.email?' · '+auth.email:'')+(auth.device||auth.saved?' · 로그인 유지 중':''):'이 기기에만 저장 중';
 $('logout').textContent=mode==='cloud'&&session?'로그아웃 및 자동 연결 해제':mode==='cloud'?'로그아웃':'장부 닫기';
 $('notice').textContent='';$('devicePass').value='';$('localForm').open=false;
 try{$('device').textContent=localStorage.getItem(storage)?'장부 잠금 해제':'새 기기 장부 만들기'}catch{}
 $('settings').showModal()
}
function connected(){ $('resumePanel').hidden=true;retryOnResume=false;$('settings').close();$('login').reset();if(pending)edit();showVisual() }
$('localLogin').onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;
 try{await openVault($('devicePass').value);records=await localData();if(!$('settings').open){closeBook();return}mode='local';render();connected()}
 catch{vault=null;$('notice').textContent='기기 암호 또는 브라우저 저장소를 확인해 주세요.'}
 finally{$('devicePass').value='';busy=false}};
$('login').onsubmit=async e=>{
 e.preventDefault();if(busy)return;busy=true;$('notice').textContent='확인 중…';
 try{
 const info=await request('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+apiKey,'POST',{email:$('email').value.trim(),password:$('password').value,returnSecureToken:true});
 if(!$('settings').open)return;
 auth={uid:info.localId,email:info.email,id:info.idToken,refresh:info.refreshToken,expire:Date.now()+3300000,uri:base+encodeURIComponent(info.localId)+'/entries'};
 mode='cloud';await reload();
 if(!session&&browserVault&&$('settings').open){
  if($('keepLogin').checked){
   try{await rememberBrowser(auth)}
   catch{report('장부는 열렸지만 로그인 유지에 실패했어요. 이 브라우저의 저장소를 확인하세요.')}
  }else if(retryOnResume&&!await forgetBrowser())report('기존 로그인 저장 여부를 확인하지 못했어요.')
 }
 if(session){
  if(session.remember(info.localId,info.refreshToken)){
   auth.device=true;auth.uid=info.localId;delete auth.refresh;
   await readOverview(records);render()
  }else report('장부는 열렸지만 로그인 유지에 실패했어요. 휴대폰 저장 공간을 확인해 주세요.')
 }
 connected()
 }catch(e){closeBook();$('notice').textContent=error(e)}finally{busy=false;$('password').value=''}
};
$('logout').onclick=async()=>{
 if(busy){$('notice').textContent='동기화가 끝나면 다시 눌러 주세요.';return}
 let ok=true;
 if(mode==='cloud'){
  if(session){window.VisualLink?.webStop?.();ok=session.forget();}
  else if(browserVault&&auth?.saved){busy=true;try{ok=await forgetBrowser()}finally{busy=false}}
  else if(window.VisualLink)window.VisualLink.stop()
 }
 closeBook();showVisual();$('settings').close();
 if(!ok)report('로그인 정보 삭제에 실패했어요. 기기 저장소를 확인해 주세요.')
};
$('settings').onclose=()=>{$('password').value='';$('devicePass').value='';if(!mode)pending=null};
$('refresh').onclick=sync;
$('connect').onclick=settings;
$('help').onclick=()=>$('info').showModal();
function updateHint(){
 const k=$('kind').value,c=$('cat').value,bank=isBank($('source').value);
 $('bankPresetBox').hidden=!bank;
 const key=overview?.bankKeys?.[active?.id];
 $('bankScopeBox').hidden=!(mode==='cloud'&&active&&active.source===$('source').value&&sameBank(key,active.source));
 $('bankScope').options[2].disabled=!overview?.bankRules?.[key];
 const hint={
  '지출':'개인 지출에 포함해요.','수입':'개인 수입에 포함해요.',
  '이체':'본인 계좌 이동은 수입·지출에서 제외해요. 페이 충전은 지출로 선택하세요.',
  '대납':'개인 지출에서 제외하고 돌려받을 금액에 더해요.',
  '정산 입금':'수입에서 제외하고 돌려받을 금액에서 빼요.',
  '대납 환불':'수입에서 제외하고 대납 잔액에서 빼요. 대납과 무관한 코트 환불은 이체로 선택하세요.',
  '환불':'개인 지출에서 차감해요. 공용 비용은 대납 환불로 선택하세요.',
  '카드대금':'카드 승인과 중복되지 않도록 지출에서 제외해요.'
 };
 $('hint').textContent=k==='지출'&&c.endsWith('충전')?'충전 시 지출에 포함해요. 같은 충전금으로 결제한 내역은 이체의 ‘충전금 사용’으로 분류하세요.':
  k==='이체'&&c==='코트 환불'?'수입·지출과 대납 잔액을 모두 그대로 유지해요.':
  k==='이체'&&c==='충전금 사용'?'이미 충전 시 지출에 넣은 금액을 다시 더하지 않아요.':hint[k]||'';
}
function updateCats(){
 const k=$('kind').value;
 $('cat').innerHTML=(cats[k]||[k]).map(c=>'<option value="'+txt(c)+'">'+txt(c==='이체'?'미분류':clubLabel(c))+'</option>').join('');
 $('catlabel').hidden=!cats[k];$('bankPreset').value='';updateHint()
}
$('bankPreset').innerHTML+=bankPresets.map(([k,c],i)=>{
 const label=({'아파트 월세':'주거용 아파트 월세','사무실 월세':'업무용 사무실 월세'})[c]||c;
 return '<option value="'+i+'">'+k+' · '+label+'</option>'
}).join('');
$('bankPreset').onchange=()=>{
 const i=$('bankPreset').value;if(!i)return;
 const [k,c]=bankPresets[Number(i)];$('kind').value=k;updateCats();$('cat').value=c;
 $('bankPreset').value=i;updateHint()
};
$('kind').innerHTML=opts(types);$('source').innerHTML=opts(methods);$('kind').onchange=updateCats;
$('source').onchange=$('cat').onchange=()=>{$('bankPreset').value='';updateHint()};
let creation=null;
function edit(r){
 if(!mode){settings();return}
 active=r||null;creation=null;
 $('bankScope').value='learn';
 $('warning').textContent='';$('editTitle').textContent=r?'거래 수정':pending?'가져온 거래 확인':'거래 기록';$('remove').hidden=!r;
 $('origin').textContent=mode==='cloud'?'저장을 누르면 이 항목을 개인 Firebase 장부에 반영합니다.':'이 기기의 브라우저 저장소에 기록합니다.';
 $('origin').classList.toggle('review',!!pending);
 $('kind').innerHTML=(pending&&!pending.kind?'<option value="">구분 선택</option>':'')+opts(types);
 $('source').innerHTML=(pending&&!pending.source?'<option value="">수단 선택</option>':'')+opts(methods);
 if(pending)$('origin').textContent=(pending.date?'날짜와 금액을 확인하세요. ':'날짜가 없어 오늘로 채웠어요. ')+(pending.incoming?'입금은 수입·정산·이체 중에서 선택하세요. ':'구분과 결제 수단을 확인하세요. ')+(mode==='cloud'?'저장 시 개인 장부에 반영돼요.':'이 기기에만 저장돼요.');
 $('amount').value=r?.amount||pending?.amount||'';$('merchant').value=r?.merchant||'';
 $('date').value=r?.date||pending?.date||dateK();
 $('source').value=r?.source??pending?.source??(bankFilter||methods[0]);
 $('kind').value=r?.kind??pending?.kind??types[0];updateCats();if(r)$('cat').value=r.cat;
 if(pending?.cat)$('cat').value=pending.cat;
 if(pending&&!pending.cat&&['지출','환불'].includes(pending.kind))$('cat').value='기타';
 updateHint();
 $('editor').showModal()
}
$('create').onclick=()=>edit();
$('editor').onclose=()=>{pending=null;active=null;creation=null};
$('editor').oncancel=e=>{if(busy)e.preventDefault()};
$('merchant').onchange=()=>{
 if(active)return;
 const s=$('merchant').value;
 if(isBank($('source').value)){
  const cat=describedExpense(s);
  if(cat&&$('kind').value==='지출'&&$('cat').selectedIndex===0){$('cat').value=cat;updateHint()}
  return
 }
 const rule=ledgerView({merchant:s,kind:$('kind').value});
 if(rule.kind!==$('kind').value){
  $('kind').value=rule.kind;updateCats();$('cat').value=rule.cat;
 }else if(/코트 예약|코트비|테니스공/.test(s)&&$('kind').value==='지출'){
 $('kind').value='대납';updateCats();$('cat').value=/테니스공/.test(s)?'클럽 A':'기타 대납';$('hint').textContent='클럽 대납으로 추정했어요. 소속과 금액을 확인하세요.'
 }else if(/구글|Google Ireland|유튜브/i.test(s)&&$('kind').value==='수입')$('cat').value='유튜브';
 else if(/레슨|테니스|클럽회비/.test(s)&&$('kind').value==='지출')$('cat').value='테니스'
};
function uid(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')}
// Same first payment from two unsynchronised clients competes for one create.
// A confirmed separate purchase gets its own random ID. Retries reuse the draft.
async function assignIdentity(r,separate){
 const key=JSON.stringify(['entry-v1',auth.uri,r.date,r.source,r.kind,r.amount,r.merchant.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase()]);
 if(!creation||creation.key!==key){
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(key)));
  const first=Array.from(bytes.slice(0,16),n=>n.toString(16).padStart(2,'0')).join('');
  creation={key,id:separate||records.some(x=>x.id===first)?uid():first,created:r.created}
 }
 r.id=creation.id;r.created=creation.created
}
async function bankDecision(r,bearer){
 if(!active||$('bankScopeBox').hidden||$('bankScope').value==='once')return;
 const key=overview?.bankKeys?.[r.id],forget=$('bankScope').value==='forget';
 if(!sameBank(key,r.source)||active.source!==r.source)return;
 if(!forget&&(pendingBank(r)||(active.kind===r.kind&&active.cat===r.cat)))return;
 const decision=forget?null:{kind:r.kind,cat:r.cat};
 const before=overview.bankRules?.[key];
 if(decision?.kind===before?.kind&&decision?.cat===before?.cat)return;
 const state=await summaryRead(auth,bearer),cloud=state.cloud,now=cloud?.bankRules?.[key];
 if(cloud?.bankKeys?.[r.id]!==key||now?.kind!==before?.kind||now?.cat!==before?.cat)throw Object.assign(Error(),{status:412});
 const rules={...cloud.bankRules};
 if(forget)delete rules[key];else rules[key]=decision;
 const next={...cloud,bankRules:checkedBankMap(rules,true)};
 if(cloud.forecast||cloud.rules)next.costs=costSnapshot(personalRows(records.map(x=>x.id===r.id?r:x),next),dateK().slice(0,7),next.rules);
 return {state,next}
}
async function commitEntry(r,del){
 if((del&&!active)||(active&&(!active.version||active.id!==r.id)))throw Object.assign(Error(),{status:412});
 const currentDocument=active?{updateTime:active.version}:{exists:false};
 const uri=base.slice(0,-'/users/'.length)+':commit';
 const name=decodeURIComponent(new URL(auth.uri).pathname.slice('/v1/'.length))+'/'+r.id;
 const fields={};for(const k of entryKeys)fields[k]=typeof r[k]==='number'?{integerValue:String(r[k])}:{stringValue:r[k]};
 const write=del?{delete:name,currentDocument}:{update:{name,fields},currentDocument};
 const bearer=await token();
 try{
  const decision=!del&&await bankDecision(r,bearer);
  if(decision){
   // Save the category and its future matching rule together, or neither.
   const saved=await summaryCommit(decision.state,decision.next,bearer,[write]);
   overview=saved.payload;
   return unpack({name,fields,updateTime:saved.versions[0].updateTime})
  }
  const resp=await request(uri,'POST',{writes:[write]},bearer);
  if(!Array.isArray(resp.writeResults)||resp.writeResults.length!==1)incomplete();
  return del?r:unpack({name,fields,updateTime:resp.writeResults[0].updateTime})
 }catch(e){
  // A missing acknowledgement does not tell us whether the server wrote the row.
  if(active&&(e.status===403||e.status===404)){
   // A rule inspecting the previous resource can reject an edit after a peer deleted it.
   try{await request(auth.uri+'/'+r.id,'GET',null,bearer)}
   catch(check){if(check.status===404)throw Object.assign(Error(),{status:412})}
   throw e
  }
  if(!e.status||e.status>=500||e.status===412){
   let remote;
   try{
    const doc=await request(auth.uri+'/'+r.id,'GET',null,bearer);
    if(doc.name===name)remote=unpack(doc)
   }catch(readError){
    if(del&&readError.status===404&&e.status!==412)return r
   }
   if(!del&&remote&&entryKeys.every(k=>remote[k]===r[k]))return remote
  }
  throw e
 }
}
async function change(r,del,separate=false){
 if(busy){$('warning').textContent='동기화가 끝나면 다시 눌러 주세요.';return}
 if(!valid(r)||/(\d[\s-]*){10,}|비밀번호|인증번호|OTP/i.test(r.merchant)){$('warning').textContent='내용과 금액을 확인하고 개인정보를 제외해 주세요.';return}
 busy=true;$('submit').disabled=true;$('remove').disabled=true;
 try{
 let list=mode==='local'?await localData():records;
 if(mode==='cloud'){
  if(!active&&!del)await assignIdentity(r,separate);
  r=await commitEntry(r,del)
 }
 let updated=list.filter(x=>x.id!==r.id);if(!del)updated.push(r);
 if(mode==='local')await persist(updated);
 if(mode==='cloud')await readOverview(updated);
 records=updated;$('editor').close();month=r.date.slice(0,7);
 if(bankFilter&&r.source!==bankFilter)bankFilter='';
 if(!bankFilter||filter!=='미분류')filter='전체';
 render()
 }catch(e){$('warning').textContent=error(e)}finally{busy=false;$('submit').disabled=false;$('remove').disabled=false}
}
$('form').onsubmit=e=>{
 e.preventDefault();const val=$('amount').value.replaceAll(',','').trim();
 if(!/^\d{1,12}$/.test(val)){$('warning').textContent='원 단위 정수 금액을 확인하세요.';return}
 const r={id:active?.id||uid(),created:active?.created||Date.now(),amount:Number(val)};
 for(const k of ['date','kind','source','cat','merchant'])r[k]=$(k).value.trim();
 const separate=!active&&records.some(x=>x.date===r.date&&x.amount===r.amount&&x.source===r.source&&x.kind===r.kind);
 if(separate&&!window.confirm('같은 날짜, 결제 수단, 구분, 금액의 거래가 있어요. 별도 거래가 맞나요?'))return;
 change(r,false,separate)
};
$('remove').onclick=()=>$('confirm').showModal();$('cancel').onclick=()=>$('confirm').close();
$('yes').onclick=()=>{$('confirm').close();if(active)change(active,true)};
$('prev').onclick=()=>{month=move(-1);render()};$('next').onclick=()=>{month=move(1);render()};$('month').onclick=()=>{month=dateK().slice(0,7);render()};
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.classList.contains('cross')){if(!busy||b.closest('dialog').id==='toolsDialog')b.closest('dialog').close();return}
 if(b.id==='chooseRule'){ruleEditor();return}
 if(b.dataset.costId){ruleDetail(b.dataset.costId);return}
 if(b.id==='openPlan'){showPlan();return}
 if(b.dataset.balance){openBalance(b.dataset.balance);return}
 if(b.dataset.bank!==undefined){
  bankFilter=b.dataset.bank;filter='전체';tab=1;render();document.querySelector('.box.tall')?.scrollIntoView({block:'start'});return
 }
 if(b.dataset.card!==undefined){bankFilter='';cardFilter=b.dataset.card;tab=2;render();document.querySelector('.detailHead')?.scrollIntoView({block:'center'});return}
 if(b.dataset.page==='5')reviewMode=b.dataset.show||'pending';
 if(b.dataset.reviewMode){reviewMode=b.dataset.reviewMode;render();return}
 if(b.dataset.decide!==undefined){askReview(b);return}
 if(b.dataset.page!==undefined)nav(+b.dataset.page);
 if(b.dataset.filter){filter=b.dataset.filter;render()}
 if(b.dataset.edit)edit(ledgerView(unflag(records.find(x=>x.id===b.dataset.edit))))
});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden||document.querySelector('dialog[open]'))return;
 if(mode){if(Date.now()-webCheck>60000)webCheck=0;sync();visualPoll()}else if(retryOnResume)restoreBook()
});
window.addEventListener('online',()=>{if(retryOnResume)restoreBook();else if(mode==='cloud'&&!document.querySelector('dialog[open]'))sync()});
window.addEventListener('storage',e=>{if(e.key===storage&&mode==='local')sync()});
// User-provided text only. Never use a clipboard API, background listener or network parser.
function describedExpense(text){
 const s=text.replace(/[^가-힣a-zA-Z]/g,'').toUpperCase();
 if(/환불|취소|반환|입금|정산|대납|카드대금|내계좌|본인계좌|자동충전설정/.test(s))return '';
 if(s.includes('충전')){
  if(/네이버페이|NAVERPAY|NPAY|엔페이/.test(s))return '네이버페이 충전';
  if(/당근페이|KAROTPAY/.test(s))return '당근페이 충전';
  if(/토스페이|TOSSPAY/.test(s))return '토스페이 충전';
  if(/지역화폐|지역사랑상품권|다온카드/.test(s))return '지역화폐 충전'
 }
 if(s.includes('월세')){
  if(/사무실/.test(s))return '사무실 월세';
  if(/아파트/.test(s))return '아파트 월세'
 }
 return ''
}
function parseSnippet(raw,today=dateK()){
 if(!raw||raw.length>600)return {error:'짧은 거래 문구 한 건만 넣어 주세요.'};
 const s=raw.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g,'').replace(/\s+/g,' ').trim();
 const flat=s.replace(/\s/g,'');
 if(/인증|비번|비밀|코드|보안|카드번호|계좌번호|승인번호|로그인|otp|pass(word|code)|verify|verification|https?:|www\./i.test(flat)||/(?:\d-?){13,}|\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4}/.test(s))
   return {error:'민감한 정보나 링크가 있을 수 있어요. 거래 종류와 금액만 넣어 주세요.'};
 if(/예정|예상|광고|이벤트|거절|거부|실패|요청|미완료|한도초과|처리중|보류|잔액부족|안내문|포인트|할인쿠폰/.test(flat))
   return {error:'완료된 거래인지 확인할 수 없어요. 거래 내역에서 확인해 주세요.'};
 const money=/(?:[+-]\s*)?(?:[1-9]\d{0,2}(?:,\d{3}){1,3}|[1-9]\d{0,11})\s*원/g;
 const stripped=s.replace(/(?:잔액|잔고|누적(?:금액|이용액)?|사용가능(?:금액)?|결제가능(?:금액)?)\s*[:：]?\s*[+-]?\s*[\d,]+\s*원/g,' ');
 const amounts=[...stripped.matchAll(money)];
 if(amounts.length!==1||/[\d,.]$|[,.]\s+$/.test(stripped.slice(0,amounts[0].index))||
    (stripped.match(/[\d,]\s*원/g)||[]).length!==1)
   return {error:'거래 금액을 한 개만 넣어 주세요. 예) 출금 12,000원'};
 const amount=Number(amounts[0][0].replace(/\D/g,''));
 if(!Number.isSafeInteger(amount)||amount<=0||amount>999999999999)return {error:'금액을 확인해 주세요.'};
 const sources=[['신한은행',/신한은행|신한SOL뱅크|신한쏠뱅크/i],['신한카드',/신한카드|신한SOL페이|신한쏠페이|신한플레이/i],['토스뱅크',/토스(?!증권|페이)|TOSSBANK/i],['카카오페이',/카카오페이|KAKAOPAY/i],['현대카드',/현대카드/],['네이버페이',/네이버페이/]].filter(x=>x[1].test(flat));
 const banks=sources.filter(([v])=>isBank(v));
 const source=sources.length===1?sources[0][0]:banks.length===1&&sources.every(([v])=>isBank(v)||v.endsWith('페이'))?banks[0][0]:'';
 let kind='',incoming=false;
 if(/환불|승인취소|결제취소|취소완료|취소/.test(flat))kind='환불';
 else if(/카드(?:결제|이용)?대금|카드값/.test(flat))kind='카드대금';
 else if(/내계좌|본인계좌|충전/.test(flat))kind='이체';
 else if(/입금|받았|받기완료|보내주/.test(flat))incoming=true;
 else if(/이체|송금|보냈/.test(flat))kind='이체';
 else if(/출금|승인|결제|사용하셨/.test(flat))kind='지출';
 const dm=s.match(/(?:^|[^\d])(?:(20\d\d)[./년-]\s*)?(\d{1,2})[./월-]\s*(\d{1,2})(?:일|(?=[^\d]|$))/);
 let date='';
 if(dm){
   const md=dm[2].padStart(2,'0')+'-'+dm[3].padStart(2,'0');
   const year=dm[1]||Number(today.slice(0,4))-(md>today.slice(5)?1:0);
   date=year+'-'+md;
   if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>today)return {error:'날짜가 모호해요. 날짜를 빼거나 연·월·일을 확인해 주세요.'}
 }
 const rule=ledgerView({merchant:s,kind:incoming?'수입':kind});
 if(isBank(source)&&!incoming&&/코트비?환불/.test(flat))return {amount,kind:'대납 환불',cat:'기타 대납',source,date,incoming};
 const expenseCat=describedExpense(flat);
 if(expenseCat&&!incoming&&kind!=='카드대금'&&!source.endsWith('카드'))return {amount,kind:'지출',cat:expenseCat,source,date,incoming};
 if(isBank(source)&&/내계좌|본인계좌|계좌간이체|자산이동/.test(flat)&&kind!=='환불')return {amount,kind:'이체',cat:'본인 계좌 이동',source,date,incoming};
 if(['대납','정산 입금','대납 환불'].includes(rule.kind))return {amount,kind:rule.kind,cat:rule.cat,source,date,incoming};
 return {amount,kind,source,date,incoming}
}
function showImport(message=''){
 $('snippet').value='';$('importError').textContent=message;
 if(!$('importDialog').open)$('importDialog').showModal()
}
function acceptSnippet(raw){
 const draft=parseSnippet(raw);
 $('snippet').value='';
 if(draft.error){showImport(draft.error);return}
 $('importDialog').close();pending=draft;edit()
}
$('openImport').onclick=()=>showImport();
$('parse').onclick=()=>acceptSnippet($('snippet').value);
$('importDialog').onclose=()=>{$('snippet').value='';$('importError').textContent=''};
window.reviewSharedText=data=>{
 if(restoring&&typeof data==='string'&&data.length<=3500&&!queuedShare){queuedShare=data;return true}
 if(busy||document.querySelector('dialog[open]')||typeof data!=='string'||data.length>3500)return false;
 try{acceptSnippet(new TextDecoder().decode(Uint8Array.from(atob(data),x=>x.charCodeAt(0))));return true}
 catch{return false}
};
render();
// Check one newest entry while viewing the ledger. A full sync also catches edits,
// older imports and deletions. Never replace a partially entered search or form.
let probing=false;
function canWatch(){
 return mode==='cloud'&&!busy&&!document.hidden&&!document.querySelector('dialog[open]')&&
  !(tab===1&&($('search')?.value||document.activeElement===$('search')))
}
async function watchLedger(){
 if(probing||!canWatch()||![0,1].includes(tab))return;
 const a=auth,g=generation;
 probing=true;
 try{
  const bearer=await token();
  if(auth!==a||generation!==g)return;
  const page=await request(a.uri+'?pageSize=1&orderBy=created%20desc','GET',null,bearer);
  if(auth!==a||generation!==g||!canWatch())return;
  const latest=page.documents?.[0];
  if(!latest){if(records.length)await sync();return}
  const r=unpack(latest);
  if(!records.some(x=>x.id===r.id&&x.version===r.version))await sync()
 }catch{if(auth===a&&canWatch())report('새 거래 확인 지연 · 마지막 장부 유지 중')}
 finally{probing=false}
}
if(window.VisualLink)visualPoll();
else{
 setInterval(watchLedger,30000);
 setInterval(()=>{if(canWatch())sync()},300000)
}
if(session){$('rememberNote').hidden=false;restoreBook()}
else if(browserVault){$('browserRemember').hidden=false;restoreBrowser()}
