/* ================= staff welfare ================= */
var WF_REL=['Spouse','Child','Father','Mother','Brother','Sister','Grandparent','Other'];
var WF_METH=['Cash','M-Pesa','Bank','Cheque','Other'];
function wfCfg(){
  var c=S.wf.cfg||{};
  return {exists:!!S.wf.cfg,on:c.on!==false,amount:+c.amount||0,amounts:c.amounts||{},relations:(c.relations&&c.relations.length)?c.relations:WF_REL,maxBens:+c.maxBens||0,treasurer:c.treasurer||'',dueDays:c.dueDays==null?14:+c.dueDays,waitDays:+c.waitDays||0,defaultLimit:c.defaultLimit==null?3:+c.defaultLimit,selfEnrol:c.selfEnrol!==false,payInfo:c.payInfo||'',rules:c.rules||''};
}
function wfOfficer(){
  if(!hasMod('welfare')||!sess)return false;
  if(hasRight('welfare'))return true;
  var C=wfCfg(),me=curEmp();return !!(me&&C.treasurer&&C.treasurer===me.id);
}
var wfAdmin=function(){return hasMod('welfare')&&level()>=3};
var wfName=function(id,fb){return (S.staff[id]||{}).name||fb||'Former employee'};
var wfNo=function(id){return (S.staff[id]||{}).code||''};
var wfSub=function(id,fb){var n=wfNo(id);return (n?n+' \u00b7 ':'')+deptName(wfDept(id,fb))};
var wfWho=function(id,fb){var n=wfNo(id);return wfName(id,fb)+(n?' ('+n+')':'')};
var wfDept=function(id,fb){return (S.staff[id]||{}).deptId||fb||''};
function wfMemList(){return Object.keys(S.wf.mem).map(function(k){return S.wf.mem[k]}).sort(function(a,b){return wfName(a.emp,a.name).localeCompare(wfName(b.emp,b.name))})}
function wfOccList(){return Object.keys(S.wf.occ).map(function(k){return S.wf.occ[k]}).sort(function(a,b){return a.date<b.date?1:a.date>b.date?-1:(b.created||0)-(a.created||0)})}
function wfConList(){return Object.keys(S.wf.con).map(function(k){return S.wf.con[k]})}
function wfExtOf(occ){return Object.keys(S.wf.ext||{}).map(function(k){return S.wf.ext[k]}).filter(function(x){return x.occ===occ}).sort(function(a,b){return (a.d||'')<(b.d||'')?1:-1})}
function wfConsOf(occ){return wfConList().filter(function(c){return c.occ===occ}).sort(function(a,b){return wfName(a.emp,a.name).localeCompare(wfName(b.emp,b.name))})}
/* how a contribution was settled, in words the member understands */
function wfHow(c){
  var out=(c.pays||[]).map(function(p){
    if(p.m==='Salary')return 'Deducted from salary as a welfare advance ('+esc(p.ref||'payroll')+')';
    return esc(p.m||'Paid')+(p.ref?' '+esc(p.ref):'')+' · '+money(p.a)+(p.d?' on '+esc(p.d):'');
  });
  if(c.status!=='waived'&&wfBal(c)>0&&c.dedMonth)out.push('Will be deducted from your '+esc(monLabel(c.dedMonth))+' salary as a welfare advance');
  if(c.status==='waived')out.push('Waived'+(c.note?': '+esc(c.note):''));
  return out.join('<br>');
}
var wfPaid=function(c){return (c.pays||[]).reduce(function(a,p){return a+(+p.a||0)},0)};
var wfBal=function(c){return c.status==='waived'?0:Math.max(0,Math.round(((+c.amount||0)-wfPaid(c))*100)/100)};
function wfState(c){
  var o=S.wf.occ[c.occ]||{};
  if(c.status==='waived')return ['off','Waived'];
  if(wfBal(c)<=0)return ['ok','Paid'];
  if(c.dedMonth)return ['lv','Salary '+c.dedMonth];
  if(o.due&&o.due<todayS())return ['bad','Overdue'];
  return [wfPaid(c)>0?'warn':'warn',wfPaid(c)>0?'Part paid':'Due'];
}
function wfOccSum(o){
  var cs=wfConsOf(o.id),t={n:cs.length,exp:0,paid:0,waived:0,bal:0,npaid:0,nunpaid:0,fr:0,nfr:0};wfExtOf(o.id).forEach(function(x){t.fr+=(+x.amount||0);t.nfr++});
  cs.forEach(function(c){var p=wfPaid(c);t.paid+=p;if(c.status==='waived')t.waived+=(+c.amount||0);else{t.exp+=(+c.amount||0);t.bal+=wfBal(c)}if(wfBal(c)<=0&&c.status!=='waived')t.npaid++;else if(c.status!=='waived')t.nunpaid++});
  return t;
}
/* overdue, unpaid contributions that are not waiting for a salary deduction */
function wfOverdue(empId){
  var t=todayS();
  return wfConList().filter(function(c){var o=S.wf.occ[c.occ];return c.emp===empId&&o&&o.status!=='cancelled'&&c.status!=='waived'&&wfBal(c)>0&&!c.dedMonth&&o.due&&o.due<t});
}
function wfNeedBens(){var me=curEmp();if(!me||!hasMod('welfare')||!wfCfg().on)return 0;var m=S.wf.mem[me.id];return m&&m.status==='active'&&!(m.bens||[]).length?1:0}
function wfMyDue(){var me=curEmp();if(!me||!hasMod('welfare'))return 0;return wfConList().filter(function(c){var o=S.wf.occ[c.occ];return c.emp===me.id&&o&&o.status!=='cancelled'&&c.status!=='waived'&&wfBal(c)>0&&!c.dedMonth}).length}
function wfNextMonth(emp){var g=emp?pgOf(emp):'',m=monthOf(todayS());while(S.runs[runKey(m,g)]&&S.runs[runKey(m,g)].final)m=monthOf(addD(m+'-01',32));return m}
/* payroll hook: welfare contributions scheduled for this employee and month */
function wfDeduct(empId,m){
  if(!hasMod('welfare'))return 0;
  var n=0;wfConList().forEach(function(c){if(c.emp===empId&&c.dedMonth===m&&c.status==='due'){var o=S.wf.occ[c.occ];if(o&&o.status!=='cancelled')n+=wfBal(c)}});
  return Math.round(n);
}
async function wfSettleRun(m,final,ids){
  if(!hasMod('welfare'))return;
  var items=[],now=Date.now(),ref='Payroll '+m;
  wfConList().forEach(function(c){
    if(ids&&ids.indexOf(c.emp)<0)return;
    var o=S.wf.occ[c.occ];
    if(final&&c.dedMonth===m&&c.status==='due'&&o&&o.status!=='cancelled'){
      var b=wfBal(c);if(b<=0)return;var d=clone(c);d.pays=(d.pays||[]).concat([{a:b,at:now,d:todayS(),m:'Salary',ref:ref,by:actor()}]);d.paid=wfPaid(d);d.status='paid';d.viaRun=m;items.push(['welfare/'+d.id,d]);
    }else if(!final&&c.viaRun===m){
      var e=clone(c);e.pays=(e.pays||[]).filter(function(p){return !(p.m==='Salary'&&p.ref===ref)});e.paid=wfPaid(e);e.status='due';delete e.viaRun;items.push(['welfare/'+e.id,e]);
    }
  });
  if(items.length){await writeAll(items);await auditLog(final?'Welfare deducted via payroll':'Welfare deductions reverted',m+' · '+items.length+' contribution(s)')}
}
function wfPayInfo(){var C=wfCfg(),t=C.treasurer?wfName(C.treasurer):'';return (t?'Pay to the treasurer, <b>'+esc(t)+'</b>.':'')+(C.payInfo?' '+esc(C.payInfo):'')}
function wfRelAmount(rel){var C=wfCfg();return +C.amounts[rel]||C.amount||0}

