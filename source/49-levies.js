/* ================= Class levies and collections ================= */
/* Revision papers, remedial, tours and activity levies set per class and term; a teacher collects, hands over to the bursar, who counts and receives. */
var LV={cat:null,sheet:null,sk:'',mine:null,hands:null,rep:{},busy:{},sel:{}};
var LV_TERM={'1':'Term 1','2':'Term 2','3':'Term 3',all:'All terms'};
function lvAccess(){return hasMod('levies')&&!!sess&&(hasRight('levies')||hasRight('levcol'))}
function lvMe(){return (LV.cat&&LV.cat.me)||{officer:false,collector:false}}
function lvPost(act,body){return fetch('/api/lev/'+act,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok)throw new Error((j.error&&j.error.message)||'The levies service said no.');return j})})}
function lvLoad(){lvPost('cfg').then(function(j){LV.cat=j;sched()}).catch(function(e){toast(e.message)})}
function lvReset(){LV.sheet=null;LV.mine=null;LV.hands=null;LV.rep={};lvLoad()}
function lvDlg(t,b,fn,o){return openModal(t,b,fn?async function(fd){try{var r=await fn(fd);if(r!=='keep')closeModal()}catch(e){toast(e.message)}}:null,o)}
function lvCls(id){var c=((LV.cat&&LV.cat.classes)||[]).filter(function(x){return x.id===id})[0];return c?c.name:''}
function lvStaff(id){return (S.staff[id]||{}).name||''}
function lvTerm(l){return (LV_TERM[l.term]||l.term)}

function vLevies(){
  if(!LV.cat){if(!LV.busy.cat){LV.busy.cat=1;lvLoad()}return head('Class levies','Loading…')+'<div class="card"><p class="sub">Loading…</p></div>'}
  var m=lvMe(),tabs=[];
  if(m.officer)tabs.push(['levies','Levies']);
  tabs.push(['collect','Collect']);
  if(m.collector||m.officer)tabs.push(['mine',m.officer?'Handovers':'My money and handover']);
  var tab=ui.tab.lv;if(!tabs.some(function(t){return t[0]===tab}))tab=ui.tab.lv=tabs[0][0];
  var body={levies:lvLevies,collect:lvCollect,mine:lvMine}[tab]();
  return head('Class levies and collections','Revision papers, remedial classes, tours and activities, per class and term',opsTabs('lv',tabs,tab))+body;
}

