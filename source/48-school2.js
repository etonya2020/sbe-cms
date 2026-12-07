/* ================= school: results analysis, report cards, assignments, promotion, portal ================= */
/*@@SCALC@@*/
function scSlug(t){return String(t||'').replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'')}
function scActNames(s){var A=scCfg().acts;return (s.acts||[]).map(function(id){var a=A.filter(function(x){return x.id===id})[0];return a?a.name:''}).filter(Boolean)}
function scActBoxes(s){
  var A=scCfg().acts;if(!A.length)return '';var kinds=['Club','Game','Award','Society'].filter(function(k){return A.some(function(a){return a.kind===k})});
  return '<div><b>Clubs, games and awards</b><small style="display:block">Tick every one this student takes part in.</small>'+kinds.map(function(k){return '<div class="days" style="margin:6px 0"><span class="sub" style="min-width:64px">'+esc(k)+'s</span>'+A.filter(function(a){return a.kind===k}).map(function(a){return '<label class="chk"><input type="checkbox" name="act" value="'+esc(a.id)+'"'+((s&&(s.acts||[]).indexOf(a.id)>-1)?' checked':'')+'>'+esc(a.name)+'</label>'}).join('')+'</div>'}).join('')+'</div>';
}
function scPortalUrl(){var m=location.pathname.match(/^\/c\/([^/]+)/);return location.origin+'/portal/'+(m?'?c='+m[1]:'')}
function scTerms(){var o=scCfg().terms.map(function(t){return t.name});Object.keys(S.sc.as).forEach(function(k){var t=S.sc.as[k].term;if(t&&o.indexOf(t)<0)o.push(t)});return o}
function scCurTerm(){var t=scTerm(todayS());return ui.scTerm||(t?t.name:(scTerms()[0]||''))}
function scAn(term,pubOnly){
  var students=scStudents('',false).map(function(s){return {id:s.id,cls:s.cls}}),clsLevel={};scClasses().forEach(function(c){clsLevel[c.id]=scLevel(c)});
  var as=Object.keys(S.sc.as).map(function(k){return S.sc.as[k]}).filter(function(a){return !pubOnly||a.pub}),marks={};
  as.forEach(function(a){var m=S.pu.mk['mk_'+a.id];if(m)marks[a.id]=m.marks||{}});
  return scAnalyse({students:students,clsLevel:clsLevel,assessments:as,marks:marks,term:term||''});
}
function scTchOf(cls,subj){var t=ttList().filter(function(x){return x.cls===cls&&x.subj===subj})[0];return t?scName(S.staff,t.teacher):''}
function scCardData(stuId,term,an){
  var st=S.pu.st[stuId],cl=S.sc.cl[st.cls]||{},C=scCfg();an=an||scAn(term);var me=an.stu[stuId];if(!me||me.mean==null)return null;
  var rc=S.pu.rc['rc_'+scSlug(term)+'_'+stuId]||{},tm=C.terms.filter(function(t){return t.name===term})[0],att=null;
  if(tm){var n=0,p=0;Object.keys(S.rl).forEach(function(k){var r=S.rl[k];if(r.t==='rl'&&r.p===0&&r.cls===st.cls&&r.day>=tm.from&&r.day<=tm.to){var v=(r.marks||{})[stuId];if(v){n++;if(v==='p'||v==='l')p++}}});if(n)att={days:n,present:p,pct:Math.round(p*100/n)}}
  var subs=Object.keys(me.subs).map(function(sj){var g=scGradeOf(C.grading,me.subs[sj].pct),sp=(an.subjPos[sj]||{})[stuId]||{};return {name:scName(S.sc.su,sj),pct:me.subs[sj].pct,g:g.g,r:g.r,pos:sp.cls,n:sp.nCls,teacher:scTchOf(st.cls,sj)}}).sort(function(a,b){return a.name.localeCompare(b.name)});
  var g=scGradeOf(C.grading,me.mean);
  return {st:st,cls:cl,term:term,subs:subs,mean:me.mean,tot:me.tot,g:g.g,r:g.r,posCls:me.posCls,nCls:me.nCls,posLvl:me.posLvl,nLvl:me.nLvl,att:att,tc:rc.tc||'',pc:rc.pc||'',acts:scActNames(st),awards:st.awards||''};
}
function scCardHtml(d){
  var b=curBrand(),blue=b.accent||'#0B2A5B',gold=b.gold||'#B8860B',f1=function(n){return (Math.round(n*10)/10).toFixed(1)};
  var rows=d.subs.map(function(x){return '<tr><td>'+esc(x.name)+'</td><td style="text-align:right">'+f1(x.pct)+'</td><td style="text-align:center"><b>'+esc(x.g)+'</b></td><td>'+esc(x.r)+'</td><td style="text-align:center">'+(x.pos?x.pos+' / '+x.n:'')+'</td><td>'+esc(x.teacher)+'</td></tr>'}).join('');
  var td='border-bottom:1px solid #ccd;padding:4px 6px';
  return '<div class="rcard" style="font:13px/1.4 system-ui,sans-serif;color:#111;max-width:760px;margin:0 auto;padding:14px;border:2px solid '+blue+';text-align:center">'+
   '<div style="color:'+blue+'"><h2 style="margin:0">'+esc(S.cfg.org||'')+'</h2><div style="font-size:15px;font-weight:600;margin-top:2px">STUDENT REPORT CARD</div><div>'+esc(d.term||'All terms')+'</div></div>'+
   '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:2px 16px;text-align:left;margin:10px 0;border-top:3px solid '+gold+';padding-top:8px"><div>Name: <b>'+esc(d.st.name)+'</b></div><div>Admission no: <b>'+esc(d.st.adm||'')+'</b></div><div>Class: <b>'+esc(d.cls.name||'')+'</b></div><div>Admitted: <b>'+esc(d.st.yr||'')+'</b></div></div>'+
   '<table style="width:100%;border-collapse:collapse;text-align:left"><thead><tr style="background:'+blue+';color:#fff"><th style="padding:5px 6px">Subject</th><th style="text-align:right;padding:5px 6px">Score %</th><th style="padding:5px 6px">Grade</th><th style="padding:5px 6px">Remark</th><th style="padding:5px 6px">Position</th><th style="padding:5px 6px">Teacher</th></tr></thead><tbody>'+rows.replace(/<td/g,'<td style="'+td+'"').replace(/style="'+td+'" style="/g,'style="'+td+';')+'</tbody></table>'+
   '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0"><div style="border:1px solid '+blue+';padding:6px"><small>Mean score</small><br><b style="font-size:16px">'+f1(d.mean)+'%</b></div><div style="border:1px solid '+blue+';padding:6px"><small>Grade</small><br><b style="font-size:16px">'+esc(d.g)+'</b></div><div style="border:1px solid '+blue+';padding:6px"><small>Position in class</small><br><b style="font-size:16px">'+d.posCls+' / '+d.nCls+'</b></div><div style="border:1px solid '+blue+';padding:6px"><small>Position in '+esc(scLevel(d.cls))+'</small><br><b style="font-size:16px">'+d.posLvl+' / '+d.nLvl+'</b></div></div>'+
   (d.att?'<div style="text-align:left">Attendance: <b>'+d.att.present+' of '+d.att.days+' days ('+d.att.pct+'%)</b></div>':'')+
   (d.acts.length||d.awards?'<div style="text-align:left;margin-top:4px">Clubs, games and awards: <b>'+esc(d.acts.concat(d.awards?[d.awards]:[]).join(', '))+'</b></div>':'')+
   '<div style="text-align:left;margin-top:8px">Class teacher\'s comment: <i>'+esc(d.tc||'')+'</i></div><div style="text-align:left;margin-top:4px">Principal\'s comment: <i>'+esc(d.pc||'')+'</i></div>'+
   '<div style="display:grid;grid-template-columns:1fr 1fr;gap:30px;text-align:left;margin-top:22px"><div style="border-top:1px solid #333;padding-top:3px">Class teacher</div><div style="border-top:1px solid #333;padding-top:3px">'+esc(scCfg().principal||'Principal')+', Principal</div></div>'+
   '<p style="margin:12px 0 0;border-top:3px solid '+gold+';padding-top:6px;font-size:11px;color:#555">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</p></div>';
}
function scPrintCards(ids,term){
  var C=scCfg(),tm=C.terms.filter(function(t){return t.name===term})[0];if(tm)scLoad(tm.from);
  setTimeout(function(){
    var an=scAn(term),cards=ids.map(function(id){return scCardData(id,term,an)}).filter(Boolean);
    if(!cards.length){toast('No results for this selection yet.');return}
    $('#printsheet').innerHTML=cards.map(function(d){return '<div style="page-break-after:always;break-after:page;padding:6px">'+scCardHtml(d)+'</div>'}).join('');
    var st=document.getElementById('pagesz');if(!st){st=document.createElement('style');st.id='pagesz';document.head.appendChild(st)}
    st.textContent='@media print{@page{size:A4 portrait;margin:10mm}}';
    try{window.print()}catch(e){toast('Printing is not available in this view. Use Download instead.')}
    setTimeout(function(){$('#printsheet').innerHTML='';st.textContent=''},1500);
  },tm?900:50);
}
async function scCardsDownload(ids,term,name){
  var C=scCfg(),tm=C.terms.filter(function(t){return t.name===term})[0];if(tm){scLoad(tm.from);await new Promise(function(r){setTimeout(r,900)})}
  var an=scAn(term),cards=ids.map(function(id){return scCardData(id,term,an)}).filter(Boolean);if(!cards.length){toast('No results for this selection yet.');return}
  await download(name+'.html','<!doctype html><meta charset="utf-8"><title>Report cards</title><style>body{margin:0}@media print{.rcard{page-break-after:always}}</style>'+cards.map(function(d){return '<div style="padding:10px">'+scCardHtml(d)+'</div>'}).join(''));
}
/* ---- results tab ---- */
function scMyClasses(){var me=scMy();if(scOfficer())return scClasses();var ids={};scMyPairs().forEach(function(p){ids[p.cls]=1});scClasses().forEach(function(c){if(c.teacher===me)ids[c.id]=1});return scClasses().filter(function(c){return ids[c.id]})}
function scResults(){
  var cls=scMyClasses();if(!cls.length)return '<div class="card empty"><p>No classes yet.</p></div>';
  var off=scOfficer(),term=scCurTerm(),cid=ui.scResCls&&cls.some(function(c){return c.id===ui.scResCls})?ui.scResCls:cls[0].id,C=scCfg(),an=scAn(term),cl=S.sc.cl[cid]||{},me=scMy();
  var studs=scStudents(cid),subs=[],seen={};studs.forEach(function(s){var o=an.stu[s.id];if(o)Object.keys(o.subs).forEach(function(sj){if(!seen[sj]){seen[sj]=1;subs.push(sj)}})});
  subs.sort(function(a,b){return scName(S.sc.su,a).localeCompare(scName(S.sc.su,b))});
  var list=studs.map(function(s){return {s:s,o:an.stu[s.id]}}).sort(function(a,b){var x=a.o&&a.o.mean!=null?a.o.mean:-1,y=b.o&&b.o.mean!=null?b.o.mean:-1;return y-x});
  var canCom=off||cl.teacher===me,rel=C.rel.indexOf(term)>-1;
  var rows=list.map(function(x){var o=x.o,has=o&&o.mean!=null;return '<tr><td class="num">'+(has?o.posCls:'')+'</td><td>'+esc(x.s.name)+'<small>'+esc(x.s.adm||'')+'</small></td>'+subs.map(function(sj){var v=o&&o.subs[sj];return '<td class="num">'+(v?(Math.round(v.pct*10)/10):'')+'</td>'}).join('')+'<td class="num"><b>'+(has?(Math.round(o.mean*10)/10):'')+'</b></td><td>'+(has?esc(scGrade(o.mean)):'')+'</td><td class="num">'+(has?o.posLvl+'/'+o.nLvl:'')+'</td><td style="text-align:right;white-space:nowrap">'+(has?'<button class="btn sm" data-act="scCard" data-id="'+esc(x.s.id)+'">Report card</button>':'')+(canCom?'<button class="btn sm" data-act="scCom" data-id="'+esc(x.s.id)+'">Comment</button>':'')+'</td></tr>'}).join('');
  var f='<div class="filters"><select data-bind="scTerm" aria-label="Term">'+(scTerms().length?opts(scTerms(),term,function(x){return x},function(x){return x}):'<option value="">All terms</option>')+'</select><select data-bind="scResCls" aria-label="Class">'+opts(cls,cid,function(x){return x.id},function(x){return x.name})+'</select><button class="btn" data-act="scCardsAll">Print all report cards</button><button class="btn" data-act="scCardsDl">Download all (HTML)</button><button class="btn" data-act="scSheet">Mark sheet (CSV)</button>'+(off&&term?'<button class="btn '+(rel?'warn':'primary')+'" data-act="scRelTerm">'+(rel?'Withdraw '+esc(term)+' from the portal':'Release '+esc(term)+' to the portal')+'</button>':'')+'</div>';
  var strm=scClasses().filter(function(c){return scLevel(c)===scLevel(cl)}),sm=strm.map(function(c){var ids=scStudents(c.id).map(function(s){return an.stu[s.id]}).filter(function(o){return o&&o.mean!=null}),m=ids.length?ids.reduce(function(a,o){return a+o.mean},0)/ids.length:null;return {c:c,n:ids.length,m:m,p:ids.length?Math.round(ids.filter(function(o){return o.mean>=C.pass}).length*100/ids.length):null}});
  return f+(off?'<div class="note info"><span>'+(rel?'Released: students and parents can see '+esc(term)+' report cards on the portal.':'Not released yet. Students and parents cannot see '+esc(term)+' report cards until you release it.')+'</span></div>':'')+
   '<div class="stats">'+stat('Students with results',list.filter(function(x){return x.o&&x.o.mean!=null}).length,'of '+studs.length)+stat('Class mean',(function(){var v=list.filter(function(x){return x.o&&x.o.mean!=null});return v.length?(Math.round(v.reduce(function(a,x){return a+x.o.mean},0)/v.length*10)/10)+'%':'–'})(),'')+stat('Pass rate',(function(){var v=list.filter(function(x){return x.o&&x.o.mean!=null});return v.length?Math.round(v.filter(function(x){return x.o.mean>=C.pass}).length*100/v.length)+'%':'–'})(),'mean at least '+C.pass+'%')+'</div>'+
   '<div class="card"><h2>'+esc(cl.name)+'<small>'+esc(term||'all terms')+' · ranked by mean score</small></h2>'+(list.length?tbl(['#Pos','Student'].concat(subs.map(function(x){return '#'+scName(S.sc.su,x)})).concat(['#Mean %','Grade','#In '+scLevel(cl),'']),[rows]):'<p class="sub">No students in this class.</p>')+'</div>'+
   (strm.length>1?'<div class="card"><h2>Streams of '+esc(scLevel(cl))+'<small>comparison</small></h2>'+tbl(['Stream','#Students with results','#Mean %','#Pass rate %'],[sm.sort(function(a,b){return (b.m==null?-1:b.m)-(a.m==null?-1:a.m)}).map(function(x){return '<tr><td>'+esc(x.c.name)+'</td><td class="num">'+x.n+'</td><td class="num">'+(x.m==null?'':Math.round(x.m*10)/10)+'</td><td class="num">'+(x.p==null?'':x.p)+'</td></tr>'}).join('')])+'</div>':'');
}
function scComDlg(id){
  var st=S.pu.st[id],term=scCurTerm(),key='rc_'+scSlug(term)+'_'+id,rc=S.pu.rc[key]||{},off=scOfficer();
  openModal('Comments: '+st.name,'<p class="sub">'+esc(term||'All terms')+' report card</p><label class="f">Class teacher\'s comment<input name="tc" maxlength="300" value="'+esc(rc.tc||'')+'"></label>'+(off?'<label class="f">Principal\'s comment<input name="pc" maxlength="300" value="'+esc(rc.pc||'')+'"></label>':''),
   async function(fd){var d={t:'rc',term:term,stu:id,tc:String(fd.get('tc')||'').trim()};if(off)d.pc=String(fd.get('pc')||'').trim();else if(rc.pc)d.pc=rc.pc;try{await put('pupils/'+key,d);closeModal();toast('Saved.')}catch(e){fail(e)}},{ok:'Save'});
}
async function scRelTerm(){
  var term=scCurTerm(),C=scCfg(),on=C.rel.indexOf(term)<0,rel=on?C.rel.concat([term]):C.rel.filter(function(x){return x!==term});
  var cfg=Object.assign({},S.sc.cfg||{t:'cfg'});delete cfg.id;cfg.rel=rel;
  var items=[['school/cfg',cfg]];Object.keys(S.sc.as).forEach(function(k){var a=S.sc.as[k];if(a.term===term&&!!a.pub!==on){var d=Object.assign({},a,{pub:on});delete d.id;items.push(['school/'+k,d])}});
  try{await writeAll(items);auditLog(on?'Term released to portal':'Term withdrawn from portal',term);toast(on?term+' released. Parents can now see it.':term+' withdrawn from the portal.')}catch(e){fail(e)}
}
/* ---- assignments, revision papers and notes ---- */
function scWork(){
  var off=scOfficer(),me=scMy(),L=Object.keys(S.sc.ag).map(function(k){return S.sc.ag[k]}).filter(function(a){return off||a.teacher===me}).sort(function(a,b){return (b.posted||0)-(a.posted||0)});
  var KN={assignment:'Assignment',revision:'Revision paper',notes:'Notes'};
  var rows=L.map(function(a){return '<tr><td>'+esc(a.title)+'<small>'+esc(KN[a.kind]||a.kind)+(a.due?' · due '+esc(a.due):'')+'</small></td><td>'+esc(scName(S.sc.cl,a.cls))+(a.all?'<small>all streams of '+esc(scLevel(S.sc.cl[a.cls]))+'</small>':'')+'</td><td>'+esc(scName(S.sc.su,a.subj))+'</td><td>'+esc(scName(S.staff,a.teacher))+'</td><td>'+(a.link?'<a href="'+esc(a.link)+'" target="_blank" rel="noopener">Open</a>':'')+'</td><td>'+(a.pub===false?'<span class="pill off"><i></i>Hidden</span>':'<span class="pill ok"><i></i>On portal</span>')+'</td><td style="text-align:right"><button class="btn sm" data-act="scAgEdit" data-id="'+esc(a.id)+'">Edit</button></td></tr>'}).join('');
  return '<div class="card"><h2>Assignments, revision papers and notes<small>students and parents see these on the portal</small></h2><div class="actions"><button class="btn primary" data-act="scAgNew">Post new</button></div>'+(L.length?tbl(['Title','Class','Subject','Teacher','Link','Portal',''],[rows]):'<p class="sub">Nothing posted yet. Press Post new to give a class an assignment, a revision paper or notes.</p>')+'</div>';
}
function scAgDlg(id){
  var a=id?S.sc.ag[id]:null,pairs=scMyPairs();if(scOfficer()){scClasses().forEach(function(c){scSubjects().forEach(function(s){if(!pairs.some(function(p){return p.cls===c.id&&p.subj===s.id}))pairs.push({cls:c.id,subj:s.id})})})}
  if(!pairs.length){toast('You have no lessons on the timetable yet.');return}
  var val=a?a.cls+'|'+a.subj:'';
  openModal(a?'Edit posted work':'Post work','<div class="formgrid"><label class="f">Type<select name="kind">'+opts([['assignment','Assignment'],['revision','Revision paper'],['notes','Notes']],a?a.kind:'assignment',function(x){return x[0]},function(x){return x[1]})+'</select></label><label class="f">Class and subject<select name="pair" required>'+opts(pairs,val,function(p){return p.cls+'|'+p.subj},function(p){return scName(S.sc.cl,p.cls)+' · '+scName(S.sc.su,p.subj)})+'</select></label><label class="f">Due date<input name="due" type="date" value="'+esc(a&&a.due||'')+'"></label></div><label class="f">Title<input name="title" required maxlength="100" value="'+esc(a&&a.title||'')+'"></label><label class="f">Instructions<textarea name="note" rows="4" maxlength="1000">'+esc(a&&a.note||'')+'</textarea></label><label class="f">Link to the paper or file<small>A web link, for example a Google Drive or other shared file link</small><input name="link" type="url" maxlength="500" placeholder="https://" value="'+esc(a&&a.link||'')+'"></label><label class="chk"><input type="checkbox" name="all"'+(a&&a.all?' checked':'')+'> Give it to every stream of this level</label><label class="chk"><input type="checkbox" name="pub"'+(!a||a.pub!==false?' checked':'')+'> Show on the student and parent portal</label>'+(a?'<div class="actions"><button type="button" class="btn warn" data-act="scAgDel" data-id="'+esc(a.id)+'">Delete</button></div>':''),
   async function(fd){var pr=String(fd.get('pair')).split('|'),link=String(fd.get('link')||'').trim();
     if(link&&!/^https?:\/\//i.test(link)){toast('The link must start with http:// or https://');return}
     var d=Object.assign({},a||{},{t:'ag',kind:fd.get('kind'),cls:pr[0],subj:pr[1],title:String(fd.get('title')).trim(),note:String(fd.get('note')||'').trim(),link:link,due:fd.get('due')||'',all:!!fd.get('all'),pub:!!fd.get('pub'),teacher:a?a.teacher:(scMy()||(ttList().filter(function(t){return t.cls===pr[0]&&t.subj===pr[1]})[0]||{}).teacher||''),posted:a?a.posted:Date.now()});delete d.id;
     try{await put('school/'+(a?a.id:'ag_'+uid()),d);closeModal();toast('Saved.')}catch(e){fail(e)}},{ok:'Save'});
}
/* ---- promotion and leaving ---- */
function scPromoteDlg(){
  var cls=scClasses();if(!cls.length){toast('Add a class first.');return}
  openModal('Promote or move students','<p class="sub">Moves every student who is at school in the first class. Use it at the end of the year, or to merge streams. To move one student, edit that student instead.</p><div class="formgrid"><label class="f">From class<select name="from">'+opts(cls,ui.scCls||'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">To<select name="to">'+opts(cls,'',function(x){return x.id},function(x){return x.name})+'<option value="__left">Left school (graduated or transferred)</option></select></label></div><label class="f">If they have left: reason<input name="why" maxlength="100" placeholder="Completed Grade 8, transferred, withdrawn"></label>',
   async function(fd){var from=fd.get('from'),to=fd.get('to'),L=scStudents(from);if(!L.length){toast('That class has no students at school.');return}if(to===from){toast('Choose a different class.');return}
     var items=L.map(function(s){var d=Object.assign({},s);delete d.id;if(to==='__left'){d.active=false;d.left=todayS();d.leftWhy=String(fd.get('why')||'').trim()}else{d.cls=to;d.promoted=todayS()}return ['pupils/'+s.id,d]});
     try{await writeAll(items);auditLog('Students moved',items.length+' from '+scName(S.sc.cl,from)+' to '+(to==='__left'?'left school':scName(S.sc.cl,to)));closeModal();toast(items.length+' student(s) moved.')}catch(e){fail(e)}},{ok:'Move students'});
}
/* ---- more reports ---- */
SC_REPS.push(
 {id:'sc_subj',name:'School: subject analysis',min:2,sc:1,f:'cls trm'},
 {id:'sc_stream',name:'School: stream and class comparison',min:2,sc:1,f:'trm'},
 {id:'sc_grades',name:'School: grade distribution',min:2,sc:1,f:'cls trm'},
 {id:'sc_top',name:'School: top students by level',min:2,sc:1,f:'trm'},
 {id:'sc_act',name:'School: clubs, games and awards',min:2,sc:1,f:''},
 {id:'sc_ag',name:'School: assignments and revision papers',min:2,sc:1,f:'cls'},
 {id:'sc_tchr',name:'School: teachers and TSC numbers',min:2,sc:1,f:''});
function scRep2(id){
  var cls=ui.scRepCls||'',term=ui.scRepTerm||'',C=scCfg(),nm=scName,r1=function(n){return n==null?'':Math.round(n*10)/10},isTeach=function(s){return s.isTeacher||ttList().some(function(t){return t.teacher===s.id})};
  if(id==='sc_reg')return {cols:['Admission no','Name','Class','Stream code','Admitted','Date of birth','UPI or NEMIS','Gender','Guardian','Phone','Clubs and games','Awards','Status'],rows:scStudents(cls,true).map(function(s){return [s.adm||'',s.name,nm(S.sc.cl,s.cls),nm(S.sc.cl,s.cls,'code'),String(s.yr||''),s.dob||'',s.upi||'',s.gender||'',s.guardian||'',s.phone||'',scActNames(s).join(', '),s.awards||'',s.active===false?'Left'+(s.left?' '+s.left:''):'At school']})};
  if(id==='sc_tchr')return {cols:['Name','Staff number','TSC number','Department','Class teacher of','#Lessons a week','Classes taught'],rows:scStaff().filter(isTeach).map(function(s){var L=ttList().filter(function(t){return t.teacher===s.id}),cs={};L.forEach(function(t){cs[scName(S.sc.cl,t.cls)]=1});return [s.name,s.code||'',s.tsc||'',scName(S.depts,s.deptId)||'',scClasses().filter(function(c){return c.teacher===s.id}).map(function(c){return c.name}).join(', '),L.length,Object.keys(cs).sort().join(', ')]}).sort(function(a,b){return String(a[0]).localeCompare(b[0])})};
  if(id==='sc_act'){var A=C.acts,rows=A.map(function(a){var m=scStudents('',false).filter(function(s){return (s.acts||[]).indexOf(a.id)>-1});return [a.kind,a.name,m.length,m.map(function(s){return s.name+' ('+nm(S.sc.cl,s.cls)+')'}).join('; ')]});var aw=scStudents('',false).filter(function(s){return s.awards});aw.forEach(function(s){rows.push(['Award',s.awards,1,s.name+' ('+nm(S.sc.cl,s.cls)+')'])});return {cols:['Type','Activity or award','#Students','Students'],rows:rows}}
  if(id==='sc_ag')return {cols:['Posted','Type','Title','Class','Subject','Teacher','Due','Link','On portal'],rows:Object.keys(S.sc.ag).map(function(k){return S.sc.ag[k]}).filter(function(a){return !cls||a.cls===cls}).sort(function(a,b){return (b.posted||0)-(a.posted||0)}).map(function(a){return [a.posted?new Date(a.posted).toISOString().slice(0,10):'',({assignment:'Assignment',revision:'Revision paper',notes:'Notes'})[a.kind]||a.kind,a.title,nm(S.sc.cl,a.cls)+(a.all?' (all streams)':''),nm(S.sc.su,a.subj),nm(S.staff,a.teacher),a.due||'',a.link||'',a.pub===false?'No':'Yes']})};
  if(['sc_rank','sc_subj','sc_stream','sc_grades','sc_top'].indexOf(id)<0)return null;
  var an=scAn(term),sts=scStudents('',false),lv=function(c){return scLevel(S.sc.cl[c])};
  var has=function(s){var o=an.stu[s.id];return o&&o.mean!=null};
  if(id==='sc_rank'){
    var cl=cls||(scClasses()[0]||{}).id,subs=[],seen={};scStudents(cl).forEach(function(s){var o=an.stu[s.id];if(o)Object.keys(o.subs).forEach(function(sj){if(!seen[sj]){seen[sj]=1;subs.push(sj)}})});
    var L=scStudents(cl).filter(has).sort(function(a,b){return an.stu[b.id].mean-an.stu[a.id].mean});
    return {cols:['Position','Student','Adm no'].concat(subs.map(function(x){return '#'+nm(S.sc.su,x)+' %'})).concat(['#Total','#Mean %','Grade','#Position in level']),rows:L.map(function(s){var o=an.stu[s.id];return [o.posCls,s.name,s.adm||''].concat(subs.map(function(sj){return o.subs[sj]?r1(o.subs[sj].pct):''})).concat([r1(o.tot),r1(o.mean),scGrade(o.mean),o.posLvl+' of '+o.nLvl])})};
  }
  if(id==='sc_subj'){
    var by={};sts.filter(function(s){return !cls||s.cls===cls}).forEach(function(s){var o=an.stu[s.id];if(!o)return;Object.keys(o.subs).forEach(function(sj){var k=s.cls+'|'+sj;(by[k]=by[k]||[]).push(o.subs[sj].pct)})});
    var gl=C.grading.slice().sort(function(a,b){return b.min-a.min}).map(function(g){return g.g});
    return {cols:['Class','Subject','Teacher','#Sat','#Mean %','#Pass %','#Highest','#Lowest'].concat(gl.map(function(g){return '#'+g})),rows:Object.keys(by).map(function(k){var q=k.split('|'),v=by[k],m=v.reduce(function(a,b){return a+b},0)/v.length,dist={};gl.forEach(function(g){dist[g]=0});v.forEach(function(p){dist[scGradeOf(C.grading,p).g]++});return [nm(S.sc.cl,q[0]),nm(S.sc.su,q[1]),scTchOf(q[0],q[1]),v.length,r1(m),Math.round(v.filter(function(p){return p>=C.pass}).length*100/v.length),r1(Math.max.apply(null,v)),r1(Math.min.apply(null,v))].concat(gl.map(function(g){return dist[g]}))}).sort(function(a,b){return String(a[0]+a[1]).localeCompare(b[0]+b[1])})};
  }
  if(id==='sc_stream'){
    var rows=scClasses().map(function(c){var v=scStudents(c.id).filter(has).map(function(s){return an.stu[s.id]});if(!v.length)return null;var m=v.reduce(function(a,o){return a+o.mean},0)/v.length,best=scStudents(c.id).filter(has).sort(function(a,b){return an.stu[b.id].mean-an.stu[a.id].mean})[0];return [scLevel(c),c.name,nm(S.staff,c.teacher),v.length,r1(m),scGrade(m),Math.round(v.filter(function(o){return o.mean>=C.pass}).length*100/v.length),best?best.name+' ('+r1(an.stu[best.id].mean)+'%)':'']}).filter(Boolean);
    return {cols:['Level','Stream','Class teacher','#Students','#Mean %','Grade','#Pass %','Best student'],rows:rows.sort(function(a,b){return String(a[0]).localeCompare(b[0])||b[4]-a[4]})};
  }
  if(id==='sc_grades'){
    var gl2=C.grading.slice().sort(function(a,b){return b.min-a.min}).map(function(g){return g.g});
    return {cols:['Class','#Students'].concat(gl2.map(function(g){return '#'+g})),rows:scClasses().filter(function(c){return !cls||c.id===cls}).map(function(c){var v=scStudents(c.id).filter(has),d={};gl2.forEach(function(g){d[g]=0});v.forEach(function(s){d[scGrade(an.stu[s.id].mean)]++});return [c.name,v.length].concat(gl2.map(function(g){return d[g]}))})};
  }
  var out=[],lv2={};sts.filter(has).forEach(function(s){(lv2[lv(s.cls)]=lv2[lv(s.cls)]||[]).push(s)});
  Object.keys(lv2).sort().forEach(function(l){lv2[l].sort(function(a,b){return an.stu[b.id].mean-an.stu[a.id].mean}).slice(0,10).forEach(function(s){var o=an.stu[s.id];out.push([l,o.posLvl,s.name,s.adm||'',nm(S.sc.cl,s.cls),r1(o.mean),scGrade(o.mean)])})});
  return {cols:['Level','Position','Student','Adm no','Stream','#Mean %','Grade'],rows:out};
}
/* ---- clicks, and the TSC box on the employee form ---- */
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;if(a.indexOf('sc')!==0)return;
  var cid=function(){var c=scMyClasses();return ui.scResCls&&c.some(function(x){return x.id===ui.scResCls})?ui.scResCls:(c[0]||{}).id};
  if(a==='scCard'){var d=scCardData(id,scCurTerm());if(!d){toast('No results yet.');return}openModal('Report card','<div id="rcWrap">'+scCardHtml(d)+'</div>',null,{wide:true});$('#dlgForm footer').insertAdjacentHTML('afterbegin','<button type="button" class="btn left" data-act="scCardPrint" data-id="'+esc(id)+'">Print or save as PDF</button>')}
  else if(a==='scCardPrint')scPrintCards([id],scCurTerm());
  else if(a==='scCardsAll')scPrintCards(scStudents(cid()).map(function(s){return s.id}),scCurTerm());
  else if(a==='scCardsDl')scCardsDownload(scStudents(cid()).map(function(s){return s.id}),scCurTerm(),'report-cards-'+scName(S.sc.cl,cid()).replace(/\W+/g,'-')+'-'+scSlug(scCurTerm()));
  else if(a==='scSheet'){ui.scRepCls=cid();ui.scRepTerm=scCurTerm();var r=scRep2('sc_rank');download('marksheet-'+scName(S.sc.cl,cid()).replace(/\W+/g,'-')+'.csv',csv([r.cols.map(function(c){return String(c).replace(/^#/,'')})].concat(r.rows)))}
  else if(a==='scCom')scComDlg(id);
  else if(a==='scRelTerm')scRelTerm();
  else if(a==='scAgNew')scAgDlg();
  else if(a==='scAgEdit')scAgDlg(id);
  else if(a==='scAgDel'){(async function(){try{await del('school/'+id);closeModal();toast('Deleted.')}catch(e){fail(e)}})()}
  else if(a==='scPromote')scPromoteDlg();
});
document.addEventListener('change',function(ev){var t=ev.target;if(t&&t.name==='isTeacher'){var f=t.form&&t.form.elements.tsc;if(f){f.disabled=!t.checked;if(t.checked)f.focus();else f.value=''}}});