/* ---------- pages ---------- */
function vWelfare(){
  var me=curEmp(),off=wfOfficer(),C=wfCfg(),tabs=[];
  if(me)tabs.push(['mine','My welfare']);
  tabs.push(['occ','Occasions']);
  if(off){tabs.push(['mem','Members']);tabs.push(['set','Rules and setup'])}
  var tab=ui.tab.wf;if(!tabs.some(function(t){return t[0]===tab||(tab==='occd'&&t[0]==='occ')}))tab=tabs[0][0];
  var seg='<div class="seg" role="group" aria-label="Welfare">'+tabs.map(function(t){return '<button data-act="tab" data-t="wf" data-v="'+t[0]+'" aria-pressed="'+(tab===t[0]||(tab==='occd'&&t[0]==='occ'))+'">'+esc(t[1])+'</button>'}).join('')+'</div>';
  var act=seg+(off?'<button class="btn" data-act="wfReports">Reports</button>':'');
  var body=tab==='mine'?wfMine():tab==='occd'?wfOccDetail(ui.wfOccId):tab==='occ'?wfOccTab():tab==='mem'?wfMemTab():wfSetup();
  var note=!C.on?'<div class="note"><span>The welfare scheme is switched off. Nothing new can be started until an administrator switches it on.</span></div>':'';
  return head('Staff welfare','Members, beneficiaries and contributions when a colleague loses a close relative',act)+note+body;
}
function wfStatusPill(m){
  var s=m?m.status:'';var cl={active:'ok',suspended:'warn',removed:'bad',left:'off'}[s]||'off',lb={active:'Active',suspended:'Deactivated',removed:'Removed',left:'Left'}[s]||'Not a member';
  return '<span class="pill '+cl+'"><i></i>'+lb+'</span>';
}
function wfBenRows(m,canEdit){
  var rows=(m.bens||[]).map(function(b){return '<tr><td>'+esc(b.name)+(b.note?'<small>'+esc(b.note)+'</small>':'')+'</td><td>'+esc(b.rel)+'</td><td>'+esc(b.dob||'')+'</td><td>'+esc(b.phone||'')+'</td><td style="text-align:right;white-space:nowrap">'+(canEdit?'<button class="btn sm" data-act="wfBenEdit" data-id="'+esc(m.emp)+'" data-v="'+esc(b.id)+'">Edit</button> <button class="btn sm warn" data-act="wfBenDel" data-id="'+esc(m.emp)+'" data-v="'+esc(b.id)+'">Remove</button>':'')+'</td></tr>'}).join('');
  return rows?tbl(['Beneficiary','Relationship','Date of birth','Phone',''],[rows]):'<p class="sub">No beneficiaries yet.</p>';
}
function wfMine(){
  var me=curEmp(),C=wfCfg(),m=S.wf.mem[me.id],h='';
  var joined=m&&m.status!=='left'&&m.status!==undefined;
  if(!joined){
    h+='<div class="card"><h2>You are not a welfare member</h2><p class="sub">Members contribute a set amount each time a fellow member loses a close relative who is on their beneficiary list. The contributions go to the treasurer, who passes them to the bereaved colleague.</p>'+(m&&m.status==='left'?'<p class="sub">You left the scheme earlier. You can rejoin below.</p>':'')+
      (C.on&&C.selfEnrol?'<div class="actions" style="margin-top:10px"><button class="btn primary" data-act="wfBenAdd" data-id="'+esc(me.id)+'">Add a beneficiary and join</button><button class="btn" data-act="wfJoin">Join without beneficiaries</button></div>':'<p class="sub">Joining is done by the welfare treasurer or HR. Please ask them.</p>')+
      (C.rules?'<p class="sub" style="margin-top:12px"><b>Rules</b><br>'+esc(C.rules).replace(/\n/g,'<br>')+'</p>':'')+'</div>';
  }else{
    var blocked=m.status==='suspended'||m.status==='removed';
    if(wfNeedBens())h+='<div class="note info"><span>You are a welfare member, but you have not listed any beneficiaries yet. Add the close relatives you want the group to support.</span><button class="btn sm primary" data-act="wfBenAdd" data-id="'+esc(me.id)+'">Add beneficiary</button></div>';
    h+='<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0">Membership</h2>'+wfStatusPill(m)+'</div><p class="sub">Staff no '+esc(me.code||'-')+' \u00b7 Member since '+esc(m.joined||'')+(m.reason&&blocked?' · '+esc(m.reason):'')+'</p>'+
      (blocked?'<div class="note bad" style="margin-top:8px"><span>Your membership is '+(m.status==='removed'?'removed':'deactivated')+'. You are not asked to contribute and your relatives are not covered. Speak to the welfare officers.</span></div>':'')+
      (hasMod('payroll')&&!blocked?'<label class="chk" style="margin-top:10px"><input type="checkbox" data-act="wfDeductPref"'+(m.deduct?' checked':'')+'>Deduct my welfare contributions from my salary</label><p class="sub">Contributions then show on your payslip as welfare. Unticked, you pay the treasurer yourself.</p>':'')+
      (!blocked?'<div class="actions" style="margin-top:10px"><button class="btn" data-act="wfLeave">Leave the scheme</button></div>':'')+'</div>';
    h+='<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0">My beneficiaries</h2>'+(!blocked&&C.on?'<button class="btn primary" data-act="wfBenAdd" data-id="'+esc(me.id)+'">Add beneficiary</button>':'')+'</div><p class="sub">The close relatives you want the group to support. Allowed: '+esc(C.relations.join(', '))+(C.maxBens?'. Up to '+C.maxBens+'.':'.')+'</p>'+wfBenRows(m,!blocked&&C.on)+'</div>';
  }
  var mine=wfConList().filter(function(c){return c.emp===me.id&&S.wf.occ[c.occ]}).sort(function(a,b){var x=S.wf.occ[a.occ].date,y=S.wf.occ[b.occ].date;return x<y?1:-1});
  var due=mine.filter(function(c){var o=S.wf.occ[c.occ];return o.status!=='cancelled'&&c.status!=='waived'&&wfBal(c)>0});
  var rows=mine.map(function(c){var o=S.wf.occ[c.occ],st=wfState(c);return '<tr><td>'+esc(o.name)+'<small>'+esc(o.benName)+' ('+esc(o.rel)+')</small></td><td class="mono">'+esc(o.date)+'</td><td class="mono">'+esc(o.due||'')+'</td><td class="num">'+money(c.amount)+'</td><td class="num">'+money(wfPaid(c))+'</td><td class="num">'+money(wfBal(c))+'</td><td><span class="pill '+st[0]+'"><i></i>'+esc(st[1])+'</span></td><td>'+(wfHow(c)||'<span class="sub">Not paid yet</span>')+'</td></tr>'}).join('');
  h+='<div class="card"><h2>My contributions</h2>'+(due.length?'<div class="note info" style="margin-bottom:8px"><span>You owe '+money(due.reduce(function(a,c){return a+wfBal(c)},0))+' '+esc(S.cfg.currency||'')+' for '+due.length+' occasion(s). '+wfPayInfo()+'</span></div>':'<p class="sub">Nothing is owing.</p>')+(rows?tbl(['Occasion','Date','Pay by','#Amount','#Paid','#Balance','Status','How it was paid'],[rows]):'')+'</div>';
  return h;
}
function wfOccTab(){
  var off=wfOfficer(),C=wfCfg(),me=curEmp(),list=wfOccList();
  var rows=list.map(function(o){
    var s=wfOccSum(o),mine=me&&S.wf.con['c_'+o.id+'_'+me.id],st=mine?wfState(mine):null,cl=o.status==='cancelled'?'off':o.status==='closed'?'ok':'warn';
    return '<tr><td class="mono">'+esc(o.date)+'</td><td>'+esc(o.name)+'<small>'+esc(o.benName)+' ('+esc(o.rel)+')</small></td><td class="num">'+money(o.amount)+'</td><td class="mono">'+esc(o.due||'')+'</td>'+
      (off?'<td class="num">'+money(s.paid+s.fr)+' / '+money(s.exp)+(s.fr?'<small>'+money(s.fr)+' from friends</small>':'')+'</td><td class="num">'+s.nunpaid+'</td>':'<td>'+(st?'<span class="pill '+st[0]+'"><i></i>'+esc(st[1])+'</span>':'<span class="sub">Not charged</span>')+'</td>')+
      '<td><span class="pill '+cl+'"><i></i>'+(o.status==='cancelled'?'Cancelled':o.status==='closed'?'Closed':'Open')+'</span></td><td style="text-align:right"><button class="btn sm" data-act="wfOpen" data-id="'+esc(o.id)+'">Open</button></td></tr>'}).join('');
  var act=off&&C.on?'<div class="actions" style="margin-bottom:10px"><button class="btn primary" data-act="wfOccNew">Record a bereavement</button></div>':'';
  var openN=list.filter(function(o){return o.status==='open'}).length;
  var stats=off?'<div class="stats" style="margin-bottom:12px">'+stat('Members',String(wfMemList().filter(function(m){return m.status==='active'}).length),'active')+stat('Open occasions',String(openN),'')+stat('Collected',money(wfConList().reduce(function(a,c){var o=S.wf.occ[c.occ];return a+(o&&o.status!=='cancelled'?wfPaid(c):0)},0)+Object.keys(S.wf.ext||{}).reduce(function(a,k){var x=S.wf.ext[k],o=S.wf.occ[x.occ];return a+(o&&o.status!=='cancelled'?(+x.amount||0):0)},0)),esc(S.cfg.currency||'')+', members and friends')+stat('Outstanding',money(wfConList().reduce(function(a,c){var o=S.wf.occ[c.occ];return a+(o&&o.status!=='cancelled'?wfBal(c):0)},0)),esc(S.cfg.currency||''))+'</div>':'';
  return stats+act+(rows?tbl(off?['Date','Member and relative','#Each','Pay by','#Collected / expected','#Unpaid','Status','']:['Date','Member and relative','#Each','Pay by','My contribution','Status',''],[rows]):'<div class="card empty"><p>No occasions have been recorded.</p></div>')+(off?'':'<p class="sub">'+wfPayInfo()+'</p>');
}
function wfOccDetail(id){
  var o=S.wf.occ[id];if(!o)return '<div class="actions" style="margin-bottom:10px"><button class="btn" data-act="tab" data-t="wf" data-v="occ">&larr; All occasions</button></div><div class="card empty"><p>Loading this occasion…</p></div>'
  var off=wfOfficer(),me=curEmp(),s=wfOccSum(o),cur=esc(S.cfg.currency||''),all=wfConsOf(id),q=ui.q.trim().toLowerCase(),st=ui.wfSt||'';
  var cs=all.filter(function(c){var x=wfState(c)[1];return (!q||wfName(c.emp,c.name).toLowerCase().indexOf(q)>-1)&&(!ui.dept||wfDept(c.emp,c.dept)===ui.dept)&&(!st||(st==='unpaid'?(wfBal(c)>0&&c.status!=='waived'):st==='paid'?(wfBal(c)<=0&&c.status!=='waived'):c.status===st))});
  if(!off)cs=all.filter(function(c){return me&&c.emp===me.id});
  var held=s.paid+s.fr-((o.payout&&+o.payout.amount)||0),locked=o.status==='cancelled',ext=off?wfExtOf(id):[];
  var rows=cs.map(function(c){
    var stt=wfState(c),b=wfBal(c),a='';
    if(off&&!locked){
      if(c.status!=='waived'&&b>0)a+='<button class="btn sm good" data-act="wfPay" data-id="'+esc(c.id)+'">Record payment</button> ';
      if(c.status!=='waived'&&b>0&&hasMod('payroll'))a+=c.dedMonth?'<button class="btn sm" data-act="wfDedClear" data-id="'+esc(c.id)+'">Cancel salary deduction</button> ':'<button class="btn sm" data-act="wfDed" data-id="'+esc(c.id)+'">Deduct from salary</button> ';
      if(c.status!=='waived'&&b>0)a+='<button class="btn sm" data-act="wfWaive" data-id="'+esc(c.id)+'">Waive</button> ';
      if(c.status==='waived')a+='<button class="btn sm" data-act="wfUnwaive" data-id="'+esc(c.id)+'">Undo waiver</button> ';
      if((c.pays||[]).length&&!c.viaRun)a+='<button class="btn sm warn" data-act="wfUndoPay" data-id="'+esc(c.id)+'">Reverse last payment</button>';
    }
    var last=(c.pays||[]).slice(-1)[0];
    return '<tr><td>'+esc(wfName(c.emp,c.name))+'<small>'+esc(wfSub(c.emp,c.dept))+(last?' · '+(last.m==='Salary'?'Salary deduction':esc(last.m)+(last.ref?' '+esc(last.ref):''))+' '+esc(last.d||''):'')+(c.status==='waived'&&c.note?' · '+esc(c.note):'')+'</small></td><td class="num">'+money(c.amount)+'</td><td class="num">'+money(wfPaid(c))+'</td><td class="num">'+money(b)+'</td><td><span class="pill '+stt[0]+'"><i></i>'+esc(stt[1])+'</span></td>'+(off?'<td style="text-align:right">'+a+'</td>':'')+'</tr>'}).join('');
  var pay=o.payout?'<p class="sub"><b>Paid out</b> '+money(o.payout.amount)+' '+cur+' to '+esc(o.name)+' on '+esc(o.payout.date||'')+' ('+esc(o.payout.m||'')+(o.payout.ref?', '+esc(o.payout.ref):'')+') by '+esc(o.payout.by||'')+'</p>':'';
  var acts=off?'<button class="btn" data-act="wfPrintOcc" data-id="'+esc(id)+'">Print list</button>'+(locked?'':'<button class="btn" data-act="wfAddCon" data-id="'+esc(id)+'">Add a member</button><button class="btn" data-act="wfExtAdd" data-id="'+esc(id)+'">Receive from a friend</button><button class="btn" data-act="wfDedAll" data-id="'+esc(id)+'"'+(hasMod('payroll')?'':' hidden')+'>Deduct all unpaid from salary</button><button class="btn primary" data-act="wfPayout" data-id="'+esc(id)+'">Record payout</button><button class="btn" data-act="wfClose" data-id="'+esc(id)+'">'+(o.status==='closed'?'Reopen occasion':'Close occasion')+'</button><button class="btn warn" data-act="wfCancelOcc" data-id="'+esc(id)+'">Cancel occasion</button>'):'';
  return '<div class="actions" style="margin-bottom:10px"><button class="btn" data-act="tab" data-t="wf" data-v="occ">&larr; All occasions</button></div>'+
   '<div class="card"><h2>'+esc(o.name)+': loss of '+esc(o.benName)+' ('+esc(o.rel)+')</h2><p class="sub">Date '+esc(o.date)+' · '+money(o.amount)+' '+cur+' each · pay by '+esc(o.due||'-')+' · recorded by '+esc(o.by||'')+(o.unlisted?' · not on the beneficiary list (exception)':'')+(o.note?' · '+esc(o.note):'')+'</p>'+(locked?'<div class="note bad"><span>This occasion was cancelled.</span></div>':'')+pay+'</div>'+
   (off?'<div class="stats" style="margin:12px 0">'+stat('Expected',money(s.exp),cur+' from '+s.n+' members')+stat('Collected',money(s.paid+s.fr),s.npaid+' members paid'+(s.nfr?', '+s.nfr+' friend(s)':''))+stat('Outstanding',money(s.bal),s.nunpaid+' not yet paid')+stat('Held by treasurer',money(held),'after payout')+'</div><div class="actions" style="margin-bottom:10px">'+acts+'</div><div class="filters"><input id="q" data-bind="q" type="search" placeholder="Search member" value="'+esc(ui.q)+'">'+deptSel(ui.dept)+'<select id="wfst" data-bind="wfSt" aria-label="Show"><option value="">All</option>'+opts([['unpaid','Not yet paid'],['paid','Paid'],['waived','Waived']],st,function(x){return x[0]},function(x){return x[1]})+'</select></div>':'<div class="note info" style="margin:12px 0"><span>'+wfPayInfo()+'</span></div>')+
   (rows?tbl(['Member','#Amount','#Paid','#Balance','Status'].concat(off?['']:[]),[rows]):'<div class="card empty"><p>'+(off?'No members to show.':'You are not charged for this occasion.')+'</p></div>')+
   (off?wfExtCard(id,ext,locked):'');
}
function wfExtCard(id,ext,locked){
  var rows=ext.map(function(x){return '<tr><td>'+esc(x.name)+'<small>'+esc(x.phone||'')+(x.note?' · '+esc(x.note):'')+'</small></td><td class="num">'+money(x.amount)+'</td><td>'+esc(x.m||'')+(x.ref?' '+esc(x.ref):'')+'<small>'+esc(x.d||'')+' · '+esc(x.by||'')+'</small></td><td style="text-align:right;white-space:nowrap">'+(locked?'':'<button class="btn sm" data-act="wfExtEdit" data-id="'+esc(x.id)+'">Edit</button> <button class="btn sm warn" data-act="wfExtDel" data-id="'+esc(x.id)+'">Remove</button>')+'</td></tr>'}).join('');
  return '<div class="card" style="margin-top:12px"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><h2 style="margin:0">Contributions from friends<small>'+ext.length+'</small></h2>'+(locked?'':'<button class="btn primary" data-act="wfExtAdd" data-id="'+esc(id)+'">Receive from a friend</button>')+'</div><p class="sub">Well-wishers who are not welfare members. The treasurer receives their gift and records it here.</p>'+(rows?tbl(['Friend','#Amount','Received',''],[rows]):'<p class="sub">None recorded.</p>')+'</div>';
}
function wfMemTab(){
  var C=wfCfg(),q=ui.q.trim().toLowerCase(),st=ui.wfMemSt||'';
  var list=wfMemList().filter(function(m){return (!q||wfName(m.emp,m.name).toLowerCase().indexOf(q)>-1)&&(!ui.dept||wfDept(m.emp,m.dept)===ui.dept)&&(!st||m.status===st)});
  var rows=list.map(function(m){
    var cons=wfConList().filter(function(c){var o=S.wf.occ[c.occ];return c.emp===m.emp&&o&&o.status!=='cancelled'}),paid=cons.reduce(function(a,c){return a+wfPaid(c)},0),owe=cons.reduce(function(a,c){return a+wfBal(c)},0),od=wfOverdue(m.emp).length,flag=C.defaultLimit>0&&od>=C.defaultLimit;
    var a='<button class="btn sm" data-act="wfBens" data-id="'+esc(m.emp)+'">Beneficiaries</button> ';
    if(m.status==='active')a+='<button class="btn sm" data-act="wfSuspend" data-id="'+esc(m.emp)+'">Deactivate</button> ';
    else if(m.status==='suspended'||m.status==='left'||m.status==='removed')a+='<button class="btn sm good" data-act="wfActivate" data-id="'+esc(m.emp)+'">'+(m.status==='removed'?'Reinstate':'Activate')+'</button> ';
    if(m.status!=='removed')a+='<button class="btn sm warn" data-act="wfRemove" data-id="'+esc(m.emp)+'">Remove</button>';
    return '<tr><td>'+esc(wfName(m.emp,m.name))+'<small>'+esc(wfSub(m.emp,m.dept))+(m.reason&&m.status!=='active'?' · '+esc(m.reason):'')+'</small></td><td>'+wfStatusPill(m)+(flag?' <span class="pill bad"><i></i>Defaulter</span>':'')+'</td><td class="mono">'+esc(m.joined||'')+'</td><td class="num">'+(m.bens||[]).length+'</td><td class="num">'+money(paid)+'</td><td class="num">'+money(owe)+(od?'<small>'+od+' overdue</small>':'')+'</td><td style="text-align:right;white-space:nowrap">'+a+'</td></tr>'}).join('');
  var staffNot=staffList().filter(function(s){var m=S.wf.mem[s.id];return !m||m.status==='left'});
  var ctl='<div class="filters"><input id="q" data-bind="q" type="search" placeholder="Search member" value="'+esc(ui.q)+'">'+deptSel(ui.dept)+'<select id="wfms" data-bind="wfMemSt" aria-label="Status"><option value="">All statuses</option>'+opts([['active','Active'],['suspended','Deactivated'],['removed','Removed'],['left','Left']],st,function(x){return x[0]},function(x){return x[1]})+'</select><button class="btn primary" data-act="wfMemNew"'+(staffNot.length&&C.on?'':' disabled')+'>Enrol members</button></div>';
  return ctl+(rows?tbl(['Member','Status','Joined','#Beneficiaries','#Contributed','#Owing',''],[rows]):'<div class="card empty"><p>No members to show.</p></div>')+'<p class="sub">Staff can also join themselves from My welfare. A member who owes '+C.defaultLimit+' or more overdue occasions is flagged as a defaulter. Removing a member keeps their history.</p>';
}
function wfSetup(){
  var C=wfCfg(),adm=wfAdmin(),dis=adm?'':' disabled';
  var amt=C.relations.map(function(r){return r+': '+(C.amounts[r]!=null?C.amounts[r]:'')}).join('\n');
  return '<form class="card" id="wfSetForm" autocomplete="off"><h2>Welfare rules</h2>'+(adm?'':'<p class="sub">Only HR and administrators can change these. You can see them here.</p>')+
   '<label class="chk"><input type="checkbox" name="on"'+(C.on?' checked':'')+dis+'>The welfare scheme is active</label>'+
   '<div class="row2"><label class="f">Treasurer<small>Receives the contributions and records payments</small><select name="treasurer"'+dis+'><option value="">Not chosen</option>'+opts(staffList(),C.treasurer,function(s){return s.id},function(s){return s.name})+'</select></label>'+
   '<label class="f">Contribution per member<small>Used when a relationship has no amount of its own</small><input name="amount" type="number" min="0" step="any" value="'+esc(C.amount||'')+'"'+dis+'></label></div>'+
   '<div class="row2"><label class="f">Relationships allowed<small>Separate with commas</small><input name="relations" value="'+esc(C.relations.join(', '))+'"'+dis+'></label>'+
   '<label class="f">Amount by relationship<small>One per line, for example Spouse: 1000. Leave empty to use the amount above</small><textarea name="amounts" rows="4"'+dis+'>'+esc(amt)+'</textarea></label></div>'+
   '<div class="row3"><label class="f">Days to pay<input name="dueDays" type="number" min="0" value="'+esc(C.dueDays)+'"'+dis+'></label><label class="f">Waiting days after joining<small>New members do not pay for an occasion in this period</small><input name="waitDays" type="number" min="0" value="'+esc(C.waitDays)+'"'+dis+'></label><label class="f">Defaulter after<small>unpaid overdue occasions</small><input name="defaultLimit" type="number" min="0" value="'+esc(C.defaultLimit)+'"'+dis+'></label></div>'+
   '<div class="row2"><label class="f">Most beneficiaries per member<small>0 for no limit</small><input name="maxBens" type="number" min="0" value="'+esc(C.maxBens||0)+'"'+dis+'></label><label class="chk" style="align-self:end"><input type="checkbox" name="selfEnrol"'+(C.selfEnrol?' checked':'')+dis+'>Staff may join and add beneficiaries themselves</label></div>'+
   '<label class="f">How to pay<small>Shown to members, for example the treasurer phone or M-Pesa number</small><input name="payInfo" maxlength="200" value="'+esc(C.payInfo)+'"'+dis+'></label>'+
   '<label class="f">Rules of the scheme<small>Shown to staff who are not yet members</small><textarea name="rules" rows="4" maxlength="1500"'+dis+'>'+esc(C.rules)+'</textarea></label>'+
   (adm?'<div class="actions"><button class="btn primary">Save rules</button></div>':'')+'</form>';
}
async function wfSaveCfg(fd){
  var rels=String(fd.get('relations')||'').split(',').map(function(x){return x.trim()}).filter(Boolean).filter(function(x,i,a){return a.indexOf(x)===i});
  if(!rels.length){toast('Add at least one relationship.');return}
  var am={};String(fd.get('amounts')||'').split('\n').forEach(function(l){var i=l.indexOf(':');if(i<1)return;var k=l.slice(0,i).trim(),v=Number(l.slice(i+1));if(rels.indexOf(k)>-1&&isFinite(v)&&String(l.slice(i+1)).trim()!==''&&v>=0)am[k]=v});
  var d={t:'cfg',on:!!fd.get('on'),treasurer:String(fd.get('treasurer')||''),amount:Math.max(0,Number(fd.get('amount'))||0),amounts:am,relations:rels,dueDays:Math.max(0,Number(fd.get('dueDays'))||0),waitDays:Math.max(0,Number(fd.get('waitDays'))||0),defaultLimit:Math.max(0,Number(fd.get('defaultLimit'))||0),maxBens:Math.max(0,Number(fd.get('maxBens'))||0),selfEnrol:!!fd.get('selfEnrol'),payInfo:String(fd.get('payInfo')||'').trim(),rules:String(fd.get('rules')||'').trim(),at:Date.now()};
  try{await put('welfare/cfg',d);await auditLog('Welfare rules saved',(d.on?'Active':'Switched off')+' · '+d.amount);toast('Welfare rules saved.')}catch(e){fail(e)}
}

