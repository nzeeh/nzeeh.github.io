'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const source=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
let count=0;
async function test(name,run){await run();count++;console.log('PASS '+name);}

// Small browser and Capacitor fakes: no web requests or real device storage.
function shell(platform='web',userAgent='',standalone=false){
 const events={},docEvents={},calls=[],elements={};
 const element=id=>elements[id]??={
  dataset:{},addEventListener(){},showModal(){this.open=true;},close(){this.open=false;},
  querySelector(){return null;}
 };
 const trigger=element('install'),dialog=element('dialog');
 element('nav').querySelector=sel=>({click(){calls.push(sel);}});
 const document={
  getElementById:element,documentElement:{style:{setProperty(){}},classList:{toggle(){}}},
  querySelectorAll:sel=>sel==='[data-platform-action="install"]'?[trigger]:[],
  querySelector:sel=>sel==='dialog[open]'&&dialog.open?dialog:null,
  addEventListener:(name,fn)=>{docEvents[name]=fn;}
 };
 const app={
  addListener(name,fn){events[name]=fn;return Promise.resolve();},
  minimizeApp(){calls.push('minimize');}
 };
 const serviceWorker={
  async register(url){calls.push(url);return {addEventListener(){}};},addEventListener(){}
 };
 const browser={
  addEventListener:(name,fn)=>{events[name]=fn;},document,innerHeight:800,
  MutationObserver:class {},matchMedia:()=>({matches:standalone}),
  navigator:{userAgent,serviceWorker,onLine:true},location:{protocol:'https:',hostname:'localhost'},
  Capacitor:{getPlatform:()=>platform,isNativePlatform:()=>platform!=='web',Plugins:{App:app}}
 };
 browser.window=browser;
 vm.runInNewContext(source('platform-2.1.1.js'),browser);
 const click=(platformAction,platform)=>docEvents.click({target:{closest:()=>({dataset:{platformAction,platform}})}});
 return {events,calls,element,trigger,dialog,click};
}

// Run the actual classic scripts in one lexical environment without injecting
// Wasl or WaslCommunity230 onto the window object.
function household(){
 const ctx=vm.createContext({});
 for(const name of ['family-v2.js','community-domain-2.3.js','household-access-2.3.1.js','household-message-summary-2.3.8.js']){
  vm.runInContext(source(name),ctx,{filename:name});
 }
 assert.equal(ctx.Wasl,undefined);
 assert.equal(ctx.WaslCommunity230,undefined);
 const G=vm.runInContext('WaslHouseholdAccess231',ctx),H=vm.runInContext('WaslHouseholdMessage238',ctx);
 const tx={kind:'householdPay',id:'t1',receipt:{householdLeft:200,householdLimit:1000}};
 const state={schema:2,members:[{id:'m',role:'adult',active:true}],community:{house:{enabled:true,members:['m']}},tx:[tx]};
 const storage={getItem(key){assert.equal(key,'waslpay-family-demo-v2');return JSON.stringify(state);}};
 const nodes={},notes=[],badge={textContent:'2.3.0'};
 nodes.screen={querySelector:()=>({dataset:{id:'m'}})};
 nodes.dialogTitle={textContent:'مصروف البيت'};
 const pay={remove(){this.removed=true;}};
 nodes.dialogBody={
  querySelector(sel){
   if(sel==='[data-community="housePay"]')return pay.removed?null:pay;
   if(sel==='.community-badge')return badge;
   if(sel==='[data-release-238]')return notes.find(n=>n.dataset.release238);
   return null;
  },
  appendChild:n=>notes.push(n),prepend:n=>notes.unshift(n)
 };
 const root={getElementById:id=>nodes[id],createElement:()=>({dataset:{}}),querySelectorAll:()=>[]};
 ctx.document=root;
 Object.defineProperty(ctx,'localStorage',{get(){throw Error('Storage blocked');}});
 return {G,H,nodes,notes,badge,pay,root,state,storage,tx};
}

