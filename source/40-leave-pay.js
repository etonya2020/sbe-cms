
/* ================= leaves ================= */
function leaveList(){
  return Object.keys(S.leaves).map(function(k){return S.leaves[k]}).filter(function(l){return inScope(l.empId)||(hasRight('leave')&&!S.staff[l.empId])}).sort(function(a,b){return a.from<b.from?1:a.from>b.from?-1:0});
}
function leaveRow(l,acts){
  var s=S.staff[l.empId],cl={approved:'ok',pending:'warn',rejected:'bad',cancelled:'off'}[l.status]||'off';
  return '<tr><td>'+(s?who(s):'<div class="who"><span class="av">?</span><div>'+esc(l.empName||'Removed employee')+'</div></div>')+'</td><td>'+esc(ltName(l.type))+(l.reason?'<small>'+esc(l.reason)+'</small>':'')+'</td><td class="mono">'+esc(l.from)+(l.to!==l.from?' to '+esc(l.to):'')+'</td><td class="num">'+l.days+'</td><td><span class="pill '+cl+'"><i></i>'+esc(l.status[0].toUpperCase()+l.status.slice(1))+'</span>'+(l.by?'<small>by '+esc(l.by)+(l.comment?': '+esc(l.comment):'')+'</small>':'')+'</td><td style="text-align:right;white-space:nowrap">'+(acts?acts(l):'')+'</td></tr>';
}
function canDecide(l){var me=curEmp();return (level()>=2||hasRight('leave'))&&inScope(l.empId)&&(sess.dev||!me||l.empId!==me.id)}
function vLeaves(){
  var tab=ui.tab.lv||'req',year=ui.lvYear,me=curEmp();
  var seg='<div class="seg" role="group" aria-label="Leave view"><button data-act="tab" data-t="lv" data-v="req" aria-pressed="'+(tab==='req')+'">Requests</button><button data-act="tab" data-t="lv" data-v="bal" aria-pressed="'+(tab==='bal')+'">Balances</button></div>';
  var act=seg+(me||level()>=3?'<button class="btn primary" data-act="newLeave">New request</button>':'');
  if(tab==='req'){
    var st=ui.tab.lvSt||'',list=leaveList().filter(function(l){return !st||l.status===st});
    var rows=list.map(function(l){return leaveRow(l,function(x){
      var o='';if(x.status==='pending'&&me&&x.empId===me.id)o+='<button class="btn sm" data-act="cancelLeave" data-id="'+x.id+'">Cancel</button> ';
      if(x.status==='pending'&&canDecide(x))o+='<button class="btn sm good" data-act="decide" data-id="'+x.id+'" data-v="approved">Approve</button> <button class="btn sm warn" data-act="decide" data-id="'+x.id+'" data-v="rejected">Decline</button>';
      return o})}).join('');
    return head('Leaves','Requests and their decisions',act)+
    '<div class="filters"><select id="lvst" data-bind="lvSt" aria-label="Status"><option value="">All statuses</option>'+opts(['pending','approved','rejected','cancelled'],st,null,function(x){return x[0].toUpperCase()+x.slice(1)})+'</select></div>'+
    (rows?tbl(['Employee','Type','Dates','#Days','Status',''],[rows]):'<div class="card empty"><p>No leave requests to show.</p>'+(me?'<button class="btn primary" data-act="newLeave">Request leave</button>':'')+'</div>');
  }
  var types=LT.filter(function(t){return t.id!=='weeklyoff'&&t.id!=='unpaid'});
  var rows2=scopeStaff().map(function(s){
    return '<tr><td>'+who(s)+'</td>'+types.map(function(t){var b=balanceOf(s,t.id,year);
      if(t.acc)return '<td class="num">'+b.bal+'</td>';
      if(b.ent)return '<td class="num">'+b.bal+' / '+b.ent+(b.pend?'<small>'+b.pend+' pending</small>':'')+'</td>';
      return '<td class="num">'+b.used+' taken'+(b.pend?'<small>'+b.pend+' pending</small>':'')+'</td>'}).join('')+
    '<td class="num">'+leaveUsed(s.id,'weeklyoff',year)+'</td><td class="num">'+leaveUsed(s.id,'unpaid',year)+'</td></tr>'}).join('');
  return head('Leave balances','Days left of the yearly allowance, for '+year,act)+
  '<div class="filters"><select id="lvy" data-bind="lvYear" aria-label="Year">'+opts([String(new Date().getFullYear()),String(new Date().getFullYear()-1)],year)+'</select></div>'+
  tbl(['Employee'].concat(types.map(function(t){return '#'+t.name})).concat(['#Weekly-off taken','#Unpaid taken']),[rows2||'<tr><td colspan="8">No employees.</td></tr>'])+
  '<p class="sub">Annual, sick, maternity and study allowances are set in System setup. Accumulated weekly-off grows when someone works on their fixed weekly-off day, plus any opening balance HR sets on their profile.</p>';
}
function daysBetween(a,b){return Math.max(1,Math.round((pd(b)-pd(a))/86400000)+1)}
function leaveForm(){
  var me=curEmp(),l=level(),who2=(l>=3||hasRight('leave'))?staffList():l===2?scopeStaff():[me];
  if(!who2.length||!who2[0]){toast('No employee to request leave for.');return}
  openModal('New leave request',
   (who2.length>1?'<label class="f">Employee<select name="empId">'+opts(who2,me?me.id:'',function(x){return x.id},function(x){return x.name})+'</select></label>':'<input type="hidden" name="empId" value="'+esc(who2[0].id)+'"><p class="sub">Requesting for <b>'+esc(who2[0].name)+'</b></p>')+
   '<label class="f">Leave type<select name="type">'+opts(LT,'annual',function(t){return t.id},function(t){return t.name})+'</select></label>'+
   '<div class="row3"><label class="f">From<input name="from" type="date" required value="'+todayS()+'"></label><label class="f">To<input name="to" type="date" required value="'+todayS()+'"></label><label class="f">Days<input name="days" type="number" min="0.5" step="0.5" value="1" required></label></div>'+
   '<label class="f">Reason<input name="reason"></label>'+(l>=3?'<label class="chk"><input type="checkbox" name="approved">Record as already approved</label>':''),
   async function(fd){
     var f=fd.get('from'),t=fd.get('to'),id=fd.get('empId'),type=fd.get('type'),days=Number(fd.get('days'))||daysBetween(f,t),s=S.staff[id];
     if(!s||t<f){toast(!s?'Pick an employee.':'The end date is before the start date.');return}
     var clash=Object.keys(S.leaves).map(function(k){return S.leaves[k]}).filter(function(x){return x.empId===id&&(x.status==='pending'||x.status==='approved')&&x.from<=t&&f<=x.to})[0];
     if(clash){toast('That overlaps another request ('+ltName(clash.type)+', '+clash.from+' to '+clash.to+').');return}
     var b=balanceOf(s,type,f.slice(0,4));
     if(b.bal!==null&&days>b.bal-(b.pend||0)&&!fd.get('approved')){toast('Not enough '+ltName(type).toLowerCase()+' left: '+(b.bal-(b.pend||0))+' day(s) available.');return}
     var ap=!!fd.get('approved'),lid='l'+uid();
     var doc={id:lid,empId:id,empName:s.name,type:type,from:f,to:t,days:days,reason:String(fd.get('reason')||'').trim(),status:ap?'approved':'pending',by:ap?actor():'',comment:ap?'Recorded by HR':'',created:Date.now(),decided:ap?Date.now():0};
     try{await put('leaves/'+lid,doc);await auditLog(ap?'Leave recorded':'Leave requested',s.name+' · '+ltName(type)+' · '+f+' to '+t+' · '+days+' d');closeModal();toast(ap?'Leave recorded.':'Request sent for approval.')}catch(e){fail(e)}
   },{ok:'Submit'});
}
async function cancelLeave(id){var l=S.leaves[id];if(!l)return;try{await put('leaves/'+id,Object.assign({},l,{status:'cancelled',by:actor(),decided:Date.now()}));await auditLog('Leave cancelled',(l.empName||'')+' · '+l.from);toast('Request cancelled.')}catch(e){fail(e)}}
function decideForm(id,v){
  var l=S.leaves[id];if(!l)return;
  if(v==='pending'){return decideWrite(id,v,'')}
  if(!canDecide(l)){toast(l.empId===(curEmp()||{}).id?'You cannot decide your own request.':'You can only decide requests in your department.');return}
  var s=S.staff[l.empId];
  openModal((v==='approved'?'Approve':'Decline')+' leave','<p><b>'+esc(s?s.name:l.empName)+'</b> · '+esc(ltName(l.type))+' · '+esc(l.from)+(l.to!==l.from?' to '+esc(l.to):'')+' · '+l.days+' day(s)</p>'+(l.reason?'<p class="sub">Reason: '+esc(l.reason)+'</p>':'')+'<label class="f">Comment'+(v==='rejected'?'<small>Required when declining</small>':'<small>Optional</small>')+'<input name="comment"'+(v==='rejected'?' required':'')+'></label>',
   async function(fd){await decideWrite(id,v,String(fd.get('comment')||'').trim());closeModal()},{ok:v==='approved'?'Approve':'Decline',danger:v==='rejected'});
}
async function decideWrite(id,v,comment){
  var l=S.leaves[id];
  try{await put('leaves/'+id,Object.assign({},l,{status:v,by:v==='pending'?'':actor(),comment:comment,decided:v==='pending'?0:Date.now()}));await auditLog('Leave '+(v==='pending'?'reopened':v),(l.empName||'')+' · '+ltName(l.type)+' · '+l.from+' to '+l.to+(comment?' · '+comment:''));toast('Leave '+(v==='pending'?'reopened':v)+'.')}catch(e){fail(e)}
}
function vApprovals(){
  var tab=ui.tab.ap||'pend',pend=pendingFor(),me=curEmp();
  var seg='<div class="seg" role="group" aria-label="Approvals"><button data-act="tab" data-t="ap" data-v="pend" aria-pressed="'+(tab==='pend')+'">Waiting ('+pend.length+')</button><button data-act="tab" data-t="ap" data-v="hist" aria-pressed="'+(tab==='hist')+'">Decided</button></div>';
  var mine=Object.keys(S.leaves).map(function(k){return S.leaves[k]}).filter(function(l){return l.status==='pending'&&me&&l.empId===me.id}).length;
  var body;
  if(tab==='pend'){
    var rows=pend.sort(function(a,b){return a.from<b.from?-1:1}).map(function(l){
      var s=S.staff[l.empId],clash=Object.keys(S.leaves).map(function(k){return S.leaves[k]}).filter(function(x){var o=S.staff[x.empId];return x.id!==l.id&&x.status==='approved'&&o&&s&&o.deptId===s.deptId&&x.from<=l.to&&l.from<=x.to}).length;
      var b=s?balanceOf(s,l.type,l.from.slice(0,4)):{};
      return leaveRow(l,function(x){return '<button class="btn sm good" data-act="decide" data-id="'+x.id+'" data-v="approved">Approve</button> <button class="btn sm warn" data-act="decide" data-id="'+x.id+'" data-v="rejected">Decline</button>'}).replace('</td><td style="text-align:right','<small>'+(b.bal!=null?b.bal+' day(s) left':'')+(clash?(b.bal!=null?' · ':'')+clash+' colleague(s) in the department away then':'')+'</small></td><td style="text-align:right')}).join('');
    body=rows?tbl(['Employee','Type','Dates','#Days','Status',''],[rows]):'<div class="card empty"><p>No leave requests are waiting for a decision.</p></div>';
  }else{
    var h=leaveList().filter(function(l){return l.status==='approved'||l.status==='rejected'}).slice(0,150);
    body=h.length?tbl(['Employee','Type','Dates','#Days','Status',''],[h.map(function(l){return leaveRow(l,function(x){return hasRight('leave')?'<button class="btn sm" data-act="decide" data-id="'+x.id+'" data-v="pending">Reopen</button>':''})}).join('')]):'<div class="card empty"><p>No decisions yet.</p></div>';
  }
  return head('Leave approvals',level()===2?'Requests from your department':'Requests from all departments',seg)+(mine?'<div class="note info"><span>You have a request of your own waiting. Someone else has to decide it.</span></div>':'')+body;
}

