/* ================= Rental management ================= */
/* Blocks and units, applications, tenants, agreements, rent and utility billing, penalties, receipts, exits, notices, bulk messages, group chat and reports.
   The server does all the sums and keeps the rules (one tenant per unit, bills once a month, payments shared out oldest first); this page collects and shows. */
var RT={cfg:null,d:{},busy:{},rep:{},last:null,poll:0};
function rtAccess(){return hasMod('rental')&&!!sess&&(hasRight('rental')||hasRight('rentalcl'))}
function rtMgr(){return !!(RT.cfg&&RT.cfg.me&&RT.cfg.me.mgr)}
function rtC(){return (RT.cfg&&RT.cfg.cfg)||{}}
var RT_KINDS=[['paybill','M-Pesa Paybill'],['till','M-Pesa Till (Buy Goods)'],['pochi','Pochi la Biashara'],['mpesa','M-Pesa send money (phone number)'],['bank','Bank account deposit (also from M-Pesa)'],['cash','Cash at the office']];
function rtMethods(){var c=rtC();if(c.methods&&c.methods.length)return c.methods;return c.till?[{id:'m_def',kind:'paybill',name:c.tillName||'Paybill',no:c.till,acct:'Unit number'}]:[]}
function rtHow(m){var n=m.name?' ('+m.name+')':'';return {paybill:'M-Pesa Paybill '+m.no+(m.name?', ('+m.name+')':'')+(m.acct?', Account number: '+m.acct+(m.holder?' ('+m.holder+')':''):''),till:'M-Pesa Buy Goods till '+m.no+n,pochi:'Pochi la Biashara '+m.no+n,mpesa:'M-Pesa send money to '+m.no+n,bank:(m.bank||'Bank')+' account '+m.no+n+(m.acct?', reference: '+m.acct:'')+' (bank deposit or M-Pesa to the account)',cash:'Cash at the office'}[m.kind]||''}
function rtPayFor(t){var all=rtMethods(),mine=t&&t.pay?all.filter(function(m){return m.id===t.pay}):[];return mine.length?mine:all}
function rtPayText(t){return rtPayFor(t).map(rtHow).join(' or ')}
function rtViaName(v){var m={coop:'Bank / Co-op',paybill:'M-Pesa Paybill',till:'M-Pesa Till',pochi:'Pochi la Biashara',mpesa:'M-Pesa',bank:'Bank account deposit',cash:'Cash',cheque:'Cheque',credit:'Credit',deposit:'Deposit'};return m[v]||v}
function rtPost(act,body){return fetch('/api/rent/'+act,{method:'POST',credentials:'same-origin',headers:Object.assign({'content-type':'application/json'},window.STK_TENANT?{'x-tenant':window.STK_TENANT}:{}),body:JSON.stringify(body||{})}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok)throw new Error((j.error&&j.error.message)||'The request failed.');return j})})}
function rtGet(key,act,body){if(RT.d[key])return RT.d[key];if(!RT.busy[key]){RT.busy[key]=1;rtPost(act||key,body).then(function(j){RT.d[key]=j;RT.busy[key]=0;sched()}).catch(function(e){RT.busy[key]=0;RT.d[key]={error:e.message};sched()})}return null}
function rtReset(){RT.d={};RT.busy={};RT.rep={};sched()}
function rtDlg(t,b,fn,o){return openModal(t,b,fn?async function(fd){try{var r=await fn(fd);if(r!=='keep')closeModal()}catch(e){toast(e.message)}}:null,o)}
var rtM=function(n){return acM(n)};
var RT_TABS={dash:'Overview',apps:'Applications',tenants:'Tenants',units:'Blocks and units',agr:'Agreements',bill:'Billing',pay:'Payments',exit:'Exits',msg:'Notices and messages',chat:'Group chat',setup:'Setup'};
function rtLoad(){return '<div class="card"><p class="sub">Loading…</p></div>'}
function rtErr(d){return '<div class="card"><p class="sub">'+esc(d.error)+'</p></div>'}
function rtF(l,n,v,a){return '<label class="f">'+l+'<input name="'+n+'" value="'+esc(v==null?'':v)+'" '+(a||'')+'></label>'}
function rtSel(l,n,list,sel){return '<label class="f">'+l+'<select name="'+n+'">'+list.map(function(x){return '<option value="'+esc(x[0])+'"'+(String(x[0])===String(sel)?' selected':'')+'>'+esc(x[1])+'</option>'}).join('')+'</select></label>'}
var RT_MONS=['Jan.','Feb.','Mar.','Apr.','May','Jun.','Jul.','Aug.','Sep.','Oct.','Nov.','Dec.'];
function rtMonthLbl(ds){var d=String(ds||todayS());return RT_MONS[Number(d.slice(5,7))-1]+' '+d.slice(0,4)}
function rtRemindTpl(std){var C=rtC();return (!std&&C.smsRemind)||'Early reminder & payment mode: Dear {name}, your rent balance for {unitname} for {month}, is KES {balance}. Please pay by {pay}, Thank you. {org}.'}
function rtSmsVars(t,us){var mine=(us||[]).filter(function(u){return u.tenantId===t.id}),C=rtC();return {name:t.name,unit:t.units.join(', '),unitname:mine.length?mine.map(function(u){return (u.type?u.type+' ':'')+u.no}).join(', '):t.units.join(', '),month:rtMonthLbl(todayS()),balance:rtM(Math.max(0,t.balance)),pay:rtPayText(t),till:rtPayText(t),org:C.name||''}}
function rtFill(t,o){return String(t).replace(/\{(\w+)\}/g,function(m,k){return o[k]!=null?o[k]:m})}
function rtStat(s){var c={open:'Open',void:'Void',active:'Active',ended:'Ended',prospect:'Prospect',exited:'Exited',vacant:'Vacant',occupied:'Occupied',maintenance:'Maintenance',reserved:'Reserved',new:'New',review:'Reviewing',approved:'Approved',rejected:'Rejected'};return c[s]||s}

function vRental(){
  if(!RT.cfg){if(!RT.busy.cfg){RT.busy.cfg=1;rtPost('cfg').then(function(j){RT.cfg=j;sched()}).catch(function(e){RT.busy.cfg=0;toast(e.message)})}return head('Rental management','Loading…')+rtLoad()}
  var tabs=Object.keys(RT_TABS).filter(function(k){return rtMgr()||(k!=='setup'&&k!=='exit')}).map(function(k){return [k,RT_TABS[k]]});
  var tab=ui.tab.rt;if(!tabs.some(function(t){return t[0]===tab}))tab=ui.tab.rt=tabs[0][0];
  var body={dash:rtDash,apps:rtApps,tenants:rtTenants,units:rtUnits,agr:rtAgr,bill:rtBill,pay:rtPay,exit:rtExit,msg:rtMsg,chat:rtChat,setup:rtSetup}[tab]();
  return head(rtC().name||'Rental management','Units, tenants, agreements, billing, receipts, notices and reports',opsTabs('rt',tabs,tab))+body;
}

/* ---------- overview ---------- */
function rtDash(){
  var d=rtGet('dash','dash');if(!d)return rtLoad();if(d.error)return rtErr(d);
  var occ=d.units?Math.round(d.occupied*100/d.units):0;
  return '<div class="stats">'+stat('Units',d.units,d.occupied+' occupied · '+d.vacant+' vacant')+stat('Occupancy',occ+'%','')+stat('Billed this month','KES '+rtM(d.billed),'')+stat('Collected this month','KES '+rtM(d.collected),'')+stat('Owed by tenants','KES '+rtM(d.arrears),d.overdueTenants+' tenant(s) overdue')+'</div>'+
   '<div class="stats">'+stat('New applications',d.apps,'waiting')+stat('Unmatched payments',d.unmatched,'to match to a tenant')+stat('Agreements ending in 60 days',d.expiring,'')+'</div>'+
   mkCard('Quick actions','<div class="actions"><button class="btn primary" data-act="rtRunMonth">Bill this month’s rent</button><button class="btn" data-act="rtReceive">Receive a payment</button><button class="btn" data-act="rtReadings">Enter meter readings</button><button class="btn" data-act="rtWalkin">Register a walk-in tenant</button><button class="btn" data-act="rtBulk">Send a bulk message</button></div>');
}

