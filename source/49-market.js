/* ================= Supermarket and retail ================= */
/* The till (keyboard-style barcode scanner or search), receipts with VAT, products, stock, suppliers, goods received, counts, customers with loyalty and credit,
   promotions, cashier shifts with cash-up, setup and reports. The server prices every sale again from its own records; this page only shows the basket. */
/*@@MKCALC@@*/
var MK={cfg:null,d:{},busy:{},rep:{},f:{scan:'',q:'',cat:''},cart:[],cust:null,last:null,res:[],q:[],fail:[]};
function mkAccess(){return hasMod('market')&&!!sess&&(hasRight('market')||hasRight('marketcash'))}
function mkMe(){return (MK.cfg&&MK.cfg.me)||{mgr:false}}
function mkC(){return (MK.cfg&&MK.cfg.cfg)||{}}
var mkM=function(n){return acM(n)};
function mkPost(act,body){return fetch('/api/market/'+act,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})}).then(function(r){return r.json().catch(function(){return {}}).then(function(j){if(!r.ok){var e=new Error((j.error&&j.error.message)||'The shop service said no.');e.server=true;throw e}return j})},function(){var e=new Error('No connection.');e.offline=true;throw e})}
function mkGet(key,act,body){if(MK.d[key])return MK.d[key];if(!MK.busy[key]){MK.busy[key]=1;mkPost(act||key,body).then(function(j){MK.d[key]=j;MK.busy[key]=0;sched()}).catch(function(e){MK.busy[key]=0;MK.d[key]={error:e.message};sched()})}return null}
function mkReset(){MK.d={};MK.busy={};MK.rep={};sched()}
function mkDlg(t,b,fn,o){return openModal(t,b,fn?async function(fd){try{var r=await fn(fd);if(r!=='keep')closeModal()}catch(e){toast(e.message)}}:null,o)}
function mkBtn(a,t,id,cls,extra){return '<button class="btn '+(cls||'sm')+'" data-act="'+a+'"'+(id!=null?' data-id="'+esc(id)+'"':'')+(extra||'')+'>'+t+'</button>'}
function mkCard(t,body,act){return '<div class="card"><h2>'+t+'</h2>'+(act?'<div class="actions">'+act+'</div>':'')+body+'</div>'}
function mkStore(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k)||'null');localStorage.setItem(k,JSON.stringify(v))}catch(e){return null}}
function mkUid(){return ('s'+uid()+Date.now().toString(36)+Math.random().toString(36).slice(2,6)).replace(/[^A-Za-z0-9]/g,'').slice(0,40)}
var MK_TABS={till:'Till',products:'Products',stock:'Stock and suppliers',customers:'Customers and loyalty',promos:'Promotions',shifts:'Shifts and cash-up',setup:'Setup'};
var MK_VAT={S:'Standard rated',Z:'Zero rated',E:'Exempt'};

function vMarket(){
  if(!MK.cfg){if(!MK.busy.cfg){MK.busy.cfg=1;mkPost('cfg').then(function(j){MK.cfg=j;MK.q=mkStore('mkq_'+(S.cfg.org||''))||[];MK.fail=mkStore('mkf_'+(S.cfg.org||''))||[];sched()}).catch(function(e){MK.busy.cfg=0;toast(e.message)})}return head('Supermarket','Loading…')+'<div class="card"><p class="sub">Loading…</p></div>'}
  var tabs=Object.keys(MK_TABS).filter(function(k){return mkMe().mgr||k==='till'||k==='customers'}).map(function(k){return [k,MK_TABS[k]]});
  var tab=ui.tab.mk;if(!tabs.some(function(t){return t[0]===tab}))tab=ui.tab.mk=tabs[0][0];
  var body={till:mkTill,products:mkProducts,stock:mkStock,customers:mkCustomers,promos:mkPromos,shifts:mkShifts,setup:mkSetup}[tab]();
  return head(mkC().name||'Supermarket','Till, stock, suppliers, VAT receipts and loyalty',opsTabs('mk',tabs,tab))+body;
}

