/* ================= Petrol station ================= */
/* Attendant shifts with pump meter readings and cash-up, prices, tanks with deliveries and dips, credit (fleet) customers, setup and reports.
   The server works out what each shift should bring in from the meters; this page only collects the readings and shows the working. */
/*@@FLCALC@@*/
var FU={cfg:null,d:{},busy:{},rep:{},f:{}};
function flAccess(){return hasMod('fuel')&&!!sess&&(hasRight('fuel')||hasRight('fuelatt'))}
function flMgr(){return !!(FU.cfg&&FU.cfg.me&&FU.cfg.me.mgr)}
function flC(){return (FU.cfg&&FU.cfg.cfg)||{products:[],tanks:[],pumps:[]}}
function flPost(act,body){return fetch('/api/fuel/'+act,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok){var e=new Error((j.error&&j.error.message)||'The station service said no.');e.server=true;throw e}return j})},function(){var e=new Error('No connection.');e.offline=true;throw e})}
function flGet(key,act,body){if(FU.d[key])return FU.d[key];if(!FU.busy[key]){FU.busy[key]=1;flPost(act||key,body).then(function(j){FU.d[key]=j;FU.busy[key]=0;sched()}).catch(function(e){FU.busy[key]=0;FU.d[key]={error:e.message};sched()})}return null}
function flReset(){FU.d={};FU.busy={};FU.rep={};sched()}
function flDlg(t,b,fn,o){return openModal(t,b,fn?async function(fd){try{var r=await fn(fd);if(r!=='keep')closeModal()}catch(e){toast(e.message)}}:null,o)}
var flM=function(n){return acM(n)};
var FL_TABS={shift:'My shift',prices:'Fuel and prices',tanks:'Tanks and deliveries',customers:'Credit customers',shifts:'Shifts and cash-up',setup:'Setup'};
function flProdName(id){var p=flC().products.filter(function(x){return x.id===id})[0];return p?p.name:id}
function flLoad(){return '<div class="card"><p class="sub">Loading…</p></div>'}
function flErr(d){return '<div class="card"><p class="sub">'+esc(d.error)+'</p></div>'}

function vFuel(){
  if(!FU.cfg){if(!FU.busy.cfg){FU.busy.cfg=1;flPost('cfg').then(function(j){FU.cfg=j;sched()}).catch(function(e){FU.busy.cfg=0;toast(e.message)})}return head('Petrol station','Loading…')+flLoad()}
  var tabs=Object.keys(FL_TABS).filter(function(k){return flMgr()||k==='shift'}).map(function(k){return [k,FL_TABS[k]]});
  var tab=ui.tab.fu;if(!tabs.some(function(t){return t[0]===tab}))tab=ui.tab.fu=tabs[0][0];
  var body={shift:flShift,prices:flPrices,tanks:flTanks,customers:flCustomers,shifts:flShifts,setup:flSetup}[tab]();
  return head(flC().name||'Petrol station','Pumps, shifts, tanks, credit customers and cash-up',opsTabs('fu',tabs,tab))+body;
}