/* ---------- applications ---------- */
function rtApps(){
  var d=rtGet('apps','apps');if(!d)return rtLoad();if(d.error)return rtErr(d);
  var link=location.origin+'/rent/'+(location.pathname.match(/^\/c\/([^/]+)/)?'?c='+location.pathname.match(/^\/c\/([^/]+)/)[1]:'');
  var rows=d.apps.map(function(a){var act='';
    if(a.status==='new')act+=mkBtn('rtAppAct','Review',a.id,'sm',' data-w="review"');
    if(a.status==='new'||a.status==='review'){act+=mkBtn('rtAppAct','Approve',a.id,'sm',' data-w="approve"')+mkBtn('rtAppAct','Reject',a.id,'sm',' data-w="reject"')}
    if(a.status==='approved'&&a.tenant)act+=mkBtn('rtAgrNew','Create agreement',a.tenant,'sm',' data-unit="'+esc(a.unit||'')+'"');
    return '<tr><td>'+esc(a.ref)+'</td><td>'+esc(new Date(a.at).toISOString().slice(0,10))+'</td><td><b>'+esc(a.name)+'</b><small>'+esc(a.phone)+(a.idNo?' · ID '+esc(a.idNo):'')+'</small></td><td>'+esc(a.unit?'Unit chosen':a.unitType||'')+'<small>'+esc(a.note||'')+'</small></td><td>'+esc(a.moveIn||'')+'</td><td>'+esc(rtStat(a.status))+(a.decision?'<small>'+esc(a.decision)+'</small>':'')+'</td><td>'+act+'</td></tr>'}).join('');
  return mkCard('Online applications','<p class="sub">Applicants fill in the form at <b>'+esc(link)+'</b>. Share this link on your notice board, WhatsApp or website. Walk-ins are registered with the button.</p><div class="actions"><button class="btn primary" data-act="rtWalkin">Register a walk-in tenant</button><button class="btn" data-act="rtCopy" data-v="'+esc(link)+'">Copy the application link</button></div>'+(d.apps.length?tbl(['Ref','Received','Applicant','Wants','Move in','Status',''],[rows]):'<p class="sub">No applications yet.</p>'));
}
function rtAppAct(id,w){
  if(w==='review')return rtPost('app-act',{id:id,what:'review'}).then(function(){rtReset()}).catch(function(e){toast(e.message)});
  rtDlg(w==='approve'?'Approve application':'Reject application','<p class="sub">'+(w==='approve'?'Approving registers the applicant as a tenant. You then create the agreement and allocate a unit.':'Say why. The reason is kept with the application.')+'</p><label class="f">'+(w==='approve'?'Note (optional)':'Reason')+'<input name="note" maxlength="200"'+(w==='reject'?' required':'')+'></label>',async function(fd){var r=await rtPost('app-act',{id:id,what:w,note:fd.get('note')});rtReset();toast(w==='approve'?'Approved. Tenant registered.':'Rejected.')},{ok:w==='approve'?'Approve':'Reject'});
}
function rtTenantForm(t){t=t||{};return '<div class="formgrid">'+rtF('Full name','name',t.name,'required maxlength="80"')+rtF('Phone (mobile)','phone',t.phone,'required inputmode="tel" placeholder="0712345678"')+rtF('National ID or passport','idNo',t.idNo,'required maxlength="20"')+rtF('Email','email',t.email,'type="email" maxlength="80"')+rtF('Next of kin','kin',t.kin,'maxlength="80"')+rtF('Next of kin phone','kinPhone',t.kinPhone,'inputmode="tel"')+rtF('Employer or business','employer',t.employer,'maxlength="80"')+rtF('Home address','address',t.address,'maxlength="120"')+rtSel('Pays rent by','pay',[['','(any of the ways set up)']].concat(rtMethods().map(function(m){return [m.id,rtHow(m)]})),t.pay||'')+'</div>'+rtF('Note','note',t.note,'maxlength="200"')}
function rtFd(fd,names){var o={};names.forEach(function(n){o[n]=fd.get(n)});return o}
var RT_TN=['name','phone','idNo','email','kin','kinPhone','employer','address','note'];
function rtWalkin(){rtDlg('Register a walk-in tenant',rtTenantForm(),async function(fd){var r=await rtPost('app-walkin',{data:rtFd(fd,RT_TN)});rtReset();toast('Tenant registered. Now create the agreement to allocate a unit.')},{wide:true,ok:'Register'})}

/* ---------- tenants ---------- */
function rtTenants(){
  var d=rtGet('tenants','tenants');if(!d)return rtLoad();if(d.error)return rtErr(d);
  var q=(ui.q||'').toLowerCase(),list=d.tenants.filter(function(t){return !q||(t.name+' '+t.phone+' '+t.no+' '+t.units.join(' ')).toLowerCase().indexOf(q)>=0});
  var rows=list.map(function(t){return '<tr><td>'+esc(t.no)+'</td><td><b>'+esc(t.name)+'</b><small>'+esc(t.phone)+'</small></td><td>'+esc(t.units.join(', '))+'</td><td>'+esc(rtStat(t.status))+'</td><td class="num">'+rtM(t.balance)+'</td><td>'+mkBtn('rtTenant','Open',t.id)+mkBtn('rtReceive','Receive',t.id)+'</td></tr>'}).join('');
  return mkCard('Tenants','<div class="actions"><button class="btn primary" data-act="rtWalkin">Register a walk-in tenant</button></div>'+(d.tenants.length?tbl(['No','Tenant','Unit','Status','#Balance (+ owes)',''],[rows]):'<p class="sub">No tenants yet.</p>'));
}
async function rtTenant(id){
  var j=await rtPost('tenant-view',{id:id}),t=j.tenant;
  var inv=j.invoices.map(function(i){return '<tr><td>'+esc(i.no)+'</td><td>'+esc(i.due)+'</td><td>'+esc(i.items.map(function(x){return x.desc}).join('; '))+'</td><td class="num">'+rtM(i.total)+'</td><td class="num">'+rtM(i.paid||0)+'</td><td>'+mkBtn('rtInvPrint','Print',i.id)+'</td></tr>'}).join('');
  var ag=j.agreements.map(function(a){return '<tr><td>'+esc(a.no)+'</td><td>'+esc(a.unitNo)+'</td><td>'+esc(a.start)+' to '+esc(a.end||'open')+'</td><td class="num">'+rtM(a.rent)+'</td><td class="num">'+rtM(a.held||0)+'</td><td>'+esc(rtStat(a.status))+'</td></tr>'}).join('');
  RT.stmt=j;
  rtDlg(t.name+' · '+t.no,'<p class="sub">'+esc(t.phone)+' · ID '+esc(t.idNo)+(t.email?' · '+esc(t.email):'')+(t.kin?' · Next of kin: '+esc(t.kin)+' '+esc(t.kinPhone||''):'')+'</p><div class="stats">'+stat('Owes','KES '+rtM(j.owed),'')+stat('Credit','KES '+rtM(j.credit),'')+stat('Balance','KES '+rtM(j.balance),'')+(t.code?stat('Portal code',esc(t.code),'for the tenant portal'):'')+'</div>'+
   '<h3>Agreements</h3>'+(ag?tbl(['No','Unit','Period','#Rent','#Deposit held','Status'],[ag]):'<p class="sub">No agreement yet.</p>')+'<h3>Unpaid bills</h3>'+(inv?tbl(['Invoice','Due','Details','#Total','#Paid',''],[inv]):'<p class="sub">Nothing owed.</p>')+'<p class="actions"><button type="button" class="btn" data-act="rtEditTen" data-id="'+esc(t.id)+'">Edit details</button><button type="button" class="btn" data-act="rtAgrNew" data-id="'+esc(t.id)+'">New agreement</button><button type="button" class="btn" data-act="rtChargeDlg" data-id="'+esc(t.id)+'">Add a charge</button><button type="button" class="btn" data-act="rtStmtPrint">Print statement</button><button type="button" class="btn" data-act="rtRemind" data-id="'+esc(t.id)+'">Send reminder SMS</button>'+(rtMgr()?'<button type="button" class="btn" data-act="rtNewCode" data-id="'+esc(t.id)+'">New portal code</button>':'')+'</p>',null,{wide:true,ok:'Close'});
}
function rtStmtPrint(){var j=RT.stmt;if(!j)return;var rows=j.invoices.map(function(i){return '<tr><td>'+esc(i.no)+'</td><td>'+esc(i.due)+'</td><td>'+esc(i.items.map(function(x){return x.desc}).join('; '))+'</td><td class="num">'+rtM(i.total)+'</td><td class="num">'+rtM(i.paid||0)+'</td><td class="num">'+rtM(i.total-(i.paid||0))+'</td></tr>'}).join('');
  rtPrintDoc('Statement of account','<p><b>'+esc(j.tenant.name)+'</b> ('+esc(j.tenant.no)+')</p>'+tbl(['Invoice','Due','Details','#Billed','#Paid','#Balance'],[rows])+'<p>Amount owed: <b>KES '+rtM(j.owed)+'</b>'+(j.credit?' · Credit: KES '+rtM(j.credit):'')+'</p>'+rtPayLine(j.tenant))}
