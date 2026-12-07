/* ================= security patrol and incidents ================= */
var PT_TYPES=['Trespass or intruder','Theft','Suspicious person','Fire or smoke','Medical emergency','Property damage','Alarm activated','Gate or access','Vehicle','Fight or disorder','Lost property','Other'];
var PT_SEV=[['low','Low'],['medium','Medium'],['high','High'],['critical','Critical']];
var PT_ST=[['open','Open'],['investigating','Investigating'],['closed','Closed']];
S.pt={cfg:null,pts:{},sh:{},inc:{}};S.pn={};
var ptWin={},ptOpenInc={},ptFrom='',ptSubs=[],ptOpenSub=null,ptBusy=false;
function ptCfg(){var c=S.pt.cfg||{};return {exists:!!S.pt.cfg,on:c.on!==false,interval:+c.interval||60,grace:c.grace==null?10:+c.grace,mode:c.mode||'qr',radius:+c.radius||60,requireGps:!!c.requireGps,depts:c.depts||[],extra:c.extra||[],supervisors:c.supervisors||[],types:(c.types&&c.types.length)?c.types:PT_TYPES}}
function ptOfficer(){if(!hasMod('patrol')||!sess)return false;if(hasRight('patrol'))return true;var me=curEmp();return !!(me&&ptCfg().supervisors.indexOf(me.id)>-1)}
function ptIsMember(s){var C=ptCfg();return !!s&&s.active!==false&&!!((s.deptId&&C.depts.indexOf(s.deptId)>-1)||C.extra.indexOf(s.id)>-1)}
function ptGuard(){var me=curEmp();return !!me&&hasMod('patrol')&&ptIsMember(me)}
function ptAccess(){return hasMod('patrol')&&(ptOfficer()||ptGuard())}
function ptTeam(){return staffList().filter(ptIsMember)}
function ptPoints(all){return Object.keys(S.pt.pts).map(function(k){return S.pt.pts[k]}).filter(function(p){return all||p.active!==false}).sort(function(a,b){return (+a.order||0)-(+b.order||0)||String(a.name).localeCompare(b.name)})}
function ptRebuild(){var sh={},inc={};[ptWin,ptOpenInc].forEach(function(m){Object.keys(m).forEach(function(k){var d=m[k];if(d.t==='sh')sh[k]=d;else if(d.t==='inc')inc[k]=d})});S.pt.sh=sh;S.pt.inc=inc}
function ptLoad(from){
  if(!db||!hasMod('patrol'))return;
  var f0=addD(todayS(),-2);from=from&&from<f0?from:f0;if(ptFrom&&ptFrom<=from)return;ptFrom=from;
  ptSubs.forEach(function(u){try{u()}catch(e){}});ptSubs=[];
  ptSubs.push(db.collection('patrol').where('day','>=',addD(from,-1)).onSnapshot(function(q){ptWin=mapDocs(q);ptRebuild();S.ready.ptw=1;sched()},function(){}));
  ptSubs.push(db.collection('punches').where('day','>=',from).onSnapshot(function(q){S.pn=mapDocs(q);S.ready.ptp=1;sched()},function(){}));
}
function ptSubscribe(){
  if(!hasMod('patrol')||ptOpenSub)return;
  db.doc('patrol/cfg').onSnapshot(function(d){S.pt.cfg=d.exists?d.data():null;S.ready.ptc=1;sched()},function(){});
  db.collection('patrol').where('t','==','pt').onSnapshot(function(q){S.pt.pts=mapDocs(q);sched()},function(){});
  ptOpenSub=db.collection('patrol').where('status','==','open').onSnapshot(function(q){ptOpenInc=mapDocs(q);ptRebuild();sched()},function(){});
  ptLoad(addD(todayS(),-2));
}
/* ---------- rounds: one punch is due in every interval of a duty ---------- */
function ptIndex(){var ix={};Object.keys(S.pn).forEach(function(k){var p=S.pn[k];(ix[p.sh]=ix[p.sh]||[]).push(p)});Object.keys(ix).forEach(function(k){ix[k].sort(function(a,b){return a.at-b.at})});return ix}
function ptIv(sh){return (+sh.iv||ptCfg().interval)*60000}
function ptGr(sh){return (sh.gr==null?ptCfg().grace:+sh.gr)*60000}
function ptRounds(sh,pl,now){
  var I=ptIv(sh),G=ptGr(sh),s=sh.start,e=sh.end||now,exp=0,miss=[],k;pl=pl||[];
  for(k=0;s+(k+1)*I+G<=e;k++){exp++;var a=s+k*I,b=s+(k+1)*I+G,hit=pl.some(function(p){return p.at>=a&&p.at<=b});if(!hit)miss.push({n:k+1,from:a,to:s+(k+1)*I})}
  return {exp:exp,miss:miss,done:exp-miss.length};
}
function ptMyDuty(){var me=curEmp();if(!me)return null;var o=null;Object.keys(S.pt.sh).forEach(function(k){var d=S.pt.sh[k];if(d.emp===me.id&&d.status==='on'&&(!o||d.start>o.start))o=d});return o}
function ptDutyOf(empId){var o=null;Object.keys(S.pt.sh).forEach(function(k){var d=S.pt.sh[k];if(d.emp===empId&&d.status==='on'&&(!o||d.start>o.start))o=d});return o}
function ptState(sh,pl,now){                       // when the next punch is due and how the guard stands
  var last=pl&&pl.length?pl[pl.length-1]:null,base=last?last.at:sh.start,I=ptIv(sh),G=ptGr(sh),due=base+I,soon=Math.min(10*60000,I/6);
  var k=now>due+G?'over':now>=due-soon?'due':'ok';
  return {last:last,due:due,k:k,late:Math.round((now-due)/60000)};
}
var PT_PILL={ok:['ok','On schedule'],due:['warn','Punch due'],over:['bad','Overdue'],off:['off','Off duty']};
function ptMin(ms){var m=Math.max(0,Math.round(ms/60000));return m>=60?Math.floor(m/60)+'h '+pad(m%60)+'m':m+' min'}
function ptClockTxt(ms){var s=Math.abs(Math.round(ms/1000));return (ms<0?'-':'')+pad(Math.floor(s/60))+':'+pad(s%60)}
function ptTok(){var a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',r=new Uint8Array(8),s='';crypto.getRandomValues(r);for(var i=0;i<8;i++)s+=a[r[i]%a.length];return s}
var ptFmtTok=function(t){return t?String(t).slice(0,4)+'-'+String(t).slice(4):''};
function ptPtName(id){return (S.pt.pts[id]||{}).name||''}
function ptSevPill(s){return '<span class="pill '+({low:'off',medium:'warn',high:'bad',critical:'bad'}[s]||'off')+'"><i></i>'+esc((PT_SEV.filter(function(x){return x[0]===s})[0]||[0,s])[1])+'</span>'}
function ptStPill(s){return '<span class="pill '+(s==='closed'?'ok':s==='investigating'?'lv':'warn')+'"><i></i>'+esc((PT_ST.filter(function(x){return x[0]===s})[0]||[0,s])[1])+'</span>'}

/* ---------- the page ---------- */
function vPatrol(){
  var off=ptOfficer(),guard=ptGuard(),C=ptCfg(),tabs=[];
  if(guard)tabs.push(['my','My patrol']);
  if(off||guard)tabs.push(['inc','Incidents']);
  if(off){tabs.push(['board','Live board']);tabs.push(['pts','Patrol points']);tabs.push(['team','Team and rules'])}
  var tab=ui.tab.pt;if(!tabs.some(function(t){return t[0]===tab}))tab=tabs[0][0];
  var seg='<div class="seg" role="group" aria-label="Patrol">'+tabs.map(function(t){return '<button data-act="tab" data-t="pt" data-v="'+t[0]+'" aria-pressed="'+(tab===t[0])+'">'+esc(t[1])+'</button>'}).join('')+'</div>';
  var act=seg+(off?'<button class="btn" data-act="ptReports">Reports</button>':'');
  var body=tab==='my'?ptMine():tab==='inc'?ptIncTab():tab==='board'?ptBoard():tab==='pts'?ptPtsTab():ptTeamTab();
  var note=!C.on?'<div class="note"><span>The patrol module is switched off. Guards cannot start duty or punch until an administrator switches it on.</span></div>':'';
  return head('Security patrol and incidents','Hourly patrol punches, the duty register and the incident book',act)+note+body;
}
function ptMine(){
  var me=curEmp(),C=ptCfg(),sh=ptMyDuty(),now=Date.now(),h='',ix=ptIndex();
  if(!C.exists||!ptPoints().length)h+='<div class="note"><span>No patrol points have been set up yet. A supervisor must add them under Patrol points.</span></div>';
  if(!sh){
    h+='<div class="card" style="text-align:center"><h2>You are off duty</h2><p class="sub">Start your duty when you begin your shift. You will then punch at every patrol point, at least once every '+C.interval+' minutes.</p><button class="btn primary big" data-act="ptStart">Start duty</button> <button class="btn" data-act="ptIncNew">Report incident</button></div>';
  }else{
    var pl=ix[sh.id]||[],st=ptState(sh,pl,now),pc=PT_PILL[st.k],r=ptRounds(sh,pl,now);
    h+='<div class="card" style="text-align:center"><h2>On duty<small>since '+hmOf(sh.start)+' · '+ptMin(now-sh.start)+'</small></h2>'+
      '<div class="pill '+pc[0]+'" id="ptPill" style="font-size:14px;padding:4px 14px"><i></i>'+pc[1]+'</div>'+
      '<div style="font:700 44px/1.1 var(--mono);margin:10px 0" id="ptCount" data-due="'+st.due+'" data-k="'+st.k+'">'+ptClockTxt(st.due-now)+'</div>'+
      '<p class="sub">Next punch due by <b>'+hmOf(st.due)+'</b>. Last punch: <b>'+(st.last?esc(st.last.ptn||ptPtName(st.last.pt))+' at '+hmOf(st.last.at):'none yet')+'</b></p>'+
      '<div class="actions" style="justify-content:center;flex-wrap:wrap">'+(C.mode!=='gps'?'<button class="btn primary big" data-act="ptScan">Scan patrol point</button><button class="btn" data-act="ptCode">Enter code</button>':'')+(C.mode!=='qr'?'<button class="btn '+(C.mode==='gps'?'primary big':'')+'" data-act="ptGps">Punch by location</button>':'')+'</div>'+
      '<div class="actions" style="justify-content:center;margin-top:10px"><button class="btn" data-act="ptIncNew">Report incident</button><button class="btn" data-act="ptEnd">End duty</button></div>'+
      '<p class="sub">Rounds due so far: '+r.exp+' · done: '+r.done+(r.miss.length?' · <b>missed: '+r.miss.length+'</b>':'')+'</p></div>';
  }
  if(sh)h+='<div class="note info"><span>Keep this page open while on patrol. The phone can only sound its reminder while the page is open, and the server records the time of each punch.</span></div>';
  var today=Object.keys(S.pn).map(function(k){return S.pn[k]}).filter(function(p){return p.emp===me.id&&p.day>=addD(todayS(),-1)}).sort(function(a,b){return b.at-a.at});
  var prevAt={};today.slice().reverse().forEach(function(p){prevAt[p.id]=prevAt.last||0;prevAt.last=p.at});
  h+='<div class="card"><h2>My punches<small>today and yesterday</small></h2>'+(today.length?tbl(['Time','Patrol point','Method','Location','#Since last (min)'],today.map(function(p){var gap=prevAt[p.id]?Math.round((p.at-prevAt[p.id])/60000):'';return '<tr><td>'+esc(p.day.slice(5)+' '+hmOf(p.at))+'</td><td>'+esc(p.ptn||ptPtName(p.pt))+'</td><td>'+esc(p.how==='gps'?'Location':p.how==='manual'?'Entered by supervisor':'QR code')+'</td><td>'+esc(p.ok===true?'On the point':p.ok===false?'Away '+p.dist+' m':p.gps?'Located':'No fix')+'</td><td class="num">'+gap+'</td></tr>'}))+'':'<p class="sub">No punches yet.</p>')+'</div>';
  var mine=Object.keys(S.pt.inc).map(function(k){return S.pt.inc[k]}).filter(function(i){return i.emp===me.id}).sort(function(a,b){return b.at-a.at}).slice(0,5);
  if(mine.length)h+='<div class="card"><h2>My recent incident reports</h2>'+ptIncTable(mine)+'</div>';
  return h;
}
function ptIncTable(L){
  return tbl(['No','When','Type','Severity','Place','Reported by','Status',''],L.map(function(i){return '<tr><td><b>'+esc(i.no||'')+'</b></td><td>'+esc(dstr(i.at)+' '+hmOf(i.at))+'</td><td>'+esc(i.type)+'</td><td>'+ptSevPill(i.sev)+'</td><td>'+esc(i.place||'')+'</td><td>'+esc(i.name||'')+'</td><td>'+ptStPill(i.status)+'</td><td><button class="btn sm" data-act="ptIncView" data-id="'+esc(i.id)+'">Open</button></td></tr>'}));
}
function ptIncTab(){
  var off=ptOfficer(),me=curEmp(),from=addD(todayS(),-ptDays()),st=ui.ptIncSt||'';
  var L=Object.keys(S.pt.inc).map(function(k){return S.pt.inc[k]}).filter(function(i){return (off||i.emp===me.id)&&(st?i.status===st:true)&&(i.status==='open'||i.status==='investigating'||dstr(i.at)>=from)}).sort(function(a,b){return b.at-a.at});
  var openN=Object.keys(S.pt.inc).filter(function(k){return S.pt.inc[k].status!=='closed'}).length;
  return '<div class="card"><h2>Incident book<small>'+openN+' not closed</small></h2><div class="filters"><select data-bind="ptIncSt" aria-label="Status"><option value="">All statuses</option>'+opts(PT_ST,st,function(x){return x[0]},function(x){return x[1]})+'</select><button class="btn primary" data-act="ptIncNew">Report incident</button></div>'+(L.length?ptIncTable(L):'<p class="sub">No incidents to show. Closed incidents older than '+ptDays()+' days are in Reports.</p>')+'</div>';
}
function ptDays(){return 30}
function ptBoard(){
  var now=Date.now(),ix=ptIndex(),team=ptTeam(),C=ptCfg(),rows=[],on=0,bad=0;
  var today=todayS();
  team.forEach(function(s){
    var sh=ptDutyOf(s.id),pl=sh?(ix[sh.id]||[]):[],st=sh?ptState(sh,pl,now):null;
    var td=Object.keys(S.pt.sh).map(function(k){return S.pt.sh[k]}).filter(function(x){return x.emp===s.id&&x.day>=addD(today,-1)}),exp=0,mis=0,pn=0;
    td.forEach(function(x){var p=ix[x.id]||[],r=ptRounds(x,p,now);exp+=r.exp;mis+=r.miss.length;pn+=p.length});
    if(sh)on++;if(st&&st.k==='over')bad++;
    rows.push({s:s,sh:sh,st:st,exp:exp,mis:mis,pn:pn});
  });
  rows.sort(function(a,b){var ra=a.st?(a.st.k==='over'?0:a.st.k==='due'?1:2):3,rb=b.st?(b.st.k==='over'?0:b.st.k==='due'?1:2):3;return ra-rb||a.s.name.localeCompare(b.s.name)});
  var body=rows.map(function(r){
    var pc=r.st?PT_PILL[r.st.k]:PT_PILL.off;
    return '<tr><td>'+who(r.s)+'</td><td>'+esc(deptName(r.s.deptId))+'</td><td><span class="pill '+pc[0]+'"><i></i>'+pc[1]+(r.st&&r.st.k==='over'?' '+ptMin(Date.now()-r.st.due)+' ago':'')+'</span></td><td>'+(r.sh?hmOf(r.sh.start):'')+'</td><td>'+(r.st&&r.st.last?esc(r.st.last.ptn||ptPtName(r.st.last.pt))+' · '+hmOf(r.st.last.at):r.sh?'No punch yet':'')+'</td><td>'+(r.st?hmOf(r.st.due):'')+'</td><td class="num">'+r.pn+'</td><td class="num">'+r.mis+' / '+r.exp+'</td><td>'+(r.sh?'<button class="btn sm" data-act="ptManual" data-id="'+esc(r.s.id)+'">Add punch</button><button class="btn sm" data-act="ptForceEnd" data-id="'+esc(r.sh.id)+'">End duty</button>':'')+'</td></tr>';
  });
  var openInc=Object.keys(S.pt.inc).filter(function(k){return S.pt.inc[k].status==='open'}).length;
  return '<div class="stats">'+stat('On duty now',on,'of '+team.length+' in the team')+stat('Overdue',bad,bad?'check on them':'all on schedule')+stat('Open incidents',openInc,'')+stat('Punch interval',C.interval+' min','grace '+C.grace+' min')+'</div>'+
   '<div class="card"><h2>Guards<small>updates every few seconds</small></h2>'+(team.length?tbl(['Guard','Department','Status','On since','Last punch','Next due','#Punches (2 days)','#Missed rounds (2 days)',''],body):'<div class="empty"><p>Nobody is in the patrol team yet. Choose the departments or people under Team and rules.</p></div>')+'</div>';
}
function ptPtsTab(){
  var L=ptPoints(true);
  var body=L.map(function(p){return '<tr><td>'+esc(p.order||'')+'</td><td><b>'+esc(p.name)+'</b><small style="display:block">'+esc(p.site||'')+'</small></td><td>'+(p.lat!=null&&p.lat!==''?esc(p.lat)+', '+esc(p.lng)+' ('+(p.radius||ptCfg().radius)+' m)':'<span class="sub">No location</span>')+'</td><td><b style="font-family:var(--mono)">'+esc(ptFmtTok(p.tok))+'</b></td><td>'+(p.active===false?'<span class="pill off"><i></i>Inactive</span>':'<span class="pill ok"><i></i>Active</span>')+'</td><td><button class="btn sm" data-act="ptPtEdit" data-id="'+esc(p.id)+'">Edit</button><button class="btn sm" data-act="ptPtQr" data-id="'+esc(p.id)+'">QR label</button></td></tr>'});
  return '<div class="card"><h2>Patrol points<small>'+L.length+'</small></h2><p class="sub">Print each QR label and fix it at its place. Guards scan it to prove they were there; the phone also records its location when it can.</p><div class="actions"><button class="btn primary" data-act="ptPtNew">Add patrol point</button>'+(L.length?'<button class="btn" data-act="ptPtPrint">Print all labels</button>':'')+'</div>'+(L.length?tbl(['#Order','Point','Location','Code','Status',''],body):'<div class="empty"><p>No patrol points yet.</p></div>')+'</div>';
}
function ptTeamTab(){
  var C=ptCfg(),depts=Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}),stf=staffList();
  var chk=function(name,val,on,lab){return '<label class="chk"><input type="checkbox" name="'+name+'" value="'+esc(val)+'"'+(on?' checked':'')+'> '+esc(lab)+'</label>'};
  var team=ptTeam();
  return '<form class="card" id="ptCfgForm"><h2>Patrol team and rules</h2><p class="sub">Every active person in a chosen department joins the patrol team. Add individual people from other departments, and name the supervisors who run the board and handle incidents.</p>'+
   '<div class="grid2"><div><b>Departments in the patrol team</b><div style="max-height:180px;overflow:auto;margin:6px 0">'+(depts.length?depts.map(function(d){return chk('depts',d.id,C.depts.indexOf(d.id)>-1,d.name)}).join(''):'<p class="sub">No departments yet.</p>')+'</div></div>'+
   '<div><b>Other people in the team</b><select name="extra" multiple size="6" style="width:100%">'+opts(stf,C.extra,function(s){return s.id},function(s){return s.name+(s.code?' · '+s.code:'')})+'</select><small>Hold Ctrl (or Cmd) to pick several.</small></div>'+
   '<div><b>Supervisors</b><select name="supervisors" multiple size="6" style="width:100%">'+opts(stf,C.supervisors,function(s){return s.id},function(s){return s.name+(s.code?' · '+s.code:'')})+'</select><small>HR and administrators are supervisors already.</small></div></div>'+
   '<div class="formgrid"><label class="f">Punch every (minutes)<input name="interval" type="number" min="10" max="240" value="'+C.interval+'"></label><label class="f">Grace (minutes)<input name="grace" type="number" min="0" max="60" value="'+C.grace+'"></label>'+
   '<label class="f">How a punch is proven<select name="mode"><option value="qr"'+(C.mode==='qr'?' selected':'')+'>Scan the QR code at the point</option><option value="either"'+(C.mode==='either'?' selected':'')+'>QR code or location</option><option value="gps"'+(C.mode==='gps'?' selected':'')+'>Location only (must be at the point)</option></select></label>'+
   '<label class="f">Default point radius (metres)<input name="radius" type="number" min="10" max="500" value="'+C.radius+'"></label></div>'+
   '<label class="chk"><input type="checkbox" name="requireGps"'+(C.requireGps?' checked':'')+'> Refuse a punch when the phone is not at the point (needs a location on the phone and on the point)</label>'+
   '<label class="chk"><input type="checkbox" name="on"'+(C.on?' checked':'')+'> Patrol module is switched on</label>'+
   '<label class="f">Incident types (one per line)<textarea name="types" rows="5">'+esc(C.types.join('\n'))+'</textarea></label>'+
   '<div class="actions"><button class="btn primary" type="submit">Save rules</button></div></form>'+
   '<div class="card"><h2>Patrol team<small>'+team.length+'</small></h2>'+(team.length?tbl(['Person','Department','Role'],team.map(function(s){return '<tr><td>'+who(s)+'</td><td>'+esc(deptName(s.deptId))+'</td><td>'+(C.supervisors.indexOf(s.id)>-1?'Supervisor':'Guard')+'</td></tr>'})):'<p class="sub">No one yet.</p>')+'</div>';
}
async function ptSaveCfg(fd,f){
  var g=function(n){return [].slice.call(f.querySelectorAll('[name="'+n+'"]:checked')).map(function(x){return x.value})},ms=function(n){return [].slice.call(f.elements[n].selectedOptions).map(function(o){return o.value})};
  var o={t:'cfg',on:!!f.elements.on.checked,interval:Math.max(10,Math.min(240,+fd.get('interval')||60)),grace:Math.max(0,Math.min(60,+fd.get('grace')||0)),mode:fd.get('mode'),radius:Math.max(10,Math.min(500,+fd.get('radius')||60)),requireGps:!!f.elements.requireGps.checked,depts:g('depts'),extra:ms('extra'),supervisors:ms('supervisors'),types:String(fd.get('types')||'').split('\n').map(function(x){return x.trim()}).filter(Boolean).slice(0,40)};
  try{await put('patrol/cfg',o);auditLog('Patrol rules changed','Every '+o.interval+' min, '+o.depts.length+' department(s), '+o.extra.length+' other people');toast('Patrol rules saved.')}catch(e){fail(e)}
}

