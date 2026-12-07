/* ================= Ticketing and gate ================= */
/* Packages and prices, sales desk, payment approval, numbered receipts, QR vouchers, gate scanner, gift vouchers. */
var TX={cat:null,cart:[],f:{mode:'cash'},lists:{},rep:{},gate:null,gres:null,cam:null,gifts:null,busy:{},sub:0,tf:{}};
var TX_MODE={cash:'Cash',mpesa:'M-Pesa',bank:'Bank transfer or deposit',cheque:'Cheque',card:'Credit or debit card',voucher:'Gift voucher'};
var TX_KIND={entry:'Entry voucher',dinner:'Dinner voucher',transport:'Transport ticket',activity:'Activity voucher',accommodation:'Accommodation voucher',gift:'Gift voucher',other:'Voucher'};
var TX_STATUS={pending:['Awaiting approval','warn'],approved:['Approved','ok'],rejected:['Declined','bad'],void:['Void','bad']};
function txAccess(){return hasMod('tickets')&&!!sess&&(hasRight('tickets')||hasRight('tixfin')||hasRight('tixgate'))}
function txMe(){return (TX.cat&&TX.cat.me)||{sell:false,fin:false,gate:false,admin:false}}
function txPost(act,body){return fetch('/api/tix/'+act,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok)throw new Error((j.error&&j.error.message)||'The ticketing service said no.');return j})})}
var txLoadT=0;
function txLoad(){clearTimeout(txLoadT);txLoadT=setTimeout(function(){txPost('cfg').then(function(j){TX.cat=j;TX.lists={};TX.gifts=null;sched()}).catch(function(e){toast(e.message)})},150)}
function txSubscribe(){if(TX.sub||!txAccess())return;TX.sub=1;db.collection('tix').onSnapshot(function(){txLoad()},function(){txLoad()})}
function txInvalidate(){TX.lists={};TX.gifts=null;txLoad()}
function txList(key,act,body){var L=TX.lists[key];if(L)return L.data||null;TX.lists[key]={data:null};txPost(act,body).then(function(j){TX.lists[key]={data:j};sched()}).catch(function(e){TX.lists[key]={data:{error:e.message,sales:[]}};sched()});return null}
function txCfg(){return (TX.cat&&TX.cat.cfg)||{prefix:'RCT',vat:0,modes:{},gates:['Main gate'],pay:'',foot:''}}
function txItem(id){return (TX.cat.its||[]).filter(function(x){return x.id===id})[0]}
function txPkg(id){return (TX.cat.pks||[]).filter(function(x){return x.id===id})[0]}
function txModes(){var m=txCfg().modes||{};return Object.keys(TX_MODE).filter(function(k){return k!=='voucher'&&(m[k]?m[k].on:true)})}
function txMay(mode,s){var c=txCfg(),m=txMe(),by=(c.modes[mode]||{}).by||(mode==='cash'?'receiver':'finance');if(by==='receiver'?!(m.sell||m.fin):!m.fin)return false;if(mode!=='cash'&&s&&s.by&&sess&&s.by===sess.id&&!m.admin)return false;return true}
function txUrl(kind,val){var u=location.origin+'/ticket/?c='+(window.STK_TENANT||'')+'&'+kind+'='+val;return u.length>100?'STK'+kind.toUpperCase()+':'+val:u}
function txGroup(c){return String(c||'').replace(/(.{4})/g,'$1 ').trim()}
function txPill(s){var p=TX_STATUS[s]||['?','off'];return '<span class="pill '+p[1]+'"><i></i>'+p[0]+'</span>'}
function txBeep(ok){try{var a=new (window.AudioContext||window.webkitAudioContext)(),o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);o.frequency.value=ok?880:220;g.gain.value=.08;o.start();setTimeout(function(){o.stop();a.close()},ok?140:380)}catch(e){}}
function txDlg(t,b,fn,o){return openModal(t,b,fn?async function(fd){try{var r=await fn(fd);if(r!=='keep')closeModal()}catch(e){toast(e.message)}}:null,o)}

/* ---------- the page ---------- */
function vTickets(){
  txSubscribe();
  if(!TX.cat){txLoad();return head('Ticketing and gate','Loading…')+'<div class="card"><p class="sub">Loading the price list…</p></div>'}
  var m=txMe(),tabs=[];
  if(m.sell)tabs.push(['sell','Sell']);
  if(m.sell||m.fin)tabs.push(['appr','Approvals'],['sales','Sales']);
  if(m.gate)tabs.push(['gate','Gate']);
  if(m.sell||m.fin)tabs.push(['cash','Cash-up']);
  if(m.sell||m.fin)tabs.push(['gift','Gift vouchers']);
  if(m.admin)tabs.push(['setup','Prices and settings']);
  var tab=ui.tab.tx;if(!tabs.some(function(t){return t[0]===tab}))tab=tabs[0]&&tabs[0][0];
  if(!tab)return head('Ticketing and gate','')+'<div class="card"><p class="sub">You have no ticketing rights.</p></div>';
  var pend=(TX.lists.pendN||{}).data;
  var body={sell:txSell,appr:txAppr,sales:txSales,gate:txGateTab,cash:txCashTab,gift:txGiftTab,setup:txSetup}[tab]();
  return head('Ticketing and gate','Tickets, packages, payments, receipts, vouchers and the gate',opsTabs('tx',tabs,tab))+body;
}