var RT_CATS=[['rent','Rent'],['electricity','Electricity'],['water','Water'],['fixed','Other charges'],['late','Late payment charges'],['damage','Damages'],['deposit','Deposit']];
function rtCatSum(items){var m={};(items||[]).forEach(function(x){var k=RT_CATS.some(function(c){return c[0]===x.k})?x.k:'fixed';m[k]=Math.round(((m[k]||0)+x.amt)*100)/100});return RT_CATS.filter(function(c){return m[c[0]]}).map(function(c){return [c[1],m[c[0]]]})}
function rtCatTable(items){var s=rtCatSum(items);if(s.length<2)return '';var t=s.reduce(function(a,x){return a+x[1]},0);return '<p><b>Bill by type</b></p>'+tbl(['Type','#Amount (KES)'],[s.map(function(x){return '<tr><td>'+esc(x[0])+'</td><td class="num">'+rtM(x[1])+'</td></tr>'}).join('')+'<tr><td><b>Total</b></td><td class="num"><b>'+rtM(t)+'</b></td></tr>'])}
function rtPayLine(t){var x=rtPayText(t);return x?'<p class="adpay">Pay by <b>'+esc(x)+'</b>, using your unit number as the reference. Keep the M-Pesa or bank message as proof until you get a receipt.</p>':''}
function rtPrintDoc(title,inner,rc){var c=rtC();(rc?rcPrint:adPrint)('<div class="adl"><div class="adh"><h1>'+esc(c.name||(S.cfg&&S.cfg.org)||'')+'</h1><small>'+esc([c.address,c.phone,c.email].filter(Boolean).join(' · '))+'</small></div><h2>'+esc(title)+'</h2>'+inner+'<div class="adf">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</div></div>')}
async function rtInvPrint(id){var j=await rtPost('invoices',{open:false}),i=j.invoices.filter(function(x){return x.id===id})[0];if(!i)return;var rows=i.items.map(function(x){return '<tr><td>'+esc(x.desc)+'</td><td class="num">'+rtM(x.amt)+'</td></tr>'}).join('');
  rtPrintDoc('Invoice '+i.no,'<p>To: <b>'+esc(i.tenantName)+'</b> · Unit '+esc(i.unitNo||'')+'<br>Date: '+esc(i.day)+' · Due: '+esc(i.due)+'</p>'+tbl(['Details','#Amount (KES)'],[rows])+rtCatTable(i.items)+'<p>Total <b>KES '+rtM(i.total)+'</b> · Paid KES '+rtM(i.paid||0)+' · <b>Balance KES '+rtM(i.total-(i.paid||0))+'</b></p>'+rtPayLine(((RT.d.tenants&&RT.d.tenants.tenants)||[]).filter(function(x){return x.id===i.tenant})[0])+'<p>'+esc(rtC().footer||'')+'</p>')}

/* ---------- blocks and units ---------- */
function rtUnits(){
  var d=rtGet('units','units');if(!d)return rtLoad();if(d.error)return rtErr(d);
  var rows=d.units.map(function(u){return '<tr><td><b>'+esc(u.no)+'</b></td><td>'+esc(u.blockName)+'</td><td>'+esc(u.floor)+'</td><td>'+esc(u.type)+'</td><td class="num">'+rtM(u.rent)+'</td><td>'+esc(rtStat(u.status))+'</td><td>'+esc(u.tenant||'')+'</td><td>'+(rtMgr()?mkBtn('rtUnit','Edit',u.id):'')+'</td></tr>'}).join('');
  return mkCard('Blocks, floors and units',(rtMgr()?'<div class="actions"><button class="btn primary" data-act="rtUnit">Add a unit</button><button class="btn" data-act="rtImport">Add many units</button></div>':'')+(d.units.length?tbl(['Unit','Block','Floor','Type','#Rent','Status','Tenant',''],[rows]):'<p class="sub">No units yet. Add them one by one, or paste a list.</p>'));
}
function rtUnit(id){var d=RT.d.units,u=id?d.units.filter(function(x){return x.id===id})[0]:{status:'vacant',listed:true};
  rtDlg(id?'Edit unit '+u.no:'Add a unit','<div class="formgrid">'+rtF('Unit or room number','no',u.no,'required maxlength="20" placeholder="A101"')+rtF('Block','block',u.blockName||'','maxlength="40" placeholder="Block A"')+rtF('Floor','floor',u.floor||'','maxlength="20" placeholder="Ground, 1st…"')+rtF('Type','type',u.type||'','maxlength="30" placeholder="Bedsitter, 1 bedroom…"')+rtF('Monthly rent (KES)','rent',u.rent,'required inputmode="decimal"')+rtF('Deposit (KES)','deposit',u.deposit,'inputmode="decimal" placeholder="same as rent"')+rtF('Water rate per unit (optional)','waterRate',u.waterRate||'','inputmode="decimal"')+rtF('Electricity rate per unit (optional)','elecRate',u.elecRate||'','inputmode="decimal"')+(id?'':rtF('Water meter now (optional)','wLast','','inputmode="decimal"')+rtF('Electricity meter now (optional)','eLast','','inputmode="decimal"'))+rtSel('Status','status',[['vacant','Vacant'],['maintenance','Under maintenance'],['reserved','Reserved']],u.status==='occupied'?'vacant':u.status)+'</div>'+rtF('Features','features',u.features,'maxlength="160" placeholder="Tiled, balcony, own meter…"')+'<label class="f"><span><input type="checkbox" name="listed" '+(u.listed!==false?'checked':'')+'> Show on the public vacancy list when vacant</span></label>',async function(fd){var data=rtFd(fd,['no','block','floor','type','rent','deposit','waterRate','elecRate','wLast','eLast','status','features']);data.listed=!!fd.get('listed');await rtPost('unit-save',{id:id||'',data:data});rtReset();toast('Saved.')},{wide:true})}
function rtImport(){rtDlg('Add many units','<p class="sub">One unit per line: number, block, floor, type, rent, deposit. The deposit is optional.</p><textarea name="lines" rows="10" style="width:100%" placeholder="A101, Block A, Ground, Bedsitter, 8000, 8000&#10;A102, Block A, Ground, 1 bedroom, 12000"></textarea>',async function(fd){var list=String(fd.get('lines')||'').split(/\n/).map(function(l){return l.trim()}).filter(Boolean).map(function(l){var a=l.split(',').map(function(x){return x.trim()});return {no:a[0],block:a[1],floor:a[2],type:a[3],rent:a[4],deposit:a[5]}});var r=await rtPost('unit-import',{list:list});rtReset();toast(r.n+' units added.')},{wide:true,ok:'Add units'})}