/* ---------- duty ---------- */
async function ptStart(){
  var me=curEmp();if(!me||ptBusy)return;ptBusy=true;
  try{
    var fix=await getFix(),C=ptCfg(),d={t:'sh',emp:me.id,name:me.name,dept:me.deptId||'',day:todayS(),status:'on',iv:C.interval,gr:C.grace};
    if(fix)d.gps={lat:+fix.lat.toFixed(6),lng:+fix.lng.toFixed(6),acc:fix.acc};
    await put('patrol/sh_'+uid(),d);toast('Duty started. Punch within '+C.interval+' minutes.');ptWake();
  }catch(e){fail(e)}finally{ptBusy=false;sched()}
}
function ptEndDlg(){
  var sh=ptMyDuty();if(!sh)return;
  openModal('End duty','<p>Ending your duty at '+hmOf(Date.now())+'.</p><label class="f">Handover note<small>Anything the next guard or the supervisor should know</small><textarea name="note" rows="3"></textarea></label>',async function(fd){
    try{await merge('patrol/'+sh.id,{status:'ended',endNote:String(fd.get('note')||'')});closeModal();toast('Duty ended.')}catch(e){fail(e)}
  },{ok:'End duty'});
}
function ptForceEnd(id){
  var sh=S.pt.sh[id];if(!sh)return;
  openModal('End duty for '+sh.name,'<p>This closes '+esc(sh.name)+'\'s duty now, for example when the phone was lost.</p>',async function(){
    try{await merge('patrol/'+id,{status:'ended',endNote:'Closed by '+actor()});closeModal();auditLog('Patrol duty closed',sh.name)}catch(e){fail(e)}
  },{ok:'End duty'});
}
var ptWl=null;
async function ptWake(){try{if(navigator.wakeLock&&!ptWl){ptWl=await navigator.wakeLock.request('screen');ptWl.addEventListener('release',function(){ptWl=null})}}catch(e){}}
document.addEventListener('visibilitychange',function(){if(!document.hidden&&ui.view==='patrol'&&ptMyDuty())ptWake()});