/* ---------- my shift ---------- */
function flShift(){
  var s=flGet('mine','shift-view',{}),nz=flGet('nozzles','nozzles');if(!s||!nz)return flLoad();if(s.error)return flErr(s);
  var C=flC();
  if(!C.pumps.length)return mkCard('Not set up yet',flMgr()?'<p class="sub">Add the fuels, tanks and pumps under Setup, then set the prices.</p>':'<p class="sub">The manager has not set up the pumps yet.</p>');
  if(!s.shift){
    var rows=nz.nozzles.map(function(n){return '<tr><td><input type="checkbox" name="n_'+esc(n.id)+'"'+(n.busy?' disabled':'')+' aria-label="Use '+esc(n.name)+'"></td><td><b>'+esc(n.name)+'</b><small>'+esc(flProdName(n.prod))+(n.busy?' · in another open shift':'')+'</small></td><td class="num">'+(n.price?flM(n.price):'not priced')+'</td><td class="num">'+(n.last!=null?n.last:'first use')+'</td><td><input name="r_'+esc(n.id)+'" inputmode="decimal" value="'+(n.last!=null?esc(String(n.last)):'')+'" style="width:9em" aria-label="Opening reading"></td></tr>'}).join('');
    return mkCard('Open your shift','<p class="sub">Tick the nozzles you will serve from and read each meter. The opening reading should match where it was last closed.</p><form id="flOpen">'+tbl(['Use','Nozzle','#Price per litre','#Last closing','Opening reading'],[rows])+(flMgr()?'<label class="f">Reason, if an opening reading differs from the last closing<input name="note" maxlength="160"></label>':'')+'<div class="actions"><button class="btn primary" type="submit">Open shift</button></div></form>');
  }
  var sh=s.shift,cr=s.credits||[],tot=cr.reduce(function(a,c){return a+c.amt},0);
  var nrows=sh.noz.map(function(n){return '<tr><td><b>'+esc(n.name)+'</b></td><td>'+esc(flProdName(n.prod))+'</td><td class="num">'+n.open+'</td><td class="num">'+flM(n.price)+'</td></tr>'}).join('');
  var crows=cr.map(function(c){return '<tr><td>'+esc(c.custName)+'</td><td>'+esc(c.veh)+'</td><td>'+esc(flProdName(c.prod))+'</td><td class="num">'+c.litres+'</td><td class="num">'+flM(c.amt)+'</td><td>'+(flMgr()?mkBtn('flCrVoid','Void',c.id):'')+'</td></tr>'}).join('');
  return '<div class="stats">'+stat('Shift',esc(sh.no),esc(sh.day))+stat('Attendant',esc(sh.attName),'since '+new Date(sh.openAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))+stat('Credit so far','KES '+flM(tot),cr.length+' sale(s)')+'</div>'+
   mkCard('Nozzles in this shift',tbl(['Nozzle','Fuel','#Opening','#Price'],[nrows]))+
   mkCard('Credit and fleet sales',cr.length?tbl(['Customer','Vehicle','Fuel','#Litres','#Amount',''],[crows]):'<p class="sub">None yet. Record a credit sale when a customer takes fuel on account, so the cash adds up at the end.</p>',mkBtn('flCredit','Add credit sale','','primary'))+
   '<div class="card"><div class="actions"><button class="btn primary" data-act="flClose" data-id="'+esc(sh.id)+'">Close shift and cash-up</button></div></div>';
}
async function flOpenShift(f){
  var fd=new FormData(f),ns=[],rd={};(FU.d.nozzles.nozzles||[]).forEach(function(n){if(fd.get('n_'+n.id)){ns.push(n.id);rd[n.id]=fd.get('r_'+n.id)}});
  await flPost('shift-open',{nozzles:ns,readings:rd,note:fd.get('note')});flReset();toast('Shift opened.')
}
async function flCreditDlg(){
  var s=FU.d.mine.shift,c=await flPost('customers',{}),cu=c.customers.filter(function(x){return x.active!==false});if(!cu.length){toast('Add credit customers first (manager).');return}
  var prods=[];s.noz.forEach(function(n){if(prods.indexOf(n.prod)<0)prods.push(n.prod)});
  flDlg('Credit sale','<div class="formgrid"><label class="f">Customer<select name="cust">'+opts(cu,'',function(x){return x.id},function(x){return x.name+' (limit '+flM(x.limit||0)+', owes '+flM(x.bal||0)+')'})+'</select></label><label class="f">Fuel<select name="prod">'+opts(prods,'',null,flProdName)+'</select></label><label class="f">Litres<input name="litres" inputmode="decimal" required></label><label class="f">Vehicle registration<input name="veh" required maxlength="12" style="text-transform:uppercase"></label><label class="f">Coupon or receipt number<input name="ref" maxlength="30"></label></div>',async function(fd){
    var j=await flPost('credit-sale',{shift:s.id,cust:fd.get('cust'),prod:fd.get('prod'),litres:fd.get('litres'),veh:fd.get('veh'),ref:fd.get('ref')});flReset();toast('Recorded: KES '+flM(j.amt)+'.')},{ok:'Record'})
}
function flParseMp(t){return String(t||'').split(/\n/).map(function(l){return l.trim()}).filter(Boolean).map(function(l){var a=l.split(/[,\s]+/);return {ref:a[0],amt:parseFloat(a[1])||0}})}
async function flCloseDlg(id){
  var j=await flPost('shift-view',{id:id}),sh=j.shift,cr=(j.credits||[]).reduce(function(a,c){return a+c.amt},0);if(!sh||sh.status!=='open'){toast('No open shift.');return}FU.cl={sh:sh,credit:Math.round(cr*100)/100};
  var rows=sh.noz.map(function(n){return '<tr><td><b>'+esc(n.name)+'</b><small>opened at '+n.open+' · KES '+flM(n.price)+'/L</small></td><td><input name="c_'+esc(n.id)+'" inputmode="decimal" style="width:9em" required aria-label="Closing reading"></td><td><input name="r_'+esc(n.id)+'" inputmode="decimal" value="0" style="width:6em" aria-label="Litres returned"></td></tr>'}).join('');
  flDlg('Close shift '+sh.no,'<div id="flClose"><p class="sub">Read every meter. Litres returned are test or calibration litres poured back into the tank.</p>'+tbl(['Nozzle','Closing reading','Returned (L)'],[rows])+
   '<div class="formgrid"><label class="f">M-Pesa received: one per line, code then amount<textarea name="mp" rows="4" placeholder="QWE123RTY9 1500"></textarea></label><label class="f">Card total (KES)<input name="card" inputmode="decimal"></label><label class="f">Card slip or batch number<input name="cref" maxlength="30"></label><label class="f">Cash counted (KES)<input name="counted" inputmode="decimal" required></label></div><label class="f">Note (needed if the cash is short or over)<input name="note" maxlength="160"></label><div id="flPrev" class="note"><span>Enter the readings to see the working.</span></div></div>',
   async function(fd){
     var cl={},rt={};sh.noz.forEach(function(n){cl[n.id]=fd.get('c_'+n.id);rt[n.id]=fd.get('r_'+n.id)});
     var r=await flPost('shift-close',{id:sh.id,close:cl,returned:rt,mpesa:flParseMp(fd.get('mp')),card:{amt:fd.get('card'),ref:fd.get('cref')},counted:fd.get('counted'),note:fd.get('note')});flReset();closeModal();flDone(r.shift);return 'keep'},{ok:'Close shift',wide:true})
}
function flPrev(){
  var f=document.querySelector('#flClose'),el=$('#flPrev');if(!f||!el||!FU.cl)return;var form=f.closest('form'),g=function(k){var e=form.querySelector('[name="'+k+'"]');return e?e.value:''},sh=FU.cl.sh,cl={},rt={};
  sh.noz.forEach(function(n){cl[n.id]=g('c_'+n.id);rt[n.id]=g('r_'+n.id)});
  try{var t=FLC.tally(sh.noz,cl,rt,sh.vatRate),mp=flParseMp(g('mp')).reduce(function(a,x){return a+x.amt},0),card=parseFloat(g('card'))||0,exp=FLC.expectedCash(t,FU.cl.credit,mp,card),cnt=parseFloat(g('counted')),dif=isNaN(cnt)?null:Math.round((cnt-exp)*100)/100;
    el.innerHTML='<span>Pumps sold <b>'+t.litres+' L</b> = KES <b>'+flM(t.amt)+'</b>. Credit '+flM(FU.cl.credit)+', M-Pesa '+flM(mp)+', card '+flM(card)+'. Cash that should be handed in: <b>KES '+flM(exp)+'</b>'+(dif==null?'':'. '+(dif===0?'The cash agrees.':'Difference <b style="color:#b00020">'+flM(dif)+'</b>'))+'</span>'}
  catch(e){el.innerHTML='<span>'+esc(e.message)+'</span>'}
}
function flDone(sh){
  FU.z=sh;flDlg('Shift '+sh.no+' closed','<div class="stats">'+stat('Litres sold',String(sh.tot.litres),'')+stat('Pump sales','KES '+flM(sh.tot.amt),'')+stat('Cash difference','KES '+flM(sh.variance),'')+'</div><p class="sub">'+(sh.variance===0?'The cash agrees.':sh.variance<0?'The cash is short.':'The cash is over.')+(sh.posted?' Posted to Accounts.':' '+esc(sh.unposted||''))+'</p>',null,{});
  var f=$('#dlgForm footer');if(f)f.insertAdjacentHTML('afterbegin','<button type="button" class="btn" data-act="flZPrint">Print summary</button>')
}
function flZPrint(){var sh=FU.z;if(!sh)return;var c=sh.collect,rows=[['Attendant',sh.attName],['Date',sh.day],['Litres sold',String(sh.tot.litres)],['Pump sales (incl. VAT)','KES '+flM(sh.tot.amt)],['VAT','KES '+flM(sh.tot.vat)]];
  sh.rows.forEach(function(r){rows.push([r.name+' (meter '+r.open+' to '+r.close+(r.ret?', returned '+r.ret:'')+')',r.net+' L = KES '+flM(r.amt)])});
  rows.push(['Credit sales','KES '+flM(c.credit)],['M-Pesa','KES '+flM(c.mpesa)],['Card','KES '+flM(c.card)],['Cash expected','KES '+flM(sh.expCash)],['Cash counted','KES '+flM(c.cash)],['Difference','KES '+flM(sh.variance)],['Note',sh.note||'']);adPrint(adLetterHtml('Shift cash-up '+sh.no,[],rows))}