/* ---------- selling ---------- */
function txLines(){return TX.cart.map(function(c){var p=c.k==='pk'?txPkg(c.id):txItem(c.id);if(!p)return null;var unit=c.k==='pk'?p.price:(p.open?(+c.price||0):p.price);return {c:c,p:p,unit:unit,total:Math.round(unit*c.qty*100)/100}}).filter(Boolean)}
function txCalc(){var L=txLines(),tot=L.reduce(function(a,x){return a+x.total},0),gv=0;if(TX.f.gvInfo&&TX.f.gvInfo.bal>0)gv=Math.min(TX.f.gvInfo.bal,tot);var due=Math.round((tot-gv)*100)/100;return {L:L,tot:Math.round(tot*100)/100,gv:gv,due:due}}
function txSell(){
  var cat=TX.cat,cfg=txCfg(),f=TX.f,c=txCalc(),modes=txModes(),today=todayS();
  if(!f.day||f.day<today)f.day=today;
  var tiles=(cat.pks||[]).filter(function(p){return p.active}).map(function(p){return '<button class="txtile pk" data-act="txAdd" data-k="pk" data-id="'+esc(p.id)+'"><b>'+esc(p.name)+'</b><span>'+esc(p.desc||'Package')+'</span><i>KES '+money(p.price)+'</i></button>'}).concat((cat.its||[]).filter(function(i){return i.active}).map(function(i){return '<button class="txtile" data-act="txAdd" data-k="it" data-id="'+esc(i.id)+'"><b>'+esc(i.name)+'</b><span>'+esc(TX_KIND[i.kind]||'')+'</span><i>'+(i.open?'Enter price':'KES '+money(i.price))+'</i></button>'})).join('');
  var rows=c.L.map(function(x,i){return '<tr><td><b>'+esc(x.p.name)+'</b><small>'+(x.c.k==='pk'?'Package':esc(TX_KIND[x.p.kind]||''))+'</small></td><td class="num"><button class="btn sm" data-act="txQty" data-i="'+i+'" data-d="-1" aria-label="Less">−</button> <b>'+x.c.qty+'</b> <button class="btn sm" data-act="txQty" data-i="'+i+'" data-d="1" aria-label="More">+</button></td><td class="num">'+(x.c.k==='it'&&x.p.open?'<input data-txp="'+i+'" inputmode="decimal" style="width:90px" value="'+esc(x.c.price||'')+'" placeholder="Price" aria-label="Price">':money(x.unit))+'</td><td class="num">'+money(x.total)+'</td><td><button class="btn sm" data-act="txDel" data-i="'+i+'" aria-label="Remove">×</button></td></tr>'}).join('');
  var pay=function(){
    var h='<label class="f">How is the customer paying?<select data-f="mode">'+modes.map(function(k){return '<option value="'+k+'"'+(f.mode===k?' selected':'')+'>'+TX_MODE[k]+'</option>'}).join('')+'</select></label>',inp=function(n,l,ph,x){return '<label class="f">'+l+'<input data-f="'+n+'" value="'+esc(f[n]||'')+'" maxlength="'+(x||40)+'"'+(ph?' placeholder="'+ph+'"':'')+'></label>'};
    if(f.mode==='mpesa')h+=inp('code','M-Pesa transaction code','e.g. QGH7X2K9LM',12)+inp('mphone','Phone it was sent from','',20);
    else if(f.mode==='bank')h+=inp('code','Bank reference or deposit slip no.','',30)+inp('bank','Bank','')+'<label class="f">Date of deposit<input type="date" data-f="date" value="'+esc(f.date||'')+'"></label>';
    else if(f.mode==='cheque')h+=inp('code','Cheque number','',20)+inp('bank','Bank on the cheque','')+'<label class="f">Cheque date<input type="date" data-f="date" value="'+esc(f.date||'')+'"></label>'+inp('drawer','Name on the cheque','',60);
    else if(f.mode==='card')h+=inp('code','Approval code on the slip','',20)+inp('last4','Last 4 digits of the card','',4);
    else h+='<label class="f">Cash received (KES)<input data-f="tendered" inputmode="decimal" value="'+esc(f.tendered||'')+'" placeholder="Amount handed over"></label>';
    return h;
  };
  var canCash=f.mode==='cash'&&txMay('cash');
  var gvBox=cfg.gv===false?'':'<label class="f">Gift voucher (optional)<div class="row2" style="margin:0"><input data-f="gv" value="'+esc(f.gv||'')+'" placeholder="Voucher code" autocapitalize="characters"><button type="button" class="btn" data-act="txGvChk">Check</button></div>'+(f.gvInfo?'<small>'+(f.gvInfo.error?esc(f.gvInfo.error):'Balance KES '+money(f.gvInfo.bal)+(f.gvInfo.holder?' · '+esc(f.gvInfo.holder):''))+'</small>':'')+'</label>';
  return '<div class="txgrid"><div><div class="card"><h2>Choose</h2><div class="txtiles">'+(tiles||'<p class="sub">No items are on sale. An administrator adds them under Prices and settings.</p>')+'</div></div>'+
   '<div class="card"><h2>Basket<small>'+c.L.length+' line(s)</small></h2>'+(c.L.length?tbl(['Item','#Qty','#Price','#Amount',''],[rows]):'<p class="sub">Tap an item or package above.</p>')+'</div></div>'+
   '<div><div class="card"><h2>Customer</h2><div class="formgrid">'+(txMe().sellGates&&txMe().sellGates.length>1?'<label class="f">Gate you are selling at<select data-f="gate">'+txMe().sellGates.map(function(g){return '<option'+((f.gate||txMe().sellGates[0])===g?' selected':'')+'>'+esc(g)+'</option>'}).join('')+'</select></label>':'')+'<label class="f">Full name<input data-f="name" value="'+esc(f.name||'')+'" maxlength="80" autocomplete="off"></label><label class="f">Phone<input data-f="phone" value="'+esc(f.phone||'')+'" maxlength="20" inputmode="tel"></label><label class="f">Email<input data-f="email" value="'+esc(f.email||'')+'" maxlength="80" inputmode="email"></label><label class="f">ID or passport no.<input data-f="idno" value="'+esc(f.idno||'')+'" maxlength="30"></label><label class="f">Group or company<input data-f="org" value="'+esc(f.org||'')+'" maxlength="60"></label><label class="f">Visit date<input type="date" data-f="day" min="'+today+'" value="'+esc(f.day)+'"></label></div></div>'+
   '<div class="card"><h2>Payment</h2>'+gvBox+(c.due>0?pay():'<p class="sub">The gift voucher covers the whole amount.</p>')+
   '<div class="txtot"><div><span>Total</span><b id="txTot">KES '+money(c.tot)+'</b></div><div><span>Gift voucher</span><b id="txGvl">− '+money(c.gv)+'</b></div><div><span>To pay</span><b id="txDue">KES '+money(c.due)+'</b></div><div id="txChgRow"'+(f.mode==='cash'&&c.due>0?'':' hidden')+'><span>Change</span><b id="txChg">KES 0</b></div></div>'+
   '<div class="actions">'+(c.due===0||canCash?'<button class="btn primary" data-act="txSubmit" data-r="1"'+(c.L.length?'':' disabled')+'>'+(c.due===0?'Issue receipt':'Receive cash and issue receipt')+'</button>':'')+(c.due>0?'<button class="btn'+(canCash?'':' primary')+'" data-act="txSubmit" data-r="0"'+(c.L.length?'':' disabled')+'>'+(canCash?'Save, cash not yet received':'Submit for approval')+'</button>':'')+'<button class="btn" data-act="txClear">Clear</button></div>'+
   '<p class="sub">'+(f.mode==='cash'?'Cash is approved by the person who receives it.':'This payment is approved by finance after the money is confirmed. A payment reference is given to the customer now.')+'</p></div></div></div>';
}
function txTotals(){var c=txCalc(),s=function(i,v){var e=$('#'+i);if(e)e.textContent=v};s('txTot','KES '+money(c.tot));s('txGvl','− '+money(c.gv));s('txDue','KES '+money(c.due));var t=+TX.f.tendered||0;s('txChg','KES '+money(Math.max(0,t-c.due)))}
async function txSubmit(receive){
  var f=TX.f,c=txCalc();
  var body={gate:f.gate||(txMe().sellGates||[])[0]||undefined,cust:{name:f.name,phone:f.phone,email:f.email,idno:f.idno,org:f.org},day:f.day,lines:TX.cart.map(function(x){return x.k==='pk'?{pk:x.id,qty:x.qty}:{item:x.id,qty:x.qty,price:x.price}}),mode:c.due>0?f.mode:undefined,ref:{code:f.code,phone:f.mphone,bank:f.bank,date:f.date,drawer:f.drawer,last4:f.last4},receive:!!receive,tendered:f.tendered};
  if(f.gvInfo&&!f.gvInfo.error&&f.gv)body.gv={code:f.gv};
  if(receive&&f.mode==='cash'&&c.due>0){var t=+f.tendered||0;if(t<c.due){toast('Type the cash received. It must be at least KES '+money(c.due)+'.');return}}
  var j=await txPost('create',body);
  TX.cart=[];TX.f={mode:f.mode,day:todayS()};TX.lists={};txLoad();render();
  txSaleDlg(j.sale.id,true);
}

