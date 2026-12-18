/* Local rotating savings circles. Only an explicit confirmed action posts money.
   The transaction history is the single source of installment and payout status. */
'use strict';
const WaslAssociation = (() => {
  const walletLimit = 100000000;
  const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
  const pad = n => String(n).padStart(2,'0');
  function index(month) {
    if (typeof month !== 'string' || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return NaN;
    return Number(month.slice(0,4)) * 12 + Number(month.slice(5)) - 1;
  }
  function check(plan) {
    if (!plan || typeof plan.id !== 'string' || !plan.id.trim()) throw Error('معرّف الجمعية غير صالح.');
    if (typeof plan.name !== 'string' || !integer(plan.name.trim().length,2,40))
      throw Error('اختر اسمًا للجمعية من حرفين إلى 40 حرفًا.');
    if (!integer(plan.amount,1,2000000)) throw Error('أدخل قسطًا من 1 إلى 2,000,000 ريال دون كسور.');
    if (!integer(plan.months,2,60)) throw Error('اختر مدة بين شهرين و60 شهرًا.');
    if (!integer(plan.dueDay,1,31)) throw Error('اختر يوم السداد من 1 إلى 31.');
    if (!integer(plan.turn,0,plan.months)) throw Error('دور الاستلام خارج مدة الجمعية.');
    const start = index(plan.start);
    if (!Number.isFinite(start) || start + plan.months > 10000 * 12)
      throw Error('اختر شهر بداية صالحًا للجمعية.');
    if (plan.turn && plan.amount * plan.months > walletLimit)
      throw Error('قيمة الدور تتجاوز حد المحفظة التجريبية البالغ 100,000,000 ريال.');
  }

  // Validate optional records without creating defaults or rewriting older wallets.
  function compatible(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
    if (state.associations !== undefined && !Array.isArray(state.associations)) return false;
    const plans = new Map();
    for (const plan of state.associations || []) {
      try { check(plan); } catch { return false; }
      if (plans.has(plan.id)) return false;
      plans.set(plan.id,plan);
    }
    if (state.tx !== undefined && !Array.isArray(state.tx)) return false;
    const posted = new Set();
    for (const tx of state.tx || []) {
      if (tx?.kind !== 'associationPay' && tx?.kind !== 'associationReceive') continue;
      const plan = plans.get(tx.associationId);
      if (!plan || tx.memberId) return false;
      const offset = index(tx.associationMonth) - index(plan.start);
      if (!integer(offset,0,plan.months-1)) return false;
      if (tx.kind === 'associationPay') {
        if (tx.amount !== -plan.amount) return false;
      } else if (offset + 1 !== plan.turn || tx.amount !== plan.amount * plan.months) return false;
      const key = JSON.stringify([plan.id,tx.kind,tx.associationMonth]);
      if (posted.has(key)) return false;
      posted.add(key);
    }
    return true;
  }

  function schedule(plan,state,today) {
    check(plan);
    if (today === undefined) {
      const domain = typeof Wasl === 'undefined' ? require('./family-v2.js') : Wasl;
      today = domain.day(Date.now());
    }
    const payments = new Set((state.tx || [])
      .filter(t => t.kind === 'associationPay' && t.associationId === plan.id)
      .map(t => t.associationMonth));
    const first = index(plan.start);
    return Array.from({length:plan.months}, (_,i) => {
      const year = Math.floor((first+i)/12), number = (first+i)%12 + 1;
      const month = year + '-' + pad(number);
      // Use the last day of a short month without changing the next due day.
      const lastDay = new Date(Date.UTC(year,number,0)).getUTCDate();
      const due = month + '-' + pad(Math.min(plan.dueDay,lastDay));
      const paid = payments.has(month);
      return {month,due,paid,canPay:!paid && month <= today.slice(0,7),
              late:!paid && due < today,turn:i+1 === plan.turn};
    });
  }

  function run(D,base,state,action,payload={}) {
    if (!['associationCreate','associationEdit','associationPay','associationReceive'].includes(action)) {
      if (action === 'pay' && ['associationPay','associationReceive'].includes(payload.kind))
        throw Error('سجّل دفعات الجمعية من جدولها فقط.');
      return base(state,action,payload);
    }
    if (!compatible(state)) throw Error('تعذر التحقق من سجل الجمعية. لم تتغيّر البيانات.');
    if (action === 'associationCreate' || action === 'associationEdit') {
      const editing = action === 'associationEdit';
      const current = editing && state.associations?.find(item => item.id === payload.id);
      if (editing && !current) throw Error('الجمعية غير موجودة.');
      const {name,amount,start,months,dueDay,turn=editing ? current.turn : 0} = payload;
      const plan = {id:editing ? current.id : D.uid(),name:typeof name === 'string' ? name.trim() : '',
                    amount,start,months,dueDay,turn};
      check(plan);
      if (editing) {
        const entries = state.tx.filter(t => t.associationId === current.id);
        if (entries.length && (amount !== current.amount || start !== current.start || months !== current.months))
          throw Error('لا يمكن تغيير القسط أو شهر البداية أو المدة بعد تسجيل حركة للجمعية.');
        if (turn !== current.turn && entries.some(t => t.kind === 'associationReceive'))
          throw Error('لا يمكن تغيير دور الاستلام بعد تسجيله.');
      }
      const next = JSON.parse(JSON.stringify(state));
      if (!next.associations) next.associations = [];
      if (editing) Object.assign(next.associations.find(item => item.id === current.id),plan);
      else next.associations.push(plan);
      return next;
    }
    const plan = state.associations?.find(item => item.id === payload.id);
    if (!plan) throw Error('الجمعية غير موجودة.');
    const today = D.day(Date.now());
    const rows = schedule(plan,state,today);
    const incoming = action === 'associationReceive';
    const row = rows.find(item => incoming ? item.turn : item.month === payload.month);
    const type = incoming ? 'استلام دور الجمعية' : 'سداد قسط الجمعية';
    if (!row) throw Error(incoming ? 'لم يُحدّد دور الاستلام.' : 'اختر شهرًا ضمن مدة الجمعية.');
    const title = type + ' · ' + plan.name + ' · ' + row.month;
    const amount = incoming ? plan.amount * plan.months : plan.amount;
    let next;
    if (incoming) {
      if (row.month > today.slice(0,7)) throw Error('لم يحن شهر الاستلام بعد.');
      if (state.tx.some(t => t.kind === action && t.associationId === plan.id))
        throw Error('سُجّل استلام هذا الدور من قبل.');
      if (state.wallet + amount > walletLimit) throw Error('قيمة الدور تتجاوز حد الرصيد التجريبي المتاح.');
      // A whole pool can exceed the individual deposit limit. Post it once,
      // with the wallet cap enforced and without splitting it into deposits.
      next = JSON.parse(JSON.stringify(state));
      next.wallet += amount;
      next.tx.unshift({id:D.uid(),kind:action,title,amount,memberId:'',at:Date.now()});
    } else {
      if (row.paid) throw Error('سُدّد قسط هذا الشهر من قبل.');
      if (!row.canPay) throw Error('لا يمكن سداد قسط شهر قادم.');
      next = base(state,'pay',{kind:action,amount,title});
    }
    const tx = next.tx[0];
    tx.associationId = plan.id;
    tx.associationMonth = row.month;
    tx.receipt = {
      ...tx.receipt,version:1,payer:incoming ? plan.name : 'صاحب المحفظة',memberId:'',
      target:title,type,status:'مسجلة تجريبيًا',source:incoming ? 'دور الجمعية' : 'رصيد صاحب المحفظة',
      walletAfter:next.wallet,sourceAfter:next.wallet,allowanceLeft:null,period:null,
      category:null,fee:0,principal:amount
    };
    return next;
  }
  return {compatible,schedule,run};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = WaslAssociation;
