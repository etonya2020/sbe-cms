/* ================= Admissions and student records ================= */
/* Applications, admission, the student file, promotion and transfers, exit, leaving certificates and the archive.
   The live student is the same record academics, exams, fees, discipline, health and the portal read. */
var AD={sub:0,tf:{},rep:{},sel:{}};
var AD_DOCS=['Birth certificate','Passport photos','Previous school report','Transfer or leaving letter','Immunisation card','Guardian ID copy'];
var AD_ST={enquiry:['Enquiry','off'],applied:['Applied','warn'],interview:['Interview','warn'],offered:['Offer made','ok'],accepted:['Accepted','ok'],waitlist:['Waiting list','off'],rejected:['Not offered','bad'],declined:['Declined','bad'],admitted:['Admitted','ok']};
var AD_EXIT={completed:'Completed school',transfer:'Transferred to another school',withdrawn:'Withdrawn',expelled:'Expelled',deceased:'Deceased',other:'Other'};
var AD_EV={admit:'Admitted',promote:'Promoted',transfer:'Changed class',repeat:'Repeats the year',suspend:'Suspended',reinstate:'Reinstated',exit:'Left school',readmit:'Readmitted',edit:'Record corrected'};
function adAccess(){return hasMod('admissions')&&!!sess&&hasRight('admissions')}
function adPost(act,body){return fetch('/api/adm/'+act,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok)throw new Error((j.error&&j.error.message)||'The admissions service said no.');return j})})}
function adSubscribe(){if(AD.sub||!adAccess())return;AD.sub=1;S.ad={cfg:null,ap:{},sf:{}};db.collection('adm').onSnapshot(function(q){var m=mapDocs(q),o={cfg:null,ap:{},sf:{}};Object.keys(m).forEach(function(k){var d=m[k];if(d.t==='cfg')o.cfg=d;else if(d.t==='ap')o.ap[k]=d;else if(d.t==='sf')o.sf[k]=d});S.ad=o;sched()},function(){})}
function adCfg(){var c=(S.ad&&S.ad.cfg)||{};return {docs:c.docs&&c.docs.length?c.docs:AD_DOCS,houses:c.houses||[],cap:c.cap||{},capBlock:!!c.capBlock,lc:c.lc||'LC',offer:c.offer||'',admit:c.admit||'',exit:c.exit||'',fees:c.fees||''}}
function adFile(id){return (S.ad&&S.ad.sf['sf_'+id])||{bio:{},gd:[],med:{},prev:{},docs:{},ev:[]}}
function adEnrol(cls){return scStudents(cls,false).length}
function adDo(t,fn,o){return openModal(t,o&&o.body||'',fn,o)}
function adDlg(t,b,fn,o){return openModal(t,b,fn?async function(fd){try{var r=await fn(fd);if(r!=='keep')closeModal()}catch(e){toast(e.message)}}:null,o)}
function adPill(s){var p=AD_ST[s]||['?','off'];return '<span class="pill '+p[1]+'"><i></i>'+p[0]+'</span>'}
function adSts(s){return s.active===false?'<span class="pill off"><i></i>Left</span>':s.sts==='suspended'?'<span class="pill warn"><i></i>Suspended</span>':'<span class="pill ok"><i></i>At school</span>'}
function adCsv(name,cols,rows){download(name,csv([cols.map(function(c){return c.replace(/^#/,'')}) ].concat(rows)))}

/* ---------- the page ---------- */
function vAdmissions(){
  adSubscribe();
  if(!S.ad)return head('Admissions','Loading…')+'<div class="card"><p class="sub">Loading…</p></div>';
  var tabs=[['apps','Applications'],['reg','Student register'],['trans','Promotion and exit'],['arch','Archive'],['setup','Setup']],tab=ui.tab.ad;if(!tabs.some(function(t){return t[0]===tab}))tab=ui.tab.ad='apps';
  var body={apps:adApps,reg:adReg,trans:adTrans,arch:adArch,setup:adSetup}[tab]();
  return head('Admissions and student records','From application to admission, through the years, to exit and the archive',opsTabs('ad',tabs,tab))+body;
}

/* ---------- applications ---------- */
function adApps(){
  var A=Object.keys(S.ad.ap).map(function(k){return Object.assign({id:k},S.ad.ap[k])}),F=AD.tf,n={};
  A.forEach(function(a){n[a.status]=(n[a.status]||0)+1});
  var q=String(F.q||'').toLowerCase(),L=A.filter(function(a){return (!F.st||a.status===F.st)&&(!q||(a.name+' '+((a.gd[0]||{}).n||'')+' '+((a.gd[0]||{}).ph||'')).toLowerCase().indexOf(q)>-1)}).sort(function(a,b){return (b.created||0)-(a.created||0)});
  var rows=L.map(function(a){var g=a.gd[0]||{};return '<tr><td><b>'+esc(a.name)+'</b><small>'+esc(a.gender||'')+(a.dob?' · born '+esc(a.dob):'')+'</small></td><td>'+esc(a.lvl||'')+'</td><td>'+esc(g.n||'')+'<small>'+esc(g.ph||'')+'</small></td><td>'+adPill(a.status)+(a.itv&&a.status==='interview'?'<small>'+esc((a.itv.day||'')+' '+(a.itv.time||''))+'</small>':'')+'</td><td>'+esc(a.created?dstr(a.created):'')+'</td><td style="text-align:right"><button class="btn sm" data-act="adApOpen" data-id="'+esc(a.id)+'">Open</button></td></tr>'}).join('');
  var stats='<div class="stats">'+['applied','interview','offered','accepted','admitted'].map(function(k){return stat(AD_ST[k][0],n[k]||0,'')}).join('')+'</div>';
  return stats+'<div class="card"><h2>Applications<small>'+L.length+'</small></h2><div class="filters"><select data-adtf="st" aria-label="Status"><option value="">Any status</option>'+Object.keys(AD_ST).map(function(k){return '<option value="'+k+'"'+(F.st===k?' selected':'')+'>'+AD_ST[k][0]+'</option>'}).join('')+'</select><input data-adtf="q" type="search" placeholder="Search name, guardian or phone" value="'+esc(F.q||'')+'" aria-label="Search"><button class="btn primary" data-act="adApNew">New application</button><button class="btn" data-act="adDirect">Admit a walk-in directly</button></div>'+(L.length?tbl(['Applicant','Applying for','Parent or guardian','Status','Received',''],[rows]):'<p class="sub">No applications yet. Record an enquiry or an application to start.</p>')+'</div>';
}
function adFields(o){
  o=o||{};var b=o.bio||{},m=o.med||{},p=o.prev||{},g=o.gd||[],gr=function(i){var x=g[i]||{};return '<div class="formgrid"><label class="f">'+(i?'Other guardian':'Parent or guardian')+(i?'':' *')+'<input name="g'+i+'_n" maxlength="80" value="'+esc(x.n||'')+'"></label><label class="f">Relationship<input name="g'+i+'_rel" maxlength="30" value="'+esc(x.rel||'')+'" placeholder="Mother, Father, Aunt"></label><label class="f">Phone'+(i?'':' *')+'<input name="g'+i+'_ph" maxlength="20" inputmode="tel" value="'+esc(x.ph||'')+'"></label><label class="f">Email<input name="g'+i+'_em" maxlength="80" value="'+esc(x.em||'')+'"></label><label class="f">ID number<input name="g'+i+'_idno" maxlength="30" value="'+esc(x.idno||'')+'"></label><label class="f">Occupation<input name="g'+i+'_occ" maxlength="60" value="'+esc(x.occ||'')+'"></label></div>'},C=adCfg();
  return '<h3>Learner</h3><div class="formgrid"><label class="f">Full name *<input name="name" required maxlength="80" value="'+esc(o.name||'')+'"></label><label class="f">Gender<select name="gender"><option value="">–</option>'+opts(['Female','Male'],o.gender||'')+'</select></label><label class="f">Date of birth<input type="date" name="dob" value="'+esc(o.dob||'')+'"></label><label class="f">Birth certificate no.<input name="bcert" maxlength="30" value="'+esc(b.bcert||'')+'"></label><label class="f">UPI or NEMIS no.<input name="upi" maxlength="20" value="'+esc(o.upi||'')+'"></label><label class="f">Nationality<input name="nat" maxlength="40" value="'+esc(b.nat||'')+'"></label><label class="f">Religion<input name="relg" maxlength="30" value="'+esc(b.relg||'')+'"></label><label class="f">Home address<input name="addr" maxlength="120" value="'+esc(b.addr||'')+'"></label><label class="f">Applying for (class or level)<input name="lvl" maxlength="40" value="'+esc(o.lvl||'')+'" placeholder="Grade 1"></label><label class="f">Day or boarding<select name="boarding"><option value="day"'+(o.boarding?'':' selected')+'>Day scholar</option><option value="boarding"'+(o.boarding?' selected':'')+'>Boarder</option></select></label>'+(C.houses.length?'<label class="f">House<select name="house"><option value="">None</option>'+opts(C.houses,o.house||'')+'</select></label>':'')+'<label class="f">How did they hear of us?<input name="src" maxlength="60" value="'+esc(o.src||'')+'"></label></div>'+
   '<h3>Parents and guardians</h3>'+gr(0)+gr(1)+
   '<h3>Previous school</h3><div class="formgrid"><label class="f">School<input name="p_school" maxlength="80" value="'+esc(p.school||'')+'"></label><label class="f">Last class<input name="p_cls" maxlength="30" value="'+esc(p.cls||'')+'"></label><label class="f">Last result<input name="p_marks" maxlength="60" value="'+esc(p.marks||'')+'"></label><label class="f">Reason for leaving<input name="p_reason" maxlength="100" value="'+esc(p.reason||'')+'"></label></div>'+
   '<h3>Health</h3><div class="formgrid"><label class="f">Allergies<input name="m_allergy" maxlength="160" value="'+esc(m.allergy||'')+'"></label><label class="f">Conditions<input name="m_cond" maxlength="160" value="'+esc(m.cond||'')+'"></label><label class="f">Regular medicine<input name="m_meds" maxlength="160" value="'+esc(m.meds||'')+'"></label><label class="f">Blood group<input name="m_blood" maxlength="5" value="'+esc(m.blood||'')+'"></label><label class="f">Family doctor<input name="m_dr" maxlength="60" value="'+esc(m.dr||'')+'"></label><label class="f">Doctor’s phone<input name="m_phone" maxlength="20" value="'+esc(m.phone||'')+'"></label></div>'+
   '<h3>Documents received</h3><div class="chips" style="flex-wrap:wrap">'+C.docs.map(function(d,i){return '<label style="display:inline-flex;gap:6px;align-items:center;margin:2px 10px 2px 0"><input type="checkbox" name="doc_'+i+'"'+((o.docs||{})[d]?' checked':'')+'> '+esc(d)+'</label>'}).join('')+'</div>';
}
function adRead(fd){
  var C=adCfg(),g=[0,1].map(function(i){return {n:fd.get('g'+i+'_n'),rel:fd.get('g'+i+'_rel'),ph:fd.get('g'+i+'_ph'),em:fd.get('g'+i+'_em'),idno:fd.get('g'+i+'_idno'),occ:fd.get('g'+i+'_occ')}}).filter(function(x){return String(x.n||'').trim()}),docs={};
  C.docs.forEach(function(d,i){if(fd.get('doc_'+i))docs[d]=true});
  return {name:fd.get('name'),gender:fd.get('gender'),dob:fd.get('dob'),upi:fd.get('upi'),lvl:fd.get('lvl'),boarding:fd.get('boarding')==='boarding',house:fd.get('house')||'',src:fd.get('src'),notes:fd.get('notes')||'',bio:{nat:fd.get('nat'),relg:fd.get('relg'),addr:fd.get('addr'),bcert:fd.get('bcert')},gd:g,med:{allergy:fd.get('m_allergy'),cond:fd.get('m_cond'),meds:fd.get('m_meds'),blood:fd.get('m_blood'),dr:fd.get('m_dr'),phone:fd.get('m_phone')},prev:{school:fd.get('p_school'),cls:fd.get('p_cls'),marks:fd.get('p_marks'),reason:fd.get('p_reason')},docs:docs};
}
function adApDlg(id){
  var a=id?S.ad.ap[id]:null;
  adDlg(a?'Edit application':'New application',(a?'':'<label class="f">Status<select name="status"><option value="enquiry">Enquiry only</option><option value="applied" selected>Application received</option></select></label>')+adFields(a)+'<label class="f">Notes<textarea name="notes" rows="2" maxlength="400">'+esc(a?a.notes||'':'')+'</textarea></label>',
   async function(fd){var d=adRead(fd);if(!a)d.status=fd.get('status');await adPost('app-save',{id:id,data:d});toast('Saved.')},{ok:'Save',wide:true});
}
function adApOpen(id){
  var a=S.ad.ap[id];if(!a)return;var C=adCfg(),g=a.gd[0]||{},got=C.docs.filter(function(d){return a.docs&&a.docs[d]}),miss=C.docs.filter(function(d){return !(a.docs&&a.docs[d])});
  var body='<div class="txmeta"><span><b>'+esc(a.name)+'</b> · '+adPill(a.status)+'</span><span>'+esc(a.gender||'')+(a.dob?' · born '+esc(a.dob):'')+' · applying for '+esc(a.lvl||'—')+' · '+(a.boarding?'boarder':'day scholar')+'</span><span>'+a.gd.map(function(x){return esc(x.n)+(x.rel?' ('+esc(x.rel)+')':'')+' '+esc(x.ph||'')}).join(' · ')+'</span>'+(a.prev&&a.prev.school?'<span>Previous school: '+esc(a.prev.school)+(a.prev.cls?', '+esc(a.prev.cls):'')+'</span>':'')+(a.itv&&a.itv.day?'<span>Interview: '+esc(a.itv.day)+' '+esc(a.itv.time||'')+' '+esc(a.itv.venue||'')+(a.itv.result?' · result: '+esc(a.itv.result):'')+'</span>':'')+'<span>Documents received: '+(got.length?esc(got.join(', ')):'none')+(miss.length?'<br>Still needed: '+esc(miss.join(', ')):'')+'</span>'+(a.notes?'<span>Notes: '+esc(a.notes)+'</span>':'')+'</div>'+
   '<h3>History</h3><ul class="log">'+(a.log||[]).slice().reverse().map(function(l){return '<li>'+esc(dstr(l.at))+' · '+esc(l.by)+' · '+esc(l.a)+'</li>'}).join('')+'</ul>';
  var open=a.status!=='admitted',act='';
  if(open){act+='<button type="button" class="btn left" data-act="adApEdit" data-id="'+esc(id)+'">Edit</button>'+['interview','offered','accepted','waitlist','rejected','declined'].map(function(s){return '<button type="button" class="btn left" data-act="adApSt" data-s="'+s+'" data-id="'+esc(id)+'">'+({interview:'Schedule interview',offered:'Offer a place',accepted:'Mark accepted',waitlist:'Waiting list',rejected:'Not offered',declined:'Declined'})[s]+'</button>'}).join('')+'<button type="button" class="btn primary left" data-act="adAdmit" data-id="'+esc(id)+'">Admit</button><button type="button" class="btn left" data-act="adLetter" data-k="offer" data-id="'+esc(id)+'">Print offer letter</button><button type="button" class="btn warn left" data-act="adApDel" data-id="'+esc(id)+'">Delete</button>'}
  else act+='<button type="button" class="btn left" data-act="adFile" data-id="'+esc(a.stu)+'">Open student file</button>';
  adDlg('Application: '+a.name,body,null,{extra:act,wide:true});
}
function adStDlg(id,s){
  var needNote={rejected:1,declined:1},T={interview:'Schedule interview',offered:'Offer a place',accepted:'Mark accepted',waitlist:'Waiting list',rejected:'Not offered',declined:'Declined'}[s];
  var extra=s==='interview'?'<div class="formgrid"><label class="f">Date<input type="date" name="day"></label><label class="f">Time<input type="time" name="time"></label><label class="f">Venue<input name="venue" maxlength="60"></label><label class="f">Panel<input name="panel" maxlength="80"></label></div>':'';
  adDlg(T,extra+'<label class="f">Note'+(needNote[s]?' (required)':'')+'<input name="note" maxlength="160"'+(needNote[s]?' required':'')+'></label>',async function(fd){await adPost('app-status',{id:id,status:s,day:fd.get('day'),time:fd.get('time'),venue:fd.get('venue'),panel:fd.get('panel'),note:fd.get('note')});toast('Saved.')},{ok:'Save'});
}
async function adAdmitDlg(id,direct){
  var a=id?S.ad.ap[id]:null,C=adCfg(),nx;try{nx=(await adPost('next-adm')).adm}catch(e){nx=''}
  var cls=scClasses(),guess=a?cls.filter(function(c){return a.lvl&&(String(c.name).toLowerCase()===a.lvl.toLowerCase()||String(c.level||'').toLowerCase()===a.lvl.toLowerCase())})[0]:null;
  var form=(direct?adFields({}):'')+'<h3>Admission</h3><div class="formgrid"><label class="f">Class *<select name="cls" required><option value="">Choose</option>'+cls.map(function(c){var cap=C.cap[c.id],n=adEnrol(c.id);return '<option value="'+esc(c.id)+'"'+(guess&&guess.id===c.id?' selected':'')+'>'+esc(c.name)+' ('+n+(cap?' of '+cap:'')+')</option>'}).join('')+'</select></label><label class="f">Admission number<input name="adm" maxlength="20" value="'+esc(nx)+'"></label><label class="f">Date admitted<input type="date" name="day" value="'+todayS()+'"></label>'+(direct?'':'<label class="f">Day or boarding<select name="boarding"><option value="day"'+(a&&a.boarding?'':' selected')+'>Day scholar</option><option value="boarding"'+(a&&a.boarding?' selected':'')+'>Boarder</option></select></label>')+(!direct&&C.houses.length?'<label class="f">House<select name="house"><option value="">None</option>'+opts(C.houses,a?a.house||'':'')+'</select></label>':'')+'</div>'+(level()>=3&&C.capBlock?'<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="force"> Admit even if the class is full</label>':'');
  adDlg(direct?'Admit a walk-in':'Admit '+a.name,(a&&a.docs?'':'')+form,async function(fd){
    var body=direct?{data:adRead(fd),cls:fd.get('cls'),adm:fd.get('adm'),day:fd.get('day'),force:!!fd.get('force')}:{id:id,cls:fd.get('cls'),adm:fd.get('adm'),day:fd.get('day'),boarding:fd.get('boarding')==='boarding',house:fd.get('house'),force:!!fd.get('force')};
    var j=await adPost(direct?'direct':'admit',body);closeModal();auditLog('Student admitted',j.adm+' '+(a?a.name:''));
    setTimeout(function(){adAdmitted(j)},80);return 'keep'},{ok:'Admit',wide:true});
}
function adAdmitted(j){
  var s=j.student,cl=S.sc.cl[s.cls]||{};
  adDlg('Admitted','<div class="note ok"><span><b>'+esc(s.name)+'</b> is now a student: admission number <b>'+esc(j.adm)+'</b> in '+esc(cl.name||'')+'. The student now appears in Academics, Exams, Fees, Discipline, Health and the portal.</span></div><p class="sub">Parents and the student sign in to the portal with the admission number and the stream code <b>'+esc(cl.code||'')+'</b>.</p>',null,{extra:'<button type="button" class="btn primary left" data-act="adLetter" data-k="admit" data-stu="'+esc(j.stu)+'">Print admission letter</button><button type="button" class="btn left" data-act="adFile" data-id="'+esc(j.stu)+'">Open student file</button>'});
}

/* ---------- the student register and file ---------- */
function adReg(){
  var F=AD.tf,cls=scClasses(),q=String(F.rq||'').toLowerCase(),L=scStudents(F.rc||'',false).filter(function(s){return (!F.rs||(F.rs==='suspended'?s.sts==='suspended':s.sts!=='suspended'))&&(!q||(s.name+' '+s.adm+' '+(s.guardian||'')+' '+(s.phone||'')).toLowerCase().indexOf(q)>-1)});
  var sel=L.filter(function(s){return AD.sel[s.id]}).length;
  var rows=L.map(function(s){return '<tr><td><input type="checkbox" data-act="adTog" data-id="'+esc(s.id)+'"'+(AD.sel[s.id]?' checked':'')+' aria-label="Select"></td><td>'+esc(s.adm||'')+'</td><td><b>'+esc(s.name)+'</b></td><td>'+esc(scName(S.sc.cl,s.cls))+'</td><td>'+esc(s.gender||'')+'</td><td>'+esc(s.guardian||'')+'<small>'+esc(s.phone||'')+'</small></td><td>'+esc(s.house||'')+'</td><td>'+adSts(s)+'</td><td style="text-align:right"><button class="btn sm" data-act="adFile" data-id="'+esc(s.id)+'">File</button></td></tr>'}).join('');
  return '<div class="card"><h2>Student register<small>'+L.length+' at school · '+sel+' selected</small></h2><div class="filters"><select data-adtf="rc" aria-label="Class"><option value="">All classes</option>'+opts(cls,F.rc||'',function(x){return x.id},function(x){return x.name})+'</select><select data-adtf="rs" aria-label="Status"><option value="">Everyone at school</option><option value="suspended"'+(F.rs==='suspended'?' selected':'')+'>Suspended</option></select><input data-adtf="rq" type="search" placeholder="Search name, number, guardian" value="'+esc(F.rq||'')+'" aria-label="Search">'+
   '<button class="btn" data-act="adAll">Select all shown</button><button class="btn" data-act="adNone">Clear</button><button class="btn" data-act="adMove"'+(sel?'':' disabled')+'>Move selected</button><button class="btn" data-act="adExit"'+(sel?'':' disabled')+'>Exit selected</button><button class="btn" data-act="adRegCsv">Download</button></div>'+(L.length?tbl(['','Adm no','Name','Class','Gender','Parent or guardian','House','Status',''],[rows]):'<p class="sub">No students match. Admit students from the Applications tab.</p>')+'</div>';
}
function adBal(s){try{if(hasMod('fees')&&typeof feStmt==='function')return feStmt(s).balance}catch(e){}return null}
function adFileDlg(id){
  var s=S.pu.st[id];if(!s){toast('Student not found.');return}
  var f=adFile(id),cl=S.sc.cl[s.cls]||{},b=f.bio||{},m=f.med||{},bal=adBal(s),left=s.active===false;
  var line=function(l,v){return v?'<div class="idl"><span style="display:inline-block;min-width:130px;color:var(--ink2)">'+esc(l)+'</span>'+esc(v)+'</div>':''};
  var ph=(typeof idPhoto==='function'&&idPhoto(id))||'';
  var body='<div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap">'+(ph?'<img class="idthumb" style="width:72px;height:90px" src="'+ph+'" alt="">':'')+'<div><h3 style="margin:0">'+esc(s.name)+'</h3><div>'+esc(s.adm||'')+' · '+esc(cl.name||'')+' · '+adSts(s)+'</div></div></div>'+
   '<h3>Learner</h3>'+line('Gender',s.gender)+line('Date of birth',s.dob)+line('Birth certificate',b.bcert)+line('UPI or NEMIS',s.upi)+line('Nationality',b.nat)+line('Religion',b.relg)+line('Address',b.addr)+line('Admitted',s.admDay||(s.yr?String(s.yr):''))+line('Day or boarding',s.boarding?'Boarder':'Day scholar')+line('House',s.house)+(bal!=null?line('Fee balance','KES '+money(bal)):'')+
   '<h3>Parents and guardians</h3>'+((f.gd||[]).length?(f.gd||[]).map(function(g){return line(g.rel||'Guardian',g.n+(g.ph?' · '+g.ph:'')+(g.em?' · '+g.em:'')+(g.idno?' · ID '+g.idno:'')+(g.occ?' · '+g.occ:''))}).join(''):line('Guardian',(s.guardian||'')+(s.phone?' · '+s.phone:'')))+
   '<h3>Health</h3>'+(m.allergy||m.cond||m.meds||m.blood||m.dr?line('Allergies',m.allergy)+line('Conditions',m.cond)+line('Medicine',m.meds)+line('Blood group',m.blood)+line('Doctor',(m.dr||'')+(m.phone?' · '+m.phone:'')):'<p class="sub">Nothing recorded.</p>')+
   (f.prev&&f.prev.school?'<h3>Previous school</h3>'+line('School',f.prev.school)+line('Last class',f.prev.cls)+line('Last result',f.prev.marks)+line('Reason for leaving',f.prev.reason):'')+
   '<h3>Documents</h3><p>'+adCfg().docs.map(function(d){return (f.docs&&f.docs[d]?'✓ ':'✗ ')+esc(d)}).join(' &nbsp; ')+'</p>'+
   (f.exit?'<h3>Exit</h3>'+line('Left on',f.exit.day)+line('Why',AD_EXIT[f.exit.kind]+(f.exit.reason?' · '+f.exit.reason:''))+line('Went to',f.exit.dest)+line('Certificate no.',f.exit.cert)+line('Fees',f.exit.clr&&f.exit.clr.fees)+line('Books returned',f.exit.clr&&f.exit.clr.books?'Yes':'')+(f.exit.feeBal!=null?line('Fee balance then','KES '+money(f.exit.feeBal)):''):'')+
   '<h3>History</h3><ul class="log">'+((f.ev||[]).slice().reverse().map(function(e){return '<li>'+esc(e.day||'')+' · <b>'+esc(AD_EV[e.k]||e.k)+'</b>'+(e.from||e.to?' · '+esc(e.from||'')+(e.from&&e.to?' → ':'')+esc(e.to||''):'')+(e.note?' · '+esc(e.note):'')+' <small>'+esc(e.by||'')+'</small></li>'}).join('')||'<li>No history yet.</li>')+'</ul>';
  var act='<button type="button" class="btn left" data-act="adFileEdit" data-id="'+esc(id)+'">Edit file</button><button type="button" class="btn left" data-act="adPhoto" data-id="'+esc(id)+'" data-n="'+esc(s.name)+'">Photo</button>';
  if(!left)act+='<button type="button" class="btn left" data-act="adMove" data-id="'+esc(id)+'">Move class</button><button type="button" class="btn left" data-act="adSusp" data-id="'+esc(id)+'">'+(s.sts==='suspended'?'Reinstate':'Suspend')+'</button><button type="button" class="btn warn left" data-act="adExit" data-id="'+esc(id)+'">Exit student</button><button type="button" class="btn left" data-act="adLetter" data-k="admit" data-stu="'+esc(id)+'">Admission letter</button>';
  else act+='<button type="button" class="btn primary left" data-act="adReadmit" data-id="'+esc(id)+'">Readmit</button>'+(f.exit&&f.exit.cert?'<button type="button" class="btn left" data-act="adLetter" data-k="cert" data-stu="'+esc(id)+'">Print '+(f.exit.kind==='completed'?'leaving certificate':'transfer certificate')+'</button>':'');
  adDlg('Student file',body,null,{extra:act,wide:true});
}
function adFileEditDlg(id){
  var s=S.pu.st[id],f=adFile(id),o={name:s.name,gender:s.gender,dob:s.dob,upi:s.upi,boarding:s.boarding===true,house:s.house,bio:f.bio,gd:f.gd,med:f.med,prev:f.prev,docs:f.docs,lvl:''};
  var fields=adFields(o).replace(/<label class="f">Applying for[^]*?<\/label>/,'').replace(/<label class="f">How did they hear[^]*?<\/label>/,'');
  adDlg('Edit student file','<div class="formgrid"><label class="f">Admission number<input name="adm" required maxlength="20" value="'+esc(s.adm||'')+'"></label><label class="f">Year of admission<input name="yr" type="number" min="1950" max="2100" value="'+esc(s.yr||'')+'"></label></div>'+fields,
   async function(fd){var d=adRead(fd);await adPost('stu-save',{id:id,st:{name:d.name,adm:fd.get('adm'),yr:fd.get('yr'),gender:d.gender,dob:d.dob,upi:d.upi,boarding:d.boarding,house:d.house},sf:{bio:d.bio,gd:d.gd,med:d.med,prev:d.prev,docs:d.docs}});toast('Saved.');setTimeout(function(){adFileDlg(id)},60);return 'keep'},{ok:'Save',wide:true});
}
function adMoveDlg(ids){
  var cls=scClasses();
  adDlg('Move '+ids.length+' student'+(ids.length>1?'s':''),'<div class="formgrid"><label class="f">To class<select name="to" required>'+opts(cls,'',function(x){return x.id},function(x){return x.name+' ('+adEnrol(x.id)+')'})+'</select></label><label class="f">Kind<select name="kind"><option value="transfer">Change of class or stream</option><option value="promote">Promotion</option><option value="repeat">Repeats the year</option></select></label><label class="f">Date<input type="date" name="day" value="'+todayS()+'"></label><label class="f">Note<input name="note" maxlength="160"></label></div>',
   async function(fd){var j=await adPost('move',{ids:ids,to:fd.get('to'),kind:fd.get('kind'),day:fd.get('day'),note:fd.get('note'),force:level()>=3});toast(j.moved+' moved.');AD.sel={}},{ok:'Move'});
}
function adExitDlg(ids){
  var one=ids.length===1?S.pu.st[ids[0]]:null,bal=one?adBal(one):null;
  adDlg('Exit '+(one?one.name:ids.length+' students'),'<div class="formgrid"><label class="f">Why are they leaving?<select name="kind">'+Object.keys(AD_EXIT).map(function(k){return '<option value="'+k+'">'+AD_EXIT[k]+'</option>'}).join('')+'</select></label><label class="f">Date<input type="date" name="day" value="'+todayS()+'"></label><label class="f">Reason (if withdrawn, expelled or other)<input name="reason" maxlength="120"></label><label class="f">Going to (school)<input name="dest" maxlength="80"></label></div><h3>Clearance</h3><div class="formgrid"><label class="f">Fees'+(bal!=null?' (balance KES '+money(bal)+')':'')+'<select name="fees"><option value="">Not recorded</option><option value="paid"'+(bal===0?' selected':'')+'>Paid</option><option value="waived">Waived</option><option value="owing"'+(bal>0?' selected':'')+'>Owing</option></select></label><label class="f">Note<input name="cnote" maxlength="160"></label></div><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="books"> Library and textbooks returned</label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="prop"> School property cleared</label><p class="sub">The student moves to the Archive. Fees, marks and discipline records are kept.</p>',
   async function(fd){var j=await adPost('exit',{ids:ids,kind:fd.get('kind'),day:fd.get('day'),reason:fd.get('reason'),dest:fd.get('dest'),feeBal:bal,clr:{fees:fd.get('fees'),books:!!fd.get('books'),property:!!fd.get('prop'),note:fd.get('cnote')}});toast(j.exited+' exited and archived.');AD.sel={};auditLog('Students exited',j.exited+' ('+fd.get('kind')+')')},{ok:'Exit and archive'});
}

/* ---------- promotion and exit ---------- */
function adNextClass(c){var m=/(\d+)/.exec(c.name);if(!m)return '';var nm=c.name.replace(/(\d+)/,function(x){return String(+x+1)}),t=scClasses().filter(function(x){return x.name.toLowerCase()===nm.toLowerCase()})[0];return t?t.id:''}
function adTrans(){
  var cls=scClasses(),P=AD.plan=AD.plan||{},R=AD.rep=AD.rep||{};
  var rows=cls.map(function(c){
    if(P[c.id]===undefined)P[c.id]=adNextClass(c);
    var n=adEnrol(c.id),rp=Object.keys(R[c.id]||{}).length;
    return '<tr><td><b>'+esc(c.name)+'</b></td><td class="num">'+n+'</td><td><select data-adplan="'+esc(c.id)+'" aria-label="Moves to"><option value="">Stays (no change)</option>'+cls.filter(function(x){return x.id!==c.id}).map(function(x){return '<option value="'+esc(x.id)+'"'+(P[c.id]===x.id?' selected':'')+'>'+esc(x.name)+'</option>'}).join('')+'<option value="__done"'+(P[c.id]==='__done'?' selected':'')+'>Completes school (graduates)</option></select></td><td>'+(P[c.id]&&n?'<button class="btn sm" data-act="adRepeat" data-id="'+esc(c.id)+'">Repeaters ('+rp+')</button>':'')+'</td></tr>'}).join('');
  return '<div class="card"><h2>End-of-year promotion</h2><p class="sub">Choose where each class goes. Students who repeat stay in their class. Everything is written to each student’s history. Check the plan, then apply it once.</p>'+(cls.length?tbl(['Class','#At school','Moves to','Repeaters'],[rows]):'<p class="sub">Add classes under Academics first.</p>')+'<div class="filters"><label class="f" style="margin:0">Effective date<input type="date" id="adPlanDay" value="'+todayS()+'"></label><button class="btn primary" data-act="adPlanGo">Apply promotion</button></div></div>'+
   '<div class="card"><h2>Other moves and exits</h2><p>Open the <b>Student register</b>, tick the students, then use <b>Move selected</b> or <b>Exit selected</b>. A single student can also be suspended, moved or exited from his own file.</p></div>';
}
function adRepeatDlg(cid){
  var L=scStudents(cid,false),R=AD.rep[cid]=AD.rep[cid]||{};
  adDlg('Students who repeat '+scName(S.sc.cl,cid),'<p class="sub">Tick the students who will repeat the year.</p>'+L.map(function(s,i){return '<label style="display:flex;gap:8px;align-items:center;margin:3px 0"><input type="checkbox" name="r'+i+'" value="'+esc(s.id)+'"'+(R[s.id]?' checked':'')+'> '+esc(s.name)+' <small>'+esc(s.adm||'')+'</small></label>'}).join(''),
   async function(fd){var o={};L.forEach(function(s,i){if(fd.get('r'+i))o[s.id]=1});AD.rep[cid]=o;sched()},{ok:'Save'});
}
async function adPlanGo(){
  var P=AD.plan||{},R=AD.rep||{},day=($('#adPlanDay')||{}).value||todayS(),cls=scClasses(),jobs=[],txt=[];
  cls.forEach(function(c){var to=P[c.id];if(!to)return;var ids=scStudents(c.id,false).map(function(s){return s.id}),rep=ids.filter(function(i){return R[c.id]&&R[c.id][i]}),go=ids.filter(function(i){return !(R[c.id]&&R[c.id][i])});
    if(go.length){jobs.push(to==='__done'?{a:'exit',b:{ids:go,kind:'completed',day:day}}:{a:'move',b:{ids:go,to:to,kind:'promote',day:day,force:level()>=3}});txt.push(go.length+' from '+c.name+' → '+(to==='__done'?'graduate':scName(S.sc.cl,to)))}
    if(rep.length){jobs.push({a:'move',b:{ids:rep,to:c.id,kind:'repeat',day:day}});txt.push(rep.length+' repeat '+c.name)}});
  if(!jobs.length){toast('Nothing to do. Choose where at least one class moves.');return}
  if(!confirm('Apply this promotion?\n\n'+txt.join('\n')+'\n\nThis cannot be undone in one step.'))return;
  jobs.sort(function(a,b){return a.a==='exit'?-1:b.a==='exit'?1:0});
  var n=0;try{for(var i=0;i<jobs.length;i++){var j=await adPost(jobs[i].a,jobs[i].b);n+=j.moved||j.exited||0}auditLog('Year-end promotion',n+' students');toast(n+' student(s) updated.');AD.plan=null;AD.rep={}}catch(e){toast('Stopped part way: '+e.message+'. Check the register before trying again.')}
}

/* ---------- archive ---------- */
function adArchList(){return Object.keys(S.pu.st).map(function(k){return S.pu.st[k]}).filter(function(s){return s.active===false})}
function adArch(){
  var F=AD.tf,q=String(F.aq||'').toLowerCase(),yrs={};
  var A=adArchList().map(function(s){var f=adFile(s.id),x=f.exit||{};yrs[(s.left||x.day||'').slice(0,4)]=1;return {s:s,x:x}}).filter(function(r){return (!F.ay||(r.s.left||r.x.day||'').slice(0,4)===F.ay)&&(!F.ak||(r.s.exitKind||r.x.kind)===F.ak)&&(!q||(r.s.name+' '+r.s.adm).toLowerCase().indexOf(q)>-1)}).sort(function(a,b){return String(b.s.left||'').localeCompare(String(a.s.left||''))});
  var rows=A.map(function(r){return '<tr><td>'+esc(r.s.adm||'')+'</td><td><b>'+esc(r.s.name)+'</b></td><td>'+esc(r.x.cls||scName(S.sc.cl,r.s.cls))+'</td><td>'+esc(r.s.left||r.x.day||'')+'</td><td>'+esc(AD_EXIT[r.s.exitKind||r.x.kind]||r.s.leftWhy||'Left')+'<small>'+esc(r.x.dest||r.x.reason||'')+'</small></td><td>'+esc(r.x.cert||'')+'</td><td style="text-align:right"><button class="btn sm" data-act="adFile" data-id="'+esc(r.s.id)+'">File</button></td></tr>'}).join('');
  return '<div class="card"><h2>Archive of former students<small>'+A.length+'</small></h2><div class="filters"><select data-adtf="ay" aria-label="Year left"><option value="">Any year</option>'+Object.keys(yrs).sort().reverse().map(function(y){return '<option'+(F.ay===y?' selected':'')+'>'+esc(y)+'</option>'}).join('')+'</select><select data-adtf="ak" aria-label="Reason"><option value="">Any reason</option>'+Object.keys(AD_EXIT).map(function(k){return '<option value="'+k+'"'+(F.ak===k?' selected':'')+'>'+AD_EXIT[k]+'</option>'}).join('')+'</select><input data-adtf="aq" type="search" placeholder="Search name or number" value="'+esc(F.aq||'')+'" aria-label="Search"><button class="btn" data-act="adArchCsv">Download</button></div>'+(A.length?tbl(['Adm no','Name','Last class','Left','Why','Certificate',''],[rows]):'<p class="sub">No former students yet. Students who graduate, transfer or withdraw are kept here for good, with their full file.</p>')+'</div>';
}

/* ---------- setup ---------- */
function adSetup(){
  var C=adCfg(),cls=scClasses();
  return '<div class="card"><h2>Setup</h2><p>Documents asked for: <b>'+esc(C.docs.join(', '))+'</b></p><p>Houses: '+(C.houses.length?esc(C.houses.join(', ')):'none')+' · Certificate prefix <b>'+esc(C.lc)+'</b> · Class limits '+(C.capBlock?'are enforced':'are shown only')+'</p><div class="actions"><button class="btn primary" data-act="adCfg">Change setup</button></div><p class="sub">Admission numbers follow the prefix set in Academics settings. Every number is unique, even when two people admit at the same moment.</p></div>'+
   '<div class="card"><h2>Class intake<small>'+cls.length+'</small></h2>'+(cls.length?tbl(['Class','#At school','#Limit','#Vacancies'],[cls.map(function(c){var n=adEnrol(c.id),cap=C.cap[c.id];return '<tr><td>'+esc(c.name)+'</td><td class="num">'+n+'</td><td class="num">'+(cap||'')+'</td><td class="num">'+(cap?Math.max(0,cap-n):'')+'</td></tr>'}).join('')]):'<p class="sub">No classes yet.</p>')+'</div>';
}
function adCfgDlg(){
  var C=adCfg(),cls=scClasses();
  adDlg('Admissions setup','<label class="f">Documents asked for (one per line)<textarea name="docs" rows="5">'+esc(C.docs.join('\n'))+'</textarea></label><label class="f">Houses or dormitories (one per line)<textarea name="houses" rows="2">'+esc(C.houses.join('\n'))+'</textarea></label><label class="f">Leaving certificate prefix<input name="lc" maxlength="6" value="'+esc(C.lc)+'"></label><h3>Class limits</h3><div class="formgrid">'+cls.map(function(c){return '<label class="f">'+esc(c.name)+'<input name="cap_'+esc(c.id)+'" type="number" min="0" max="4999" value="'+esc(C.cap[c.id]||'')+'"></label>'}).join('')+'</div><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="capBlock"'+(C.capBlock?' checked':'')+'> Refuse admission to a full class (an administrator can override)</label><h3>Letters</h3><label class="f">Offer letter text<small>Use {name}, {class}, {org}, {docs}</small><textarea name="offer" rows="3">'+esc(C.offer)+'</textarea></label><label class="f">Admission letter text<small>Use {name}, {class}, {adm}, {date}, {org}</small><textarea name="admit" rows="3">'+esc(C.admit)+'</textarea></label><label class="f">Fees note on the admission letter<textarea name="fees" rows="2">'+esc(C.fees)+'</textarea></label><label class="f">Leaving certificate text<small>Use {name}, {adm}, {class}, {admitted}, {left}, {reason}, {org}</small><textarea name="exit" rows="3">'+esc(C.exit)+'</textarea></label>',
   async function(fd){var cap={};cls.forEach(function(c){var v=+fd.get('cap_'+c.id);if(v>0)cap[c.id]=v});await adPost('cfg-save',{cfg:{docs:fd.get('docs'),houses:fd.get('houses'),lc:fd.get('lc'),cap:cap,capBlock:!!fd.get('capBlock'),offer:fd.get('offer'),admit:fd.get('admit'),fees:fd.get('fees'),exit:fd.get('exit')}});toast('Saved.')},{ok:'Save',wide:true});
}

/* ---------- letters and certificates ---------- */
function adFill(t,o){return String(t).replace(/\{(\w+)\}/g,function(m,k){return o[k]==null?m:o[k]})}
/* Receipts: the person chooses a receipt roll (80 mm) or an A4 page each time */
var RCH='';
function rcPrint(html){RCH=html;var last='';try{last=localStorage.getItem('rcsize')||''}catch(e){}
  openModal('Print receipt','<p class="sub">Choose the paper.</p><div class="actions" style="justify-content:center"><button type="button" class="btn'+(last!=='a4'?' primary':'')+'" data-act="rcGo" data-s="roll">Receipt roll (80 mm)</button><button type="button" class="btn'+(last==='a4'?' primary':'')+'" data-act="rcGo" data-s="a4">A4 page</button></div>',null,{ok:'Cancel'})}
function rcRun(size){var ps=$('#printsheet');closeModal();try{localStorage.setItem('rcsize',size)}catch(e){}
  ps.className=size==='a4'?'':'rc80';ps.innerHTML='<div class="adsheet txsheet">'+RCH+'</div>';
  var st=document.getElementById('pagesz');if(!st){st=document.createElement('style');st.id='pagesz';document.head.appendChild(st)}
  st.textContent='@media print{@page{size:'+(size==='a4'?'A4 portrait;margin:12mm':'80mm auto;margin:3mm')+'}}';
  try{window.print()}catch(e){toast('Printing is not available in this view.')}
  setTimeout(function(){ps.innerHTML='';ps.className='';st.textContent=''},2500)}
document.addEventListener('click',function(ev){var b=ev.target.closest('[data-act="rcGo"]');if(b)rcRun(b.dataset.s)});
function adPrint(html){$('#printsheet').innerHTML='<div class="adsheet">'+html+'</div>';closeModal();try{window.print()}catch(e){toast('Printing is not available in this view.')}setTimeout(function(){$('#printsheet').innerHTML=''},2500)}
function adLetterHtml(title,paras,rows,cert){
  var pr=scCfg().principal||'';
  return '<div class="adl'+(cert?' cert':'')+'"><div class="adh">'+logoTag('idlogo')+'<h1>'+esc(S.cfg.org||'')+'</h1></div><h2>'+esc(title)+'</h2>'+(cert?'':'<div class="add">'+esc(fmtDate(todayS(),{day:'numeric',month:'long',year:'numeric'}))+'</div>')+paras.map(function(p){return '<p>'+esc(p)+'</p>'}).join('')+(rows&&rows.length?'<table class="adt">'+rows.map(function(r){return '<tr><th>'+esc(r[0])+'</th><td>'+esc(r[1])+'</td></tr>'}).join('')+'</table>':'')+'<div class="adsg"><div class="line"></div>'+esc(pr?pr+', Principal':'Principal')+'<br><small>School stamp</small></div><div class="adf">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</div></div>';
}
function adLetter(k,apId,stuId){
  var C=adCfg(),org=S.cfg.org||'';
  if(k==='offer'){var a=S.ad.ap[apId];if(!a)return;var g=a.gd[0]||{},miss=C.docs.filter(function(d){return !(a.docs&&a.docs[d])});
    adPrint(adLetterHtml('Offer of a place',['To the parent or guardian of '+a.name+(g.n?' ('+g.n+')':'')+',',adFill(C.offer||'We are pleased to offer {name} a place in {class} at {org}. Please confirm that you accept by contacting the school office.',{name:a.name,'class':a.lvl||'the class applied for',org:org,docs:miss.join(', ')||'none'})],[['Applicant',a.name],['Class',a.lvl||''],miss.length?['Documents still needed',miss.join(', ')]:null].filter(Boolean)));return}
  var s=S.pu.st[stuId],f=adFile(stuId),cl=S.sc.cl[s.cls]||{};
  if(k==='admit'){adPrint(adLetterHtml('Letter of admission',['To the parent or guardian of '+s.name+(s.guardian?' ('+s.guardian+')':'')+',',adFill(C.admit||'{name} has been admitted to {class} at {org} with effect from {date}. Please keep the admission number safe, as it is needed for the portal, fees and every school record.',{name:s.name,'class':cl.name||'',adm:s.adm,date:s.admDay||'',org:org}),C.fees||''].filter(Boolean),[['Admission number',s.adm],['Class',cl.name||''],['Date admitted',s.admDay||String(s.yr||'')],['Day or boarding',s.boarding?'Boarder':'Day scholar'],s.house?['House',s.house]:null,['Portal',location.origin+'/portal/'],['Stream code for the portal',cl.code||'']].filter(Boolean)));return}
  var x=f.exit||{};
  adPrint(adLetterHtml(x.kind==='completed'?'Leaving certificate':'Transfer certificate',[adFill(C.exit||'This is to certify that {name} (admission number {adm}) was a student of {org} from {admitted} to {left}, last in {class}. Reason for leaving: {reason}.',{name:s.name,adm:s.adm,'class':x.cls||cl.name||'',admitted:s.admDay||String(s.yr||''),left:x.day||s.left||'',reason:AD_EXIT[x.kind]||'',org:org})],[['Certificate number',x.cert||''],['Student',s.name],['Admission number',s.adm],['Date of birth',s.dob||''],['Admitted',s.admDay||String(s.yr||'')],['Left',x.day||''],['Last class',x.cls||''],x.dest?['Transferred to',x.dest]:null].filter(Boolean),true));
}

/* ---------- reports ---------- */
var AD_REPS=[
 {id:'ad_reg',name:'Admissions: admission register',min:1,ad:1,f:'asat'},
 {id:'ad_pipe',name:'Admissions: applications pipeline',min:1,ad:1,f:'asat'},
 {id:'ad_enrol',name:'Admissions: enrolment and vacancies by class',min:1,ad:1,f:'asat'},
 {id:'ad_new',name:'Admissions: new admissions',min:1,ad:1,f:'range'},
 {id:'ad_move',name:'Admissions: promotions, moves and suspensions',min:1,ad:1,f:'range'},
 {id:'ad_exit',name:'Admissions: exits and archive',min:1,ad:1,f:'range'},
 {id:'ad_docs',name:'Admissions: missing documents and details',min:1,ad:1,f:'asat'},
 {id:'ad_gd',name:'Admissions: parent and guardian contacts',min:1,ad:1,f:'asat'}];
function adRep(id){
  adSubscribe();if(!S.ad)return {cols:['Report'],rows:[['Loading…']]};
  var C=adCfg(),all=Object.keys(S.pu.st).map(function(k){return S.pu.st[k]}),from=ui.repFrom||'0000-00-00',to=ui.repTo||'9999-99-99',cn=function(c){return scName(S.sc.cl,c)};
  var inr=function(d){return d&&d>=from&&d<=to};
  if(id==='ad_reg')return {cols:['Adm no','Name','Gender','Date of birth','Class','Admitted','House','Status','Left'],rows:all.sort(function(a,b){return String(a.adm).localeCompare(b.adm)}).map(function(s){return [s.adm||'',s.name,s.gender||'',s.dob||'',cn(s.cls),s.admDay||(s.yr?String(s.yr):''),s.house||'',s.active===false?'Left':s.sts==='suspended'?'Suspended':'At school',s.left||'']})};
  if(id==='ad_pipe')return {cols:['Received','Applicant','Gender','Applying for','Parent or guardian','Phone','Status','Interview'],rows:Object.keys(S.ad.ap).map(function(k){return S.ad.ap[k]}).sort(function(a,b){return (b.created||0)-(a.created||0)}).map(function(a){var g=a.gd[0]||{};return [a.created?dstr(a.created):'',a.name,a.gender||'',a.lvl||'',g.n||'',g.ph||'',(AD_ST[a.status]||[a.status])[0],a.itv&&a.itv.day?a.itv.day+' '+(a.itv.time||''):'']})};
  if(id==='ad_enrol')return {cols:['Class','#At school','#Girls','#Boys','#Boarders','#Limit','#Vacancies'],rows:scClasses().map(function(c){var L=scStudents(c.id,false),cap=C.cap[c.id];return [c.name,L.length,L.filter(function(s){return s.gender==='Female'}).length,L.filter(function(s){return s.gender==='Male'}).length,L.filter(function(s){return s.boarding===true}).length,cap||'',cap?Math.max(0,cap-L.length):'']})};
  if(id==='ad_new')return {cols:['Date admitted','Adm no','Name','Class','Gender','Day or boarding'],rows:all.filter(function(s){return inr(s.admDay)}).sort(function(a,b){return String(a.admDay).localeCompare(b.admDay)}).map(function(s){return [s.admDay,s.adm||'',s.name,cn(s.cls),s.gender||'',s.boarding?'Boarder':'Day']})};
  if(id==='ad_move'){var r=[];Object.keys(S.ad.sf).forEach(function(k){var f=S.ad.sf[k],s=S.pu.st[f.stu];if(s)(f.ev||[]).forEach(function(e){if(['promote','transfer','repeat','suspend','reinstate'].indexOf(e.k)>-1&&inr(e.day))r.push([e.day,s.adm||'',s.name,AD_EV[e.k],e.from||'',e.to||'',e.note||'',e.by||''])})});return {cols:['Date','Adm no','Name','What','From','To','Note','By'],rows:r.sort(function(a,b){return String(b[0]).localeCompare(a[0])})}}
  if(id==='ad_exit')return {cols:['Left','Adm no','Name','Last class','Why','Went to','Certificate','Fees','Fee balance then'],rows:adArchList().filter(function(s){return inr(s.left)}).sort(function(a,b){return String(b.left).localeCompare(a.left)}).map(function(s){var x=adFile(s.id).exit||{};return [s.left,s.adm||'',s.name,x.cls||cn(s.cls),AD_EXIT[s.exitKind||x.kind]||s.leftWhy||'',x.dest||x.reason||'',x.cert||'',x.clr&&x.clr.fees||'',x.feeBal!=null?x.feeBal:'']})};
  if(id==='ad_docs')return {cols:['Adm no','Name','Class','Missing'],rows:scStudents('',false).map(function(s){var f=adFile(s.id),m=C.docs.filter(function(d){return !(f.docs&&f.docs[d])});if(!s.dob)m.push('Date of birth');if(!s.phone)m.push('Guardian phone');return [s.adm||'',s.name,cn(s.cls),m.join(', ')]}).filter(function(r){return r[3]})};
  if(id==='ad_gd'){var o=[];scStudents('',false).forEach(function(s){var f=adFile(s.id),g=f.gd&&f.gd.length?f.gd:[{n:s.guardian,ph:s.phone,rel:''}];g.forEach(function(x){if(x.n)o.push([s.adm||'',s.name,cn(s.cls),x.n,x.rel||'',x.ph||'',x.em||''])})});return {cols:['Adm no','Student','Class','Guardian','Relationship','Phone','Email'],rows:o}}
  return {cols:['Report'],rows:[['Unknown report']]};
}

/* ---------- events ---------- */
document.addEventListener('change',function(ev){
  var t=ev.target;if(!t||!t.dataset)return;
  if(t.dataset.adtf!==undefined){AD.tf[t.dataset.adtf]=t.value;render()}
  else if(t.dataset.adplan!==undefined){AD.plan=AD.plan||{};AD.plan[t.dataset.adplan]=t.value}
});
function adSelIds(){return Object.keys(AD.sel).filter(function(k){return AD.sel[k]})}
document.addEventListener('click',async function(ev){
  var b=ev.target.closest('[data-act^="ad"]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  var known=['adApNew','adDirect','adApOpen','adApEdit','adApSt','adApDel','adAdmit','adLetter','adFile','adFileEdit','adPhoto','adTog','adAll','adNone','adMove','adExit','adSusp','adReadmit','adRegCsv','adArchCsv','adRepeat','adPlanGo','adCfg'];
  if(known.indexOf(a)<0)return;
  try{
    if(a==='adApNew')adApDlg();
    else if(a==='adDirect')adAdmitDlg(null,true);
    else if(a==='adApOpen')adApOpen(id);
    else if(a==='adApEdit'){closeModal();adApDlg(id)}
    else if(a==='adApSt'){closeModal();adStDlg(id,b.dataset.s)}
    else if(a==='adApDel'){if(confirm('Delete this application?')){await adPost('app-del',{id:id});closeModal();toast('Deleted.')}}
    else if(a==='adAdmit'){closeModal();adAdmitDlg(id,false)}
    else if(a==='adLetter')adLetter(b.dataset.k,id,b.dataset.stu);
    else if(a==='adFile'){closeModal();adFileDlg(id)}
    else if(a==='adFileEdit'){closeModal();adFileEditDlg(id)}
    else if(a==='adPhoto'){if(typeof idPickFile==='function'){var f=await idPickFile(false);if(f.length){await idSetPhoto(id,f[0]);toast('Photo saved for '+b.dataset.n+'.');closeModal();setTimeout(function(){adFileDlg(id)},80)}}}
    else if(a==='adTog'){if(b.checked)AD.sel[id]=1;else delete AD.sel[id];render()}
    else if(a==='adAll'||a==='adNone'){var F=AD.tf,q=String(F.rq||'').toLowerCase();scStudents(F.rc||'',false).filter(function(s){return (!F.rs||(F.rs==='suspended'?s.sts==='suspended':s.sts!=='suspended'))&&(!q||(s.name+' '+s.adm+' '+(s.guardian||'')+' '+(s.phone||'')).toLowerCase().indexOf(q)>-1)}).forEach(function(s){if(a==='adAll')AD.sel[s.id]=1;else delete AD.sel[s.id]});render()}
    else if(a==='adMove'){var ids=id?[id]:adSelIds();if(!ids.length)return;closeModal();adMoveDlg(ids)}
    else if(a==='adExit'){var ids2=id?[id]:adSelIds();if(!ids2.length)return;closeModal();adExitDlg(ids2)}
    else if(a==='adSusp'){var s=S.pu.st[id],to=s.sts==='suspended'?'active':'suspended';closeModal();adDlg(to==='suspended'?'Suspend '+s.name:'Reinstate '+s.name,'<label class="f">Note<input name="note" maxlength="160"></label>',async function(fd){await adPost('status',{id:id,to:to,note:fd.get('note')});toast('Saved.')},{ok:'Save'})}
    else if(a==='adReadmit'){closeModal();adDlg('Readmit '+S.pu.st[id].name,'<div class="formgrid"><label class="f">Class<select name="cls" required>'+opts(scClasses(),'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Date<input type="date" name="day" value="'+todayS()+'"></label></div><label class="f">Note<input name="note" maxlength="160"></label>',async function(fd){await adPost('readmit',{id:id,cls:fd.get('cls'),day:fd.get('day'),note:fd.get('note'),force:level()>=3});toast('Readmitted.')},{ok:'Readmit'})}
    else if(a==='adRegCsv'){var F2=AD.tf;adCsv('student-register.csv',['Adm no','Name','Class','Gender','Date of birth','Guardian','Phone','House'],scStudents(F2.rc||'',false).map(function(s){return [s.adm,s.name,scName(S.sc.cl,s.cls),s.gender||'',s.dob||'',s.guardian||'',s.phone||'',s.house||'']}))}
    else if(a==='adArchCsv'){var r=adRep('ad_exit');ui.repFrom='0000-00-00';ui.repTo='9999-99-99';r=adRep('ad_exit');adCsv('archive.csv',r.cols,r.rows)}
    else if(a==='adRepeat')adRepeatDlg(id);
    else if(a==='adPlanGo')await adPlanGo();
    else if(a==='adCfg')adCfgDlg();
  }catch(e){toast(e.message)}
});