/* ---------- agreements ---------- */
function rtAgr(){
  var d=rtGet('agr','agreements');if(!d)return rtLoad();if(d.error)return rtErr(d);
  var rows=d.agreements.map(function(a){return '<tr><td>'+esc(a.no)+'</td><td><b>'+esc(a.unitNo)+'</b></td><td>'+esc(a.tenantName)+'</td><td>'+esc(a.start)+' to '+esc(a.end||'open')+(a.notice?'<small>Leaving '+esc(a.notice.leave)+'</small>':'')+'</td><td class="num">'+rtM(a.rent)+'</td><td>'+esc(rtStat(a.status))+(a.signed?'<small>Signed</small>':'<small>Not signed</small>')+'</td><td>'+mkBtn('rtAgrView','Open',a.id)+'</td></tr>'}).join('');
  return mkCard('Tenancy agreements',(rtMgr()?'<div class="actions"><button class="btn primary" data-act="rtAgrNew">New agreement</button></div>':'')+(d.agreements.length?tbl(['No','Unit','Tenant','Period','#Rent','Status',''],[rows]):'<p class="sub">No agreements yet.</p>'));
}
async function rtAgrNew(tid,unit){
  var T=await rtPost('tenants'),U=await rtPost('units'),vac=U.units.filter(function(u){return u.status==='vacant'||u.status==='reserved'}),C=rtC();
  if(!vac.length){toast('There is no vacant unit. Add or free a unit first.');return}
  rtDlg('New tenancy agreement','<div class="formgrid">'+rtSel('Tenant','tenant',T.tenants.filter(function(t){return t.status!=='exited'||true}).map(function(t){return [t.id,t.name+' ('+t.no+')']}),tid)+rtSel('Unit','unit',vac.map(function(u){return [u.id,u.no+' · '+u.blockName+' · '+u.floor+' · KES '+rtM(u.rent)]}),unit)+rtF('Start date','start',todayS(),'type="date" required')+rtF('Months (0 = open ended)','months','12','inputmode="numeric"')+rtF('Rent (blank = unit rent)','rent','','inputmode="decimal"')+rtF('Deposit (blank = unit deposit)','deposit','','inputmode="decimal"')+rtF('Rent due on day','dueDay',C.dueDay||5,'inputmode="numeric"')+'</div><label class="f">Condition of the unit at move in (walls, fittings, meters, keys)<textarea name="entry" rows="3" maxlength="600"></textarea></label><p class="sub">The terms are filled from Setup. Saving allocates the unit, and creates the deposit invoice and the first rent invoice.</p>',async function(fd){var r=await rtPost('agreement-save',{data:rtFd(fd,['tenant','unit','start','months','rent','deposit','dueDay','entry'])});rtReset();toast('Agreement '+r.no+' created.');setTimeout(function(){rtAgrView(r.id)},300)},{wide:true,ok:'Create agreement'});
}
async function rtAgrView(id){
  var j=await rtPost('agreement-view',{id:id}),a=j.agreement;RT.ag=j;
  rtDlg('Agreement '+a.no+' · Unit '+a.unitNo,'<p class="sub">'+esc(a.tenantName)+' · '+esc(a.start)+' to '+esc(a.end||'open')+' · Rent KES '+rtM(a.rent)+' · Deposit KES '+rtM(a.deposit)+' · '+(a.signed?'Signed '+esc(a.signedDay||''):'Not signed yet')+'</p>'+(a.notice?'<div class="note"><span>Notice given '+esc(a.notice.given)+'. Leaving '+esc(a.notice.leave)+'.</span></div>':'')+'<pre style="white-space:pre-wrap;font:inherit;max-height:40vh;overflow:auto">'+esc(a.terms)+'</pre>'+(a.entry?'<p><b>Condition at move in:</b> '+esc(a.entry)+'</p>':'')+'<p class="actions"><button type="button" class="btn" data-act="rtAgrPrint">Print agreement</button>'+(a.status==='active'&&!a.signed?'<button type="button" class="btn" data-act="rtAgrAct" data-id="'+esc(a.id)+'" data-w="sign">Mark as signed</button>':'')+(a.status==='active'&&rtMgr()?'<button type="button" class="btn" data-act="rtAgrAct" data-id="'+esc(a.id)+'" data-w="renew">Renew</button><button type="button" class="btn" data-act="rtAgrAct" data-id="'+esc(a.id)+'" data-w="amend">Change rent</button><button type="button" class="btn" data-act="rtAgrAct" data-id="'+esc(a.id)+'" data-w="notice">Record notice</button><button type="button" class="btn" data-act="rtExitDlg" data-id="'+esc(a.id)+'">Tenant leaves (exit)</button>':'')+'</p>',null,{wide:true,ok:'Close'});
}
function rtAgrPrint(){var j=RT.ag;if(!j)return;var a=j.agreement;rtPrintDoc('Tenancy agreement '+a.no,'<pre class="adterms" style="white-space:pre-wrap;font:inherit">'+esc(a.terms)+'</pre>'+(a.entry?'<p><b>Condition of the unit at move in:</b> '+esc(a.entry)+'</p>':'')+'<p>Witness: ______________________ Date: ____________</p>')}
function rtAgrAct(id,w){
  if(w==='sign')return rtDlg('Mark as signed','<div class="formgrid">'+rtF('Date signed','day',todayS(),'type="date"')+rtF('Witness name','witness','','maxlength="60"')+'</div>',async function(fd){await rtPost('agreement-act',{id:id,what:'sign',day:fd.get('day'),witness:fd.get('witness')});rtReset();toast('Saved.')});
  if(w==='renew')return rtDlg('Renew agreement',rtF('Extend by how many months','months','12','inputmode="numeric"'),async function(fd){await rtPost('agreement-act',{id:id,what:'renew',months:fd.get('months')});rtReset();toast('Renewed.')});
  if(w==='amend')return rtDlg('Change the rent','<p class="sub">The new rent applies to bills from the next month run. Earlier bills do not change.</p>'+rtF('New monthly rent (KES)','rent','','required inputmode="decimal"')+rtF('Reason','note','','maxlength="100"'),async function(fd){await rtPost('agreement-act',{id:id,what:'amend',rent:fd.get('rent'),note:fd.get('note')});rtReset();toast('Rent changed.')});
  if(w==='notice')return rtDlg('Record notice to leave','<div class="formgrid">'+rtF('Notice given on','day',todayS(),'type="date"')+rtF('Leaving on','leave','','type="date"')+'</div>'+rtF('Note','note','','maxlength="120"'),async function(fd){await rtPost('agreement-act',{id:id,what:'notice',day:fd.get('day'),leave:fd.get('leave'),note:fd.get('note')});rtReset();toast('Notice recorded.')});
}

/* ---------- billing ---------- */
function rtBill(){
  var inv=rtGet('inv','invoices',{open:true});if(!inv)return rtLoad();if(inv.error)return rtErr(inv);
  var rows=inv.invoices.map(function(i){return '<tr><td>'+esc(i.no)+'</td><td>'+esc(i.unitNo||'')+'</td><td>'+esc(i.tenantName)+'</td><td>'+esc(i.items.map(function(x){return x.desc}).join('; '))+'</td><td>'+esc(i.due)+'</td><td class="num">'+rtM(i.total)+'</td><td class="num">'+rtM(i.total-(i.paid||0))+'</td><td>'+mkBtn('rtInvPrint','Print',i.id)+(rtMgr()&&!(i.paid>0)?mkBtn('rtInvVoid','Void',i.id):'')+'</td></tr>'}).join('');
  var unp=inv.invoices.filter(function(i){return i.unposted}).length;
  return '<div class="card"><h2>Monthly bills</h2><div class="actions"><label class="f" style="margin:0">Month<input type="month" id="rtMonth" value="'+todayS().slice(0,7)+'"></label><button class="btn primary" data-act="rtRunMonth">Bill rent for the month</button><button class="btn" data-act="rtReadings">Meter readings (water, electricity)</button>'+(rtMgr()?'<button class="btn" data-act="rtRunLate">Add late payment charges</button><button class="btn" data-act="rtChargeDlg">Add damage or other charge</button>':'')+'</div><p class="sub">Billing the same month twice does nothing: each agreement is billed once a month. Late charges are added once per overdue rent bill.</p></div>'+
   mkCard('Unpaid bills',inv.invoices.length?tbl(['Invoice','Unit','Tenant','Details','Due','#Total','#Balance',''],[rows]):'<p class="sub">No unpaid bills.</p>',unp&&rtMgr()?'<button class="btn" data-act="rtRepost">Post '+unp+' bill(s) to Accounts</button>':'');
}
async function rtRunMonth(){var m=($('#rtMonth')||{}).value||todayS().slice(0,7);if(!confirm('Bill rent for '+m+' to every active agreement?'))return;var r=await rtPost('run-month',{month:m});rtReset();toast(r.billed+' bill(s) made for '+r.month+' (KES '+rtM(r.total)+'). '+r.skipped+' already billed.')}
async function rtReadings(){
  var m=($('#rtMonth')||{}).value||todayS().slice(0,7),j=await rtPost('readings',{month:m}),C=rtC();
  var rows=j.units.map(function(u){return '<tr><td><b>'+esc(u.no)+'</b><small>'+esc(u.block)+'</small></td><td>'+(u.billed?'<small>Billed for '+esc(j.month)+'</small>':'<small>last '+(u.wLast==null?'?':u.wLast)+'</small><input name="w_'+esc(u.id)+'" inputmode="decimal" placeholder="now" style="width:7em">'+(u.wLast==null?'<input name="wp_'+esc(u.id)+'" inputmode="decimal" placeholder="start" style="width:6em">':''))+'</td><td>'+(u.billed?'':'<small>last '+(u.eLast==null?'?':u.eLast)+'</small><input name="e_'+esc(u.id)+'" inputmode="decimal" placeholder="now" style="width:7em">'+(u.eLast==null?'<input name="ep_'+esc(u.id)+'" inputmode="decimal" placeholder="start" style="width:6em">':''))+'</td></tr>'}).join('');
  rtDlg('Meter readings for '+j.month,(C.waterRate>0||C.elecRate>0?'':'<div class="note"><span>Set the water and electricity rates in Setup first, or units without their own rate cannot be billed.</span></div>')+'<p class="sub">Type only the meters you read. Leave the others blank. For a meter with no last reading, type its starting reading too.</p>'+tbl(['Unit','Water meter','Electricity meter'],[rows]),async function(fd){
    var items=j.units.filter(function(u){return !u.billed}).map(function(u){return {unit:u.id,water:fd.get('w_'+u.id),elec:fd.get('e_'+u.id),waterPrev:fd.get('wp_'+u.id),elecPrev:fd.get('ep_'+u.id)}}).filter(function(i){return i.water||i.elec});
    if(!items.length)throw new Error('Type at least one reading.');var r=await rtPost('readings-save',{month:j.month,items:items});rtReset();
    toast(r.billed+' utility bill(s) made, KES '+rtM(r.total)+'.'+(r.errors.length?' Problems: '+r.errors.slice(0,3).join(' '):''))},{wide:true,ok:'Save and bill'});
}
async function rtRunLate(){var r=await rtPost('run-late',{});rtReset();toast(r.charged+' late charge(s) added, KES '+rtM(r.total)+'.')}
async function rtChargeDlg(tid){var T=await rtPost('tenants');rtDlg('Add a charge','<div class="formgrid">'+rtSel('Tenant','tenant',T.tenants.map(function(t){return [t.id,t.name+' ('+(t.units.join(', ')||t.no)+')']}),tid)+rtSel('Kind','kind',[['damage','Damage'],['other','Other charge']])+rtF('Amount (KES)','amt','','required inputmode="decimal"')+rtF('Due date','due',todayS(),'type="date"')+'</div>'+rtF('What is it for','desc','','required maxlength="120" placeholder="Broken window in bedroom"'),async function(fd){var r=await rtPost('charge-add',rtFd(fd,['tenant','kind','amt','due','desc']));rtReset();toast('Invoice '+r.no+' made.')})}
function rtInvVoid(id){rtDlg('Void this bill','<p class="sub">The bill is cancelled and removed from the tenant’s balance. Say why.</p>'+rtF('Reason','reason','','required maxlength="160"'),async function(fd){await rtPost('invoice-void',{id:id,reason:fd.get('reason')});rtReset();toast('Voided.')},{ok:'Void'})}
async function rtRepost(){var r=await rtPost('repost',{});rtReset();toast(r.posted+' posted to Accounts'+(r.left?'; '+r.left+' cannot be posted. Check the rental account mapping in Accounts.':'.'))}

