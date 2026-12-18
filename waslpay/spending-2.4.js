/* Owner's local outflow report. Reads posted amounts, never changes the ledger. */
'use strict';
const WaslSpending = (() => {
  const D = typeof Wasl !== 'undefined' ? Wasl : require('./family-v2.js');
  const labels = {
    household: 'مصروف البيت', family: 'مخصصات الأسرة', gift: 'الدفع من العسب',
    social: 'الهدايا والرفد', purchases: 'المشتريات', services: 'الخدمات',
    transfers: 'التحويلات', cash: 'السحب النقدي', association: 'أقساط الجمعية'
  };
  const kinds = new Map([
    ['associationPay', 'association'], ['householdPay', 'household'], ['familyPay', 'family'], ['giftPay', 'gift'],
    ['socialGift', 'social'], ['rafd', 'social'], ['pay', 'purchases'], ['payment', 'purchases'],
    ['service', 'services'], ['send', 'transfers'], ['withdraw', 'cash']
  ]);
  const internal = new Set(['deposit', 'associationReceive', 'giftHold', 'giftOpen', 'giftReturn', 'goalHold', 'goalReturn']);
  const lastTimestamp = Date.parse('9999-12-31T23:59:59.999+03:00');

  // Use the same Yemen calendar as the daily allowances, independent of device timezone.
  function dateKey(at) {
    const time = typeof at === 'string' && /^\d{4}-\d\d-\d\dT.+(?:Z|[+-]\d\d:\d\d)$/.test(at)
      ? Date.parse(at) : at;
    if (!Number.isSafeInteger(time) || time < 0 || time > lastTimestamp) return '';
    return D.day(time);
  }

  function summary(state, month = D.periodKey('monthly')) {
    if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new RangeError('شهر التقرير غير صالح.');
    }
    const groups = new Map(), seen = new Set();
    let total = 0, count = 0, skipped = 0;
    const transactions = Array.isArray(state?.tx) ? state.tx : [];
    for (const t of transactions) {
      if (!t || internal.has(t.kind)) continue;
      const day = dateKey(t.at);
      if (!day) { skipped++; continue; }
      if (!day.startsWith(month)) continue;
      const key = kinds.get(t.kind);
      // t.amount already includes fees. Receipts and today's settings may be absent or stale.
      if (!key || !Number.isSafeInteger(t.amount) || t.amount >= 0 ||
          !Number.isSafeInteger(total - t.amount) || typeof t.id !== 'string' || !t.id || seen.has(t.id)) {
        skipped++;
        continue;
      }
      seen.add(t.id);
      if (!groups.has(key)) groups.set(key, {key, label: labels[key], total: 0, items: []});
      const group = groups.get(key);
      const payer = t.receipt?.payer;
      group.items.push({
        day, amount: -t.amount,
        title: typeof t.title === 'string' && t.title.trim() ? t.title : group.label,
        payer: t.memberId && typeof payer === 'string' ? payer : ''
      });
      group.total -= t.amount;
      total -= t.amount;
      count++;
    }
    return {month, total, count, skipped, groups: [...groups.values()].sort((a, b) => b.total - a.total)};
  }

  // Offer the last month even when it was quiet, plus every month with older records.
  function months(state, current) {
    const previous = new Date(current + '-01T00:00:00Z');
    previous.setUTCMonth(previous.getUTCMonth() - 1);
    const keys = new Set([current, previous.toISOString().slice(0, 7)]);
    for (const t of state.tx) {
      const day = dateKey(t.at);
      if (day) keys.add(day.slice(0, 7));
    }
    return [...keys].sort().reverse();
  }

  const $ = id => document.getElementById(id);
  const amount = value => '<bdi dir="ltr">' + D.money(value) + '</bdi> <small>ر.ي</small>';
  function groupHTML(group, total) {
    const percent = 100 * group.total / total;
    const rows = group.items.map(item => {
      const payer = item.payer ? ' · <bdi>' + D.escape(item.payer) + '</bdi>' : '';
      return '<li><div><bdi>' + D.escape(item.title) + '</bdi><small><bdi>' + item.day + '</bdi>' +
        payer + '</small></div><strong>' + amount(item.amount) + '</strong></li>';
    }).join('');
    return '<details class="spending-group" data-group="' + group.key + '"><summary>' +
      '<span class="spending-heading">' + group.label + '<strong>' + amount(group.total) + '</strong></span>' +
      '<span class="spending-track" aria-hidden="true"><span style="width:' + percent + '%"></span></span>' +
      '</summary><ul>' + rows + '</ul></details>';
  }

  function owner() {
    return !$('messageTrigger').disabled &&
      !$('screen').querySelector('.preview-banner, [data-action="memberPay"], [data-action="retryRead"]');
  }

  function render(month) {
    if (!owner()) return false;
    let state;
    try { state = JSON.parse(localStorage.getItem(D.KEY)); } catch (_) { return false; }
    if (!D.compatible(state)) return false;
    const current = D.periodKey('monthly'), keys = months(state, current);
    const report = summary(state, keys.includes(month) ? month : current);
    const formatter = new Intl.DateTimeFormat('ar-YE-u-ca-gregory-nu-latn', {
      timeZone: 'Asia/Aden', month: 'long', year: 'numeric'
    });
    const options = keys.map(key => '<option value="' + key + '"' +
      (key === report.month ? ' selected' : '') + '>' +
      formatter.format(new Date(key + '-01T00:00:00Z')) + '</option>').join('');
    const groups = report.groups.map(group => groupHTML(group, report.total)).join('');
    $('dialogTitle').textContent = 'تقرير المصروف';
    $('dialogBody').innerHTML =
      '<section class="spending-report"><label for="spendingMonth">الشهر بتوقيت اليمن' +
      '<select id="spendingMonth">' + options + '</select></label>' +
      '<div class="spending-overview" role="status" aria-atomic="true">إجمالي الصادر' +
      '<strong class="spending-total">' + amount(report.total) + '</strong>' +
      '<span>عدد العمليات · ' + D.money(report.count) + '</span></div>' +
      (report.skipped ? '<p class="hint warn">استُبعدت سجلات مكررة أو تعذّر تصنيفها. راجع سجل العمليات.</p>' : '') +
      (groups ? '<p>افتح أي فئة لمراجعة عملياتها.</p>' + groups :
        '<p class="spending-empty">لا توجد مدفوعات مسجّلة لهذا الشهر. سيظهر هنا توزيع المصروف بعد أول دفعة تجريبية.</p>') +
      '<p class="spending-note">يشمل الصادر أقساط الجمعية والتحويلات والسحب مع رسومه. مبلغ استلام الجمعية وارد لا يُحسب في الصادر. يُحسب العسب عند الصرف منه فقط. ' +
      'لا تدخل الإيداعات والادخار وحجوزات الظروف في المجموع.</p></section>';
    $('dialog').scrollTop = 0;
    return true;
  }

  function open() {
    if (typeof document === 'undefined' || document.querySelector('dialog[open]') || !render()) return false;
    $('dialog').showModal();
    return true;
  }

  if (typeof document !== 'undefined') {
    const dialog = $('dialog'), body = $('dialogBody');
    function refresh() {
      if (dialog.open && $('spendingMonth') && !render($('spendingMonth').value)) dialog.close();
    }
    document.addEventListener('click', event => {
      if (event.target.closest('[data-spending="open"]')) open();
    });
    body.addEventListener('change', event => {
      if (event.target.id !== 'spendingMonth') return;
      refresh();
      $('spendingMonth')?.focus();
    });
    dialog.addEventListener('close', () => {
      if (!dialog.open && $('spendingMonth')) body.replaceChildren();
    });
    // Other tabs can update the saved ledger while this modal is open.
    window.addEventListener('storage', event => {
      if (event.key === D.KEY || event.key === null) refresh();
    });
    new MutationObserver(() => {
      if (dialog.open && $('spendingMonth') && !owner()) dialog.close();
    }).observe($('screen'), {childList: true, subtree: true});
  }
  return {summary, open};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = WaslSpending;
