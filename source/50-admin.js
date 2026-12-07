
/* ================= reports ================= */
var REPORTS=[
 {id:'late',name:'Late attendance',min:2,f:'range dept'},
 {id:'outing',name:'Out-of-office breaks (destination)',min:2,f:'range dept'},
 {id:'daily',name:'Attendance register (daily detail)',min:2,f:'range dept'},
 {id:'monthly',name:'Attendance summary',min:2,f:'range dept'},
 {id:'staff',name:'Employee register',min:2,f:'asat dept'},
 {id:'depts',name:'Departments',min:2,f:'asat'},
 {id:'leaves',name:'Leave requests',min:2,f:'range dept'},
 {id:'balances',name:'Leave balances',min:2,f:'year dept'},
 {id:'approvals',name:'Leave approvals log',min:2,f:'range dept'},
 {id:'payroll',name:'Payroll summary by department',min:3,f:'mon pg'},
 {id:'statutory',name:'Statutory deductions schedule',min:3,f:'mon dept pg'},
 {id:'accounts',name:'Security: accounts and access',min:3,f:'asat dept'},
 {id:'audit',name:'Audit trail (user activity log)',min:3,f:'range audit'},{id:'signins',name:'Sign-in and sign-out log',min:3,f:'range audit'}].concat(WF_REPS).concat(PT_REPS).concat(TX_REPS).concat(AD_REPS).concat(LV_REPS).concat(CM_REPS).concat(MK_REPS).concat(FL_REPS).concat(RT_REPS).concat(HT_REPS).concat(BZ_REPS).concat(SC_REPS).concat(FE_REPS).concat(ST_REPS).concat(AC_REPS).concat(PR_REPS).concat(AS_REPS).concat(VT_REPS).concat(DN_REPS).concat(HL_REPS);
