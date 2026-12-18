'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const D = require('../family-v2.js');
const messages = require('../messages-2.2.js');
const community = require('../community-domain-2.3.js');
const {summary, open} = require('../spending-2.4.js');

const month = '2026-01';
const at = Date.parse('2026-01-17T10:00:00Z');
const row = {id: 'one', kind: 'pay', title: 'بقالة', amount: -100, at};
const report = tx => summary({tx}, month);
const run = (s, action, payload) => community.run(D,
  (before, a, p) => messages.decorate(before, D.execute(before, a, p), a, p), s, action, payload);

test('empty and missing history have no invented outflow or categories', () => {
  assert.deepEqual(report([]), {month, total: 0, count: 0, skipped: 0, groups: []});
  assert.equal(summary(D.createState()).month, D.periodKey('monthly'));
  assert.equal(summary(null, month).total, 0);
  assert.equal(open(), false);
});
test('Yemen midnight and the December rollover are independent of device timezone', () => {
  const tx = [
    {...row, id: 'before', at: Date.parse('2025-12-31T20:59:59.999Z')},
    {...row, id: 'first', at: Date.parse('2025-12-31T21:00:00.000Z')},
    {...row, id: 'last', at: '2026-01-31T23:59:59.999+03:00'},
    {...row, id: 'after', at: Date.parse('2026-01-31T21:00:00.000Z')}
  ];
  assert.equal(summary({tx}, '2025-12').count, 1);
  assert.deepEqual(report(tx).groups[0].items.map(i => i.day), ['2026-01-01', '2026-01-31']);
  assert.equal(summary({tx}, '2026-02').total, 100);
  assert.throws(() => summary({tx}, '2026-13'), RangeError);
});
test('cash totals already include fees and owner payment variants are grouped', () => {
  let s = D.createState();
  for (const [kind, amount] of [['pay', 500], ['payment', 200], ['withdraw', 1100], ['service', 800], ['send', 1200]]) {
    s = run(s, 'pay', {amount, title: kind, kind});
  }
  assert.equal(s.tx.find(t => t.kind === 'withdraw').receipt.fee, 100);
  const r = summary(s);
  assert.equal(r.total, 3800);
  assert.deepEqual(r.groups.map(g => [g.key, g.total]), [
    ['transfers', 1200], ['cash', 1100], ['services', 800], ['purchases', 700]
  ]);
  assert.equal(r.total, 125000 - D.assets(s));
});
test('internal transfers, gift lifecycle and deposits do not inflate spending', () => {
  let s = D.createState();
  s = run(s, 'deposit', {amount: 10000});
  s = run(s, 'gift', {amount: 1000, memberIds: ['m2', 'm3'], color: 'auto'});
  s = run(s, 'openGift', {id: s.gifts.find(g => g.memberId === 'm2').id});
  s = run(s, 'cancelGift', {id: s.gifts.find(g => g.memberId === 'm3').id});
  s = run(s, 'saveGoal', {amount: 5000, id: 'g1'});
  s = run(s, 'saveGoal', {amount: 1500, id: 'g1', release: true});
  assert.deepEqual(summary(s), summary(D.createState()));
  const payload = {amount: 400, memberId: 'm2', category: 'school', merchant: 'مكتبة المدرسة'};
  s = run(s, 'familyPay', {...payload, source: 'gift'});
  s = run(s, 'familyPay', {...payload, amount: 600});
  const r = summary(s);
  assert.equal(r.total, 135000 - D.assets(s));
  assert.equal(r.count, 2);
  assert.deepEqual(r.groups.map(g => [g.key, g.total]), [['family', 600], ['gift', 400]]);
});
test('delegated household payment and occasions are classified once from actual transactions', () => {
  let s = run(D.createState(), 'householdSettings', {
    enabled: true, limit: 4000, perPayment: 2000, members: ['m1']
  });
  s = run(s, 'householdPay', {
    operationKey: 'house-test', memberId: 'm1', amount: 750, merchant: 'الدكان', category: 'produce'
  });
  for (const occasion of ['gift', 'rafd']) {
    s = run(s, 'socialGift', {operationKey: 'test-' + occasion, amount: 1000,
      recipient: 'مستلم', color: 'pink', note: 'ألف مبروك', occasion});
  }
  const before = JSON.stringify(s);
  const r = summary(s);
  assert.equal(r.total, 125000 - D.assets(s));
  assert.deepEqual(r.groups.map(g => [g.key, g.total]), [['social', 2000], ['household', 750]]);
  assert.equal(r.groups[1].items[0].payer, 'الأم');
  assert.equal(JSON.stringify(s), before);
});
test('legacy entries need no receipt and historical names never use live member settings', () => {
  const s = D.createState();
  s.tx = [{...row, kind: 'familyPay', memberId: 'm1'}];
  assert.equal(summary(s, month).groups[0].items[0].payer, '');
  s.tx[0].receipt = {payer: 'قديم', principal: 999, fee: 120};
  const r = summary(s, month);
  assert.equal(r.groups[0].items[0].payer, 'قديم');
  assert.equal(r.total, 100);
  r.groups[0].items[0].title = 'modified';
  assert.equal(s.tx[0].title, 'بقالة');
});
test('duplicate ids, unknown kinds, malformed dates and invalid debits cannot add to totals', () => {
  const invalid = [
    {id: 'one'}, {kind: '__proto__'}, {kind: 'future'}, {amount: 100}, {amount: -2.1},
    {amount: -Number.MAX_SAFE_INTEGER}, {amount: '-500'}, {amount: NaN}, {at: 'bad'}, {at: null},
    {at: 8640000000000000}, {id: ''}
  ];
  const r = report([row, ...invalid.map((change, index) => ({...row, id: String(index), ...change}))]);
  assert.equal(r.total, 100);
  assert.equal(r.count, 1);
  assert.equal(r.skipped, invalid.length);
});