function flCrVoid(id){flDlg('Void credit sale','<label class="f">Reason<input name="why" required maxlength="160"></label>',async function(fd){await flPost('credit-void',{id:id,reason:fd.get('why')});flReset();toast('Voided.')},{ok:'Void'})}

/* ---------- prices ---------- */
function flPrices(){
  var C=flC(),d=flGet('hist','deliveries');if(!d)return flLoad();
  var rows=C.products.map(function(p){var m=p.price&&p.cost?Math.round((p.price*100/(100+(p.vat==='S'?C.vatRate:0))-p.cost)*100)/100:'';return '<tr><td><b>'+esc(p.name)+'</b></td><td class="num">'+(p.price?flM(p.price):'not set')+'</td><td class="num">'+(p.cost?flM(p.cost):'')+'</td><td class="num">'+(m===''?'':flM(m))+'</td><td>'+mkBtn('flPrice','Change price',p.id)+'</td></tr>'}).join('');
  var h=(d.prices||[]).slice(0,15).map(function(p){return '<tr><td>'+esc(p.day)+'</td><td>'+esc(p.name)+'</td><td class="num">'+flM(p.from)+'</td><td class="num">'+flM(p.to)+'</td><td>'+esc(p.by)+'</td></tr>'}).join('');
  return mkCard('Fuel prices (per litre, VAT included)',tbl(['Fuel','#Pump price','#Average cost','#Margin per litre (excl. VAT)',''],[rows])+'<p class="sub">A price can change only when no shift is open, so every shift is sold at one price.</p>')+mkCard('Price changes',h?tbl(['Date','Fuel','#From','#To','By'],[h]):'<p class="sub">None yet.</p>')
}
function flPrice(id){var p=flC().products.filter(function(x){return x.id===id})[0];flDlg('Price of '+p.name,'<label class="f">New price per litre, VAT included (KES)<input name="price" inputmode="decimal" required value="'+esc(String(p.price||''))+'"></label><label class="f">Note (for example, EPRA review date)<input name="note" maxlength="100"></label>',async function(fd){await flPost('price-set',{prod:id,price:fd.get('price'),note:fd.get('note')});FU.cfg=null;FU.busy={};FU.d={};toast('Price changed.');sched()},{ok:'Change price'})}