/* ---------- members and beneficiaries ---------- */
function wfMemDoc(empId,extra){
  var s=S.staff[empId]||{},old=S.wf.mem[empId]||{};
  return Object.assign({t:'mem',emp:empId,name:s.name||old.name||'',dept:s.deptId||old.dept||'',status:old.status||'active',joined:old.joined||todayS(),bens:old.bens||[],deduct:!!old.deduct,reason:old.reason||'',at:Date.now()},extra||{});
}
async function wfSaveMem(d,msg){
  var me=curEmp(),self=me&&d.emp===me.id&&!wfOfficer();
  if(self){['reason','by'].forEach(function(k){delete d[k]})}
  try{await put('welfare/m_'+d.emp,d);if(msg)toast(msg)}catch(e){fail(e);return false}
  return true;
}
function wfJoin(){
  var me=curEmp();if(!me)return;
  openModal('Join the welfare scheme','<p>By joining you agree to contribute the set amount whenever a fellow member loses a relative who is on their beneficiary list, and to pay the treasurer by the date given.</p><p class="sub">'+esc(wfCfg().rules||'')+'</p><label class="chk"><input type="checkbox" name="agree" required>I agree</label>',
   async function(){var old=S.wf.mem[me.id];var ok=await wfSaveMem(wfMemDoc(me.id,{status:'active',joined:todayS(),bens:(old&&old.bens)||[]}),'You are now a welfare member.');if(ok){await auditLog('Welfare joined',me.name);closeModal()}},{ok:'Join'});
}
function wfBenForm(empId,benId,back){
  var m=S.wf.mem[empId],C=wfCfg(),b=(m&&(m.bens||[]).filter(function(x){return x.id===benId})[0])||{},me=curEmp();
  if(!wfOfficer()&&!(me&&me.id===empId))return;
  if(!C.on&&!wfOfficer()){toast('The welfare scheme is switched off.');return}
  var isNew=!m||m.status==='left';
  openModal((benId?'Edit':'Add')+' beneficiary'+(isNew?' and join the scheme':''),
   (isNew?'<p class="sub">Adding a beneficiary enrols you as a welfare member.</p>':'')+'<label class="f">Full name<input name="name" required maxlength="80" value="'+esc(b.name||'')+'"></label>'+
   '<div class="row2"><label class="f">Relationship<select name="rel">'+opts(C.relations,b.rel||C.relations[0])+'</select></label><label class="f">Date of birth<input name="dob" type="date" value="'+esc(b.dob||'')+'"></label></div>'+
   '<div class="row2"><label class="f">Phone<input name="phone" maxlength="30" value="'+esc(b.phone||'')+'"></label><label class="f">Note<input name="note" maxlength="120" value="'+esc(b.note||'')+'"></label></div>'+
   (isNew?'<label class="chk"><input type="checkbox" name="agree" required>I agree to the rules of the scheme</label>':''),
   async function(fd){
     var name=String(fd.get('name')||'').trim();if(!name){toast('Enter the name.');return}
     var bens=((m&&m.bens)||[]).slice();
     if(C.maxBens&&!benId&&bens.length>=C.maxBens){toast('The limit is '+C.maxBens+' beneficiaries.');return}
     var nb={id:b.id||'b'+uid(),name:name,rel:String(fd.get('rel')),dob:String(fd.get('dob')||''),phone:String(fd.get('phone')||'').trim(),note:String(fd.get('note')||'').trim()};
     if(benId)bens=bens.map(function(x){return x.id===benId?nb:x});else bens.push(nb);
     var extra={bens:bens};if(isNew){extra.status='active';extra.joined=todayS()}
     var nd=wfMemDoc(empId,extra),ok=await wfSaveMem(nd,benId?'Beneficiary updated.':isNew?'Beneficiary added. You are now a welfare member.':'Beneficiary added.');
     if(ok){await auditLog(benId?'Welfare beneficiary edited':'Welfare beneficiary added',wfName(empId)+' · '+name+' ('+nb.rel+')');closeModal();if(back)wfBens(empId,nd)}
   },{ok:'Save'});
}
function wfBenDel(empId,benId,back){
  var m=S.wf.mem[empId],b=m&&(m.bens||[]).filter(function(x){return x.id===benId})[0];if(!b)return;
  openModal('Remove beneficiary?','<p>Remove <b>'+esc(b.name)+'</b> ('+esc(b.rel)+') from '+esc(wfName(empId))+'? Past occasions keep their record.</p>',async function(){
    var nd=wfMemDoc(empId,{bens:(m.bens||[]).filter(function(x){return x.id!==benId})}),ok=await wfSaveMem(nd,'Beneficiary removed.');
    if(ok){await auditLog('Welfare beneficiary removed',wfName(empId)+' · '+b.name);closeModal();if(back)wfBens(empId,nd)}},{ok:'Remove',danger:true});
}
function wfBens(empId,doc){
  var m=doc||S.wf.mem[empId];if(!m)return;
  openModal('Beneficiaries: '+wfName(empId,m.name),'<div class="actions" style="margin-bottom:8px"><button type="button" class="btn primary" data-act="wfBenAdd" data-id="'+esc(empId)+'">Add beneficiary</button></div>'+wfBenRows(m,true),null,{wide:true});
}
function wfMemNew(){
  var C=wfCfg();
  if(!C.on){toast('The welfare scheme is switched off.');return}
  var list=staffList().filter(function(x){var m=S.wf.mem[x.id];return !m||m.status==='left'}).sort(function(a,b){return a.name.localeCompare(b.name)});
  if(!list.length){toast('Every employee is already a member.');return}
  var rows=list.map(function(x){return '<label class="chk wfpick" data-n="'+esc((x.name+' '+(x.code||'')).toLowerCase())+'" data-d="'+esc(x.deptId||'')+'"><input type="checkbox" name="emp" value="'+esc(x.id)+'"><span>'+esc(x.name)+'<small>'+esc((x.code||'')+(x.code?' \u00b7 ':'')+deptName(x.deptId)+(S.wf.mem[x.id]?' \u00b7 left the scheme earlier':''))+'</small></span></label>'}).join('');
  openModal('Enrol members',
   '<p class="sub">Tick the employees to move into the welfare scheme. They are enrolled as active members and can then open Welfare to add their own beneficiaries.</p>'+
   '<div class="filters"><input id="wfq" type="search" placeholder="Search name or staff number"><select id="wfd" aria-label="Department"><option value="">All departments</option>'+opts(Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}),'',function(d){return d.id},function(d){return d.name})+'</select></div>'+
   '<label class="chk" style="font-weight:600"><input type="checkbox" id="wfall">Tick all shown</label><div id="wfPick" style="max-height:42vh;overflow:auto;display:grid;gap:6px;margin:8px 0;padding:6px;border:1px solid var(--line,#ddd);border-radius:8px">'+rows+'</div><p class="sub" id="wfcnt" aria-live="polite">0 selected of '+list.length+'</p>'+
   '<div class="row2"><label class="f">Joined on<input name="joined" type="date" value="'+todayS()+'"></label>'+(hasMod('payroll')?'<label class="chk" style="align-self:end"><input type="checkbox" name="deduct">Deduct contributions from salary</label>':'')+'</div>',
   async function(fd){
     var ids=fd.getAll('emp').map(String).filter(function(id){return S.staff[id]});
     if(!ids.length){toast('Tick at least one employee.');return}
     var joined=String(fd.get('joined')||todayS()),ded=!!fd.get('deduct');
     try{
       await writeAll(ids.map(function(id){return ['welfare/m_'+id,wfMemDoc(id,{status:'active',joined:joined,deduct:ded,reason:''})]}));
       await auditLog('Welfare members enrolled',ids.length+' employee'+(ids.length>1?'s':''));
       closeModal();toast(ids.length+' member'+(ids.length>1?'s':'')+' enrolled. They can now add their beneficiaries.');
     }catch(e){fail(e)}
   },{ok:'Enrol selected',wide:true});
  var M=$('#modal'),box=M.querySelector('#wfPick'),all=M.querySelector('#wfall'),cnt=M.querySelector('#wfcnt');
  var shown=function(){return [].slice.call(box.querySelectorAll('.wfpick')).filter(function(r){return r.style.display!=='none'})};
  var upd=function(){var n=box.querySelectorAll('input:checked').length,v=shown();cnt.textContent=n+' selected of '+list.length;all.checked=!!v.length&&v.every(function(r){return r.querySelector('input').checked})};
  var filt=function(){var q=M.querySelector('#wfq').value.trim().toLowerCase(),d=M.querySelector('#wfd').value;[].forEach.call(box.querySelectorAll('.wfpick'),function(r){r.style.display=(!q||r.getAttribute('data-n').indexOf(q)>-1)&&(!d||r.getAttribute('data-d')===d)?'':'none'});upd()};
  M.querySelector('#wfq').addEventListener('input',filt);M.querySelector('#wfd').addEventListener('change',filt);
  all.addEventListener('change',function(){shown().forEach(function(r){r.querySelector('input').checked=all.checked});upd()});
  box.addEventListener('change',upd);
}
function wfReasonDlg(empId,title,status,verb){
  var m=S.wf.mem[empId];if(!m)return;
  openModal(title,'<p><b>'+esc(wfName(empId,m.name))+'</b></p><label class="f">Reason<small>Shown to the member</small><input name="reason" maxlength="160" required placeholder="For example: unpaid contributions"></label>'+(status==='removed'?'<p class="sub">Their records and past payments are kept. You can reinstate them later.</p>':'<p class="sub">While deactivated they are not charged for new occasions and their relatives are not covered.</p>'),
   async function(fd){var ok=await wfSaveMem(wfMemDoc(empId,{status:status,reason:String(fd.get('reason')||'').trim(),by:actor()}),'Member '+verb+'.');if(ok){await auditLog('Welfare member '+verb,wfName(empId)+' · '+fd.get('reason'));closeModal()}},{ok:title.split(' ')[0],danger:status==='removed'});
}
async function wfActivate(empId){var ok=await wfSaveMem(wfMemDoc(empId,{status:'active',reason:'',by:actor()}),'Member is active.');if(ok)await auditLog('Welfare member activated',wfName(empId))}
function wfLeave(){
  var me=curEmp(),m=S.wf.mem[me.id];if(!m)return;
  var owe=wfConList().filter(function(c){return c.emp===me.id&&wfBal(c)>0&&c.status!=='waived'&&S.wf.occ[c.occ]&&S.wf.occ[c.occ].status!=='cancelled'}).length;
  if(owe){toast('Clear what you owe before leaving the scheme.');return}
  openModal('Leave the welfare scheme?','<p>You will no longer be charged and your relatives will not be covered. You can rejoin later.</p>',async function(){var ok=await wfSaveMem(wfMemDoc(me.id,{status:'left'}),'You have left the scheme.');if(ok){await auditLog('Welfare left',me.name);closeModal()}},{ok:'Leave',danger:true});
}
async function wfDeductPref(on){var me=curEmp();if(!me||!S.wf.mem[me.id])return;await wfSaveMem(wfMemDoc(me.id,{deduct:!!on}),on?'Contributions will be deducted from your salary.':'You will pay the treasurer yourself.')}