/* ================= payroll ================= */
function runTotals(lines){var t={gross:0,earned:0,paye:0,nssf:0,shif:0,ahl:0,adv:0,oth:0,wel:0,net:0,unwDed:0,erN:0,erA:0,nita:0};lines.forEach(function(L){t.gross+=L.gross;t.earned+=L.earned;t.unwDed+=L.unwDed;t.paye+=L.paye;t.nssf+=L.nssf;t.shif+=L.shif;t.ahl+=L.ahl;t.adv+=L.adv;t.oth+=L.oth;t.wel+=(L.wel||0);t.net+=L.net;t.erN+=L.erNssf;t.erA+=L.erAhl;if(L.earned>0)t.nita+=L.nita});return t}
function vPayroll(){
  var m=ui.mon,g=pgSel(),list=filtered().filter(pgMatch),run=S.runs[runKey(m,g)]||{},fin=!!run.final,cur=S.cfg.currency;
  if(!staffList().length)return head('Payroll')+emptyStaff();
  var lines=list.map(function(s){return calcPay(s,m)}),T=runTotals(lines);
  var prov=m>=monthOf(todayS())&&!fin;
  var rows=lines.map(function(L){
    return '<tr><td>'+esc(L.name)+'<small>'+(L.type==='daily'?'Daily '+money(L.rate)+' × '+L.paidDays+' d':'Monthly')+'</small></td><td class="num">'+money(L.basic)+'</td><td class="num">'+money(L.allowTot+L.addl)+'</td><td class="num"><b>'+money(L.gross)+'</b></td><td class="num">'+L.unworked+'</td><td class="num">'+money(L.unwDed)+'</td><td class="num">'+money(L.paye)+'</td><td class="num">'+money(L.nssf)+'</td><td class="num">'+money(L.shif)+'</td><td class="num">'+money(L.ahl)+'</td><td class="num">'+money(L.adv+L.oth+(L.wel||0))+'</td><td class="num"><b>'+money(L.net)+'</b></td><td style="text-align:right;white-space:nowrap">'+(fin?'':'<button class="btn sm" data-act="adjust" data-id="'+L.id+'">Adjust</button> ')+'<button class="btn sm" data-act="payslip" data-id="'+L.id+'">Payslip</button></td></tr>'}).join('');
  var tot='<tr class="total"><td>Total ('+lines.length+')</td><td class="num"></td><td class="num"></td><td class="num">'+money(T.gross)+'</td><td class="num"></td><td class="num">'+money(T.unwDed)+'</td><td class="num">'+money(T.paye)+'</td><td class="num">'+money(T.nssf)+'</td><td class="num">'+money(T.shif)+'</td><td class="num">'+money(T.ahl)+'</td><td class="num">'+money(T.adv+T.oth+T.wel)+'</td><td class="num">'+money(T.net)+'</td><td></td></tr>';
  var noPay=Object.keys(S.pay).length===0;
  var grpCtl=(pgList().length?'<select id="pgsel" data-bind="pg" aria-label="Payroll group">'+opts([{id:'',name:'Main payroll'}].concat(pgList()),g,function(x){return x.id},function(x){return x.name})+'</select>':'')+(level()>=3?'<button class="btn" data-act="pgManage">Payroll groups</button>':'')+(level()>=3&&pgList().length?'<button class="btn" data-act="pgAssign">Assign staff</button>':'');
  return head('Payroll'+(pgList().length?' · '+pgName(g):''),esc(monLabel(m))+' · '+(fin?'<b>Finalised</b>':'Draft, recalculated live'),
   grpCtl+'<select id="mon" data-bind="mon" aria-label="Month">'+opts(monthOptions(),m,null,monLabel)+'</select><button class="btn" data-act="csvPayroll">Download CSV</button><button class="btn" data-act="allSlips" data-v="a4">All payslips A4 (PDF)</button><button class="btn" data-act="allSlips" data-v="receipt">All payslips receipt (PDF)</button>'+(fin?'<button class="btn" data-act="reopenRun">Reopen</button>':'<button class="btn primary" data-act="finalRun">Finalise payroll</button>'))+
  (noPay?'<div class="note"><span>No pay details are visible. Add basic pay and allowances on each employee, and make sure you have Editor access to this page.</span></div>':'')+
  (prov?'<div class="note info"><span>This month is not over. Unworked days are counted up to today, and pay will change as attendance and leave are recorded.</span></div>':'')+
  '<div class="stats">'+stat('Gross pay',money(T.gross),esc(cur))+stat('Statutory',money(T.paye+T.nssf+T.shif+T.ahl),'PAYE, NSSF, SHIF, housing levy')+stat('Advances and other',money(T.adv+T.oth+T.wel),'deducted')+stat('Net pay',money(T.net),'payable to staff')+stat('Employer cost on top',money(T.erN+T.erA+T.nita),'NSSF, housing levy, NITA')+'</div>'+
  '<div class="filters">'+filterBar()+'</div>'+
  tbl(['Employee','#Basic','#Allowances','#Gross','#Unworked days','#Less unworked','#PAYE','#NSSF','#SHIF','#Housing levy','#Advances, other','#Net pay',''],[rows+tot])+
  '<p class="sub">Gross = basic + other allowances. Unworked days (absent days and unpaid leave) are deducted at gross ÷ '+S.cfg.payDays+' per day. PAYE, NSSF, SHIF and housing levy are worked out on the pay left after that, then advances and other deductions come off. Daily-rate staff are paid for days worked and paid leave. Rates are in System setup.</p>';
}
function adjustForm(id){
  var s=S.staff[id],m=ui.mon,rk=runKey(m,pgOf(id)),a=((S.runs[rk]||{}).adj||{})[id]||{};
  openModal('Adjustments: '+s.name,'<p class="sub">'+esc(monLabel(m))+'</p><div class="row2"><label class="f">Additional earnings<small>Bonus, overtime paid</small><input name="addl" type="number" step="any" min="0" value="'+esc(a.addl||'')+'"></label><label class="f">Salary advance<input name="adv" type="number" step="any" min="0" value="'+esc(a.adv||'')+'"></label></div><div class="row2"><label class="f">Other deduction<input name="oth" type="number" step="any" min="0" value="'+esc(a.oth||'')+'"></label><label class="f">Note<small>Shown on the payslip</small><input name="note" value="'+esc(a.note||'')+'"></label></div>',
   async function(fd){var o={};o[id]={addl:Number(fd.get('addl'))||0,adv:Number(fd.get('adv'))||0,oth:Number(fd.get('oth'))||0,note:String(fd.get('note')||'')};
     try{await merge('runs/'+rk,{month:m,group:pgOf(id),adj:o});await auditLog('Payroll adjustment',s.name+' · '+m+' · adv '+o[id].adv+', other '+o[id].oth+', extra '+o[id].addl);closeModal();toast('Saved')}catch(e){fail(e)}});
}
function finalRun(){
  var m=ui.mon,g=pgSel(),rk=runKey(m,g),all=staffList().filter(function(s){return s.start<=m+'-31'&&pgMatch(s)});
  openModal('Finalise '+monLabel(m)+(pgList().length?' · '+pgName(g):'')+'?','<p>This freezes pay for '+all.length+' employees'+(pgList().length?' in '+esc(pgName(g)):'')+' using today\'s attendance, leave and rates. Later changes will not alter these figures unless you reopen the payroll.</p>',
   async function(){var lines={};all.forEach(function(s){lines[s.id]=calcPay(s,m,true)});
     try{var run=Object.assign({},S.runs[rk]||{},{month:m,group:g,final:true,lines:lines,at:Date.now(),by:actor()});await put('runs/'+rk,run);await wfSettleRun(m,true,all.map(function(s){return s.id}));await auditLog('Payroll finalised',m+(pgList().length?' · '+pgName(g):'')+' · '+all.length+' employees');closeModal();toast('Payroll finalised.')}catch(e){fail(e)}},{ok:'Finalise'});
}
function reopenRun(){
  var m=ui.mon,g=pgSel(),rk=runKey(m,g),ids=staffList().filter(pgMatch).map(function(s){return s.id});
  openModal('Reopen '+monLabel(m)+'?','<p>Pay will be recalculated from live data again. Payslips already given out may no longer match.</p>',
   async function(){var run=Object.assign({},S.runs[rk]||{},{final:false});delete run.lines;try{await put('runs/'+rk,run);await wfSettleRun(m,false,ids);await auditLog('Payroll reopened',m+(pgList().length?' · '+pgName(g):''));closeModal();toast('Payroll reopened.')}catch(e){fail(e)}},{ok:'Reopen',danger:true});
}
function slipHtml(L,m,size){
  var cur=S.cfg.currency,r=function(a,b,bold){return '<tr><td>'+(bold?'<b>':'')+esc(a)+(bold?'</b>':'')+'</td><td class="num">'+(bold?'<b>':'')+money(b)+(bold?'</b>':'')+'</td></tr>'};
  var e='',d='',totalD=L.paye+L.nssf+L.shif+L.ahl+L.adv+L.oth+(L.wel||0);
  e+=r(L.type==='daily'?'Basic pay ('+L.paidDays+' days × '+money(L.rate)+')':'Basic pay',L.basic);
  (L.allow||[]).forEach(function(x){if(x.a)e+=r(x.n,x.a)});
  if(L.addl)e+=r('Additional earnings',L.addl);
  e+=r('Gross pay',L.gross,true);
  if(L.unwDed)e+=r('Less unworked days ('+L.unworked+')',-L.unwDed);
  e+=r('Pay for deductions',L.earned,true);
  d+=r('PAYE (tax '+money(L.tax)+' less relief '+money(L.relief)+')',L.paye);d+=r('NSSF',L.nssf);d+=r('SHIF',L.shif);d+=r('Affordable housing levy',L.ahl);
  if(L.adv)d+=r('Salary advance',L.adv);if(L.wel)d+=r('Welfare contribution (advance on welfare)',L.wel);if(L.oth)d+=r('Other deductions'+(L.othNote?' ('+L.othNote+')':''),L.oth);
  d+=r('Total deductions',totalD,true);
  return '<div class="slip'+(size==='receipt'?' rcpt':'')+'"><div>'+logoTag('slipl')+'<h3>'+esc(S.cfg.org)+'</h3>'+(curBrand().motto?'<span class="sub"><em>'+esc(curBrand().motto)+'</em></span><br>':'')+'<span class="sub">Payslip for '+esc(monLabel(m))+(L.final?'':' (draft)')+'</span></div><div class="kv"><div><span>Employee</span> '+esc(L.name)+'</div><div><span>Staff no</span> '+esc(L.code)+'</div><div><span>Department</span> '+esc(deptName(L.deptId))+'</div>'+(L.grp?'<div><span>Payroll</span> '+esc(L.grp)+'</div>':'')+'<div><span>Job title</span> '+esc(L.title)+'</div><div><span>ID number</span> '+esc(L.idNo||'–')+'</div><div><span>KRA PIN</span> '+esc(L.kra||'–')+'</div><div><span>NSSF no</span> '+esc(L.nssfNo||'–')+'</div><div><span>SHA no</span> '+esc(L.shifNo||'–')+'</div></div>'+
  '<div class="two"><div><b>Earnings ('+esc(cur)+')</b><table><tbody>'+e+'</tbody></table></div><div><b>Deductions ('+esc(cur)+')</b><table><tbody>'+d+'</tbody></table></div></div><div class="netbox"><span>Net pay</span><span>'+esc(cur)+' '+money(L.net)+'</span></div><p class="sub" style="margin:0">Employer contributions: NSSF '+money(L.erNssf)+', housing levy '+money(L.erAhl)+', NITA '+money(L.earned>0?L.nita:0)+'. This payslip is computer generated.</p><p class="sub devline" style="margin:0;text-align:center;border-top:3px solid '+(curBrand().gold||'#B8860B')+';padding-top:6px">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</p></div>';
}
function slipRows(L){
  var e=[['Basic pay'+(L.type==='daily'?' ('+L.paidDays+' d x '+money(L.rate)+')':''),L.basic]];(L.allow||[]).forEach(function(x){if(x.a)e.push([x.n,x.a])});if(L.addl)e.push(['Additional earnings',L.addl]);e.push(['GROSS PAY',L.gross,1]);if(L.unwDed)e.push(['Less unworked days ('+L.unworked+')',-L.unwDed]);e.push(['PAY FOR DEDUCTIONS',L.earned,1]);
  var d=[['PAYE (tax '+money(L.tax)+' - relief '+money(L.relief)+')',L.paye],['NSSF',L.nssf],['SHIF',L.shif],['Affordable housing levy',L.ahl]];if(L.adv)d.push(['Salary advance',L.adv]);if(L.wel)d.push(['Welfare contribution (advance)',L.wel]);if(L.oth)d.push(['Other'+(L.othNote?' ('+L.othNote+')':''),L.oth]);d.push(['TOTAL DEDUCTIONS',L.paye+L.nssf+L.shif+L.ahl+L.adv+L.oth+(L.wel||0),1]);
  var kv=[['Employee',L.name],['Staff no',L.code],['Department',deptName(L.deptId)],].concat(L.grp?[['Payroll',L.grp]]:[]).concat([['Job title',L.title],['ID number',L.idNo||'-'],['KRA PIN',L.kra||'-'],['NSSF no',L.nssfNo||'-'],['SHA no',L.shifNo||'-']]);
  return {e:e,d:d,kv:kv};
}
/* receipt: 80 mm wide, as long as it needs to be. Returns the y position at the end. */
function slipRcptDraw(doc,L,m){
  var X=4,R=76,CX=40,y=5,cur=S.cfg.currency,col=pdfCol(),rows=slipRows(L);
  var T=function(t,x,yy,al){doc.text(String(t),x,yy,al?{align:al}:undefined)},B=function(){doc.setFont('courier','bold')},N=function(){doc.setFont('courier','normal')};
  var cut=function(s,n){s=String(s==null?'':s);return s.length>n?s.slice(0,n-1)+'.':s};
  var rule=function(){doc.setDrawColor(0);doc.setLineWidth(.2);if(doc.setLineDashPattern)doc.setLineDashPattern([.7,.7],0);doc.line(X,y,R,y);if(doc.setLineDashPattern)doc.setLineDashPattern([],0);y+=3.2};
  var lg=pdfLogo(doc,CX,y,36,14,'c');if(lg[1])y+=lg[1]+2;
  B();doc.setFontSize(10);doc.splitTextToSize(String(S.cfg.org||''),R-X).forEach(function(s){T(s,CX,y+2,'center');y+=4.4});
  N();doc.setFontSize(8);T('PAYSLIP '+monLabel(m)+(L.final?'':' (draft)'),CX,y+1.5,'center');y+=5;rule();
  doc.setFontSize(8);rows.kv.forEach(function(p){N();T(p[0],X,y);B();T(cut(p[1],24),R,y,'right');y+=3.7});y+=.5;rule();
  B();T('EARNINGS ('+cur+')',X,y);y+=4;rows.e.forEach(function(p){p[2]?B():N();T(cut(p[0],26),X,y);T(money(p[1]),R,y,'right');y+=3.7});y+=.5;rule();
  B();T('DEDUCTIONS ('+cur+')',X,y);y+=4;rows.d.forEach(function(p){p[2]?B():N();T(cut(p[0],26),X,y);T(money(p[1]),R,y,'right');y+=3.7});y+=.5;rule();
  B();doc.setFontSize(10);T('NET PAY',X,y+1);T(cur+' '+money(L.net),R,y+1,'right');y+=5;doc.setFontSize(8);rule();
  N();doc.setFontSize(7);doc.splitTextToSize('Employer: NSSF '+money(L.erNssf)+', housing levy '+money(L.erAhl)+', NITA '+money(L.earned>0?L.nita:0),R-X).forEach(function(s){T(s,X,y);y+=3});
  T('Computer generated payslip. No signature required.',CX,y+.5,'center');y+=4;
  doc.setDrawColor.apply(doc,col.g);doc.setLineWidth(.6);doc.line(X,y,R,y);doc.setLineWidth(.2);y+=3;doc.setFontSize(6);doc.splitTextToSize(COPYLINE()+' '+DEVLINE,R-X).forEach(function(s){T(s,CX,y,'center');y+=2.6});
  return y+3;
}
function slipA4Draw(doc,L,m){
  var W=210,X=15,y=20,cur=S.cfg.currency,col=pdfCol(),rows=slipRows(L);
  var T=function(t,x,yy,al){doc.text(String(t),x,yy,al?{align:al}:undefined)},B=function(){doc.setFont('helvetica','bold')},N=function(){doc.setFont('helvetica','normal')};
  pdfLogo(doc,W-X,10,45,22,'r');
  B();doc.setFontSize(16);doc.setTextColor.apply(doc,col.a);T(S.cfg.org,X,y);doc.setTextColor(0);N();doc.setFontSize(11);T('PAYSLIP  '+monLabel(m)+(L.final?'':'  (draft)'),X,y+7);y+=14;doc.setDrawColor.apply(doc,col.g);doc.setLineWidth(.8);doc.line(X,y,W-X,y);doc.setLineWidth(.2);doc.setDrawColor(130);y+=7;
  doc.setFontSize(10);rows.kv.forEach(function(p,i){var x=i%2?W/2+5:X,yy=y+Math.floor(i/2)*6;N();doc.setTextColor(100);T(p[0],x,yy);doc.setTextColor(0);B();T(p[1],x+28,yy)});
  y+=Math.ceil(rows.kv.length/2)*6+6;doc.line(X,y,W-X,y);y+=8;
  B();doc.setFontSize(11);T('Earnings ('+cur+')',X,y);T('Deductions ('+cur+')',W/2+5,y);y+=3;doc.line(X,y,W/2-5,y);doc.line(W/2+5,y,W-X,y);y+=6;doc.setFontSize(10);
  var yy=y;rows.e.forEach(function(p){p[2]?B():N();T(p[0],X,yy);T(money(p[1]),W/2-6,yy,'right');yy+=6});
  var y2=y;rows.d.forEach(function(p){p[2]?B():N();T(p[0],W/2+5,y2);T(money(p[1]),W-X,y2,'right');y2+=6});
  y=Math.max(yy,y2)+6;doc.setFillColor(223,230,243);doc.rect(X,y-6,W-2*X,12,'F');B();doc.setFontSize(13);doc.setTextColor(0);T('NET PAY',X+3,y+2);T(cur+' '+money(L.net),W-X-3,y+2,'right');y+=16;
  N();doc.setFontSize(9);doc.setTextColor(90);T('Employer contributions: NSSF '+money(L.erNssf)+', housing levy '+money(L.erAhl)+', NITA '+money(L.earned>0?L.nita:0),X,y);T('Computer generated payslip. No signature required.',X,y+6);doc.setTextColor(0);doc.setDrawColor.apply(doc,col.g);doc.setLineWidth(.8);doc.line(X,285,W-X,285);doc.setFontSize(8);doc.setTextColor(80);T(COPYLINE(),W/2,289,'center');T(DEVLINE,W/2,293,'center');doc.setTextColor(0);doc.setLineWidth(.2);
}
function slipPdf(lines,m,size){
  var J=window.jspdf&&window.jspdf.jsPDF;if(!J)return null;
  if(size==='receipt'){
    var doc=null;
    lines.forEach(function(L,idx){
      var probe=new J({unit:'mm',format:[80,3000]}),h=Math.max(60,Math.ceil(slipRcptDraw(probe,L,m)));
      if(!doc)doc=new J({unit:'mm',format:[80,h]});else doc.addPage([80,h]);
      slipRcptDraw(doc,L,m);
    });
    return doc.output('arraybuffer');
  }
  var d4=new J({unit:'mm',format:'a4'});
  lines.forEach(function(L,idx){if(idx)d4.addPage();slipA4Draw(d4,L,m)});
  return d4.output('arraybuffer');
}
var slipSizeOf=function(){return ui.slipSize==='receipt'?'receipt':'a4'};
function payslip(id){
  var s=S.staff[id];if(!s)return;var L=calcPay(s,ui.mon),sz=slipSizeOf();
  openModal('Payslip: '+s.name,'<div class="sizesw" role="group" aria-label="Payslip size"><button type="button" class="btn" data-act="slipSize" data-v="a4" data-id="'+id+'" aria-pressed="'+(sz==='a4')+'">A4 page</button><button type="button" class="btn" data-act="slipSize" data-v="receipt" data-id="'+id+'" aria-pressed="'+(sz==='receipt')+'">Receipt (80 mm)</button></div>'+slipHtml(L,ui.mon,sz),null,{wide:sz==='a4'});
  $('#dlgForm footer').insertAdjacentHTML('afterbegin','<button type="button" class="btn left" data-act="slipHtmlDl" data-id="'+id+'">Download HTML</button><button type="button" class="btn" data-act="slipPrint" data-id="'+id+'">Print</button><button type="button" class="btn primary" data-act="slipPdfDl" data-id="'+id+'">Download PDF</button>');
}
function printSlips(lines,m,size){
  $('#printsheet').innerHTML=lines.map(function(L){return '<div style="page-break-after:always;break-after:page">'+slipHtml(L,m,size)+'</div>'}).join('');
  var st=document.getElementById('pagesz');if(!st){st=document.createElement('style');st.id='pagesz';document.head.appendChild(st)}
  st.textContent='@media print{@page{size:'+(size==='receipt'?'80mm auto;margin:3mm':'A4 portrait;margin:12mm')+'}'+(size==='receipt'?'#printsheet .slip.rcpt{max-width:none}':'')+'}';
  try{window.print()}catch(e){toast('Printing is not available in this view. Use PDF instead.')}
  setTimeout(function(){$('#printsheet').innerHTML='';st.textContent=''},1500);
}
async function slipDownload(id,kind){
  var s=S.staff[id];if(!s)return;var L=calcPay(s,ui.mon),sz=slipSizeOf(),fn='payslip-'+(s.code||s.id)+'-'+ui.mon+(sz==='receipt'?'-receipt':'');
  if(kind==='pdf'){var b=slipPdf([L],ui.mon,sz);if(b)await download(fn+'.pdf',b);else toast('The PDF tool did not load. Use Download HTML instead.');return}
  await download(fn+'.html','<!doctype html><meta charset="utf-8"><title>Payslip</title><style>body{font:14px system-ui,sans-serif;max-width:'+(sz==='receipt'?'330px':'760px')+';margin:24px auto;padding:0 16px}table{width:100%;border-collapse:collapse}td{padding:4px 6px;border-bottom:1px dashed #ccc}.num{text-align:right}.two{display:grid;grid-template-columns:'+(sz==='receipt'?'1fr':'1fr 1fr')+';gap:16px}.kv{display:grid;grid-template-columns:'+(sz==='receipt'?'1fr':'repeat(2,1fr)')+';gap:4px 18px}.kv span{color:#666}.netbox{display:flex;justify-content:space-between;font-size:18px;font-weight:700;background:#dfe6f3;padding:10px 14px;border-radius:6px;margin:12px 0}.sub{color:#666}.orglogo{max-width:140px;max-height:56px}.rcpt{font-family:ui-monospace,Consolas,monospace;font-size:12px}.rcpt td{padding:1px 0;border:0}.rcpt .netbox{font-size:14px;background:none;border-radius:0;border-top:1px dashed #000;border-bottom:1px dashed #000;padding:4px 0}</style>'+slipHtml(L,ui.mon,sz));
}
async function allSlips(size){
  var m=ui.mon,lines=filtered().filter(pgMatch).map(function(s){return calcPay(s,m)}).filter(function(L){return L.gross>0||L.earned>0});
  if(!lines.length){toast('No payslips to produce for this selection.');return}
  var b=slipPdf(lines,m,size);if(!b){toast('The PDF tool did not load. Download payslips one at a time as HTML.');return}
  await download('payslips-'+m+(pgSel()?'-'+pgName(pgSel()).replace(/[^A-Za-z0-9]+/g,'_'):'')+(size==='receipt'?'-receipt':'')+'.pdf',b);
}
async function exportPayroll(){
  var m=ui.mon,r=[['Employee','Staff no','Department','Payroll group','Pay type','Rate','Days paid','Unworked days','Basic','Allowances','Additional earnings','Gross','Less unworked days','Pay for deductions','PAYE','NSSF','SHIF','Housing levy','Advances','Welfare contribution','Other deductions','Net pay','KRA PIN','NSSF no','SHA no','ID no','Employer NSSF','Employer housing levy','NITA']];
  filtered().filter(pgMatch).forEach(function(s){var L=calcPay(s,m);r.push([L.name,L.code,deptName(L.deptId),L.grp||'',L.type,L.rate,L.paidDays,L.unworked,L.basic,L.allowTot,L.addl,L.gross,L.unwDed,L.earned,L.paye,L.nssf,L.shif,L.ahl,L.adv,L.wel||0,L.oth,L.net,L.kra,L.nssfNo,L.shifNo,L.idNo,L.erNssf,L.erAhl,L.earned>0?L.nita:0])});
  await download('payroll-'+m+(pgSel()?'-'+pgName(pgSel()).replace(/[^A-Za-z0-9]+/g,'_'):'')+'.csv',csv(r));
}