/* ---------- payments ---------- */
function rtPay(){
  var d=rtGet('pays','payments'),um=rtGet('um','unmatched');if(!d||!um)return rtLoad();if(d.error)return rtErr(d);
  var C=rtC(),rows=d.payments.map(function(p){return '<tr><td>'+esc(p.day)+'</td><td>'+esc(p.no)+'</td><td>'+esc(p.tenantName)+'</td><td>'+esc(p.via)+(p.ref?'<small>'+esc(p.ref)+'</small>':'')+'</td><td class="num">'+rtM(p.amt)+'</td><td>'+(p.status==='void'?'Reversed':'')+'</td><td>'+(p.status==='ok'&&p.via!=='credit'&&p.via!=='deposit'?mkBtn('rtRcPrint','Receipt',p.id)+(rtMgr()?mkBtn('rtPayVoid','Reverse',p.id):''):'')+'</td></tr>'}).join('');
  var u=um.list.map(function(x){return '<tr><td>'+esc(new Date(x.at).toISOString().slice(0,10))+'</td><td>'+esc(x.ref)+'</td><td class="num">'+rtM(x.amt)+'</td><td>'+esc(x.name||'')+'<small>'+esc(x.phone||x.acct||'')+'</small></td><td>'+mkBtn('rtUmMatch','Match to tenant',x.id)+'</td></tr>'}).join('');
  return '<div class="card"><h2>Receive rent and bills</h2><p class="sub">Ways tenants pay: <b>'+esc(rtMethods().map(rtHow).join(' · ')||'not set yet, add them in Setup')+'</b>. A tenant can be set to pay by one chosen way in the tenant’s details. Record each payment here to issue a receipt. Payments are shared across the oldest bills first.</p><div class="actions"><button class="btn primary" data-act="rtReceive">Receive a payment</button><button class="btn" data-act="rtPaste">Paste the payment SMS</button></div></div>'+
   (um.list.length?mkCard('Payments not matched to a tenant',tbl(['Date','Code','#Amount','From',''],[u])):'')+mkCard('Receipts',d.payments.length?tbl(['Date','Receipt','Tenant','How','#Amount','',''],[rows]):'<p class="sub">No payments yet.</p>');
}
async function rtReceive(tid,pre){
  var T=await rtPost('tenants');pre=pre||{};if(typeof tid!=='string')tid='';tid=pre.tenant||tid;
  rtDlg('Receive a payment','<div class="formgrid">'+rtSel('Tenant','tenant',T.tenants.map(function(t){return [t.id,t.name+' ('+(t.units.join(', ')||t.no)+') owes '+rtM(t.balance)]}),tid)+rtF('Amount (KES)','amt',pre.amt||'','required inputmode="decimal"')+rtSel('How paid','via',RT_KINDS.slice(0,5).map(function(k){return [k[0],k[1]]}).concat([['cash','Cash'],['cheque','Cheque']]).filter(function(x,i,a){return a.findIndex(function(y){return y[0]===x[0]})===i}),pre.via||((rtMethods()[0]||{}).kind)||'paybill')+rtF('Transaction code (not needed for cash)','ref',pre.ref||'','maxlength="40" placeholder="e.g. SJK3L9XYZ1"')+rtF('Date paid','day',todayS(),'type="date"')+'</div>'+rtF('Note','note','','maxlength="120"'),async function(fd){var r=await rtPost('pay',rtFd(fd,['tenant','amt','via','ref','day','note']));rtReset();RT.last=r.pay;setTimeout(rtReceiptDone,250)},{wide:true,ok:'Save payment'});
}
function rtReceiptDone(){var p=RT.last;if(!p)return;rtDlg('Payment saved · '+p.no,'<p>KES <b>'+rtM(p.amt)+'</b> from '+esc(p.tenantName)+'. '+(p.credit>0?'KES '+rtM(p.credit)+' is kept as credit for the next bills.':'')+'</p>'+(p.alloc.length?'<p class="sub">Paid: '+p.alloc.map(function(a){return esc(a.no)+' '+rtM(a.amt)}).join(', ')+'</p>':'')+(p.unposted?'<div class="note"><span>Not posted to Accounts: '+esc(p.unposted)+'</span></div>':'')+'<p class="actions"><button type="button" class="btn" data-act="rtRcPrint" data-id="'+esc(p.id)+'">Print receipt</button><button type="button" class="btn" data-act="rtRcSms" data-id="'+esc(p.id)+'">Send “payment received” SMS</button></p>',null,{ok:'Close'})}
async function rtRcPrint(id){var p=(RT.last&&RT.last.id===id)?RT.last:null;if(!p){var d=await rtPost('payments');p=d.payments.filter(function(x){return x.id===id})[0]}if(!p)return;
  var rows=(p.alloc||[]).map(function(a){return '<tr><td>'+esc(a.no)+'</td><td class="num">'+rtM(a.amt)+'</td></tr>'}).join('');
  rtPrintDoc('Receipt '+p.no,'<p>Received from <b>'+esc(p.tenantName)+'</b> on '+esc(p.day)+'<br>Amount: <b>KES '+rtM(p.amt)+'</b> by '+esc(rtViaName(p.via))+(p.ref?' · Ref '+esc(p.ref):'')+'</p>'+(rows?tbl(['Paid towards','#Amount'],[rows]):'')+(p.credit>0?'<p>Kept as credit: KES '+rtM(p.credit)+'</p>':'')+'<p>Received by '+esc(p.by||'')+'. '+esc(rtC().footer||'')+'</p>',true)}