/* ---------- levies (officer) ---------- */
function lvLevies(){
  var L=LV.cat.levies||[];
  var rows=L.map(function(l){return '<tr><td><b>'+esc(l.name)+'</b><small>'+esc(LV.cat.kinds[l.kind]||'')+(l.due?' · due '+esc(l.due):'')+'</small></td><td>'+esc(l.year+' '+lvTerm(l))+'</td><td>'+esc(l.classes.map(lvCls).join(', '))+'</td><td class="num">'+money(l.amt)+'</td><td>'+(l.active?'<span class="pill ok"><i></i>Open</span>':'<span class="pill off"><i></i>Closed</span>')+'</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-act="lvEdit" data-id="'+esc(l.id)+'">Edit</button> <button class="btn sm" data-act="lvOpen" data-id="'+esc(l.id)+'">'+(l.active?'Close':'Reopen')+'</button></td></tr>'}).join('');
  return '<div class="card"><h2>Levies<small>'+L.length+'</small></h2><div class="actions"><button class="btn primary" data-act="lvNew">New levy</button><button class="btn" data-act="lvStmt">Student statement</button></div>'+(L.length?tbl(['Levy','Year and term','Classes','#Per student (KES)','Status',''],[rows]):'<p class="sub">No levies yet. Create one for revision papers, remedial classes or a tour, choose the classes and the teacher who collects for each.</p>')+'<p class="sub">Figures for each levy (expected, collected, held by teachers, banked, outstanding) are in <b>Reports</b>, under <i>Levies:</i>.</p></div>';
}
function lvLevyDlg(id){
  var l=id?(LV.cat.levies||[]).filter(function(x){return x.id===id})[0]:null;l=l||{classes:[],collectors:{},year:new Date().getFullYear(),term:'1',kind:'revision',active:true};
  var staff=staffList().filter(function(s){return (s.rights||[]).indexOf('levcol')>-1||(s.rights||[]).indexOf('levies')>-1||s.role==='admin'});
  var cr=(LV.cat.classes||[]).slice().sort(function(a,b){return String(a.name).localeCompare(String(b.name),undefined,{numeric:true})}).map(function(c,i){var on=l.classes.indexOf(c.id)>-1;return '<div class="row2" style="align-items:center"><label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="c_'+esc(c.id)+'"'+(on?' checked':'')+'> '+esc(c.name)+'</label><label class="f"><select name="k_'+esc(c.id)+'" aria-label="Collector for '+esc(c.name)+'"><option value="">No collector yet</option>'+opts(staff,l.collectors[c.id]||'',function(x){return x.id},function(x){return x.name})+'</select></label></div>'}).join('');
  lvDlg(id?'Edit levy':'New levy','<div class="formgrid"><label class="f">Name<input name="name" required maxlength="80" value="'+esc(l.name||'')+'" placeholder="Geography tour"></label><label class="f">Kind<select name="kind">'+opts(Object.keys(LV.cat.kinds),l.kind,null,function(k){return LV.cat.kinds[k]})+'</select></label><label class="f">Amount per student (KES)<input name="amt" inputmode="decimal" required value="'+esc(l.amt||'')+'"></label><label class="f">Year<input name="year" type="number" min="2000" max="2100" value="'+esc(l.year)+'"></label><label class="f">Term<select name="term">'+opts(Object.keys(LV_TERM),l.term,null,function(k){return LV_TERM[k]})+'</select></label><label class="f">Pay by<input type="date" name="due" value="'+esc(l.due||'')+'"></label></div><label class="f">Note<input name="note" maxlength="200" value="'+esc(l.note||'')+'"></label><h3>Classes and who collects</h3><p class="sub">The collector needs the <b>Levy collector</b> right (Security page). A class representative hands the money to the collector teacher, who records it here.</p>'+cr,
   async function(fd){var cls=[],col={};(LV.cat.classes||[]).forEach(function(c){if(fd.get('c_'+c.id)){cls.push(c.id);if(fd.get('k_'+c.id))col[c.id]=fd.get('k_'+c.id)}});
     await lvPost('lv-save',{id:id,data:{name:fd.get('name'),kind:fd.get('kind'),amt:fd.get('amt'),year:fd.get('year'),term:fd.get('term'),due:fd.get('due'),note:fd.get('note'),classes:cls,collectors:col,waive:l.waive,active:l.active}});lvReset();toast('Saved.')},{ok:'Save',wide:true});
}
function lvStmtDlg(){
  lvDlg('Student levy statement','<label class="f">Admission number<input name="adm" required maxlength="20"></label>',async function(fd){
    var adm=String(fd.get('adm')).trim().toLowerCase(),s=scStudents('',true).filter(function(x){return String(x.adm).toLowerCase()===adm})[0];if(!s){toast('No student has that admission number.');return 'keep'}
    var j=await lvPost('stmt',{stu:s.id});closeModal();
    var tot=j.lines.reduce(function(a,x){return a+x.bal},0);
    lvDlg('Levy statement: '+s.name,'<p>'+esc(s.adm)+' · '+esc(scName(S.sc.cl,s.cls))+'</p>'+(j.lines.length?tbl(['Levy','Year and term','#Charged','#Paid','#Balance'],[j.lines.map(function(x){return '<tr><td>'+esc(x.levy)+'</td><td>'+esc(x.year+' '+(LV_TERM[x.term]||x.term))+'</td><td class="num">'+money(x.exp)+'</td><td class="num">'+money(x.paid)+'</td><td class="num">'+money(x.bal)+'</td></tr>'}).join('')]):'<p class="sub">No levies for this student.</p>')+'<p><b>Total balance: KES '+money(tot)+'</b></p>',null,{extra:'<button type="button" class="btn left" data-act="lvStmtPrint">Print</button>'});
    LV.stmt={s:s,j:j,tot:tot};return 'keep'},{ok:'Show'});
}
function lvStmtPrint(){var x=LV.stmt;if(!x)return;var rows=[['Student',x.s.name],['Admission number',x.s.adm],['Class',scName(S.sc.cl,x.s.cls)]].concat(x.j.lines.map(function(l){return [l.levy+' ('+l.year+' '+(LV_TERM[l.term]||l.term)+')','Charged '+money(l.exp)+', paid '+money(l.paid)+', balance '+money(l.bal)]})).concat([['Total balance','KES '+money(x.tot)]]);adPrint(adLetterHtml('Levy statement',[],rows))}