/* ---------- tanks, deliveries, dips ---------- */
function flTanks(){
  var t=flGet('tanks','tanks'),d=flGet('hist','deliveries');if(!t||!d)return flLoad();if(t.error)return flErr(t);
  var rows=t.tanks.map(function(x){var pc=x.cap?Math.round(x.qoh*1000/x.cap)/10:0,low=x.min&&x.qoh<=x.min;return '<tr><td><b>'+esc(x.name)+'</b></td><td>'+esc(flProdName(x.prod))+'</td><td class="num">'+x.cap+'</td><td class="num"'+(low?' style="color:#b00020;font-weight:700"':'')+'>'+x.qoh+'</td><td class="num">'+pc+'%</td><td>'+(x.lastDip?esc(x.lastDip.day)+' · '+x.lastDip.litres+' L ('+(x.lastDip.diff>0?'+':'')+x.lastDip.diff+')':'none')+(low?' · <b>reorder</b>':'')+'</td></tr>'}).join('');
  var dl=(d.deliveries||[]).slice(0,20).map(function(x){return '<tr><td>'+esc(x.day)+'</td><td>'+esc(x.no)+'</td><td>'+esc(x.sup)+'<small>'+esc(x.inv)+'</small></td><td>'+esc(x.tankName)+'</td><td class="num">'+x.noteLitres+'</td><td class="num">'+x.measured+'</td><td class="num"'+(x.transit<0?' style="color:#b00020"':'')+'>'+x.transit+'</td><td class="num">'+flM(x.amt)+'</td></tr>'}).join('');
  var dp=(d.dips||[]).slice(0,15).map(function(x){return '<tr><td>'+esc(x.day)+'</td><td>'+esc(x.tankName)+'</td><td class="num">'+x.litres+'</td><td class="num">'+x.book+'</td><td class="num">'+x.diff+'</td><td>'+(x.adjusted?'Adjusted':'Recorded only')+'</td></tr>'}).join('');
  return mkCard('Tanks',t.tanks.length?tbl(['Tank','Fuel','#Capacity (L)','#Book stock (L)','#Full','Last dip'],[rows]):'<p class="sub">Add tanks under Setup.</p>',mkBtn('flDeliver','Receive a delivery','','primary')+mkBtn('flDip','Record a dip'))+
   mkCard('Deliveries',dl?tbl(['Date','No','Supplier','Tank','#Note (L)','#Measured (L)','#Transit','#Amount'],[dl]):'<p class="sub">No deliveries yet.</p>')+mkCard('Dips',dp?tbl(['Date','Tank','#Dip (L)','#Book (L)','#Difference','Result'],[dp]):'<p class="sub">No dips yet. Dip each tank daily, between shifts, and compare with the book stock.</p>')
}
function flDeliverDlg(){
  var C=flC(),t=FU.d.tanks.tanks;if(!t.length){toast('Add tanks first.');return}
  flDlg('Receive a fuel delivery','<div class="formgrid"><label class="f">Tank<select name="tank">'+opts(t,'',function(x){return x.id},function(x){return x.name+' · '+flProdName(x.prod)+' · book '+x.qoh+' L'})+'</select></label><label class="f">Supplier<input name="sup" required maxlength="60"></label><label class="f">Delivery note or invoice no.<input name="inv" required maxlength="40"></label><label class="f">Vehicle<input name="veh" maxlength="20"></label><label class="f">Date<input type="date" name="day" value="'+todayS()+'"></label><label class="f">Litres on the delivery note<input name="noteLitres" inputmode="decimal" required></label><label class="f">Dip before offloading (L)<input name="dipBefore" inputmode="decimal" required></label><label class="f">Dip after offloading (L)<input name="dipAfter" inputmode="decimal" required></label><label class="f">Cost per litre (KES)<input name="cost" inputmode="decimal" required></label></div><p class="sub">The tank stock rises by the measured litres (dip after minus dip before). Any difference from the delivery note is recorded as a transit loss.</p>',async function(fd){
    var j=await flPost('deliver',{tank:fd.get('tank'),sup:fd.get('sup'),inv:fd.get('inv'),veh:fd.get('veh'),day:fd.get('day'),noteLitres:fd.get('noteLitres'),dipBefore:fd.get('dipBefore'),dipAfter:fd.get('dipAfter'),cost:fd.get('cost')});flReset();toast(j.no+': '+j.measured+' L measured, difference '+j.transit+' L.')},{ok:'Receive',wide:true})
}
function flDipDlg(){var t=FU.d.tanks.tanks;if(!t.length){toast('Add tanks first.');return}
  flDlg('Record a tank dip','<div class="formgrid"><label class="f">Tank<select name="tank">'+opts(t,'',function(x){return x.id},function(x){return x.name+' · book '+x.qoh+' L'})+'</select></label><label class="f">Dip reading (litres)<input name="litres" inputmode="decimal" required></label></div><label class="chk"><input type="checkbox" name="adjust"> Adjust the book stock to this dip (loss or gain goes to Accounts)</label><label class="f">Note (needed when adjusting)<input name="note" maxlength="120"></label>',async function(fd){var j=await flPost('dip',{tank:fd.get('tank'),litres:fd.get('litres'),adjust:!!fd.get('adjust'),note:fd.get('note')});flReset();toast('Dip is '+(j.diff>0?'+':'')+j.diff+' L against the book.')},{ok:'Record'})}