async function rtRcSms(id){var p=RT.last&&RT.last.id===id?RT.last:null;if(!p)return;var T=await rtPost('tenants'),t=T.tenants.filter(function(x){return x.id===p.tenant})[0];if(!t)return;
  await smSendItems([{to:t.phone,name:t.name,ref:'rent-'+p.no,msg:'Receipt '+p.no+': we received KES '+rtM(p.amt)+' from '+t.name+'. Balance now KES '+rtM(t.balance)+'. Thank you. '+(rtC().name||'')}],'Receipt');}
function rtPayVoid(id){rtDlg('Reverse this payment','<p class="sub">The receipt is cancelled and the bills it paid become unpaid again. Say why.</p>'+rtF('Reason','reason','','required maxlength="160"'),async function(fd){await rtPost('pay-void',{id:id,reason:fd.get('reason')});rtReset();toast('Payment reversed.')},{ok:'Reverse'})}
function rtPaste(){rtDlg('Paste the payment message','<p class="sub">Paste the M-Pesa or Co-op SMS the landlord received. The code, amount and sender are read from it. Check them before saving.</p><textarea name="text" rows="5" style="width:100%" required></textarea>',async function(fd){var j=await rtPost('sms-parse',{text:fd.get('text')});if(j.duplicate)throw new Error('This code was already recorded.');var p=j.parsed;closeModal();rtReceive(j.tenant?j.tenant.id:'',{amt:p.amt,ref:p.ref,via:'coop',tenant:j.tenant?j.tenant.id:''});return 'keep'},{ok:'Read the message'})}
async function rtUmMatch(id){var T=await rtPost('tenants');rtDlg('Match payment to a tenant',rtSel('Tenant','tenant',T.tenants.map(function(t){return [t.id,t.name+' ('+(t.units.join(', ')||t.no)+')']}),''),async function(fd){var r=await rtPost('um-match',{id:id,tenant:fd.get('tenant')});rtReset();RT.last=r.pay;setTimeout(rtReceiptDone,250)},{ok:'Match and receipt'})}

/* ---------- exits ---------- */
function rtExit(){
  var d=rtGet('agr','agreements');if(!d)return rtLoad();if(d.error)return rtErr(d);
  var act=d.agreements.filter(function(a){return a.status==='active'}).sort(function(a,b){return (a.notice?0:1)-(b.notice?0:1)});
  var rows=act.map(function(a){return '<tr><td><b>'+esc(a.unitNo)+'</b></td><td>'+esc(a.tenantName)+'</td><td>'+(a.notice?'Leaving '+esc(a.notice.leave):'')+'</td><td>'+(a.end?esc(a.end):'open')+'</td><td>'+mkBtn('rtExitDlg','Settle exit',a.id)+'</td></tr>'}).join('');
  return mkCard('Tenants leaving','<p class="sub">An exit records damages found at the exit inspection, uses the deposit to clear what is owed, refunds the rest, ends the agreement and frees the unit.</p>'+(act.length?tbl(['Unit','Tenant','Notice','Agreement ends',''],[rows]):'<p class="sub">No active agreements.</p>'));
}
async function rtExitDlg(id){
  var p=await rtPost('exit-preview',{ag:id});closeModal();
  rtDlg('Settle exit','<div class="stats">'+stat('Deposit held','KES '+rtM(p.held),'')+stat('Owed before damages','KES '+rtM(p.owing),'')+'</div><label class="f">Damages found (one per line: what, amount)<textarea name="dmg" rows="4" placeholder="Broken window, 3500&#10;Repainting, 6000"></textarea></label><div class="formgrid">'+rtF('Date leaving','day',todayS(),'type="date"')+rtSel('Refund paid by','via',[['bank','Bank'],['mpesa','M-Pesa'],['cash','Cash']],'bank')+rtF('Refund reference','ref','','maxlength="40"')+'</div><label class="f"><span><input type="checkbox" name="keys"> All keys handed back</span></label><label class="f">Exit inspection notes<textarea name="notes" rows="2" maxlength="600"></textarea></label><p class="sub">Damages are added as bills first. The deposit clears all bills, and any left over is refunded. If the deposit is not enough, the rest stays owed by the tenant.</p>',async function(fd){
    var dm=String(fd.get('dmg')||'').split(/\n/).map(function(l){return l.trim()}).filter(Boolean).map(function(l){var i=l.lastIndexOf(',');if(i<0)throw new Error('Each damage line needs a comma and an amount: '+l);return {desc:l.slice(0,i).trim(),amt:l.slice(i+1).trim()}});
    var r=await rtPost('exit',{ag:id,damages:dm,day:fd.get('day'),via:fd.get('via'),ref:fd.get('ref'),keys:!!fd.get('keys'),notes:fd.get('notes')});rtReset();toast('Exit '+r.no+': deposit applied KES '+rtM(r.applied)+', refund KES '+rtM(r.refund)+(r.owing>0?', still owing KES '+rtM(r.owing):'')+'.')},{wide:true,ok:'Complete exit'});
}

/* ---------- notices, bulk messages ---------- */
function rtMsg(){
  var n=rtGet('notices','notices');if(!n)return rtLoad();if(n.error)return rtErr(n);
  var rows=n.notices.map(function(x){return '<tr><td>'+esc(x.day)+'</td><td><b>'+esc(x.title)+'</b><small>'+esc(x.body)+'</small></td><td>'+esc(x.aud==='all'?'All tenants':x.aud)+'</td><td>'+(rtMgr()?mkBtn('rtNoticeDel','Remove',x.id):'')+'</td></tr>'}).join('');
  return mkCard('Send a message by SMS','<p class="sub">Send rent due reminders, payment confirmations or any announcement to many tenants at once. Needs SMS to be set up by the administrator.</p><div class="actions"><button class="btn primary" data-act="rtBulk">Bulk SMS</button><button class="btn" data-act="rtBulk" data-v="arrears">Remind tenants who owe</button></div>')+
   mkCard('Notice board','<p class="sub">Notices appear in the tenant portal. Tenants who have SMS can also be told with a bulk message.</p><div class="actions"><button class="btn primary" data-act="rtNotice">New notice</button></div>'+(n.notices.length?tbl(['Date','Notice','For',''],[rows]):'<p class="sub">No notices.</p>'));
}
function rtNotice(){var T=RT.d.notices;rtDlg('New notice','<div class="formgrid">'+rtF('Title','title','','required maxlength="80"')+rtSel('For','aud',[['all','All tenants']].concat((T&&T.blocks||[]).map(function(b){return [b.id,b.name]})),'all')+'</div><label class="f">Notice<textarea name="body" rows="5" maxlength="1000" required></textarea></label>',async function(fd){await rtPost('notice-save',{data:rtFd(fd,['title','aud','body'])});rtReset();toast('Notice posted.')},{ok:'Post notice'})}
function rtNoticeDel(id){if(!confirm('Remove this notice?'))return;rtPost('notice-del',{id:id}).then(function(){rtReset()}).catch(function(e){toast(e.message)})}
async function rtBulk(kind){
  if(typeof kind!=='string')kind='';var T=await rtPost('tenants'),U=await rtPost('units'),C=rtC();
  var blocks={},floors={};U.units.forEach(function(u){blocks[u.blockName]=1;floors[u.blockName+'|'+u.floor]=1});RT.bulk={T:T.tenants,U:U.units};
  var tpl={arrears:rtRemindTpl(),all:''};
  rtDlg('Bulk SMS to tenants','<div class="formgrid">'+rtSel('To','aud',[['all','All active tenants'],['arrears','Tenants who owe']].concat(Object.keys(blocks).map(function(b){return ['b:'+b,'Block '+b]})).concat(Object.keys(floors).map(function(f){return ['f:'+f,'Floor '+f.replace('|',' · ')]})),kind==='arrears'?'arrears':'all')+'</div><div class="filters">'+['name','unitname','month','balance','pay','org'].map(function(k){return '<button type="button" class="btn sm" data-act="rtIns" data-v="{'+k+'}">{'+k+'}</button>'}).join(' ')+'</div><label class="f">Message<textarea name="msg" id="rtMsgText" rows="5" maxlength="480" required>'+esc(tpl[kind]||'')+'</textarea></label><p class="sub">{name}, {unitname}, {month}, {balance}, {pay} and {org} are filled in for each tenant. Needs SMS set up.</p>',async function(fd){
    var aud=String(fd.get('aud')),us=RT.bulk.U,items=[];
    RT.bulk.T.filter(function(t){return t.status==='active'}).forEach(function(t){
      var mine=us.filter(function(u){return u.tenantId===t.id});
      var ok=aud==='all'||(aud==='arrears'&&t.balance>0)||(aud.slice(0,2)==='b:'&&mine.some(function(u){return u.blockName===aud.slice(2)}))||(aud.slice(0,2)==='f:'&&mine.some(function(u){return u.blockName+'|'+u.floor===aud.slice(2)}));
      if(ok)items.push({to:t.phone,name:t.name,ref:'rent-bulk',msg:rtFill(String(fd.get('msg')),rtSmsVars(t,us))});
    });
    if(!items.length)throw new Error('No tenants match.');if(!confirm('Send '+items.length+' message(s)?'))return 'keep';
    await smSendItems(items,'Rent');return 'keep'},{wide:true,ok:'Send'});
}
async function rtRemind(id){var T=await rtPost('tenants'),U=await rtPost('units'),t=T.tenants.filter(function(x){return x.id===id})[0];if(!t)return;
  var msg=rtFill(rtRemindTpl(),rtSmsVars(t,U.units));
  rtDlg('Reminder to '+t.name,'<label class="f">Message<textarea name="msg" rows="4" maxlength="480">'+esc(msg)+'</textarea></label>',async function(fd){await smSendItems([{to:t.phone,name:t.name,ref:'rent-remind',msg:String(fd.get('msg'))}],'Reminder');return 'keep'},{ok:'Send SMS'})}