/* ---------- punching ---------- */
async function ptPunch(ptId,tok,how,pre){
  var sh=ptMyDuty(),me=curEmp();if(!sh||!me){toast('Start your duty first.');return}
  if(ptBusy)return;ptBusy=true;
  try{
    toast('Recording your punch…');
    var fix=pre||await getFix(),now=Date.now(),d={t:'pn',day:todayS(),emp:me.id,name:me.name,dept:me.deptId||'',sh:sh.id,pt:ptId,how:how,tok:tok||''};
    if(fix)d.gps={lat:+fix.lat.toFixed(6),lng:+fix.lng.toFixed(6),acc:fix.acc};
    var id=d.day+'_'+me.id+'_'+now.toString(36);
    await put('punches/'+id,d);
    S.pn[id]=Object.assign({id:id},d,{at:now,ptn:ptPtName(ptId)});delete S.pn[id].tok;
    try{navigator.vibrate&&navigator.vibrate(120)}catch(e){}
    toast('Punched '+ptPtName(ptId)+' at '+hmOf(now)+'.');
  }catch(e){fail(e)}finally{ptBusy=false;sched()}
}
var PTS={stream:null,timer:0};
function ptScanStop(){clearInterval(PTS.timer);PTS.timer=0;if(PTS.stream){PTS.stream.getTracks().forEach(function(t){t.stop()});PTS.stream=null}}
(function(){var old=window.stkModalClosed;window.stkModalClosed=function(){ptScanStop();if(old)old()}})();
async function ptScan(){
  if(!ptMyDuty()){toast('Start your duty first.');return}
  var can=('BarcodeDetector' in window)&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia;
  openModal('Scan patrol point','<video id="ptVid" playsinline muted style="width:100%;max-height:60vh;border-radius:10px;background:#000"></video><p class="sub" id="ptScanMsg" style="text-align:center">'+(can?'Starting the camera…':'This phone cannot scan inside the page. Close this and use Enter code, typing the code printed under the QR label.')+'</p>',null,{nofocus:true});
  if(!can)return;
  try{
    PTS.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    var v=$('#ptVid');if(!v){ptScanStop();return}v.srcObject=PTS.stream;await v.play();
    var det=new BarcodeDetector({formats:['qr_code']}),busy=false;$('#ptScanMsg').textContent='Point the camera at the QR label at the patrol point.';
    PTS.timer=setInterval(async function(){
      if(busy)return;busy=true;
      try{var c=await det.detect(v);for(var i=0;i<c.length;i++){var m=/^STKP:([A-Za-z0-9_]+):([A-Z0-9]+)$/.exec(String(c[i].rawValue||'').trim());if(m){ptScanStop();closeModal();ptPunch(m[1],m[2],'qr');return}}}catch(e){}
      busy=false;
    },350);
  }catch(e){var el=$('#ptScanMsg');if(el)el.textContent='The camera is not available. Allow camera access in the browser, or use Enter code.'}
}
function ptCodeDlg(){
  if(!ptMyDuty()){toast('Start your duty first.');return}
  openModal('Enter patrol point code','<label class="f">Patrol point<select name="pt" required>'+opts(ptPoints(),'',function(p){return p.id},function(p){return p.name})+'</select></label><label class="f">Code printed under the QR label<input name="tok" required autocapitalize="characters" autocomplete="off" placeholder="ABCD-EFGH" style="text-transform:uppercase;font-family:var(--mono)"></label>',function(fd){
    var t=String(fd.get('tok')||'').toUpperCase().replace(/[^A-Z0-9]/g,'');closeModal();ptPunch(fd.get('pt'),t,'qr');
  },{ok:'Punch'});
}
async function ptGps(){
  if(!ptMyDuty()){toast('Start your duty first.');return}
  toast('Finding your location…');var fix=await getFix();if(!fix){toast('Location is not available. Allow location access and try again.');return}
  var best=null;ptPoints().forEach(function(p){if(p.lat==null||p.lat==='')return;var d=haversine(fix,{lat:+p.lat,lng:+p.lng});if(!best||d<best.d)best={d:d,p:p}});
  if(!best){toast('No patrol point has a location yet. Use the QR code.');return}
  if(best.d>(+best.p.radius||ptCfg().radius)+Math.min(fix.acc||0,50)){toast('You are '+best.d+' m from the nearest point, '+best.p.name+'. Move closer.');return}
  ptPunch(best.p.id,'','gps',fix);
}
function ptManualDlg(empId){
  var s=S.staff[empId],sh=ptDutyOf(empId);if(!s)return;
  openModal('Add a punch for '+s.name,'<p class="sub">Use this when a guard was on the point but the phone failed. It is marked as entered by you.</p><label class="f">Patrol point<select name="pt" required>'+opts(ptPoints(),'',function(p){return p.id},function(p){return p.name})+'</select></label><label class="f">Time<input name="at" type="datetime-local" required value="'+dstr(Date.now())+'T'+hmOf(Date.now())+'"></label><label class="f">Reason<input name="note" required maxlength="200"></label>',async function(fd){
    var at=new Date(fd.get('at')).getTime();if(!isFinite(at)){toast('Choose the time.');return}
    var d={t:'pn',day:dstr(at),emp:s.id,name:s.name,dept:s.deptId||'',sh:sh?sh.id:'',pt:fd.get('pt'),ptn:ptPtName(fd.get('pt')),how:'manual',at:at,note:String(fd.get('note')||'')};
    try{await put('punches/'+d.day+'_'+s.id+'_'+at.toString(36),d);closeModal();auditLog('Patrol punch added',s.name+' at '+ptPtName(d.pt)+' '+dstr(at)+' '+hmOf(at));toast('Punch added.')}catch(e){fail(e)}
  });
}