/* ---------- the till ---------- */
function mkProdMap(){var c=MK.d.catalog,m={};(c&&c.products||[]).forEach(function(p){m[p.id]=p});return m}
function mkPrice(){
  var c=MK.d.catalog;if(!c||!MK.cart.length)return {lines:[],sub:0,discount:0,total:0,vat:0,exvat:0,cost:0,byClass:{}};
  try{return MKC.priceLines(mkProdMap(),MK.cart,c.promos,mkC(),MK.cfg.asat,100)}catch(e){return {err:e.message,lines:[],sub:0,discount:0,total:0,vat:0,exvat:0,cost:0,byClass:{}}}
}
function mkTill(){
  var c=mkGet('catalog','catalog');if(!c)return '<div class="card"><p class="sub">Loading the products…</p></div>';if(c.error)return '<div class="card"><p class="sub">'+esc(c.error)+'</p></div>';
  var q=(MK.q||[]).length,f=(MK.fail||[]).length,warn=(q?'<div class="note"><span>'+q+' sale(s) are waiting on this device for a connection. '+mkBtn('mkFlush','Send now')+'</span></div>':'')+(f?'<div class="note"><span>'+f+' saved sale(s) were refused by the server: '+esc(MK.fail[0].err)+' '+mkBtn('mkFailView','See them')+'</span></div>':'');
  if(!c.shift){
    return warn+mkCard('Open your shift','<p class="sub">Count the cash float in the drawer, then open the shift. All your sales, and the cash-up at the end, belong to this shift.</p><div class="formgrid"><label class="f">Till<select id="mkTillSel">'+opts(mkC().tills||[],'',null,null)+'</select></label><label class="f">Opening cash float (KES)<input id="mkFloat" inputmode="decimal" value="0"></label></div><div class="actions"><button class="btn primary" data-act="mkOpen">Open shift</button></div>');
  }
  var P=mkPrice(),sh=c.shift,asat=MK.cfg.asat;
  setTimeout(function(){var e=$('#mkScan');if(e&&document.activeElement!==e&&!document.querySelector('#dlgForm'))e.focus()},0);
  var res=MK.res.length?'<div class="mkres">'+MK.res.map(function(p){return '<button class="btn sm" data-act="mkPick" data-id="'+esc(p.id)+'">'+esc(p.name)+' · '+mkM(p.price)+' · '+(p.qoh||0)+' in stock</button>'}).join('')+'</div>':'';
  var rows=P.lines.map(function(l,i){var cl=MK.cart[i];return '<tr><td><b>'+esc(l.name)+'</b><small>'+esc(l.sku||'')+(l.promo?' · '+esc(l.promo):'')+' · VAT '+esc(l.vat)+'</small></td><td><input class="mkq" data-mkq="'+i+'" inputmode="decimal" value="'+esc(String(cl.qty))+'" aria-label="Quantity"></td><td class="num">'+mkM(l.price)+'</td><td><input class="mkq" data-mkd="'+i+'" inputmode="decimal" value="'+esc(String(cl.disc||0))+'" aria-label="Discount percent" title="Discount %"></td><td class="num"><b>'+mkM(l.net)+'</b></td><td>'+mkBtn('mkDel','×',String(i),'sm','aria-label="Remove"')+'</td></tr>'}).join('');
  var cu=MK.cust;
  return warn+'<div class="stats">'+stat('Till',esc(sh.till),'shift '+esc(sh.no))+stat('Cashier',esc(sh.cashierName),'since '+new Date(sh.openAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))+stat('Float','KES '+mkM(sh.float),'')+'</div>'+
   '<div class="card"><div class="actions" style="justify-content:flex-start;flex-wrap:wrap">'+mkBtn('mkRecent','Recent sales / reprint')+mkBtn('mkCustPay','Customer payment')+mkBtn('mkShiftView','Close shift','',null)+mkBtn('mkRefresh','Refresh products')+'</div>'+
   '<label class="f">Scan a barcode or type a name, then press Enter<small>Type 3*code to sell three. F2 takes payment.</small><input id="mkScan" autocomplete="off" inputmode="text" value="'+esc(MK.f.scan||'')+'" placeholder="Scan or search" aria-label="Scan or search"></label>'+res+
   (rows?tbl(['Item','Qty','#Price','Disc %','#Total',''],[rows]):'<p class="sub">The basket is empty.</p>')+(P.err?'<p class="sub" style="color:#b00020">'+esc(P.err)+'</p>':'')+
   '<div class="stats">'+stat('Items',String(P.lines.length),'')+stat('Discount','KES '+mkM(P.discount),'')+stat('VAT included','KES '+mkM(P.vat),'')+stat('TOTAL','KES '+mkM(P.total),'')+'</div>'+
   '<div class="actions" style="justify-content:space-between;flex-wrap:wrap"><div>'+(cu?'<b>'+esc(cu.name)+'</b> · '+(cu.points||0)+' points · owes '+mkM(cu.bal||0)+' '+mkBtn('mkCustClear','Remove'):mkBtn('mkCust','Customer or loyalty card'))+'</div><div>'+mkBtn('mkClear','Clear basket')+' <button class="btn primary" data-act="mkPay"'+(P.lines.length&&!P.err?'':' disabled')+'>Pay (F2)</button></div></div></div>';
}
function mkFind(text){
  var raw=String(text||'').trim();if(!raw)return;var qty=1,m=/^(\d+(?:\.\d+)?)\s*\*\s*(.+)$/.exec(raw);if(m){qty=parseFloat(m[1]);raw=m[2].trim()}
  var C=MK.d.catalog,ps=(C&&C.products||[]).filter(function(p){return p.active!==false}),u=raw.toUpperCase();
  var hit=ps.filter(function(p){return (p.barcodes||[]).indexOf(u)>-1||(p.sku&&p.sku===u)})[0];
  if(hit){mkAdd(hit,qty);return}
  var w=raw.toLowerCase().split(/\s+/),l=ps.filter(function(p){var n=(p.name+' '+(p.sku||'')+' '+(p.cat||'')).toLowerCase();return w.every(function(x){return n.indexOf(x)>-1})}).slice(0,14);
  if(l.length===1){mkAdd(l[0],qty);return}
  MK.res=l;MK.pendQty=qty;if(!l.length)toast('Nothing found for “'+raw+'”.');MK.f.scan=raw;render()
}
function mkAdd(p,qty){
  qty=Number(qty)||1;if(!p.dec)qty=Math.max(1,Math.round(qty));
  var ln=MK.cart.filter(function(l){return l.p===p.id&&!l.disc})[0];if(ln)ln.qty=Math.round((ln.qty+qty)*1000)/1000;else MK.cart.push({p:p.id,qty:qty,disc:0});
  var tot=MK.cart.filter(function(l){return l.p===p.id}).reduce(function(a,l){return a+l.qty},0);if(!mkC().allowNegative&&tot>(p.qoh||0))toast('Only '+(p.qoh||0)+' of '+p.name+' in stock.');
  MK.res=[];MK.f.scan='';render()
}
function mkPayDlg(){
  var P=mkPrice();if(!P.lines.length||P.err)return;var cu=MK.cust,C=mkC();
  var ptsKes=cu?Math.round((cu.points||0)*(C.pointValue||0)*100)/100:0;
  var fields='<label class="f">Cash<input name="cash" inputmode="decimal" autocomplete="off"></label><label class="f">M-Pesa amount<input name="mpesa" inputmode="decimal" autocomplete="off"></label><label class="f">M-Pesa code<input name="mref" maxlength="20" autocomplete="off" style="text-transform:uppercase"></label><label class="f">Card amount<input name="card" inputmode="decimal" autocomplete="off"></label><label class="f">Card slip or approval number<input name="cref" maxlength="20" autocomplete="off"></label>'+
   (cu?'<label class="f">On account (owes '+mkM(cu.bal||0)+', limit '+mkM(cu.limit||0)+')<input name="credit" inputmode="decimal" autocomplete="off"></label><label class="f">Loyalty points, as KES (worth '+mkM(ptsKes)+')<input name="points" inputmode="decimal" autocomplete="off"></label>':'');
  MK.payTotal=P.total;
  mkDlg('Payment: KES '+mkM(P.total),'<div id="mkPay"><div class="stats">'+stat('To pay','KES '+mkM(P.total),'')+stat('Received','KES 0.00','','mkRecv')+stat('Change due','KES 0.00','','mkChg')+'</div><div class="actions" style="justify-content:flex-start"><button type="button" class="btn sm" data-act="mkExact">Exact cash</button><button type="button" class="btn sm" data-act="mkExactMp">Exact M-Pesa</button></div><div class="formgrid">'+fields+'</div></div>',async function(fd){
    var n=function(k){return Number(String(fd.get(k)||'').replace(/,/g,''))||0},t=[];
    if(n('cash')>0)t.push({m:'cash',amt:n('cash')});if(n('mpesa')>0)t.push({m:'mpesa',amt:n('mpesa'),ref:fd.get('mref')});if(n('card')>0)t.push({m:'card',amt:n('card'),ref:fd.get('cref')});if(n('credit')>0)t.push({m:'credit',amt:n('credit')});if(n('points')>0)t.push({m:'points',amt:n('points')});
    if(!t.length)throw new Error('Enter how the customer pays.');
    await mkSell(t);return 'keep'},{ok:'Complete sale',wide:true});
  setTimeout(function(){var e=document.querySelector('#mkPay [name=cash]');if(e)e.focus()},50)
}
function mkPayLive(){var f=document.querySelector('#mkPay');if(!f)return;var g=function(k){var e=f.querySelector('[name='+k+']');return e?Number(String(e.value).replace(/,/g,''))||0:0};
  var r=g('cash')+g('mpesa')+g('card')+g('credit')+g('points'),ch=Math.round((r-MK.payTotal)*100)/100;$('#mkRecv').textContent='KES '+mkM(r);$('#mkChg').textContent=(ch<0?'Short ':'KES ')+mkM(Math.abs(ch))}