/* ---------- approvals ---------- */
function txAppr(){
  var d=txList('pend','list',{status:'pending'});if(!d)return '<div class="card"><p class="sub">Loading…</p></div>';
  var L=d.sales||[];
  var cards=L.map(function(s){var may=s.mode==='voucher'||txMay(s.mode,s),why=!may?(s.mode!=='cash'&&s.by===(sess&&sess.id)&&!txMe().admin?'You made this sale, so someone else approves it.':(s.mode==='cash'?'Waiting for the cashier who receives the cash.':'Waiting for finance or an administrator.')):'';
    return '<div class="card txpend"><h2>'+esc(s.payref)+'<small>'+esc(s.cust.name)+(s.cust.phone?' · '+esc(s.cust.phone):'')+'</small></h2><p>'+esc(s.lines.map(function(l){return l.qty+' × '+l.name}).join(', '))+'</p><div class="txmeta"><span><b>'+esc(TX_MODE[s.mode]||s.mode)+'</b>'+(s.ref&&s.ref.code?' · '+esc(txRefText(s)):'')+'</span><span>To pay <b>KES '+money(s.due)+'</b>'+(s.gv?' (gift voucher took '+money(s.gv.amt)+')':'')+'</span><span>Sold by '+esc(s.byName)+' · '+esc(dstr(s.at)+' '+hmOf(s.at))+'</span></div><div class="actions">'+(may?'<button class="btn primary" data-act="txApprove" data-id="'+esc(s.id)+'">'+(s.mode==='cash'?'Cash received, approve':'Verified, approve')+'</button>':'')+'<button class="btn" data-act="txReject" data-id="'+esc(s.id)+'">Decline</button><button class="btn" data-act="txOpen" data-id="'+esc(s.id)+'">Details</button></div>'+(why?'<p class="sub">'+why+'</p>':'')+'</div>'}).join('');
  return '<div class="actions"><button class="btn" data-act="txRefresh">Refresh</button></div>'+(cards||'<div class="card"><p class="sub">Nothing is waiting for approval.</p></div>');
}
function txRefText(s){var r=s.ref||{};return s.mode==='mpesa'?'code '+r.code:s.mode==='bank'?'ref '+r.code+(r.bank?' · '+r.bank:''):s.mode==='cheque'?'cheque '+r.code+(r.bank?' · '+r.bank:''):s.mode==='card'?'approval '+r.code+(r.last4?' · card ****'+r.last4:''):''}
function txApproveDlg(id){
  txPost('sale',{id:id}).then(function(j){
    var s=j.sale,ref=s.ref||{},fld=function(n,l,t){return '<label class="f">'+l+'<input name="r_'+n+'"'+(t?' type="'+t+'"':'')+' value="'+esc(ref[n]||'')+'"></label>'};
    var body='<p><b>'+esc(s.cust.name)+'</b> · '+esc(s.payref)+'<br>'+esc(s.lines.map(function(l){return l.qty+' × '+l.name}).join(', '))+'</p><p class="big">To pay: KES '+money(s.due)+'</p>';
    if(s.mode==='cash')body+='<label class="f">Cash received (KES)<input name="tendered" inputmode="decimal" value="'+s.due+'" required></label>';
    else{body+='<p class="sub">Check the payment in the '+(s.mode==='mpesa'?'M-Pesa statement':s.mode==='bank'?'bank statement':s.mode==='cheque'?'bank (cheque cleared)':'card terminal report')+' before approving. Correct the reference if it was typed wrongly.</p>'+fld('code','Reference')+(s.mode==='bank'||s.mode==='cheque'?fld('bank','Bank'):'')+(s.mode==='card'?fld('last4','Last 4 digits'):'')+'<label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="ok" required> I have confirmed that KES '+money(s.due)+' has been received.</label>'}
    txDlg('Approve payment',body,async function(fd){var r={};['code','bank','last4'].forEach(function(k){if(fd.get('r_'+k)!=null)r[k]=fd.get('r_'+k)});var o=await txPost('approve',{id:id,tendered:fd.get('tendered'),ref:r});txInvalidate();render();setTimeout(function(){txSaleDlg(o.sale.id,true)},50)},{ok:'Approve and issue receipt'});
  }).catch(function(e){toast(e.message)});
}
function txRejectDlg(id){txDlg('Decline this payment','<label class="f">Reason<small>Kept on the record</small><input name="reason" required maxlength="200" placeholder="e.g. Not in the M-Pesa statement"></label>',async function(fd){await txPost('reject',{id:id,reason:fd.get('reason')});txInvalidate();toast('Declined.');render()},{ok:'Decline'})}

/* ---------- sales list and one sale ---------- */
function txSales(){
  var F=TX.tf;if(!F.from){F.from=todayS();F.to=todayS()}
  var key='sales|'+[F.from,F.to,F.status||'',F.mode||'',F.q||''].join('|'),d=txList(key,'list',{from:F.from,to:F.to,status:F.status,mode:F.mode,q:F.q}),st=txList('stats','stats',{});
  var rows=((d&&d.sales)||[]).map(function(s){return '<tr><td><b>'+esc(s.rcno||s.payref)+'</b><small>'+esc(s.rcno?s.payref:'no receipt yet')+'</small></td><td>'+esc(s.day)+'</td><td>'+esc(s.cust.name)+'<small>'+esc(s.cust.phone||'')+'</small></td><td>'+esc(s.lines.map(function(l){return l.qty+' × '+l.name}).join(', '))+'</td><td>'+esc(TX_MODE[s.mode]||s.mode)+(s.gv?'<small>+ gift voucher</small>':'')+'</td><td class="num">'+money(s.total)+'</td><td>'+txPill(s.status)+'</td><td style="text-align:right"><button class="btn sm" data-act="txOpen" data-id="'+esc(s.id)+'">Open</button></td></tr>'}).join('');
  return (st?'<div class="stats"><div class="stat"><b>'+st.count+'</b><span>Receipts today</span></div><div class="stat"><b>KES '+money(st.amount)+'</b><span>Sold today</span></div><div class="stat"><b>'+st.pending+'</b><span>Awaiting approval</span></div></div>':'')+
   '<div class="card"><h2>Sales and receipts<small>'+((d&&d.sales)||[]).length+(d&&d.more?'+':'')+'</small></h2><div class="filters"><input type="date" data-tf="from" value="'+esc(F.from)+'" aria-label="From"><input type="date" data-tf="to" value="'+esc(F.to)+'" aria-label="To"><select data-tf="status" aria-label="Status"><option value="">Any status</option>'+Object.keys(TX_STATUS).map(function(k){return '<option value="'+k+'"'+(F.status===k?' selected':'')+'>'+TX_STATUS[k][0]+'</option>'}).join('')+'</select><select data-tf="mode" aria-label="Payment"><option value="">Any payment</option>'+Object.keys(TX_MODE).map(function(k){return '<option value="'+k+'"'+(F.mode===k?' selected':'')+'>'+TX_MODE[k]+'</option>'}).join('')+'</select><input data-tf="q" type="search" placeholder="Receipt no, name, phone, code" value="'+esc(F.q||'')+'" aria-label="Search"></div>'+
   (d?(rows?tbl(['Receipt','Visit','Client','Bought','Payment','#Amount','Status',''],[rows]):'<p class="sub">'+(d.error?esc(d.error):'No sales match.')+'</p>'):'<p class="sub">Loading…</p>')+'</div>';
}
function txSaleDlg(id,fresh){
  txPost('sale',{id:id}).then(function(j){
    var s=j.sale,m=txMe(),T=j.tix||[];
    var tk=T.map(function(t){return '<tr><td>'+esc(t.item)+'<small>'+esc(txGroup(t.code))+'</small></td><td>'+esc(t.from===t.to?t.from:t.from+' to '+t.to)+'</td><td class="num">'+t.used+'/'+t.uses+'</td><td>'+(t.status==='valid'?'<span class="pill ok"><i></i>Valid</span>':'<span class="pill bad"><i></i>Cancelled</span>')+'</td><td>'+(m.fin&&t.status==='valid'&&s.status==='approved'?'<button class="btn sm" data-act="txVoidTk" data-code="'+esc(t.code)+'" data-id="'+esc(s.id)+'">Cancel</button>':'')+'</td></tr>'}).join('');
    var body=(fresh&&s.status==='approved'?'<div class="note ok"><span>Payment approved. Receipt <b>'+esc(s.rcno)+'</b> issued'+(s.change>0?'. Give change KES '+money(s.change):'')+'.</span></div>':'')+(fresh&&s.status==='pending'?'<div class="note"><span>Saved. Give the customer this payment reference: <b>'+esc(s.payref)+'</b>. The receipt is issued once the payment is approved.</span></div>':'')+
     '<div class="txmeta"><span><b>'+esc(s.cust.name)+'</b>'+(s.cust.phone?' · '+esc(s.cust.phone):'')+(s.cust.email?' · '+esc(s.cust.email):'')+(s.cust.idno?' · ID '+esc(s.cust.idno):'')+'</span><span>'+txPill(s.status)+' · '+(s.rcno?'Receipt <b>'+esc(s.rcno)+'</b>':'Payment ref <b>'+esc(s.payref)+'</b>')+'</span><span>Visit '+esc(s.day)+' · sold by '+esc(s.byName)+(s.rcbyName?' · approved by '+esc(s.rcbyName):'')+'</span><span>'+esc(TX_MODE[s.mode]||s.mode)+(s.ref&&s.ref.code?' · '+esc(txRefText(s)):'')+(s.gv?' · gift voucher KES '+money(s.gv.amt):'')+'</span>'+(s.reason?'<span>Reason: '+esc(s.reason)+'</span>':'')+'</div>'+
     tbl(['What','#Qty','#Price','#Amount'],[s.lines.map(function(l){return '<tr><td>'+esc(l.name)+'</td><td class="num">'+l.qty+'</td><td class="num">'+money(l.unit)+'</td><td class="num">'+money(l.total)+'</td></tr>'}).join('')+'<tr><td colspan="3"><b>Total</b></td><td class="num"><b>'+money(s.total)+'</b></td></tr>'])+
     (T.length?'<h3>Vouchers</h3>'+tbl(['Voucher','Valid','#Used','Status',''],[tk]):'')+
     (j.gvs&&j.gvs.length?'<h3>Gift vouchers made</h3><p>'+j.gvs.map(function(g){return '<b>'+esc(g.code)+'</b> KES '+money(g.amt)}).join(' · ')+'</p>':'');
    var act='';
    if(s.status==='approved'||s.status==='void')act+='<button type="button" class="btn left" data-act="txPrRc" data-id="'+esc(s.id)+'">Print receipt</button>';
    if(s.status==='approved'&&T.length)act+='<button type="button" class="btn left" data-act="txPrVc" data-id="'+esc(s.id)+'">Print vouchers</button>';
    if(s.status==='pending')act+='<button type="button" class="btn left" data-act="txPrSlip" data-id="'+esc(s.id)+'">Print payment slip</button>'+((s.mode==='voucher'||txMay(s.mode,s))?'<button type="button" class="btn left" data-act="txApprove" data-id="'+esc(s.id)+'">Approve</button>':'')+'<button type="button" class="btn left" data-act="txReject" data-id="'+esc(s.id)+'">Decline</button>';
    if(s.status==='approved'&&m.fin)act+='<button type="button" class="btn warn left" data-act="txVoid" data-id="'+esc(s.id)+'">Void receipt</button>';
    txDlg('Sale '+(s.rcno||s.payref),body,null,{extra:act,wide:true});
  }).catch(function(e){toast(e.message)});
}