/* ---------- incidents ---------- */
function ptIncDlg(){
  var C=ptCfg(),me=curEmp()||(sess&&ptOfficer()?{id:sess.id||'developer',name:actor(),deptId:''}:null);if(!me){toast('Your account is not linked to a staff record, so it cannot report incidents. Ask HR to check your profile.');return}
  openModal('Report an incident','<div class="formgrid"><label class="f">Type<select name="type" required>'+opts(C.types,'')+'</select></label><label class="f">Severity<select name="sev">'+opts(PT_SEV,'low',function(x){return x[0]},function(x){return x[1]})+'</select></label></div>'+
   '<label class="f">Place<select name="pt"><option value="">Other place (type below)</option>'+opts(ptPoints(),'',function(p){return p.id},function(p){return p.name})+'</select></label><label class="f">Place details<input name="place" maxlength="120" placeholder="Where exactly"></label>'+
   '<label class="f">What happened<textarea name="desc" rows="4" required maxlength="2000"></textarea></label><label class="f">People involved<input name="people" maxlength="200"></label><label class="chk"><input type="checkbox" name="police"> Police or emergency services informed</label>',async function(fd){
    var pt=fd.get('pt'),d={t:'inc',day:todayS(),emp:me.id,name:me.name,type:fd.get('type'),sev:fd.get('sev'),pt:pt||'',place:(pt?ptPtName(pt)+(fd.get('place')?' · ':''):'')+String(fd.get('place')||''),desc:String(fd.get('desc')||'').trim(),people:String(fd.get('people')||''),police:!!fd.get('police')};
    if(!d.desc){toast('Say what happened.');return}
    try{var fix=await Promise.race([getFix(),new Promise(function(r){setTimeout(function(){r(null)},2500)})]);if(fix)d.gps={lat:+fix.lat.toFixed(6),lng:+fix.lng.toFixed(6),acc:fix.acc};toast('Saving the incident…');await put('patrol/inc_'+uid(),d);closeModal();toast('Incident recorded and sent to the supervisors.')}catch(e){fail(e)}
  },{ok:'Submit report',wide:true});
}
function ptIncView(id){
  var i=S.pt.inc[id];if(!i)return;var off=ptOfficer();
  var kv=function(k,v){return '<div><small>'+esc(k)+'</small><div>'+esc(v||'—')+'</div></div>'};
  var h='<div class="formgrid">'+kv('Number',i.no)+kv('When',dstr(i.at)+' '+hmOf(i.at))+kv('Type',i.type)+kv('Severity',(PT_SEV.filter(function(x){return x[0]===i.sev})[0]||[0,i.sev])[1])+kv('Place',i.place)+kv('Reported by',i.name)+kv('People involved',i.people)+kv('Police informed',i.police?'Yes':'No')+'</div><p style="white-space:pre-wrap;margin:10px 0"><b>What happened</b><br>'+esc(i.desc)+'</p>';
  if(i.gps)h+='<p class="sub">Phone location when reported: '+esc(i.gps.lat)+', '+esc(i.gps.lng)+' (±'+esc(i.gps.acc)+' m)</p>';
  if(off){h+='<div class="formgrid"><label class="f">Status<select name="status">'+opts(PT_ST,i.status,function(x){return x[0]},function(x){return x[1]})+'</select></label></div><label class="f">Action taken and notes<textarea name="action" rows="3" maxlength="2000">'+esc(i.action||'')+'</textarea></label>'}
  else if(i.action)h+='<p style="white-space:pre-wrap"><b>Action taken</b> ('+ptStPill(i.status)+')<br>'+esc(i.action)+'</p>';
  openModal('Incident '+(i.no||''),h,off?async function(fd){
    var st=fd.get('status'),o={status:st,action:String(fd.get('action')||'')};if(st==='closed'&&i.status!=='closed'){o.closedBy=actor();o.closedAt=Date.now()}if(st!=='closed'){o.closedBy='';o.closedAt=0}
    try{await merge('patrol/'+id,o);closeModal();auditLog('Incident '+(i.no||'')+' updated',st);toast('Incident updated.')}catch(e){fail(e)}
  }:null,{wide:true,ok:'Save'});
}