/* ---------- collecting ---------- */
function lvMyLevies(){var m=lvMe(),L=(LV.cat.levies||[]).filter(function(l){return l.active});return m.officer?L:L.filter(function(l){return Object.keys(l.collectors||{}).some(function(c){return l.collectors[c]===m.id})})}
function lvMyClasses(l){var m=lvMe();return l.classes.filter(function(c){return m.officer||l.collectors[c]===m.id})}
function lvCollect(){
  var L=lvMyLevies(),F=LV.f=LV.f||{lv:'',cls:''};
  if(!L.length)return '<div class="card"><p class="sub">'+(lvMe().officer?'No open levies. Create one on the Levies tab.':'You have not been named as collector for any open levy. Ask the levies officer.')+'</p></div>';
  if(!F.lv||!L.some(function(l){return l.id===F.lv}))F.lv=L[0].id;
  var lv=L.filter(function(l){return l.id===F.lv})[0],cs=lvMyClasses(lv);if(!cs.length)return '<div class="card"><p class="sub">No class on this levy is yours.</p></div>';
  if(!F.cls||cs.indexOf(F.cls)<0)F.cls=cs[0];
  var k=F.lv+'|'+F.cls;if(LV.sk!==k){LV.sk=k;LV.sheet=null}
  if(!LV.sheet&&!LV.busy.sheet){LV.busy.sheet=1;lvPost('sheet',{lv:F.lv,cls:F.cls}).then(function(j){LV.sheet=j;LV.busy.sheet=0;sched()}).catch(function(e){LV.busy.sheet=0;LV.sheet={error:e.message,rows:[]};sched()})}
  var sh=LV.sheet,rows='';
  if(sh&&sh.rows)rows=sh.rows.map(function(x){return '<tr><td>'+esc(x.adm)+'</td><td><b>'+esc(x.name)+'</b>'+(x.waived?'<small>Waived</small>':'')+'</td><td class="num">'+money(x.exp)+'</td><td class="num">'+money(x.paid)+'</td><td class="num">'+money(x.bal)+'</td><td>'+(x.bal>0&&!x.left?'<input data-lva="'+esc(x.id)+'" inputmode="decimal" style="width:90px" placeholder="0" aria-label="Amount for '+esc(x.name)+'">':(x.exp>0?'<span class="pill ok"><i></i>Paid</span>':''))+'</td></tr>'}).join('');
  var tot=sh&&sh.rows?sh.rows.reduce(function(a,x){return a+x.paid},0):0,exp=sh&&sh.rows?sh.rows.reduce(function(a,x){return a+x.exp},0):0;
  return '<div class="card"><h2>Collect</h2><div class="filters"><select data-lvf="lv" aria-label="Levy">'+opts(L,F.lv,function(x){return x.id},function(x){return x.name+' ('+x.year+' '+lvTerm(x)+')'})+'</select><select data-lvf="cls" aria-label="Class">'+opts(cs.map(function(c){return {id:c,name:lvCls(c)}}),F.cls,function(x){return x.id},function(x){return x.name})+'</select></div><div class="stats">'+stat('Per student','KES '+money(lv.amt),lv.due?'due '+esc(lv.due):'')+stat('Collected so far','KES '+money(tot),'of '+money(exp))+'</div>'+
   (sh&&sh.error?'<p class="sub">'+esc(sh.error)+'</p>':'')+(rows?tbl(['Adm no','Student','#Expected','#Paid','#Balance','Amount received now'],[rows]):(sh?'<p class="sub">No students in this class.</p>':'<p class="sub">Loading…</p>'))+
   '<div class="formgrid"><label class="f">Date received<input type="date" id="lvDay" value="'+todayS()+'" max="'+todayS()+'"></label><label class="f">Brought by (class rep or parent)<input id="lvVia" maxlength="60"></label></div>'+(lvMe().officer?'<label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" id="lvDirect"> I am receiving this money myself (counts as banked)</label>':'<p class="sub">This money stays recorded against you until you hand it over to the bursar on the next tab.</p>')+'<div class="actions"><button class="btn primary" data-act="lvSave">Record payments</button></div></div>'+
   (sh&&sh.payments&&sh.payments.length?'<div class="card"><h2>Recent payments for this class<small>'+sh.payments.length+'</small></h2>'+tbl(['Date','Student','#Amount','By','Slip','Status',''],[sh.payments.slice(0,40).map(function(r){var st=r.status==='void'?'Reversed':r.status==='held'?'With collector':r.status==='pending'?'In handover':'Banked';return '<tr><td>'+esc(r.day)+'</td><td>'+esc(r.stuName)+'</td><td class="num">'+money(r.amt)+'</td><td>'+esc(r.byName)+(r.via?'<small>via '+esc(r.via)+'</small>':'')+'</td><td>'+esc(r.ref)+'</td><td>'+st+'</td><td>'+((r.status==='held'||(r.status==='handed'&&r.hand==='direct'))?'<button class="btn sm" data-act="lvVoid" data-id="'+esc(r.id)+'">Reverse</button>':'')+'</td></tr>'}).join('')])+'</div>':'');
}
async function lvSave(){
  var F=LV.f,items=[].slice.call(document.querySelectorAll('[data-lva]')).map(function(i){return {stu:i.dataset.lva,amt:i.value}}).filter(function(x){return +x.amt>0});
  if(!items.length){toast('Type at least one amount.');return}
  var j=await lvPost('collect',{lv:F.lv,cls:F.cls,items:items,day:($('#lvDay')||{}).value,via:($('#lvVia')||{}).value,direct:!!($('#lvDirect')||{}).checked});
  LV.sheet=null;LV.mine=null;toast(j.count+' payment(s) recorded, KES '+money(j.total)+'.');render();
}