/* ---------- printing ---------- */
function txPrint(html){$('#printsheet').innerHTML='<div class="txsheet">'+html+'</div>';closeModal();try{window.print()}catch(e){toast('Printing is not available in this view.')}setTimeout(function(){$('#printsheet').innerHTML=''},2500)}
function txHead(title,sub){return '<div class="txh">'+logoTag('idlogo')+'<div><b>'+esc(S.cfg.org||'')+'</b><span>'+esc(sub||'')+'</span></div><h1>'+esc(title)+'</h1></div>'}
function txPayLines(s){
  var r=[];if(s.gv)r.push(['Gift voucher','…'+String(s.gv.code).slice(-4)+' · KES '+money(s.gv.amt)]);
  if(s.mode&&s.mode!=='voucher'){r.push(['Paid by',(TX_MODE[s.mode]||s.mode)+' · KES '+money(s.due)]);if(s.ref&&s.ref.code)r.push(['Reference',txRefText(s).replace(/^[a-z ]+ /i,'')]);if(s.mode==='cash'&&s.tendered)r.push(['Cash received','KES '+money(s.tendered)+(s.change?' · change KES '+money(s.change):'')])}
  r.push(['Payment ref',s.payref]);return r;
}
function txReceiptHtml(s,copy){
  var cfg=txCfg(),vat=cfg.vat?Math.round(s.total*cfg.vat/(100+cfg.vat)*100)/100:0;
  return '<div class="txr">'+(s.status==='void'?'<div class="txwm">VOID</div>':'')+txHead('OFFICIAL RECEIPT',copy?'Duplicate copy':'')+'<div class="txb"><div class="txl"><div class="txno">No. '+esc(s.rcno)+'</div><div class="txd">'+esc(dstr(s.rcat)+' '+hmOf(s.rcat))+'</div>'+
   '<div class="txc"><span>Received from</span><b>'+esc(s.cust.name)+'</b>'+(s.cust.org?'<div>'+esc(s.cust.org)+'</div>':'')+(s.cust.phone?'<div>Tel '+esc(s.cust.phone)+'</div>':'')+(s.cust.email?'<div>'+esc(s.cust.email)+'</div>':'')+(s.cust.idno?'<div>ID/Passport '+esc(s.cust.idno)+'</div>':'')+'</div>'+
   '<table><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount (KES)</th></tr></thead><tbody>'+s.lines.map(function(l){return '<tr><td>'+esc(l.name)+(l.pk?'<small>'+l.parts.map(function(p){return esc(p.name)}).join(' + ')+'</small>':'')+'</td><td class="n">'+l.qty+'</td><td class="n">'+money(l.unit)+'</td><td class="n">'+money(l.total)+'</td></tr>'}).join('')+'<tr class="tot"><td colspan="3">TOTAL</td><td class="n">'+money(s.total)+'</td></tr></tbody></table>'+(vat?'<div class="txs">Includes VAT at '+cfg.vat+'%: KES '+money(vat)+'</div>':'')+
   '<div class="txp">'+txPayLines(s).map(function(x){return '<div><span>'+esc(x[0])+'</span>'+esc(x[1])+'</div>'}).join('')+'<div><span>Visit date</span>'+esc(s.day)+'</div><div><span>Received by</span>'+esc(s.rcbyName||'')+'</div></div></div>'+
   '<div class="txq">'+QR.svg(txUrl('r',s.rtok),120)+'<small>Scan to check this receipt is genuine</small></div></div>'+(cfg.foot?'<div class="txs">'+esc(cfg.foot)+'</div>':'')+'<div class="txf">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</div></div>';
}
function txVoucherHtml(t,s){
  return '<div class="txv">'+(t.status!=='valid'||s.status!=='approved'?'<div class="txwm">VOID</div>':'')+'<div class="txvh">'+logoTag('idlogo')+'<div><b>'+esc(S.cfg.org||'')+'</b><span>'+esc((TX_KIND[t.kind]||'Voucher').toUpperCase())+'</span></div></div><div class="txvb"><div class="txvi"><div class="txvn">'+esc(t.item)+'</div><div class="txvl"><span>Issued to</span>'+esc(s.cust.name)+(s.cust.phone?' · '+esc(s.cust.phone):'')+'</div><div class="txvl"><span>Valid</span>'+esc(t.from===t.to?t.from:t.from+' to '+t.to)+' · admits '+t.uses+' time'+(t.uses>1?'s':'')+'</div><div class="txvl"><span>Receipt</span>'+esc(t.rcno)+' · paid by '+esc(TX_MODE[s.mode]||s.mode)+(s.gv?' + gift voucher':'')+'</div><div class="txvl"><span>Payment ref</span>'+esc(s.payref)+'</div></div><div class="txq">'+QR.svg(txUrl('t',t.code),104)+'<small>'+esc(txGroup(t.code))+'</small></div></div><div class="txf">'+esc(DEVLINE)+'</div></div>';
}
function txSlipHtml(s){
  var cfg=txCfg();
  return '<div class="txr">'+txHead('PAYMENT SLIP','Not a receipt')+'<div class="txb"><div class="txl"><div class="txno">Pay ref '+esc(s.payref)+'</div><div class="txd">'+esc(dstr(s.at)+' '+hmOf(s.at))+'</div><div class="txc"><span>Customer</span><b>'+esc(s.cust.name)+'</b>'+(s.cust.phone?'<div>Tel '+esc(s.cust.phone)+'</div>':'')+'</div><table><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Amount (KES)</th></tr></thead><tbody>'+s.lines.map(function(l){return '<tr><td>'+esc(l.name)+'</td><td class="n">'+l.qty+'</td><td class="n">'+money(l.total)+'</td></tr>'}).join('')+'<tr class="tot"><td colspan="2">TO PAY</td><td class="n">'+money(s.due)+'</td></tr></tbody></table><div class="txp"><div><span>Pay by</span>'+esc(TX_MODE[s.mode]||s.mode)+'</div><div><span>Quote</span>'+esc(s.payref)+' when you pay</div></div>'+(cfg.pay?'<div class="txs" style="white-space:pre-line">'+esc(cfg.pay)+'</div>':'')+'</div></div><div class="txs">Your receipt and entry vouchers are issued after the payment is confirmed.</div><div class="txf">'+esc(DEVLINE)+'</div></div>';
}
function txGiftHtml(g){return '<div class="txv"><div class="txvh">'+logoTag('idlogo')+'<div><b>'+esc(S.cfg.org||'')+'</b><span>GIFT VOUCHER</span></div></div><div class="txvb"><div class="txvi"><div class="txvn">KES '+money(g.amt)+'</div>'+(g.holder?'<div class="txvl"><span>For</span>'+esc(g.holder)+'</div>':'')+'<div class="txvl"><span>Code</span><b>'+esc(txGroup(g.code))+'</b></div>'+(g.exp?'<div class="txvl"><span>Valid until</span>'+esc(g.exp)+'</div>':'')+'<div class="txvl">Give this code at the sales desk to pay.</div></div><div class="txq">'+QR.svg('STKG:'+g.code,104)+'</div></div><div class="txf">'+esc(DEVLINE)+'</div></div>'}