async function mkSell(tenders,again){
  var P=mkPrice(),body=again||{uid:mkUid(),lines:MK.cart.map(function(l){return {p:l.p,qty:l.qty,disc:l.disc||0}}),tenders:tenders,cust:MK.cust?MK.cust.id:''};
  try{
    var j=await mkPost('sale',body);closeModal();mkAfterSale(j.sale,body)
  }catch(e){
    if(e.offline){MK.q.push(body);mkStore('mkq_'+(S.cfg.org||''),MK.q);closeModal();mkClearCart();toast('No connection. The sale is kept on this device and will be sent when you are online. Give the customer a hand-written receipt.');render()}
    else throw e
  }
}
function mkClearCart(){MK.cart=[];MK.cust=null;MK.res=[];MK.f.scan=''}
function mkAfterSale(s,body){
  var C=MK.d.catalog;if(C){s.lines.forEach(function(l){var p=C.products.filter(function(x){return x.id===l.p})[0];if(p)p.qoh=Math.round(((p.qoh||0)-l.qty)*1000)/1000});
    if(s.cust){var cu=C.customers.filter(function(x){return x.id===s.cust})[0];if(cu){var cr=(s.tenders||[]).filter(function(t){return t.m==='credit'}).reduce(function(a,t){return a+t.amt},0);cu.bal=Math.round(((cu.bal||0)+cr)*100)/100;cu.points=Math.round(((cu.points||0)+(s.earned||0)-(s.used||0))*100)/100}}}
  MK.last=s;mkClearCart();
  mkDlg('Sale '+s.no+' complete','<div class="stats">'+stat('Total','KES '+mkM(s.total),'')+stat('Change','KES '+mkM(s.change||0),'')+(s.cust?stat('Points earned',String(s.earned||0),''):'')+'</div><p class="sub">Press Enter or choose New sale to carry on.</p>',null,{});
  var f=$('#dlgForm footer');if(f)f.insertAdjacentHTML('afterbegin','<button type="button" class="btn" data-act="mkPrintLast">Print receipt</button>');
  mkPrint(mkRcptHtml(s,false))
}
function mkRcptHtml(s,dup){
  var C=mkC(),R=s.kind==='refund',t=new Date(s.at),by={S:[0,0],Z:[0,0],E:[0,0]};
  s.lines.forEach(function(l){by[l.vat][0]+=l.net;by[l.vat][1]+=l.vatAmt});
  var lines=s.lines.map(function(l){return '<tr><td colspan="3">'+esc(l.name)+'</td></tr><tr><td>'+esc(String(Math.abs(l.qty)))+' x '+mkM(l.price)+(l.dsc?' (disc '+mkM(Math.abs(l.dsc))+')':'')+'</td><td>'+esc(l.vat)+'</td><td class="r">'+mkM(l.net)+'</td></tr>'}).join('');
  var pay=(s.tenders||[]).map(function(x){return '<tr><td>'+esc(MKC.TENDERS[x.m]||x.m)+(x.ref?' '+esc(x.ref):'')+'</td><td class="r">'+mkM(x.amt)+'</td></tr>'}).join('');
  return '<div class="mkr"><h3>'+esc(C.name||S.cfg.org||'')+'</h3><div class="c">'+(C.kraPin?'PIN: '+esc(C.kraPin)+'<br>':'')+(C.vatNo?'VAT No: '+esc(C.vatNo)+'<br>':'')+'</div><div class="c"><b>'+(R?'REFUND NOTE':'TAX INVOICE / RECEIPT')+(dup?' (DUPLICATE)':'')+'</b></div>'+
   '<div>No: '+esc(s.no)+(R?' (refund of '+esc(s.of)+')':'')+'<br>'+esc(s.day)+' '+t.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+'<br>Till: '+esc(s.till)+' · Cashier: '+esc(s.cashierName)+(s.custName?'<br>Customer: '+esc(s.custName):'')+'</div><hr><table>'+lines+'</table><hr>'+
   '<table><tr><td>Subtotal</td><td class="r">'+mkM(s.sub)+'</td></tr>'+(s.discount?'<tr><td>Discounts</td><td class="r">-'+mkM(Math.abs(s.discount))+'</td></tr>':'')+'<tr><td><b>TOTAL</b></td><td class="r"><b>'+mkM(s.total)+'</b></td></tr>'+pay+(s.change?'<tr><td>Change</td><td class="r">'+mkM(s.change)+'</td></tr>':'')+'</table><hr>'+
   '<table><tr><th>VAT</th><th class="r">Excl.</th><th class="r">VAT</th></tr>'+['S','Z','E'].filter(function(k){return by[k][0]}).map(function(k){return '<tr><td>'+k+(k==='S'?' '+(C.vatRate||16)+'%':k==='Z'?' 0%':' exempt')+'</td><td class="r">'+mkM(by[k][0]-by[k][1])+'</td><td class="r">'+mkM(by[k][1])+'</td></tr>'}).join('')+'</table>'+
   (s.cust?'<div>Points earned: '+(s.earned||0)+'</div>':'')+'<div class="c">'+esc(C.footer||'')+'<br>Prices include VAT where marked S</div><div class="c s">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</div></div>'
}
function mkPrint(html,size){
  $('#printsheet').innerHTML='<style>.mkr{font:12px/1.35 monospace;width:72mm;color:#000}.mkr table{width:100%;border-collapse:collapse}.mkr td,.mkr th{padding:1px 0;text-align:left;vertical-align:top}.mkr .r{text-align:right}.mkr .c{text-align:center}.mkr .s{font-size:9px;margin-top:6px}.mkr hr{border:0;border-top:1px dashed #000}.mkr h3{text-align:center;margin:0 0 4px;font-size:15px}</style>'+html;
  var st=document.getElementById('pagesz');if(!st){st=document.createElement('style');st.id='pagesz';document.head.appendChild(st)}
  st.textContent='@media print{@page{size:'+(size==='a4'?'A4 portrait;margin:12mm':'80mm auto;margin:3mm')+'}}';
  try{window.print()}catch(e){toast('Printing is not available in this view.')}
  setTimeout(function(){$('#printsheet').innerHTML='';st.textContent=''},2500)
}
async function mkFlush(){
  var left=[];for(var i=0;i<MK.q.length;i++){var b=MK.q[i];try{await mkPost('sale',b)}catch(e){if(e.offline){left=MK.q.slice(i);break}MK.fail.push({body:b,err:e.message})}}
  MK.q=left;mkStore('mkq_'+(S.cfg.org||''),MK.q);mkStore('mkf_'+(S.cfg.org||''),MK.fail);toast(left.length?'Still no connection.':'Waiting sales sent.');mkReset()
}
window.addEventListener('online',function(){if(MK.q&&MK.q.length)mkFlush()});

/* ---------- cash-up ---------- */
async function mkShiftView(){
  var j=await mkPost('shift-view',{});if(!j.shift){toast('No open shift.');return}var sh=j.shift,t=j.live,exp=Math.round((sh.float+t.cash+t.cpCash)*100)/100;
  mkDlg('Close shift '+sh.no+' · '+sh.till,'<div class="stats">'+stat('Sales',String(t.n),'')+stat('Takings','KES '+mkM(t.total),'incl. VAT '+mkM(t.vat))+stat('Refunds',String(t.refunds),'KES '+mkM(t.refundAmt))+'</div>'+
   tbl(['Takings by way of payment','#KES'],['<tr><td>Cash sales (after change)</td><td class="num">'+mkM(t.cash)+'</td></tr><tr><td>M-Pesa</td><td class="num">'+mkM(t.mpesa)+'</td></tr><tr><td>Card</td><td class="num">'+mkM(t.card)+'</td></tr><tr><td>On account</td><td class="num">'+mkM(t.credit)+'</td></tr><tr><td>Loyalty points</td><td class="num">'+mkM(t.points)+'</td></tr><tr><td>Customer payments received (cash / M-Pesa)</td><td class="num">'+mkM(t.cpCash)+' / '+mkM(t.cpMpesa)+'</td></tr><tr><td>Opening float</td><td class="num">'+mkM(sh.float)+'</td></tr><tr><td><b>Cash that should be in the drawer</b></td><td class="num"><b>'+mkM(exp)+'</b></td></tr>'])+
   '<div class="formgrid"><label class="f">Cash counted (KES)<input name="counted" inputmode="decimal" required></label><label class="f">Note (needed if the cash is short or over)<input name="note" maxlength="160"></label></div>',
   async function(fd){var r=await mkPost('shift-close',{id:sh.id,counted:fd.get('counted'),note:fd.get('note')});MK.d={};MK.cart=[];closeModal();mkZ(r.shift);sched();return 'keep'},{ok:'Close shift',wide:true})
}
function mkZ(sh){var t=sh.totals;mkDlg('Shift '+sh.no+' closed','<p class="sub">'+(sh.variance===0?'The cash agrees.':sh.variance<0?'The cash is short by KES '+mkM(-sh.variance)+'.':'The cash is over by KES '+mkM(sh.variance)+'.')+(sh.posted?' Posted to Accounts.':' '+esc(sh.unposted||''))+'</p>',null,{});var f=$('#dlgForm footer');if(f)f.insertAdjacentHTML('afterbegin','<button type="button" class="btn" data-act="mkZPrint" data-id="'+esc(sh.id)+'">Print summary</button>');MK.z=sh}
function mkZPrint(){var sh=MK.z;if(!sh)return;var t=sh.totals;adPrint(adLetterHtml('Shift cash-up '+sh.no,[],[['Till',sh.till],['Cashier',sh.cashierName],['Date',sh.day],['Sales',String(t.n)],['Takings (incl. VAT)','KES '+mkM(t.total)],['VAT','KES '+mkM(t.vat)],['Cash sales','KES '+mkM(t.cash)],['M-Pesa','KES '+mkM(t.mpesa)],['Card','KES '+mkM(t.card)],['On account','KES '+mkM(t.credit)],['Loyalty points','KES '+mkM(t.points)],['Customer payments (cash)','KES '+mkM(t.cpCash)],['Opening float','KES '+mkM(sh.float)],['Cash expected','KES '+mkM(sh.expected)],['Cash counted','KES '+mkM(sh.counted)],['Difference','KES '+mkM(sh.variance)],['Note',sh.note||'']]))}