/* ---------- credit customers ---------- */
function flCustomers(){
  var d=flGet('custs','customers');if(!d)return flLoad();if(d.error)return flErr(d);
  var rows=d.customers.map(function(c){return '<tr><td>'+esc(c.no)+'</td><td><b>'+esc(c.name)+'</b><small>'+esc(c.phone||'')+' · '+esc((c.vehicles||[]).join(', '))+(c.active===false?' · off':'')+'</small></td><td class="num">'+flM(c.limit||0)+'</td><td class="num"><b>'+flM(c.bal||0)+'</b></td><td>'+mkBtn('flCustEdit','Edit',c.id)+mkBtn('flCustPay','Payment',c.id)+mkBtn('flStmt','Statement',c.id)+'</td></tr>'}).join('');
  return mkCard('Credit and fleet customers<small>'+d.customers.length+'</small>',d.customers.length?tbl(['No','Customer','#Limit','#Owes',''],[rows]):'<p class="sub">No credit customers yet.</p>',mkBtn('flCustEdit','Add customer','','primary'))
}
function flCustEdit(id){var c=id?FU.d.custs.customers.filter(function(x){return x.id===id})[0]:{};
  flDlg(id?'Edit customer':'New credit customer','<div class="formgrid"><label class="f">Name<input name="name" required maxlength="80" value="'+esc(c.name||'')+'"></label><label class="f">Phone<input name="phone" value="'+esc(c.phone||'')+'"></label><label class="f">Credit limit (KES)<input name="limit" inputmode="decimal" value="'+esc(String(c.limit||0))+'"></label><label class="f">Terms<input name="terms" maxlength="40" value="'+esc(c.terms||'')+'" placeholder="30 days"></label></div><label class="f">Vehicle registrations<small>Separate with commas</small><textarea name="veh" rows="2">'+esc((c.vehicles||[]).join(', '))+'</textarea></label><label class="chk"><input type="checkbox" name="active"'+(c.active===false?'':' checked')+'> Active</label>',async function(fd){await flPost('cust-save',{id:id||undefined,data:{name:fd.get('name'),phone:fd.get('phone'),limit:fd.get('limit'),terms:fd.get('terms'),vehicles:fd.get('veh'),active:!!fd.get('active')}});flReset();toast('Saved.')},{ok:'Save'})}