/* ---------- group chat ---------- */
function rtChat(){
  var g=rtGet('groups','groups');if(!g)return rtLoad();if(g.error)return rtErr(g);
  if(!RT.poll){RT.poll=setInterval(function(){if(ui.view==='rental'&&ui.tab.rt==='chat'&&RT.g){RT.d.chat=null;RT.busy.chat=0;sched()}},12000)}
  var gid=RT.g&&g.groups.some(function(x){return x.id===RT.g})?RT.g:(g.groups[0]||{}).id;RT.g=gid;
  var sel='<div class="actions"><label class="f" style="margin:0">Group<select id="rtGroup">'+g.groups.map(function(x){return '<option value="'+esc(x.id)+'"'+(x.id===gid?' selected':'')+'>'+esc(x.name)+'</option>'}).join('')+'</select></label>'+(rtMgr()?'<button class="btn" data-act="rtGroupNew">New group</button>':'')+'<button class="btn" data-act="rtChatRefresh">Refresh</button></div>';
  var c=RT.d.chat&&RT.d.chat.group&&RT.d.chat.group.id===gid?RT.d.chat:null;if(!c&&gid)c=rtGet('chat','chat',{group:gid});if(!c&&gid)return mkCard('Group chat',sel+'<p class="sub">Loading…</p>');
  var ms=c?c.messages.map(function(m){return '<div style="margin:.4em 0;padding:.4em .7em;border-radius:8px;background:'+(m.staff?'rgba(212,160,23,.15)':'rgba(0,0,0,.05)')+'"><small><b>'+esc(m.name)+(m.staff?' (management)':'')+'</b> · '+esc(new Date(m.at).toLocaleString([],{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))+'</small><div>'+esc(m.text)+(rtMgr()?' '+mkBtn('rtChatDel','Remove',m.id):'')+'</div></div>'}).join(''):'';
  return mkCard('Group chat',sel+'<p class="sub">Tenants join from the tenant portal. Management and tenants see the same messages. It refreshes every few seconds while this page is open.</p><div style="max-height:50vh;overflow:auto">'+(ms||'<p class="sub">No messages yet.</p>')+'</div><form id="rtChatForm" class="actions"><input name="text" maxlength="500" placeholder="Write a message" style="flex:1;min-width:12em" required><button class="btn primary">Send</button></form>');
}
function rtGroupNew(){var T=RT.d.groups;rtDlg('New group','<div class="formgrid">'+rtF('Name','name','','required maxlength="40"')+rtSel('Who','kind',[['all','All tenants'],['block','One block'],['floor','One floor of a block'],['custom','Chosen tenants']],'custom')+rtSel('Block','block',[['','(not needed)']].concat((T.blocks||[]).map(function(b){return [b.id,b.name]})),'')+rtF('Floor (for a floor group)','floor','','maxlength="20"')+'</div><label class="f">Chosen tenants (tick for a custom group)<div style="max-height:30vh;overflow:auto">'+T.tenants.map(function(t){return '<label style="display:block"><input type="checkbox" name="m_'+esc(t.id)+'"> '+esc(t.name)+'</label>'}).join('')+'</div></label>',async function(fd){var mem=T.tenants.filter(function(t){return fd.get('m_'+t.id)}).map(function(t){return t.id});var r=await rtPost('group-save',{data:{name:fd.get('name'),kind:fd.get('kind'),block:fd.get('block'),floor:fd.get('floor'),members:mem}});RT.g=r.id;rtReset();toast('Group made.')},{wide:true})}

/* ---------- setup ---------- */
function rtMethodRows(){var ms=rtMethods().slice(),h='';while(ms.length<5)ms.push({});return ms.slice(0,10).map(function(m,i){return '<div class="formgrid" style="border-top:1px solid var(--line);padding-top:8px"><input type="hidden" name="mid'+i+'" value="'+esc(m.id||'')+'">'+rtSel('Way '+(i+1),'mk'+i,[['','(not used)']].concat(RT_KINDS),m.kind||'')+rtF('Number (paybill, till, phone or account)','mn'+i,m.no||'','maxlength="40"')+rtF('Name on it (for a paybill, the bank, e.g. Co-operative Bank)','mm'+i,m.name||'','maxlength="40"')+rtF('Account or reference tenants type','ma'+i,m.acct||'','maxlength="40" placeholder="Unit number"')+rtF('Account holder (shown after the account number)','mh'+i,m.holder||'','maxlength="40" placeholder="Patrick N. Etori"')+rtF('Bank (for bank deposits)','mb'+i,m.bank||'','maxlength="40"')+'</div>'}).join('')}
function rtSetup(){
  var C=rtC();
  return '<form class="card" id="rtCfg"><h2>Rental setup</h2><div class="formgrid">'+rtF('Landlord or company name','name',C.name,'maxlength="80"')+rtF('Address','address',C.address,'maxlength="120"')+rtF('Phone','phone',C.phone)+rtF('Email','email',C.email)+rtF('Rent due on day of month','dueDay',C.dueDay,'inputmode="numeric"')+rtF('Grace days before late charge','grace',C.grace,'inputmode="numeric"')+rtSel('Late charge type','lateType',[['fixed','Fixed amount'],['percent','Percent of unpaid rent']],C.lateType)+rtF('Late charge (KES or %)','lateValue',C.lateValue,'inputmode="decimal"')+rtF('Water rate per unit (KES)','waterRate',C.waterRate,'inputmode="decimal"')+rtF('Electricity rate per unit (KES)','elecRate',C.elecRate,'inputmode="decimal"')+rtF('Notice days to leave','noticeDays',C.noticeDays,'inputmode="numeric"')+rtF('Receipt footer','footer',C.footer,'maxlength="120"')+'</div>'+
   '<h3>How tenants pay</h3><p class="sub">Add every way you accept rent: Paybill, Till, Pochi la Biashara, M-Pesa send money, bank account deposit (also from M-Pesa) or cash. Leave unused rows empty. In each tenant’s details you can choose the one way that tenant uses.</p>'+rtMethodRows()+'<label class="f">Fixed monthly charges added to every rent bill (one per line: name, amount) e.g. Garbage, 300<textarea name="fixed" rows="3">'+esc((C.fixed||[]).map(function(x){return x.name+', '+x.amt}).join('\n'))+'</textarea></label>'+
   '<label class="f"><span><input type="checkbox" name="prorate"'+(C.prorate!==false?' checked':'')+'> Charge the first month by days when the tenant moves in after day 1</span></label><label class="f"><span><input type="checkbox" name="portal"'+(C.portal!==false?' checked':'')+'> Tenant portal and public vacancy list on</span></label><label class="f"><span><input type="checkbox" name="applyOpen"'+(C.applyOpen!==false?' checked':'')+'> Accept online applications</span></label>'+
   '<label class="f">Rent reminder SMS ({name} {unitname} {unit} {month} {balance} {pay} {org}; blank uses the standard wording)<textarea name="smsRemind" rows="4" maxlength="400">'+esc(C.smsRemind||'')+'</textarea></label><p class="sub">Standard wording: <i>'+esc(rtRemindTpl(true))+'</i></p><label class="f">Terms of tenancy (placeholders: {tenant} {id} {unit} {rent} {deposit} {start} {end} {dueDay} {till} {landlord} {grace} {late} {notice})<textarea name="terms" rows="14">'+esc(C.terms||'')+'</textarea></label><p class="sub">The wording is a general starting point. Have an advocate review it before you use it. Each agreement keeps the wording it was made with.</p><div class="actions"><button class="btn primary">Save setup</button></div></form>'+
   mkCard('Payment notification link','<p class="sub">If the Co-op Bank (or any service you use) can send a payment notification to a web address, use the link below. Payments that name a unit or phone number are receipted automatically; others wait under Payments to be matched. This has not been tested with Co-op Bank, so confirm with the bank first. Keep this link secret.</p>'+(C.hook?'<p><code style="word-break:break-all">'+esc((RT.cfg.origin||location.origin)+'/api/rent/pay/'+(window.STK_TENANT||'your-slug')+'/'+C.hook)+'</code></p>':'')+'<div class="actions"><button class="btn" data-act="rtToken">'+(C.hook?'Make a new link':'Make the link')+'</button></div>')+
   mkCard('Accounts','<p class="sub">Bills and receipts post to Accounts when the rental accounts are mapped under Accounts, Setup.</p><div class="actions"><button class="btn" data-act="rtRepost">Post anything not yet posted</button></div>');
}
async function rtSaveCfg(f){
  var fd=new FormData(f),g=function(k){return fd.get(k)},fx=String(g('fixed')||'').split(/\n/).map(function(l){return l.trim()}).filter(Boolean).map(function(l){var i=l.lastIndexOf(',');if(i<0)throw new Error('Each fixed charge needs a comma and an amount: '+l);return {name:l.slice(0,i).trim(),amt:l.slice(i+1).trim()}});
  var ms=[];for(var q=0;q<10;q++){var k=g('mk'+q);if(k)ms.push({id:g('mid'+q),kind:k,no:g('mn'+q),name:g('mm'+q),acct:g('ma'+q),holder:g('mh'+q),bank:g('mb'+q)})}
  var d=rtFd(fd,['name','address','phone','email','dueDay','grace','lateType','lateValue','waterRate','elecRate','noticeDays','footer','terms','smsRemind']);d.fixed=fx;d.methods=ms;d.prorate=!!g('prorate');d.portal=!!g('portal');d.applyOpen=!!g('applyOpen');
  await rtPost('cfg-save',{data:d});RT.cfg=null;RT.busy={};RT.d={};toast('Saved.');sched();
}

/* ---------- reports ---------- */
var RT_REPS=[
 {id:'rt_occupancy',name:'Rental: occupancy by block',min:1,rt:1,f:'asat'},{id:'rt_vacant',name:'Rental: vacant and unavailable units',min:1,rt:1,f:'asat'},{id:'rt_rentroll',name:'Rental: rent roll (tenants, rent and balances)',min:1,rt:1,f:'asat'},
 {id:'rt_arrears',name:'Rental: arrears with ageing',min:1,rt:1,f:'asat'},{id:'rt_collections',name:'Rental: collections by day and method',min:1,rt:1,f:'range'},{id:'rt_payments',name:'Rental: receipts register',min:1,rt:1,f:'range'},
 {id:'rt_invoices',name:'Rental: invoices raised',min:1,rt:1,f:'range'},{id:'rt_income',name:'Rental: charges billed by type',min:1,rt:1,f:'range'},{id:'rt_utilities',name:'Rental: water and electricity readings and bills',min:1,rt:1,f:'range'},
 {id:'rt_penalties',name:'Rental: late payment penalties and damages',min:1,rt:1,f:'range'},{id:'rt_deposits',name:'Rental: deposits held',min:1,rt:1,f:'asat'},{id:'rt_agreements',name:'Rental: agreements and expiry',min:1,rt:1,f:'asat'},
 {id:'rt_exits',name:'Rental: exits and deposit settlements',min:1,rt:1,f:'range'},{id:'rt_apps',name:'Rental: applications',min:1,rt:1,f:'asat'}];
function rtRep(id){
  var k=id+'|'+ui.repFrom+'|'+ui.repTo,c=RT.rep[k];
  if(c)return c.d||{cols:['Report'],rows:[[c.e||'Loading…']]};
  RT.rep[k]={};rtPost('report',{id:id,from:ui.repFrom,to:ui.repTo}).then(function(j){RT.rep[k]={d:j};sched()}).catch(function(e){RT.rep[k]={e:e.message};sched()});
  return {cols:['Report'],rows:[['Loading the figures… press the report again in a moment.']]};
}

/* ---------- events ---------- */
document.addEventListener('change',function(ev){var t=ev.target;if(t&&t.id==='rtGroup'){RT.g=t.value;RT.d.chat=null;RT.busy.chat=0;sched()}});
document.addEventListener('submit',function(ev){var f=ev.target;if(!f)return;
  if(f.id==='rtCfg'){ev.preventDefault();rtSaveCfg(f).catch(function(e){toast(e.message)})}
  else if(f.id==='rtChatForm'){ev.preventDefault();var inp=f.querySelector('input[name=text]'),txt=inp.value;rtPost('chat-send',{group:RT.g,text:txt}).then(function(){inp.value='';RT.d.chat=null;RT.busy.chat=0;sched()}).catch(function(e){toast(e.message)})}});
document.addEventListener('click',async function(ev){
  var b=ev.target.closest('[data-act^="rt"]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  try{
    if(a==='rtRunMonth')await rtRunMonth();else if(a==='rtReceive')await rtReceive(id);else if(a==='rtReadings')await rtReadings();else if(a==='rtWalkin')rtWalkin();else if(a==='rtBulk')await rtBulk(b.dataset.v);
    else if(a==='rtAppAct')await rtAppAct(id,b.dataset.w);else if(a==='rtAgrNew')await rtAgrNew(id,b.dataset.unit||'');else if(a==='rtTenant')await rtTenant(id);
    else if(a==='rtEditTen'){var T=await rtPost('tenants'),t=T.tenants.filter(function(x){return x.id===id})[0];rtDlg('Edit tenant',rtTenantForm(t),async function(fd){await rtPost('tenant-save',{id:id,data:rtFd(fd,RT_TN)});rtReset();toast('Saved.')},{wide:true})}
    else if(a==='rtChargeDlg')await rtChargeDlg(id);else if(a==='rtStmtPrint')rtStmtPrint();else if(a==='rtRemind')await rtRemind(id);
    else if(a==='rtNewCode'){var r=await rtPost('tenant-code',{id:id});toast('New portal code: '+r.code);rtTenant(id)}
    else if(a==='rtInvPrint')await rtInvPrint(id);else if(a==='rtInvVoid')rtInvVoid(id);else if(a==='rtRunLate')await rtRunLate();else if(a==='rtRepost')await rtRepost();
    else if(a==='rtUnit')rtUnit(id);else if(a==='rtImport')rtImport();else if(a==='rtAgrView')await rtAgrView(id);else if(a==='rtAgrPrint')rtAgrPrint();else if(a==='rtAgrAct')rtAgrAct(id,b.dataset.w);
    else if(a==='rtExitDlg')await rtExitDlg(id);else if(a==='rtRcPrint')await rtRcPrint(id);else if(a==='rtRcSms')await rtRcSms(id);else if(a==='rtPayVoid')rtPayVoid(id);else if(a==='rtPaste')rtPaste();else if(a==='rtUmMatch')await rtUmMatch(id);
    else if(a==='rtNotice')rtNotice();else if(a==='rtNoticeDel')rtNoticeDel(id);else if(a==='rtGroupNew')rtGroupNew();else if(a==='rtChatRefresh'){RT.d.chat=null;RT.busy.chat=0;sched()}
    else if(a==='rtChatDel'){await rtPost('chat-del',{id:id});RT.d.chat=null;RT.busy.chat=0;sched()}
    else if(a==='rtIns'){var ta=$('#rtMsgText');if(ta){var p=ta.selectionStart||ta.value.length;ta.value=ta.value.slice(0,p)+b.dataset.v+ta.value.slice(p);ta.focus()}}
    else if(a==='rtToken'){await rtPost('token',{});RT.cfg=null;RT.busy={};sched()}
    else if(a==='rtCopy'){try{await navigator.clipboard.writeText(b.dataset.v);toast('Copied.')}catch(e){toast(b.dataset.v)}}
  }catch(e){toast(e.message)}
});