/* ---------- patrol points ---------- */
function ptPtDlg(id){
  var p=id?S.pt.pts[id]:null,C=ptCfg();
  openModal(p?'Edit patrol point':'New patrol point','<div class="formgrid"><label class="f">Name<input name="name" required maxlength="60" value="'+esc(p?p.name:'')+'" placeholder="e.g. Main gate"></label><label class="f">Area or site<input name="site" maxlength="60" value="'+esc(p?p.site||'':'')+'"></label><label class="f">Order on the round<input name="order" type="number" min="1" max="200" value="'+esc(p?p.order||'':ptPoints(true).length+1)+'"></label><label class="f">Radius (metres)<input name="radius" type="number" min="10" max="500" value="'+esc(p?p.radius||'':'')+'" placeholder="'+C.radius+'"></label>'+
   '<label class="f">Latitude<input name="lat" id="ptLat" inputmode="decimal" value="'+esc(p&&p.lat!=null?p.lat:'')+'"></label><label class="f">Longitude<input name="lng" id="ptLng" inputmode="decimal" value="'+esc(p&&p.lng!=null?p.lng:'')+'"></label></div>'+
   '<div class="actions"><button type="button" class="btn" data-act="ptHere">Use my location now</button>'+(p?'<button type="button" class="btn" data-act="ptNewTok" data-id="'+esc(p.id)+'">Issue a new code</button>':'')+'</div>'+
   '<label class="chk"><input type="checkbox" name="active"'+(!p||p.active!==false?' checked':'')+'> Active</label>',async function(fd){
    var lat=String(fd.get('lat')||'').trim(),lng=String(fd.get('lng')||'').trim(),o=Object.assign({},p||{},{t:'pt',name:String(fd.get('name')||'').trim(),site:String(fd.get('site')||'').trim(),order:+fd.get('order')||0,radius:+fd.get('radius')||0,active:!!fd.get('active')});
    if(!o.name){toast('Give the point a name.');return}
    if(lat!==''||lng!==''){var a=parseFloat(lat),b=parseFloat(lng);if(!isFinite(a)||!isFinite(b)||Math.abs(a)>90||Math.abs(b)>180){toast('Latitude and longitude must be numbers.');return}o.lat=a;o.lng=b}else{delete o.lat;delete o.lng}
    var dup=ptPoints(true).some(function(x){return x.id!==(p&&p.id)&&String(x.name).trim().toLowerCase()===o.name.toLowerCase()});if(dup){toast('A patrol point with that name already exists.');return}
    if(!o.tok)o.tok=ptTok();var nid=p?p.id:'pt_'+uid();delete o.id;
    try{await put('patrol/'+nid,o);S.pt.pts[nid]=Object.assign({id:nid},o);closeModal();auditLog(p?'Patrol point changed':'Patrol point added',o.name);toast('Saved.');if(!p)ptQrDlg(nid)}catch(e){fail(e)}
  },{ok:'Save'});
}
function ptLabel(p){return '<div class="ptl"><b>'+esc(S.cfg.org||'')+'</b><div>Patrol point</div><h3>'+esc(p.name)+'</h3>'+QR.svg('STKP:'+p.id+':'+p.tok,200)+'<div class="code">'+esc(ptFmtTok(p.tok))+'</div><small>Scan with the patrol page on your phone</small></div>'}
function ptQrDlg(id){var p=S.pt.pts[id]||{};if(!p.tok)return;openModal('Label: '+p.name,'<div style="display:grid;justify-items:center">'+ptLabel(Object.assign({id:id},p))+'</div>',null,{extra:'<button type="button" class="btn primary left" data-act="ptPrintOne" data-id="'+esc(id)+'">Print</button>'})}
function ptPrintLabels(list){
  $('#printsheet').innerHTML='<div class="badges">'+list.map(ptLabel).join('')+'</div>';closeModal();
  try{window.print()}catch(e){toast('Printing is not available in this view.')}
  setTimeout(function(){$('#printsheet').innerHTML=''},2000);
}
async function ptNewTok(id){
  var p=S.pt.pts[id];if(!p)return;
  try{await merge('patrol/'+id,{tok:ptTok()});auditLog('Patrol point code replaced',p.name);closeModal();toast('New code issued. Print the new label; the old one no longer works.')}catch(e){fail(e)}
}