/* ---------- my money, handover and receiving ---------- */
function lvMine(){
  var m=lvMe();
  if(!LV.mine&&!LV.busy.mine){LV.busy.mine=1;lvPost('mine').then(function(j){LV.mine=j;LV.busy.mine=0;sched()}).catch(function(e){LV.busy.mine=0;LV.mine={rcs:[],hands:[],error:e.message};sched()})}
  var d=LV.mine;if(!d)return '<div class="card"><p class="sub">Loading…</p></div>';
  var held=d.rcs.filter(function(r){return r.status==='held'}),sel=held.filter(function(r){return LV.sel[r.id]}),selTot=sel.reduce(function(a,r){return a+r.amt},0);
  var hr=held.map(function(r){return '<tr><td><input type="checkbox" data-act="lvTog" data-id="'+esc(r.id)+'"'+(LV.sel[r.id]?' checked':'')+' aria-label="Select"></td><td>'+esc(r.day)+'</td><td>'+esc(r.lvName)+'</td><td>'+esc(lvCls(r.cls))+'</td><td>'+esc(r.stuName)+'</td><td class="num">'+money(r.amt)+'</td><td>'+esc(r.ref)+'</td></tr>'}).join('');
  var out='';
  if(m.collector||m.officer)out+='<div class="card"><h2>Money I hold<small>KES '+money(held.reduce(function(a,r){return a+r.amt},0))+'</small></h2>'+(held.length?'<div class="filters"><button class="btn" data-act="lvAll">Select all</button><button class="btn primary" data-act="lvHand"'+(sel.length?'':' disabled')+'>Hand over '+sel.length+' (KES '+money(selTot)+')</button></div>'+tbl(['','Date','Levy','Class','Student','#Amount','Slip'],[hr]):'<p class="sub">You hold no levy money. Everything recorded has been handed over.</p>')+'</div>';
  var hands=d.hands||[],pend=hands.filter(function(h){return h.status==='pending'});
  if(m.officer)out+='<div class="card"><h2>Waiting to be received<small>'+pend.length+'</small></h2>'+(pend.length?tbl(['Date','Collector','What','#Payments','#Recorded',''],[pend.map(function(h){return '<tr><td>'+esc(h.day)+'</td><td>'+esc(h.byName)+'</td><td>'+esc(h.lines.map(function(l){return l.lv+' '+lvCls(l.cls)+' ('+l.n+')'}).join('; '))+'</td><td class="num">'+h.items.length+'</td><td class="num">'+money(h.total)+'</td><td style="white-space:nowrap"><button class="btn sm primary" data-act="lvRecv" data-id="'+esc(h.id)+'">Count and receive</button> <button class="btn sm" data-act="lvRej" data-id="'+esc(h.id)+'">Send back</button></td></tr>'}).join('')]):'<p class="sub">No handovers are waiting.</p>')+'</div>';
  var hist=hands.filter(function(h){return h.status!=='pending'}).slice(0,60);
  out+='<div class="card"><h2>Handover history<small>'+(m.officer?'':'yours')+'</small></h2>'+(hands.length?tbl(['No','Date','Collector','#Recorded','#Counted','#Difference','Status'],[hands.slice(0,60).map(function(h){return '<tr><td>'+esc(h.no||'—')+'</td><td>'+esc(h.day)+'</td><td>'+esc(h.byName)+'</td><td class="num">'+money(h.total)+'</td><td class="num">'+(h.counted==null?'':money(h.counted))+'</td><td class="num">'+(h.diff?money(h.diff):'')+'</td><td>'+({pending:'Waiting',received:'Received',rejected:'Sent back'}[h.status]||h.status)+(h.rnote?'<small>'+esc(h.rnote)+'</small>':'')+'</td></tr>'}).join('')]):'<p class="sub">No handovers yet.</p>')+'</div>';
  return out;
}

