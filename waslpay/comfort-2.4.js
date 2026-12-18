/* Preferences never share a write with the family ledger. This is a visual
   cover only. A native dialog keeps the page behind it inert for keyboard and AT. */
'use strict';
const WaslComfort = (() => {
 const root = document.documentElement;
 const cover = document.getElementById('privacyCurtain');
 const prefix = 'waslpay-display-v1-';
 const one = name => {
  try { return localStorage.getItem(prefix + name) === '1'; }
  catch { return false; }
 };
 let labels = one('labels');
 let large = one('large'), auto = one('auto'), masked = one('mask');
 const save = (name, value) => {
  try {
   localStorage.setItem(prefix + name, value ? '1' : '0');
   if (one(name) === value) return;
  } catch { /* Persistent preferences may be unavailable. */ }
  const alert = cover.open ? cover.querySelector('.cover-warning') : document.getElementById('toast');
  alert.textContent = 'تعذّر حفظ الاختيار. سيعمل في هذه الصفحة مؤقتًا.';
  if (!cover.open) {
   alert.classList.add('visible');
   setTimeout(() => alert.classList.remove('visible'), 3800);
  }
 };
 function reflect() {
  root.classList.toggle('show-labels', labels);
  document.querySelectorAll('[data-comfort="labels"]').forEach(b=>b.setAttribute('aria-pressed',String(labels)));
  root.classList.toggle('large-type', large);
  root.classList.toggle('mask-home', masked);
  document.querySelectorAll('[data-comfort="type"]').forEach(button => {
   button.setAttribute('aria-pressed', String(large));
   button.querySelector('span').textContent = large ? 'خط عادي' : 'تكبير الخط';
  });
  document.querySelectorAll('[data-comfort="auto"]').forEach(box => { box.checked = auto; });
 }
 function conceal() {
  if (cover.open) return;
  try { sessionStorage.setItem(prefix+'covered', '1'); } catch {}
  cover.showModal();
 }
 function reveal() {
  try { sessionStorage.removeItem(prefix+'covered'); } catch {}
  cover.close();
 }
 function mask(value) {
  masked = value;
  root.classList.toggle('mask-home', masked);
  save('mask', value);
 }
 const control = () => '<button type="button" class="type-switch" data-comfort="type" aria-label="تكبير الخط" title="تكبير الخط" aria-pressed="'+large+'"><b aria-hidden="true">ع</b><span>'+(large?'خط عادي':'تكبير الخط')+'</span></button>';
 const labelSwitch = () => '<button type="button" class="type-switch label-switch" data-comfort="labels" aria-pressed="'+labels+'" aria-label="إظهار أسماء الأيقونات" title="إظهار أسماء الأيقونات"><svg class="ico" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4h9l9 9-8 8-10-10z"/><circle cx="7.5" cy="8.5" r="1.1"/><path d="m11 11 4 4"/></svg><span>أسماء الأيقونات</span></button>';
 function privacy() {
  return '<div class="display-options"><h3>القراءة والخصوصية</h3><div>'+control()+labelSwitch()+'<button class="type-switch" type="button" data-comfort="cover">إخفاء الشاشة</button></div>'+
   '<label class="cover-choice"><input type="checkbox" data-comfort="auto" '+(auto?'checked':'')+'>إخفاء الشاشة تلقائيًا عند مغادرة التطبيق</label>'+
   '<p class="muted">زر العين يخفي أرقام الرئيسية فقط. تظهر المبالغ في التقارير والنوافذ الأخرى. لتغطية كل شيء اضغط زر الدرع. يستطيع أي شخص رفع الغطاء، فاستخدم قفل جهازك لحماية بياناتك.</p></div>';
 }
 cover.addEventListener('cancel',event => event.preventDefault());
 document.addEventListener('click', event => {
  const action = event.target.closest('[data-comfort]')?.dataset.comfort;
  if (action === 'cover') conceal();
  if (action === 'reveal') reveal();
  if (action === 'labels') {
   labels = !labels;
   reflect();
   save('labels', labels);
  }
  if (action === 'type') {
   large = !large;
   reflect();
   save('large', large);
  }
 });
 document.addEventListener('change', event => {
  if (event.target.dataset.comfort !== 'auto') return;
  auto = event.target.checked;
  reflect();
  save('auto', auto);
 });
 document.addEventListener('visibilitychange', () => { if (auto && document.hidden) conceal(); });
 window.addEventListener('pagehide', () => { if (auto) conceal(); });
 window.addEventListener('storage', event => {
  if (event.key === prefix + 'auto') {
   auto = one('auto');
   reflect();
   if (auto && document.hidden) conceal();
  }
 });
 reflect();
 let wasHidden = false;
 try { wasHidden = sessionStorage.getItem(prefix+'covered') === '1'; } catch {}
 if (auto || wasHidden) conceal();
 return {control, labelSwitch, privacy, mask, get masked(){ return masked; }};
})();