/* ---------- reports ---------- */
var PT_REPS=[
 {id:'pt_att',name:'Patrol: duty attendance register',min:2,pt:1,f:'range dept pguard'},
 {id:'pt_sum',name:'Patrol: guard summary',min:2,pt:1,f:'range dept pguard'},
 {id:'pt_punch',name:'Patrol: punching times',min:2,pt:1,f:'range dept pguard'},
 {id:'pt_missed',name:'Patrol: missed and late rounds',min:2,pt:1,f:'range dept pguard'},
 {id:'pt_cover',name:'Patrol: point coverage',min:2,pt:1,f:'range dept pguard'},
 {id:'pt_pts',name:'Patrol: points register',min:2,pt:1,f:'asat'},
 {id:'pt_inc',name:'Patrol: incident register',min:2,pt:1,f:'range dept pguard'},
 {id:'pt_incsum',name:'Patrol: incidents summary',min:2,pt:1,f:'range dept'}];
var ptRepOk=function(r){return !r.pt||(hasMod('patrol')&&ptOfficer())};
function ptRepCtl(f){return f.indexOf('pguard')>-1?'<select id="pguard" data-bind="ptGuard" aria-label="Guard"><option value="">All guards</option>'+opts(staffList(true).filter(function(s){return ptIsMember(s)||Object.keys(S.pt.sh).some(function(k){return S.pt.sh[k].emp===s.id})}),ui.ptGuard||'',function(s){return s.id},function(s){return s.name})+'</select>':''}
function ptRep(id){
  ptLoad(ui.repFrom);
  var now=Date.now(),ix=ptIndex(),from=ui.repFrom,to=ui.repTo,gd=ui.ptGuard||'',dp=ui.dept||'',tm=function(ms){return ms?hmOf(ms):''};
  var okEmp=function(eid,dept){var s=S.staff[eid]||{};return (!gd||eid===gd)&&(!dp||(s.deptId||dept)===dp)};
  var shs=Object.keys(S.pt.sh).map(function(k){return S.pt.sh[k]}).filter(function(x){return x.day>=from&&x.day<=to&&okEmp(x.emp,x.dept)}).sort(function(a,b){return a.start-b.start});
  var pns=Object.keys(S.pn).map(function(k){return S.pn[k]}).filter(function(x){return x.day>=from&&x.day<=to&&okEmp(x.emp,x.dept)}).sort(function(a,b){return a.at-b.at});
  var stf=function(e){return S.staff[e]||{}};
  var incs=Object.keys(S.pt.inc).map(function(k){return S.pt.inc[k]}).filter(function(i){var d=dstr(i.at);return d>=from&&d<=to&&okEmp(i.emp,'')});
  if(id==='pt_pts')return {cols:['#Order','Point','Area','Latitude','Longitude','#Radius (m)','Status'],rows:ptPoints(true).map(function(p){return [p.order||'',p.name,p.site||'',p.lat!=null?p.lat:'',p.lng!=null?p.lng:'',p.radius||ptCfg().radius,p.active===false?'Inactive':'Active']})};
  if(id==='pt_att')return {cols:['Date','Guard','Staff no','Department','Duty on','Duty off','#Hours','#Punches','#Rounds due','#Missed','#Compliance %','Handover note'],rows:shs.map(function(x){var p=ix[x.id]||[],r=ptRounds(x,p,now),e=x.end||now;return [x.day,x.name,stf(x.emp).code||'',deptName(stf(x.emp).deptId||x.dept),tm(x.start),x.end?tm(x.end):'On duty',((e-x.start)/3600000).toFixed(1),p.length,r.exp,r.miss.length,r.exp?Math.round(r.done*100/r.exp):100,x.endNote||'']})};
  if(id==='pt_sum'){
    var by={};shs.forEach(function(x){var o=by[x.emp]||(by[x.emp]={d:0,h:0,p:0,e:0,m:0,l:0,i:0,days:{}}),p=ix[x.id]||[],r=ptRounds(x,p,now),I=ptIv(x),G=ptGr(x),prev=x.start;o.d++;o.h+=((x.end||now)-x.start)/3600000;o.p+=p.length;o.e+=r.exp;o.m+=r.miss.length;o.days[x.day]=1;p.forEach(function(q){if(q.at-prev>I+G)o.l++;prev=q.at})});
    incs.forEach(function(i){var o=by[i.emp]||(by[i.emp]={d:0,h:0,p:0,e:0,m:0,l:0,i:0,days:{}});o.i++});
    var rows=Object.keys(by).map(function(k){var o=by[k],s=stf(k);return [s.name||k,s.code||'',deptName(s.deptId),Object.keys(o.days).length,o.d,o.h.toFixed(1),o.p,o.e,o.m,o.l,o.e?Math.round((o.e-o.m)*100/o.e):100,o.i]}).sort(function(a,b){return String(a[0]).localeCompare(String(b[0]))});
    return {cols:['Guard','Staff no','Department','#Days on duty','#Duties','#Hours','#Punches','#Rounds due','#Missed','#Late punches','#Compliance %','#Incidents reported'],rows:rows};
  }
  if(id==='pt_punch'){
    var prevBy={};
    var rows2=pns.map(function(p){var pv=prevBy[p.sh],sh=S.pt.sh[p.sh],base=pv||(sh?sh.start:0),I=sh?ptIv(sh):ptIv({}),G=sh?ptGr(sh):ptGr({}),gap=base?Math.round((p.at-base)/60000):'';prevBy[p.sh]=p.at;
      return [p.day,tm(p.at),p.name||stf(p.emp).name,deptName(stf(p.emp).deptId||p.dept),p.ptn||ptPtName(p.pt),p.how==='gps'?'Location':p.how==='manual'?'Entered by supervisor':'QR code',gap,!base?'':pv?(p.at-pv>I+G?'Late':'On time'):(p.at-base>I+G?'Late first punch':'First punch'),p.ok===true?'On the point':p.ok===false?'Away '+p.dist+' m':p.gps?'Located':'No fix',p.note||'']});
    return {cols:['Date','Time','Guard','Department','Patrol point','Method','#Minutes since last','Timing','Location','Note'],rows:rows2};
  }
  if(id==='pt_missed'){
    var rows3=[];shs.forEach(function(x){var p=ix[x.id]||[],r=ptRounds(x,p,now),I=ptIv(x),G=ptGr(x),s=stf(x.emp),prev=x.start;
      r.miss.forEach(function(m){rows3.push([x.day,x.name,deptName(s.deptId||x.dept),'Missed',tm(m.from)+' to '+tm(m.to),'','Round '+m.n+' had no punch'])});
      p.forEach(function(q){var gap=q.at-prev;if(gap>I+G)rows3.push([x.day,x.name,deptName(s.deptId||x.dept),'Late',tm(prev)+' to '+tm(q.at),Math.round(gap/60000),'Punched '+Math.round((gap-I)/60000)+' min after it was due']);prev=q.at})});
    rows3.sort(function(a,b){return a[0]<b[0]?-1:a[0]>b[0]?1:String(a[4])<String(b[4])?-1:1});
    return {cols:['Date','Guard','Department','Result','Between','#Gap (min)','Detail'],rows:rows3};
  }
  if(id==='pt_cover'){
    var cv={};pns.forEach(function(p){var o=cv[p.pt]||(cv[p.pt]={n:0,g:{},last:0,off:0});o.n++;o.g[p.emp]=1;o.last=Math.max(o.last,p.at);if(p.ok===false)o.off++});
    return {cols:['Point','Area','#Punches','#Guards','Last punch','#Away from point','Result'],rows:ptPoints().map(function(p){var o=cv[p.id]||{n:0,g:{},last:0,off:0};return [p.name,p.site||'',o.n,Object.keys(o.g).length,o.last?dstr(o.last)+' '+tm(o.last):'',o.off,o.n?'Visited':'Not visited']})};
  }
  if(id==='pt_inc'){
    return {cols:['Number','Date','Time','Type','Severity','Place','Reported by','Department','Status','Police informed','Action taken','Closed on','Description'],rows:incs.sort(function(a,b){return a.at-b.at}).map(function(i){var s=stf(i.emp);return [i.no||'',dstr(i.at),tm(i.at),i.type,(PT_SEV.filter(function(x){return x[0]===i.sev})[0]||[0,i.sev])[1],i.place||'',i.name||s.name||'',deptName(s.deptId),(PT_ST.filter(function(x){return x[0]===i.status})[0]||[0,i.status])[1],i.police?'Yes':'No',i.action||'',i.closedAt?dstr(i.closedAt):'',i.desc||'']})};
  }
  if(id==='pt_incsum'){
    var bt={};incs.forEach(function(i){var o=bt[i.type]||(bt[i.type]={t:0,low:0,medium:0,high:0,critical:0,open:0,closed:0});o.t++;o[i.sev]=(o[i.sev]||0)+1;if(i.status==='closed')o.closed++;else o.open++});
    var rows4=Object.keys(bt).sort().map(function(k){var o=bt[k];return [k,o.t,o.low,o.medium,o.high,o.critical,o.open,o.closed]}),tot=['Total',0,0,0,0,0,0,0];rows4.forEach(function(r){for(var i=1;i<8;i++)tot[i]+=r[i]});if(rows4.length)rows4.push(tot);
    return {cols:['Incident type','#Total','#Low','#Medium','#High','#Critical','#Not closed','#Closed'],rows:rows4};
  }
  return {cols:[],rows:[]};
}