function flCustPay(id){var c=FU.d.custs.customers.filter(function(x){return x.id===id})[0];flDlg('Payment from '+c.name,'<p class="sub">Owes KES '+flM(c.bal||0)+'.</p><div class="formgrid"><label class="f">Amount (KES)<input name="amt" inputmode="decimal" required></label><label class="f">Paid by<select name="via"><option value="bank">Bank</option><option value="mpesa">M-Pesa</option><option value="cash">Cash</option></select></label><label class="f">Reference<input name="ref" maxlength="40"></label><label class="f">Date<input type="date" name="day" value="'+todayS()+'"></label></div>',async function(fd){var j=await flPost('cust-pay',{cust:id,amt:fd.get('amt'),via:fd.get('via'),ref:fd.get('ref'),day:fd.get('day')});flReset();toast('Receipt '+j.no+' recorded.')},{ok:'Receive'})}
async function flStmt(id){
  var j=await flPost('cust-stmt',{cust:id}),bal=0,rows=j.lines.map(function(l){bal=Math.round((bal+l.dr-l.cr)*100)/100;return [l.day,l.kind,l.desc,l.dr?flM(l.dr):'',l.cr?flM(l.cr):'',flM(bal)]});FU.stmt={c:j.customer,rows:rows};
  flDlg('Statement: '+j.customer.name,(rows.length?tbl(['Date','Kind','Details','#Fuel','#Paid','#Balance'],[rows.map(function(r){return '<tr><td>'+esc(r[0])+'</td><td>'+esc(r[1])+'</td><td>'+esc(r[2])+'</td><td class="num">'+r[3]+'</td><td class="num">'+r[4]+'</td><td class="num">'+r[5]+'</td></tr>'}).join('')]):'<p class="sub">No transactions.</p>')+'<p><b>Balance KES '+flM(j.customer.bal||0)+'</b></p>',null,{wide:true});
  var f=$('#dlgForm footer');if(f)f.insertAdjacentHTML('afterbegin','<button type="button" class="btn" data-act="flStmtPrint">Print statement</button>')
}
function flStmtPrint(){var s=FU.stmt;if(!s)return;adPrint(adLetterHtml('Statement: '+s.c.name,['Date','Kind','Details','Fuel','Paid','Balance'],s.rows.concat([['','','Balance due','','','KES '+flM(s.c.bal||0)]])))}

