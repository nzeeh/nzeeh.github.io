'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const A = require('../association-2.5.js');
const D = require('../family-v2.js');
const M = require('../messages-2.2.js');
const C = require('../community-domain-2.3.js');
const params = {name:'جمعية الحي',start:'2027-12',amount:5000,months:5,dueDay:31,turn:3};
const base = (state,action,payload) => C.run(D,
  (s,a,p) => M.decorate(s,D.execute(s,a,p),a,p),state,action,payload);
const run = (s,action,payload,day='2028-02-01') =>
  A.run({...D,day:()=>day},base,s,action,payload);
const create = (s=D.createState(),extra={}) => run(s,'associationCreate',{...params,...extra});
const pay = (s,month,id=s.associations[0].id) => run(s,'associationPay',{id,month});
const receive = (s,day) => run(s,'associationReceive',{id:s.associations[0].id},day);
const edit = (s,fields) => run(s,'associationEdit',{...s.associations[0],...fields});

test('legacy wallets and unrelated actions have no association defaults or side effects',()=>{
  const s = D.createState();
  s.other = {history:['preserved']};
  const before = JSON.stringify(s);
  assert.ok(A.compatible(s));
  const next = run(s,'deposit',{amount:300});
  assert.equal(next.wallet,s.wallet+300);
  assert.equal(next.associations,undefined);
  const created = create(next,{name:'  جمعية الحي   '});
  assert.equal(created.associations[0].name,params.name);
  assert.equal(created.wallet,next.wallet);
  assert.deepEqual(created.tx,next.tx);
  assert.deepEqual(created.other,s.other);
  assert.ok(A.compatible(created));
  assert.equal(next.associations,undefined);
  assert.equal(JSON.stringify(s),before);
});

test('whole rials, valid calendar, length, payout and duration limits are enforced',()=>{
  const s = D.createState();
  for (const invalid of [
    {name:' '},{name:'س'.repeat(41)},{amount:-1},{amount:0},{amount:1.2},{amount:'2000'},
    {amount:2000001},{start:'2028-1'},{start:'2027-00'},{start:'2027-13'},{start:'9999-12'},
    {months:1},{months:61},{months:3.5},{dueDay:0},{dueDay:32},{turn:-1},{turn:6},
    {months:60,amount:2000000,turn:1}
  ]) assert.throws(()=>create(s,invalid));
  assert.equal(s.associations,undefined);
  assert.equal(s.tx.length,0);
  assert.equal(create(s,{months:60,dueDay:1,turn:60}).associations[0].months,60);
});

test('editing before activity can reschedule a single circle and never post money',()=>{
  const s = create(create(),{name:'الجمعية الثانية'});
  s.associations[0].extraField = {kept:true};
  const before = JSON.stringify(s);
  const fields = {name:'جمعية العمل',amount:4200,start:'2028-01',months:4,dueDay:10,turn:0};
  const changed = edit(s,fields);
  assert.deepEqual(changed.associations,[{...s.associations[0],...fields},s.associations[1]]);
  assert.equal(changed.wallet,s.wallet);
  assert.deepEqual(changed.tx,s.tx);
  assert.equal(A.schedule(changed.associations[0],changed)[0].due,'2028-01-10');
  assert.throws(()=>edit(s,{id:'missing'}));
  assert.throws(()=>edit(s,{amount:0}));
  assert.throws(()=>edit(s,{dueDay:32}));
  assert.equal(JSON.stringify(s),before);
});

test('a paid installment locks its terms while allowing a later turn choice and preserving receipts',()=>{
  const s = pay(create(undefined,{turn:0}),'2027-12');
  const before = JSON.stringify(s);
  for (const fields of [{amount:6000},{start:'2027-11'},{months:6}]) assert.throws(()=>edit(s,fields));
  const changed = edit(s,{turn:3,dueDay:5,name:'جمعية جديدة'});
  assert.equal(changed.wallet,s.wallet);
  assert.deepEqual(changed.tx,s.tx);
  assert.ok(A.compatible(changed));
  assert.equal(A.schedule(changed.associations[0],changed)[0].paid,true);
  assert.match(changed.tx[0].receipt.target,/جمعية الحي/);
  const collected = receive(changed);
  assert.match(collected.tx[0].receipt.target,/جمعية جديدة/);
  assert.equal(collected.wallet,s.wallet+25000);
  assert.equal(JSON.stringify(s),before);
});