var PRESETS=[['','Custom'],['today','Today'],['week','Last 7 days'],['month','This month'],['lastmonth','Last month'],['d30','Last 30 days'],['year','This year']];
function applyPreset(k){
  var t=todayS(),m=monthOf(t),pm=monthOf(addD(m+'-01',-1));
  if(k==='today'){ui.repFrom=t;ui.repTo=t}
  else if(k==='week'){ui.repFrom=addD(t,-6);ui.repTo=t}
  else if(k==='month'){ui.repFrom=m+'-01';ui.repTo=t}
  else if(k==='lastmonth'){ui.repFrom=pm+'-01';ui.repTo=pm+'-'+pad(lastDay(pm))}
  else if(k==='d30'){ui.repFrom=addD(t,-29);ui.repTo=t}
  else if(k==='year'){ui.repFrom=t.slice(0,4)+'-01-01';ui.repTo=t}
}
function wfRepExtra(R){var f=R.f.split(' '),x='';if(f.indexOf('wmem')>-1&&ui.wfMem)x+=' · '+wfName(ui.wfMem);if(f.indexOf('wocc')>-1&&ui.wfOcc&&S.wf.occ[ui.wfOcc])x+=' · '+S.wf.occ[ui.wfOcc].name+' ('+S.wf.occ[ui.wfOcc].date+')';if(f.indexOf('wst')>-1&&ui.wfRepSt)x+=' · '+ui.wfRepSt;return x}
function repPeriod(R){return repPeriod0(R)+(R.wf?wfRepExtra(R):'')}
function repPeriod0(R){
  var f=R.f.split(' ');
  if(f.indexOf('ev')>-1)return (S.vt.ev[ui.vtRepEv]||{}).title||'Choose an election';
  if(f.indexOf('mon')>-1)return monLabel(ui.repMon);
  if(f.indexOf('year')>-1)return 'Year '+ui.lvYear;
  if(f.indexOf('asat')>-1)return 'As at '+ui.repTo;
  return ui.repFrom+' to '+ui.repTo;
}
function repData(id){REPDEC=0;
  if(id.indexOf('wf_')===0)return wfRep(id);
  if(id.indexOf('pt_')===0)return ptRep(id);
  if(id.indexOf('sc_')===0)return scRep(id);
  if(id.indexOf('fe_')===0)return feRep(id);
  if(id.indexOf('st_')===0)return stRep(id);
  if(id.indexOf('ac_')===0){REPDEC=1;return acRep(id)}
  if(id.indexOf('as_')===0){REPDEC=1;return asRep(id)}
  if(id.indexOf('vt_')===0)return vtRep(id);
  if(id.indexOf('lv_')===0)return lvRep(id);
  if(id.indexOf('cm_')===0)return cmRep(id);
  if(id.indexOf('mk_')===0){REPDEC=1;return mkRep(id)}
  if(id.indexOf('fl_')===0){REPDEC=1;return flRep(id)}
  if(id.indexOf('rt_')===0){REPDEC=1;return rtRep(id)}
  if(id.indexOf('ht_')===0){REPDEC=1;return htRep(id)}
  if(id.indexOf('bz_')===0){REPDEC=1;return bzRep(id)}
  if(id.indexOf('ad_')===0)return adRep(id);
  if(id.indexOf('tx_')===0)return txRep(id);
  if(id.indexOf('pr_')===0)return prRep(id);
  if(id.indexOf('dn_')===0||id.indexOf('hl_')===0)return opsRep(id);
  var now=Date.now(),L=filtered(true),tl=function(ms){return ms?dstr(ms)+' '+hmOf(ms):''},act=function(){return L.filter(function(s){return s.active!==false})};
  var asat=function(s){return !s.start||s.start<=ui.repTo};
  if(id==='staff')return {cols:['Employee','Staff no','Department','Job title','Role','Username','Start date','Weekly off','Status'],rows:L.filter(asat).map(function(s){return [s.name,s.code,deptName(s.deptId),s.title,ROLES[s.role]||'Employee',s.username,s.start,s.offDay===''||s.offDay==null?'Rostered':DOW[s.offDay],s.active===false?'Inactive':'Active']})};
  if(id==='depts')return {cols:['Department','Head','#Active staff','#Inactive'],rows:Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}).map(function(d){var n=staffList(true).filter(function(s){return s.deptId===d.id&&(!s.start||s.start<=ui.repTo)}),a=n.filter(function(s){return s.active!==false}).length;return [d.name,(S.staff[d.head]||{}).name||'',a,n.length-a]})};
  if(id==='outing'){loadRange(ui.repFrom,ui.repTo);var orows=[],tt=todayS();
    for(var od=ui.repFrom;od<=ui.repTo&&od<=tt;od=addD(od,1)){act().forEach(function(s){var r=rec(s.id,od);(r&&r.b||[]).forEach(function(x){if(x.k!=='Other')return;orows.push([od,s.name,deptName(s.deptId),hmOf(x.s),x.e?hmOf(x.e):'Not back',x.e?Math.round((x.e-x.s)/60000):'',x.w||'(not recorded)',x.p==='official'?'Official duty':x.p==='personal'?'Personal':''])})})}
    return {cols:['Date','Employee','Department','Out','Back','#Minutes','Destination','Purpose'],rows:orows}}
  if(id==='late'||id==='daily'){
    loadRange(ui.repFrom,ui.repTo);var rows=[],t=todayS();
    var st=String(S.cfg.startTime||'08:00');
    for(var ds=ui.repFrom;ds<=ui.repTo&&ds<=t;ds=addD(ds,1)){
      act().forEach(function(s){
        var i=dayStatus(s,ds),r=i.r;
        if(id==='late'){var m=lateMin(r,s);if(m)rows.push([ds,s.name,s.code,deptName(s.deptId),hmOf(r.i),st,m])}
        else if(i.k!=='na'&&i.k!=='future'){var g=r&&r.g&&r.g.i;rows.push([ds,s.name,deptName(s.deptId),r?hmOf(r.i):'',r&&r.o?hmOf(r.o):'',r?brk(r,now):'',r?hrs(workedMin(r,now)):'',r?lateMin(r,s):'',i.k==='leave'?ltName(i.lv.type):PILL[i.k][1],!r?'':!g||g.na?'No fix':g.ok===true?'On site':g.ok===false?'Off site':'Located'])}
      });
    }
    if(id==='late'){rows.sort(function(a,b){return a[0]<b[0]?-1:a[0]>b[0]?1:b[6]-a[6]});return {cols:['Date','Employee','Staff no','Department','Clock in','Expected start','#Minutes late'],rows:rows}}
    return {cols:['Date','Employee','Department','Clock in','Clock out','#Break min','#Hours','#Late min','Status','Location'],rows:rows};
  }
  if(id==='monthly'){loadRange(ui.repFrom,ui.repTo);return {cols:['Employee','Department','#Days worked','#Hours','#Avg h/day','#Short days','#Late days','#Late min','#Absent','#Leave days','#Weekly offs','#No clock-out','#Break min'],rows:act().map(function(s){var p=periodRange(s.id,ui.repFrom,ui.repTo);return [s.name,deptName(s.deptId),p.present,hrs(p.worked),p.present?hrs(p.worked/p.present):'0.0',p.short,p.late,p.lateMin,p.absent,p.leaveP+p.leaveU,p.off,p.noout,p.brk]})}}
  var leavesIn=function(statusOk){return Object.keys(S.leaves).map(function(k){return S.leaves[k]}).filter(function(l){return (inScope(l.empId))&&statusOk(l)&&l.from<=ui.repTo&&ui.repFrom<=l.to&&(!ui.dept||(S.staff[l.empId]||{}).deptId===ui.dept)}).sort(function(a,b){return a.from<b.from?-1:1})};
  if(id==='leaves')return {cols:['Employee','Department','Leave type','From','To','#Days','Status','Decided by','Comment'],rows:leavesIn(function(){return true}).map(function(l){var s=S.staff[l.empId]||{};return [l.empName||s.name,deptName(s.deptId),ltName(l.type),l.from,l.to,l.days,l.status,l.by||'',l.comment||'']})};
  if(id==='approvals')return {cols:['Employee','Leave type','From','To','#Days','Decision','Decided by','Decided on','Comment'],rows:leavesIn(function(l){return l.status==='approved'||l.status==='rejected'}).map(function(l){return [l.empName||(S.staff[l.empId]||{}).name,ltName(l.type),l.from,l.to,l.days,l.status,l.by||'',l.decided?dstr(l.decided):'',l.comment||'']})};
  if(id==='balances'){var types=LT.filter(function(t){return t.id!=='weeklyoff'&&t.id!=='unpaid'});loadYear(ui.lvYear);return {cols:['Employee','Department'].concat(types.map(function(t){return '#'+t.name+' left'})).concat(['#Weekly-off taken','#Unpaid taken']),rows:act().map(function(s){return [s.name,deptName(s.deptId)].concat(types.map(function(t){var b=balanceOf(s,t.id,ui.lvYear);return b.bal!==null?b.bal:b.used+' taken'})).concat([leaveUsed(s.id,'weeklyoff',ui.lvYear),leaveUsed(s.id,'unpaid',ui.lvYear)])})}}
  if(id==='payroll'){var by={};staffList().filter(pgRepMatch).forEach(function(s){var c=calcPay(s,ui.repMon),k=s.deptId||'',o=by[k]||(by[k]={n:0,g:0,u:0,p:0,ns:0,sh:0,ah:0,ao:0,net:0});o.n++;o.g+=c.gross;o.u+=c.unwDed;o.p+=c.paye;o.ns+=c.nssf;o.sh+=c.shif;o.ah+=c.ahl;o.ao+=c.adv+c.oth+(c.wel||0);o.net+=c.net});
    var rows=Object.keys(by).sort(function(a,b){return deptName(a).localeCompare(deptName(b))}).map(function(k){var o=by[k];return [deptName(k),o.n,o.g,o.u,o.p,o.ns,o.sh,o.ah,o.ao,o.net]}),tot=rows.reduce(function(a,r){return a.map(function(v,i){return i===0?'Total':v+r[i]})},[ 'Total',0,0,0,0,0,0,0,0,0]);rows.push(tot);
    return {cols:['Department','#Staff','#Gross','#Less unworked','#PAYE','#NSSF','#SHIF','#Housing levy','#Advances, other','#Net pay'],rows:rows}}
  if(id==='statutory')return {cols:['Employee','KRA PIN','ID no','NSSF no','SHA no','#Pay for deductions','#NSSF employee','#NSSF employer','#SHIF','#Housing levy employee','#Housing levy employer','#PAYE'],rows:act().filter(pgRepMatch).map(function(s){var c=calcPay(s,ui.repMon);return [s.name,c.kra,c.idNo,c.nssfNo,c.shifNo,c.earned,c.nssf,c.erNssf,c.shif,c.ahl,c.erAhl,c.paye]})};
  if(id==='accounts')return {cols:['Employee','Username','Role','Status','Login','Password last set'],rows:L.filter(asat).map(function(s){var a=S.auth[s.id]||{};return [s.name,s.username,ROLES[s.role]||'Employee',s.active===false?'Inactive':'Active',acctState(s)[1],a.at?dstr(a.at):'']})};
  if(id==='audit'){ui.auFrom=ui.repFrom;ui.auTo=ui.repTo;loadAudit();return {cols:['When','User','Action','Detail'],rows:auditRows().map(function(x){return [tl(x.at),x.by,x.a,x.d]})}}
  if(id==='signins'){ui.auFrom=ui.repFrom;ui.auTo=ui.repTo;loadAudit();return {cols:['When','User','Event'],rows:auditRows().filter(function(x){return x.a==='Sign in'||x.a==='Sign out'}).map(function(x){return [tl(x.at),x.by||x.d,x.a]})}}
  return {cols:[],rows:[]};
}
function repOk(r){
  if(r.pt)return ptRepOk(r);
  if(r.sc)return scRepOk(r);
  if(r.fe)return feRepOk(r);
  if(r.st)return stRepOk(r);
  if(r.ac)return acRepOk(r);
  if(r.pr)return prRepOk(r);
  if(r.as)return asRepOk(r);
  if(r.vt)return vtRepOk(r);
  if(r.lv)return lvAccess();
  if(r.cm)return cmAccess();
  if(r.mk)return mkAccess()&&hasRight('market');
  if(r.fl)return flAccess()&&hasRight('fuel');
  if(r.rt)return rtAccess()&&hasRight('rental');
  if(r.ht)return htAccess()&&hasRight('hotel');
  if(r.bz)return bzAccess();
  if(r.ad)return adAccess();
  if(r.tx)return txAccess()&&(hasRight('tickets')||hasRight('tixfin'));
  if(r.dn)return dnRepOk(r);
  if(r.hl)return hlRepOk(r);
  if(!hasMod('reports'))return false;
  if(RMOD[r.id]&&!hasMod(RMOD[r.id]))return false;
  if(r.wf)return wfRepOk(r);
  if(level()>=3)return true;
  if(!(level()>=2||hasRight('reports')))return false;
  if(r.id==='payroll'||r.id==='statutory')return hasRight('payroll');
  if(r.id==='audit'||r.id==='signins')return hasRight('audit');
  return r.min<=2;
}
function curRep(){var avail=REPORTS.filter(repOk);if(!avail.some(function(r){return r.id===ui.rep}))ui.rep=avail[0].id;return avail.filter(function(r){return r.id===ui.rep})[0]}
var REPDEC=0;
function cellTxt(v,i,cols){return typeof v==='number'?(REPDEC?(v===0?'':acM(v)):Number.isInteger(v)&&Math.abs(v)>=1000?money(v):String(v)):String(v==null?'':v)}
function sheetHtml(R,D){
  var deptTxt=ui.dept&&R.f.indexOf('dept')>-1?' · '+esc(deptName(ui.dept)):'';
  var rows=D.rows.map(function(r){return '<tr>'+r.map(function(v,i){return '<td'+(D.cols[i][0]==='#'?' class="num"':'')+'>'+esc(cellTxt(v))+'</td>'}).join('')+'</tr>'}).join('');
  return '<div class="pv">'+logoTag('pvl')+'<h2>'+esc(S.cfg.org)+' · '+esc(R.name)+'</h2>'+(curBrand().motto?'<p class="sub"><em>'+esc(curBrand().motto)+'</em></p>':'')+'<div class="meta"><span><b>Period:</b> '+esc(repPeriod(R))+deptTxt+'</span><span><b>Rows:</b> '+D.rows.length+'</span><span><b>Generated:</b> '+esc(dstr(Date.now())+' '+hmOf(Date.now()))+'</span></div>'+
   '<div class="pvscroll"><table><thead><tr>'+D.cols.map(function(c){return '<th'+(c[0]==='#'?' class="num"':'')+'>'+esc(c.replace(/^#/,''))+'</th>'}).join('')+'</tr></thead><tbody>'+(rows||'<tr><td colspan="'+D.cols.length+'">Nothing to report for these choices.</td></tr>')+'</tbody></table></div><div class="pvfoot">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</div></div>';
}
function vReports(){
  var l=level(),avail=REPORTS.filter(repOk),R=curRep(),D=repData(R.id),f=R.f.split(' ');
  var ctl='<select id="rep" data-bind="rep" aria-label="Report">'+opts(avail,ui.rep,function(r){return r.id},function(r){return r.name})+'</select>';
  if(f.indexOf('mon')>-1)ctl+='<select id="rmon" data-bind="repMon" aria-label="Pay month">'+opts(monthOptions(),ui.repMon,null,monLabel)+'</select>';
  if(f.indexOf('year')>-1)ctl+='<select id="ryear" data-bind="lvYear" aria-label="Year">'+opts([String(new Date().getFullYear()),String(new Date().getFullYear()-1)],ui.lvYear)+'</select>';
  if(f.indexOf('range')>-1)ctl+='<select id="rpre" data-bind="repPre" aria-label="Period preset">'+opts(PRESETS,'',function(p){return p[0]},function(p){return p[1]})+'</select><input id="rfrom" data-bind="repFrom" type="date" value="'+ui.repFrom+'" aria-label="From"><input id="rto" data-bind="repTo" type="date" value="'+ui.repTo+'" aria-label="To">';
  if(f.indexOf('asat')>-1)ctl+='<input id="rto" data-bind="repTo" type="date" value="'+ui.repTo+'" aria-label="As at date">';
  if(f.indexOf('audit')>-1)ctl+='<input id="auq" data-bind="auQ" type="search" placeholder="Search" value="'+esc(ui.auQ)+'">'+auFilters();
  ctl+=wfRepCtl(f)+ptRepCtl(f)+scRepCtl(f)+feRepCtl(f)+acRepCtl(f)+vtRepCtl(f)+(f.indexOf('pg')>-1&&pgList().length?'<select data-bind="repPg" aria-label="Payroll group"><option value="*">All payroll groups</option>'+opts([{id:'_',name:'Main payroll'}].concat(pgList()),ui.repPg||'*',function(x){return x.id},function(x){return x.name})+'</select>':'');
  if(f.indexOf('dept')>-1&&(l>=3||R.wf||R.pt))ctl+=deptSel(ui.dept);
  var rows=D.rows.map(function(r){return '<tr>'+r.map(function(v,i){return '<td'+(D.cols[i][0]==='#'?' class="num"':'')+'>'+esc(cellTxt(v))+'</td>'}).join('')+'</tr>'}).join('');
  var btns='<button class="btn" data-act="repPreview">Preview</button><button class="btn" data-act="repPrint">Print</button><button class="btn" data-act="repPdf">PDF</button><button class="btn" data-act="repXlsx">Excel</button><button class="btn" data-act="repCsv">CSV</button>';
  return head('Reports',esc(R.name)+' · '+esc(repPeriod(R))+' · '+D.rows.length+' row'+(D.rows.length===1?'':'s'),'<div class="filters">'+ctl+'</div><div class="actions">'+btns+'</div>')+(D.rows.length?tbl(D.cols,[rows]):'<div class="card empty"><p>Nothing to report for these choices.</p></div>')+
   (R.id==='late'?'<p class="sub">Late means clocking in more than '+(S.cfg.graceMin||0)+' minutes after the start time of '+esc(S.cfg.startTime||'08:00')+'. Minutes late count from the start time. Change both in System setup.</p>':'');
}
function repFile(R,ext){return 'report-'+R.id+'-'+(R.f.indexOf('mon')>-1?ui.repMon:R.f.indexOf('year')>-1?ui.lvYear:R.f.indexOf('asat')>-1?ui.repTo:ui.repFrom+'_to_'+ui.repTo)+'.'+ext}
async function repCsv(){var R=curRep(),D=repData(R.id);await download(repFile(R,'csv'),csv([[S.cfg.org+' - '+R.name],['Period: '+repPeriod(R)],[]].concat([D.cols.map(function(c){return c.replace(/^#/,'')})]).concat(D.rows)))}
function repPreview(){var R=curRep(),D=repData(R.id);openModal('Preview: '+R.name,sheetHtml(R,D),null,{wide:true});$('#dlgForm footer').insertAdjacentHTML('afterbegin','<button type="button" class="btn left" data-act="repXlsx">Excel</button><button type="button" class="btn" data-act="repPdf">PDF</button><button type="button" class="btn primary" data-act="repPrint">Print</button>')}
function repPrint(){
  var R=curRep(),D=repData(R.id);$('#printsheet').innerHTML=sheetHtml(R,D);
  try{window.print()}catch(e){toast('Printing is not available in this view. Use PDF instead.')}
  setTimeout(function(){$('#printsheet').innerHTML=''},1500);
}
async function repXlsx(){
  var R=curRep(),D=repData(R.id),X=window.XLSX;
  if(!X){toast('The Excel tool did not load. Downloading CSV instead.');return repCsv()}
  var aoa=[[S.cfg.org+' - '+R.name],['Period: '+repPeriod(R)+(ui.dept&&R.f.indexOf('dept')>-1?' · '+deptName(ui.dept):'')],['Generated: '+dstr(Date.now())+' '+hmOf(Date.now())],[],D.cols.map(function(c){return c.replace(/^#/,'')})].concat(D.rows.map(function(r){return r.map(function(v,i){return D.cols[i][0]==='#'&&v!==''&&isFinite(Number(v))?Number(v):v})})).concat([[],[COPYLINE()],[DEVLINE]]);
  var ws=X.utils.aoa_to_sheet(aoa);ws['!cols']=D.cols.map(function(c,i){var w=c.length;D.rows.slice(0,200).forEach(function(r){w=Math.max(w,String(r[i]==null?'':r[i]).length)});return {wch:Math.min(40,w+2)}});
  var wb=X.utils.book_new();X.utils.book_append_sheet(wb,ws,R.name.replace(/[\\\/\?\*\[\]:]/g,' ').slice(0,31));
  await download(repFile(R,'xlsx'),X.write(wb,{type:'array',bookType:'xlsx'}));
}
async function repPdf(){
  var R=curRep(),D=repData(R.id),J=window.jspdf&&window.jspdf.jsPDF;
  if(!J){toast('The PDF tool did not load. Use Print or Excel instead.');return}
  var doc=new J({unit:'mm',format:'a4',orientation:'landscape'}),W=297,H=210,X=10,usable=W-2*X,n=D.cols.length;
  var fs=n>10?7:n>7?8:9;doc.setFontSize(fs);
  var txt=D.rows.map(function(r){return r.map(function(v){return cellTxt(v)})});
  var wts=D.cols.map(function(c,i){var m=c.length;txt.slice(0,300).forEach(function(r){m=Math.max(m,Math.min(28,r[i].length))});return Math.max(6,m)});
  var tot=wts.reduce(function(a,b){return a+b},0),cw=wts.map(function(w){return w/tot*usable});
  var page=0,y=0,RH=fs*0.5+2.2;
  function top(){
    if(page)doc.addPage();page++;
    doc.setFillColor.apply(doc,pdfCol().a);doc.rect(0,0,W,16,'F');doc.setTextColor(255);doc.setFont('helvetica','bold');doc.setFontSize(13);var bl=curBrand();if(bl.logo){try{var lh=12,lw=Math.min(40,lh*(bl.logoRatio||1));doc.setFillColor(255,255,255);doc.rect(X,2,lw+2,lh+0.5,'F');doc.addImage(bl.logo,/^data:image\/png/.test(bl.logo)?'PNG':'JPEG',X+1,2.25,lw,lh)}catch(e){}}doc.text(S.cfg.org+'  |  '+R.name,W/2,10.5,{align:'center'});
    doc.setFillColor.apply(doc,pdfCol().g);doc.rect(0,16,W,1.5,'F');
    doc.setTextColor(40);doc.setFont('helvetica','normal');doc.setFontSize(8.5);doc.text('Period: '+repPeriod(R)+(ui.dept&&R.f.indexOf('dept')>-1?'  |  '+deptName(ui.dept):'')+'   Rows: '+D.rows.length+'   Generated: '+dstr(Date.now())+' '+hmOf(Date.now()),W/2,23,{align:'center'});
    y=27;doc.setFontSize(fs);hdr();
  }
  function hdr(){doc.setFillColor.apply(doc,pdfCol().a);doc.rect(X,y-RH+1.2,usable,RH,'F');doc.setTextColor(255);doc.setFont('helvetica','bold');var x=X;D.cols.forEach(function(c,i){var t=c.replace(/^#/,''),num=c[0]==='#';doc.text(doc.splitTextToSize(t,cw[i]-2)[0],x+cw[i]/2,y,{align:'center'});x+=cw[i]});y+=RH;doc.setFont('helvetica','normal');doc.setTextColor(0)}
  function foot(){doc.setDrawColor.apply(doc,pdfCol().g);doc.setLineWidth(.8);doc.line(X,H-10,W-X,H-10);doc.setFontSize(8);doc.setTextColor(70);doc.text(COPYLINE(),W/2,H-7.8,{align:'center'});doc.text(DEVLINE,W/2,H-4,{align:'center'});doc.text('Page '+page,W-X,H-6,{align:'right'});doc.setFontSize(fs);doc.setTextColor(0)}
  top();
  txt.forEach(function(r,k){
    if(y>H-16){foot();top()}
    if(k%2){doc.setFillColor(240,243,249);doc.rect(X,y-RH+1.2,usable,RH,'F')}
    var x=X;r.forEach(function(t,i){var num=D.cols[i][0]==='#',s=doc.splitTextToSize(t,cw[i]-2)[0]||'';doc.text(s,x+cw[i]/2,y,{align:'center'});x+=cw[i]});y+=RH;
  });
  if(!txt.length){doc.text('Nothing to report for these choices.',X,y+4)}
  foot();
  await download(repFile(R,'pdf'),doc.output('arraybuffer'));
}

/* ================= audit ================= */
function auAll(){var a=[];Object.keys(S.audit).forEach(function(k){var it=S.audit[k].items||{};Object.keys(it).forEach(function(i){a.push(it[i])})});return a}
function auFilters(){
  var A=auAll(),us={},ac={};A.forEach(function(x){if(x.by)us[x.by]=1;if(x.a)ac[x.a]=1});
  return '<select data-bind="auUser" aria-label="User"><option value="">All users</option>'+opts(Object.keys(us).sort(),ui.auUser||'',function(x){return x},function(x){return x})+'</select><select data-bind="auAct" aria-label="Action"><option value="">All actions</option>'+opts(Object.keys(ac).sort(),ui.auAct||'',function(x){return x},function(x){return x})+'</select>';
}
function auditRows(){
  var q=ui.auQ.trim().toLowerCase(),a=[];
  Object.keys(S.audit).forEach(function(k){var it=S.audit[k].items||{};Object.keys(it).forEach(function(i){a.push(it[i])})});
  return a.filter(function(x){return (!ui.auUser||x.by===ui.auUser)&&(!ui.auAct||x.a===ui.auAct)&&(!q||(x.by+' '+x.a+' '+x.d).toLowerCase().indexOf(q)>-1)}).sort(function(x,y){return y.at-x.at});
}
function vAudit(){
  var rows=auditRows(),shown=rows.slice(0,500);
  return head('Audit log','Who did what, newest first',
   '<input id="aufrom" data-bind="auFrom" type="date" value="'+ui.auFrom+'" aria-label="From"><input id="auto" data-bind="auTo" type="date" value="'+ui.auTo+'" aria-label="To"><input id="auq" data-bind="auQ" type="search" placeholder="Search" value="'+esc(ui.auQ)+'">'+auFilters()+'<button class="btn" data-act="auRep" data-m="repPreview">Preview</button><button class="btn" data-act="auRep" data-m="repPrint">Print</button><button class="btn" data-act="auRep" data-m="repPdf">PDF</button><button class="btn" data-act="auRep" data-m="repXlsx">Excel</button><button class="btn" data-act="auditCsv">CSV</button>')+
  (shown.length?tbl(['When','By','Action','Detail'],[shown.map(function(x){return '<tr><td class="mono">'+esc(dstr(x.at)+' '+hmOf(x.at))+'</td><td>'+esc(x.by)+'</td><td>'+esc(x.a)+'</td><td>'+esc(x.d)+'</td></tr>'}).join('')]):'<div class="card empty"><p>No activity recorded in this period.</p></div>')+
  (rows.length>500?'<p class="sub">Showing the latest 500 of '+rows.length+'. Narrow the dates or download the CSV.</p>':'');
}
async function auditCsv(){await download('audit-log-'+ui.auFrom+'-to-'+ui.auTo+'.csv',csv([['When','By','Action','Detail']].concat(auditRows().map(function(x){return [dstr(x.at)+' '+hmOf(x.at),x.by,x.a,x.d]}))))}

/* ================= security ================= */
function vSecurity(){
  var list=filtered(true);
  var rows=list.map(function(s){var a=acctState(s);
    return '<tr><td>'+who(s)+'</td><td class="mono">'+esc(s.username||'')+'</td><td>'+esc(ROLES[s.role]||'Employee')+'</td><td><span class="pill '+a[0]+'">'+a[1]+'</span></td><td>'+(s.active===false?'<span class="pill off"><i></i>Deactivated</span>':'<span class="pill ok"><i></i>Active</span>')+'</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-act="resetPw" data-id="'+s.id+'">Reset password</button> <button class="btn sm" data-act="toggleActive" data-id="'+s.id+'">'+(s.active===false?'Activate':'Deactivate')+'</button> <button class="btn sm warn" data-act="removeStaff" data-id="'+s.id+'">Remove</button></td></tr>'}).join('');
  var rq=(S.resets||[]).filter(function(x){return S.staff[x.id]&&S.staff[x.id].active!==false}).sort(function(a,b){return b.at-a.at});
  var rqCard=rq.length?'<div class="card" style="border-left:4px solid var(--gold,#B8860B)"><h2>Password reset requests<small>'+rq.length+' waiting</small></h2><p class="sub">These people used "Forgot password?" on the sign-in page. Create a temporary password and give it to them in person or by a private message. They choose their own when they sign in.</p>'+tbl(['Employee','Username','Asked',''],[rq.map(function(x){var s=S.staff[x.id];return '<tr><td>'+who(s)+'</td><td class="mono">'+esc(s.username||'')+'</td><td class="mono">'+esc(dstr(x.at)+' '+hmOf(x.at))+'</td><td style="text-align:right;white-space:nowrap"><button class="btn sm primary" data-act="resetPw" data-id="'+esc(s.id)+'">Create temporary password</button> <button class="btn sm" data-act="rqDismiss" data-id="'+esc(s.id)+'">Dismiss</button></td></tr>'}).join('')])+'</div>':'';
  return head('Security','Accounts, backups and access')+rqCard+numCard()+syncCard()+
  '<div class="card"><h2>Accounts<small>'+list.length+' shown</small></h2><div class="filters" style="margin-bottom:10px">'+filterBar()+'</div>'+(rows?tbl(['Employee','Username','Role','Login','Status',''],[rows]):'<p class="sub">No accounts match.</p>')+'<p class="sub" style="margin-top:8px">Deactivating blocks sign-in and removes the person from today\'s lists but keeps their history. Removing deletes the employee, pay file and login. Their past attendance and leave stay in the records.</p></div>'+
  '<div class="grid2"><div class="card"><h2>Backup and restore</h2><p class="sub">A backup holds employees, departments, pay details, attendance, leave and payroll runs. It also holds login hashes, so keep the file private. The developer password is not included.</p><div class="actions" style="margin-top:10px"><button class="btn primary" data-act="backup">Download backup</button><label class="btn" for="restore" style="cursor:pointer">Restore from file</label><input id="restore" type="file" accept="application/json,.json" hidden></div><p class="sub" style="margin-top:10px">Restore also reads a STAS 1.2 backup file and brings in its employees, departments, attendance and leave.</p></div>'+
  '<div class="card"><h2>How access works</h2>'+(SRV?'<p class="sub">Every request is checked on the server against the signed-in person\'s role. Employees can only clock and request leave for themselves. Supervisors see their department. HR and administrators manage people, leave and payroll. Only the developer account opens System setup.</p>':'<p class="sub">Signing in here identifies you in this system and sets what you can open. Who can open or change the page itself comes from its Share menu: HR and administrators need Editor access to save employee, department and pay changes. Everyone else needs Contributor access to clock and request leave.</p>')+'</div></div>';
}
async function srvSync(op){
  try{var r=await fetch('/api/sync/'+op,{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:'{}'});var j=await r.json().catch(function(){return {}});if(!r.ok)return {error:(j.error&&j.error.message)||'Request failed'};return j}catch(e){return {error:'Could not reach the server.'}}
}
function syncCard(){
  if(!SRV||level()<3)return '';
  if(ui.syncSt===undefined){ui.syncSt=null;srvSync('status').then(function(j){ui.syncSt=j.error?{error:j.error}:j;render()})}
  var j=ui.syncSt,h='<div class="card"><h2>Local server<small>a copy of this system on a computer in your office</small></h2><p class="sub">A computer in your organisation can run a full copy of this system (see the README, section Organisation server). It keeps working when the internet is down and swaps changes with the cloud when it is back, both ways. It also saves daily backup files on that computer. The sync key below is what links that computer to this system. Keep it private.</p>';
  if(!j)return h+'<p class="sub">Checking...</p></div>';
  if(j.error)return h+'<p class="sub">'+esc(j.error)+'</p></div>';
  h+=(j.keySet?'<p>A sync key exists. '+(j.lastSeen?'The local server last connected on <b>'+esc(new Date(j.lastSeen).toLocaleString())+'</b>.':'No local server has connected yet.')+'</p>':'<p class="sub">No sync key has been created yet.</p>')+'<div class="actions"><button class="btn primary" data-act="syncKey">'+(j.keySet?'Create a new sync key':'Create sync key')+'</button></div>'+(j.keySet?'<p class="sub">A new key stops the old one working. Enter the new key on the local server afterwards.</p>':'');
  if((j.conflicts||[]).length)h+='<div class="note info" style="margin-top:8px"><span><b>'+j.conflicts.length+' record(s) were changed in both places.</b> The later change was kept; the other copy was saved. '+j.conflicts.slice(0,5).map(function(c){return esc(c.path)+' ('+(c.loser==='cloud'?'cloud copy replaced':'local copy replaced')+')'}).join(', ')+(j.conflicts.length>5?', and more':'')+'</span></div>';
  return h+'</div>';
}
function syncKeyDlg(){
  openModal('Create a sync key','<p>This makes a new key for the local server. It is shown <b>once</b>. Copy it and enter it on the local server computer (page <span class="mono">http://localhost:8787/local/</span>).</p><p class="sub">Anyone with the key can read and change this organisation\'s data, so do not email or post it.</p>',async function(){var j=await srvSync('token');if(j.error){toast(j.error);return}ui.syncSt=undefined;closeModal();openModal('Your sync key','<p>Copy it now. It will not be shown again.</p><input readonly class="mono" id="syncKeyBox" value="'+esc(j.token)+'" style="width:100%" onclick="this.select()"><p class="sub">Cloud address to enter on the local server: <b class="mono">'+esc(location.origin)+'</b><br>Organisation short name: <b class="mono">'+esc((location.pathname.match(/^\/c\/([^/]+)/)||[])[1]||'')+'</b></p>',null,{ok:'Done'});},{ok:'Create key'});
}
function numCheck(){
  var sp=numPfx('staff'),dp=numPfx('dept'),rs=new RegExp('^'+sp+'-\\d+$','i'),rd=new RegExp('^'+dp+'-\\d+$','i');
  var st=staffList(true),dl=Object.keys(S.depts).map(function(k){return S.depts[k]});
  return {sp:sp,dp:dp,rs:rs,rd:rd,sBlank:st.filter(function(x){return !String(x.code||'').trim()}),sOther:st.filter(function(x){var c=String(x.code||'').trim();return c&&!rs.test(c)}),dBlank:dl.filter(function(x){return !String(x.code||'').trim()}),dOther:dl.filter(function(x){var c=String(x.code||'').trim();return c&&!rd.test(c)})};
}
function numClashes(){
  var by={c:{},u:{}},out=[],low=function(v){return String(v||'').trim().toLowerCase()};
  staffList(true).forEach(function(s){['c','u'].forEach(function(k){var v=low(k==='c'?s.code:s.username);if(v)(by[k][v]=by[k][v]||[]).push(s.name)})});
  Object.keys(by.c).forEach(function(v){if(by.c[v].length>1)out.push('Staff number '+v.toUpperCase()+': '+by.c[v].join(', '))});
  Object.keys(by.u).forEach(function(v){if(by.u[v].length>1)out.push('Username '+v+': '+by.u[v].join(', '))});
  return out;
}
function numCard(){
  var cl=numClashes(),n=numCheck(),todo=n.sBlank.length+n.sOther.length+n.dBlank.length+n.dOther.length;
  return '<div class="card"><h2>Numbering<small>Staff numbers and department codes</small></h2><p class="sub">New employees and departments get the next number automatically, for example <b>'+esc(nextNo('staff'))+'</b> and <b>'+esc(nextNo('dept'))+'</b>. The same staff number appears in payroll, payslips, welfare and reports, and two records can never share one.</p>'+
   '<form id="numForm" class="filters" style="align-items:end"><label class="f" style="margin:0">Staff number prefix<input name="sp" maxlength="6" value="'+esc(n.sp)+'" style="text-transform:uppercase;width:120px"></label><label class="f" style="margin:0">Department prefix<input name="dp" maxlength="6" value="'+esc(n.dp)+'" style="text-transform:uppercase;width:120px"></label><button class="btn primary" type="submit">Save prefixes</button></form>'+
   '<p class="sub" style="margin-top:8px">A new prefix applies to numbers issued from now on; numbers already given do not change.</p>'+(cl.length?'<div class="note bad" style="margin-top:8px"><span><b>Used twice already:</b><br>'+cl.map(esc).join('<br>')+'<br>Open Employees and change one of each pair.</span></div>':'')+
   (todo?'<div class="note info" style="margin-top:8px"><span>'+(n.sBlank.length+n.dBlank.length?(n.sBlank.length+n.dBlank.length)+' record(s) have no number. ':'')+((n.sOther.length+n.dOther.length)?(n.sOther.length+n.dOther.length)+' have a number in another format. ':'')+'</span><button class="btn sm" data-act="numAssign">Number existing records</button></div>':'<p class="sub" style="margin-top:8px">Every employee and department has a number in this format.</p>')+'</div>';
}
function numAssignDlg(){
  var n=numCheck();
  openModal('Number existing records','<p>Employees and departments without a number get the next one in order of start date, then name.</p>'+((n.sOther.length+n.dOther.length)?'<label class="chk"><input type="checkbox" name="other">Also replace numbers in another format ('+(n.sOther.length+n.dOther.length)+')<small>Staff who have not activated their account will need the new number to activate it.</small></label>':''),async function(fd){
    var other=!!fd.get('other'),items=[],ms=numMax('staff'),md=numMax('dept');
    var byStart=function(a,b){return (a.start||'')<(b.start||'')?-1:(a.start||'')>(b.start||'')?1:a.name.localeCompare(b.name)};
    n.sBlank.concat(other?n.sOther:[]).sort(byStart).forEach(function(x){items.push(['staff/'+x.id,Object.assign({},x,{code:numFmt('staff',++ms)})])});
    n.dBlank.concat(other?n.dOther:[]).sort(function(a,b){return a.name.localeCompare(b.name)}).forEach(function(x){items.push(['departments/'+x.id,Object.assign({},x,{code:numFmt('dept',++md)})])});
    if(!items.length){closeModal();return}
    try{await writeAll(items);await auditLog('Numbers assigned',items.length+' record(s)');closeModal();toast(items.length+' record(s) numbered.')}catch(e){fail(e)}
  },{ok:'Assign numbers'});
}
async function numSave(fd){
  var sp=cleanPfx(fd.get('sp'),''),dp=cleanPfx(fd.get('dp'),'');
  if(!sp||!dp){toast('Enter a prefix of letters or numbers for both.');return}
  try{await merge('settings/main',{staffPrefix:sp,deptPrefix:dp});await auditLog('Numbering prefixes saved',sp+' / '+dp);toast('Saved. New numbers will start with '+sp+' and '+dp+'.')}catch(e){fail(e)}
}
async function dropReq(id){var l=(S.resets||[]).filter(function(x){return x.id!==id});if(l.length===(S.resets||[]).length)return;await put('settings/resets',{list:l})}
function resetPwDlg(id){
  var s=S.staff[id];
  openModal('Reset password: '+s.name,'<p>This creates a temporary password. '+esc(s.name.split(' ')[0])+' must choose a new one at the next sign-in.</p>',async function(){
    var tp=tempPw();try{var c=await makeCred(tp);c.must=true;c.at=Date.now();await put('auth/'+id,c);try{await dropReq(id)}catch(e2){}await auditLog('Password reset',s.name);
      openModal('Temporary password','<p>Give this to <b>'+esc(s.name)+'</b> in person or by a private message. It is shown only now.</p><div class="note info" style="justify-content:center"><b style="font:500 24px var(--mono);letter-spacing:.08em;user-select:all">'+esc(tp)+'</b></div>',null)}catch(e){fail(e)}},{ok:'Create temporary password'});
}
async function toggleActive(id){var s=S.staff[id];try{await merge('staff/'+id,{active:s.active===false});await auditLog(s.active===false?'Employee activated':'Employee deactivated',s.name);toast(s.name+(s.active===false?' activated.':' deactivated.'))}catch(e){fail(e)}}
function removeDlg(id){
  var s=S.staff[id];
  openModal('Remove '+s.name+'?','<p>This deletes the employee, their pay file and login. Past attendance and leave records stay. Type <b>REMOVE</b> to confirm.</p><input name="word" autocomplete="off" aria-label="Type REMOVE">',async function(fd){
    if(String(fd.get('word')).trim()!=='REMOVE'){toast('Type REMOVE to confirm.');return}
    try{await del('staff/'+id);if(hasMod('payroll'))await del('payroll/'+id);await del('auth/'+id);await auditLog('Employee removed',s.name+' ('+(s.code||'')+')');closeModal();toast(s.name+' removed.')}catch(e){fail(e)}},{ok:'Remove',danger:true});
}
async function backup(){
  toast('Preparing backup…');
  try{
    if(SRV){var ex=await (await fetch('/api/export',{credentials:'same-origin'})).json();if(!ex.collections)throw {message:ex.error||'Backup refused'};var C=ex.collections;
      var out2={app:'staff-time-keeper',version:2,at:Date.now(),cfg:S.cfg,departments:C.departments||{},staff:C.staff||{},payroll:C.payroll||{},auth:C.auth||{},leaves:C.leaves||{},attendance:C.attendance||{},runs:C.runs||{},welfare:C.welfare||{}};
      await auditLog('Backup downloaded','');await download('attendance-mis-backup-'+todayS()+'.json',JSON.stringify(out2));return}
    var att={},lv={},q=await db.collection('attendance').get();q.docs.forEach(function(d){att[d.id]=d.data()});
    var q2=await db.collection('leaves').get();q2.docs.forEach(function(d){lv[d.id]=d.data()});
    var wfd={};if(hasMod('welfare')){var q3=await db.collection('welfare').get();q3.docs.forEach(function(d){wfd[d.id]=d.data()})}
    var out={app:'staff-time-keeper',version:2,at:Date.now(),cfg:S.cfg,departments:S.depts,staff:S.staff,payroll:S.pay,auth:S.auth,leaves:lv,attendance:att,runs:S.runs,welfare:wfd};
    await auditLog('Backup downloaded','');
    await download('staff-time-keeper-backup-'+todayS()+'.json',JSON.stringify(out));
  }catch(e){fail(e)}
}
function mapStas(j){
  var d=j.data||j,E=d.employees||[],items=[],byId={},byName={},deptByName={},dateMin='9999-99-99';
  E.forEach(function(e){byId[e.id]=e;byName[String(e.name).trim().toLowerCase()]=e.id});
  (d.departments||[]).forEach(function(x){deptByName[String(x.name).trim().toLowerCase()]=x.id});
  (d.attendance||[]).forEach(function(a){if(a.date<dateMin)dateMin=a.date});if(dateMin==='9999-99-99')dateMin=todayS();
  var roleMap={admin:'admin',hr:'hr',supervisor:'supervisor',staff:'employee'};
  (d.departments||[]).forEach(function(x){items.push(['departments/'+x.id,{id:x.id,name:String(x.name).trim(),head:byName[String(x.head||'').trim().toLowerCase()]||''}])});
  E.forEach(function(e){
    items.push(['staff/'+e.id,{id:e.id,name:String(e.name).trim(),code:e.staffNo||'',username:String(e.username||'').trim(),title:e.jobRole||'',deptId:deptByName[String(e.department||'').trim().toLowerCase()]||'',role:roleMap[e.role]||'employee',start:dateMin,offDay:'',accOpen:0,active:e.active!==false}]);
    var rate=+e.dailyRate||0;
    items.push(['payroll/'+e.id,{type:rate>=100?'daily':'monthly',basic:rate>=100?rate:0,allow:[],phone:e.phone||'',idNo:'',kra:'',nssf:'',shif:'',st:{paye:true,nssf:true,shif:true,ahl:true}}]);
  });
  var tmap={'off day':'weeklyoff',annual:'annual',unpaid:'unpaid',sick:'sick',compassionate:'annual'};
  (d.leaves||[]).forEach(function(l){
    var tp=String(l.type).toLowerCase(),emp=byId[l.employeeId],cr=Date.parse(l.createdAt)||0;
    items.push(['leaves/'+l.id,{id:l.id,empId:l.employeeId,empName:emp?String(emp.name).trim():'',type:tmap[tp]||'annual',from:l.from,to:l.to,days:+l.days||daysBetween(l.from,l.to),reason:(tp==='compassionate'?'Compassionate leave. ':'')+String(l.reason||'').trim(),status:l.status,by:l.decidedBy||'',comment:l.comment||'',created:cr,decided:l.status==='pending'?0:cr}]);
  });
  var docs={},nAtt=0;
  (d.attendance||[]).forEach(function(a){
    var e=byId[a.employeeId];if(!e||!a.clockIn)return;
    var i=msOf(a.date,a.clockIn),o=0;if(a.clockOut){o=msOf(a.date,a.clockOut);if(o<=i)o+=DAYMS}
    var b=[];if(a.breakStart){var s=msOf(a.date,a.breakStart);if(s<i)s+=DAYMS;var en=0;if(a.breakEnd){en=msOf(a.date,a.breakEnd);if(en<=s)en+=DAYMS}else if(o)en=Math.max(o,s);b.push({k:'Lunch',s:s,e:en})}
    var m=a.date.slice(0,7),key=m+'_'+a.employeeId,dd=docs[key]||(docs[key]={month:m,empId:a.employeeId,n:String(e.name).trim(),days:{}});
    dd.days[a.date.slice(8)]={i:i,o:o,b:b,src:'import'};nAtt++;
  });
  Object.keys(docs).forEach(function(k){items.push(['attendance/'+k,docs[k]])});
  return {items:items,counts:{employees:E.length,departments:(d.departments||[]).length,leaves:(d.leaves||[]).length,attendance:nAtt,docs:Object.keys(docs).length,from:dateMin}};
}
function mapOwn(j){
  var items=[],add=function(col,o){Object.keys(o||{}).forEach(function(k){items.push([col+'/'+k,o[k]])})};
  items.push(['settings/main',j.cfg]);add('departments',j.departments);add('staff',j.staff);add('payroll',j.payroll);add('auth',j.auth);add('leaves',j.leaves);add('attendance',j.attendance);add('runs',j.runs);add('welfare',j.welfare);
  return {items:items,counts:{employees:Object.keys(j.staff||{}).length,departments:Object.keys(j.departments||{}).length,leaves:Object.keys(j.leaves||{}).length,docs:Object.keys(j.attendance||{}).length,from:''}};
}
/* a backup may hold records that clash (the same staff number twice, say). They are repaired before saving, and listed to the person restoring. */
function repairDirectory(items){
  var fixes=[],low=function(v){return String(v||'').trim().toLowerCase().replace(/\s+/g,' ')};
  var inS={},inD={};items.forEach(function(it){if(it[0].indexOf('staff/')===0)inS[it[0].slice(6)]=1;if(it[0].indexOf('departments/')===0)inD[it[0].slice(12)]=1});
  var tk={c:{},u:{},n:{},d:{}},rs=new RegExp('^'+numPfx('staff')+'-(\\d+)$','i'),mx=numMax('staff');
  Object.keys(S.staff).forEach(function(k){if(inS[k])return;var x=S.staff[k];tk.c[low(x.code)]=1;tk.u[low(x.username)]=1;tk.n[low(x.name)+'|'+(x.deptId||'')]=1});
  Object.keys(S.depts).forEach(function(k){if(!inD[k])tk.d[low(S.depts[k].name)]=1});
  items.forEach(function(it){if(it[0].indexOf('staff/')===0){var m=rs.exec(String(it[1].code||'').trim());if(m)mx=Math.max(mx,+m[1])}});
  items.forEach(function(it){
    var d=it[1];
    if(it[0].indexOf('departments/')===0){var n=low(d.name),i=2,base=String(d.name||'').trim();while(n&&tk.d[n]){d.name=base+' ('+i+')';n=low(d.name);i++;if(i===3)fixes.push('Department "'+base+'" appeared twice and was renamed "'+d.name+'".')}tk.d[n]=1;return}
    if(it[0].indexOf('staff/')!==0)return;
    var c=low(d.code);if(c&&tk.c[c]){var old=d.code;d.code=numFmt('staff',++mx);fixes.push(d.name+': staff number '+old+' was already used, so they now have '+d.code+'.')}tk.c[low(d.code)]=1;
    var u=low(d.username);if(u&&(tk.u[u]||u==='developer')){var b=u==='developer'?'staff':String(d.username).trim(),k=2;while(tk.u[low(b+k)])k++;fixes.push(d.name+': username '+d.username+' was already used, so they now have '+(b+k)+'.');d.username=b+k;u=low(d.username)}if(u)tk.u[u]=1;
    var nk=low(d.name)+'|'+(d.deptId||'');if(tk.n[nk]){var q=2,bn=String(d.name).trim();while(tk.n[low(bn+' ('+q+')')+'|'+(d.deptId||'')])q++;fixes.push(bn+' appeared twice in one department, so the second is named "'+bn+' ('+q+')".');d.name=bn+' ('+q+')';nk=low(d.name)+'|'+(d.deptId||'')}tk.n[nk]=1;
  });
  return fixes;
}
async function restoreFile(file){
  try{
    var j=JSON.parse(await file.text()),kind=j&&j.app==='staff-time-keeper'?'own':(j&&j.data&&j.data.employees?'stas':'');
    if(!kind){toast('That file is not a Small Business Enterprise and Chama Management System or STAS backup.');return}
    var M=kind==='own'?mapOwn(j):mapStas(j),c=M.counts,fixes=repairDirectory(M.items),fixNote=fixes.length?'<div class="note info" style="margin-bottom:8px"><span><b>'+fixes.length+' clash'+(fixes.length>1?'es':'')+' in this file will be repaired</b> so that no two records share a number, username or name:<br>'+fixes.slice(0,8).map(esc).join('<br>')+(fixes.length>8?'<br>and '+(fixes.length-8)+' more':'')+'</span></div>':'';
    openModal('Restore '+(kind==='own'?'backup':'STAS backup'),'<p>This file holds <b>'+c.employees+'</b> employees, <b>'+c.departments+'</b> departments, <b>'+c.leaves+'</b> leave requests and <b>'+c.docs+'</b> monthly attendance sheets'+(c.attendance?' ('+c.attendance+' clock records)':'')+'.</p>'+fixNote+'<p>Records with the same ID are <b>replaced</b>, including attendance for the same people and months. Nothing else is deleted.'+(kind==='stas'?' Every imported employee must activate their login with their username and staff number. Their start date is set to '+esc(c.from)+', the first day in the file.':'')+'</p><p>Type <b>RESTORE</b> to continue.</p><input name="word" autocomplete="off" aria-label="Type RESTORE"><div id="restProg" class="sub"></div>',
     async function(fd){
       if(String(fd.get('word')).trim()!=='RESTORE'){toast('Type RESTORE to confirm.');return}
       try{await writeAll(M.items,function(a,b){var p=$('#restProg');if(p)p.textContent='Writing '+a+' of '+b+'…'});
         await auditLog('Restore',(kind==='own'?'Backup':'STAS backup')+' · '+c.employees+' employees, '+c.docs+' attendance sheets, '+c.leaves+' leaves');closeModal();toast('Restore complete.')}catch(e){fail(e)}
     },{ok:'Restore',danger:true});
  }catch(e){toast('Could not read that file: '+((e&&e.message)||'error'))}
}

/* ================= system setup ================= */
var BORDER_COLS=[['main','Dark blue (main colour)'],['accent','Dark yellow (accent colour)'],['black','Black'],['white','White']];
function setupLook(){
  var b=curBrand(),ac=/^#[0-9a-f]{6}$/i.test(b.accent||'')?b.accent:'#0B2A5B',go=/^#[0-9a-f]{6}$/i.test(b.gold||'')?b.gold:'#B8860B';
  var chips=THEMES.map(function(t,i){return '<button type="button" class="theme" data-act="theme" data-v="'+i+'" aria-pressed="'+(t[1].toLowerCase()===ac.toLowerCase()&&t[2].toLowerCase()===go.toLowerCase())+'"><i style="background:'+t[1]+'"><b style="background:'+t[2]+'"></b></i><span>'+esc(t[0])+'</span></button>'}).join('');
  return '<p class="sub" style="margin:0">Your logo and colours show on the clock station, sign-in page, reports, payslips and staff badges.</p>'+
   '<div class="logobox"><div class="logoprev" id="logoPrev">'+(b.logo?'<img src="'+b.logo+'" alt="Logo">':'No logo yet')+'</div>'+
   '<div style="display:grid;gap:6px;justify-items:center"><label class="btn" style="cursor:pointer">Choose logo file<input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label><button type="button" class="btn" data-act="logoClear">Remove logo</button><small class="sub">PNG, JPG, WebP or SVG. It is shrunk automatically.</small></div></div>'+
   '<input type="hidden" name="logo" value="'+esc(b.logo||'')+'"><input type="hidden" name="logoRatio" value="'+esc(b.logoRatio||1)+'">'+
   '<label class="f">Motto<small>A short line shown under the organisation name</small><input name="motto" maxlength="80" value="'+esc(b.motto||'')+'"></label>'+
   '<div class="themes">'+chips+'</div>'+
   '<div class="sec">Borders</div><p class="sub" style="margin:0">A bold border around the page header, the main sections and each module card. Choose the thickness and a brand colour for each.</p><div class="formgrid"><label class="f">Thickness<select name="bw">'+opts([[1,'Thin (1)'],[2,'Bold (2)'],[3,'Heavier (3)'],[4,'Heaviest (4)']],b.bw>=1&&b.bw<=4?b.bw:2,function(x){return x[0]},function(x){return x[1]})+'</select></label>'+
   [['bHead','Headers','main'],['bMain','Main sections','accent'],['bMod','Module sections (cards)','main']].map(function(r){return '<label class="f">'+r[1]+'<select name="'+r[0]+'">'+opts(BORDER_COLS,b[r[0]]||r[2],function(x){return x[0]},function(x){return x[1]})+'</select></label>'}).join('')+'</div>'+
   '<div class="formgrid"><label class="f">Main colour<small>Buttons, headings</small><input type="color" name="accent" value="'+ac+'"></label><label class="f">Accent colour<small>Lines and highlights</small><input type="color" name="gold" value="'+go+'"></label></div>';
}
function mkIcon(im,sz){var c=document.createElement('canvas');c.width=c.height=sz;var x=c.getContext('2d');x.fillStyle='#ffffff';x.fillRect(0,0,sz,sz);var w=sz*.76,sc=Math.min(w/im.width,w/im.height),dw=im.width*sc,dh=im.height*sc;x.drawImage(im,(sz-dw)/2,(sz-dh)/2,dw,dh);var d=c.toDataURL('image/png');if(d.length>240000)d=c.toDataURL('image/jpeg',.88);return d}
function iconsFromLogo(src){return new Promise(function(res){var im=new Image();im.onload=function(){try{res({icon192:mkIcon(im,192),icon512:mkIcon(im,512)})}catch(e){res({})}};im.onerror=function(){res({})};im.src=src})}
async function brandSave(br){
  if(br.logo&&br.logo!==(curBrand().logo||''))Object.assign(br,await iconsFromLogo(br.logo));
  var r=await fetch('/api/brand',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(br)});
  var j=await r.json().catch(function(){return {}});
  if(!r.ok)throw new Error((j.error&&j.error.message)||'Could not save the look.');
  window.STK_BRAND=j.brand;applyBrand();
}
function vSetup(){
  var c=S.cfg,s=c.stat;
  return head('System setup','Developer controls. Changes here affect everyone.')+
  '<form id="setForm" class="card" style="display:grid;gap:16px"><div class="sec" style="margin-top:0;border:0;padding:0">Organisation and working time</div><div class="formgrid">'+
  '<label class="f">Organisation name<input name="org" value="'+esc(c.org)+'"></label>'+
  '<label class="f">Currency code<input name="currency" value="'+esc(c.currency)+'" maxlength="6"></label>'+
  '<label class="f">Working hours per day<small>Projected clock-out = clock-in + this</small><input name="workHours" type="number" step="0.25" min="1" value="'+c.workHours+'"></label>'+
  '<label class="f">Expected start time<small>Clocking in after this plus the grace period counts as late</small><input name="startTime" type="time" value="'+esc(c.startTime||'08:00')+'"></label>'+
  '<label class="f">Grace period (minutes)<input name="graceMin" type="number" min="0" value="'+(c.graceMin||0)+'"></label>'+
  '<label class="f">Break allowance (minutes)<small>Included in the working hours</small><input name="breakAllow" type="number" min="0" value="'+c.breakAllow+'"></label>'+
  '<label class="f">Days in a pay month<input name="payDays" type="number" min="1" max="31" value="'+c.payDays+'"></label>'+
  '<label class="f">Sign out after idle (minutes)<input name="idleMin" type="number" min="1" value="'+c.idleMin+'"></label></div>'+
  '<div class="sec">Look and logo</div>'+setupLook()+
  '<div class="sec">GPS and work sites</div><label class="chk"><input type="checkbox" name="requireGps"'+(c.requireGps?' checked':'')+'>Require a location fix to clock in, out and take breaks</label>'+
  '<label class="f">Work sites<small>One per line: name | latitude | longitude | radius in metres. Example: Main gate | -0.0236 | 37.9062 | 150</small><textarea name="sites" rows="3">'+esc((c.sites||[]).map(function(x){return x.name+' | '+x.lat+' | '+x.lng+' | '+x.radius}).join('\n'))+'</textarea></label>'+
  (SRV?'<div class="note"><span>Staff phones ask for permission to share location the first time they clock. Add your work sites above, test on a phone at the gate, then turn "require" on if you want clocking blocked outside the site.</span></div>':'<div class="note"><span>Browsers block location access for pages opened inside Claude, so a location is not captured here and "require" would stop everyone clocking. Turn it on only after the portal is hosted as its own website.</span></div>')+
  '<div class="sec">Leave allowances (days per year, 0 for no cap)</div><div class="formgrid"><label class="f">Annual<input name="l_annual" type="number" min="0" value="'+c.leave.annual+'"></label><label class="f">Sick<input name="l_sick" type="number" min="0" value="'+c.leave.sick+'"></label><label class="f">Maternity<input name="l_maternity" type="number" min="0" value="'+c.leave.maternity+'"></label><label class="f">Study<input name="l_study" type="number" min="0" value="'+c.leave.study+'"></label></div>'+
  '<div class="sec">Statutory rates (Kenya)</div><div class="formgrid"><label class="f">NSSF rate %<input name="nssfRate" type="number" step="any" value="'+s.nssfRate+'"></label><label class="f">NSSF lower limit<input name="nssfLEL" type="number" value="'+s.nssfLEL+'"></label><label class="f">NSSF upper limit<input name="nssfUEL" type="number" value="'+s.nssfUEL+'"></label><label class="f">SHIF rate %<input name="shifRate" type="number" step="any" value="'+s.shifRate+'"></label><label class="f">SHIF minimum<input name="shifMin" type="number" value="'+s.shifMin+'"></label><label class="f">Housing levy %<input name="ahlRate" type="number" step="any" value="'+s.ahlRate+'"></label><label class="f">Personal relief (monthly)<input name="relief" type="number" value="'+s.relief+'"></label><label class="f">NITA levy (employer, per head)<input name="nita" type="number" value="'+s.nita+'"></label></div>'+
  '<label class="f">PAYE bands, monthly<small>One per line: upper limit | rate %. Leave the limit empty on the last line for "above".</small><textarea name="bands" rows="5">'+esc(s.bands.map(function(b){return (b[0]||'')+' | '+b[1]}).join('\n'))+'</textarea></label>'+
  '<p class="sub">NSSF, SHIF and the housing levy are taken off before PAYE is worked out. Check these against current KRA, NSSF and SHA notices whenever the law changes.</p>'+
  '<div class="actions"><button class="btn primary" type="submit">Save setup</button></div></form>'+
  '<div class="grid2"><div class="card"><h2>Developer account</h2><p class="sub">Sign in with the username <b>developer</b>.'+(SRV?' Access is enforced by the server.':' Your page access: '+(isOwner()?'Owner':canEditPage()?'Editor':'Contributor or lower')+'.')+'</p>'+(SRV?'<p class="sub" style="margin-top:8px">The developer password is set and reset by the platform owner at the platform control panel. It cannot be changed from inside this system, so if it is lost, contact your provider.</p>':'<div class="actions" style="margin-top:10px"><button class="btn" data-act="changePw">Change developer password</button></div>')+'</div>'+
  '<div class="card"><h2>Data</h2><p class="sub">'+staffList(true).length+' employees, '+Object.keys(S.depts).length+' departments, '+Object.keys(S.leaves).length+' recent leave requests. Backup, restore and STAS import are under Security.</p><div class="actions" style="margin-top:10px"><button class="btn" data-act="nav" data-v="security">Open Security</button></div></div></div>';
}
async function saveSetup(fd){
  var num=function(k,d){var v=Number(fd.get(k));return isFinite(v)?v:d};
  var sites=String(fd.get('sites')||'').split('\n').map(function(l){return l.trim()}).filter(Boolean).map(function(l){var p=l.split('|').map(function(x){return x.trim()});return {name:p[0]||'Site',lat:Number(p[1]),lng:Number(p[2]),radius:Number(p[3])||100}});
  if(sites.some(function(x){return !isFinite(x.lat)||!isFinite(x.lng)||Math.abs(x.lat)>90||Math.abs(x.lng)>180})){toast('A work site has coordinates that are not valid numbers.');return}
  var bands=String(fd.get('bands')||'').split('\n').map(function(l){return l.trim()}).filter(Boolean).map(function(l){var p=l.split('|').map(function(x){return x.trim()});return [Number(p[0])||0,Number(p[1])||0]});
  if(!bands.length||bands.slice(0,-1).some(function(b){return !b[0]})){toast('Every PAYE band except the last needs an upper limit.');return}
  bands[bands.length-1][0]=0;
  var c=Object.assign({},S.cfg,{org:String(fd.get('org')||'').trim()||'Your Organisation',currency:String(fd.get('currency')||'KES').trim().toUpperCase(),workHours:num('workHours',9)||9,breakAllow:num('breakAllow',60),startTime:/^\d\d:\d\d$/.test(fd.get('startTime')||'')?fd.get('startTime'):'08:00',graceMin:num('graceMin',10),payDays:num('payDays',30)||30,idleMin:num('idleMin',10)||10,requireGps:!!fd.get('requireGps'),sites:sites,
   leave:{annual:num('l_annual',21),sick:num('l_sick',14),maternity:num('l_maternity',90),study:num('l_study',0)},
   stat:{nssfRate:num('nssfRate',6),nssfLEL:num('nssfLEL',9000),nssfUEL:num('nssfUEL',108000),shifRate:num('shifRate',2.75),shifMin:num('shifMin',300),ahlRate:num('ahlRate',1.5),relief:num('relief',2400),nita:num('nita',50),bands:bands}});
  var hex=/^#[0-9a-f]{6}$/i,br={accent:hex.test(fd.get('accent')||'')?fd.get('accent'):'#0B2A5B',gold:hex.test(fd.get('gold')||'')?fd.get('gold'):'#B8860B',logo:String(fd.get('logo')||''),logoRatio:Number(fd.get('logoRatio'))||1,motto:String(fd.get('motto')||'').trim().slice(0,80),bw:Number(fd.get('bw'))||2,bHead:fd.get('bHead')||'main',bMain:fd.get('bMain')||'accent',bMod:fd.get('bMod')||'main'};
  if(SRV)delete c.brand;else c.brand=br.logo?br:{accent:br.accent,gold:br.gold,motto:br.motto,bw:br.bw,bHead:br.bHead,bMain:br.bMain,bMod:br.bMod};
  try{await put('settings/main',c);if(SRV)await brandSave(br);else applyBrand();await auditLog('System setup changed','Working hours '+c.workHours+', break '+c.breakAllow+' min, GPS required: '+c.requireGps);toast('Setup saved.')}catch(e){fail(e)}
}

/* ================= events ================= */
document.addEventListener('change',async function(ev){
  var t=ev.target;
  if(t&&t.id==='logoFile'){
    var f=t.files&&t.files[0];if(!f)return;
    try{var r=await logoFromFile(f),fm=$('#setForm');fm.elements.logo.value=r.data;fm.elements.logoRatio.value=String(r.ratio);$('#logoPrev').innerHTML='<img src="'+r.data+'" alt="Logo">';toast('Logo ready. Press Save setup to keep it.')}
    catch(e){toast((e&&e.message)||'Could not use that picture.')}
    t.value='';
  }else if(t&&t.form&&t.form.id==='setForm'&&(t.name==='accent'||t.name==='gold'||t.name==='bw'||t.name==='bHead'||t.name==='bMain'||t.name==='bMod')){
    var fe=t.form.elements;applyBrand({accent:fe.accent.value,gold:fe.gold.value,bw:Number(fe.bw.value),bHead:fe.bHead.value,bMain:fe.bMain.value,bMod:fe.bMod.value});
  }
});
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,v=b.dataset.v,id=b.dataset.id;
  if(a==='ngToggle'){ui.ngOpen=ui.ngOpen===b.dataset.g?'':b.dataset.g;ui.navHtml='';render();return}
  if(a==='nav'){if(!viewOn(v))return;ui.ngOpen='';if(b.dataset.tab&&v==='chama')ui.tab.cm=b.dataset.tab;if(b.dataset.tab&&v==='market')ui.tab.mk=b.dataset.tab;if(b.dataset.tab&&v==='fuel')ui.tab.fu=b.dataset.tab;if(b.dataset.tab&&v==='rental')ui.tab.rt=b.dataset.tab;if(b.dataset.tab&&v==='hotel')ui.tab.hl=b.dataset.tab;if(b.dataset.tab&&v==='biz')ui.tab.bz=b.dataset.tab;ui.view=v;ui.q='';ui.dept='';if(v==='clock')ui.fixAt=0;render();window.scrollTo(0,0)}
  else if(a==='closeModal')closeModal();
  else if(a==='logout')logout();
  else if(a==='theme'){var th=THEMES[Number(v)],f0=$('#setForm');if(th&&f0){f0.elements.accent.value=th[1];f0.elements.gold.value=th[2];applyBrand({accent:th[1],gold:th[2]});[].forEach.call(f0.querySelectorAll('.theme'),function(x){x.setAttribute('aria-pressed',String(x===b))})}}
  else if(a==='logoClear'){var f1=$('#setForm');if(f1){f1.elements.logo.value='';f1.elements.logoRatio.value='1';$('#logoPrev').textContent='No logo yet — save to remove it everywhere'}}
  else if(a==='changePw'){if(SRV&&sess&&sess.dev)toast('The developer password is changed by the platform owner, at the platform control panel.');else changePwModal(false)}
  else if(a==='numAssign')numAssignDlg();
  else if(a==='rqDismiss'){dropReq(id).then(function(){toast('Request dismissed.')},fail)}
  else if(a==='wfReports'){ui.view='reports';ui.rep='wf_con';render();window.scrollTo(0,0)}
  else if(a==='wfJoin')wfJoin();
  else if(a==='wfBenAdd')wfBenForm(id,null,!!b.closest('#modal'));
  else if(a==='wfBenEdit')wfBenForm(id,v,!!b.closest('#modal'));
  else if(a==='wfBenDel')wfBenDel(id,v,!!b.closest('#modal'));
  else if(a==='wfBens')wfBens(id);
  else if(a==='wfMemNew')wfMemNew();
  else if(a==='wfSuspend')wfReasonDlg(id,'Deactivate member','suspended','deactivated');
  else if(a==='wfRemove')wfReasonDlg(id,'Remove member','removed','removed');
  else if(a==='wfActivate')wfActivate(id);
  else if(a==='wfLeave')wfLeave();
  else if(a==='wfDeductPref')wfDeductPref(b.checked);
  else if(a==='wfOccNew')wfOccNew();
  else if(a==='wfOpen'){ui.wfOccId=id;ui.tab.wf='occd';ui.q='';ui.dept='';ui.wfSt='';render();window.scrollTo(0,0)}
  else if(a==='wfPay')wfPayForm(id);
  else if(a==='wfUndoPay')wfUndoPay(id);
  else if(a==='wfWaive')wfWaive(id);
  else if(a==='wfUnwaive')wfUnwaive(id);
  else if(a==='wfDed')wfDed(id);
  else if(a==='wfDedClear')wfDedClear(id);
  else if(a==='wfDedAll')wfDedAll(id);
  else if(a==='wfAddCon')wfAddCon(id);
  else if(a==='wfPayout')wfPayout(id);
  else if(a==='wfClose')wfClose(id);
  else if(a==='wfCancelOcc')wfCancelOcc(id);
  else if(a==='wfPrintOcc')wfPrintOcc(id);
  else if(a==='wfExtAdd')wfExtForm(id,null);
  else if(a==='wfExtEdit'){var xx=S.wf.ext[id];if(xx)wfExtForm(xx.occ,id)}
  else if(a==='wfExtDel')wfExtDel(id);
  else if(a==='lmode'){ui.loginMode=v;ui.loginErr='';ui.loginKey='';render()}
  else if(a==='tab'){ui.tab[b.dataset.t]=v;render()}
  else if(a==='dshift'){ui.date=v==='0'?todayS():addD(ui.date,Number(v));render()}
  else if(a==='brkType'){var bw=$('#brkWhere');if(bw)ui.brkW=bw.value;ui.brk=v;render()}
  else if(a==='brkPurp'){var bw2=$('#brkWhere');if(bw2)ui.brkW=bw2.value;ui.brkP=v;render()}
  else if(a==='punch'){var bwx=$('#brkWhere');if(bwx)ui.brkW=bwx.value;punch(b.dataset.k,b.dataset.k==='bstart'?ui.brk:undefined)}
  else if(a==='clockoutDlg')clockOutDlg();
  else if(a==='addStaff')staffForm(null);
  else if(a==='editStaff')staffForm(S.staff[id]);
  else if(a==='addDept')deptForm(null);
  else if(a==='editDept')deptForm(S.depts[id]);
  else if(a==='delDept')delDept(id);
  else if(a==='editEntry')entryForm(id,b.dataset.date);
  else if(a==='delEntry'){var s=S.staff[id],ds=b.dataset.date;saveDay(id,ds,null).then(function(){return auditLog('Attendance deleted',s.name+' · '+ds)}).then(function(){closeModal();toast('Record deleted')}).catch(fail)}
  else if(a==='newLeave')leaveForm();
  else if(a==='cancelLeave')cancelLeave(id);
  else if(a==='decide')decideForm(id,v);
  else if(a==='adjust')adjustForm(id);
  else if(a==='payslip')payslip(id);
  else if(a==='slipPdfDl')slipDownload(id,'pdf');
  else if(a==='slipHtmlDl')slipDownload(id,'html');
  else if(a==='finalRun')finalRun();
  else if(a==='reopenRun')reopenRun();
  else if(a==='csvRegister')exportRegister();
  else if(a==='csvPayroll')exportPayroll();
  else if(a==='allSlips')allSlips(v);
  else if(a==='slipSize'){ui.slipSize=v;payslip(id)}
  else if(a==='slipPrint'){var ss=S.staff[id];if(ss)printSlips([calcPay(ss,ui.mon)],ui.mon,slipSizeOf())}
  else if(a==='repCsv')repCsv();
  else if(a==='passkeyLogin')passkeyLogin();
  else if(a==='repPreview')repPreview();
  else if(a==='repPrint')repPrint();
  else if(a==='repPdf')repPdf();
  else if(a==='repXlsx')repXlsx();
  else if(a==='auditCsv')auditCsv();
  else if(a==='auRep'){ui.rep='audit';ui.repFrom=ui.auFrom;ui.repTo=ui.auTo;({repPreview:repPreview,repPrint:repPrint,repPdf:repPdf,repXlsx:repXlsx})[b.dataset.m]()}
  else if(a==='resetPw')resetPwDlg(id);
  else if(a==='toggleActive')toggleActive(id);
  else if(a==='removeStaff')removeDlg(id);
  else if(a==='backup')backup();
  else if(a==='syncKey')syncKeyDlg();
});
function bindChange(t){
  var k=t.dataset&&t.dataset.bind;if(!k)return false;
  if(k==='lvSt'){ui.tab.lvSt=t.value}
  else if(k==='q'||k==='auQ'||k==='feQ'||k==='feBq'){ui[k]=t.value}
  else if(k==='feAll'){ui.feAll=!!t.checked}
  else if(k==='feYr'){ui.feYr=+t.value}
  else if(k==='repPre'){applyPreset(t.value)}
  else{if((k==='date'||k==='repDate'||k==='repFrom'||k==='repTo'||k==='auFrom'||k==='auTo')&&!t.value)return true;ui[k]=t.value}
  return true;
}
document.addEventListener('input',function(ev){var t=ev.target;if(t.dataset&&(t.dataset.bind==='q'||t.dataset.bind==='auQ'||t.dataset.bind==='feQ'||t.dataset.bind==='feBq')){bindChange(t);render()}});
document.addEventListener('change',function(ev){
  var t=ev.target;
  if(t.id==='restore'&&t.files[0]){restoreFile(t.files[0]);t.value='';return}
  if(t.form&&t.form.id==='dlgForm'&&(t.name==='from'||t.name==='to')){var el=t.form.elements,f=el.from.value,to=el.to.value;if(f&&to&&el.days)el.days.value=daysBetween(f,to);return}
  if(bindChange(t)&&!(t.dataset.bind==='q'||t.dataset.bind==='auQ'||t.dataset.bind==='feQ'||t.dataset.bind==='feBq'))render();
});
document.addEventListener('submit',function(ev){
  var f=ev.target;ev.preventDefault();
  if(f.id==='dlgForm'){if(modalSubmit)modalSubmit(new FormData(f))}
  else if(f.id==='loginForm')doLogin(new FormData(f));
  else if(f.id==='actForm')doActivate(new FormData(f));
  else if(f.id==='devForm')doDevPw(new FormData(f));
  else if(f.id==='forgotForm')doForgot(new FormData(f));
  else if(f.id==='chgForm')doChgPw(new FormData(f));
  else if(f.id==='numForm')numSave(new FormData(f));
  else if(f.id==='setForm')saveSetup(new FormData(f));
  else if(f.id==='wfSetForm')wfSaveCfg(new FormData(f));
});
document.addEventListener('keydown',function(ev){lastAct=Date.now();if(ev.key==='Escape'&&!$('#modal').hidden&&$('#modal .x')&&!$('#modal .x').hidden)closeModal()});
['click','touchstart','mousemove'].forEach(function(n){document.addEventListener(n,function(){lastAct=Date.now()},{passive:true})});

/* ================= boot ================= */
async function boot(){
  var cl=window.claude;
  try{if(cl&&cl.use)uCap=await cl.use('user')}catch(e){}
  if(SRV&&!window.__stkMe)window.__stkMe=window.__stkMe||null;
  try{if(cl&&cl.use)db=await cl.use('db')}catch(e){}
  if(!db){$('#boot').innerHTML='<div class="card"><h1>Small Business Enterprise and Chama Management System V@@VER@@</h1><p>This system keeps its records in a shared data store. The server could not be reached. Check your connection and reload.</p></div>';return}
  subscribeBase();
  setInterval(tick,1000);
  setInterval(function(){if(sess&&Date.now()-lastAct>S.cfg.idleMin*60000)logout('You were signed out after '+S.cfg.idleMin+' minutes of inactivity.')},15000);
  setInterval(function(){var a=document.activeElement;if(sess&&$('#modal').hidden&&!(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)))render()},60000);
}
if(window.__STK_TEST)window.__stk={rcPrint:rcPrint,S:S,cfgFor:cfgFor,lateMin:lateMin,reqWork:reqWork,mapStas:mapStas,computeStat:computeStat,calcPay:calcPay,projOut:projOut,workedMin:workedMin,brk:brk,dayStatus:dayStatus,periodStats:periodStats,periodRange:periodRange,lateMin:lateMin,payeTax:payeTax,slipPdf:slipPdf,slipHtml:slipHtml,repData:repData,ui:ui,setSess:function(s){sess=s},render:render,openRec:openRec};
/* sub-menus roll up when the mouse leaves the module */
document.addEventListener('mousemove',function(ev){if(!ui.ngOpen)return;var g=document.querySelector('.ng.open');if(!g||g.contains(ev.target))return;ui.ngOpen='';ui.navHtml='';g.classList.remove('open');var b=g.querySelector('.ngb');if(b)b.setAttribute('aria-expanded','false');if(document.activeElement&&g.contains(document.activeElement))document.activeElement.blur()});
boot();
})();
</script>