/* ---------- shifts ---------- */
function flShifts(){
  var d=flGet('shifts','shifts',{from:todayS().slice(0,8)+'01'});if(!d)return flLoad();if(d.error)return flErr(d);
  var un=d.shifts.filter(function(s){return s.status==='closed'&&!s.posted}).length;
  var rows=d.shifts.map(function(s){var c=s.collect;return '<tr><td>'+esc(s.day)+'</td><td>'+esc(s.no)+'</td><td>'+esc(s.attName)+'</td><td class="num">'+(s.tot?s.tot.litres:'')+'</td><td class="num">'+(s.tot?flM(s.tot.amt):'')+'</td><td class="num">'+(s.expCash!=null?flM(s.expCash):'')+'</td><td class="num">'+(c?flM(c.cash):'')+'</td><td class="num"'+(s.variance?' style="color:#b00020"':'')+'>'+(s.variance!=null?flM(s.variance):'')+'</td><td>'+(s.status==='open'?'<b>Open</b> '+mkBtn('flClose','Close',s.id):s.posted?'Posted':esc(s.unposted||'Not posted'))+'</td></tr>'}).join('');
  return mkCard('Shifts this month<small>'+d.shifts.length+'</small>',rows?tbl(['Date','Shift','Attendant','#Litres','#Pump sales','#Cash expected','#Cash counted','#Difference','Accounts'],[rows]):'<p class="sub">No shifts yet.</p>',un?mkBtn('flRepost','Post '+un+' closed shift(s) to Accounts','','primary'):'')
}

/* ---------- setup ---------- */
function flSetup(){
  var C=flC(),fuels=C.products.map(function(p){return [p.id,p.name,p.vat].join(', ')}).join('\n'),tanks=C.tanks.map(function(t){return [t.id,t.name,t.prod,t.cap,t.min||0].join(', ')}).join('\n'),pumps=C.pumps.map(function(p){return p.id+', '+p.name+': '+p.nozzles.map(function(n){return n.id+'/'+n.prod+'/'+n.tank}).join(', ')}).join('\n');
  return mkCard('Station setup','<form id="flCfg"><div class="formgrid"><label class="f">Station name<input name="name" maxlength="80" value="'+esc(C.name||'')+'"></label><label class="f">KRA PIN<input name="kraPin" maxlength="20" value="'+esc(C.kraPin||'')+'"></label><label class="f">VAT number<input name="vatNo" maxlength="20" value="'+esc(C.vatNo||'')+'"></label><label class="f">VAT rate (%)<input name="vatRate" inputmode="decimal" value="'+esc(String(C.vatRate!=null?C.vatRate:16))+'"></label></div>'+
   '<label class="f">Fuels: one per line as <b>code, name, VAT class</b><small>Prices are set under Fuel and prices.</small><textarea name="fuels" rows="4">'+esc(fuels)+'</textarea></label>'+
   '<label class="f">Tanks: one per line as <b>code, name, fuel code, capacity litres, low level litres</b><textarea name="tanks" rows="4" placeholder="t1, Tank 1, pms, 20000, 2000">'+esc(tanks)+'</textarea></label>'+
   '<label class="f">Pumps: one per line as <b>code, name: nozzle code/fuel code/tank code, …</b><textarea name="pumps" rows="5" placeholder="p1, Pump 1: p1a/pms/t1, p1b/ago/t2">'+esc(pumps)+'</textarea></label>'+
   '<div class="actions"><button class="btn primary" type="submit">Save setup</button></div></form><p class="sub">Codes use small letters, numbers and _. A tank or nozzle that has records cannot be removed. Pump prices include VAT. Takings, VAT, cost of fuel and stock losses post to Accounts when the fuel accounts are mapped there. This produces VAT-ready records and does not send invoices to KRA.</p>')
}
async function flSaveCfg(f){
  var fd=new FormData(f),lines=function(k){return String(fd.get(k)||'').split(/\n/).map(function(l){return l.trim()}).filter(Boolean)},sp=function(l){return l.split(',').map(function(x){return x.trim()})};
  var products=lines('fuels').map(function(l){var a=sp(l);return {id:a[0],name:a[1],vat:(a[2]||'S').toUpperCase()}});
  var tanks=lines('tanks').map(function(l){var a=sp(l);return {id:a[0],name:a[1],prod:a[2],cap:a[3],min:a[4]||0}});
  var pumps=lines('pumps').map(function(l){var i=l.indexOf(':');if(i<0)throw new Error('Pump line needs a colon: '+l);var h=sp(l.slice(0,i));return {id:h[0],name:h[1],nozzles:l.slice(i+1).split(',').map(function(x){var p=x.trim().split('/');var fu=products.filter(function(q){return q.id===p[1]})[0];return {id:p[0],name:fu?fu.name:p[1],prod:p[1],tank:p[2]}}).filter(function(n){return n.id})}});
  var old=flC().products;products=products.map(function(p){var o=old.filter(function(x){return x.id===p.id})[0];return Object.assign(p,{price:o?o.price:0})});
  await flPost('cfg-save',{data:{name:fd.get('name'),kraPin:fd.get('kraPin'),vatNo:fd.get('vatNo'),vatRate:fd.get('vatRate'),products:products,tanks:tanks,pumps:pumps}});FU.cfg=null;FU.busy={};FU.d={};toast('Saved.');sched()
}