/* ---------- occasions ---------- */
function wfOccNew(){
  var C=wfCfg();if(!C.on){toast('The welfare scheme is switched off.');return}
  var ms=wfMemList().filter(function(m){return m.status==='active'});
  if(!ms.length){toast('There are no active members yet.');return}
  var first=ms.filter(function(m){return (m.bens||[]).length})[0]||ms[0];
  var benOpts=function(m){var o=(m.bens||[]).map(function(b){return '<option value="'+esc(b.id)+'">'+esc(b.name+' ('+b.rel+')')+'</option>'}).join('');return o+'<option value="_other">Not on the list (exception)</option>'};
  openModal('Record a bereavement','<label class="f">Member who lost a relative<select name="mem">'+opts(ms,first.emp,function(m){return m.emp},function(m){return wfName(m.emp,m.name)})+'</select></label>'+
   '<label class="f">Relative<select name="ben">'+benOpts(first)+'</select></label>'+
   '<div id="wfOther" hidden><div class="row2"><label class="f">Name<input name="oname" maxlength="80"></label><label class="f">Relationship<select name="orel">'+opts(C.relations)+'</select></label></div></div>'+
   '<div class="row3"><label class="f">Date of death<input name="date" type="date" required value="'+todayS()+'" max="'+todayS()+'"></label><label class="f">Each member pays<input name="amount" type="number" min="0" step="any" required value="'+esc(wfRelAmount(((first.bens||[])[0]||{}).rel))+'"></label><label class="f">Pay by<input name="due" type="date" required value="'+addD(todayS(),C.dueDays)+'"></label></div>'+
   '<label class="f">Note<input name="note" maxlength="160"></label><p class="sub" id="wfOccInfo"></p>',
   async function(fd){
     var mem=S.wf.mem[String(fd.get('mem'))],benId=String(fd.get('ben')),date=String(fd.get('date')),amount=Number(fd.get('amount'))||0,due=String(fd.get('due'));
     if(!mem||amount<=0||!date){toast('Check the member, date and amount.');return}
     var ben,unl=false;
     if(benId==='_other'){var nm=String(fd.get('oname')||'').trim();if(!nm){toast('Enter the name of the relative.');return}ben={id:'',name:nm,rel:String(fd.get('orel'))};unl=true}
     else{ben=(mem.bens||[]).filter(function(b){return b.id===benId})[0];if(!ben){toast('Choose the relative.');return}}
     var elig=wfEligible(mem.emp,date);
     if(!elig.length){toast('No other member is eligible for this date.');return}
     var id=uid(),now=Date.now(),items=[],nm=hasMod('payroll')?wfNextMonth():'';
     var occ={t:'occ',id:id,emp:mem.emp,name:wfName(mem.emp,mem.name),dept:wfDept(mem.emp,mem.dept),benId:ben.id,benName:ben.name,rel:ben.rel,unlisted:unl,date:date,due:due,amount:amount,note:String(fd.get('note')||'').trim(),status:'open',created:now,by:actor(),count:elig.length,payout:null};
     items.push(['welfare/o_'+id,occ]);
     elig.forEach(function(m){items.push(['welfare/c_'+id+'_'+m.emp,{t:'con',occ:id,emp:m.emp,name:wfName(m.emp,m.name),dept:wfDept(m.emp,m.dept),amount:amount,pays:[],paid:0,status:'due',dedMonth:(m.deduct&&nm)?wfNextMonth(m.emp):'',at:now}])});
     try{await writeAll(items);await auditLog('Welfare occasion',occ.name+' · '+ben.name+' ('+ben.rel+') · '+elig.length+' × '+amount);closeModal();ui.wfOccId=id;ui.tab.wf='occd';toast('Recorded. '+elig.length+' members are charged '+money(amount)+' each.');render()}catch(e){fail(e)}
   },{ok:'Record and charge members'});
  var f=$('#dlgForm');
  var upd=function(){
    var m=S.wf.mem[f.elements.mem.value],other=f.elements.ben.value==='_other';$('#wfOther').hidden=!other;
    var ben=m&&(m.bens||[]).filter(function(b){return b.id===f.elements.ben.value})[0],rel=other?f.elements.orel.value:(ben&&ben.rel);
    f.elements.amount.value=wfRelAmount(rel);
    var n=wfEligible(m?m.emp:'',f.elements.date.value||todayS()).length;$('#wfOccInfo').textContent=n+' other member(s) will be charged. Members who joined within the waiting period, and deactivated or removed members, are not charged.';
  };
  f.elements.mem.addEventListener('change',function(){var m=S.wf.mem[f.elements.mem.value];f.elements.ben.innerHTML=benOpts(m||{});upd()});
  f.elements.ben.addEventListener('change',upd);f.elements.orel.addEventListener('change',upd);f.elements.date.addEventListener('change',upd);upd();
}
function wfEligible(bereavedEmp,date){
  var C=wfCfg();
  return wfMemList().filter(function(m){return m.emp!==bereavedEmp&&m.status==='active'&&S.staff[m.emp]&&S.staff[m.emp].active!==false&&(!m.joined||addD(m.joined,C.waitDays)<=date)});
}
function wfPayForm(cid){
  var c=S.wf.con[cid];if(!c)return;var b=wfBal(c);
  openModal('Record payment: '+wfName(c.emp,c.name),'<p class="sub">Balance '+money(b)+' '+esc(S.cfg.currency||'')+'</p><div class="row2"><label class="f">Amount received<input name="a" type="number" min="1" step="any" required value="'+b+'"></label><label class="f">Date<input name="d" type="date" required value="'+todayS()+'" max="'+todayS()+'"></label></div><div class="row2"><label class="f">Method<select name="m">'+opts(WF_METH)+'</select></label><label class="f">Reference<small>For example the M-Pesa code</small><input name="ref" maxlength="60"></label></div>',
   async function(fd){
     var a=Math.round((Number(fd.get('a'))||0)*100)/100;if(a<=0){toast('Enter the amount received.');return}
     if(a>b+0.001){toast('That is more than the balance of '+money(b)+'.');return}
     var d=clone(c);d.pays=(d.pays||[]).concat([{a:a,at:Date.now(),d:String(fd.get('d')),m:String(fd.get('m')),ref:String(fd.get('ref')||'').trim(),by:actor()}]);d.paid=wfPaid(d);d.status=wfBal(d)<=0?'paid':'due';if(d.status==='paid')d.dedMonth='';
     try{await put('welfare/'+cid,d);await auditLog('Welfare payment',wfName(c.emp,c.name)+' · '+money(a)+' · '+fd.get('m')+' '+(fd.get('ref')||''));closeModal();toast('Payment recorded.')}catch(e){fail(e)}
   },{ok:'Record payment'});
}
async function wfUndoPay(cid){
  var c=S.wf.con[cid];if(!c||!(c.pays||[]).length)return;var last=c.pays[c.pays.length-1];
  openModal('Reverse the last payment?','<p>'+esc(wfName(c.emp,c.name))+' · '+money(last.a)+' · '+esc(last.m)+' '+esc(last.ref||'')+' on '+esc(last.d||'')+'</p>',async function(){
    var d=clone(c);d.pays=d.pays.slice(0,-1);d.paid=wfPaid(d);d.status=wfBal(d)<=0?'paid':'due';
    try{await put('welfare/'+cid,d);await auditLog('Welfare payment reversed',wfName(c.emp,c.name)+' · '+money(last.a));closeModal();toast('Payment reversed.')}catch(e){fail(e)}},{ok:'Reverse',danger:true});
}
function wfWaive(cid){
  var c=S.wf.con[cid];if(!c)return;
  openModal('Waive this contribution?','<p>'+esc(wfName(c.emp,c.name))+' will not be asked to pay this occasion.</p><label class="f">Reason<input name="r" required maxlength="120"></label>',async function(fd){
    var d=clone(c);d.status='waived';d.note=String(fd.get('r')||'').trim();d.dedMonth='';try{await put('welfare/'+cid,d);await auditLog('Welfare waived',wfName(c.emp,c.name)+' · '+d.note);closeModal()}catch(e){fail(e)}},{ok:'Waive'});
}
async function wfUnwaive(cid){var c=S.wf.con[cid];if(!c)return;var d=clone(c);d.status=wfBal(Object.assign({},d,{status:'due'}))<=0?'paid':'due';try{await put('welfare/'+cid,d);await auditLog('Welfare waiver undone',wfName(c.emp,c.name))}catch(e){fail(e)}}
function wfMonthChoices(){var out=[],m=wfNextMonth();for(var i=0;i<4;i++){out.push(m);m=monthOf(addD(m+'-01',32))}return out}
function wfDed(cid){
  var c=S.wf.con[cid];if(!c)return;
  openModal('Deduct from salary','<p>'+esc(wfName(c.emp,c.name))+' · '+money(wfBal(c))+' '+esc(S.cfg.currency||'')+'</p><label class="f">Deduct in the payroll of<select name="m">'+opts(wfMonthChoices(),'',null,monLabel)+'</select></label><p class="sub">It shows on the payslip as welfare contribution and counts as paid when that payroll is finalised.</p>',async function(fd){
    var d=clone(c);d.dedMonth=String(fd.get('m'));try{await put('welfare/'+cid,d);await auditLog('Welfare salary deduction set',wfName(c.emp,c.name)+' · '+d.dedMonth);closeModal();toast('Scheduled for the '+monLabel(d.dedMonth)+' payroll.')}catch(e){fail(e)}},{ok:'Schedule'});
}
async function wfDedClear(cid){var c=S.wf.con[cid];if(!c)return;var d=clone(c);d.dedMonth='';try{await put('welfare/'+cid,d);await auditLog('Welfare salary deduction cancelled',wfName(c.emp,c.name))}catch(e){fail(e)}}
function wfDedAll(id){
  var cs=wfConsOf(id).filter(function(c){return c.status!=='waived'&&wfBal(c)>0&&!c.dedMonth});
  if(!cs.length){toast('Nothing unpaid is left to schedule.');return}
  openModal('Deduct all unpaid from salary','<p>'+cs.length+' unpaid contribution(s), '+money(cs.reduce(function(a,c){return a+wfBal(c)},0))+' '+esc(S.cfg.currency||'')+' in all.</p><label class="f">Deduct in the payroll of<select name="m">'+opts(wfMonthChoices(),'',null,monLabel)+'</select></label>',async function(fd){
    var m=String(fd.get('m')),items=cs.map(function(c){var d=clone(c);d.dedMonth=m;return ['welfare/'+c.id,d]});
    try{await writeAll(items);await auditLog('Welfare salary deductions set',id+' · '+m+' · '+items.length);closeModal();toast(items.length+' contribution(s) scheduled.')}catch(e){fail(e)}},{ok:'Schedule all'});
}
function wfAddCon(id){
  var o=S.wf.occ[id],have={};wfConsOf(id).forEach(function(c){have[c.emp]=1});
  var list=wfMemList().filter(function(m){return m.status==='active'&&m.emp!==o.emp&&!have[m.emp]});
  if(!list.length){toast('Every active member is already on this occasion.');return}
  openModal('Add a member to this occasion','<label class="f">Member<select name="e">'+opts(list,'',function(m){return m.emp},function(m){return wfName(m.emp,m.name)})+'</select></label><p class="sub">They are charged '+money(o.amount)+' like the others.</p>',async function(fd){
    var m=S.wf.mem[String(fd.get('e'))];if(!m)return;
    try{await put('welfare/c_'+id+'_'+m.emp,{t:'con',occ:id,emp:m.emp,name:wfName(m.emp,m.name),dept:wfDept(m.emp,m.dept),amount:o.amount,pays:[],paid:0,status:'due',dedMonth:(m.deduct&&hasMod('payroll'))?wfNextMonth(m.emp):'',at:Date.now()});await auditLog('Welfare member added to occasion',wfName(m.emp,m.name)+' · '+o.name);closeModal()}catch(e){fail(e)}},{ok:'Add'});
}
function wfPayout(id){
  var o=S.wf.occ[id],s=wfOccSum(o),paid=(o.payout&&+o.payout.amount)||0;
  openModal('Record payout to '+o.name,'<p class="sub">Collected '+money(s.paid+s.fr)+' '+esc(S.cfg.currency||'')+(s.fr?' (including '+money(s.fr)+' from friends)':'')+(paid?' · already paid out '+money(paid):'')+'</p><div class="row2"><label class="f">Amount paid out<input name="a" type="number" min="1" step="any" required value="'+Math.max(0,s.paid+s.fr-paid)+'"></label><label class="f">Date<input name="d" type="date" required value="'+todayS()+'" max="'+todayS()+'"></label></div><div class="row2"><label class="f">Method<select name="m">'+opts(WF_METH)+'</select></label><label class="f">Reference<input name="ref" maxlength="60"></label></div>',async function(fd){
    var a=Number(fd.get('a'))||0;if(a<=0){toast('Enter the amount.');return}
    var d=clone(o);d.payout={amount:Math.round((paid+a)*100)/100,date:String(fd.get('d')),m:String(fd.get('m')),ref:String(fd.get('ref')||'').trim(),by:actor(),at:Date.now(),parts:((o.payout&&o.payout.parts)||[]).concat([{a:a,d:String(fd.get('d')),m:String(fd.get('m')),ref:String(fd.get('ref')||'').trim()}])};
    try{await put('welfare/o_'+id,d);await auditLog('Welfare payout',o.name+' · '+money(a));closeModal();toast('Payout recorded.')}catch(e){fail(e)}},{ok:'Record payout'});
}
function wfClose(id){var o=S.wf.occ[id],d=clone(o);d.status=o.status==='closed'?'open':'closed';put('welfare/o_'+id,d).then(function(){return auditLog('Welfare occasion '+(d.status==='closed'?'closed':'reopened'),o.name)}).catch(fail)}
function wfCancelOcc(id){
  var o=S.wf.occ[id],cs=wfConsOf(id);
  if(cs.some(function(c){return wfPaid(c)>0})||(o.payout&&o.payout.amount)){toast('Payments were already recorded. Reverse them first, or close the occasion instead.');return}
  openModal('Cancel this occasion?','<p>Nobody will be asked to pay for '+esc(o.name)+' ('+esc(o.benName)+'). Use this only if it was recorded by mistake.</p>',async function(){var d=clone(o);d.status='cancelled';try{await put('welfare/o_'+id,d);await auditLog('Welfare occasion cancelled',o.name);closeModal()}catch(e){fail(e)}},{ok:'Cancel occasion',danger:true});
}
function wfExtForm(occId,xid){
  var o=S.wf.occ[occId],x=xid?S.wf.ext[xid]:null;if(!o)return;x=x||{};
  openModal((xid?'Edit':'Receive')+' a contribution from a friend','<p class="sub">For '+esc(o.name)+' ('+esc(o.benName)+'). The contributor is not a welfare member.</p><div class="row2"><label class="f">Name<input name="name" required maxlength="80" value="'+esc(x.name||'')+'"></label><label class="f">Phone<input name="phone" maxlength="30" value="'+esc(x.phone||'')+'"></label></div><label class="f">Note<small>For example: friend of the family, former colleague</small><input name="note" maxlength="120" value="'+esc(x.note||'')+'"></label><div class="row3"><label class="f">Amount<input name="a" type="number" min="1" step="any" required value="'+esc(x.amount||'')+'"></label><label class="f">Method<select name="m">'+opts(WF_METH,x.m||'Cash')+'</select></label><label class="f">Date<input name="d" type="date" required value="'+esc(x.d||todayS())+'" max="'+todayS()+'"></label></div><label class="f">Reference<small>For example the M-Pesa code</small><input name="ref" maxlength="60" value="'+esc(x.ref||'')+'"></label>',
   async function(fd){
     var a=Math.round((Number(fd.get('a'))||0)*100)/100,name=String(fd.get('name')||'').trim();if(!name||a<=0){toast('Enter the name and the amount.');return}
     var id=x.id||uid(),d={t:'ext',id:id,occ:occId,name:name,phone:String(fd.get('phone')||'').trim(),note:String(fd.get('note')||'').trim(),amount:a,m:String(fd.get('m')),ref:String(fd.get('ref')||'').trim(),d:String(fd.get('d')),by:x.by||actor(),at:x.at||Date.now()};
     try{await put('welfare/x_'+id,d);await auditLog(xid?'Welfare friend contribution edited':'Welfare friend contribution',name+' · '+money(a)+' · '+o.name);closeModal();toast('Recorded.')}catch(e){fail(e)}
   },{ok:'Save'});
}
function wfExtDel(xid){
  var x=S.wf.ext[xid];if(!x)return;
  openModal('Remove this contribution?','<p>'+esc(x.name)+' · '+money(x.amount)+' '+esc(S.cfg.currency||'')+'</p>',async function(){try{await del('welfare/x_'+xid);await auditLog('Welfare friend contribution removed',x.name+' · '+money(x.amount));closeModal()}catch(e){fail(e)}},{ok:'Remove',danger:true});
}
function wfPrintOcc(id){
  var o=S.wf.occ[id],cs=wfConsOf(id),cur=S.cfg.currency||'';
  var rows=cs.map(function(c,i){var st=wfState(c);return '<tr><td>'+(i+1)+'</td><td>'+esc(wfName(c.emp,c.name))+'</td><td>'+esc(deptName(wfDept(c.emp,c.dept)))+'</td><td class="num">'+money(c.amount)+'</td><td class="num">'+money(wfPaid(c))+'</td><td class="num">'+money(wfBal(c))+'</td><td>'+esc(st[1])+'</td><td></td></tr>'}).join('');
  var s=wfOccSum(o);
  $('#printsheet').innerHTML='<div class="pv">'+logoTag('pvl')+'<h2>'+esc(S.cfg.org)+' · Welfare contribution list</h2><div class="meta"><span><b>Member:</b> '+esc(o.name)+'</span><span><b>Relative:</b> '+esc(o.benName)+' ('+esc(o.rel)+')</span><span><b>Date:</b> '+esc(o.date)+'</span><span><b>Each:</b> '+esc(cur)+' '+money(o.amount)+'</span><span><b>Pay by:</b> '+esc(o.due||'')+'</span></div><table><thead><tr><th>#</th><th>Member</th><th>Department</th><th class="num">Amount</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th><th>Signature</th></tr></thead><tbody>'+rows+'<tr><td></td><td><b>Total</b></td><td></td><td class="num"><b>'+money(s.exp)+'</b></td><td class="num"><b>'+money(s.paid)+'</b></td><td class="num"><b>'+money(s.bal)+'</b></td><td></td><td></td></tr>'+wfExtOf(id).map(function(x){return '<tr><td></td><td>'+esc(x.name)+' (friend)</td><td></td><td class="num">'+money(x.amount)+'</td><td class="num">'+money(x.amount)+'</td><td></td><td>'+esc(x.m||'')+'</td><td></td></tr>'}).join('')+'</tbody></table><p class="foot">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</p></div>';
  try{window.print()}catch(e){toast('Printing is not available in this view.')}
  setTimeout(function(){$('#printsheet').innerHTML=''},1500);
}

