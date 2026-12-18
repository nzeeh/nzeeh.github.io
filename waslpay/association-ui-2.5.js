/* Monthly savings circles use the existing local wallet and receipt lifecycle. */
'use strict';
(() => {
 const D=Wasl, A=WaslAssociation, base=D.execute;
 D.execute=(state,action,payload)=>A.run(D,base,state,action,payload);
 const $=id=>document.getElementById(id), dialog=$('dialog'), body=$('dialogBody');
 const e=D.escape, amount=n=>'<bdi dir="ltr">'+D.money(n)+'</bdi> ر.ي';
 const months=['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
 const monthLabel=key=>months[Number(key.slice(5,7))-1]+' '+key.slice(0,4);
 const symbols={
  add:'<path d="M12 4v16M4 12h16"/>',
  edit:'<path d="m4 16 13-13 4 4L8 20l-5 1zM14 6l4 4"/>',
  pay:'<path d="M3 11V5h17v6M3 8h17M11 17h10m-4-4 4 4-4 4M7 17H3v-7"/>',
  receive:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  paid:'<path d="m5 12 4 4L19 6"/>',
  later:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  back:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
  circle:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 2v4m10-4v4M3 9h18"/><circle cx="12" cy="14.5" r="3"/>'
 };
 const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true" class="ico">'+symbols[name]+'</svg>';
 const btn=(action,name,label,attrs='')=>'<button type="button" class="circle-action" data-association="'+action+'" aria-label="'+e(label)+'" title="'+e(label)+'" '+attrs+'>'+icon(name)+'<span class="cmd-label">'+e(label)+'</span></button>';
 const owner=()=>!$('messageTrigger').disabled&&!$('screen').querySelector('.preview-banner,[data-action="memberPay"],[data-action="retryRead"]');
 const errorBox='<p id="associationError" class="form-error" role="alert"></p>';
 function failure(err){
  if(!$('associationError'))return;
  $('associationError').textContent=err.message||'تعذّر إتمام العملية. راجع البيانات.';
  $('associationError').scrollIntoView({block:'nearest'});
 }
 function read(){
  let s;
  try{s=JSON.parse(localStorage.getItem(D.KEY));}catch{}
  if(!D.compatible(s))throw Error('تعذّر التحقّق من سجل المحفظة. أعد فتح المعاينة.');
  return s;
 }
 function show(title,html){
  if(!owner())return;
  $('dialogTitle').textContent=title;
  body.innerHTML='<section class="circle-page">'+html+'</section>';
  if(!dialog.open)dialog.showModal();
  $('dialogTitle').tabIndex=-1;
  $('dialogTitle').focus({preventScroll:true});
  dialog.scrollTop=0;
 }
 function field(id,label,value,opts='inputmode="numeric"'){
  return '<label>'+label+'<input id="circle'+id+'" autocomplete="off" value="'+e(value)+'" '+opts+'></label>';
 }
 function editor(s,plan){
  const posted=plan&&s.tx.some(t=>t.associationId===plan.id);
  const received=plan&&s.tx.some(t=>t.associationId===plan.id&&t.kind==='associationReceive');
  const locked='inputmode="numeric"'+(posted?' readonly':'');
  const start=plan?.start||D.periodKey('monthly');
  const options=months.map((m,i)=>'<option value="'+String(i+1).padStart(2,'0')+'" '+(i+1===Number(start.slice(5))?'selected':'')+'>'+m+'</option>').join('');
  const back=s.associations?.length?btn('back','back','العودة إلى الجدول','data-id="'+e(plan?.id||'')+'"'):'';
  show(plan?'تعديل الجمعية':'الجمعية الشهرية',
   '<div class="circle-intro">'+icon('circle')+'<p>حدّد قسطك وموعده. لن يُخصم أي مبلغ عند الحفظ أو تلقائيًا.</p>'+back+'</div>'+
   '<form id="circleForm" data-id="'+e(plan?.id||'')+'">'+
    field('Name','اسم الجمعية',plan?.name||'','maxlength="40" placeholder="جمعية الأهل"')+
    field('Amount','القسط الشهري بالريال اليمني',plan?.amount??'',locked+' placeholder="5,000"')+
    '<div class="circle-pair">'+field('Months','عدد الأشهر',plan?.months??12,locked)+field('Day','يوم الدفع',plan?.dueDay??1)+'</div>'+
    '<div class="circle-pair"><label>شهر البداية<select id="circleMonth" '+(posted?'disabled':'')+'>'+options+'</select></label>'+
    field('Year','السنة',start.slice(0,4),locked+' maxlength="4"')+'</div>'+
    field('Turn','ترتيب دورك في الاستلام (اختياري)',plan?.turn||'','inputmode="numeric" placeholder="مثلاً 3 للشهر الثالث" '+(received?'readonly':''))+
    '<p class="circle-calc" id="circleCalc" role="status"></p>'+
    (posted?'<small>يبقى مبلغ القسط وعدد الأشهر والبداية ثابتة بعد أول عملية.</small>':'')+
    errorBox+'<button type="submit" class="primary">'+icon('paid')+' حفظ الجمعية</button></form>');
  calculate();
 }
 const val=id=>$('circle'+id).value.trim();
 const number=id=>D.number(val(id));
 function calculate(){
  const n=number('Months'),a=number('Amount');
  $('circleCalc').textContent=a>0&&a<=2000000&&n>=2&&n<=60?
   'قيمة الدور المتوقعة إذا تساوت الحصص · '+D.money(a*n)+' ر.ي':
   'أدخل قسطًا ثابتًا ومدة من شهرين إلى 60 شهرًا. في الشهر القصير يكون الموعد آخر يوم إذا لزم.';
 }
 function panel(s,id,notice=''){
  const plans=s.associations||[],p=plans.find(x=>x.id===id)||plans.at(-1);
  if(!p)return editor(s);
  const now=D.day(Date.now()),rows=A.schedule(p,s,now);
  const paid=rows.filter(x=>x.paid).length,turn=rows.find(x=>x.turn);
  const incoming=s.tx.find(t=>t.kind==='associationReceive'&&t.associationId===p.id);
  const ref='data-id="'+e(p.id)+'"';
  const choose=plans.length>1?'<label class="circle-picker">الجمعية<select id="circlePicker">'+plans.map(x=>
   '<option value="'+e(x.id)+'" '+(x.id===p.id?'selected':'')+'>'+e(x.name)+' · '+e(monthLabel(x.start))+' · '+D.money(x.amount)+'</option>').join('')+'</select></label>':
   '<h3>'+e(p.name)+'</h3>';
  const received=turn?'<div class="circle-turn"><div><b>دور الاستلام · '+monthLabel(turn.month)+'</b><small>'+amount(p.amount*p.months)+(incoming?' · تم الاستلام':'')+'</small></div>'+
   (incoming?receipt(incoming):turn.month<=now.slice(0,7)?btn('receive','receive','تسجيل الاستلام',ref):icon('later'))+'</div>':
   '<div class="circle-turn"><small>يمكنك تحديد دور الاستلام لاحقًا من زر التعديل.</small></div>';
  const installments=rows.map(row=>{
   const tx=row.paid&&s.tx.find(t=>t.kind==='associationPay'&&t.associationId===p.id&&t.associationMonth===row.month);
   const status=row.paid?'مدفوع':row.late?'متأخر':row.due===now?'موعده اليوم':row.canPay?'هذا الشهر':'قادم';
   const action=tx?receipt(tx):row.canPay?btn('pay','pay','سداد قسط '+monthLabel(row.month),ref+' data-month="'+row.month+'"'):icon('later');
   return '<li class="'+(row.paid?'paid':row.late?'late':'')+'"><div><b>'+monthLabel(row.month)+'</b>'+
    '<small>'+Number(row.due.slice(-2))+' '+months[Number(row.month.slice(-2))-1]+' · '+status+'</small></div>'+
    '<span>'+amount(p.amount)+'</span>'+action+'</li>';
  }).join('');
  show('الجمعية الشهرية',
   (notice?'<div class="circle-saved" role="status">'+icon('paid')+e(notice)+'</div>':'')+
   '<div class="circle-bar">'+choose+btn('edit','edit','تعديل الجمعية',ref)+btn('new','add','إضافة جمعية')+'</div>'+
   '<div class="circle-overview"><small>إجمالي ما دفعته</small><strong>'+amount(paid*p.amount)+'</strong>'+
   '<progress max="'+p.months+'" value="'+paid+'" aria-label="الأقساط المدفوعة"></progress>'+
   '<span>الأقساط المدفوعة · '+paid+' من '+p.months+'<br>المتبقي '+amount((p.months-paid)*p.amount)+'</span></div>'+
   received+'<h3>جدول الأقساط</h3><small>راجع القسط قبل السداد. المواعيد بتوقيت اليمن.</small>'+
   '<ul class="circle-list">'+installments+'</ul>'+errorBox);
 }
 function receipt(tx){
  const label='إيصال '+tx.title;
  return '<button type="button" class="circle-action posted" title="'+e(label)+'" aria-label="'+e(label)+'" data-inbox="detail" data-id="'+e(tx.id)+'">'+icon('paid')+'<span class="cmd-label">الإيصال</span></button>';
 }
 function review(s,p,month,incoming){
  const row=A.schedule(p,s).find(r=>incoming?r.turn:r.month===month);
  if(!row||(!incoming&&!row.canPay))return panel(s,p.id);
  const sum=incoming?p.amount*p.months:p.amount;
  const after=s.wallet+(incoming?sum:-sum);
  const disabled=after<0||after>100000000;
  const ref='data-id="'+e(p.id)+'"';
  show(incoming?'مراجعة الاستلام':'مراجعة القسط',
   '<div class="circle-review">'+icon(incoming?'receive':'pay')+'<h3>'+e(p.name)+'</h3><p>'+monthLabel(row.month)+'</p><strong>'+amount(sum)+'</strong></div>'+
   '<p class="hint">'+(incoming?'سيُضاف مبلغ الدور مرة واحدة. ستستمر الأقساط الشهرية.':'سيُخصم هذا القسط مرة واحدة من رصيد المحفظة.')+'</p>'+
   (disabled?'<p class="hint warn">'+(after<0?'الرصيد لا يكفي لهذا القسط.':'المبلغ يتجاوز حد المحفظة.')+'</p>':
    '<p>الرصيد بعد العملية · '+amount(after)+'</p>')+
   '<p class="hint warn">محاكاة على جهازك فقط. لا يتم تحويل أموال حقيقية.</p>'+errorBox+
   '<button type="button" data-association="confirm" '+ref+' data-kind="'+(incoming?'associationReceive':'associationPay')+'" data-month="'+row.month+'" class="primary" '+(disabled?'disabled':'')+'>'+icon('paid')+(incoming?'تأكيد الاستلام التجريبي':'تأكيد سداد القسط')+'</button>'+
   '<button type="button" class="secondary" data-association="back" '+ref+'>'+icon('back')+' العودة للجدول</button>');
 }
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-association]');
  if(!button||button.disabled||!owner()||$('privacyCurtain').open)return;
  const {association:action,id,month,kind}=button.dataset;
  try{
   const s=read(),p=s.associations?.find(x=>x.id===id);
   if(action==='open'||action==='back')return panel(s,id);
   if(action==='new')return editor(s);
   if(!p)return panel(s);
   if(action==='edit')return editor(s,p);
   if(action==='pay'||action==='receive')return review(s,p,month,action==='receive');
   if(action==='confirm'){
    if(!['associationPay','associationReceive'].includes(kind))return;
    button.disabled=true;
    const next=D.commit(kind,{id,month});
    panel(next,id,kind==='associationPay'?'سُدّد القسط التجريبي':'سُجّل استلام الدور التجريبي');
   }
  }catch(error){
   button.disabled=false;
   if(!body.querySelector('.circle-page')&&!dialog.open&&owner())show('الجمعية الشهرية',errorBox);
   failure(error);
  }
 });
 document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.id!=='circleForm')return;
  event.preventDefault();
  if(!owner()||!dialog.open)return;
  try{
   const id=form.dataset.id;
   const next=D.commit(id?'associationEdit':'associationCreate',{
    id,name:val('Name'),amount:number('Amount'),months:number('Months'),dueDay:number('Day'),
    start:number('Year')+'-'+val('Month'),turn:val('Turn')?number('Turn'):0
   });
   panel(next,id||next.associations.at(-1).id,'حُفظت الجمعية دون تغيير الرصيد');
  }catch(error){failure(error);}
 });
 body.addEventListener('change',event=>{
  if(event.target.id==='circlePicker'&&owner()){
   try{panel(read(),event.target.value);}catch(error){failure(error);}
  }
 });
 body.addEventListener('input',event=>{if(event.target.form?.id==='circleForm')calculate();});
 dialog.addEventListener('close',()=>{if(!dialog.open&&body.querySelector('.circle-page'))body.replaceChildren();});
 new MutationObserver(()=>{
  if(dialog.open&&body.querySelector('.circle-page')&&!owner())dialog.close();
 }).observe($('screen'),{childList:true});
})();