/* ---------- reports ---------- */
var FL_REPS=[
 {id:'fl_daily',name:'Station: daily litres, sales and gross profit',min:1,fl:1,f:'range'},{id:'fl_product',name:'Station: sales and margin by fuel',min:1,fl:1,f:'range'},{id:'fl_pump',name:'Station: pump meter register',min:1,fl:1,f:'range'},{id:'fl_attendant',name:'Station: attendants and cash differences',min:1,fl:1,f:'range'},
 {id:'fl_shifts',name:'Station: shifts and cash-up',min:1,fl:1,f:'range'},{id:'fl_vat',name:'Station: VAT summary',min:1,fl:1,f:'range'},{id:'fl_tank',name:'Station: tank stock and levels',min:1,fl:1,f:'asat'},{id:'fl_dips',name:'Station: dips and stock differences',min:1,fl:1,f:'range'},
 {id:'fl_deliv',name:'Station: fuel deliveries and transit losses',min:1,fl:1,f:'range'},{id:'fl_credit',name:'Station: credit customers who owe',min:1,fl:1,f:'asat'},{id:'fl_credsales',name:'Station: credit and fleet sales',min:1,fl:1,f:'range'},{id:'fl_prices',name:'Station: price changes',min:1,fl:1,f:'asat'}];
function flRep(id){
  var k=id+'|'+ui.repFrom+'|'+ui.repTo,c=FU.rep[k];
  if(c)return c.d||{cols:['Report'],rows:[[c.e||'Loading…']]};
  FU.rep[k]={};flPost('report',{id:id,from:ui.repFrom,to:ui.repTo}).then(function(j){FU.rep[k]={d:j};sched()}).catch(function(e){FU.rep[k]={e:e.message};sched()});
  return {cols:['Report'],rows:[['Loading the figures… press the report again in a moment.']]};
}

/* ---------- events ---------- */
document.addEventListener('input',function(ev){var t=ev.target;if(t&&t.closest&&t.closest('#dlgForm')&&document.querySelector('#flClose'))flPrev()});
document.addEventListener('submit',function(ev){var f=ev.target;if(!f)return;
  if(f.id==='flOpen'){ev.preventDefault();flOpenShift(f).catch(function(e){toast(e.message)})}
  else if(f.id==='flCfg'){ev.preventDefault();flSaveCfg(f).catch(function(e){toast(e.message)})}});
document.addEventListener('click',async function(ev){
  var b=ev.target.closest('[data-act^="fl"]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  try{
    if(a==='flCredit')await flCreditDlg();else if(a==='flCrVoid')flCrVoid(id);else if(a==='flClose')await flCloseDlg(id);else if(a==='flZPrint')flZPrint();
    else if(a==='flPrice')flPrice(id);else if(a==='flDeliver')flDeliverDlg();else if(a==='flDip')flDipDlg();
    else if(a==='flCustEdit')flCustEdit(id);else if(a==='flCustPay')flCustPay(id);else if(a==='flStmt')await flStmt(id);else if(a==='flStmtPrint')flStmtPrint();
    else if(a==='flRepost'){var r=await flPost('repost',{});flReset();toast(r.posted+' shift(s) posted to Accounts'+(r.left?'; '+r.left+' still cannot be posted. Check the fuel account mapping in Accounts.':'.'))}
  }catch(e){toast(e.message)}
});