/* ---------- reports ---------- */
function wfRows(){
  var rows=[];
  wfConList().forEach(function(c){
    var o=S.wf.occ[c.occ];if(!o||o.status==='cancelled')return;
    if(o.date<ui.repFrom||o.date>ui.repTo)return;
    if(ui.dept&&wfDept(c.emp,c.dept)!==ui.dept)return;
    if(ui.wfOcc&&c.occ!==ui.wfOcc)return;
    if(ui.wfMem&&c.emp!==ui.wfMem)return;
    rows.push({c:c,o:o});
  });
  rows.sort(function(a,b){return a.o.date<b.o.date?1:a.o.date>b.o.date?-1:wfName(a.c.emp,a.c.name).localeCompare(wfName(b.c.emp,b.c.name))});
  return rows;
}
function wfLast(c){return (c.pays||[]).slice(-1)[0]||{}}
function wfRep(id){
  var C=wfCfg(),t=todayS(),days=function(d){return Math.max(0,Math.round((new Date(t)-new Date(d))/86400000))};
  if(id==='wf_con'){return {cols:['Occasion date','Member who lost a relative','Relative','Relationship','Contributor','Staff no','Department','#Amount','#Paid','#Balance','Status','Method','Date paid','Reference'],rows:wfRows().map(function(r){var c=r.c,l=wfLast(c);return [r.o.date,r.o.name,r.o.benName,r.o.rel,wfName(c.emp,c.name),wfNo(c.emp),deptName(wfDept(c.emp,c.dept)),+c.amount||0,wfPaid(c),wfBal(c),wfState(c)[1],l.m||'',l.d||'',l.ref||'']})}}
  if(id==='wf_paid'){return {cols:['Contributor','Staff no','Department','Occasion date','Member who lost a relative','Relationship','#Amount','#Paid','Status','Method','Date paid','Reference'],rows:wfRows().filter(function(r){return wfPaid(r.c)>0}).map(function(r){var c=r.c,l=wfLast(c);return [wfName(c.emp,c.name),wfNo(c.emp),deptName(wfDept(c.emp,c.dept)),r.o.date,r.o.name,r.o.rel,+c.amount||0,wfPaid(c),wfState(c)[1],(c.pays||[]).map(function(p){return p.m}).filter(function(x,i,a){return a.indexOf(x)===i}).join(', '),l.d||'',(c.pays||[]).map(function(p){return p.ref}).filter(Boolean).join(', ')]})}}
  if(id==='wf_unpaid'){return {cols:['Contributor','Staff no','Department','Occasion date','Member who lost a relative','#Balance','Pay by','#Days overdue','Status'],rows:wfRows().filter(function(r){return r.c.status!=='waived'&&wfBal(r.c)>0}).map(function(r){var c=r.c,od=r.o.due&&r.o.due<t?days(r.o.due):0;return [wfName(c.emp,c.name),wfNo(c.emp),deptName(wfDept(c.emp,c.dept)),r.o.date,r.o.name,wfBal(c),r.o.due||'',od,wfState(c)[1]]})}}
  if(id==='wf_def'){
    var by={};wfRows().forEach(function(r){var c=r.c;if(c.status==='waived'||wfBal(c)<=0)return;var o=by[c.emp]||(by[c.emp]={n:0,od:0,owe:0,old:''});o.n++;o.owe+=wfBal(c);if(!c.dedMonth&&r.o.due&&r.o.due<t){o.od++;if(!o.old||r.o.due<o.old)o.old=r.o.due}});
    return {cols:['Member','Staff no','Department','Status','#Occasions unpaid','#Overdue','#Amount owing','Oldest due date','Flag'],rows:Object.keys(by).filter(function(k){return by[k].n}).sort(function(a,b){return by[b].od-by[a].od||by[b].owe-by[a].owe}).map(function(k){var o=by[k],m=S.wf.mem[k]||{};return [wfName(k,m.name),wfNo(k),deptName(wfDept(k,m.dept)),({active:'Active',suspended:'Deactivated',removed:'Removed',left:'Left'})[m.status]||'',o.n,o.od,o.owe,o.old,C.defaultLimit>0&&o.od>=C.defaultLimit?'Defaulter':(o.od?'Overdue':'')]})}
  }
  if(id==='wf_member'){
    var rows=wfRows(),tp=0,tpd=0,tb=0;
    var out=rows.map(function(r){var c=r.c;tp+=+c.amount||0;tpd+=wfPaid(c);tb+=wfBal(c);var l=wfLast(c);return [wfName(c.emp,c.name),wfNo(c.emp),r.o.date,r.o.name+' ('+r.o.benName+', '+r.o.rel+')',+c.amount||0,wfPaid(c),wfBal(c),wfState(c)[1],l.d||'',l.m||'',l.ref||'']});
    if(out.length)out.push(['Total','','','',tp,tpd,tb,'','','','']);
    return {cols:['Member','Staff no','Occasion date','Occasion','#Charged','#Paid','#Balance','Status','Date paid','Method','Reference'],rows:out};
  }
  if(id==='wf_recv'){
    var rr=[],tm=0,tf=0,tpay=0;
    wfOccList().filter(function(o){return o.status!=='cancelled'&&o.date>=ui.repFrom&&o.date<=ui.repTo&&(!ui.wfMem||o.emp===ui.wfMem)&&(!ui.dept||wfDept(o.emp,o.dept)===ui.dept)}).forEach(function(o){var s=wfOccSum(o),po=(o.payout&&+o.payout.amount)||0;tm+=s.paid;tf+=s.fr;tpay+=po;rr.push([o.date,o.name,deptName(wfDept(o.emp,o.dept)),o.benName,o.rel,s.npaid,s.paid,s.fr,s.paid+s.fr,po,s.paid+s.fr-po,o.payout?o.payout.date:'',o.payout?o.payout.m:'',o.payout?o.payout.ref:''])});
    if(rr.length)rr.push(['Total','','','','','',tm,tf,tm+tf,tpay,tm+tf-tpay,'','','']);
    return {cols:['Occasion date','Member','Department','Relative','Relationship','#Members paid','#From members','#From friends','#Total contributed','#Paid out','#Held by treasurer','Payout date','Method','Reference'],rows:rr};
  }
  if(id==='wf_occ'){
    var ro=[],te=0,tc2=0,to=0,tf2=0;
    wfOccList().filter(function(o){return o.date>=ui.repFrom&&o.date<=ui.repTo&&(!ui.dept||wfDept(o.emp,o.dept)===ui.dept)}).forEach(function(o){var s=wfOccSum(o);if(o.status!=='cancelled'){te+=s.exp;tc2+=s.paid;to+=s.bal;tf2+=s.fr}ro.push([o.date,o.name,o.benName+' ('+o.rel+')',+o.amount||0,s.n,s.npaid,s.nunpaid,s.exp,s.paid,s.fr,s.paid+s.fr,s.bal,s.exp?Math.round(s.paid/s.exp*100)+'%':'',o.status==='cancelled'?'Cancelled':o.status==='closed'?'Closed':'Open'])});
    if(ro.length)ro.push(['Total','','','','','','',te,tc2,tf2,tc2+tf2,to,te?Math.round(tc2/te*100)+'%':'','']);
    return {cols:['Date','Member','Relative','#Each','#Members charged','#Paid','#Not paid','#Expected','#From members','#From friends','#Total collected','#Outstanding','#% of members paid','Status'],rows:ro};
  }
  if(id==='wf_friends'){
    var rf=[],tt=0;
    Object.keys(S.wf.ext||{}).map(function(k){return S.wf.ext[k]}).filter(function(x){var o=S.wf.occ[x.occ];return o&&o.status!=='cancelled'&&(x.d||'')>=ui.repFrom&&(x.d||'')<=ui.repTo&&(!ui.wfOcc||x.occ===ui.wfOcc)&&(!ui.wfMem||o.emp===ui.wfMem)&&(!ui.dept||wfDept(o.emp,o.dept)===ui.dept)}).sort(function(a,b){return a.d<b.d?1:-1}).forEach(function(x){var o=S.wf.occ[x.occ];tt+=(+x.amount||0);rf.push([x.d,x.name,x.phone||'',x.note||'',o.name+' ('+o.benName+', '+o.rel+')',+x.amount||0,x.m||'',x.ref||'',x.by||''])});
    if(rf.length)rf.push(['Total','','','','',tt,'','','']);
    return {cols:['Date received','Friend','Phone','Note','Occasion','#Amount','Method','Reference','Received by'],rows:rf};
  }
  if(id==='wf_members'){
    return {cols:['Member','Staff no','Department','Status','Joined','#Beneficiaries','Beneficiaries','Salary deduction','#Contributed','#Owing','Flag'],rows:wfMemList().filter(function(m){return (!ui.dept||wfDept(m.emp,m.dept)===ui.dept)&&(!ui.wfRepSt||m.status===ui.wfRepSt)}).map(function(m){var cons=wfConList().filter(function(c){var o=S.wf.occ[c.occ];return c.emp===m.emp&&o&&o.status!=='cancelled'}),od=wfOverdue(m.emp).length;return [wfName(m.emp,m.name),(S.staff[m.emp]||{}).code||'',deptName(wfDept(m.emp,m.dept)),({active:'Active',suspended:'Deactivated',removed:'Removed',left:'Left'})[m.status]||'',m.joined||'',(m.bens||[]).length,(m.bens||[]).map(function(b){return b.name+' ('+b.rel+')'}).join('; '),m.deduct?'Yes':'No',cons.reduce(function(a,c){return a+wfPaid(c)},0),cons.reduce(function(a,c){return a+wfBal(c)},0),C.defaultLimit>0&&od>=C.defaultLimit?'Defaulter':''] })};
  }
  if(id==='wf_bens'){
    var rb=[];wfMemList().filter(function(m){return (!ui.dept||wfDept(m.emp,m.dept)===ui.dept)&&(!ui.wfRepSt||m.status===ui.wfRepSt)&&(!ui.wfMem||m.emp===ui.wfMem)}).forEach(function(m){(m.bens||[]).forEach(function(b){rb.push([wfName(m.emp,m.name),wfNo(m.emp),deptName(wfDept(m.emp,m.dept)),({active:'Active',suspended:'Deactivated',removed:'Removed',left:'Left'})[m.status]||'',b.name,b.rel,b.dob||'',b.phone||'',b.note||''])})});
    return {cols:['Member','Staff no','Department','Member status','Beneficiary','Relationship','Date of birth','Phone','Note'],rows:rb};
  }
  if(id==='wf_pay'){
    var rp=[],mf=ui.repFrom.slice(0,7),mt=ui.repTo.slice(0,7);
    wfConList().forEach(function(c){var o=S.wf.occ[c.occ];if(!o||o.status==='cancelled'||!c.dedMonth||c.dedMonth<mf||c.dedMonth>mt)return;if(ui.dept&&wfDept(c.emp,c.dept)!==ui.dept)return;if(ui.wfMem&&c.emp!==ui.wfMem)return;if(ui.wfOcc&&c.occ!==ui.wfOcc)return;rp.push([c.dedMonth,wfName(c.emp,c.name),wfNo(c.emp),deptName(wfDept(c.emp,c.dept)),o.name+' ('+o.benName+')',(c.viaRun===c.dedMonth||wfBal(c)<=0)?(+c.amount||0):wfBal(c),c.viaRun?'Deducted in payroll':'Scheduled'])});
    rp.sort(function(a,b){return a[0]<b[0]?1:a[0]>b[0]?-1:a[1].localeCompare(b[1])});
    return {cols:['Payroll month','Employee','Staff no','Department','Occasion','#Amount','Status'],rows:rp};
  }
  if(id==='wf_cash'){
    var ev=[];
    wfConList().forEach(function(c){var o=S.wf.occ[c.occ];if(!o||o.status==='cancelled')return;if(ui.wfOcc&&c.occ!==ui.wfOcc)return;if(ui.dept&&wfDept(c.emp,c.dept)!==ui.dept)return;if(ui.wfMem&&c.emp!==ui.wfMem)return;(c.pays||[]).forEach(function(p){if(p.d<ui.repFrom||p.d>ui.repTo)return;ev.push({d:p.d,at:p.at||0,ty:p.m==='Salary'?'Salary deduction':'Receipt',who:wfWho(c.emp,c.name),oc:o.name+' ('+o.benName+')',m:p.m,ref:p.ref||'',i:+p.a||0,o:0,by:p.by||''})})});
    Object.keys(S.wf.ext||{}).forEach(function(k){var x=S.wf.ext[k],o=S.wf.occ[x.occ];if(!o||o.status==='cancelled'||(ui.wfOcc&&x.occ!==ui.wfOcc)||(ui.wfMem&&o.emp!==ui.wfMem)||(ui.dept&&wfDept(o.emp,o.dept)!==ui.dept)||x.d<ui.repFrom||x.d>ui.repTo)return;ev.push({d:x.d,at:x.at||0,ty:'Receipt (friend)',who:x.name,oc:o.name+' ('+o.benName+')',m:x.m||'',ref:x.ref||'',i:+x.amount||0,o:0,by:x.by||''})});
    wfOccList().forEach(function(o){if(o.status==='cancelled'||(ui.wfOcc&&o.id!==ui.wfOcc)||(ui.wfMem&&o.emp!==ui.wfMem))return;((o.payout&&o.payout.parts)||(o.payout?[{a:o.payout.amount,d:o.payout.date,m:o.payout.m,ref:o.payout.ref}]:[])).forEach(function(p){if(p.d<ui.repFrom||p.d>ui.repTo)return;ev.push({d:p.d,at:0,ty:'Payout',who:o.name,oc:o.name+' ('+o.benName+')',m:p.m,ref:p.ref||'',i:0,o:+p.a||0,by:(o.payout&&o.payout.by)||''})})});
    ev.sort(function(a,b){return a.d<b.d?-1:a.d>b.d?1:a.at-b.at});
    var run=0,ti=0,to2=0,rc=ev.map(function(e){run+=e.i-e.o;ti+=e.i;to2+=e.o;return [e.d,e.ty,e.who,e.oc,e.m,e.ref,e.i||'',e.o||'',run,e.by]});
    if(rc.length)rc.push(['Total','','','','','',ti,to2,ti-to2,'']);
    return {cols:['Date','Type','Member','Occasion','Method','Reference','#Received','#Paid out','#Balance held','Recorded by'],rows:rc};
  }
  return {cols:[],rows:[]};
}
var WF_REPS=[
 {id:'wf_con',name:'Welfare: contributions by occasion',min:1,wf:1,f:'range dept wocc wmem'},
 {id:'wf_paid',name:'Welfare: members who have contributed',min:1,wf:1,f:'range dept wocc wmem'},
 {id:'wf_unpaid',name:'Welfare: not yet paid',min:1,wf:1,f:'range dept wocc wmem'},
 {id:'wf_def',name:'Welfare: defaulters by member',min:1,wf:1,f:'range dept wocc'},
 {id:'wf_member',name:'Welfare: statement for a member',min:1,wf:1,f:'range dept wmem'},
 {id:'wf_recv',name:'Welfare: amounts received by members',min:1,wf:1,f:'range dept wmem'},
 {id:'wf_occ',name:'Welfare: occasions summary',min:1,wf:1,f:'range dept'},
 {id:'wf_cash',name:'Welfare: treasurer cash book',min:1,wf:1,f:'range dept wocc wmem'},
 {id:'wf_friends',name:'Welfare: contributions from friends',min:1,wf:1,f:'range dept wocc wmem'},
 {id:'wf_pay',name:'Welfare: deducted from salary',min:1,wf:1,f:'range dept wocc wmem'},
 {id:'wf_members',name:'Welfare: members register',min:1,wf:1,f:'asat dept wst'},
 {id:'wf_bens',name:'Welfare: beneficiaries register',min:1,wf:1,f:'asat dept wst wmem'}];
var wfRepOk=function(r){return !r.wf||wfOfficer()};
function wfRepCtl(f){
  var c='';
  if(f.indexOf('wmem')>-1)c+='<select id="wmem" data-bind="wfMem" aria-label="Member"><option value="">All members</option>'+opts(wfMemList(),ui.wfMem||'',function(m){return m.emp},function(m){return wfName(m.emp,m.name)})+'</select>';
  if(f.indexOf('wocc')>-1)c+='<select id="wocc" data-bind="wfOcc" aria-label="Occasion"><option value="">All occasions</option>'+opts(wfOccList(),ui.wfOcc||'',function(o){return o.id},function(o){return o.date+' '+o.name+' ('+o.rel+')'})+'</select>';
  if(f.indexOf('wst')>-1)c+='<select id="wst" data-bind="wfRepSt" aria-label="Status"><option value="">All statuses</option>'+opts([['active','Active'],['suspended','Deactivated'],['removed','Removed'],['left','Left']],ui.wfRepSt||'',function(x){return x[0]},function(x){return x[1]})+'</select>';
  return c;
}
