'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const D=require('../family-v2.js'),G=require('../spend-guard-2.2.1.js');

// Run the real classic scripts in sequence with a small, isolated DOM/storage
// fixture. Only node:test and Node built-ins are needed. No browser data is used.
function demo(raw,{readBlocked=false}={}){
 const data=new Map(raw===undefined?[]:[[D.KEY,raw]]),writes=[],elements=new Map();
 const storage={
  getItem(key){if(readBlocked)throw Error('blocked');return data.get(key)??null;},
  setItem(key,value){
   if(this.full)throw Error('quota');
   if(this.ignore)return;
   writes.push(key);data.set(key,value);
  }
 };
 function events(){
  const handlers={};
  return {
   addEventListener(name,fn){(handlers[name]??=[]).push(fn);},
   dispatchEvent(event){for(const fn of handlers[event.type]||[])fn(event);}
  };
 }
 function el(id){
  if(!elements.has(id))elements.set(id,{
   ...events(),hidden:true,open:false,dataset:{},textContent:'',innerHTML:'',
   close(){this.open=false;},showModal(){this.open=true;},
   querySelector(){return null;},querySelectorAll(){return [];},setAttribute(){},
   classList:{add(){},remove(){}}
  });
  return elements.get(id);
 }
 const window=events(),document={...events(),body:el('body'),getElementById:el,querySelector:el,querySelectorAll:()=>[]};
 const context=vm.createContext({window,document,localStorage:storage,location:{hash:''},
  setTimeout(){},clearTimeout(){},
  MutationObserver:class {observe(){}},
  CustomEvent:class {constructor(type,{detail}){this.type=type;this.detail=detail;}}
 });
 for(const file of ['community-start-2.3.js','family-v2.js','messages-2.2.js','spend-guard-2.2.1.js','community-domain-2.3.js','community-ui-2.3.js']){
  vm.runInContext(readFileSync(join(__dirname,'..',file),'utf8'),context,{filename:file});
 }
 return {storage,data,writes,window,document,el,core:vm.runInContext('Wasl',context),saved:()=>JSON.parse(data.get(D.KEY))};
}

test('a new local demo starts empty, navigation and resume do not rewrite it',()=>{
 const app=demo();
 assert.deepEqual(app.saved().members,[]);
 assert.equal(app.saved().wallet,125000);
 app.window.dispatchEvent({type:'hashchange'});
 app.document.dispatchEvent({type:'visibilitychange'});
 assert.deepEqual(app.writes,[D.KEY]);
});
test('malformed, incomplete, and incompatible records are preserved byte for byte',()=>{
 const good=D.createState();
 for(const raw of ['', '{', 'null', JSON.stringify({...good,schema:3}),JSON.stringify({...good,requests:null}),
  JSON.stringify({...good,tx:[null]}), JSON.stringify({...good,members:[{}]}),JSON.stringify({...good,wallet:-1})]){
  const app=demo(raw);
  app.document.dispatchEvent({type:'visibilitychange'});
  assert.match(app.el('screen').innerHTML,/للقراءة فقط/);
  assert.throws(()=>app.core.commit('deposit',{amount:1}));
  assert.deepEqual(app.writes,[]);assert.equal(app.data.get(D.KEY),raw);
 }
});
test('blocked storage is read-only and does not display invented funds',()=>{
 const app=demo(undefined,{readBlocked:true});
 assert.match(app.el('screen').innerHTML,/للقراءة فقط/);
 assert.doesNotMatch(app.el('screen').innerHTML,/125,000/);
 assert.equal(app.el('messageTrigger').disabled,true);
 assert.deepEqual(app.writes,[]);
});
test('a stale page cannot restore an older balance or overwrite incompatible data',()=>{
 const app=demo(),newer={...app.saved(),wallet:45000,extraField:{keep:true}};
 app.data.set(D.KEY,JSON.stringify(newer));
 assert.throws(()=>app.core.commit('deposit',{amount:1}),/تغيّرت/);
 assert.deepEqual(app.saved(),newer);
 app.data.set(D.KEY,'{');
 app.window.dispatchEvent({type:'storage',key:D.KEY,newValue:'{'});
 assert.throws(()=>app.core.commit('deposit',{amount:1}),/للقراءة/);
 assert.equal(app.data.get(D.KEY),'{');
});
const home={amount:500,memberId:'m1',category:'produce',merchant:'متجر الحي',operationKey:'house-123'};
for(const [action,payload] of [
 ['pay',{kind:'pay',title:'خدمة',amount:500}],
 ['familyPay',{memberId:'m2',category:'food',merchant:'متجر الحي',amount:500}],
 ['householdPay',home],
 ['socialGift',{recipient:'صديق',occasion:'rafd',color:'gold',note:'مبارك',amount:500,operationKey:'gift-123'}]
]){
 test(action+' only posts once and notifies after storage confirmation',async()=>{
  const initial=D.createState();initial.extraField={kept:true};
  const app=demo(JSON.stringify(initial));
  app.core.commit('householdSettings',{enabled:true,limit:3000,perPayment:1000,members:['m1']});
  await Promise.resolve();
  const before=app.data.get(D.KEY);
  app.storage.full=true;
  if(action==='householdPay'){
   // Exercise the actual community confirmation handler, including retry.
   for(const [id,key] of [['cPayer','memberId'],['cHouseCategory','category'],['cMerchant','merchant'],['cHouseAmount','amount']]){
    app.el(id).value=String(payload[key]);
   }
   app.document.dispatchEvent({type:'submit',target:{dataset:{communityForm:'housePay',key:payload.operationKey}},preventDefault(){}});
   const confirm={dataset:{community:'confirm'},closest(selector){return selector==='[data-community]'?this:null;}};
   app.document.dispatchEvent({type:'click',target:confirm});
   assert.equal(confirm.disabled,false);
   assert.match(app.el('communityError').textContent,/تعذر الحفظ/);
   assert.match(app.el('dialogTitle').textContent,/تأكيد مشتريات البيت/);
   app.retry=()=>app.document.dispatchEvent({type:'click',target:confirm});
  }else assert.throws(()=>app.core.commit(action,payload),/تعذر الحفظ/);
  app.storage.full=false;app.storage.ignore=true;
  assert.throws(()=>app.core.commit(action,payload),/تعذر تأكيد/);
  await Promise.resolve();
  assert.equal(app.el('paymentLive').hidden,true);
  assert.equal(app.data.get(D.KEY),before);
  app.storage.ignore=false;
  if(app.retry){
   app.retry();
   assert.match(app.el('dialogTitle').textContent,/تم تسجيل مشتريات البيت/);
  }else app.core.commit(action,payload);
  await Promise.resolve();
  assert.equal(app.saved().wallet,124500);
  assert.equal(app.saved().tx.length,1);
  assert.deepEqual(app.saved().extraField,{kept:true});
  assert.deepEqual(app.writes,[D.KEY,D.KEY]);
  assert.equal(app.el('paymentLive').hidden,false);
  assert.equal(app.el('paymentLiveOpen').dataset.id,app.saved().tx[0].id);
 });
}
test('legacy allowance snapshots never inherit a new limit',()=>{
 const before=D.createState();
 before.tx.push({id:'legacy',at:12345,amount:-5,kind:'familyPay',memberId:'m2',receipt:{allowanceLeft:100}});
 const app=demo(JSON.stringify(before));
 app.core.commit('familyPay',{memberId:'m2',category:'food',merchant:'متجر الحي',amount:800});
 const [payment,old]=app.saved().tx;
 assert.equal(payment.receipt.allowanceTotal,1000);
 assert.equal(G.status(payment).percent,20);
 assert.deepEqual(old,before.tx[0]);assert.equal(G.status(old),null);
 old.receipt.allowanceLeft=null;assert.equal(G.status(old),null);
 old.receipt.allowanceLeft=0;assert.equal(G.status(old).level,'exhausted');
});