test('a payout even before the first payment locks the original turn and pool terms',()=>{
  const s = receive(create());
  for (const fields of [{turn:0},{turn:2},{months:6},{amount:1000},{start:'2027-11'}])
    assert.throws(()=>edit(s,fields));
  const next = edit(s,{name:'جمعية الأسرة',dueDay:22});
  assert.equal(next.associations[0].dueDay,22);
  assert.deepEqual(next.tx,s.tx);
  assert.equal(next.wallet,s.wallet);
  assert.ok(A.compatible(next));
  assert.throws(()=>receive(next));
});

test('year rollover, leap days, shorter months and the selected receipt month',()=>{
  const s = create();
  const rows = A.schedule(s.associations[0],s,'2028-02-29');
  assert.deepEqual(rows.map(x=>x.due),['2027-12-31','2028-01-31','2028-02-29','2028-03-31','2028-04-30']);
  assert.deepEqual(rows.map(x=>x.turn),[false,false,true,false,false]);
  assert.deepEqual(rows.map(x=>x.canPay),[true,true,true,false,false]);
  assert.deepEqual(rows.map(x=>x.late),[true,true,false,false,false]);
  assert.equal(A.schedule(s.associations[0],s,'2028-03-01')[2].late,true);
  const normal = create(undefined,{start:'2028-12'});
  assert.equal(A.schedule(normal.associations[0],normal)[2].due,'2029-02-28');
  assert.equal(s.tx.length,0);
});

test('Yemen midnight unlocks the new installment and turn, with no automatic posting',()=>{
  const s = create();
  const before = D.day(Date.parse('2028-01-31T20:59:59.999Z'));
  const after = D.day(Date.parse('2028-01-31T21:00:00Z'));
  const installment = {id:s.associations[0].id,month:'2028-02'};
  assert.throws(()=>run(s,'associationPay',installment,before));
  assert.throws(()=>receive(s,before));
  assert.equal(run(s,'associationPay',installment,after).wallet,s.wallet-5000);
  assert.equal(receive(s,after).wallet,s.wallet+25000);
  assert.equal(s.tx.length,0);
});

test('one debit per month, arrears accepted in any order and isolated between circles',()=>{
  const s = create(create(),{name:'جمعية العمل',amount:3000});
  const before = JSON.stringify(s);
  const current = pay(s,'2028-02');
  assert.throws(()=>pay(current,'2028-02'));
  const late = pay(current,'2027-12');
  const other = pay(late,'2027-12',s.associations[1].id);
  assert.equal(other.wallet,s.wallet-13000);
  assert.equal(other.tx.length,3);
  assert.ok(A.compatible(other));
  assert.deepEqual(other.members,s.members);
  assert.deepEqual(other.goals,s.goals);
  assert.deepEqual(A.schedule(s.associations[0],other,'2028-02-10').map(x=>x.paid),[true,false,true,false,false]);
  assert.equal(A.schedule(s.associations[0],other,'2028-02-10')[0].late,false);
  assert.equal(JSON.stringify(s),before);
  assert.deepEqual(other.tx[2],current.tx[0]);
});