/* ---------- reports ---------- */
var LV_REPS=[
 {id:'lv_summary',name:'Levies: summary by levy (expected, collected, banked, outstanding)',min:1,lv:1,f:'asat'},
 {id:'lv_class',name:'Levies: by class and collector',min:1,lv:1,f:'asat'},
 {id:'lv_def',name:'Levies: students who owe (balances)',min:1,lv:1,f:'asat'},
 {id:'lv_coll',name:'Levies: payments collected',min:1,lv:1,f:'range'},
 {id:'lv_hand',name:'Levies: handovers to the bursar',min:1,lv:1,f:'range'},
 {id:'lv_held',name:'Levies: money still held by collectors',min:1,lv:1,f:'asat'},
 {id:'lv_term',name:'Levies: totals by year and term',min:1,lv:1,f:'asat'}];
function lvRep(id){
  var k=id+'|'+ui.repFrom+'|'+ui.repTo,c=LV.rep[k];
  if(c)return c.d||{cols:['Report'],rows:[[c.e||'Loading…']]};
  LV.rep[k]={};lvPost('report',{id:id,from:ui.repFrom,to:ui.repTo}).then(function(j){LV.rep[k]={d:j};sched()}).catch(function(e){LV.rep[k]={e:e.message};sched()});
  return {cols:['Report'],rows:[['Loading the figures… press the report again in a moment.']]};
}

