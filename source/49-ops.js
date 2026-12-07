/* ================= school operations: discipline notes, sick bay, exam timetable, promotion list ================= */
S.dn={};S.sv={};S.hp={};S.sc.ex=S.sc.ex||{};var dnSubbed=0,hlSubbed=0;
function dnAccess(){return hasMod('discipline')&&hasMod('school')&&(hasRight('discipline')||hasRight('school'))}
function hlAccess(){return hasMod('health')&&hasMod('school')&&hasRight('health')}
function dnSubscribe(){if(dnSubbed||!dnAccess())return;dnSubbed=1;db.collection('disc').where('date','>=',addD(todayS(),-400)).onSnapshot(function(q){S.dn=mapDocs(q);sched()},function(){})}
function hlSubscribe(){if(hlSubbed||!hlAccess())return;hlSubbed=1;
  db.collection('sick').where('t','==','hp').onSnapshot(function(q){S.hp=mapDocs(q);sched()},function(){});
  db.collection('sick').where('date','>=',addD(todayS(),-400)).onSnapshot(function(q){S.sv=mapDocs(q);sched()},function(){})}
function opsSubscribe(){dnSubscribe();hlSubscribe()}
function stuLabel(s){return s.name+' ('+(s.adm||'')+') - '+scName(S.sc.cl,s.cls)}
function stuPick(name,cur){var L=scStudents('');return '<input name="'+name+'" list="stuList" required autocomplete="off" placeholder="Type a name or admission number" value="'+esc(cur&&S.pu.st[cur]?stuLabel(S.pu.st[cur]):'')+'"><datalist id="stuList">'+L.map(function(s){return '<option value="'+esc(stuLabel(s))+'">'}).join('')+'</datalist>'}
function stuFromLabel(v){var L=scStudents('');v=String(v||'').trim();return L.filter(function(s){return stuLabel(s)===v})[0]||L.filter(function(s){return String(s.adm).toLowerCase()===v.toLowerCase()})[0]||null}
function opsId(p){return p+'_'+Date.now().toString(36)+Math.random().toString(36).slice(2,8)}
function opsTabs(key,tabs,tab){return '<div class="seg" role="group">'+tabs.map(function(t){return '<button data-act="tab" data-t="'+key+'" data-v="'+t[0]+'" aria-pressed="'+(tab===t[0])+'">'+esc(t[1])+'</button>'}).join('')+'</div>'}
var DN_KIND={discipline:'Discipline',welfare:'Welfare',commend:'Commendation',counsel:'Counselling'},DN_SEV=['','Minor','Moderate','Serious'];
/* ---------- discipline and welfare notes ---------- */
function vDisc(){
  dnSubscribe();var tabs=[['n','Notes'],['s','Summary']],tab=ui.tab.dn;if(!tabs.some(function(t){return t[0]===tab}))tab='n';
  return head('Discipline and welfare','Notes on students, follow-up and guidance. Private to the guidance team',opsTabs('dn',tabs,tab)+'<button class="btn" data-act="opsRep" data-r="dn_list">Reports</button>')+(tab==='n'?dnNotes():dnSummary());
}
function dnList(){return Object.keys(S.dn).map(function(k){return S.dn[k]}).sort(function(a,b){return String(b.date+(b.at||'')).localeCompare(a.date+(a.at||''))})}
function dnNotes(){
  var cls=ui.dnCls||'',kind=ui.dnKind||'',st=ui.dnSt||'open',q=String(ui.dnQ||'').toLowerCase().trim();
  var L=dnList().filter(function(n){var s=S.pu.st[n.stu]||{};return (!cls||s.cls===cls)&&(!kind||n.kind===kind)&&(st==='all'||n.status===st)&&(!q||String(s.name+' '+s.adm+' '+n.title).toLowerCase().indexOf(q)>-1)});
  var rows=L.slice(0,300).map(function(n){var s=S.pu.st[n.stu]||{};return '<tr><td>'+esc(n.date)+'</td><td><a href="#" data-act="dnHist" data-id="'+esc(n.stu)+'">'+esc(s.name||'')+'</a><small>'+esc(s.adm||'')+' · '+esc(scName(S.sc.cl,s.cls))+'</small></td><td>'+esc(DN_KIND[n.kind])+(n.kind==='commend'?'':'<small>'+esc(DN_SEV[n.sev])+'</small>')+'</td><td><b>'+esc(n.title)+'</b><small>'+esc(n.note||'')+'</small>'+(n.action?'<small>Action: '+esc(n.action)+'</small>':'')+'</td><td>'+esc(n.status)+'</td><td style="text-align:right">'+(n.status==='open'?'<button class="btn sm" data-act="dnClose" data-id="'+esc(n.id)+'">Close</button>':'')+'</td></tr>'}).join('');
  return '<div class="filters"><select data-bind="dnCls" aria-label="Class"><option value="">All classes</option>'+opts(scClasses(),cls,function(x){return x.id},function(x){return x.name})+'</select><select data-bind="dnKind" aria-label="Type"><option value="">All types</option>'+opts(Object.keys(DN_KIND),kind,function(x){return x},function(x){return DN_KIND[x]})+'</select><select data-bind="dnSt" aria-label="Status">'+opts([['open','Open'],['closed','Closed'],['all','All']],st,function(x){return x[0]},function(x){return x[1]})+'</select><input id="dnQ" data-bind="dnQ" type="search" placeholder="Search" value="'+esc(ui.dnQ||'')+'"><button class="btn primary" data-act="dnNew">Add a note</button></div><div class="card"><h2>Notes<small>'+L.length+' shown</small></h2>'+(rows?tbl(['Date','Student','Type','Note','Status',''],[rows]):'<p class="sub">No notes match. Press Add a note.</p>')+'</div>';
}
function dnSummary(){
  var by={},L=dnList();L.forEach(function(n){var s=S.pu.st[n.stu]||{},c=by[s.cls]=by[s.cls]||{discipline:0,welfare:0,commend:0,counsel:0,open:0};c[n.kind]++;if(n.status==='open')c.open++});
  var rows=Object.keys(by).sort().map(function(c){var v=by[c];return '<tr><td>'+esc(scName(S.sc.cl,c))+'</td><td class="num">'+v.discipline+'</td><td class="num">'+v.welfare+'</td><td class="num">'+v.counsel+'</td><td class="num">'+v.commend+'</td><td class="num">'+v.open+'</td></tr>'}).join('');
  var pts={};L.filter(function(n){return n.kind==='discipline'}).forEach(function(n){pts[n.stu]=(pts[n.stu]||0)+n.sev});
  var top=Object.keys(pts).sort(function(a,b){return pts[b]-pts[a]}).slice(0,10).map(function(k){var s=S.pu.st[k]||{};return '<tr><td>'+esc(s.name||'')+'</td><td>'+esc(scName(S.sc.cl,s.cls))+'</td><td class="num">'+pts[k]+'</td></tr>'}).join('');
  return '<div class="stats">'+stat('Open notes',L.filter(function(n){return n.status==='open'}).length,'need follow-up')+stat('Discipline',L.filter(function(n){return n.kind==='discipline'}).length,'last 13 months')+stat('Commendations',L.filter(function(n){return n.kind==='commend'}).length,'')+'</div><div class="card"><h2>By class</h2>'+(rows?tbl(['Class','#Discipline','#Welfare','#Counselling','#Commended','#Open'],[rows]):'<p class="sub">Nothing recorded yet.</p>')+'</div><div class="card"><h2>Students needing most attention<small>severity points</small></h2>'+(top?tbl(['Student','Class','#Points'],[top]):'<p class="sub">None.</p>')+'</div>';
}
function dnDlg(stuId){
  openModal('Add a note','<label class="f">Student'+stuPick('stu',stuId)+'</label><div class="formgrid"><label class="f">Type<select name="kind">'+opts(Object.keys(DN_KIND),'discipline',function(x){return x},function(x){return DN_KIND[x]})+'</select></label><label class="f">How serious<select name="sev"><option value="1">Minor</option><option value="2">Moderate</option><option value="3">Serious</option></select></label><label class="f">Date<input name="date" type="date" required value="'+todayS()+'" max="'+todayS()+'"></label></div><label class="f">Short title<input name="title" required maxlength="100"></label><label class="f">What happened<textarea name="note" rows="3" maxlength="1000"></textarea></label><label class="f">Action taken<input name="action" maxlength="300"></label><label class="chk"><input type="checkbox" name="parent"> Parent or guardian informed</label>',
   async function(fd){var s=stuFromLabel(fd.get('stu'));if(!s){toast('Pick the student from the list.');return}
     try{await put('disc/'+opsId('dn'),{t:'dn',stu:s.id,kind:fd.get('kind'),sev:+fd.get('sev'),date:fd.get('date'),title:String(fd.get('title')).trim(),note:String(fd.get('note')||'').trim(),action:String(fd.get('action')||'').trim(),parent:!!fd.get('parent')});closeModal();toast('Note saved.')}catch(e){fail(e)}},{ok:'Save note'});
}
function dnCloseDlg(id){
  var n=S.dn[id];if(!n)return;openModal('Close note','<p class="sub">'+esc(n.title)+'</p><label class="f">Action taken or outcome<textarea name="action" rows="3" maxlength="300">'+esc(n.action||'')+'</textarea></label><label class="chk"><input type="checkbox" name="parent"'+(n.parent?' checked':'')+'> Parent or guardian informed</label>',
   async function(fd){try{await merge('disc/'+id,{status:'closed',action:String(fd.get('action')||'').trim(),parent:!!fd.get('parent')});closeModal();toast('Closed.')}catch(e){fail(e)}},{ok:'Close note'});
}
function dnHistDlg(id){
  var s=S.pu.st[id];if(!s)return;var L=dnList().filter(function(n){return n.stu===id});
  openModal('Notes: '+s.name,'<p class="sub">'+esc(s.adm||'')+' · '+esc(scName(S.sc.cl,s.cls))+'</p>'+(L.length?tbl(['Date','Type','Note','Status'],[L.map(function(n){return '<tr><td>'+esc(n.date)+'</td><td>'+esc(DN_KIND[n.kind])+'</td><td><b>'+esc(n.title)+'</b><small>'+esc(n.note||'')+(n.action?' · Action: '+esc(n.action):'')+'</small></td><td>'+esc(n.status)+'</td></tr>'}).join('')]):'<p class="sub">No notes.</p>')+'<div class="actions"><button type="button" class="btn primary" data-act="dnNew" data-id="'+esc(id)+'">Add a note</button></div>',null,{wide:true});
}
/* ---------- sick bay and health ---------- */
var HL_OUT={returned:'Back to class',rest:'Resting in sick bay',referred:'Referred to clinic or hospital',home:'Sent home'};
function vHealth(){
  hlSubscribe();var tabs=[['v','Sick-bay log'],['p','Health profiles'],['a','Alerts: allergies and conditions']],tab=ui.tab.hl;if(!tabs.some(function(t){return t[0]===tab}))tab='v';
  return head('Sick bay and health','Visits and health profiles. Private to the school nurse',opsTabs('hl',tabs,tab)+'<button class="btn" data-act="opsRep" data-r="hl_visits">Reports</button>')+({v:hlLog,p:hlProfiles,a:hlAlerts}[tab])();
}
function hlVisits(){return Object.keys(S.sv).map(function(k){return S.sv[k]}).sort(function(a,b){return String(b.date+(b.time||'')).localeCompare(a.date+(a.time||''))})}
function hlLog(){
  var L=hlVisits(),td=todayS(),wk=addD(td,-6),q=String(ui.hlQ||'').toLowerCase().trim();
  var F=L.filter(function(v){var s=S.pu.st[v.stu]||{};return !q||String(s.name+' '+s.adm+' '+v.complaint).toLowerCase().indexOf(q)>-1});
  var rows=F.slice(0,200).map(function(v){var s=S.pu.st[v.stu]||{};return '<tr><td>'+esc(v.date)+'<small>'+esc(v.time||'')+'</small></td><td>'+esc(s.name||'')+'<small>'+esc(scName(S.sc.cl,s.cls))+'</small></td><td><b>'+esc(v.complaint)+'</b><small>'+(v.temp?v.temp+'°C · ':'')+esc(v.treatment||'')+(v.meds?' · '+esc(v.meds):'')+'</small></td><td>'+esc(HL_OUT[v.outcome]||'')+(v.refTo?'<small>'+esc(v.refTo)+'</small>':'')+(v.parent?'<small>Parent informed</small>':'')+'</td><td style="text-align:right"><button class="btn sm" data-act="hlUpd" data-id="'+esc(v.id)+'">Update</button></td></tr>'}).join('');
  return '<div class="stats">'+stat('Today',L.filter(function(v){return v.date===td}).length,'visits')+stat('Last 7 days',L.filter(function(v){return v.date>=wk}).length,'visits')+stat('Sent home or referred (7 days)',L.filter(function(v){return v.date>=wk&&(v.outcome==='home'||v.outcome==='referred')}).length,'')+'</div><div class="filters"><input id="hlQ" data-bind="hlQ" type="search" placeholder="Search" value="'+esc(ui.hlQ||'')+'"><button class="btn primary" data-act="hlNew">Record a visit</button></div><div class="card"><h2>Visits</h2>'+(rows?tbl(['When','Student','Complaint and treatment','Outcome',''],[rows]):'<p class="sub">No visits recorded.</p>')+'</div>';
}
function hlProfiles(){
  var q=String(ui.hlPq||'').toLowerCase().trim(),L=scStudents('').filter(function(s){return !q||String(s.name+' '+s.adm).toLowerCase().indexOf(q)>-1}).slice(0,200);
  var rows=L.map(function(s){var h=S.hp['hp_'+s.id]||{};return '<tr><td>'+esc(s.adm||'')+'</td><td>'+esc(s.name)+'<small>'+esc(scName(S.sc.cl,s.cls))+'</small></td><td>'+esc(h.allergies||'')+'</td><td>'+esc(h.conditions||'')+'</td><td>'+esc(h.ecName?h.ecName+' '+(h.ecPhone||''):'')+'</td><td style="text-align:right"><button class="btn sm" data-act="hlProf" data-id="'+esc(s.id)+'">'+(S.hp['hp_'+s.id]?'Edit':'Add')+'</button></td></tr>'}).join('');
  return '<div class="filters"><input id="hlPq" data-bind="hlPq" type="search" placeholder="Search student" value="'+esc(ui.hlPq||'')+'"></div><div class="card"><h2>Health profiles</h2>'+tbl(['Adm no','Student','Allergies','Conditions','Emergency contact',''],[rows])+'</div>';
}
function hlAlertRows(){return scStudents('').map(function(s){return {s:s,h:S.hp['hp_'+s.id]}}).filter(function(x){return x.h&&(x.h.allergies||x.h.conditions||x.h.meds)}).sort(function(a,b){return scName(S.sc.cl,a.s.cls).localeCompare(scName(S.sc.cl,b.s.cls))||a.s.name.localeCompare(b.s.name)})}
function hlAlerts(){
  var R=hlAlertRows(),rows=R.map(function(x){return '<tr><td>'+esc(x.s.name)+'<small>'+esc(x.s.adm||'')+'</small></td><td>'+esc(scName(S.sc.cl,x.s.cls))+'</td><td>'+esc(x.h.allergies||'')+'</td><td>'+esc(x.h.conditions||'')+'</td><td>'+esc(x.h.meds||'')+'</td><td>'+esc(x.h.ecName?x.h.ecName+' '+(x.h.ecPhone||''):'')+'</td></tr>'}).join('');
  return '<div class="filters"><button class="btn" data-act="hlAlertPrint">Print the alert list</button></div><div class="card"><h2>Students with allergies, conditions or medication<small>'+R.length+'</small></h2>'+(rows?tbl(['Student','Class','Allergies','Conditions','Medication','Emergency contact'],[rows]):'<p class="sub">No health profiles filled in yet.</p>')+'</div>';
}
function hlVisitDlg(id){
  var v=id?S.sv[id]:null,s=v?S.pu.st[v.stu]:null;
  openModal(v?'Update visit: '+(s?s.name:''):'Record a visit',(v?'':'<label class="f">Student'+stuPick('stu','')+'</label>')+(v?'':'<div class="formgrid"><label class="f">Date<input name="date" type="date" required value="'+todayS()+'" max="'+todayS()+'"></label><label class="f">Time<input name="time" type="time" value="'+hmOf(Date.now())+'"></label><label class="f">Temperature (°C)<input name="temp" type="number" step="0.1" min="30" max="45"></label></div><label class="f">Complaint<input name="complaint" required maxlength="200"></label>')+'<label class="f">Treatment given<input name="treatment" maxlength="300" value="'+esc(v?v.treatment||'':'')+'"></label><label class="f">Medication<input name="meds" maxlength="300" value="'+esc(v?v.meds||'':'')+'"></label><label class="f">What happened next<select name="outcome">'+opts(Object.keys(HL_OUT),v?v.outcome:'returned',function(x){return x},function(x){return HL_OUT[x]})+'</select></label><label class="f">Referred to<input name="refTo" maxlength="100" value="'+esc(v?v.refTo||'':'')+'"></label><label class="chk"><input type="checkbox" name="parent"'+(v&&v.parent?' checked':'')+'> Parent or guardian informed</label>',
   async function(fd){
     var d={treatment:String(fd.get('treatment')||'').trim(),meds:String(fd.get('meds')||'').trim(),outcome:fd.get('outcome'),refTo:String(fd.get('refTo')||'').trim(),parent:!!fd.get('parent')};
     try{if(v){await merge('sick/'+id,d)}else{var st=stuFromLabel(fd.get('stu'));if(!st){toast('Pick the student from the list.');return}
       var t=fd.get('temp');await put('sick/'+opsId('sk'),Object.assign({t:'sv',stu:st.id,date:fd.get('date'),time:fd.get('time')||'',complaint:String(fd.get('complaint')).trim(),temp:t?+t:undefined},d))}
       closeModal();toast('Saved.')}catch(e){fail(e)}},{ok:'Save'});
}
function hlProfDlg(id){
  var s=S.pu.st[id],h=S.hp['hp_'+id]||{};
  openModal('Health profile: '+s.name,'<label class="f">Allergies<input name="allergies" maxlength="300" value="'+esc(h.allergies||'')+'"></label><label class="f">Conditions (asthma, epilepsy...)<input name="conditions" maxlength="300" value="'+esc(h.conditions||'')+'"></label><label class="f">Regular medication<input name="meds" maxlength="300" value="'+esc(h.meds||'')+'"></label><div class="formgrid"><label class="f">Blood group<input name="blood" maxlength="5" value="'+esc(h.blood||'')+'"></label><label class="f">Emergency contact<input name="ecName" maxlength="80" value="'+esc(h.ecName||'')+'"></label><label class="f">Phone<input name="ecPhone" maxlength="80" value="'+esc(h.ecPhone||'')+'"></label></div>',
   async function(fd){var d={t:'hp'};['allergies','conditions','meds','blood','ecName','ecPhone'].forEach(function(k){d[k]=String(fd.get(k)||'').trim()});try{await put('sick/hp_'+id,d);closeModal();toast('Saved.')}catch(e){fail(e)}},{ok:'Save'});
}
function hlAlertPrintHtml(){
  var rows=hlAlertRows().map(function(x){return '<tr><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(x.s.name)+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(scName(S.sc.cl,x.s.cls))+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(x.h.allergies||'')+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(x.h.conditions||'')+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(x.h.meds||'')+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(x.h.ecName?x.h.ecName+' '+(x.h.ecPhone||''):'')+'</td></tr>'}).join('');
  return '<div style="font:12px/1.4 system-ui,sans-serif;color:#111;padding:8px">'+feHeader('HEALTH ALERTS: ALLERGIES AND CONDITIONS')+'<p>Printed '+esc(todayS())+'. Confidential: keep in the sick bay.</p><table style="width:100%;border-collapse:collapse;text-align:left"><thead><tr><th>Student</th><th>Class</th><th>Allergies</th><th>Conditions</th><th>Medication</th><th>Emergency contact</th></tr></thead><tbody>'+rows+'</tbody></table>'+feFoot()+'</div>';
}
/* ---------- exam timetable ---------- */
function exList(){return Object.keys(S.sc.ex||{}).map(function(k){return S.sc.ex[k]}).sort(function(a,b){return String(a.date+a.from).localeCompare(b.date+b.from)||scName(S.sc.cl,a.cls).localeCompare(scName(S.sc.cl,b.cls))})}
function exNames(){var o={};exList().forEach(function(e){o[e.name]=1});return Object.keys(o)}
function scExams(){
  var off=scOfficer(),names=exNames(),nm=names.indexOf(ui.exName)>-1?ui.exName:(names[names.length-1]||''),cls=ui.exCls||'',me=scMy();
  var L=exList().filter(function(e){return e.name===nm&&(!cls||e.cls===cls)});
  var rows=L.map(function(e){return '<tr><td>'+esc(e.date)+'<small>'+esc(['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][scDow(e.date)])+'</small></td><td>'+esc(e.from)+' - '+esc(e.to)+'</td><td>'+esc(scName(S.sc.cl,e.cls))+'</td><td>'+esc(scName(S.sc.su,e.subj))+'</td><td>'+esc(e.room||'')+'</td><td>'+esc(e.invig?scName(S.staff,e.invig):'')+(e.invig&&e.invig===me?' (you)':'')+'</td><td style="text-align:right;white-space:nowrap">'+(off?'<button class="btn sm" data-act="exEdit" data-id="'+esc(e.id)+'">Edit</button>':'')+'</td></tr>'}).join('');
  return '<div class="filters"><select data-bind="exName" aria-label="Exam">'+(names.length?opts(names,nm,function(x){return x},function(x){return x}):'<option value="">No exams yet</option>')+'</select><select data-bind="exCls" aria-label="Class"><option value="">All classes</option>'+opts(scClasses(),cls,function(x){return x.id},function(x){return x.name})+'</select>'+(off?'<button class="btn primary" data-act="exNew">Add exam papers</button>':'')+'<button class="btn" data-act="exPrint">Print timetable</button>'+(off?'<button class="btn" data-act="opsRep" data-r="sc_promo">Year-end promotion list</button>':'')+'</div><div class="card"><h2>Exam timetable<small>'+esc(nm)+'</small></h2>'+(rows?tbl(['Date','Time','Class','Subject','Room','Invigilator',''],[rows]):'<p class="sub">'+(off?'No exam papers yet. Press Add exam papers. The system refuses a class, a room or an invigilator that is double-booked.':'The exam timetable has not been published yet.')+'</p>')+'</div>';
}
function exDlg(id){
  var e=id?S.sc.ex[id]:null,terms=scCfg().terms.map(function(t){return t.name}),tch=scStaff();
  if(!scClasses().length||!scSubjects().length){toast('Add classes and subjects first.');return}
  openModal(e?'Edit exam paper':'Add exam papers','<div class="formgrid"><label class="f">Exam name<input name="name" required maxlength="60" list="exNames" placeholder="End of Term 1" value="'+esc(e?e.name:ui.exName||'')+'"><datalist id="exNames">'+exNames().map(function(x){return '<option value="'+esc(x)+'">'}).join('')+'</datalist></label><label class="f">Term<select name="term"><option value="">-</option>'+opts(terms,e?e.term:'',function(x){return x},function(x){return x})+'</select></label></div><label class="f">Subject<select name="subj">'+opts(scSubjects(),e?e.subj:'',function(x){return x.id},function(x){return x.name})+'</select></label>'+(e?'<label class="f">Class<select name="cls">'+opts(scClasses(),e.cls,function(x){return x.id},function(x){return x.name})+'</select></label>':'<fieldset class="f"><legend>Classes sitting this paper</legend>'+scClasses().map(function(c){return '<label class="chk"><input type="checkbox" name="cls" value="'+esc(c.id)+'"> '+esc(c.name)+'</label>'}).join('')+'</fieldset>')+'<div class="formgrid"><label class="f">Date<input name="date" type="date" required value="'+esc(e?e.date:'')+'"></label><label class="f">From<input name="from" type="time" required value="'+esc(e?e.from:'08:00')+'"></label><label class="f">To<input name="to" type="time" required value="'+esc(e?e.to:'10:00')+'"></label><label class="f">Room<input name="room" maxlength="40" value="'+esc(e?e.room||'':'')+'"></label></div><label class="f">Invigilator<select name="invig"><option value="">-</option>'+opts(tch,e?e.invig:'',function(x){return x.id},function(x){return x.name})+'</select></label>'+(e?'<div class="actions"><button type="button" class="btn warn" data-act="exDel" data-id="'+esc(id)+'">Delete</button></div>':''),
   async function(fd){
     var cl=e?[fd.get('cls')]:[].slice.call(document.querySelectorAll('#dlgForm [name=cls]:checked')).map(function(x){return x.value});if(!cl.length){toast('Tick at least one class.');return}
     var base={t:'ex',name:String(fd.get('name')).trim(),term:fd.get('term')||'',subj:fd.get('subj'),date:fd.get('date'),from:fd.get('from'),to:fd.get('to'),room:String(fd.get('room')||'').trim(),invig:fd.get('invig')||''};
     try{for(var i=0;i<cl.length;i++){await put('school/'+(e?e.id:'ex_'+uid()+i),Object.assign({},base,{cls:cl[i]}))}ui.exName=base.name;closeModal();toast(cl.length>1?cl.length+' papers saved.':'Saved.')}catch(er){fail(er)}},{ok:'Save'});
}
function exPrintHtml(){
  var nm=ui.exName||exNames()[exNames().length-1]||'',cls=ui.exCls||'',L=exList().filter(function(e){return e.name===nm&&(!cls||e.cls===cls)}),last='',rows='';
  L.forEach(function(e){var d=e.date!==last;last=e.date;rows+='<tr><td style="padding:3px 6px;border-bottom:1px solid #ddd;font-weight:'+(d?700:400)+'">'+(d?esc(e.date)+' '+['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][scDow(e.date)]:'')+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(e.from)+' - '+esc(e.to)+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(scName(S.sc.cl,e.cls))+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(scName(S.sc.su,e.subj))+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(e.room||'')+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(e.invig?scName(S.staff,e.invig):'')+'</td></tr>'});
  return '<div style="font:13px/1.4 system-ui,sans-serif;color:#111;padding:8px">'+feHeader('EXAM TIMETABLE: '+esc(String(nm).toUpperCase()))+'<table style="width:100%;border-collapse:collapse;text-align:left;margin-top:10px"><thead><tr><th>Date</th><th>Time</th><th>Class</th><th>Subject</th><th>Room</th><th>Invigilator</th></tr></thead><tbody>'+rows+'</tbody></table>'+feFoot()+'</div>';
}
/* ---------- reports ---------- */
var DN_REPS=[{id:'dn_list',name:'Discipline: notes',min:1,dn:1,f:'range cls'},{id:'dn_sum',name:'Discipline: summary by class',min:1,dn:1,f:'range'}];
var HL_REPS=[{id:'hl_visits',name:'Sick bay: visits',min:1,hl:1,f:'range cls'},{id:'hl_freq',name:'Sick bay: frequent visitors',min:1,hl:1,f:'range'},{id:'hl_alerts',name:'Sick bay: allergies and conditions',min:1,hl:1,f:'cls'}];
SC_REPS.push({id:'sc_promo',name:'School: year-end promotion list',min:2,sc:1,f:'cls trm'},{id:'sc_exam',name:'School: exam timetable',min:2,sc:1,f:'cls'});
function dnRepOk(r){return dnAccess()}
function hlRepOk(r){return hlAccess()}
function opsRep(id){
  var from=ui.repFrom||'',to=ui.repTo||'',cls=ui.scRepCls||'',nm=scName,inR=function(d){return (!from||d>=from)&&(!to||d<=to)},ofCls=function(sid){return !cls||(S.pu.st[sid]||{}).cls===cls};
  if(id==='dn_list')return {cols:['Date','Student','Adm no','Class','Type','Severity','Title','Note','Action','Parent informed','Status','Recorded by'],rows:dnList().filter(function(n){return inR(n.date)&&ofCls(n.stu)}).map(function(n){var s=S.pu.st[n.stu]||{};return [n.date,s.name||'',s.adm||'',nm(S.sc.cl,s.cls),DN_KIND[n.kind],n.kind==='commend'?'':DN_SEV[n.sev],n.title,n.note||'',n.action||'',n.parent?'Yes':'No',n.status,S.staff[n.by]?S.staff[n.by].name:n.by||'']})};
  if(id==='dn_sum'){var by={};dnList().filter(function(n){return inR(n.date)}).forEach(function(n){var s=S.pu.st[n.stu]||{},c=by[s.cls]=by[s.cls]||{discipline:0,welfare:0,counsel:0,commend:0,open:0};c[n.kind]++;if(n.status==='open')c.open++});return {cols:['Class','#Discipline','#Welfare','#Counselling','#Commended','#Open'],rows:Object.keys(by).sort().map(function(c){var v=by[c];return [nm(S.sc.cl,c),v.discipline,v.welfare,v.counsel,v.commend,v.open]})}}
  if(id==='hl_visits')return {cols:['Date','Time','Student','Adm no','Class','Complaint','Temp','Treatment','Medication','Outcome','Referred to','Parent informed'],rows:hlVisits().filter(function(v){return inR(v.date)&&ofCls(v.stu)}).map(function(v){var s=S.pu.st[v.stu]||{};return [v.date,v.time||'',s.name||'',s.adm||'',nm(S.sc.cl,s.cls),v.complaint,v.temp||'',v.treatment||'',v.meds||'',HL_OUT[v.outcome]||'',v.refTo||'',v.parent?'Yes':'No']})};
  if(id==='hl_freq'){var c={};hlVisits().filter(function(v){return inR(v.date)}).forEach(function(v){c[v.stu]=(c[v.stu]||0)+1});return {cols:['Student','Adm no','Class','#Visits'],rows:Object.keys(c).sort(function(a,b){return c[b]-c[a]}).slice(0,50).map(function(k){var s=S.pu.st[k]||{};return [s.name||'',s.adm||'',nm(S.sc.cl,s.cls),c[k]]})}}
  if(id==='hl_alerts')return {cols:['Student','Adm no','Class','Allergies','Conditions','Medication','Blood group','Emergency contact'],rows:hlAlertRows().filter(function(x){return !cls||x.s.cls===cls}).map(function(x){return [x.s.name,x.s.adm||'',nm(S.sc.cl,x.s.cls),x.h.allergies||'',x.h.conditions||'',x.h.meds||'',x.h.blood||'',(x.h.ecName||'')+' '+(x.h.ecPhone||'')]})};
  return null;
}
function scNextClass(c){
  var m=/^(.*?)(\d+)(.*)$/.exec(c.name||'');if(!m)return null;var want=m[1]+(+m[2]+1)+m[3],all=scClasses();
  return all.filter(function(x){return x.name===want})[0]||all.filter(function(x){return scLevel(x)===m[1]+(+m[2]+1)})[0]||null;
}
function scRep3(id){
  var cls=ui.scRepCls||'';
  if(id==='sc_exam')return {cols:['Exam','Date','From','To','Class','Subject','Room','Invigilator'],rows:exList().filter(function(e){return !cls||e.cls===cls}).map(function(e){return [e.name,e.date,e.from,e.to,scName(S.sc.cl,e.cls),scName(S.sc.su,e.subj),e.room||'',e.invig?scName(S.staff,e.invig):'']})};
  if(id==='sc_promo'){
    var term=ui.scRepTerm||'',an=scAn(term),pass=scCfg().pass,rows=[];
    scStudents(cls).forEach(function(s){var a=an.stu[s.id],c=S.sc.cl[s.cls]||{},nx=scNextClass(c),mean=a&&a.mean!=null?a.mean:null;
      rows.push([s.adm||'',s.name,scName(S.sc.cl,s.cls),mean==null?'':Math.round(mean*10)/10,a&&a.posCls?a.posCls+' of '+a.nCls:'',mean==null?'No marks':(mean>=pass?'Promote':'Review: below '+pass+'%'),nx?nx.name:'Leaves or repeats'])});
    return {cols:['Adm no','Student','Class','#Average %','Position','Suggestion','Next class'],rows:rows};
  }
  return null;
}
/* ---------- clicks ---------- */
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  if(a==='dnNew'){if(document.getElementById('dlgForm'))closeModal();dnDlg(id)}
  else if(a==='dnClose')dnCloseDlg(id);
  else if(a==='dnHist'){ev.preventDefault();dnHistDlg(id)}
  else if(a==='hlNew')hlVisitDlg();
  else if(a==='hlUpd')hlVisitDlg(id);
  else if(a==='hlProf')hlProfDlg(id);
  else if(a==='hlAlertPrint')feSheet(hlAlertPrintHtml(),'A4 landscape');
  else if(a==='exNew')exDlg();
  else if(a==='exEdit')exDlg(id);
  else if(a==='exDel'){if(confirm('Delete this exam paper?'))(async function(){try{await del('school/'+id);closeModal();toast('Deleted.')}catch(er){fail(er)}})()}
  else if(a==='exPrint')feSheet(exPrintHtml());
  else if(a==='opsRep'){ui.view='reports';ui.rep=b.dataset.r;render();window.scrollTo(0,0)}
});