test('receipt snapshots use the saved monthly amount, owner scope and correct balance',()=>{
  const s = create();
  const id = s.associations[0].id;
  const paid = run(s,'associationPay',{id,month:'2028-02',amount:1,memberId:'m2'});
  const received = run(paid,'associationReceive',{id,amount:500000,month:'2028-01'});
  const [credit,debit] = received.tx;
  assert.equal(debit.amount,-5000);
  assert.equal(credit.amount,25000);
  for (const [tx,balance,type] of [[debit,120000,'سداد قسط الجمعية'],[credit,145000,'استلام دور الجمعية']]) {
    assert.equal(tx.associationId,id);
    assert.equal(tx.associationMonth,'2028-02');
    assert.equal(tx.receipt.type,type);
    assert.equal(tx.receipt.walletAfter,balance);
    assert.equal(tx.receipt.principal,Math.abs(tx.amount));
    assert.equal(tx.receipt.allowanceLeft,null);
    assert.match(tx.receipt.target,/جمعية الحي/);
    assert.match(tx.receipt.target,/2028-02/);
  }
  assert.equal(M.rows(received,'owner').length,2);
  assert.equal(M.rows(received,'m2').length,0);
  assert.deepEqual(paid.tx[0],debit);
  assert.ok(D.compatible(received));
  assert.ok(A.compatible(received));
});

test('unknown, future, invalid and already collected turns cannot add money',()=>{
  const s = create();
  const withoutTurn = create(undefined,{turn:0});
  assert.throws(()=>receive(withoutTurn));
  assert.throws(()=>receive(s,'2028-01-30'));
  assert.throws(()=>run(s,'associationReceive',{id:'missing'}));
  const once = receive(s,'2028-03-01');
  assert.throws(()=>receive(once));
  assert.equal(once.tx.length,1);
  assert.equal(once.wallet,s.wallet+25000);
  assert.equal(A.schedule(s.associations[0],once,'2028-02-02')[2].paid,false);
  assert.equal(pay(once,'2028-02').wallet,once.wallet-5000);
});

test('out-of-range and unfunded installments leave the ledger unchanged',()=>{
  const s = create();
  const before = JSON.stringify(s);
  for (const month of ['2027-11','2028-2','2028-03','2028-05',null]) assert.throws(()=>pay(s,month));
  assert.throws(()=>pay(s,'2028-02','missing'));
  assert.throws(()=>pay({...s,wallet:4999},'2028-02'));
  assert.throws(()=>run(s,'pay',{amount:10,kind:'associationPay'}));
  assert.equal(JSON.stringify(s),before);
});

test('large payout is one incoming transaction and respects the demo wallet cap',()=>{
  const s = create(undefined,{amount:1000000,months:10});
  const large = receive(s);
  assert.equal(large.wallet,10125000);
  assert.equal(large.tx.length,1);
  assert.equal(receive({...s,wallet:90000000}).wallet,100000000);
  assert.throws(()=>receive({...s,wallet:90000001}));
  assert.equal(s.tx.length,0);
});

test('corrupt plans, orphaned entries and duplicate payment or payout records fail closed',()=>{
  const s = receive(pay(create(),'2028-02'));
  const [p] = s.associations;
  const [income,expense] = s.tx;
  const before = JSON.stringify(s);
  for (const change of [
    {associations:null},{associations:{}},{associations:[null]},{associations:[p,p]},
    {associations:[{...p,amount:0}]},{associations:[{...p,start:'2028-33'}]},
    {associations:undefined},{tx:[{...expense,amount:-1}]},{tx:[{...expense,memberId:'m2'}]},
    {tx:[{...expense,associationMonth:'2028-05'}]},{tx:[{...income,associationMonth:'2028-04'}]},
    {tx:[income,{...income,id:'replay'}]},{tx:[expense,{...expense,id:'replay'}]}
  ]) {
    const invalid = {...s,...change};
    assert.equal(A.compatible(invalid),false);
    assert.throws(()=>create(invalid));
  }
  assert.equal(JSON.stringify(s),before);
});

test('installment appears once on the payment month and payout is excluded from spending',()=>{
 const {summary}=require('../spending-2.4.js');
 const s=receive(pay(create(),'2027-12'),'2028-02-01');
 const report=summary(s,D.periodKey('monthly',s.tx[1].at));
 assert.equal(report.total,params.amount);
 assert.equal(report.groups[0].key,'association');
 assert.equal(report.skipped,0);
 assert.equal(report.count,1);
 assert.equal(D.compatible(s),true);
 const orphan=JSON.parse(JSON.stringify(s)); delete orphan.associations;
 assert.equal(D.compatible(orphan),false);
});