(async()=>{
 await test('Web registers its worker and handles a late install prompt',async()=>{
  const {events,calls,trigger,click,element}=shell();
  await events.load();
  assert.deepEqual(calls,['./sw.js']);
  assert.equal(trigger.hidden,false);
  click('install');
  assert.match(element('installSteps').innerHTML,/Chrome/);
  assert.equal(element('nativeInstall').hidden,true);
  events.beforeinstallprompt({preventDefault(){}});
  assert.equal(element('nativeInstall').hidden,false);
  click('tab','apple');
  assert.equal(element('nativeInstall').hidden,true);
  events.appinstalled();
  assert.equal(trigger.hidden,true);
  assert.equal(element('installDialog').open,false);
 });
 await test('Safari opens the Apple tab, installed PWA retains worker support',()=>{
  const {click,element}=shell('web','iPhone');
  click('install');
  assert.match(element('installSteps').innerHTML,/Safari/);
  const pwa=shell('web','iPad',true);
  assert.equal(pwa.trigger.hidden,true);
  assert.equal(typeof pwa.events.load,'function');
 });
 await test('Native Android and iOS skip web installs and service worker registration',()=>{
  for(const platform of ['android','ios']){
   const {events,trigger,element}=shell(platform);
   assert.equal(trigger.hidden,true);
   assert.equal(element('installDialog').hidden,true);
   assert.equal(events.beforeinstallprompt,undefined);
   assert.equal(events.load,undefined);
   if(platform==='ios')assert.equal(events.backButton,undefined);
  }
 });
 await test('Android Back closes a dialog, returns to the parent page, then minimizes at home',async()=>{
  const {dialog,events,element,calls}=shell('android');
  dialog.showModal();await events.backButton();
  assert.equal(dialog.open,false);assert.deepEqual(calls,[]);
  for(const page of ['member','profile','family','home']){
   element('screen').dataset.page=page;
   await events.backButton();
  }
  assert.deepEqual(calls,['[data-action="family"]','[data-action="more"]','[data-action="home"]','minimize']);
 });
 await test('Lexical guard checks current delegation and fails closed when storage is blocked',()=>{
  const {G,root,storage,state,pay}=household();
  assert.equal(G.guard(root,storage).allowed,true);
  state.community.house.members=[];
  assert.equal(G.guard(root,storage).reason,'notDelegated');
  assert.equal(pay.removed,true);
  assert.equal(G.guard(root).allowed,false);
 });
 await test('One household summary per live banner, card and receipt, including the 20% boundary',()=>{
  const {H,root,storage,nodes}=household();
  const legacy={dataset:{}},classes=new Set(),children=[];
  const card={dataset:{id:'t1'},querySelector:()=>children[0],appendChild:n=>children.push(n)};
  root.querySelectorAll=()=>[card];
  const row={querySelector:sel=>({textContent:sel==='dt'?'رقم العملية':'t1'})};
  const article={querySelectorAll:()=>[row],querySelector:sel=>sel==='.household-receipt'||legacy.dataset.householdMessageDetail?legacy:null};
  nodes.messagesBody={querySelector:()=>article};
  nodes.paymentLive={classList:{toggle:(k,on)=>on?classes.add(k):classes.delete(k)}};
  nodes.paymentLiveOpen={dataset:{id:'t1'}};
  nodes.paymentLiveText={textContent:'مشتريات'};
  H.enhance(root,storage);H.enhance(root,storage);
  assert.equal(children.length,1);assert.match(children[0].textContent,/20٪/);
  assert.match(legacy.textContent,/20٪.*لم يُخصم/);
  assert.equal(legacy.dataset.householdMessageDetail,'1');
  assert.equal(nodes.paymentLiveText.textContent.match(/20٪/g).length,1);
  assert.ok(classes.has('household-low'));
 });
 await test('Release stamp works once even if accessing localStorage throws',()=>{
  const {H,root,nodes,notes,badge}=household();
  nodes.dialogTitle.textContent='ما الجديد في وَصْل؟';
  H.enhance(root);H.enhance(root);
  assert.equal(notes.length,1);
  assert.equal(badge.textContent,'2.3.8 · الخميس 17 ديسمبر 2026');
 });
 console.log(count+' platform and household integration checks passed.');
})().catch(err=>{console.error(err);process.exitCode=1;});