/* ---------- gate ---------- */
function txGateTab(){
  var cfg=txCfg(),g=TX.gate,r=TX.gres;
  if(!g&&!TX.busy.gate){TX.busy.gate=1;txPost('gate').then(function(j){TX.gate=j;TX.busy.gate=0;sched()}).catch(function(e){TX.busy.gate=0;toast(e.message)})}
  var res=r?'<div class="txres '+(r.res==='ok'||r.res==='valid'?'ok':r.res==='used'||r.res==='notyet'?'warn':'bad')+'"><h2>'+(r.res==='ok'?'ADMIT':r.res==='valid'?'VALID':r.res==='used'?'ALREADY USED':r.res==='notyet'?'NOT YET VALID':r.res==='expired'?'EXPIRED':r.res==='void'?'CANCELLED':'NOT VALID')+'</h2><p>'+esc(r.msg||'')+'</p>'+(r.holder?'<p><b>'+esc(r.item)+'</b><br>'+esc(r.holder)+'<br>Valid '+esc(r.from===r.to?r.from:r.from+' to '+r.to)+' · used '+r.used+' of '+r.uses+(r.res==='used'&&r.last?'<br>Last used '+esc(dstr(r.last)+' '+hmOf(r.last)):'')+'</p>':'')+'</div>':'';
  var recent=((g&&g.recent)||[]).map(function(x){return '<tr><td>'+esc(hmOf(x.at))+'</td><td>'+esc(x.item||x.code)+'<small>'+esc(x.holder||'')+'</small></td><td>'+esc(x.gate)+'</td><td>'+(x.res==='ok'?'<span class="pill ok"><i></i>Admitted</span>':'<span class="pill bad"><i></i>'+esc(x.res)+'</span>')+'</td></tr>'}).join('');
  var out='<div class="card"><h2>Gate scanner<small>'+(g?g.admitted+' admitted today · '+g.refused+' refused':'')+'</small></h2><div class="filters"><select data-tg="gate" aria-label="Gate">'+opts(txMe().scanGates&&txMe().scanGates.length?txMe().scanGates:(cfg.gates||['Main gate']),TX.tf.gate||'')+'</select><label class="f" style="flex-direction:row;gap:8px;align-items:center;margin:0"><input type="checkbox" data-tg="peek"'+(TX.tf.peek?' checked':'')+'> Check only, do not use up the voucher</label><button class="btn" data-act="txCam">'+(TX.cam?'Stop camera':'Scan with camera')+'</button></div>'+
   '<form id="txScanForm" class="row2" style="align-items:end"><label class="f">Type or scan a voucher code<input id="txCode" autocomplete="off" autocapitalize="characters" placeholder="Scan here, then press Enter" autofocus></label><button class="btn primary" type="submit">Check voucher</button></form>'+
   (TX.cam?'<video id="txVideo" class="kfacev" playsinline muted style="max-width:320px;margin:8px auto;display:block"></video>':'')+res+'</div>'+
   '<div class="card"><h2>Check a receipt</h2><form id="txChkForm" class="row2" style="align-items:end"><label class="f">Receipt number or code<input id="txChk" autocomplete="off" placeholder="e.g. RCT-2026-000123"></label><button class="btn" type="submit">Validate</button></form><div id="txChkOut"></div></div>'+
   '<div class="card"><h2>Latest scans</h2>'+(recent?tbl(['Time','Voucher','Gate','Result'],[recent]):'<p class="sub">No scans yet today.</p>')+'</div>';
  setTimeout(txAttachCam,0);
  return out;
}
function txAttachCam(){var v=$('#txVideo');if(TX.cam&&v&&v.srcObject!==TX.cam.stream){v.srcObject=TX.cam.stream;v.play().catch(function(){})}}
async function txScan(val,fromCam){
  val=String(val||'').trim();if(!val)return;
  if(fromCam){var n=Date.now();if(TX.last&&TX.last.v===val&&n-TX.last.t<4000)return;TX.last={v:val,t:n}}
  try{var r=await txPost('scan',{code:val,gate:TX.tf.gate,peek:!!TX.tf.peek});TX.gres=r;txBeep(r.res==='ok'||r.res==='valid')}catch(e){TX.gres={res:'unknown',msg:e.message};txBeep(false)}
  var ai=document.activeElement;if(ai&&ai.blur)ai.blur();TX.gate=null;render();setTimeout(function(){var i=$('#txCode');if(i){i.value='';i.focus()}},50);
}
async function txCamStart(){
  if(TX.cam)return;
  try{
    var st=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false}),det=null;
    if('BarcodeDetector' in window)det=new BarcodeDetector({formats:['qr_code']});
    else if(!window.jsQR)await new Promise(function(ok,no){var s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js';s.onload=ok;s.onerror=no;document.head.appendChild(s)});
    var cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
    TX.cam={stream:st,loop:setInterval(async function(){
      var vv=$('#txVideo');if(!vv||!vv.videoWidth||TX.camBusy)return;var val='';TX.camBusy=1;
      try{if(det){var f=await det.detect(vv);if(f.length)val=f[0].rawValue}else if(window.jsQR){cv.width=vv.videoWidth;cv.height=vv.videoHeight;cx.drawImage(vv,0,0);var im=cx.getImageData(0,0,cv.width,cv.height),q=window.jsQR(im.data,cv.width,cv.height);if(q)val=q.data}}catch(e){}
      TX.camBusy=0;if(val)txScan(val,true);
    },350)};render();
  }catch(e){TX.cam=null;toast('The camera could not be started. Allow camera access, or type the code.');render()}
}
function txCamStop(){if(TX.cam){clearInterval(TX.cam.loop);TX.cam.stream.getTracks().forEach(function(t){t.stop()});TX.cam=null}render()}
async function txValidate(q){
  var o=$('#txChkOut');if(!o)return;o.innerHTML='<p class="sub">Checking…</p>';
  try{var r=await txPost('check',{q:q}),h='';
    if(r.kind==='receipt'){var s=r.sale;h='<div class="txres '+(s.status==='approved'?'ok':'bad')+'"><h2>'+(s.status==='approved'?'GENUINE RECEIPT':'RECEIPT '+(s.status==='void'?'VOID':s.status.toUpperCase()))+'</h2><p><b>'+esc(s.rcno||s.payref)+'</b> · KES '+money(s.total)+' · '+esc(TX_MODE[s.mode]||s.mode)+'<br>'+esc(s.cust.name)+' · visit '+esc(s.day)+(s.reason?'<br>Reason: '+esc(s.reason):'')+'</p></div>'}
    else if(r.kind==='ticket'){var t=r.ticket;h='<div class="txres '+(t.status==='valid'&&r.sale&&r.sale.status==='approved'?'ok':'bad')+'"><h2>VOUCHER '+(t.status==='valid'&&r.sale&&r.sale.status==='approved'?'VALID':'CANCELLED')+'</h2><p><b>'+esc(t.item)+'</b><br>'+esc(t.holder)+' · '+esc(t.from)+(t.to!==t.from?' to '+esc(t.to):'')+' · used '+t.used+'/'+t.uses+'</p></div>'}
    else if(r.kind==='gift'){var g=r.gift;h='<div class="txres '+(g.status==='valid'?'ok':'bad')+'"><h2>GIFT VOUCHER '+(g.status==='valid'?'VALID':'CANCELLED')+'</h2><p>Balance KES '+money(g.bal)+' of '+money(g.amt)+(g.holder?' · '+esc(g.holder):'')+(g.exp?' · expires '+esc(g.exp):'')+'</p></div>'}
    else h='<div class="txres bad"><h2>NOT FOUND</h2><p>No receipt or voucher matches that number. Treat it as not genuine.</p></div>';
    o.innerHTML=h}catch(e){o.innerHTML='<p class="sub">'+esc(e.message)+'</p>'}
}