/* ---------- events ---------- */
document.addEventListener('change',function(ev){
  var t=ev.target;if(!t||!t.dataset)return;
  if(t.dataset.lvf!==undefined){LV.f=LV.f||{};LV.f[t.dataset.lvf]=t.value;if(t.dataset.lvf==='lv')LV.f.cls='';LV.sheet=null;render()}
});
document.addEventListener('click',async function(ev){
  var b=ev.target.closest('[data-act^="lv"]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  if(['lvNew','lvEdit','lvOpen','lvStmt','lvStmtPrint','lvSave','lvVoid','lvTog','lvAll','lvHand','lvRecv','lvRej'].indexOf(a)<0)return;
  try{
    if(a==='lvNew')lvLevyDlg();
    else if(a==='lvEdit')lvLevyDlg(id);
    else if(a==='lvOpen'){var l=LV.cat.levies.filter(function(x){return x.id===id})[0];await lvPost('lv-close',{id:id,active:!l.active});lvReset()}
    else if(a==='lvStmt')lvStmtDlg();
    else if(a==='lvStmtPrint')lvStmtPrint();
    else if(a==='lvSave')await lvSave();
    else if(a==='lvVoid')lvDlg('Reverse this payment','<label class="f">Reason<input name="why" required maxlength="160"></label>',async function(fd){await lvPost('void-rc',{id:id,reason:fd.get('why')});LV.sheet=null;LV.mine=null;toast('Reversed.');render()},{ok:'Reverse'});
    else if(a==='lvTog'){if(b.checked)LV.sel[id]=1;else delete LV.sel[id];render()}
    else if(a==='lvAll'){(LV.mine.rcs||[]).filter(function(r){return r.status==='held'}).forEach(function(r){LV.sel[r.id]=1});render()}
    else if(a==='lvHand'){var ids=Object.keys(LV.sel).filter(function(k){return LV.sel[k]});lvDlg('Hand over '+ids.length+' payment(s)','<label class="f">Note (optional)<input name="note" maxlength="200"></label><p class="sub">The bursar will count the cash and receive it. Until then it is shown as in a handover.</p>',async function(fd){var j=await lvPost('handover',{ids:ids,note:fd.get('note')});LV.sel={};LV.mine=null;toast('Handed over KES '+money(j.total)+'. Wait for the bursar to receive it.');render()},{ok:'Hand over'})}
    else if(a==='lvRecv'){var h=(LV.mine.hands||[]).filter(function(x){return x.id===id})[0];lvDlg('Count and receive','<p>The collector recorded <b>KES '+money(h.total)+'</b> from '+esc(h.byName)+'.</p><label class="f">Cash counted (KES)<input name="counted" inputmode="decimal" required value="'+esc(h.total)+'"></label><label class="f">Note (needed if there is a shortage)<input name="note" maxlength="200"></label>',async function(fd){var j=await lvPost('receive',{id:id,counted:fd.get('counted'),note:fd.get('note')});LV.mine=null;LV.rep={};toast('Received. Handover '+j.no+(j.diff?' (difference '+money(j.diff)+')':'')+'.');render()},{ok:'Receive'})}
    else if(a==='lvRej')lvDlg('Send the handover back','<label class="f">Reason<input name="note" required maxlength="200"></label>',async function(fd){await lvPost('reject',{id:id,note:fd.get('note')});LV.mine=null;toast('Sent back to the collector.');render()},{ok:'Send back'});
  }catch(e){toast(e.message)}
});
