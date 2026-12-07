/* ================= school academics: timetable, lessons, syllabus, roll call, marks ================= */
S.sc={cfg:null,cl:{},su:{},tt:{},ex:{},sy:{},cv:{},as:{},ag:{}};S.pu={st:{},mk:{},rc:{}};S.rl={};
var scFrom='',scRSub=null,scBusy=false;
var SC_MARKS=[['p','Present'],['l','Late'],['a','Absent'],['e','Excused']];
var SC_DAYS=['','Monday','Tuesday','Wednesday','Thursday','Friday'];
var SC_PERIODS=[1,2,3,4,5,6,7,8].map(function(n,i){var s=8*60+i*40+(i>=4?60:0);return {n:n,name:'Lesson '+n,from:pad(Math.floor(s/60))+':'+pad(s%60),to:pad(Math.floor((s+40)/60))+':'+pad((s+40)%60)}});
function scCfg(){
  var c=S.sc.cfg||{};
  return {exists:!!S.sc.cfg,depts:c.depts||[],extra:c.extra||[],heads:c.heads||[],adm:cleanPfx(c.adm,'ADM'),pass:c.pass==null?50:+c.pass,watch:c.watch==null?85:+c.watch,
    periods:(c.periods&&c.periods.length)?c.periods:SC_PERIODS,terms:c.terms||[],holidays:c.holidays||[],
    hide:c.hide||[],acts:c.acts||[],principal:c.principal||'',rel:c.rel||[],portal:c.portal||'on',grading:(c.grading&&c.grading.length)?c.grading:[{min:80,g:'A',r:'Excellent'},{min:70,g:'B',r:'Good'},{min:60,g:'C',r:'Average'},{min:50,g:'D',r:'Below average'},{min:0,g:'E',r:'Poor'}]};
}
function scOfficer(){if(!hasMod('school')||!sess)return false;if(hasRight('school'))return true;var me=curEmp();return !!(me&&scCfg().heads.indexOf(me.id)>-1)}
function scTeacher(){
  var me=curEmp();if(!me||!hasMod('school')||me.active===false)return false;var C=scCfg();
  if(me.isTeacher)return true;if(me.deptId&&C.hide.indexOf(me.deptId)>-1)return false;
  return (me.deptId&&C.depts.indexOf(me.deptId)>-1)||C.extra.indexOf(me.id)>-1||ttList().some(function(t){return t.teacher===me.id});
}
function scAccess(){return hasMod('school')&&(scOfficer()||scTeacher())}
function scStaff(){var h=scCfg().hide;return staffList().filter(function(x){return x.isTeacher||!(x.deptId&&h.indexOf(x.deptId)>-1)})}
function ttList(){return Object.keys(S.sc.tt).map(function(k){return S.sc.tt[k]})}
function scClasses(){return Object.keys(S.sc.cl).map(function(k){return S.sc.cl[k]}).sort(function(a,b){return String(a.name).localeCompare(String(b.name),undefined,{numeric:true})})}
function scSubjects(){return Object.keys(S.sc.su).map(function(k){return S.sc.su[k]}).sort(function(a,b){return String(a.name).localeCompare(b.name)})}
function scStudents(cls,all){return Object.keys(S.pu.st).map(function(k){return S.pu.st[k]}).filter(function(s){return (!cls||s.cls===cls)&&(all||s.active!==false)}).sort(function(a,b){return String(a.name).localeCompare(b.name)})}
function scName(map,id,k){var x=map[id];return x?(x[k||'name']||''):''}
function scLevel(cl){return (cl&&(cl.level||cl.name))||''}
function scDow(day){return new Date(day+'T12:00:00').getDay()}
function scPeriods(){return scCfg().periods.slice().sort(function(a,b){return a.n-b.n})}
function scPeriod(n){return scPeriods().filter(function(p){return p.n===n})[0]||{n:n,name:'Lesson '+n,from:'',to:''}}
function scTerm(day){var t=scCfg().terms.filter(function(x){return x.from<=day&&day<=x.to})[0];return t||null}
function scDayOk(day){var d=scDow(day),C=scCfg();if(d<1||d>5)return false;if(C.holidays.indexOf(day)>-1)return false;if(C.terms.length&&!scTerm(day))return false;return true}
function scGrade(pct){var g=scCfg().grading.slice().sort(function(a,b){return b.min-a.min});for(var i=0;i<g.length;i++)if(pct>=g[i].min)return g[i].g;return ''}
function scLs(day,cls,p){return S.rl['ls_'+day+'_'+cls+'_'+p]}
function scRl(day,cls,p){return S.rl['rl_'+day+'_'+cls+'_'+p]}
function scMy(){var me=curEmp();return me?me.id:''}
function scTtAt(cls,dow,per){return ttList().filter(function(t){return t.cls===cls&&+t.dow===dow&&+t.period===per})[0]}
function scSubscribe(){
  if(!hasMod('school')||scRSub)return;
  db.collection('school').onSnapshot(function(q){var m=mapDocs(q),o={cl:{},su:{},tt:{},ex:{},sy:{},cv:{},as:{},ag:{}},cfg=null;Object.keys(m).forEach(function(k){var d=m[k];if(d.t==='cfg')cfg=d;else if(o[d.t])o[d.t][k]=d});o.cfg=cfg;S.sc=o;S.ready.sc=1;sched()},function(){});
  db.collection('pupils').onSnapshot(function(q){var m=mapDocs(q),o={st:{},mk:{},rc:{}};Object.keys(m).forEach(function(k){var d=m[k];if(d.t==='st')o.st[k]=d;else if(d.t==='mk')o.mk[k]=d;else if(d.t==='rc')o.rc[k]=d});S.pu=o;sched()},function(){});
  scRSub=1;scLoad(addD(todayS(),-14));
}
function scLoad(from){
  if(!db||!hasMod('school'))return;var f0=addD(todayS(),-14);from=from&&from<f0?from:f0;if(scFrom&&scFrom<=from)return;scFrom=from;
  if(typeof scRSub==='function')try{scRSub()}catch(e){}
  scRSub=db.collection('rolls').where('day','>=',from).onSnapshot(function(q){S.rl=mapDocs(q);sched()},function(){});
}
function scNextAdm(extra){var p=scCfg().adm,n=0;Object.keys(S.pu.st).forEach(function(k){var m=new RegExp('^'+p+'-(\\d+)$','i').exec(String(S.pu.st[k].adm||''));if(m)n=Math.max(n,+m[1])});return p+'-'+String(n+1+(extra||0)).padStart(4,'0')}