/* ---------- recent sales, void, refund ---------- */
async function mkRecent(){
  var j=await mkPost('recent',{});MK.recent=j.sales;
  var rows=j.sales.map(function(s){return '<tr><td>'+esc(s.no)+'</td><td>'+new Date(s.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+'</td><td>'+esc(s.cashierName)+'</td><td>'+esc(s.kind==='refund'?'Refund':s.status==='void'?'Voided':'Sale')+'</td><td class="num">'+mkM(s.total)+'</td><td>'+mkBtn('mkReprint','Reprint',s.id)+(mkMe().mgr&&s.kind==='sale'&&s.status!=='void'?mkBtn('mkVoid','Void',s.id)+mkBtn('mkRefund','Refund',s.id):'')+'</td></tr>'}).join('');
  mkDlg('Today’s sales',(rows?tbl(['No','Time','Cashier','Kind','#Total',''],[rows]):'<p class="sub">No sales yet today.</p>')+(mkMe().mgr?'<div class="formgrid"><label class="f">Find an older receipt by number<input id="mkFindNo" inputmode="numeric"></label></div>'+mkBtn('mkFindGo','Find'):''),null,{wide:true})
}
async function mkFindGo(){var n=($('#mkFindNo')||{}).value;if(!n)return;var j=await mkPost('find-sale',{no:n});if(!j.sale){toast('Not found this month.');return}MK.recent=[j.sale];mkPrint(mkRcptHtml(j.sale,true))}
function mkSaleById(id){return (MK.recent||[]).filter(function(s){return s.id===id})[0]}
function mkVoid(id){var s=mkSaleById(id);if(!s)return;mkDlg('Void sale '+s.no,'<p class="sub">Only possible while the shift is open. The stock goes back on the shelf.</p><label class="f">Reason<input name="why" required maxlength="160"></label>',async function(fd){await mkPost('sale-void',{id:id,reason:fd.get('why')});MK.d={};toast('Voided.');sched()},{ok:'Void'})}
function mkRefund(id){var s=mkSaleById(id);if(!s)return;
  var rows=s.lines.map(function(l,i){var left=Math.round((l.qty-((s.refunded||[])[i]||0))*1000)/1000;return '<tr><td>'+esc(l.name)+'</td><td class="num">'+left+'</td><td><input name="q'+i+'" inputmode="decimal" value="0" style="width:5em"></td></tr>'}).join('');
  mkDlg('Refund against sale '+s.no,tbl(['Item','#Can return','Return now'],[rows])+'<div class="formgrid"><label class="f">Refund paid by<select name="method"><option value="cash">Cash from the drawer</option><option value="mpesa">M-Pesa</option><option value="card">Card</option>'+(s.cust?'<option value="credit">Credit to the customer account</option>':'')+'</select></label><label class="f">Reference (M-Pesa or card)<input name="ref" maxlength="30"></label></div><label class="f">Reason<input name="why" required maxlength="160"></label>',async function(fd){
    var ls=[];s.lines.forEach(function(l,i){var q=Number(fd.get('q'+i))||0;if(q>0)ls.push({i:i,qty:q})});var j=await mkPost('refund',{sale:id,reason:fd.get('why'),method:fd.get('method'),ref:fd.get('ref'),lines:ls});MK.d={};toast('Refunded.');mkPrint(mkRcptHtml(j.refund,false));sched()},{ok:'Refund',wide:true})}

/* ---------- customers ---------- */
function mkCustPick(){
  var C=MK.d.catalog;mkDlg('Customer or loyalty card','<label class="f">Search by name, phone or card number<input id="mkCq" autocomplete="off"></label><div id="mkCres"></div>'+mkBtn('mkCustNew','New customer'),null,{});setTimeout(function(){var e=$('#mkCq');if(e)e.focus()},50);mkCustRes('')
}
function mkCustRes(q){var C=MK.d.catalog,w=String(q||'').toLowerCase(),l=(C.customers||[]).filter(function(c){return !w||(c.name+' '+c.phone+' '+c.no).toLowerCase().indexOf(w)>-1}).slice(0,10);var el=$('#mkCres');if(el)el.innerHTML=l.map(function(c){return '<button class="btn sm" data-act="mkCustSet" data-id="'+esc(c.id)+'">'+esc(c.no+' '+c.name+' · '+(c.phone||'no phone')+' · '+(c.points||0)+' pts')+'</button>'}).join('')||'<p class="sub">No match.</p>'}
function mkCustForm(c){c=c||{};return '<div class="formgrid"><label class="f">Name<input name="name" required maxlength="80" value="'+esc(c.name||'')+'"></label><label class="f">Phone<input name="phone" inputmode="tel" value="'+esc(c.phone||'')+'" placeholder="0712345678"></label>'+(mkMe().mgr?'<label class="f">Credit limit (KES)<input name="limit" inputmode="decimal" value="'+esc(String(c.limit||0))+'"></label>':'')+'<label class="chk"><input type="checkbox" name="active"'+(c.active===false?'':' checked')+'> Active</label></div>'}
function mkCustSave(id,fn){var cu=id?mkCusts().filter(function(c){return c.id===id})[0]:null;mkDlg(id?'Edit customer':'New customer',mkCustForm(cu),async function(fd){var j=await mkPost('cust-save',{id:id||undefined,data:{name:fd.get('name'),phone:fd.get('phone'),limit:fd.get('limit'),active:!!fd.get('active')}});MK.d={};if(fn)await fn(j);toast('Saved.');sched()},{ok:'Save'})}
function mkCusts(){var d=MK.d.customers||MK.d.catalog;return d&&d.customers||[]}
function mkCustomers(){
  var d=mkGet('customers','customers');if(!d)return '<div class="card"><p class="sub">Loading…</p></div>';if(d.error)return '<div class="card"><p class="sub">'+esc(d.error)+'</p></div>';
  var q=String(MK.f.cq||'').toLowerCase(),L=d.customers.filter(function(c){return !q||(c.name+' '+c.phone+' '+c.no).toLowerCase().indexOf(q)>-1});
  var rows=L.map(function(c){return '<tr><td>'+esc(c.no)+'</td><td><b>'+esc(c.name)+'</b><small>'+esc(c.phone||'no phone')+(c.active===false?' · off':'')+'</small></td><td class="num">'+(c.points||0)+'</td><td class="num">'+mkM(c.bal||0)+'</td><td class="num">'+mkM(c.limit||0)+'</td><td>'+mkBtn('mkCustEdit','Edit',c.id)+'</td></tr>'}).join('');
  return mkCard('Customers<small>'+L.length+'</small>','<div class="filters"><input type="search" data-mkf="cq" value="'+esc(MK.f.cq||'')+'" placeholder="Search name, phone or number" aria-label="Search customers"></div>'+(L.length?tbl(['No','Customer','#Points','#Owes','#Credit limit',''],[rows]):'<p class="sub">No customers yet.</p>'),mkBtn('mkCustAdd','Add customer','','primary'))
}
async function mkCustPayDlg(){
  var d=await mkPost('customers',{}),L=d.customers.filter(function(c){return (c.bal||0)>0});if(!L.length){toast('No customer owes anything.');return}
  mkDlg('Payment on a customer account','<div class="formgrid"><label class="f">Customer<select name="cust">'+opts(L,'',function(c){return c.id},function(c){return c.no+' '+c.name+' owes '+mkM(c.bal)})+'</select></label><label class="f">Amount (KES)<input name="amt" inputmode="decimal" required></label><label class="f">Paid by<select name="via"><option value="cash">Cash</option><option value="mpesa">M-Pesa</option></select></label><label class="f">M-Pesa code<input name="ref" maxlength="20"></label></div>',async function(fd){var j=await mkPost('cust-pay',{cust:fd.get('cust'),amt:fd.get('amt'),via:fd.get('via'),ref:fd.get('ref')});MK.d={};toast('Receipt '+j.no+' recorded.');sched()},{ok:'Receive'})
}

/* ---------- products ---------- */
function mkProdForm(p){p=p||{vat:'S',unit:'pc',cat:'General'};var C=mkC();
  return '<div class="formgrid"><label class="f">Name<input name="name" required maxlength="80" value="'+esc(p.name||'')+'"></label><label class="f">Barcode(s)<small>Scan into this box. Separate several with a space.</small><input name="barcodes" value="'+esc((p.barcodes||[]).join(' '))+'" autocomplete="off"></label><label class="f">Own code (SKU)<input name="sku" maxlength="30" value="'+esc(p.sku||'')+'"></label><label class="f">Category<select name="cat">'+opts(C.cats||['General'],p.cat,null,null)+'</select></label>'+
   '<label class="f">Selling price, VAT included (KES)<input name="price" inputmode="decimal" required value="'+esc(p.price!=null?String(p.price):'')+'"></label><label class="f">Cost price (KES)<input name="cost" inputmode="decimal" value="'+esc(p.cost!=null?String(p.cost):'')+'"></label><label class="f">VAT class<select name="vat">'+Object.keys(MK_VAT).map(function(k){return '<option value="'+k+'"'+(p.vat===k?' selected':'')+'>'+k+' · '+MK_VAT[k]+'</option>'}).join('')+'</select></label><label class="f">Unit<input name="unit" maxlength="10" value="'+esc(p.unit||'pc')+'"></label>'+
   '<label class="f">Reorder when stock falls to<input name="reorder" inputmode="decimal" value="'+esc(String(p.reorder||0))+'"></label><label class="f">Usual supplier<input name="sup" maxlength="40" value="'+esc(p.sup||'')+'"></label><label class="f">Tax item code (for e-invoicing later)<input name="itemCode" maxlength="30" value="'+esc(p.itemCode||'')+'"></label><label class="chk"><input type="checkbox" name="dec"'+(p.dec?' checked':'')+'> Sold by weight or measure (allows fractions)</label><label class="chk"><input type="checkbox" name="active"'+(p.active===false?'':' checked')+'> On sale</label></div>'}
function mkProdData(fd){return {name:fd.get('name'),barcodes:fd.get('barcodes'),sku:fd.get('sku'),cat:fd.get('cat'),price:fd.get('price'),cost:fd.get('cost'),vat:fd.get('vat'),unit:fd.get('unit'),reorder:fd.get('reorder'),sup:fd.get('sup'),itemCode:fd.get('itemCode'),dec:!!fd.get('dec'),active:!!fd.get('active')}}
function mkProdEdit(id){var p=id?mkProds().filter(function(x){return x.id===id})[0]:null;mkDlg(id?'Edit '+p.name:'New product',mkProdForm(p),async function(fd){await mkPost('prod-save',{id:id||undefined,data:mkProdData(fd)});mkReset();toast('Saved.')},{ok:'Save',wide:true});setTimeout(function(){var e=document.querySelector('#dlgForm [name=barcodes]');if(e&&!id)e.focus()},60)}
function mkProds(){var d=MK.d.catalog;return d&&d.products||[]}
function mkProducts(){
  var d=mkGet('catalog','catalog');if(!d)return '<div class="card"><p class="sub">Loading…</p></div>';if(d.error)return '<div class="card"><p class="sub">'+esc(d.error)+'</p></div>';
  var q=String(MK.f.q||'').toLowerCase(),cat=MK.f.cat||'',L=d.products.filter(function(p){return (!cat||p.cat===cat)&&(!q||(p.name+' '+(p.barcodes||[]).join(' ')+' '+(p.sku||'')).toLowerCase().indexOf(q)>-1)}).slice(0,300);
  var rows=L.map(function(p){var low=p.reorder>0&&(p.qoh||0)<=p.reorder;return '<tr><td><b>'+esc(p.name)+'</b><small>'+esc((p.barcodes||[]).join(', '))+(p.active===false?' · off':'')+'</small></td><td>'+esc(p.cat)+'</td><td class="num">'+mkM(p.price)+'</td><td>'+esc(p.vat)+'</td><td class="num">'+mkM(p.cost||0)+'</td><td class="num"'+(low?' style="color:#b00020;font-weight:700"':'')+'>'+(p.qoh||0)+'</td><td>'+mkBtn('mkProdEdit','Edit',p.id)+'</td></tr>'}).join('');
  return mkCard('Products<small>'+d.products.length+'</small>','<div class="filters"><input type="search" data-mkf="q" value="'+esc(MK.f.q||'')+'" placeholder="Search name, barcode or code" aria-label="Search products"><select data-mkf="cat" aria-label="Category"><option value="">All categories</option>'+opts(mkC().cats||[],cat,null,null)+'</select></div>'+(L.length?tbl(['Product','Category','#Price','VAT','#Cost','#Stock',''],[rows]):'<p class="sub">No products yet. Add one, or add many from a list.</p>')+(d.products.length>300?'<p class="sub">Showing the first 300. Search to narrow.</p>':''),mkBtn('mkProdEdit','Add product','','primary')+mkBtn('mkProdImport','Add many'))
}
function mkProdImport(){mkDlg('Add many products','<p class="sub">One product per line: <b>name, barcode, price, cost, VAT class (S, Z or E), category, opening stock</b>. Only the name and price are required. Prices include VAT.</p><textarea name="t" rows="10" placeholder="Milk 500ml, 6161100000011, 65, 52, Z, Dairy, 24"></textarea>',async function(fd){
  var ls=String(fd.get('t')||'').split(/\n/).map(function(l){return l.trim()}).filter(Boolean).map(function(l){var a=l.split(',').map(function(x){return x.trim()});return {name:a[0],barcodes:a[1]||'',price:a[2],cost:a[3]||0,vat:(a[4]||'S').toUpperCase(),cat:a[5]||'General',qoh:a[6]||0}});
  var j=await mkPost('prod-import',{list:ls});mkReset();toast(j.n+' products added.')},{ok:'Add',wide:true})}

/* ---------- stock and suppliers ---------- */
function mkStock(){
  var s=mkGet('suppliers','suppliers'),r=mkGet('rin','receipts-in'),cn=mkGet('counts','counts');mkGet('catalog','catalog');
  if(!s||!r||!cn)return '<div class="card"><p class="sub">Loading…</p></div>';if(s.error)return '<div class="card"><p class="sub">'+esc(s.error)+'</p></div>';
  var sr=s.suppliers.map(function(x){return '<tr><td><b>'+esc(x.name)+'</b><small>'+esc(x.phone||'')+'</small></td><td class="num">'+mkM(x.bought)+'</td><td class="num">'+mkM(x.paid)+'</td><td class="num"><b>'+mkM(x.bal)+'</b></td><td>'+mkBtn('mkSupEdit','Edit',x.id)+mkBtn('mkSupPay','Pay',x.id)+'</td></tr>'}).join('');
  var gr=(r.gr||[]).slice(0,25).map(function(g){return '<tr><td>'+esc(g.day)+'</td><td>'+esc(g.no)+'</td><td>'+esc(g.supName)+'</td><td>'+esc(g.inv)+'</td><td class="num">'+mkM(g.total)+'</td><td>'+(g.posted?'Posted':esc(g.unposted||'Not posted'))+'</td></tr>'}).join('');
  var cr=(cn.counts||[]).slice(0,15).map(function(c){return '<tr><td>'+esc(c.no)+'</td><td>'+esc(c.day)+'</td><td>'+esc(c.cat||'All')+'</td><td>'+esc(c.status)+(c.status==='posted'?' ('+c.diffs+' differences, KES '+mkM(c.value)+')':'')+'</td><td>'+(c.status==='open'?mkBtn('mkCount','Open',c.id):'')+'</td></tr>'}).join('');
  var ad=(r.ad||[]).slice(0,15).map(function(a){return '<tr><td>'+esc(a.day)+'</td><td>'+esc(a.name)+'</td><td class="num">'+a.qty+'</td><td>'+esc(a.reason)+'</td><td class="num">'+mkM(a.val)+'</td></tr>'}).join('');
  return mkCard('Suppliers<small>'+s.suppliers.length+'</small>',s.suppliers.length?tbl(['Supplier','#Bought','#Paid','#We owe',''],[sr]):'<p class="sub">Add your suppliers first.</p>',mkBtn('mkSupEdit','Add supplier')+mkBtn('mkReceive','Receive stock','','primary'))+
   mkCard('Goods received',gr?tbl(['Date','No','Supplier','Invoice','#Total','Accounts'],[gr]):'<p class="sub">Nothing received yet.</p>')+
   mkCard('Stock counts',cr?tbl(['No','Date','Section','Status',''],[cr]):'<p class="sub">No counts yet. A count compares the shelf with the system and corrects the difference.</p>',mkBtn('mkCountStart','Start a count')+mkBtn('mkAdjust','Write off or adjust stock'))+
   mkCard('Write-offs and adjustments',ad?tbl(['Date','Product','#Qty','Reason','#Value'],[ad]):'<p class="sub">None.</p>')
}
function mkSupEdit(id){var s=id?((MK.d.suppliers||{}).suppliers||[]).filter(function(x){return x.id===id})[0]:null;s=s||{};mkDlg(id?'Edit supplier':'New supplier','<div class="formgrid"><label class="f">Name<input name="name" required maxlength="80" value="'+esc(s.name||'')+'"></label><label class="f">Phone<input name="phone" value="'+esc(s.phone||'')+'"></label><label class="f">KRA PIN<input name="pin" maxlength="20" value="'+esc(s.pin||'')+'"></label><label class="f">Terms<input name="terms" maxlength="60" value="'+esc(s.terms||'')+'" placeholder="30 days"></label></div>',async function(fd){await mkPost('sup-save',{id:id||undefined,data:{name:fd.get('name'),phone:fd.get('phone'),pin:fd.get('pin'),terms:fd.get('terms')}});mkReset();toast('Saved.')},{ok:'Save'})}
function mkSupPay(id){var s=((MK.d.suppliers||{}).suppliers||[]).filter(function(x){return x.id===id})[0];if(!s)return;mkDlg('Pay '+s.name,'<p class="sub">We owe KES '+mkM(s.bal)+'.</p><div class="formgrid"><label class="f">Amount (KES)<input name="amt" inputmode="decimal" required></label><label class="f">Paid by<select name="via"><option value="bank">Bank</option><option value="mpesa">M-Pesa</option><option value="cash">Cash</option></select></label><label class="f">Reference<input name="ref" maxlength="40"></label><label class="f">Date<input type="date" name="day" value="'+todayS()+'"></label></div>',async function(fd){await mkPost('sup-pay',{sup:id,amt:fd.get('amt'),via:fd.get('via'),ref:fd.get('ref'),day:fd.get('day')});mkReset();toast('Payment recorded.')},{ok:'Pay'})}
function mkLookup(t){t=String(t||'').trim();var u=t.toUpperCase(),l=t.toLowerCase();return mkProds().filter(function(p){return (p.barcodes||[]).indexOf(u)>-1||p.sku===u||p.name.toLowerCase()===l})[0]}
function mkReceive(){
  var sup=((MK.d.suppliers||{}).suppliers||[]);if(!sup.length){toast('Add a supplier first.');return}
  mkDlg('Receive stock','<div class="formgrid"><label class="f">Supplier<select name="sup">'+opts(sup,'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Supplier invoice or delivery note no.<input name="inv" required maxlength="40"></label><label class="f">Date received<input type="date" name="day" value="'+todayS()+'"></label></div>'+
   '<label class="f">Goods<small>One line per product: barcode (or exact name), quantity, unit cost, and a new selling price if it changes. You can scan the barcode, press comma, type the numbers, press Enter.</small><textarea name="t" rows="9" placeholder="6161100000011, 24, 52, 65"></textarea></label>',async function(fd){
    var ls=[];String(fd.get('t')||'').split(/\n/).map(function(l){return l.trim()}).filter(Boolean).forEach(function(l,i){var a=l.split(',').map(function(x){return x.trim()}),p=mkLookup(a[0]);if(!p)throw new Error('Line '+(i+1)+': “'+a[0]+'” is not a product. Add it under Products first.');ls.push({p:p.id,qty:a[1],cost:a[2]!==undefined&&a[2]!==''?a[2]:p.cost,price:a[3]||''})});
    var j=await mkPost('receive',{sup:fd.get('sup'),inv:fd.get('inv'),day:fd.get('day'),lines:ls});mkReset();toast(j.no+' recorded: KES '+mkM(j.total)+'.')},{ok:'Receive',wide:true})
}
function mkAdjust(){mkDlg('Write off or adjust stock','<div class="formgrid"><label class="f">Product (barcode or exact name)<input name="p" required></label><label class="f">Quantity<small>Minus for stock lost, plus for stock found</small><input name="qty" inputmode="decimal" required></label><label class="f">Reason<select name="reason"><option value="damage">Damaged</option><option value="expiry">Expired</option><option value="theft">Theft or loss</option><option value="found">Found</option><option value="own use">Own use</option><option value="other">Other</option></select></label></div><label class="f">Note<input name="note" required maxlength="120"></label>',async function(fd){var p=mkLookup(fd.get('p'));if(!p)throw new Error('Product not found.');await mkPost('adjust',{p:p.id,qty:fd.get('qty'),reason:fd.get('reason'),note:fd.get('note')});mkReset();toast('Recorded.')},{ok:'Record'})}
function mkCountStart(){mkDlg('Start a stock count','<label class="f">Section<select name="cat"><option value="">All products</option>'+opts(mkC().cats||[],'',null,null)+'</select></label><p class="sub">The sheet freezes the system quantity at this moment. Count the shelves, enter the quantities, then post.</p>',async function(fd){var j=await mkPost('count-start',{cat:fd.get('cat')});mkReset();setTimeout(function(){mkCount(j.id)},300)},{ok:'Start'})}
async function mkCount(id){
  var d=await mkPost('counts',{}),c=d.counts.filter(function(x){return x.id===id})[0];if(!c)return;
  var rows=c.lines.map(function(l,i){return '<tr><td>'+esc(l.name)+'<small>'+esc(l.sku||'')+'</small></td><td class="num">'+l.sys+'</td><td><input name="c'+i+'" inputmode="decimal" value="'+(l.counted==null?'':l.counted)+'" style="width:6em"></td></tr>'}).join('');
  mkDlg(c.no+' · count','<p class="sub">Leave a line blank if it was not counted. Blank lines are not changed.</p>'+tbl(['Product','#System','Counted'],[rows])+'<div class="actions" style="justify-content:flex-start">'+mkBtn('mkCountSave','Save for later',id,'sm')+mkBtn('mkCountCancel','Cancel this count',id,'sm')+'</div>',async function(fd){
    var ls=c.lines.map(function(l,i){return {p:l.p,counted:fd.get('c'+i)}});await mkPost('count-save',{id:id,lines:ls});var j=await mkPost('count-post',{id:id});mkReset();toast(j.diffs+' difference(s) corrected, KES '+mkM(j.value)+'.')},{ok:'Post the count',wide:true});
  MK.countLines=c.lines
}

/* ---------- promotions ---------- */
function mkPromos(){
  var d=mkGet('catalog','catalog');if(!d)return '<div class="card"><p class="sub">Loading…</p></div>';
  var rows=(d.promos||[]).map(function(p){var names=(p.ps||[]).map(function(i){var x=mkProds().filter(function(y){return y.id===i})[0];return x?x.name:''}).filter(Boolean).concat(p.cats||[]).join(', ');return '<tr><td><b>'+esc(p.name)+'</b><small>'+esc(names)+'</small></td><td>'+(p.kind==='percent'?p.value+'% off':'KES '+mkM(p.value)+' off')+'</td><td>'+esc((p.from||'…')+' to '+(p.to||'…'))+(p.active===false?' · off':'')+'</td><td>'+mkBtn('mkPromoEdit','Edit',p.id)+'</td></tr>'}).join('');
  return mkCard('Promotions',rows?tbl(['Promotion','Discount','Dates',''],[rows]):'<p class="sub">No promotions. A promotion lowers the price at the till on its own, for the dates you choose.</p>',mkBtn('mkPromoEdit','Add promotion','','primary'))
}
function mkPromoEdit(id){
  var p=id?(MK.d.catalog.promos||[]).filter(function(x){return x.id===id})[0]:null;p=p||{kind:'percent',cats:[],ps:[]};var names=(p.ps||[]).map(function(i){var x=mkProds().filter(function(y){return y.id===i})[0];return x?((x.barcodes||[])[0]||x.name):''}).filter(Boolean).join('\n');
  mkDlg(id?'Edit promotion':'New promotion','<div class="formgrid"><label class="f">Name<input name="name" required maxlength="60" value="'+esc(p.name||'')+'"></label><label class="f">Kind<select name="kind"><option value="percent"'+(p.kind==='percent'?' selected':'')+'>Percent off</option><option value="amount"'+(p.kind==='amount'?' selected':'')+'>Amount off each</option></select></label><label class="f">Value<input name="value" inputmode="decimal" required value="'+esc(String(p.value||''))+'"></label><label class="f">From<input type="date" name="from" value="'+esc(p.from||'')+'"></label><label class="f">To<input type="date" name="to" value="'+esc(p.to||'')+'"></label><label class="chk"><input type="checkbox" name="active"'+(p.active===false?'':' checked')+'> Active</label></div>'+
   '<h3>Categories</h3><div>'+(mkC().cats||[]).map(function(c,i){return '<label class="chk"><input type="checkbox" name="cat'+i+'"'+((p.cats||[]).indexOf(c)>-1?' checked':'')+'> '+esc(c)+'</label>'}).join('')+'</div><label class="f">Products: one barcode or exact name per line<textarea name="ps" rows="5">'+esc(names)+'</textarea></label>',async function(fd){
    var cats=[];(mkC().cats||[]).forEach(function(c,i){if(fd.get('cat'+i))cats.push(c)});var ps=[];String(fd.get('ps')||'').split(/\n/).map(function(x){return x.trim()}).filter(Boolean).forEach(function(t){var x=mkLookup(t);if(!x)throw new Error('“'+t+'” is not a product.');ps.push(x.id)});
    await mkPost('promo-save',{id:id||undefined,data:{name:fd.get('name'),kind:fd.get('kind'),value:fd.get('value'),from:fd.get('from'),to:fd.get('to'),active:!!fd.get('active'),cats:cats,ps:ps}});mkReset();toast('Saved.')},{ok:'Save',wide:true})
}

/* ---------- shifts ---------- */
function mkShifts(){
  var d=mkGet('shifts','shifts',{from:todayS().slice(0,8)+'01'});if(!d)return '<div class="card"><p class="sub">Loading…</p></div>';if(d.error)return '<div class="card"><p class="sub">'+esc(d.error)+'</p></div>';
  var un=d.shifts.filter(function(s){return s.status==='closed'&&!s.posted}).length;
  var rows=d.shifts.map(function(s){var t=s.totals;return '<tr><td>'+esc(s.day)+'</td><td>'+esc(s.no)+'</td><td>'+esc(s.till)+'</td><td>'+esc(s.cashierName)+'</td><td class="num">'+(t?mkM(t.total):'')+'</td><td class="num">'+(s.expected!=null?mkM(s.expected):'')+'</td><td class="num">'+(s.counted!=null?mkM(s.counted):'')+'</td><td class="num"'+(s.variance?' style="color:#b00020"':'')+'>'+(s.variance!=null?mkM(s.variance):'')+'</td><td>'+(s.status==='open'?'<b>Open</b> '+mkBtn('mkShiftClose','Close',s.id):s.posted?'Posted':esc(s.unposted||'Not posted'))+'</td></tr>'}).join('');
  return mkCard('Shifts this month<small>'+d.shifts.length+'</small>',rows?tbl(['Date','Shift','Till','Cashier','#Takings','#Expected cash','#Counted','#Difference','Accounts'],[rows]):'<p class="sub">No shifts yet.</p>',un?mkBtn('mkRepost','Post '+un+' closed shift(s) to Accounts','','primary'):'')
}
function mkShiftClose(id){mkDlg('Close another person’s shift','<p class="sub">As manager you can close a shift that was left open. Count the drawer first.</p><div class="formgrid"><label class="f">Cash counted (KES)<input name="counted" inputmode="decimal" required></label><label class="f">Note<input name="note" maxlength="160"></label></div>',async function(fd){var r=await mkPost('shift-close',{id:id,counted:fd.get('counted'),note:fd.get('note')});mkReset();closeModal();mkZ(r.shift)},{ok:'Close shift'})}

/* ---------- setup ---------- */
function mkSetup(){
  var C=mkC();
  return mkCard('Shop setup','<form id="mkCfg"><div class="formgrid"><label class="f">Shop name on receipts<input name="name" maxlength="80" value="'+esc(C.name||'')+'"></label><label class="f">KRA PIN<input name="kraPin" maxlength="20" value="'+esc(C.kraPin||'')+'"></label><label class="f">VAT registration number<input name="vatNo" maxlength="20" value="'+esc(C.vatNo||'')+'"></label><label class="f">Standard VAT rate (%)<input name="vatRate" inputmode="decimal" value="'+esc(String(C.vatRate!=null?C.vatRate:16))+'"></label>'+
   '<label class="f">Receipt footer<input name="footer" maxlength="120" value="'+esc(C.footer||'')+'"></label><label class="f">Most discount a cashier may give (%)<input name="cashierDisc" inputmode="decimal" value="'+esc(String(C.cashierDisc||0))+'"></label><label class="f">Loyalty: one point for every KES<small>0 switches loyalty off</small><input name="earnPer" inputmode="decimal" value="'+esc(String(C.earnPer!=null?C.earnPer:100))+'"></label><label class="f">One point is worth (KES)<input name="pointValue" inputmode="decimal" value="'+esc(String(C.pointValue!=null?C.pointValue:1))+'"></label>'+
   '<label class="f">Tills<small>Separate with commas</small><input name="tills" value="'+esc((C.tills||[]).join(', '))+'"></label><label class="f">Categories<small>Separate with commas</small><input name="cats" value="'+esc((C.cats||[]).join(', '))+'"></label><label class="chk"><input type="checkbox" name="allowNegative"'+(C.allowNegative?' checked':'')+'> Allow selling when the system shows no stock</label></div><div class="actions"><button class="btn primary" type="submit">Save setup</button></div></form>'+
   '<p class="sub">Prices are VAT-inclusive, as on the shelf. Receipts show the VAT by class (S standard, Z zero rated, E exempt). This produces VAT-ready receipts and reports. It does not send invoices to KRA: confirm your e-invoicing (eTIMS) needs with KRA or your accountant. Takings post to Accounts when the shop accounts are mapped under Accounts.</p>')
}
async function mkSaveCfg(f){
  var fd=new FormData(f),g=function(k){return fd.get(k)};
  await mkPost('cfg-save',{data:{name:g('name'),kraPin:g('kraPin'),vatNo:g('vatNo'),vatRate:g('vatRate'),footer:g('footer'),cashierDisc:g('cashierDisc'),earnPer:g('earnPer'),pointValue:g('pointValue'),tills:g('tills'),cats:g('cats'),allowNegative:!!g('allowNegative')}});
  MK.cfg=null;MK.busy={};MK.d={};toast('Saved.');sched()
}

/* ---------- reports ---------- */
var MK_REPS=[
 {id:'mk_daily',name:'Shop: daily sales and gross profit',min:1,mk:1,f:'range'},{id:'mk_cashier',name:'Shop: sales by cashier',min:1,mk:1,f:'range'},{id:'mk_product',name:'Shop: sales by product',min:1,mk:1,f:'range'},{id:'mk_cat',name:'Shop: sales by category',min:1,mk:1,f:'range'},
 {id:'mk_vat',name:'Shop: VAT summary',min:1,mk:1,f:'range'},{id:'mk_tender',name:'Shop: takings by way of payment',min:1,mk:1,f:'range'},{id:'mk_shifts',name:'Shop: shifts and cash differences',min:1,mk:1,f:'range'},{id:'mk_voids',name:'Shop: voids and refunds',min:1,mk:1,f:'range'},
 {id:'mk_stockval',name:'Shop: stock valuation',min:1,mk:1,f:'asat'},{id:'mk_low',name:'Shop: low stock to reorder',min:1,mk:1,f:'asat'},{id:'mk_dead',name:'Shop: stock not sold in 30 days',min:1,mk:1,f:'asat'},
 {id:'mk_suppliers',name:'Shop: what we owe suppliers',min:1,mk:1,f:'asat'},{id:'mk_gr',name:'Shop: goods received',min:1,mk:1,f:'range'},{id:'mk_adj',name:'Shop: write-offs and adjustments',min:1,mk:1,f:'range'},
 {id:'mk_credit',name:'Shop: customers who owe',min:1,mk:1,f:'asat'},{id:'mk_loyalty',name:'Shop: loyalty points held',min:1,mk:1,f:'asat'}];
function mkRep(id){
  var k=id+'|'+ui.repFrom+'|'+ui.repTo,c=MK.rep[k];
  if(c)return c.d||{cols:['Report'],rows:[[c.e||'Loading…']]};
  MK.rep[k]={};mkPost('report',{id:id,from:ui.repFrom,to:ui.repTo}).then(function(j){MK.rep[k]={d:j};sched()}).catch(function(e){MK.rep[k]={e:e.message};sched()});
  return {cols:['Report'],rows:[['Loading the figures… press the report again in a moment.']]};
}

/* ---------- events ---------- */
document.addEventListener('change',function(ev){
  var t=ev.target;if(!t||!t.dataset)return;
  if(t.dataset.mkf!==undefined){MK.f[t.dataset.mkf]=t.value;render()}
  if(t.dataset.mkq!==undefined){var i=+t.dataset.mkq,v=parseFloat(t.value);if(v>0){MK.cart[i].qty=v}else MK.cart.splice(i,1);render()}
  if(t.dataset.mkd!==undefined){MK.cart[+t.dataset.mkd].disc=Math.max(0,Math.min(100,parseFloat(t.value)||0));render()}
});
document.addEventListener('input',function(ev){
  var t=ev.target;if(!t)return;
  if(t.id==='mkScan'){MK.f.scan=t.value}
  if(t.id==='mkCq')mkCustRes(t.value);
  if(t.closest&&t.closest('#dlgForm')&&document.querySelector('#mkPay'))mkPayLive();
  if(t.dataset&&t.dataset.mkf==='q'||t.dataset&&t.dataset.mkf==='cq'){MK.f[t.dataset.mkf]=t.value;var p=t.selectionStart,k=t.dataset.mkf;render();var n=document.querySelector('[data-mkf="'+k+'"]');if(n){n.focus();try{n.setSelectionRange(p,p)}catch(e){}}}
});
document.addEventListener('keydown',function(ev){
  var t=ev.target;
  if(t&&t.id==='mkScan'&&ev.key==='Enter'){ev.preventDefault();var v=t.value;MK.f.scan=v;mkFind(v);return}
  if(ev.key==='F2'&&ui.view==='market'&&ui.tab.mk==='till'&&!document.querySelector('#dlgForm')){ev.preventDefault();mkPayDlg()}
});
document.addEventListener('submit',function(ev){if(ev.target&&ev.target.id==='mkCfg'){ev.preventDefault();mkSaveCfg(ev.target).catch(function(e){toast(e.message)})}});
document.addEventListener('click',async function(ev){
  var b=ev.target.closest('[data-act^="mk"]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  try{
    if(a==='mkOpen'){await mkPost('shift-open',{till:$('#mkTillSel').value,float:$('#mkFloat').value});mkReset();toast('Shift opened.')}
    else if(a==='mkPick'){var p=mkProds().filter(function(x){return x.id===id})[0];if(p)mkAdd(p,MK.pendQty||1)}
    else if(a==='mkDel'){MK.cart.splice(+id,1);render()}
    else if(a==='mkClear'){mkClearCart();render()}
    else if(a==='mkPay')mkPayDlg();
    else if(a==='mkExact'||a==='mkExactMp'){var e=document.querySelector('#dlgForm [name='+(a==='mkExact'?'cash':'mpesa')+']');if(e){e.value=mkM(MK.payTotal).replace(/,/g,'');mkPayLive()}}
    else if(a==='mkRecent')await mkRecent();
    else if(a==='mkReprint'){var s=mkSaleById(id);if(s)mkPrint(mkRcptHtml(s,true))}
    else if(a==='mkPrintLast'){if(MK.last)mkPrint(mkRcptHtml(MK.last,true))}
    else if(a==='mkVoid'){closeModal();mkVoid(id)}else if(a==='mkRefund'){closeModal();mkRefund(id)}else if(a==='mkFindGo')await mkFindGo();
    else if(a==='mkShiftView')await mkShiftView();else if(a==='mkZPrint')mkZPrint();
    else if(a==='mkRefresh'){mkReset();toast('Products refreshed.')}
    else if(a==='mkFlush')await mkFlush();
    else if(a==='mkFailView')mkDlg('Sales the server refused','<p class="sub">These were made while offline and could not be accepted. Check each one against the till and enter it again if needed.</p>'+tbl(['Reason','#Total lines'],[MK.fail.map(function(f){return '<tr><td>'+esc(f.err)+'</td><td class="num">'+(f.body.lines||[]).length+'</td></tr>'}).join('')]),async function(){MK.fail=[];mkStore('mkf_'+(S.cfg.org||''),MK.fail);sched()},{ok:'Clear the list'});
    else if(a==='mkCust')mkCustPick();else if(a==='mkCustClear'){MK.cust=null;render()}
    else if(a==='mkCustSet'){MK.cust=mkCusts().filter(function(c){return c.id===id})[0]||null;closeModal();render()}
    else if(a==='mkCustNew'){closeModal();mkCustSave('',async function(j){MK.d={};var c=await mkPost('catalog',{});MK.d.catalog=c;MK.cust=c.customers.filter(function(x){return x.id===j.id})[0]||null})}
    else if(a==='mkCustAdd')mkCustSave('');else if(a==='mkCustEdit')mkCustSave(id);else if(a==='mkCustPay')await mkCustPayDlg();
    else if(a==='mkProdEdit')mkProdEdit(id);else if(a==='mkProdImport')mkProdImport();
    else if(a==='mkSupEdit')mkSupEdit(id);else if(a==='mkSupPay')mkSupPay(id);else if(a==='mkReceive')mkReceive();else if(a==='mkAdjust')mkAdjust();
    else if(a==='mkCountStart')mkCountStart();else if(a==='mkCount'){await mkCount(id)}
    else if(a==='mkCountSave'){var d=await mkPost('counts',{}),c=d.counts.filter(function(x){return x.id===id})[0],f=document.querySelector('#dlgForm');var ls=c.lines.map(function(l,i){return {p:l.p,counted:f.querySelector('[name=c'+i+']').value}});await mkPost('count-save',{id:id,lines:ls});toast('Saved. Open it again to carry on.');closeModal();mkReset()}
    else if(a==='mkCountCancel'){await mkPost('count-cancel',{id:id});closeModal();mkReset();toast('Cancelled.')}
    else if(a==='mkPromoEdit')mkPromoEdit(id);else if(a==='mkShiftClose')mkShiftClose(id);
    else if(a==='mkRepost'){var r=await mkPost('repost',{});mkReset();toast(r.posted+' shift(s) posted to Accounts'+(r.left?'; '+r.left+' still cannot be posted. Check the shop account mapping in Accounts.':'.'))}
  }catch(e){toast(e.message)}
});