/* ---------- payroll groups: set them up and place staff in them ---------- */
function pgRowHtml(g){return '<div class="pgrow" data-gid="'+esc(g.id||'')+'" style="display:flex;gap:6px;margin:6px 0"><input name="gname" value="'+esc(g.name||'')+'" maxlength="40" placeholder="e.g. Teachers" aria-label="Group name" style="flex:1"><button type="button" class="btn sm" data-act="pgDel">Remove</button></div>'}
function pgManage(){
  var L=pgList(),n={};staffList(true).forEach(function(s){var g=pgOf(s.id);n[g]=(n[g]||0)+1});
  openModal('Payroll groups','<p class="sub">Each group is run, finalised and reported on its own, with its own payslips and CSV. Examples: Teachers, Non-teaching staff, BoM staff, Casuals, Permanent. Staff who are not placed in a group stay in <b>Main payroll</b>.</p><div id="pgRows">'+L.map(pgRowHtml).join('')+'</div><button type="button" class="btn" data-act="pgAdd">Add a group</button>'+(L.length?'<p class="sub">Removing a group moves its staff back to Main payroll. Payroll already finalised for it is kept.</p>':''),
   async function(){
     var rows=[].slice.call(document.querySelectorAll('#pgRows .pgrow')),out=[],seen={'main payroll':1};
     for(var i=0;i<rows.length;i++){var nm=rows[i].querySelector('input').value.trim();if(!nm)continue;var k=nm.toLowerCase();if(seen[k]){toast('Two groups cannot have the same name ('+nm+').');return}seen[k]=1;out.push({id:rows[i].dataset.gid||'g'+uid(),name:nm})}
     try{await merge('settings/main',{pgroups:out});S.cfg.pgroups=out;if(out.length&&!out.some(function(x){return x.id===ui.pg}))ui.pg='';await auditLog('Payroll groups changed',out.map(function(x){return x.name}).join(', ')||'none');closeModal();toast(out.length?'Saved. Now place the staff in their groups.':'Saved.');if(out.length)setTimeout(pgAssign,80)}catch(e){fail(e)}
   },{ok:'Save'});
}
function pgAssign(){
  var L=pgList();if(!L.length){toast('Add a payroll group first.');return}
  var dep={};staffList(true).forEach(function(s){if(s.deptId)dep[s.deptId]=deptName(s.deptId)});
  var rows=staffList(true).filter(function(s){return s.active!==false}).map(function(s){return '<tr data-d="'+esc(s.deptId||'')+'"><td>'+esc(s.name)+'<small>'+esc(s.code||'')+'</small></td><td>'+esc(deptName(s.deptId))+'</td><td><select name="g_'+esc(s.id)+'" data-cur="'+esc(pgOf(s.id))+'">'+opts([{id:'',name:'Main payroll'}].concat(L),pgOf(s.id),function(x){return x.id},function(x){return x.name})+'</select></td></tr>'}).join('');
  openModal('Assign staff to payroll groups','<div class="filters"><select id="pgDept" aria-label="Department"><option value="">All departments</option>'+Object.keys(dep).map(function(k){return '<option value="'+esc(k)+'">'+esc(dep[k])+'</option>'}).join('')+'</select><select id="pgAll" aria-label="Group"><option value="">Main payroll</option>'+L.map(function(g){return '<option value="'+esc(g.id)+'">'+esc(g.name)+'</option>'}).join('')+'</select><button type="button" class="btn" data-act="pgSetAll">Put everyone shown in this group</button></div><div style="max-height:50vh;overflow:auto"><table><thead><tr><th>Employee</th><th>Department</th><th>Payroll group</th></tr></thead><tbody id="pgBody">'+rows+'</tbody></table></div>',
   async function(fd){
     var ch=[].slice.call(document.querySelectorAll('#pgBody select')).filter(function(x){return x.value!==x.dataset.cur});
     if(!ch.length){closeModal();return}
     try{for(var i=0;i<ch.length;i++){await merge('payroll/'+ch[i].name.slice(2),{group:ch[i].value})}await auditLog('Staff placed in payroll groups',ch.length+' employee(s)');closeModal();toast(ch.length+' employee(s) updated.')}catch(e){fail(e)}
   },{ok:'Save',wide:true});
}
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act;
  if(a==='pgManage')pgManage();
  else if(a==='pgAssign')pgAssign();
  else if(a==='pgAdd'){var d=document.createElement('div');d.innerHTML=pgRowHtml({});$('#pgRows').appendChild(d.firstChild);var i=$('#pgRows .pgrow:last-child input');if(i)i.focus()}
  else if(a==='pgDel'){var r=b.closest('.pgrow');if(r)r.remove()}
  else if(a==='pgSetAll'){var dp=$('#pgDept').value,g=$('#pgAll').value;[].slice.call(document.querySelectorAll('#pgBody tr')).forEach(function(tr){if(!dp||tr.dataset.d===dp)tr.querySelector('select').value=g})}
});
document.addEventListener('change',function(ev){if(ev.target.id==='pgDept'){var dp=ev.target.value;[].slice.call(document.querySelectorAll('#pgBody tr')).forEach(function(tr){tr.style.display=(!dp||tr.dataset.d===dp)?'':'none'})}});