test('whole rials accept Western, Arabic and Persian digits with proper grouping',()=>{
 for(const input of ['1234567','1,234,567','١٬٢٣٤٬٥٦٧','۱ ۲۳۴ ۵۶۷']){
  assert.equal(D.number(input),1234567,input);
 }
 assert.equal(D.number('٠'),0);
});
test('ambiguous amounts and blanks cannot silently change or remove the gift limit',()=>{
 const initial=D.createState();
 initial.community={socialLimit:5000};
 const raw=JSON.stringify(initial);
 for(const input of ['١,٥','1 2 3','0x10','1e3','','   ']){
  const app=demo(raw);
  app.el('cSocialLimit').value=input;
  app.document.dispatchEvent({type:'submit',target:{dataset:{communityForm:'socialLimit'}},preventDefault(){}});
  assert.deepEqual(app.writes,[],JSON.stringify(input));
  assert.equal(app.data.get(D.KEY),raw);
  assert.ok(app.el('communityError').textContent);
 }
});
test('stored ISO timestamps display the same Yemen day as millisecond timestamps',()=>{
 const before='2026-12-31T20:59:59.999Z',after='2026-12-31T21:00:00.000Z';
 assert.equal(D.day(before),'2026-12-31');
 assert.equal(D.day(after),'2027-01-01');
 assert.equal(D.day(after),D.day(Date.parse(after)));
 const initial=D.createState();
 initial.tx.push({id:'iso',title:'إيداع',at:after,amount:350,kind:'deposit'});
 const raw=JSON.stringify(initial),app=demo(raw);
 assert.match(app.el('screen').innerHTML,/2027-01-01/);
 assert.equal(app.data.get(D.KEY),raw);
});
for(const [key,action,marker] of [
 ['action','reset','data-action="confirmReset"'],
 ['community','houseSettings','data-community-form="houseSettings"']
]){
 test(action+' survives an unchanged resume and closes when another tab saves',()=>{
  const app=demo(JSON.stringify(D.createState()));
  const button={dataset:{[key]:action},closest(selector){return selector==='[data-'+key+']'?this:null;}};
  app.document.dispatchEvent({type:'click',target:button});
  const dialog=app.el('dialog'),body=app.el('dialogBody'),original=body.innerHTML;
  assert.equal(dialog.open,true);
  assert.ok(original.includes(marker));
  app.document.dispatchEvent({type:'visibilitychange'});
  assert.equal(dialog.open,true);
  assert.equal(body.innerHTML,original);
  const newer=JSON.stringify(app.core.execute(app.saved(),'deposit',{amount:405}));
  app.data.set(D.KEY,newer);
  app.window.dispatchEvent({type:'storage',key:D.KEY,newValue:newer});
  assert.equal(dialog.open,false);
  assert.equal(body.innerHTML,'');
  assert.equal(app.data.get(D.KEY),newer);
  assert.deepEqual(app.writes,[]);
 });
}