/* ---------- gift vouchers ---------- */
function txGiftTab(){
  var m=txMe(),chk='<div class="card"><h2>Check a gift voucher</h2><form id="txGvForm" class="row2" style="align-items:end"><label class="f">Voucher code<input id="txGvC" autocomplete="off" autocapitalize="characters"></label><button class="btn" type="submit">Check balance</button></form><div id="txGvOut"></div></div>';
  if(!m.fin)return chk;
  var d=txList('gifts','gv-list',{});
  var rows=((d&&d.gifts)||[]).map(function(g){return '<tr><td><b>'+esc(txGroup(g.code))+'</b><small>'+esc(g.holder||'')+(g.sale?' · sold':'')+'</small></td><td class="num">'+money(g.amt)+'</td><td class="num">'+money(g.bal)+'</td><td>'+esc(g.exp||'')+'</td><td>'+(g.status==='valid'?'<span class="pill ok"><i></i>Valid</span>':'<span class="pill bad"><i></i>Cancelled</span>')+'</td><td style="text-align:right"><button class="btn sm" data-act="txGvPrint" data-code="'+esc(g.code)+'">Print</button>'+(g.status==='valid'?'<button class="btn sm" data-act="txGvVoid" data-code="'+esc(g.code)+'">Cancel</button>':'')+'</td></tr>'}).join('');
  return '<div class="actions"><button class="btn primary" data-act="txGvNew">Issue gift voucher</button></div>'+chk+'<div class="card"><h2>Gift voucher register</h2>'+(d?(rows?tbl(['Code','#Value','#Balance','Expires','Status',''],[rows]):'<p class="sub">None yet.</p>'):'<p class="sub">Loading…</p>')+'</div>';
}