/* ---------- reminders and clicks ---------- */
var ptLastK='';
setInterval(function(){
  var c=$('#ptCount');if(!c||ui.view!=='patrol')return;
  var due=+c.dataset.due,now=Date.now();c.textContent=ptClockTxt(due-now);
  var sh=ptMyDuty();if(!sh)return;
  var st=ptState(sh,ptIndex()[sh.id]||[],now);
  if(st.k!==c.dataset.k){
    if(st.k!=='ok'&&ptLastK!==sh.id+st.k){ptLastK=sh.id+st.k;try{navigator.vibrate&&navigator.vibrate([300,150,300,150,300])}catch(e){}try{var A=window.AudioContext||window.webkitAudioContext,a=new A(),o=a.createOscillator();o.connect(a.destination);o.frequency.value=st.k==='over'?660:880;o.start();setTimeout(function(){o.stop();a.close()},500)}catch(e){}}
    sched();
  }
},1000);
setInterval(function(){if(ui.view==='patrol'&&ptOfficer()&&(ui.tab.pt==='board'||!ui.tab.pt))sched()},20000);
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  if(a.indexOf('pt')!==0)return;
  if(a==='ptStart')ptStart();
  else if(a==='ptEnd')ptEndDlg();
  else if(a==='ptForceEnd')ptForceEnd(id);
  else if(a==='ptScan')ptScan();
  else if(a==='ptCode')ptCodeDlg();
  else if(a==='ptGps')ptGps();
  else if(a==='ptManual')ptManualDlg(id);
  else if(a==='ptIncNew')ptIncDlg();
  else if(a==='ptIncView')ptIncView(id);
  else if(a==='ptPtNew')ptPtDlg();
  else if(a==='ptPtEdit')ptPtDlg(id);
  else if(a==='ptPtQr')ptQrDlg(id);
  else if(a==='ptPtPrint')ptPrintLabels(ptPoints().filter(function(p){return p.tok}));
  else if(a==='ptPrintOne'){var p=S.pt.pts[id];if(p)ptPrintLabels([Object.assign({id:id},p)])}
  else if(a==='ptNewTok')ptNewTok(id);
  else if(a==='ptHere'){getFix().then(function(f){if(!f){toast('Location is not available on this device.');return}$('#ptLat').value=f.lat.toFixed(6);$('#ptLng').value=f.lng.toFixed(6);toast('Location filled in (±'+f.acc+' m).')})}
  else if(a==='ptReports'){ui.view='reports';ui.rep='pt_punch';render();window.scrollTo(0,0)}
});
document.addEventListener('submit',function(ev){var f=ev.target;if(f.id==='ptCfgForm')ptSaveCfg(new FormData(f),f)});
function ptBadge(){if(!ptOfficer())return 0;var now=Date.now(),ix=ptIndex(),n=0;ptTeam().forEach(function(s){var sh=ptDutyOf(s.id);if(sh&&ptState(sh,ix[sh.id]||[],now).k==='over')n++});Object.keys(S.pt.inc).forEach(function(k){if(S.pt.inc[k].status==='open')n++});return n}