/* ---------- the page ---------- */
function vSchool(){
  var off=scOfficer(),tch=scTeacher(),tabs=[['today','Today'],['syl','Syllabus'],['marks','Marks'],['res','Results and report cards'],['work','Assignments'],['tt','Timetable'],['ex','Exams']];
  if(off){tabs=[['ov','Overview']].concat(tabs).concat([['cls','Classes and students'],['sub','Subjects'],['set','Setup']])}
  var tab=ui.tab.sc;if(!tabs.some(function(t){return t[0]===tab}))tab=tabs[0][0];
  var seg='<div class="seg" role="group" aria-label="Academics">'+tabs.map(function(t){return '<button data-act="tab" data-t="sc" data-v="'+t[0]+'" aria-pressed="'+(tab===t[0])+'">'+esc(t[1])+'</button>'}).join('')+'</div>';
  var body={ov:scOverview,today:scToday,syl:scSyl,marks:scMarks,tt:scTt,cls:scClsTab,sub:scSubTab,set:scSetTab,res:scResults,work:scWork,ex:scExams}[tab]();
  return head('School academics','Lessons, roll call, syllabus, timetable and class performance',seg+(off?'<button class="btn" data-act="scReports">Reports</button>':''))+body;
}
function scDate(){return ui.scDate||todayS()}
function scDateBar(){return '<div class="filters"><label class="f" style="margin:0">Date<input type="date" data-bind="scDate" value="'+esc(scDate())+'" max="'+todayS()+'"></label><button class="btn" data-act="scToday">Today</button></div>'}
/* ---- today: report lessons and take roll ---- */
function scToday(){
  var off=scOfficer(),me=scMy(),day=scDate(),dow=scDow(day),h=scDateBar(),C=scCfg();
  if(!C.exists)h+='<div class="note"><span>The school has not been set up yet. The academic head adds classes, subjects, students and the timetable first.</span></div>';
  if(dow<1||dow>5)return h+'<div class="card empty"><p>No lessons on a weekend.</p></div>';
  if(C.holidays.indexOf(day)>-1)h+='<div class="note info"><span>This day is marked as a holiday.</span></div>';
  var slots=ttList().filter(function(t){return +t.dow===dow&&(off||t.teacher===me)}).sort(function(a,b){return a.period-b.period||String(scName(S.sc.cl,a.cls)).localeCompare(scName(S.sc.cl,b.cls))});
  var rows=slots.map(function(t){
    var ls=scLs(day,t.cls,t.period),rl=scRl(day,t.cls,t.period),per=scPeriod(+t.period),mine=t.teacher===me,pc=ls?(ls.status==='held'?'ok':ls.status==='late'?'warn':'bad'):'off';
    var cnt=rl?scCount(rl.marks):null;
    return '<tr><td>'+esc(per.name)+'<small>'+esc(per.from+(per.to?' to '+per.to:''))+'</small></td><td>'+esc(scName(S.sc.cl,t.cls))+'</td><td>'+esc(scName(S.sc.su,t.subj))+'</td><td>'+esc(scName(S.staff,t.teacher))+'</td><td><span class="pill '+pc+'"><i></i>'+(ls?({held:'Held',late:'Late',missed:'Missed'})[ls.status]:'Not reported')+'</span>'+(ls&&ls.reason?'<small>'+esc(ls.reason)+'</small>':'')+'</td><td>'+(cnt?cnt.p+cnt.l+' of '+cnt.n+' present'+(cnt.a?' · '+cnt.a+' absent':''):'<span class="sub">Not taken</span>')+'</td><td style="text-align:right;white-space:nowrap">'+((mine||off)?'<button class="btn sm" data-act="scLesson" data-cls="'+esc(t.cls)+'" data-p="'+t.period+'">'+(ls?'Edit report':'Report lesson')+'</button><button class="btn sm" data-act="scRoll" data-cls="'+esc(t.cls)+'" data-p="'+t.period+'">Roll call</button>':'')+'</td></tr>'}).join('');
  h+='<div class="card"><h2>'+(off?'All lessons':'My lessons')+'<small>'+esc(SC_DAYS[dow])+' '+esc(day)+'</small></h2>'+(slots.length?tbl(['Period','Class','Subject','Teacher','Lesson','Roll call',''],[rows]):'<p class="sub">No lessons on the timetable for this day.</p>')+'</div>';
  var cl=scClasses().filter(function(c){return off||c.teacher===me});
  if(cl.length)h+='<div class="card"><h2>Daily class register<small>morning roll call by the class teacher</small></h2>'+tbl(['Class','Students','Register',''],[cl.map(function(c){var rl=scRl(day,c.id,0),n=scStudents(c.id).length,cn=rl?scCount(rl.marks):null;return '<tr><td>'+esc(c.name)+'</td><td class="num">'+n+'</td><td>'+(cn?cn.p+cn.l+' of '+cn.n+' present'+(cn.a?' · '+cn.a+' absent':''):'<span class="sub">Not taken</span>')+'</td><td style="text-align:right"><button class="btn sm primary" data-act="scRoll" data-cls="'+esc(c.id)+'" data-p="0">'+(rl?'Edit register':'Take register')+'</button></td></tr>'}).join('')])+'</div>';
  return h;
}
function scCount(marks){var c={n:0,p:0,a:0,l:0,e:0};Object.keys(marks||{}).forEach(function(k){c.n++;c[marks[k]]=(c[marks[k]]||0)+1});return c}
function scLessonDlg(cls,p){
  var day=scDate(),dow=scDow(day),t=scTtAt(cls,dow,+p),ls=scLs(day,cls,+p);if(!t)return;
  var cl=S.sc.cl[cls]||{},topics=Object.keys(S.sc.sy).map(function(k){return S.sc.sy[k]}).filter(function(x){return x.subj===t.subj&&x.level===scLevel(cl)}).sort(function(a,b){return (a.order||0)-(b.order||0)});
  var cv=S.sc.cv['cv_'+cls+'_'+t.subj]||{topics:{}};
  openModal('Lesson report','<p><b>'+esc(scPeriod(+p).name)+'</b> · '+esc(cl.name)+' · '+esc(scName(S.sc.su,t.subj))+' · '+esc(day)+'</p>'+
   '<label class="f">Was the lesson held?<select name="status">'+opts([['held','Held on time'],['late','Held, but late'],['missed','Not held']],ls?ls.status:'held',function(x){return x[0]},function(x){return x[1]})+'</select></label>'+
   '<label class="f">Reason<small>Required when the lesson was not held</small><input name="reason" maxlength="200" value="'+esc(ls&&ls.reason||'')+'"></label>'+
   (topics.length?'<label class="f">Topic taught<select name="topic"><option value="">None or not on the syllabus</option>'+opts(topics,ls&&ls.topic||'',function(x){return x.id},function(x){return x.title+((cv.topics[x.id]||{}).s==='c'?' (covered)':'')})+'</select></label><label class="chk"><input type="checkbox" name="done"> Topic is now fully covered</label>':'')+
   '<label class="f">Notes<input name="note" maxlength="300" value="'+esc(ls&&ls.note||'')+'" placeholder="Homework, challenges, cover teacher"></label>',
   async function(fd){
     var st=fd.get('status'),reason=String(fd.get('reason')||'').trim();if(st==='missed'&&!reason){toast('Give the reason the lesson was not held.');return}
     var d={t:'ls',day:day,cls:cls,p:+p,subj:t.subj,teacher:t.teacher,status:st,reason:st==='missed'?reason:'',topic:String(fd.get('topic')||''),note:String(fd.get('note')||'').trim()};
     try{await put('rolls/ls_'+day+'_'+cls+'_'+p,d);
       if(d.topic&&st!=='missed'){var o={t:'cv',cls:cls,subj:t.subj,topics:{}};o.topics[d.topic]={s:fd.get('done')?'c':'p',d:day};await merge('school/cv_'+cls+'_'+t.subj,o)}
       closeModal();toast('Lesson reported.')}catch(e){fail(e)}
   },{ok:'Save report'});
}
function scRollDlg(cls,p){
  var day=scDate(),cl=S.sc.cl[cls]||{},st=scStudents(cls),rl=scRl(day,cls,+p),t=+p>0?scTtAt(cls,scDow(day),+p):null;
  if(!st.length){toast('This class has no students yet. The academic head adds them under Classes and students.');return}
  var rows=st.map(function(s){var v=(rl&&rl.marks&&rl.marks[s.id])||'p';return '<tr><td>'+esc(s.name)+'<small>'+esc(s.adm||'')+'</small></td><td><select name="m_'+esc(s.id)+'" aria-label="'+esc(s.name)+'">'+opts(SC_MARKS,v,function(x){return x[0]},function(x){return x[1]})+'</select></td></tr>'}).join('');
  openModal((+p?'Roll call: ':'Daily register: ')+cl.name,'<p class="sub">'+esc(day)+(t?' · '+esc(scPeriod(+p).name)+' · '+esc(scName(S.sc.su,t.subj)):'')+'</p><div class="actions"><button type="button" class="btn sm" data-act="scAllP">Everyone present</button></div><div style="max-height:55vh;overflow:auto"><table><thead><tr><th>Student</th><th>Status</th></tr></thead><tbody>'+rows+'</tbody></table></div>',
   async function(fd){
     var marks={};st.forEach(function(s){marks[s.id]=fd.get('m_'+s.id)||'p'});
     try{await put('rolls/rl_'+day+'_'+cls+'_'+p,{t:'rl',day:day,cls:cls,p:+p,marks:marks});closeModal();toast('Roll call saved.')}catch(e){fail(e)}
   },{ok:'Save roll call',wide:true});
}
/* ---- syllabus ---- */
function scMyPairs(){var me=scMy(),off=scOfficer(),seen={},o=[];ttList().forEach(function(t){if(!off&&t.teacher!==me)return;var k=t.cls+'|'+t.subj;if(!seen[k]){seen[k]=1;o.push({cls:t.cls,subj:t.subj})}});return o}
function scSyl(){
  var pairs=scMyPairs(),off=scOfficer();
  if(off){scClasses().forEach(function(c){scSubjects().forEach(function(s){if(!pairs.some(function(p){return p.cls===c.id&&p.subj===s.id}))pairs.push({cls:c.id,subj:s.id})})})}
  if(!pairs.length)return '<div class="card empty"><p>No classes or subjects yet. Lessons appear here once the timetable is set.</p></div>';
  var cls=ui.scCls,subj=ui.scSubj;if(!pairs.some(function(p){return p.cls===cls&&p.subj===subj})){cls=pairs[0].cls;subj=pairs[0].subj}
  var clsList=[],seen={};pairs.forEach(function(p){if(!seen[p.cls]){seen[p.cls]=1;clsList.push(S.sc.cl[p.cls]||{id:p.cls,name:p.cls})}});
  var subjList=pairs.filter(function(p){return p.cls===cls}).map(function(p){return S.sc.su[p.subj]||{id:p.subj,name:p.subj}});
  var cl=S.sc.cl[cls]||{},lvl=scLevel(cl),topics=Object.keys(S.sc.sy).map(function(k){return S.sc.sy[k]}).filter(function(x){return x.subj===subj&&x.level===lvl}).sort(function(a,b){return (a.order||0)-(b.order||0)||String(a.title).localeCompare(b.title)});
  var cv=(S.sc.cv['cv_'+cls+'_'+subj]||{}).topics||{},done=topics.filter(function(x){return (cv[x.id]||{}).s==='c'}).length,prog=topics.filter(function(x){return (cv[x.id]||{}).s==='p'}).length;
  var rows=topics.map(function(x){var s=(cv[x.id]||{}).s||'',pc=s==='c'?'ok':s==='p'?'warn':'off';
    return '<tr><td>'+esc(x.order||'')+'</td><td>'+esc(x.title)+'<small>'+esc(x.term||'')+'</small></td><td><span class="pill '+pc+'"><i></i>'+(s==='c'?'Covered':s==='p'?'In progress':'Not started')+'</span>'+((cv[x.id]||{}).d?'<small>'+esc(cv[x.id].d)+'</small>':'')+'</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-act="scCov" data-id="'+esc(x.id)+'" data-v="p">In progress</button><button class="btn sm good" data-act="scCov" data-id="'+esc(x.id)+'" data-v="c">Covered</button><button class="btn sm" data-act="scCov" data-id="'+esc(x.id)+'" data-v="">Reset</button>'+(off?'<button class="btn sm warn" data-act="scTopicDel" data-id="'+esc(x.id)+'">Delete</button>':'')+'</td></tr>'}).join('');
  return '<div class="filters"><select data-bind="scCls" aria-label="Class">'+opts(clsList,cls,function(x){return x.id},function(x){return x.name})+'</select><select data-bind="scSubj" aria-label="Subject">'+opts(subjList,subj,function(x){return x.id},function(x){return x.name})+'</select><button class="btn primary" data-act="scTopicNew" data-cls="'+esc(cls)+'" data-subj="'+esc(subj)+'">Add topic</button></div>'+
   '<div class="stats">'+stat('Covered',topics.length?Math.round(done*100/topics.length)+'%':'0%',done+' of '+topics.length+' topics')+stat('In progress',prog,'')+stat('Not started',topics.length-done-prog,'')+'</div>'+
   '<div class="card"><h2>'+esc(scName(S.sc.su,subj))+' · '+esc(cl.name)+'<small>syllabus for '+esc(lvl)+'</small></h2>'+(topics.length?tbl(['#No','Topic','Coverage',''],[rows]):'<p class="sub">No topics yet. Press <b>Add topic</b>, or add several at once with the list option.</p>')+'</div>';
}
function scTopicDlg(cls,subj){
  var cl=S.sc.cl[cls]||{},lvl=scLevel(cl),n=Object.keys(S.sc.sy).filter(function(k){return S.sc.sy[k].subj===subj&&S.sc.sy[k].level===lvl}).length;
  openModal('Add syllabus topics','<p class="sub">'+esc(scName(S.sc.su,subj))+' · '+esc(lvl)+'. The topics are shared by every class at this level.</p><label class="f">Topics<small>One per line. Add the term after a bar if you wish: Fractions | Term 1</small><textarea name="list" rows="7" required></textarea></label>',
   async function(fd){
     var L=String(fd.get('list')||'').split('\n').map(function(x){return x.trim()}).filter(Boolean),items=[];
     L.forEach(function(x,i){var q=x.split('|');items.push(['school/sy_'+uid()+i,{t:'sy',subj:subj,level:lvl,title:q[0].trim(),term:(q[1]||'').trim(),order:n+i+1}])});
     if(!items.length){toast('Type at least one topic.');return}
     try{await writeAll(items);closeModal();toast(items.length+' topic(s) added.')}catch(e){fail(e)}
   },{ok:'Add topics'});
}
async function scCover(tid,v){
  var ui2=ui,cls=ui2.scCls,subj=ui2.scSubj,pairs=scMyPairs();if(!pairs.some(function(p){return p.cls===cls&&p.subj===subj})&&!scOfficer()){cls=pairs[0].cls;subj=pairs[0].subj}
  var o={t:'cv',cls:cls,subj:subj,topics:{}};o.topics[tid]={s:v,d:v?todayS():''};
  try{await merge('school/cv_'+cls+'_'+subj,o)}catch(e){fail(e)}
}
/* ---- marks ---- */
function scMarks(){
  var off=scOfficer(),me=scMy(),L=Object.keys(S.sc.as).map(function(k){return S.sc.as[k]}).filter(function(a){return off||a.teacher===me}).sort(function(a,b){return String(b.date||'').localeCompare(String(a.date||''))});
  var rows=L.map(function(a){var mk=S.pu.mk['mk_'+a.id],vals=mk?Object.keys(mk.marks||{}).map(function(k){return mk.marks[k]}).filter(function(v){return typeof v==='number'}):[],mean=vals.length?vals.reduce(function(s,v){return s+v},0)/vals.length:null;
    return '<tr><td>'+esc(a.name)+'<small>'+esc(a.date||'')+(a.term?' · '+esc(a.term):'')+(a.pub?' · released':'')+'</small></td><td>'+esc(scName(S.sc.cl,a.cls))+'</td><td>'+esc(scName(S.sc.su,a.subj))+'</td><td>'+esc(scName(S.staff,a.teacher))+'</td><td class="num">'+a.max+'</td><td class="num">'+vals.length+'</td><td class="num">'+(mean==null?'':(mean*100/a.max).toFixed(1)+'%')+'</td><td style="text-align:right;white-space:nowrap"><button class="btn sm primary" data-act="scMarkEnter" data-id="'+esc(a.id)+'">Enter marks</button><button class="btn sm" data-act="scAsEdit" data-id="'+esc(a.id)+'">Edit</button></td></tr>'}).join('');
  return '<div class="card"><h2>Assessments<small>tests, exams and assignments</small></h2><div class="actions"><button class="btn primary" data-act="scAsNew">New assessment</button></div>'+(L.length?tbl(['Assessment','Class','Subject','Teacher','#Out of','#Marks entered','#Class mean',''],[rows]):'<p class="sub">No assessments yet. Press New assessment, then enter the marks for the class.</p>')+'</div>';
}
function scAsDlg(id){
  var a=id?S.sc.as[id]:null,pairs=scMyPairs(),C=scCfg();
  if(!pairs.length&&!scOfficer()){toast('You have no lessons on the timetable yet.');return}
  var clsOpts=scOfficer()?scClasses():pairs.map(function(p){return S.sc.cl[p.cls]}).filter(function(x,i,a2){return x&&a2.indexOf(x)===i});
  var allPairs=scOfficer()?scClasses().reduce(function(o,c){scSubjects().forEach(function(s){o.push({cls:c.id,subj:s.id})});return o},[]):pairs;
  openModal(a?'Edit assessment':'New assessment','<div class="formgrid"><label class="f">Class<select name="cls" required>'+opts(clsOpts,a?a.cls:'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Subject<select name="subj" required>'+opts(scSubjects().filter(function(s){return allPairs.some(function(p){return p.subj===s.id})}),a?a.subj:'',function(x){return x.id},function(x){return x.name})+'</select></label>'+
   '<label class="f">Name<input name="name" required maxlength="60" value="'+esc(a?a.name:'')+'" placeholder="CAT 1, Mid-term, End of term"></label><label class="f">Date<input name="date" type="date" required value="'+esc(a?a.date:todayS())+'"></label><label class="f">Out of<input name="max" type="number" min="1" max="1000" required value="'+esc(a?a.max:100)+'"></label><label class="f">Term<select name="term"><option value="">None</option>'+opts(C.terms,a?a.term:(scTerm(todayS())||{}).name||'',function(x){return x.name},function(x){return x.name})+'</select></label></div><label class="chk"><input type="checkbox" name="pub"'+(a&&a.pub?' checked':'')+'> Release to students and parents on the portal</label>'+(a?'<div class="actions"><button type="button" class="btn warn" data-act="scAsDel" data-id="'+esc(a.id)+'">Delete assessment</button></div>':''),
   async function(fd){
     var cls=fd.get('cls'),subj=fd.get('subj');if(!scOfficer()&&!allPairs.some(function(p){return p.cls===cls&&p.subj===subj})){toast('You do not teach that subject in that class.');return}
     var d=Object.assign({},a||{},{t:'as',pub:!!fd.get('pub'),cls:cls,subj:subj,name:String(fd.get('name')).trim(),date:fd.get('date'),max:+fd.get('max')||100,term:fd.get('term')||'',teacher:a?a.teacher:(scMy()||(ttList().filter(function(t){return t.cls===cls&&t.subj===subj})[0]||{}).teacher||'')});delete d.id;
     try{await put('school/'+(a?a.id:'as_'+uid()),d);closeModal();toast('Saved.')}catch(e){fail(e)}
   },{ok:'Save'});
}
function scMarkDlg(id){
  var a=S.sc.as[id];if(!a)return;var st=scStudents(a.cls),mk=S.pu.mk['mk_'+id]||{marks:{}};
  if(!st.length){toast('This class has no students yet.');return}
  var rows=st.map(function(s){var v=mk.marks[s.id];return '<tr><td>'+esc(s.name)+'<small>'+esc(s.adm||'')+'</small></td><td><input name="k_'+esc(s.id)+'" inputmode="decimal" value="'+esc(v==null?'':v)+'" placeholder="abs" style="width:90px"></td></tr>'}).join('');
  openModal('Marks: '+a.name,'<p class="sub">'+esc(scName(S.sc.cl,a.cls))+' · '+esc(scName(S.sc.su,a.subj))+' · out of '+a.max+'. Leave blank or type <b>abs</b> for a student who was absent.</p><div style="max-height:55vh;overflow:auto"><table><thead><tr><th>Student</th><th>Mark</th></tr></thead><tbody>'+rows+'</tbody></table></div>',
   async function(fd){
     var marks={};
     for(var i=0;i<st.length;i++){var raw=String(fd.get('k_'+st[i].id)||'').trim();if(!raw)continue;if(/^abs/i.test(raw)){marks[st[i].id]='abs';continue}var n=Number(raw);if(!isFinite(n)||n<0||n>a.max){toast(st[i].name+': the mark must be between 0 and '+a.max+'.');return}marks[st[i].id]=n}
     try{await put('pupils/mk_'+id,{t:'mk',as:id,cls:a.cls,marks:marks});closeModal();toast('Marks saved.')}catch(e){fail(e)}
   },{ok:'Save marks',wide:true});
}
/* ---- timetable ---- */
function scTt(){
  var off=scOfficer(),me=scMy(),mode=ui.scTtMode||(off?'cls':'tch'),h='';
  var cls=ui.scTtCls&&S.sc.cl[ui.scTtCls]?ui.scTtCls:(scClasses()[0]||{}).id,tch=ui.scTtTch||me||'';
  var teachers=scStaff().filter(function(s){return ttList().some(function(t){return t.teacher===s.id})||s.id===me});
  h+='<div class="filters"><select data-bind="scTtMode" aria-label="View">'+opts([['cls','By class'],['tch','By teacher']],mode,function(x){return x[0]},function(x){return x[1]})+'</select>'+(mode==='cls'?'<select data-bind="scTtCls" aria-label="Class">'+opts(scClasses(),cls,function(x){return x.id},function(x){return x.name})+'</select>':'<select data-bind="scTtTch" aria-label="Teacher">'+opts(teachers,tch,function(x){return x.id},function(x){return x.name})+'</select>')+'</div>';
  if(mode==='cls'&&!cls)return h+'<div class="card empty"><p>No classes yet.</p></div>';
  var per=scPeriods(),head2='<tr><th></th>'+[1,2,3,4,5].map(function(d){return '<th>'+SC_DAYS[d]+'</th>'}).join('')+'</tr>';
  var body=per.map(function(p){return '<tr><th style="text-align:left;white-space:nowrap">'+esc(p.name)+'<small style="display:block;font-weight:400">'+esc(p.from+(p.to?'-'+p.to:''))+'</small></th>'+[1,2,3,4,5].map(function(d){
    var t=ttList().filter(function(x){return +x.dow===d&&+x.period===p.n&&(mode==='cls'?x.cls===cls:x.teacher===tch)})[0];
    var txt=t?'<b>'+esc(scName(S.sc.su,t.subj))+'</b><small style="display:block">'+esc(mode==='cls'?scName(S.staff,t.teacher):scName(S.sc.cl,t.cls))+'</small>':(off&&mode==='cls'?'<span class="sub">+</span>':'');
    return '<td style="text-align:center;min-width:110px;'+(t?'background:#eef2fb':'')+'">'+(off&&mode==='cls'?'<button class="btn sm" style="width:100%;background:transparent;border:0" data-act="scSlot" data-cls="'+esc(cls)+'" data-d="'+d+'" data-p="'+p.n+'">'+(txt||'')+'</button>':txt)+'</td>'}).join('')+'</tr>'}).join('');
  return h+'<div class="card"><h2>'+(mode==='cls'?esc(scName(S.sc.cl,cls)):esc(scName(S.staff,tch)))+'<small>weekly timetable'+(off&&mode==='cls'?' · press a box to set or change a lesson':'')+'</small></h2><div class="tw"><table><thead>'+head2+'</thead><tbody>'+body+'</tbody></table></div></div>';
}
function scSlotDlg(cls,d,p){
  var t=scTtAt(cls,+d,+p),tch=scStaff();
  openModal((t?'Change':'Set')+' lesson','<p><b>'+esc(scName(S.sc.cl,cls))+'</b> · '+esc(SC_DAYS[+d])+' · '+esc(scPeriod(+p).name)+'</p><label class="f">Subject<select name="subj" required>'+opts(scSubjects(),t?t.subj:'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Teacher<select name="teacher" required>'+opts(tch,t?t.teacher:'',function(x){return x.id},function(x){return x.name})+'</select></label>'+(t?'<div class="actions"><button type="button" class="btn warn" data-act="scSlotDel" data-id="'+esc(t.id)+'">Remove this lesson</button></div>':''),
   async function(fd){
     var tc=fd.get('teacher'),clash=ttList().filter(function(x){return x.id!==(t&&t.id)&&+x.dow===+d&&+x.period===+p&&x.teacher===tc})[0];
     if(clash){toast(scName(S.staff,tc)+' already teaches '+scName(S.sc.cl,clash.cls)+' at this time.');return}
     try{await put('school/'+(t?t.id:'tt_'+uid()),{t:'tt',cls:cls,subj:fd.get('subj'),teacher:tc,dow:+d,period:+p});closeModal();toast('Saved.')}catch(e){fail(e)}
   },{ok:'Save'});
}
/* ---- overview (academic head) ---- */
function scOverview(){
  var day=scDate(),dow=scDow(day),h=scDateBar(),now=Date.now();
  if(dow<1||dow>5)return h+'<div class="card empty"><p>No lessons on a weekend.</p></div>';
  var slots=ttList().filter(function(t){return +t.dow===dow}),c={held:0,late:0,missed:0,none:0},bad=[];
  slots.forEach(function(t){var ls=scLs(day,t.cls,t.period);if(ls){c[ls.status]++;if(ls.status!=='held')bad.push({t:t,ls:ls})}else{c.none++;var per=scPeriod(+t.period);if(day<todayS()||(per.to&&per.to<(hmOf(now))))bad.push({t:t,ls:null});}});
  var cls=scClasses(),regs=cls.filter(function(x){return scRl(day,x.id,0)}).length,abs=0,tot=0;
  cls.forEach(function(x){var r=scRl(day,x.id,0);if(r){var k=scCount(r.marks);abs+=k.a;tot+=k.n}});
  var rows=bad.sort(function(a,b){return a.t.period-b.t.period}).map(function(x){var per=scPeriod(+x.t.period);return '<tr><td>'+esc(per.name)+'<small>'+esc(per.from)+'</small></td><td>'+esc(scName(S.sc.cl,x.t.cls))+'</td><td>'+esc(scName(S.sc.su,x.t.subj))+'</td><td>'+esc(scName(S.staff,x.t.teacher))+'</td><td><span class="pill '+(x.ls?(x.ls.status==='late'?'warn':'bad'):'bad')+'"><i></i>'+(x.ls?(x.ls.status==='late'?'Late':'Missed'):'Not reported')+'</span>'+(x.ls&&x.ls.reason?'<small>'+esc(x.ls.reason)+'</small>':'')+'</td></tr>'}).join('');
  var regRows=cls.filter(function(x){return !scRl(day,x.id,0)}).map(function(x){return '<tr><td>'+esc(x.name)+'</td><td>'+esc(scName(S.staff,x.teacher)||'No class teacher')+'</td></tr>'}).join('');
  return h+'<div class="stats">'+stat('Lessons on the timetable',slots.length,'')+stat('Held',c.held+c.late,c.late?c.late+' late':'')+stat('Missed',c.missed,'')+stat('Not yet reported',c.none,'')+stat('Registers taken',regs+' of '+cls.length,abs?abs+' absent of '+tot:'')+'</div>'+
   '<div class="card"><h2>Lessons to follow up<small>missed, late, or not reported</small></h2>'+(rows?tbl(['Period','Class','Subject','Teacher','Status'],[rows]):'<p class="sub">Nothing to follow up.</p>')+'</div>'+
   (regRows?'<div class="card"><h2>Registers not taken</h2>'+tbl(['Class','Class teacher'],[regRows])+'</div>':'');
}
/* ---- classes and students ---- */
function scClsTab(){
  var cls=scClasses(),sel=ui.scCls&&S.sc.cl[ui.scCls]?ui.scCls:'',n={};scStudents('',true).forEach(function(s){n[s.cls]=(n[s.cls]||0)+1});
  var rows=cls.map(function(c){return '<tr><td><b>'+esc(c.name)+'</b><small>'+esc(c.level||'')+'</small></td><td class="mono">'+esc(c.code||'')+'</td><td>'+esc(scName(S.staff,c.teacher)||'')+'</td><td class="num">'+(n[c.id]||0)+'</td><td style="text-align:right"><button class="btn sm" data-act="scClsEdit" data-id="'+esc(c.id)+'">Edit</button></td></tr>'}).join('');
  var st=scStudents(sel,true),srows=st.map(function(s){return '<tr><td>'+esc(s.adm||'')+'</td><td>'+esc(s.name)+'</td><td>'+esc(scName(S.sc.cl,s.cls))+'</td><td>'+esc(s.yr||'')+'</td><td>'+esc(s.gender||'')+'</td><td>'+esc(s.guardian||'')+'<small>'+esc(s.phone||'')+'</small></td><td>'+esc(scActNames(s).join(', '))+(s.active===false?' <span class="pill off"><i></i>Left</span>':'')+'</td><td style="text-align:right"><button class="btn sm" data-act="scStEdit" data-id="'+esc(s.id)+'">Edit</button></td></tr>'}).join('');
  return '<div class="card"><h2>Classes<small>'+cls.length+'</small></h2><div class="actions"><button class="btn primary" data-act="scClsNew">Add class</button>'+(hasMod('admissions')?'<span class="sub">Students are admitted, promoted and exited under Admissions.</span>':'<button class="btn" data-act="scPromote">Promote or move students</button>')+'</div>'+(cls.length?tbl(['Class','Stream code','Class teacher','#Students',''],[rows]):'<p class="sub">No classes yet. Add them, for example Grade 4 East, Form 1 North.</p>')+'</div>'+
   '<div class="card"><h2>Students<small>'+st.length+'</small></h2><div class="filters"><select data-bind="scCls" aria-label="Class"><option value="">All classes</option>'+opts(cls,sel,function(x){return x.id},function(x){return x.name})+'</select>'+(hasMod('admissions')?'':'<button class="btn primary" data-act="scStNew">Add student</button><button class="btn" data-act="scStImport">Add many students</button>')+'</div>'+(st.length?tbl(['Adm no','Name','Class','Admitted','Gender','Guardian','Clubs and games',''],[srows]):'<p class="sub">No students to show.</p>')+'</div>';
}
function scClsDlg(id){
  var c=id?S.sc.cl[id]:null;
  openModal(c?'Edit class':'Add class','<label class="f">Class name<input name="name" required maxlength="40" value="'+esc(c?c.name:'')+'" placeholder="Grade 4 East"></label><label class="f">Level<small>Classes at the same level share one syllabus. Example: Grade 4</small><input name="level" maxlength="40" value="'+esc(c?c.level||'':'')+'"></label><label class="f">Class teacher<select name="teacher"><option value="">None yet</option>'+opts(scStaff(),c?c.teacher:'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Stream code<small>Students and parents type this with the admission number to open the portal. Leave blank to make one.</small><input name="code" maxlength="12" autocapitalize="characters" value="'+esc(c&&c.code||'')+'"></label>'+(c?'<div class="actions"><button type="button" class="btn warn" data-act="scClsDel" data-id="'+esc(c.id)+'">Delete class</button></div>':''),
   async function(fd){
     var nm=String(fd.get('name')).trim();if(scClasses().some(function(x){return x.id!==(c&&c.id)&&x.name.toLowerCase()===nm.toLowerCase()})){toast('A class with that name already exists.');return}
     var cd=String(fd.get('code')||'').trim().toUpperCase();if(cd&&!/^[A-Z0-9]{3,12}$/.test(cd)){toast('The stream code is 3 to 12 letters or digits, no spaces.');return}
     if(!cd){var ch='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',tries=0;do{cd=(nm.replace(/[^A-Za-z0-9]/g,'').slice(0,3).toUpperCase()+'XXX').slice(0,3);for(var q=0;q<3;q++)cd+=ch[Math.floor(Math.random()*ch.length)];tries++}while(scClasses().some(function(x){return String(x.code||'').toUpperCase()===cd})&&tries<20)}
     if(scClasses().some(function(x){return x.id!==(c&&c.id)&&String(x.code||'').toUpperCase()===cd})){toast('Another stream already uses the code '+cd+'.');return}
     try{await put('school/'+(c?c.id:'cl_'+uid()),{t:'cl',name:nm,level:String(fd.get('level')||'').trim(),teacher:fd.get('teacher')||'',code:cd});closeModal();toast('Saved.')}catch(e){fail(e)}
   },{ok:'Save'});
}
function scStDlg(id){
  var s=id?S.pu.st[id]:null;
  openModal(s?'Edit student':'Add student','<div class="formgrid"><label class="f">Full name<input name="name" required maxlength="80" value="'+esc(s?s.name:'')+'"></label><label class="f">Admission number<input name="adm" required maxlength="20" value="'+esc(s?s.adm:scNextAdm())+'"></label><label class="f">Class<select name="cls" required>'+opts(scClasses(),s?s.cls:ui.scCls||'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Day or boarding<select name="boarding"><option value="day"'+(s&&s.boarding===true?'':' selected')+'>Day scholar</option><option value="boarding"'+(s&&s.boarding===true?' selected':'')+'>Boarder</option></select></label><label class="f">Gender<select name="gender"><option value="">–</option>'+opts(['Female','Male'],s?s.gender||'':'')+'</select></label><label class="f">Parent or guardian<input name="guardian" maxlength="80" value="'+esc(s?s.guardian||'':'')+'"></label><label class="f">Phone<input name="phone" maxlength="30" value="'+esc(s?s.phone||'':'')+'"></label><label class="f">Year of admission<input name="yr" type="number" min="1950" max="2100" value="'+esc(s?s.yr||'':new Date().getFullYear())+'"></label><label class="f">Date of birth<input name="dob" type="date" value="'+esc(s?s.dob||'':'')+'"></label><label class="f">UPI or NEMIS number<input name="upi" maxlength="30" value="'+esc(s?s.upi||'':'')+'"></label></div>'+scActBoxes(s)+'<label class="f">Awards and achievements<small>Anything else to show on the report card</small><input name="awards" maxlength="200" value="'+esc(s?s.awards||'':'')+'"></label><label class="chk"><input type="checkbox" name="active"'+(!s||s.active!==false?' checked':'')+'> Still at the school</label>',
   async function(fd){
     var adm=String(fd.get('adm')).trim();if(scStudents('',true).some(function(x){return x.id!==(s&&s.id)&&String(x.adm).toLowerCase()===adm.toLowerCase()})){toast('Another student already has admission number '+adm+'.');return}
     try{await put('pupils/'+(s?s.id:'st_'+uid()),Object.assign({},s||{},{t:'st',name:String(fd.get('name')).trim(),adm:adm,cls:fd.get('cls'),gender:fd.get('gender')||'',boarding:fd.get('boarding')==='boarding',guardian:String(fd.get('guardian')||'').trim(),phone:String(fd.get('phone')||'').trim(),yr:+fd.get('yr')||'',dob:fd.get('dob')||'',upi:String(fd.get('upi')||'').trim(),awards:String(fd.get('awards')||'').trim(),acts:[].slice.call(document.querySelectorAll('#dlgForm [name=act]:checked')).map(function(x){return x.value}),active:!!fd.get('active')}));closeModal();toast('Saved.')}catch(e){fail(e)}
   },{ok:'Save',wide:true});
}
function scImportDlg(){
  if(!scClasses().length){toast('Add a class first.');return}
  openModal('Add many students','<label class="f">Class<select name="cls" required>'+opts(scClasses(),ui.scCls||'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Students<small>One per line: Name, Gender, Guardian, Phone. Only the name is required. Admission numbers are given in order.</small><textarea name="list" rows="9" required placeholder="Amina Otieno, Female, Mary Otieno, 0712 000 000"></textarea></label>',
   async function(fd){
     var L=String(fd.get('list')||'').split('\n').map(function(x){return x.trim()}).filter(Boolean),items=[],cls=fd.get('cls');
     L.forEach(function(x,i){var q=x.split(',').map(function(y){return y.trim()});items.push(['pupils/st_'+uid()+i,{t:'st',name:q[0],adm:scNextAdm(i),cls:cls,gender:/^f/i.test(q[1]||'')?'Female':/^m/i.test(q[1]||'')?'Male':'',guardian:q[2]||'',phone:q[3]||'',yr:new Date().getFullYear(),acts:[],active:true}])});
     if(!items.length){toast('Type at least one name.');return}
     try{await writeAll(items);auditLog('Students added',items.length+' in '+scName(S.sc.cl,cls));closeModal();toast(items.length+' student(s) added.')}catch(e){fail(e)}
   },{ok:'Add students',wide:true});
}
function scSubTab(){
  var L=scSubjects(),used={};ttList().forEach(function(t){used[t.subj]=(used[t.subj]||0)+1});
  var rows=L.map(function(s){return '<tr><td>'+esc(s.name)+'</td><td class="num">'+(used[s.id]||0)+'</td><td style="text-align:right"><button class="btn sm" data-act="scSubEdit" data-id="'+esc(s.id)+'">Edit</button></td></tr>'}).join('');
  return '<div class="card"><h2>Subjects<small>'+L.length+'</small></h2><div class="actions"><button class="btn primary" data-act="scSubNew">Add subjects</button></div>'+(L.length?tbl(['Subject','#Lessons a week',''],[rows]):'<p class="sub">No subjects yet.</p>')+'</div>';
}
function scSubDlg(id){
  var s=id?S.sc.su[id]:null;
  openModal(s?'Edit subject':'Add subjects',s?'<label class="f">Subject name<input name="name" required maxlength="40" value="'+esc(s.name)+'"></label><div class="actions"><button type="button" class="btn warn" data-act="scSubDel" data-id="'+esc(s.id)+'">Delete subject</button></div>':'<label class="f">Subjects<small>One per line</small><textarea name="list" rows="8" required placeholder="Mathematics\nEnglish\nKiswahili"></textarea></label>',
   async function(fd){
     var names=s?[String(fd.get('name')).trim()]:String(fd.get('list')||'').split('\n').map(function(x){return x.trim()}).filter(Boolean),have=scSubjects().filter(function(x){return !s||x.id!==s.id}).map(function(x){return x.name.toLowerCase()}),items=[];
     for(var i=0;i<names.length;i++){if(have.indexOf(names[i].toLowerCase())>-1){toast(names[i]+' already exists.');return}have.push(names[i].toLowerCase());items.push(['school/'+(s?s.id:'su_'+uid()+i),{t:'su',name:names[i]}])}
     try{await writeAll(items);closeModal();toast('Saved.')}catch(e){fail(e)}
   },{ok:'Save'});
}
/* ---- setup ---- */
function scSetTab(){
  var C=scCfg(),depts=Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}),stf=scStaff();
  var chk=function(v,on,lab){return '<label class="chk"><input type="checkbox" name="depts" value="'+esc(v)+'"'+(on?' checked':'')+'> '+esc(lab)+'</label>'};
  return '<form class="card" id="scCfgForm"><h2>School setup</h2><p class="sub">Everyone in a chosen department, and anyone on the timetable, can use the teacher pages. Academic heads manage classes, students and the timetable and see every teacher\'s work.</p>'+
   '<div class="grid2"><div><b>Teaching departments</b><div style="max-height:160px;overflow:auto;margin:6px 0">'+depts.map(function(d){return chk(d.id,C.depts.indexOf(d.id)>-1,d.name)}).join('')+'</div></div><div><b>Other teachers</b><select name="extra" multiple size="6" style="width:100%">'+opts(stf,C.extra,function(s){return s.id},function(s){return s.name})+'</select></div><div><b>Academic heads</b><select name="heads" multiple size="6" style="width:100%">'+opts(stf,C.heads,function(s){return s.id},function(s){return s.name})+'</select><small>Administrators and HR are heads already.</small></div></div>'+
   '<div class="grid2"><div><b>Departments hidden from Academics</b><small style="display:block">Staff in these departments (kitchen, security...) are not listed as teachers. Tick <i>is a teacher</i> on an employee to include one anyway.</small><div style="max-height:130px;overflow:auto;margin:6px 0">'+depts.map(function(d){return '<label class="chk"><input type="checkbox" name="hide" value="'+esc(d.id)+'"'+(C.hide.indexOf(d.id)>-1?' checked':'')+'> '+esc(d.name)+'</label>'}).join('')+'</div></div><div><label class="f">Clubs, games and awards<small>One per line: name | Club, Game, Award or Society. Several can be ticked for each student.</small><textarea name="acts" rows="6">'+esc(C.acts.map(function(x){return x.name+' | '+x.kind}).join('\n'))+'</textarea></label></div></div>'+
   '<div class="formgrid"><label class="f">Principal\'s name<small>Printed on report cards</small><input name="principal" maxlength="60" value="'+esc(C.principal)+'"></label><label class="f">Student and parent portal<select name="portal">'+opts([['on','On'],['off','Off']],C.portal,function(x){return x[0]},function(x){return x[1]})+'</select></label></div>'+
   '<p class="sub">Portal address to give parents: <b class="mono">'+esc(scPortalUrl())+'</b>. They type the admission number and the stream code.</p>'+
   '<div class="formgrid"><label class="f">Admission number prefix<input name="adm" maxlength="6" value="'+esc(C.adm)+'"></label><label class="f">Pass mark (%)<input name="pass" type="number" min="1" max="100" value="'+C.pass+'"></label><label class="f">Attendance watch level (%)<small>Students below this are flagged</small><input name="watch" type="number" min="1" max="100" value="'+C.watch+'"></label></div>'+
   '<label class="f">Lesson periods<small>One per line: number | start | end | name</small><textarea name="periods" rows="8">'+esc(C.periods.slice().sort(function(a,b){return a.n-b.n}).map(function(p){return p.n+' | '+p.from+' | '+p.to+' | '+p.name}).join('\n'))+'</textarea></label>'+
   '<label class="f">Terms<small>One per line: name | first day | last day (YYYY-MM-DD)</small><textarea name="terms" rows="4">'+esc(C.terms.map(function(t){return t.name+' | '+t.from+' | '+t.to}).join('\n'))+'</textarea></label>'+
   '<label class="f">Holidays and days with no lessons<small>One date per line, YYYY-MM-DD. Reports ignore these days.</small><textarea name="holidays" rows="3">'+esc(C.holidays.join('\n'))+'</textarea></label>'+
   '<label class="f">Grading<small>One per line: lowest % | grade | remark</small><textarea name="grading" rows="5">'+esc(C.grading.map(function(g){return g.min+' | '+g.g+' | '+g.r}).join('\n'))+'</textarea></label><div class="actions"><button class="btn primary" type="submit">Save setup</button></div></form>';
}
async function scSaveCfg(fd,f){
  var ms=function(n){return [].slice.call(f.elements[n].selectedOptions).map(function(o){return o.value})},ln=function(n){return String(fd.get(n)||'').split('\n').map(function(x){return x.trim()}).filter(Boolean)},bad='';
  var periods=ln('periods').map(function(l){var q=l.split('|').map(function(x){return x.trim()});if(!(+q[0]>0)||!/^\d\d?:\d\d$/.test(q[1]||'')){bad='Periods: '+l;return null}return {n:+q[0],from:q[1],to:q[2]||'',name:q[3]||'Lesson '+q[0]}}).filter(Boolean);
  var terms=ln('terms').map(function(l){var q=l.split('|').map(function(x){return x.trim()});if(!q[0]||!/^\d{4}-\d\d-\d\d$/.test(q[1]||'')||!/^\d{4}-\d\d-\d\d$/.test(q[2]||'')||q[1]>q[2]){bad='Terms: '+l;return null}return {name:q[0],from:q[1],to:q[2]}}).filter(Boolean);
  var hol=ln('holidays').filter(function(x){if(!/^\d{4}-\d\d-\d\d$/.test(x)){bad='Holiday: '+x;return false}return true});
  var grading=ln('grading').map(function(l){var q=l.split('|').map(function(x){return x.trim()});if(!isFinite(+q[0])||!q[1]){bad='Grading: '+l;return null}return {min:+q[0],g:q[1],r:q[2]||''}}).filter(Boolean);
  if(bad){toast('Check this line: '+bad);return}
  var acts=ln('acts').map(function(l,i){var q=l.split('|').map(function(x){return x.trim()});var old=scCfg().acts.filter(function(a){return a.name.toLowerCase()===q[0].toLowerCase()})[0];return {id:old?old.id:'a'+uid()+i,name:q[0],kind:/^(game|award|society)/i.test(q[1]||'')?q[1][0].toUpperCase()+q[1].slice(1).toLowerCase():'Club'}}).filter(function(a){return a.name});
  var o={t:'cfg',hide:[].slice.call(f.querySelectorAll('[name=hide]:checked')).map(function(x){return x.value}),acts:acts,principal:String(fd.get('principal')||'').trim(),portal:fd.get('portal')==='off'?'off':'on',rel:scCfg().rel,depts:[].slice.call(f.querySelectorAll('[name=depts]:checked')).map(function(x){return x.value}),extra:ms('extra'),heads:ms('heads'),adm:cleanPfx(fd.get('adm'),'ADM'),pass:+fd.get('pass')||50,watch:+fd.get('watch')||85,periods:periods,terms:terms,holidays:hol,grading:grading};
  try{await put('school/cfg',o);auditLog('School setup changed',o.depts.length+' department(s), '+o.heads.length+' head(s)');toast('School setup saved.')}catch(e){fail(e)}
}

/* ---------- reports ---------- */
var SC_REPS=[
 {id:'sc_ls',name:'School: lesson reports',min:2,sc:1,f:'range cls tch'},
 {id:'sc_lsum',name:'School: lesson attendance by teacher',min:2,sc:1,f:'range tch'},
 {id:'sc_unrep',name:'School: lessons not reported',min:2,sc:1,f:'range cls tch'},
 {id:'sc_syl',name:'School: syllabus coverage',min:2,sc:1,f:'cls'},
 {id:'sc_syld',name:'School: syllabus coverage by topic',min:2,sc:1,f:'cls'},
 {id:'sc_tt',name:'School: timetable',min:2,sc:1,f:'cls tch'},
 {id:'sc_roll',name:'School: class roll call and attendance',min:2,sc:1,f:'range cls'},
 {id:'sc_stud',name:'School: student attendance',min:2,sc:1,f:'range cls'},
 {id:'sc_perf',name:'School: assessment performance',min:2,sc:1,f:'range cls tch'},
 {id:'sc_rank',name:'School: class performance and ranking',min:2,sc:1,f:'range cls'},
 {id:'sc_reg',name:'School: student register',min:2,sc:1,f:'cls'}];
var scRepOk=function(r){return !r.sc||(hasMod('school')&&scOfficer())};
function scRepCtl(f){
  var h='';
  if(f.indexOf('cls')>-1)h+='<select data-bind="scRepCls" aria-label="Class"><option value="">All classes</option>'+opts(scClasses(),ui.scRepCls||'',function(x){return x.id},function(x){return x.name})+'</select>';
  if(f.indexOf('trm')>-1)h+='<select data-bind="scRepTerm" aria-label="Term"><option value="">All terms</option>'+opts(scTerms(),ui.scRepTerm||'',function(x){return x},function(x){return x})+'</select>';
  if(f.indexOf('tch')>-1)h+='<select data-bind="scRepTch" aria-label="Teacher"><option value="">All teachers</option>'+opts(scStaff().filter(function(s){return ttList().some(function(t){return t.teacher===s.id})}),ui.scRepTch||'',function(x){return x.id},function(x){return x.name})+'</select>';
  return h;
}
function scDays(from,to){var o=[],t=todayS();for(var d=from;d<=to&&d<=t;d=addD(d,1))if(scDayOk(d))o.push(d);return o}
function scRep(id){
  scLoad(ui.repFrom);var r2=scRep2(id)||scRep3(id);if(r2)return r2;var from=ui.repFrom,to=ui.repTo,cls=ui.scRepCls||'',tch=ui.scRepTch||'',C=scCfg(),now=hmOf(Date.now()),today=todayS();
  var nm=function(m,i,k){return scName(m,i,k)};
  var sl=function(t){return (!cls||t.cls===cls)&&(!tch||t.teacher===tch)};
  var lsDocs=Object.keys(S.rl).map(function(k){return S.rl[k]}).filter(function(x){return x.t==='ls'&&x.day>=from&&x.day<=to&&(!cls||x.cls===cls)&&(!tch||x.teacher===tch)}).sort(function(a,b){return a.day<b.day?-1:a.day>b.day?1:a.p-b.p});
  var rlDocs=Object.keys(S.rl).map(function(k){return S.rl[k]}).filter(function(x){return x.t==='rl'&&x.day>=from&&x.day<=to&&(!cls||x.cls===cls)}).sort(function(a,b){return a.day<b.day?-1:a.day>b.day?1:a.cls<b.cls?-1:a.p-b.p});
  var due=function(){var o=[];scDays(from,to).forEach(function(d){var dw=scDow(d);ttList().filter(function(t){return +t.dow===dw&&sl(t)}).forEach(function(t){var per=scPeriod(+t.period);if(d===today&&(!per.to||per.to>now))return;o.push({d:d,t:t,ls:S.rl['ls_'+d+'_'+t.cls+'_'+t.period]})})});return o};
  if(id==='sc_reg')return {cols:['Admission no','Name','Class','Gender','Day or boarding','Guardian','Phone','Status'],rows:scStudents(cls,true).map(function(s){return [s.adm||'',s.name,nm(S.sc.cl,s.cls),s.gender||'',s.boarding===true?'Boarder':'Day',s.guardian||'',s.phone||'',s.active===false?'Left':'At school']})};
  if(id==='sc_ls')return {cols:['Date','Period','Class','Subject','Teacher','Status','Reason','Topic','Notes'],rows:lsDocs.map(function(x){return [x.day,scPeriod(x.p).name+' '+scPeriod(x.p).from,nm(S.sc.cl,x.cls),nm(S.sc.su,x.subj),nm(S.staff,x.teacher),({held:'Held',late:'Held late',missed:'Not held'})[x.status]||x.status,x.reason||'',(S.sc.sy[x.topic]||{}).title||'',x.note||'']})};
  if(id==='sc_unrep')return {cols:['Date','Period','Class','Subject','Teacher'],rows:due().filter(function(x){return !x.ls}).map(function(x){var p=scPeriod(+x.t.period);return [x.d,p.name+' '+p.from,nm(S.sc.cl,x.t.cls),nm(S.sc.su,x.t.subj),nm(S.staff,x.t.teacher)]})};
  if(id==='sc_lsum'){
    var by={};due().forEach(function(x){var o=by[x.t.teacher]||(by[x.t.teacher]={s:0,h:0,l:0,m:0,n:0});o.s++;if(!x.ls)o.n++;else if(x.ls.status==='held')o.h++;else if(x.ls.status==='late')o.l++;else o.m++});
    return {cols:['Teacher','#Lessons due','#Held on time','#Held late','#Not held','#Not reported','#Delivered %'],rows:Object.keys(by).map(function(k){var o=by[k];return [nm(S.staff,k),o.s,o.h,o.l,o.m,o.n,o.s?Math.round((o.h+o.l)*100/o.s):0]}).sort(function(a,b){return String(a[0]).localeCompare(b[0])})};
  }
  if(id==='sc_tt')return {cols:['Day','Period','Time','Class','Subject','Teacher'],rows:ttList().filter(sl).sort(function(a,b){return a.dow-b.dow||a.period-b.period}).map(function(t){var p=scPeriod(+t.period);return [SC_DAYS[t.dow],p.name,p.from+'-'+p.to,nm(S.sc.cl,t.cls),nm(S.sc.su,t.subj),nm(S.staff,t.teacher)]})};
  if(id==='sc_syl'||id==='sc_syld'){
    var det=[],sum=[],seen={};
    ttList().filter(function(t){return !cls||t.cls===cls}).forEach(function(t){var k=t.cls+'|'+t.subj;if(seen[k])return;seen[k]=1;var c=S.sc.cl[t.cls]||{},lvl=scLevel(c),cv=(S.sc.cv['cv_'+t.cls+'_'+t.subj]||{}).topics||{},tp=Object.keys(S.sc.sy).map(function(z){return S.sc.sy[z]}).filter(function(x){return x.subj===t.subj&&x.level===lvl}).sort(function(a,b){return (a.order||0)-(b.order||0)}),d=0,p=0,last='';
      tp.forEach(function(x){var s=(cv[x.id]||{}).s||'';if(s==='c'){d++;if((cv[x.id].d||'')>last)last=cv[x.id].d}else if(s==='p')p++;det.push([c.name,nm(S.sc.su,t.subj),x.title,s==='c'?'Covered':s==='p'?'In progress':'Not started',(cv[x.id]||{}).d||''])});
      sum.push([c.name,nm(S.sc.su,t.subj),nm(S.staff,t.teacher),tp.length,d,p,tp.length-d-p,tp.length?Math.round(d*100/tp.length):0,last])});
    return id==='sc_syl'?{cols:['Class','Subject','Teacher','#Topics','#Covered','#In progress','#Not started','#Covered %','Last covered'],rows:sum.sort(function(a,b){return String(a[0]+a[1]).localeCompare(b[0]+b[1])})}:{cols:['Class','Subject','Topic','Status','Date'],rows:det};
  }
  if(id==='sc_roll')return {cols:['Date','Class','Roll','#Enrolled','#Present','#Late','#Absent','#Excused','#Attendance %'],rows:rlDocs.map(function(x){var c=scCount(x.marks);return [x.day,nm(S.sc.cl,x.cls),x.p?scPeriod(x.p).name+' · '+nm(S.sc.su,(scTtAt(x.cls,scDow(x.day),x.p)||{}).subj):'Daily register',c.n,c.p,c.l,c.a,c.e,c.n?Math.round((c.p+c.l)*100/c.n):0]})};
  if(id==='sc_stud'){
    var rows=scStudents(cls,true).map(function(s){var o={p:0,l:0,a:0,e:0,n:0};rlDocs.forEach(function(r){if(r.p!==0||r.cls!==s.cls)return;var v=(r.marks||{})[s.id];if(v){o[v]++;o.n++}});var pct=o.n?Math.round((o.p+o.l)*100/o.n):null;return [s.name,s.adm||'',nm(S.sc.cl,s.cls),o.n,o.p,o.l,o.a,o.e,pct==null?'':pct,pct!=null&&pct<C.watch?'Below '+C.watch+'%':'']}).filter(function(r){return r[3]>0});
    return {cols:['Student','Adm no','Class','#Days registered','#Present','#Late','#Absent','#Excused','#Attendance %','Watch'],rows:rows.sort(function(a,b){return (a[8]===''?101:a[8])-(b[8]===''?101:b[8])})};
  }
  var as=Object.keys(S.sc.as).map(function(k){return S.sc.as[k]}).filter(function(a){return (!a.date||(a.date>=from&&a.date<=to))&&(!cls||a.cls===cls)&&(!tch||a.teacher===tch)});
  var stat=function(a){var mk=(S.pu.mk['mk_'+a.id]||{}).marks||{},v=Object.keys(mk).map(function(k){return mk[k]}).filter(function(x){return typeof x==='number'});return {n:v.length,mean:v.length?v.reduce(function(s,x){return s+x},0)/v.length:null,hi:v.length?Math.max.apply(null,v):null,lo:v.length?Math.min.apply(null,v):null,pass:v.length?Math.round(v.filter(function(x){return x*100/a.max>=C.pass}).length*100/v.length):null}};
  if(id==='sc_perf')return {cols:['Date','Class','Subject','Assessment','Term','Teacher','#Out of','#Sat','#Mean','#Mean %','#Highest','#Lowest','#Pass %'],rows:as.sort(function(a,b){return String(a.date).localeCompare(b.date)}).map(function(a){var s=stat(a);return [a.date||'',nm(S.sc.cl,a.cls),nm(S.sc.su,a.subj),a.name,a.term||'',nm(S.staff,a.teacher),a.max,s.n,s.mean==null?'':+s.mean.toFixed(1),s.mean==null?'':+(s.mean*100/a.max).toFixed(1),s.hi==null?'':s.hi,s.lo==null?'':s.lo,s.pass==null?'':s.pass]})};
  if(id==='sc_rank'){
    var cl=cls||(scClasses()[0]||{}).id,subs=[],seen2={};as.filter(function(a){return a.cls===cl}).forEach(function(a){if(!seen2[a.subj]){seen2[a.subj]=1;subs.push(a.subj)}});
    var rows2=scStudents(cl).map(function(s){var cells=[],tot=0,k=0;subs.forEach(function(sj){var p=[];as.filter(function(a){return a.cls===cl&&a.subj===sj}).forEach(function(a){var v=((S.pu.mk['mk_'+a.id]||{}).marks||{})[s.id];if(typeof v==='number')p.push(v*100/a.max)});if(p.length){var m=p.reduce(function(x,y){return x+y},0)/p.length;cells.push(+m.toFixed(1));tot+=m;k++}else cells.push('')});var mean=k?tot/k:null;return {s:s,cells:cells,mean:mean}});
    rows2.sort(function(a,b){return (b.mean==null?-1:b.mean)-(a.mean==null?-1:a.mean)});
    return {cols:['Position','Student','Adm no'].concat(subs.map(function(x){return '#'+nm(S.sc.su,x)+' %'})).concat(['#Mean %','Grade']),rows:rows2.map(function(r,i){return [r.mean==null?'':i+1,r.s.name,r.s.adm||''].concat(r.cells).concat([r.mean==null?'':+r.mean.toFixed(1),r.mean==null?'':scGrade(r.mean)])})};
  }
  return {cols:[],rows:[]};
}

/* ---------- clicks ---------- */
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;if(a.indexOf('sc')!==0)return;
  if(a==='scToday'){ui.scDate=todayS();render()}
  else if(a==='scLesson')scLessonDlg(b.dataset.cls,b.dataset.p);
  else if(a==='scRoll')scRollDlg(b.dataset.cls,b.dataset.p);
  else if(a==='scAllP'){[].slice.call(document.querySelectorAll('#dlgForm select[name^=m_]')).forEach(function(s){s.value='p'})}
  else if(a==='scTopicNew')scTopicDlg(b.dataset.cls,b.dataset.subj);
  else if(a==='scCov')scCover(id,b.dataset.v);
  else if(a==='scTopicDel'){var x=S.sc.sy[id];if(x)openModal('Delete topic','<p>Delete <b>'+esc(x.title)+'</b> from the syllabus?</p>',async function(){try{await del('school/'+id);closeModal()}catch(e){fail(e)}},{ok:'Delete',danger:true})}
  else if(a==='scAsNew')scAsDlg();
  else if(a==='scAsEdit')scAsDlg(id);
  else if(a==='scAsDel'){var as=S.sc.as[id];if(as)openModal('Delete assessment','<p>Delete <b>'+esc(as.name)+'</b> and its marks?</p>',async function(){try{await del('pupils/mk_'+id).catch(function(){});await del('school/'+id);closeModal()}catch(e){fail(e)}},{ok:'Delete',danger:true})}
  else if(a==='scMarkEnter')scMarkDlg(id);
  else if(a==='scSlot')scSlotDlg(b.dataset.cls,b.dataset.d,b.dataset.p);
  else if(a==='scSlotDel'){(async function(){try{await del('school/'+id);closeModal();toast('Removed.')}catch(e){fail(e)}})()}
  else if(a==='scClsNew')scClsDlg();
  else if(a==='scClsEdit')scClsDlg(id);
  else if(a==='scClsDel'){var c=S.sc.cl[id];if(!c)return;if(scStudents(id,true).length||ttList().some(function(t){return t.cls===id})){toast('Move the students and remove the lessons first.');return}(async function(){try{await del('school/'+id);closeModal()}catch(e){fail(e)}})()}
  else if(a==='scStNew')scStDlg();
  else if(a==='scStEdit')scStDlg(id);
  else if(a==='scStImport')scImportDlg();
  else if(a==='scSubNew')scSubDlg();
  else if(a==='scSubEdit')scSubDlg(id);
  else if(a==='scSubDel'){if(ttList().some(function(t){return t.subj===id})){toast('This subject is on the timetable. Remove those lessons first.');return}(async function(){try{await del('school/'+id);closeModal()}catch(e){fail(e)}})()}
  else if(a==='scReports'){ui.view='reports';ui.rep='sc_ls';render();window.scrollTo(0,0)}
});
document.addEventListener('submit',function(ev){var f=ev.target;if(f.id==='scCfgForm')scSaveCfg(new FormData(f),f)});