/* ---------- prices and settings (administrators) ---------- */
function txSetup(){
  var cat=TX.cat,cfg=txCfg();
  var ir=(cat.its||[]).slice().sort(function(a,b){return String(a.name).localeCompare(b.name)}).map(function(i){return '<tr><td><b>'+esc(i.name)+'</b><small>'+esc(TX_KIND[i.kind]||'')+(i.note?' · '+esc(i.note):'')+'</small></td><td class="num">'+(i.open?'Entered at sale'+(i.min?' (min '+money(i.min)+')':''):money(i.price))+'</td><td>'+i.days+' day'+(i.days>1?'s':'')+' · '+i.uses+' use'+(i.uses>1?'s':'')+'</td><td>'+(i.active?'<span class="pill ok"><i></i>On sale</span>':'<span class="pill off"><i></i>Off</span>')+'</td><td style="text-align:right"><button class="btn sm" data-act="txItem" data-id="'+esc(i.id)+'">Edit</button></td></tr>'}).join('');
  var pr=(cat.pks||[]).slice().sort(function(a,b){return String(a.name).localeCompare(b.name)}).map(function(p){return '<tr><td><b>'+esc(p.name)+'</b><small>'+esc(p.desc||'')+'</small></td><td>'+esc(p.lines.map(function(l){var it=txItem(l.item);return l.qty+' × '+(it?it.name:'(removed)')}).join(', '))+'</td><td class="num">'+money(p.price)+'</td><td>'+(p.active?'<span class="pill ok"><i></i>On sale</span>':'<span class="pill off"><i></i>Off</span>')+'</td><td style="text-align:right"><button class="btn sm" data-act="txPkg" data-id="'+esc(p.id)+'">Edit</button></td></tr>'}).join('');
  var mr=Object.keys(TX_MODE).filter(function(k){return k!=='voucher'}).map(function(k){var x=(cfg.modes||{})[k]||{};return TX_MODE[k]+': '+(x.on===false?'off':(x.by==='receiver'?'approved by the receiver':'approved by finance'))}).join(' · ');
  return '<div class="card"><h2>Items<small>'+(cat.its||[]).length+'</small></h2><div class="actions"><button class="btn primary" data-act="txItem">Add item</button></div>'+(ir?tbl(['Item','#Price (KES)','Valid for',' ',''],[ir]):'<p class="sub">Add the things you sell: entry, dinner, transport and so on. Then group them into packages if you wish.</p>')+'<p class="sub">Only administrators change prices. An item can have a fixed price or a price typed at the sales desk.</p></div>'+
   '<div class="card"><h2>Packages<small>'+(cat.pks||[]).length+'</small></h2><div class="actions"><button class="btn primary" data-act="txPkg"'+((cat.its||[]).length?'':' disabled')+'>Add package</button></div>'+(pr?tbl(['Package','Contains','#Price (KES)',' ',''],[pr]):'<p class="sub">A package is a ready-made bundle, for example Day entry plus dinner.</p>')+'</div>'+
   '<div class="card"><h2>Settings</h2><p>Receipt prefix <b>'+esc(cfg.prefix)+'</b> · VAT '+(cfg.vat?cfg.vat+'% included in prices':'not shown')+' · Gates: '+esc((cfg.gates||[]).join(', '))+' · Gift vouchers '+(cfg.gv===false?'off':'on')+'</p><p class="sub">'+esc(mr)+'</p><div class="actions"><button class="btn primary" data-act="txCfg">Change settings</button><button class="btn" data-act="txAssign">Gate cashiers and scanners</button></div>'+txAssignSummary()+'</div>';
}
function txItemDlg(id){
  var i=id?txItem(id):null;i=i||{};
  txDlg(id?'Edit item':'Add item','<div class="formgrid"><label class="f">Name<input name="name" required maxlength="60" value="'+esc(i.name||'')+'"></label><label class="f">Kind<select name="kind">'+opts(Object.keys(TX_KIND),i.kind||'entry',null,function(k){return TX_KIND[k]})+'</select></label><label class="f">Price (KES)<input name="price" inputmode="decimal" value="'+esc(i.price==null?'':i.price)+'"></label><label class="f">Valid for (days)<small>From the visit date</small><input name="days" type="number" min="1" max="366" value="'+(i.days||1)+'"></label><label class="f">Admits how many times<input name="uses" type="number" min="1" max="50" value="'+(i.uses||1)+'"></label><label class="f">Note<input name="note" maxlength="120" value="'+esc(i.note||'')+'"></label></div>'+
   '<label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="open"'+(i.open?' checked':'')+'> The seller types the price at the sales desk</label><label class="f">Lowest price allowed when typed (KES)<input name="min" inputmode="decimal" value="'+esc(i.min||'')+'"></label><label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="active"'+(i.active===false?'':' checked')+'> On sale</label>'+(id?'<div class="actions"><button type="button" class="btn warn" data-act="txCatDel" data-id="'+esc(id)+'">Delete item</button></div>':''),
   async function(fd){await txPost('item-save',{id:id,data:{name:fd.get('name'),kind:fd.get('kind'),price:fd.get('price')||0,days:fd.get('days'),uses:fd.get('uses'),note:fd.get('note'),open:!!fd.get('open'),min:fd.get('min')||0,active:!!fd.get('active')}});txInvalidate();toast('Saved.')},{ok:'Save'});
}
function txPkgDlg(id){
  var p=id?txPkg(id):null;p=p||{lines:[]};var its=(TX.cat.its||[]),row=function(n,l){return '<div class="row2"><label class="f">Item '+(n+1)+'<select name="i'+n+'"><option value="">None</option>'+opts(its,l?l.item:'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Quantity<input name="q'+n+'" type="number" min="1" max="50" value="'+(l?l.qty:1)+'"></label></div>'};
  txDlg(id?'Edit package':'Add package','<div class="formgrid"><label class="f">Package name<input name="name" required maxlength="60" value="'+esc(p.name||'')+'"></label><label class="f">Package price (KES)<small>Leave blank to add up the items</small><input name="price" inputmode="decimal" value="'+esc(p.price==null?'':p.price)+'"></label></div><label class="f">Description<input name="desc" maxlength="160" value="'+esc(p.desc||'')+'"></label>'+[0,1,2,3,4,5].map(function(n){return row(n,p.lines[n])}).join('')+'<label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="active"'+(p.active===false?'':' checked')+'> On sale</label>'+(id?'<div class="actions"><button type="button" class="btn warn" data-act="txCatDel" data-id="'+esc(id)+'">Delete package</button></div>':''),
   async function(fd){var lines=[];for(var n=0;n<6;n++)if(fd.get('i'+n))lines.push({item:fd.get('i'+n),qty:fd.get('q'+n)});await txPost('pkg-save',{id:id,data:{name:fd.get('name'),desc:fd.get('desc'),price:fd.get('price'),lines:lines,active:!!fd.get('active')}});txInvalidate();toast('Saved.')},{ok:'Save'});
}
function txCfgDlg(){
  var c=txCfg(),mr=Object.keys(TX_MODE).filter(function(k){return k!=='voucher'}).map(function(k){var x=(c.modes||{})[k]||{on:true,by:k==='cash'?'receiver':'finance'};return '<div class="row2" style="align-items:center"><label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="on_'+k+'"'+(x.on===false?'':' checked')+'> '+TX_MODE[k]+'</label><label class="f"><select name="by_'+k+'" aria-label="Approved by"><option value="receiver"'+(x.by==='receiver'?' selected':'')+'>Approved by whoever receives it</option><option value="finance"'+(x.by!=='receiver'?' selected':'')+'>Approved by finance or admin</option></select></label></div>'}).join('');
  txDlg('Ticketing settings','<div class="formgrid"><label class="f">Receipt number prefix<input name="prefix" maxlength="6" value="'+esc(c.prefix)+'"></label><label class="f">VAT included in prices (%)<small>0 to show none</small><input name="vat" inputmode="decimal" value="'+esc(c.vat||'')+'"></label></div><h3>Payment methods</h3>'+mr+'<label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="gv"'+(c.gv===false?'':' checked')+'> Accept gift vouchers</label><label class="f">Gates (one per line)<textarea name="gates" rows="3">'+esc((c.gates||[]).join('\n'))+'</textarea></label><label class="f">How to pay (printed on the payment slip)<small>M-Pesa paybill or till, bank account numbers</small><textarea name="pay" rows="4" maxlength="600">'+esc(c.pay||'')+'</textarea></label><label class="f">Line at the bottom of receipts<input name="foot" maxlength="300" value="'+esc(c.foot||'')+'"></label>',
   async function(fd){var modes={};Object.keys(TX_MODE).filter(function(k){return k!=='voucher'}).forEach(function(k){modes[k]={on:!!fd.get('on_'+k),by:fd.get('by_'+k)}});await txPost('cfg-save',{cfg:{prefix:fd.get('prefix'),vat:fd.get('vat'),modes:modes,gv:!!fd.get('gv'),gates:fd.get('gates'),pay:fd.get('pay'),foot:fd.get('foot'),assign:c.assign}});txInvalidate();toast('Saved.')},{ok:'Save',wide:true});
}


/* ---------- gate cashiers, scanners and cash-up ---------- */
function txAssignSummary(){var c=txCfg(),a=c.assign||{},nm=function(i){return (S.staff[i]||{}).name||i};return '<table class="tbl" style="margin-top:8px"><thead><tr><th>Gate</th><th>Cashiers</th><th>Scanners</th></tr></thead><tbody>'+(c.gates||[]).map(function(g){var x=a[g]||{};return '<tr><td>'+esc(g)+'</td><td>'+(esc((x.sell||[]).map(nm).join(', '))||'<small>anyone with the Tickets right</small>')+'</td><td>'+(esc((x.scan||[]).map(nm).join(', '))||'<small>anyone with the Gate scanner right</small>')+'</td></tr>'}).join('')+'</tbody></table><p class="sub">A person named at a gate can sell or scan only at the gates they are named for. People not named anywhere can use every gate. Give the Tickets or Gate scanner right on the Security page first.</p>'}
function txAssignDlg(){
  var c=txCfg(),a=c.assign||{},st=staffList(),box=function(g,k,s){var on=((a[g]||{})[k]||[]).indexOf(s.id)>-1;return '<label style="display:inline-flex;gap:6px;align-items:center;margin:2px 12px 2px 0"><input type="checkbox" name="'+k+'|'+esc(g)+'|'+esc(s.id)+'"'+(on?' checked':'')+'> '+esc(s.name)+'</label>'};
  var sellers=st.filter(function(s){return (s.rights||[]).indexOf('tickets')>-1}),scanners=st.filter(function(s){return (s.rights||[]).indexOf('tixgate')>-1||(s.rights||[]).indexOf('tickets')>-1});
  txDlg('Gate cashiers and scanners',(c.gates||[]).map(function(g){return '<h3>'+esc(g)+'</h3><p><b>Cashiers</b><br>'+(sellers.map(function(s){return box(g,'sell',s)}).join('')||'<small>No one has the Tickets right yet.</small>')+'</p><p><b>Scanners</b><br>'+(scanners.map(function(s){return box(g,'scan',s)}).join('')||'<small>No one has the Gate scanner right yet.</small>')+'</p>'}).join(''),
   async function(fd){var as={};(c.gates||[]).forEach(function(g){as[g]={sell:[],scan:[]}});fd.forEach(function(v,k){var p=k.split('|');if(p.length===3&&as[p[1]])as[p[1]][p[0]].push(p[2])});
     await txPost('cfg-save',{cfg:{prefix:c.prefix,vat:c.vat,modes:c.modes,gv:c.gv,gates:(c.gates||[]).join('\n'),pay:c.pay,foot:c.foot,assign:as}});txInvalidate();toast('Saved.')},{ok:'Save',wide:true});
}
function txCashTab(){
  var m=txMe(),cfg=txCfg(),F=TX.cu=TX.cu||{day:todayS(),gate:'',cashier:''},gates=m.fin?cfg.gates:(m.sellGates||cfg.gates);
  if(!F.gate||gates.indexOf(F.gate)<0)F.gate=gates[0]||'';
  var cashiers=m.fin?staffList().filter(function(s){return (s.rights||[]).indexOf('tickets')>-1||s.role==='admin'}):[];
  if(m.fin&&!F.cashier&&cashiers[0])F.cashier=cashiers[0].id;
  var k=F.day+'|'+F.gate+'|'+F.cashier,ex=TX.cuEx&&TX.cuEx.k===k?TX.cuEx:null;
  if(!ex&&!TX.busy.cu){TX.busy.cu=1;txPost('cashup-expected',{day:F.day,gate:F.gate,cashier:F.cashier}).then(function(j){TX.cuEx={k:k,j:j};TX.busy.cu=0;sched()}).catch(function(e){TX.busy.cu=0;TX.cuEx={k:k,j:{cash:0,n:0},e:e.message};sched()})}
  var e=ex&&ex.j,list=TX.cuList;
  if(!list&&!TX.busy.cul){TX.busy.cul=1;txPost('cashup-list',{from:'0000-00-00',to:'9999-99-99'}).then(function(j){TX.cuList=j.cashups||[];TX.busy.cul=0;sched()}).catch(function(){TX.busy.cul=0;TX.cuList=[]})}
  var rows=(list||[]).slice(0,60).map(function(x){return '<tr><td>'+esc(x.day)+'</td><td>'+esc(x.gate)+'</td><td>'+esc(x.cashierName||'')+'</td><td class="num">'+money(x.expected)+'</td><td class="num">'+money(x.counted)+'</td><td class="num">'+(x.diff?money(x.diff):'0')+'</td><td>'+esc(x.note||'')+'</td></tr>'}).join('');
  return '<div class="card"><h2>Cash-up</h2><div class="filters"><label class="f" style="margin:0">Day<input type="date" data-cu="day" value="'+esc(F.day)+'" max="'+todayS()+'"></label><label class="f" style="margin:0">Gate<select data-cu="gate">'+opts(gates,F.gate)+'</select></label>'+(m.fin?'<label class="f" style="margin:0">Cashier<select data-cu="cashier">'+opts(cashiers,F.cashier,function(x){return x.id},function(x){return x.name})+'</select></label>':'')+'</div><div class="stats">'+stat('Cash receipted',e?money(e.cash):'…',e?e.n+' receipt(s)':'')+'</div>'+
   (m.fin?'<div class="formgrid"><label class="f">Cash counted (KES)<input id="cuCnt" inputmode="decimal"></label><label class="f">Note (needed if there is a difference)<input id="cuNote" maxlength="200"></label></div><div class="actions"><button class="btn primary" data-act="txCuSave"'+(e?'':' disabled')+'>Record cash-up</button></div>':'<p class="sub">Hand this cash to finance. Finance counts it and records any difference.</p>')+'</div>'+
   '<div class="card"><h2>Recorded cash-ups<small>'+(list||[]).length+'</small></h2>'+(rows?tbl(['Date','Gate','Cashier','#Expected','#Counted','#Difference','Note'],[rows]):'<p class="sub">None yet.</p>')+'</div>';
}

/* ---------- reports ---------- */
var TX_REPS=[
 {id:'tx_sales',name:'Ticketing: sales and receipts',min:1,tx:1,f:'range'},
 {id:'tx_items',name:'Ticketing: sales by item and package',min:1,tx:1,f:'range'},
 {id:'tx_modes',name:'Ticketing: takings by payment mode',min:1,tx:1,f:'range'},
 {id:'tx_cash',name:'Ticketing: cash received by cashier',min:1,tx:1,f:'range'},
 {id:'tx_pend',name:'Ticketing: payments awaiting approval',min:1,tx:1,f:'range'},
 {id:'tx_void',name:'Ticketing: voided and declined',min:1,tx:1,f:'range'},
 {id:'tx_gate',name:'Ticketing: gate entries and refusals',min:1,tx:1,f:'range'},
 {id:'tx_bygate',name:'Ticketing: sales by gate and cashier',min:1,tx:1,f:'range'},
 {id:'tx_cashup',name:'Ticketing: cashier cash-ups and differences',min:1,tx:1,f:'range'},
 {id:'tx_gv',name:'Ticketing: gift voucher register',min:1,tx:1,f:'asat'}];
function txRep(id){
  var k=id+'|'+ui.repFrom+'|'+ui.repTo,c=TX.rep[k];
  if(c)return c.d||{cols:['Report'],rows:[[c.e||'Loading…']]};
  TX.rep[k]={};txPost('report',{id:id,from:ui.repFrom,to:ui.repTo}).then(function(j){TX.rep[k]={d:j};sched()}).catch(function(e){TX.rep[k]={e:e.message};sched()});
  return {cols:['Report'],rows:[['Loading the figures… press the report again in a moment.']]};
}

/* ---------- events ---------- */
document.addEventListener('input',function(ev){
  var t=ev.target;if(!t||!t.dataset)return;
  if(t.dataset.f!==undefined&&t.dataset.f!=='mode'){TX.f[t.dataset.f]=t.value;if(t.dataset.f==='tendered')txTotals();if(t.dataset.f==='gv'){TX.f.gvInfo=null}}
  else if(t.dataset.txp!==undefined){var c=TX.cart[+t.dataset.txp];if(c){c.price=t.value;txTotals()}}
});
document.addEventListener('change',function(ev){
  var t=ev.target;if(!t||!t.dataset)return;
  if(t.dataset.f==='mode'||t.dataset.f==='day'){TX.f[t.dataset.f]=t.value;render()}
  else if(t.dataset.tf!==undefined){TX.tf[t.dataset.tf]=t.value;render()}
  else if(t.dataset.cu!==undefined){TX.cu[t.dataset.cu]=t.value;TX.cuEx=null;render()}
  else if(t.dataset.tg!==undefined){TX.tf[t.dataset.tg]=t.type==='checkbox'?t.checked:t.value}
});
document.addEventListener('submit',function(ev){
  var f=ev.target;if(!f||!f.id)return;
  if(f.id==='txScanForm'){ev.preventDefault();txScan($('#txCode').value)}
  else if(f.id==='txChkForm'){ev.preventDefault();txValidate($('#txChk').value)}
  else if(f.id==='txGvForm'){ev.preventDefault();txPost('gv-check',{code:$('#txGvC').value}).then(function(j){var g=j.gift;$('#txGvOut').innerHTML='<div class="txres '+(g.status==='valid'?'ok':'bad')+'"><h2>'+(g.status==='valid'?'VALID':'CANCELLED')+'</h2><p>Balance KES '+money(g.bal)+' of '+money(g.amt)+(g.holder?' · '+esc(g.holder):'')+(g.exp?' · expires '+esc(g.exp):'')+'</p></div>'}).catch(function(e){$('#txGvOut').innerHTML='<p class="sub">'+esc(e.message)+'</p>'})}
});
document.addEventListener('click',async function(ev){
  var b=ev.target.closest('[data-act^="tx"]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  try{
    if(a==='txAdd'){var k=b.dataset.k,ex=TX.cart.filter(function(c){return c.k===k&&c.id===id})[0];if(ex&&!(k==='it'&&txItem(id).open))ex.qty++;else TX.cart.push({k:k,id:id,qty:1,price:''});render()}
    else if(a==='txQty'){var c=TX.cart[+b.dataset.i];if(c){c.qty=Math.max(1,Math.min(500,c.qty+(+b.dataset.d)));render()}}
    else if(a==='txDel'){TX.cart.splice(+b.dataset.i,1);render()}
    else if(a==='txClear'){TX.cart=[];TX.f={mode:TX.f.mode};render()}
    else if(a==='txGvChk'){try{var j=await txPost('gv-check',{code:TX.f.gv});TX.f.gvInfo=j.gift.status==='valid'?{bal:j.gift.bal,holder:j.gift.holder}:{error:'That gift voucher is cancelled.',bal:0}}catch(e){TX.f.gvInfo={error:e.message,bal:0}}render()}
    else if(a==='txSubmit')await txSubmit(b.dataset.r==='1');
    else if(a==='txRefresh'){txInvalidate();render()}
    else if(a==='txOpen')txSaleDlg(id);
    else if(a==='txApprove'){closeModal();txApproveDlg(id)}
    else if(a==='txReject'){closeModal();txRejectDlg(id)}
    else if(a==='txPrRc'||a==='txPrVc'||a==='txPrSlip'){var j2=await txPost('sale',{id:id}),s=j2.sale;(a==='txPrRc'?function(h){rcPrint(h)}:txPrint)(a==='txPrRc'?txReceiptHtml(s,false):a==='txPrSlip'?txSlipHtml(s):j2.tix.map(function(t){return txVoucherHtml(t,s)}).join(''))}
    else if(a==='txVoid'){closeModal();txDlg('Void this receipt','<p class="sub">Every voucher on this receipt stops working at the gate. A gift voucher used on it is refunded.</p><label class="f">Reason<input name="reason" required maxlength="200"></label>',async function(fd){await txPost('void',{id:id,reason:fd.get('reason')});txInvalidate();toast('Receipt voided.');render()},{ok:'Void receipt'})}
    else if(a==='txVoidTk'){var code=b.dataset.code,sid=id;closeModal();txDlg('Cancel this voucher','<label class="f">Reason<input name="reason" required maxlength="200"></label>',async function(fd){await txPost('void-ticket',{code:code,reason:fd.get('reason')});toast('Voucher cancelled.');setTimeout(function(){txSaleDlg(sid)},50)},{ok:'Cancel voucher'})}
    else if(a==='txCam')TX.cam?txCamStop():txCamStart();
    else if(a==='txGvNew')txDlg('Issue gift voucher','<label class="f">Value (KES)<input name="amt" inputmode="decimal" required></label><label class="f">For<input name="holder" maxlength="80"></label><label class="f">Valid until<input type="date" name="exp"></label><label class="f">Note<input name="note" maxlength="120"></label>',async function(fd){var j3=await txPost('gv-issue',{amt:fd.get('amt'),holder:fd.get('holder'),exp:fd.get('exp'),note:fd.get('note')});txInvalidate();setTimeout(function(){txPrint(txGiftHtml(j3.gift))},50)},{ok:'Issue and print'});
    else if(a==='txGvPrint'){var g=((TX.lists.gifts||{}).data||{}).gifts||[],x=g.filter(function(y){return y.code===b.dataset.code})[0];if(x)txPrint(txGiftHtml(x))}
    else if(a==='txGvVoid'){if(confirm('Cancel this gift voucher? Its balance is lost.')){await txPost('gv-void',{code:b.dataset.code});txInvalidate();render()}}
    else if(a==='txItem')txItemDlg(id);
    else if(a==='txPkg')txPkgDlg(id);
    else if(a==='txCfg')txCfgDlg();
    else if(a==='txAssign')txAssignDlg();
    else if(a==='txCuSave'){var F=TX.cu,cn=($('#cuCnt')||{}).value;if(cn===''||cn==null){toast('Type the cash counted.');return}var cj=await txPost('cashup-save',{day:F.day,gate:F.gate,cashier:F.cashier,counted:cn,note:($('#cuNote')||{}).value});TX.cuList=null;TX.cuEx=null;toast('Cash-up recorded'+(cj.cashup.diff?' (difference '+money(cj.cashup.diff)+')':'')+'.');render()}
    else if(a==='txCatDel'){if(confirm('Delete this permanently? Past receipts are not affected.')){await txPost('cat-del',{id:id});closeModal();txInvalidate();toast('Deleted.')}}
  }catch(e){toast(e.message)}
});
