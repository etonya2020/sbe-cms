/* ================= stores and inventory: items, several stores, deliveries (purchases and fees in kind), issues, transfers between stores, supplier accounts ================= */
S.stk={};var stSubbed=0;
function stAccess(){return hasMod('stores')&&(hasRight('stores')||feAccess())}
function stWrite(){return hasMod('stores')&&hasRight('stores')}
function stInkindOn(){return hasMod('fees')&&hasMod('school')}
function stSubscribe(){if(stSubbed||!(stAccess()||prAccess()))return;stSubbed=1;db.collection('stk').onSnapshot(function(q){S.stk=mapDocs(q);sched()},function(){})}
function stAll(t){return Object.keys(S.stk).map(function(k){return S.stk[k]}).filter(function(x){return x.t===t})}
function stItems(all){return stAll('si').filter(function(x){return all||x.active!==false}).sort(function(a,b){return String(a.name).localeCompare(b.name)})}
function stSups(all){return stAll('sp').filter(function(x){return all||x.active!==false}).sort(function(a,b){return String(a.name).localeCompare(b.name)})}
function stGrns(){return stAll('sg').sort(function(a,b){return (b.date>a.date?1:b.date<a.date?-1:0)||(b.n||0)-(a.n||0)})}
function stIss(){return stAll('sx').sort(function(a,b){return (b.date>a.date?1:b.date<a.date?-1:0)||(b.n||0)-(a.n||0)})}
function stN(n){n=Math.round((+n||0)*1000)/1000;return n.toLocaleString('en-KE',{maximumFractionDigits:3})}
function stItem(id){return S.stk[id]&&S.stk[id].t==='si'?S.stk[id]:{name:'(removed item)',unit:''}}
function stBal(item,upto,store){var r=0,all=store===undefined||store==='*',sk=function(x){return x||''};
  stAll('sg').forEach(function(g){if(g.void||(upto&&g.date>upto)||(!all&&sk(g.store)!==store))return;(g.lines||[]).forEach(function(l){if(l.item===item)r+=l.qty})});
  stAll('sx').forEach(function(x){if(!x.void&&x.item===item&&(!upto||x.date<=upto)&&(all||sk(x.store)===store))r-=x.qty});
  if(!all)stAll('sm').forEach(function(m){if(m.void||(upto&&m.date>upto))return;(m.lines||[]).forEach(function(l){if(l.item===item){if(sk(m.to)===store)r+=l.qty;if(sk(m.from)===store)r-=l.qty}})});
  return Math.round(r*1000)/1000}
function stStores(all){return stAll('ss').filter(function(x){return all||x.active!==false}).sort(function(a,b){return String(a.name).localeCompare(b.name)})}
function stHasStores(){return stStores(true).length>0}
function stStoreName(id){return !id?'Main store':(S.stk[id]&&S.stk[id].name)||'(removed store)'}
function stStoreOpts(sel,allLabel){return (allLabel?'<option value="*">'+allLabel+'</option>':'')+'<option value=""'+(sel===''?' selected':'')+'>Main store</option>'+stStores().map(function(x){return '<option value="'+esc(x.id)+'"'+(sel===x.id?' selected':'')+'>'+esc(x.name)+'</option>'}).join('')}
function stTrfs(){return stAll('sm').sort(function(a,b){return (b.date>a.date?1:b.date<a.date?-1:0)||(b.n||0)-(a.n||0)})}
function stSupBal(sup,upto){var r=0;stAll('sg').forEach(function(g){if(!g.void&&g.kind==='purchase'&&g.sup===sup&&(!upto||g.date<=upto))r+=g.total});stAll('sy').forEach(function(p){if(!p.void&&p.sup===sup&&(!upto||p.date<=upto))r-=p.amt});return Math.round(r*100)/100}
function stCredit(grnId){return feEntries().filter(function(e){return e.grn===grnId&&!e.void})[0]||null}
function stWho(g){if(g.kind==='purchase'){var s=S.stk[g.sup];return s?s.name:'?'}var st=S.pu.st[g.stu]||{};return (g.from||st.guardian||'Parent')+' for '+(st.name||'?')+(st.adm?' ('+st.adm+')':'')}
function stLines(g){return (g.lines||[]).map(function(l){var it=stItem(l.item);return stN(l.qty)+' '+it.unit+' '+it.name}).join(', ')}
function vStores(){
  stSubscribe();if(feAccess())feSubscribe();
  var w=stWrite(),tabs=[['ov','Stock'],['gr','Deliveries']].concat(stInkindOn()?[['ik','Fees in kind']]:[]).concat([['is','Issues']]).concat(w||stHasStores()?[['tr','Transfers']]:[]).concat(w?[['ss','Stores'],['it','Items']]:[]).concat(hasMod('procure')?[]:[['su','Suppliers']]),tab=ui.tab.st;
  if(!tabs.some(function(t){return t[0]===tab}))tab='ov';
  return head('Stores and inventory','Stock in each store, deliveries, issues and transfers'+(stInkindOn()?', and fees paid in kind':''),opsTabs('st',tabs,tab))+({ov:stOv,gr:stGr,ik:stIk,is:stIs,tr:stTr,ss:stSs,it:stIt,su:stSu}[tab])();
}
function stOv(){
  var items=stItems(true),low=0,val=0,sel=stHasStores()?(ui.stStore==null?'*':ui.stStore):'*';
  var rows=items.map(function(it){var b=stBal(it.id,'',sel),lowF=it.reorder>0&&b<=it.reorder&&it.active!==false;if(lowF)low++;val+=Math.max(0,b)*(it.val||0);
    return '<tr><td><b>'+esc(it.name)+'</b><small>'+esc(it.cat||'')+(it.active===false?' · inactive':'')+'</small></td><td>'+esc(it.unit)+'</td><td class="num"><b>'+stN(b)+'</b></td><td class="num">'+(it.reorder?stN(it.reorder):'')+'</td><td class="num">'+feM(b*(it.val||0))+'</td><td>'+(lowF?'<span class="pill warn"><i></i>Re-order</span>':'')+'</td></tr>'}).join('');
  var bar=(stHasStores()?'<div class="filters"><select data-bind="stStore" aria-label="Store">'+stStoreOpts(sel,'All stores together')+'</select></div>':'')+(stWrite()?'<div class="actions"><button class="btn primary" data-act="stRecv">Receive goods</button><button class="btn" data-act="stIssue">Issue stock</button>'+(stInkindOn()?'<button class="btn" data-act="stRecvInk">Receive fees in kind</button>':'')+(stHasStores()?'<button class="btn" data-act="stTrf">Move between stores</button>':'')+'</div>':'');
  return bar+'<div class="stats">'+stat('Items',items.filter(function(i){return i.active!==false}).length,'in the catalogue')+stat('To re-order',low,low?'at or below the re-order level':'none')+stat('Stock value',(S.cfg.currency||'')+' '+feM(val),'at the value per unit')+'</div>'+
   (items.length?tbl(['Item','Unit','#In stock','#Re-order at','#Value',''],[rows]):'<div class="card empty"><p>No items yet.'+(stWrite()?' Open the Items tab to add them, for example maize, beans and firewood.':'')+'</p></div>');
}
function stGrnRow(g,ik){
  var cr=g.kind==='inkind'?stCredit(g.id):null,w=stWrite();
  var st=g.void?'<span class="pill off"><i></i>Void</span>':g.kind==='inkind'?(cr?'<span class="pill on"><i></i>Credited '+esc(cr.no||'')+'</span>':'<span class="pill warn"><i></i>Not yet credited to fees</span>'):'';
  var acts='<button class="btn sm" data-act="stGrnPrint" data-id="'+esc(g.id)+'">Print</button>';
  if(!g.void&&g.kind==='inkind'&&!cr&&feAccess())acts+=' <button class="btn sm primary" data-act="stCreditFee" data-id="'+esc(g.id)+'">Credit to fees</button>';
  if(cr)acts+=' <button class="btn sm" data-act="feRcpt" data-id="'+esc(cr.id)+'">Fee receipt</button>';
  if(w&&!g.void)acts+=' <button class="btn sm warn" data-act="stVoid" data-id="'+esc(g.id)+'">Void</button>';
  return '<tr><td class="mono">'+esc(g.date)+'</td><td class="mono">'+esc(g.no||'')+'<small>'+(g.kind==='inkind'?'Fees in kind':'Purchase')+'</small></td><td>'+esc(stWho(g))+'<small>'+(stHasStores()?esc(stStoreName(g.store))+' · ':'')+(g.po&&S.stk[g.po]?esc(S.stk[g.po].no)+' · ':'')+(g.dnote?'Delivery note '+esc(g.dnote):'')+(g.inv?(g.dnote?' · ':'')+'Invoice '+esc(g.inv):'')+'</small></td><td>'+esc(stLines(g))+'</td><td class="num">'+feM(g.total)+'</td><td>'+st+'</td><td style="text-align:right;white-space:nowrap">'+acts+'</td></tr>';
}
function stGr(){
  var L=stGrns(),q=String(ui.stQ||'').toLowerCase().trim();if(q)L=L.filter(function(g){return (g.no+' '+stWho(g)+' '+stLines(g)+' '+(g.dnote||'')+' '+(g.inv||'')).toLowerCase().indexOf(q)>-1});
  return '<div class="filters"><input id="stq" data-bind="stQ" type="search" placeholder="Search number, supplier, item, invoice" value="'+esc(ui.stQ||'')+'">'+(stWrite()?'<button class="btn primary" data-act="stRecv">Receive goods</button>':'')+'</div>'+
   (L.length?tbl(['Date','No','From','Items','#Value','',''],[L.slice(0,300).map(function(g){return stGrnRow(g)}).join('')]):'<div class="card empty"><p>No deliveries yet.</p></div>');
}
function stIk(){
  var L=stGrns().filter(function(g){return g.kind==='inkind'}),pend=L.filter(function(g){return !g.void&&!stCredit(g.id)}),tot=0;
  L.forEach(function(g){if(!g.void)tot+=g.total});
  return '<div class="note"><span>A parent can pay fees with goods such as maize, beans or firewood. The storekeeper records the delivery against the student, the goods go into stock, and the bursar credits the value to the fee account. The receipt says <b>paid in kind</b> and lists the items supplied.</span></div>'+
   (stWrite()?'<div class="actions"><button class="btn primary" data-act="stRecvInk">Receive fees in kind</button></div>':'')+
   '<div class="stats">'+stat('Received in kind',L.filter(function(g){return !g.void}).length,'deliveries')+stat('Value',(S.cfg.currency||'')+' '+feM(tot),'of fees paid in goods')+stat('Awaiting credit',pend.length,pend.length?'not yet on the fee account':'all credited')+'</div>'+
   (L.length?tbl(['Date','No','From','Items','#Value','',''],[L.slice(0,300).map(function(g){return stGrnRow(g,1)}).join('')]):'<div class="card empty"><p>No fees received in kind yet.</p></div>');
}
function stIs(){
  var L=stIss(),rows=L.slice(0,300).map(function(x){var it=stItem(x.item);return '<tr><td class="mono">'+esc(x.date)+'</td><td class="mono">'+esc(x.no||'')+'</td><td><b>'+esc(it.name)+'</b></td><td class="num">'+stN(x.qty)+' '+esc(it.unit)+'</td><td>'+esc(x.to)+'<small>'+(stHasStores()?esc(stStoreName(x.store))+' · ':'')+(x.req&&S.stk[x.req]?esc(S.stk[x.req].no)+' · ':'')+esc(x.note||'')+'</small></td><td>'+esc((S.staff[x.by]||{}).name||x.by||'')+'</td><td>'+(x.void?'<span class="pill off"><i></i>Void</span>':(stWrite()?'<button class="btn sm warn" data-act="stVoid" data-id="'+esc(x.id)+'">Void</button>':''))+'</td></tr>'}).join('');
  return (stWrite()?'<div class="actions"><button class="btn primary" data-act="stIssue">Issue stock</button></div>':'')+(L.length?tbl(['Date','No','Item','#Quantity','Issued to','By',''],[rows]):'<div class="card empty"><p>Nothing issued yet.</p></div>');
}
function stTr(){
  var L=stTrfs(),rows=L.slice(0,300).map(function(m){return '<tr><td class="mono">'+esc(m.date)+'</td><td class="mono">'+esc(m.no||'')+'</td><td>'+esc(stStoreName(m.from))+' → '+esc(stStoreName(m.to))+'</td><td>'+esc(stLines(m))+'<small>'+esc(m.note||'')+'</small></td><td>'+esc((S.staff[m.by]||{}).name||'')+'</td><td style="text-align:right;white-space:nowrap">'+(m.void?'<span class="pill off"><i></i>Void</span>':'<button class="btn sm" data-act="stTrfPrint" data-id="'+esc(m.id)+'">Print</button>'+(stWrite()?' <button class="btn sm warn" data-act="stVoid" data-id="'+esc(m.id)+'">Void</button>':''))+'</td></tr>'}).join('');
  return (stWrite()?'<div class="actions"><button class="btn primary" data-act="stTrf">New transfer</button></div>':'')+(L.length?tbl(['Date','No','Stores','Items','By',''],[rows]):'<div class="card empty"><p>No transfers yet.'+(stHasStores()?'':' Add a second store first (Stores tab).')+'</p></div>');
}
function stSs(){
  var rows='<tr><td><b>Main store</b></td><td></td><td>'+stItems().filter(function(i){return stBal(i.id,'','')>0}).length+' items in stock</td><td></td></tr>'+stStores(true).map(function(x){return '<tr><td><b>'+esc(x.name)+'</b>'+(x.active===false?' <span class="pill off"><i></i>Inactive</span>':'')+'</td><td>'+esc(x.keeper||'')+'</td><td>'+esc(x.where||'')+'<small>'+stItems().filter(function(i){return stBal(i.id,'',x.id)>0}).length+' items in stock</small></td><td style="text-align:right"><button class="btn sm" data-act="stStoreEdit" data-id="'+esc(x.id)+'">Edit</button></td></tr>'}).join('');
  return '<div class="actions"><button class="btn primary" data-act="stStoreEdit">Add store</button></div>'+tbl(['Store','Keeper','Place',''],[rows])+'<p class="sub">Use separate stores for the kitchen store, dormitory store, farm store and so on. Goods are received into one store and moved between stores with a transfer, so the stock in each store is always known.</p>';
}
function stStoreDlg(id){
  var x=id?S.stk[id]:null;
  openModal(x?'Edit store':'Add store','<div class="formgrid"><label class="f">Store name<input name="name" required maxlength="80" value="'+esc(x?x.name:'')+'"></label><label class="f">Storekeeper<input name="keeper" maxlength="60" value="'+esc(x?x.keeper||'':'')+'"></label><label class="f">Place<input name="where" maxlength="80" value="'+esc(x?x.where||'':'')+'"></label></div><label class="chk"><input type="checkbox" name="active"'+(!x||x.active!==false?' checked':'')+'> Active</label>',
   async function(fd){try{await put('stk/'+(x?x.id:'ss_'+uid()),{t:'ss',name:String(fd.get('name')).trim(),keeper:String(fd.get('keeper')||'').trim(),where:String(fd.get('where')||'').trim(),active:!!fd.get('active')});closeModal();toast('Saved.')}catch(e){fail(e)}});
}
function stTrfDlg(){
  var items=stItems();if(!items.length){toast('Add the items first (Items tab).');return}if(!stHasStores()){toast('Add a second store first (Stores tab).');return}
  var lines='';for(var i=0;i<6;i++)lines+='<div class="row3" style="align-items:end"><label class="f">'+(i?'':'Item')+'<select name="it'+i+'" id="stTi'+i+'"><option value=""></option>'+opts(items,'',function(x){return x.id},function(x){return x.name+' ('+x.unit+')'})+'</select></label><label class="f">'+(i?'':'Quantity')+'<input name="qty'+i+'" type="number" min="0" step="any"></label><label class="f">'+(i?'':'In the sending store')+'<input id="stTh'+i+'" readonly tabindex="-1"></label></div>';
  openModal('Move stock between stores','<div class="formgrid"><label class="f">From<select name="from" id="stTrFrom">'+stStoreOpts('')+'</select></label><label class="f">To<select name="to" id="stTrTo">'+stStoreOpts('').replace(' selected','')+'</select></label><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label></div><h3 style="margin:10px 0 4px">Goods moved</h3>'+lines+'<label class="f">Note<input name="note" maxlength="300"></label>',
   async function(fd){var ls=[];for(var i=0;i<6;i++){var it=fd.get('it'+i),q=Number(fd.get('qty'+i));if(!it&&!q)continue;if(!it||!(q>0)){toast('Line '+(i+1)+': choose the item and a quantity.');return}ls.push({item:it,qty:q})}
     if(!ls.length){toast('Add at least one item.');return}var id='sm_'+uid();
     try{await put('stk/'+id,{t:'sm',date:fd.get('date'),from:fd.get('from')||'',to:fd.get('to')||'',lines:ls,note:String(fd.get('note')||'').trim()});closeModal();toast('Moved.');setTimeout(function(){stTrfPrint(id)},400)}catch(e){fail(e)}},{ok:'Move stock',wide:true});
}
function stTrfPrint(id){
  var m=S.stk[id];if(!m)return;
  var tr=(m.lines||[]).map(function(l){var it=stItem(l.item);return '<tr style="border-bottom:1px solid #ccc"><td>'+esc(it.name)+'</td><td style="text-align:right">'+stN(l.qty)+' '+esc(it.unit)+'</td></tr>'}).join('');
  feSheet('<div style="font:13px/1.45 system-ui,sans-serif;color:#111;max-width:680px;margin:0 auto;padding:10px;border:2px solid '+(curBrand().accent||'#0B2A5B')+'">'+feHeader('STORES TRANSFER NOTE')+'<div style="display:flex;justify-content:space-between;margin:10px 0"><div>No: <b>'+esc(m.no||'')+'</b></div><div>Date: <b>'+esc(m.date)+'</b></div></div><p>From: <b>'+esc(stStoreName(m.from))+'</b><br>To: <b>'+esc(stStoreName(m.to))+'</b></p><table style="width:100%;border-collapse:collapse"><thead><tr style="text-align:left;border-bottom:2px solid #333"><th>Item</th><th style="text-align:right">Quantity</th></tr></thead><tbody>'+tr+'</tbody></table>'+(m.note?'<p>'+esc(m.note)+'</p>':'')+'<div style="display:flex;justify-content:space-between;margin-top:26px;gap:10px"><div style="border-top:1px solid #333;padding-top:3px;flex:1">Sent by: '+esc((S.staff[m.by]||{}).name||'')+'</div><div style="border-top:1px solid #333;padding-top:3px;flex:1">Received by (receiving store)</div></div>'+feFoot()+'</div>');
}
function stIt(){
  var rows=stItems(true).map(function(it){return '<tr><td><b>'+esc(it.name)+'</b></td><td>'+esc(it.cat||'')+'</td><td>'+esc(it.unit)+'</td><td class="num">'+feM(it.val||0)+'</td><td class="num">'+(it.reorder?stN(it.reorder):'')+'</td><td>'+(it.active===false?'<span class="pill off"><i></i>Inactive</span>':'')+'</td><td style="text-align:right"><button class="btn sm" data-act="stItemEdit" data-id="'+esc(it.id)+'">Edit</button></td></tr>'}).join('');
  return '<div class="actions"><button class="btn primary" data-act="stItemEdit">Add item</button><button class="btn" data-act="stStarter">Add common items (maize, beans, firewood...)</button></div>'+(rows?tbl(['Item','Category','Unit','#Value per unit','#Re-order level','',''],[rows]):'<div class="card empty"><p>No items yet.</p></div>')+'<p class="sub">The value per unit is what the school credits a parent for one unit of the item (for example KES 60 for a kilogram of beans). It can be changed on each delivery.</p>';
}
function stSupWrite(){return stWrite()||prWrite()}
function stSu(){
  var rows=stSups(true).map(function(s){var b=stSupBal(s.id);return '<tr><td><b>'+esc(s.name)+'</b><small>'+esc(s.phone||'')+(s.pin?' · PIN '+esc(s.pin):'')+'</small></td><td class="num"><b>'+feM(b)+'</b></td><td>'+(s.active===false?'<span class="pill off"><i></i>Inactive</span>':'')+'</td><td style="text-align:right;white-space:nowrap">'+(stSupWrite()?'<button class="btn sm primary" data-act="stSupPay" data-id="'+esc(s.id)+'">Pay</button> ':'')+'<button class="btn sm" data-act="stSupStmt" data-id="'+esc(s.id)+'">Statement</button>'+(stSupWrite()?' <button class="btn sm" data-act="stSupEdit" data-id="'+esc(s.id)+'">Edit</button>':'')+'</td></tr>'}).join('');
  return (stSupWrite()?'<div class="actions"><button class="btn primary" data-act="stSupEdit">Add supplier</button></div>':'')+(rows?tbl(['Supplier','#We owe','','' ],[rows]):'<div class="card empty"><p>No suppliers yet.</p></div>');
}
/* ---------- dialogs ---------- */
function stItemDlg(id){
  var it=id?S.stk[id]:null;
  openModal(it?'Edit item':'Add item','<div class="formgrid"><label class="f">Item name<input name="name" required maxlength="80" value="'+esc(it?it.name:'')+'"></label><label class="f">Unit<small>kg, bag, litre, bundle, piece</small><input name="unit" list="stUnits" maxlength="20" value="'+esc(it?it.unit:'kg')+'"></label><label class="f">Category<input name="cat" list="stCats" maxlength="40" value="'+esc(it?it.cat||'':'')+'"></label><label class="f">Value per unit ('+esc(S.cfg.currency||'')+')<small>Used for fees paid in kind and the stock value</small><input name="val" type="number" min="0" step="0.01" value="'+esc(it?it.val||0:'')+'"></label><label class="f">Re-order level<small>Warn when stock falls to this</small><input name="reorder" type="number" min="0" step="any" value="'+esc(it?it.reorder||0:'')+'"></label></div><datalist id="stUnits"><option>kg</option><option>bag</option><option>litre</option><option>bundle</option><option>load</option><option>piece</option><option>tin</option><option>crate</option></datalist><datalist id="stCats"><option>Food</option><option>Firewood and fuel</option><option>Cleaning</option><option>Stationery</option><option>Maintenance</option></datalist><label class="chk"><input type="checkbox" name="active"'+(!it||it.active!==false?' checked':'')+'> Active</label>',
   async function(fd){try{await put('stk/'+(it?it.id:'si_'+uid()),{t:'si',name:String(fd.get('name')).trim(),unit:String(fd.get('unit')||'').trim(),cat:String(fd.get('cat')||'').trim(),val:Number(fd.get('val'))||0,reorder:Number(fd.get('reorder'))||0,active:!!fd.get('active')});closeModal();toast('Saved.')}catch(e){fail(e)}},{wide:true});
}
function stSupDlg(id){
  var s=id?S.stk[id]:null;
  openModal(s?'Edit supplier':'Add supplier','<div class="formgrid"><label class="f">Supplier name<input name="name" required maxlength="80" value="'+esc(s?s.name:'')+'"></label><label class="f">Phone<input name="phone" maxlength="30" value="'+esc(s?s.phone||'':'')+'"></label><label class="f">KRA PIN<input name="pin" maxlength="20" value="'+esc(s?s.pin||'':'')+'"></label></div><label class="f">Note<input name="note" maxlength="200" value="'+esc(s?s.note||'':'')+'"></label><label class="chk"><input type="checkbox" name="active"'+(!s||s.active!==false?' checked':'')+'> Active</label>',
   async function(fd){try{await put('stk/'+(s?s.id:'sp_'+uid()),{t:'sp',name:String(fd.get('name')).trim(),phone:String(fd.get('phone')||'').trim(),pin:String(fd.get('pin')||'').trim(),note:String(fd.get('note')||'').trim(),active:!!fd.get('active')});closeModal();toast('Saved.')}catch(e){fail(e)}});
}
var ST_LINES=8;
function stRecvDlg(kind,stuId){
  var items=stItems();if(!items.length){toast('Add the items first (Items tab).');return}
  var ink=kind==='inkind',stu=stuId?S.pu.st[stuId]:null;
  if(!ink&&!stSups().length){toast('Add the supplier first (Suppliers tab).');return}
  var lines='';for(var i=0;i<ST_LINES;i++)lines+='<div class="row3" style="align-items:end"><label class="f">'+(i?'':'Item')+'<select name="it'+i+'" id="stIt'+i+'" data-line="'+i+'"><option value="">'+(i?'':'Choose item')+'</option>'+opts(items,'',function(x){return x.id},function(x){return x.name+' ('+x.unit+')'})+'</select></label><label class="f">'+(i?'':'Quantity')+'<input name="qty'+i+'" type="number" min="0" step="any" id="stQty'+i+'"></label><label class="f">'+(i?'':ink?'Value per unit':'Price per unit')+'<input name="pr'+i+'" type="number" min="0" step="0.01" id="stPr'+i+'"></label></div>'
  var stSel=stHasStores()?'<label class="f">Into store<select name="store">'+stStoreOpts('')+'</select></label>':'',poSel=!ink&&prAccess()?'<label class="f">Against purchase order<small>Optional. Fills in the supplier and the goods still to come</small><select name="po" id="stPo"><option value="">Not against an order</option>'+prOpenOrders().map(function(o){return '<option value="'+esc(o.id)+'">'+esc(o.no+' · '+((S.stk[o.sup]||{}).name||'?'))+'</option>'}).join('')+'</select></label>':'';
  var who=ink?'<label class="f">Student whose fees this pays<small>Type the admission number or name and choose</small><input name="stu" list="stStuList" required autocomplete="off" value="'+esc(stu?(stu.adm||'')+' — '+stu.name:'')+'"></label><datalist id="stStuList">'+scStudents('').map(function(s){return '<option value="'+esc((s.adm||'')+' — '+s.name)+'">'+esc(scName(S.sc.cl,s.cls))+'</option>'}).join('')+'</datalist><label class="f">Brought by<small>Parent or guardian</small><input name="bringer" maxlength="80" value="'+esc(stu?stu.guardian||'':'')+'"></label>':'<label class="f">Supplier<select name="sup" required><option value="">Choose supplier</option>'+opts(stSups(),'',function(x){return x.id},function(x){return x.name})+'</select></label>';
  openModal(ink?'Receive fees in kind':'Receive goods from a supplier','<div class="formgrid">'+poSel+who+stSel+'<label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label><label class="f">Delivery note no.<small>'+(ink?'Optional':'From the supplier. Give this or the invoice number')+'</small><input name="dnote" maxlength="40"></label>'+(ink?'':'<label class="f">Invoice no.<input name="inv" maxlength="40"></label>')+'</div><h3 style="margin:10px 0 4px">Goods received</h3>'+lines+'<label class="f">Note<input name="note" maxlength="300"></label><p class="sub">'+(ink?'The value of the goods is credited to the student\'s fee account and a receipt marked "paid in kind" lists the items supplied.':'The goods are added to stock and the invoice is added to the supplier\'s account.')+'</p>',
   async function(fd){
     var ls=[];for(var i=0;i<ST_LINES;i++){var it=fd.get('it'+i),q=Number(fd.get('qty'+i));if(!it&&!q)continue;if(!it||!(q>0)){toast('Line '+(i+1)+': choose the item and a quantity.');return}ls.push({item:it,qty:q,price:Number(fd.get('pr'+i))||0})}
     if(!ls.length){toast('Add at least one item.');return}
     var g={t:'sg',kind:kind,store:fd.get('store')||'',date:fd.get('date'),dnote:String(fd.get('dnote')||'').trim(),lines:ls,note:String(fd.get('note')||'').trim()};
     if(ink){var tx=String(fd.get('stu')||'').trim().toLowerCase(),m=scStudents('').filter(function(s){return ((s.adm||'')+' — '+s.name).toLowerCase()===tx})[0];if(!m)m=scStudents('').filter(function(s){return String(s.adm||'').toLowerCase()===tx||s.name.toLowerCase()===tx})[0];if(!m){toast('Choose the student from the list.');return}g.stu=m.id;g.from=String(fd.get('bringer')||'').trim()}
     else{g.sup=fd.get('sup');g.inv=String(fd.get('inv')||'').trim();if(fd.get('po'))g.po=fd.get('po')}
     var id='sg_'+uid();
     try{await put('stk/'+id,g)}catch(e){fail(e);return}
     closeModal();var no='';try{var sn=await db.doc('stk/'+id).get();if(sn&&sn.exists){g=Object.assign({id:id},sn.data());no=g.no}}catch(e2){}
     if(ink){
       if(feAccess()){await stCreditFee(id,true)}
       else toast('Received '+no+'. The bursar will credit it to the fee account.');
     }else{toast('Received '+no+'.');setTimeout(function(){stGrnPrint(id)},300)}
   },{ok:'Save delivery',wide:true});
}
async function stCreditFee(grnId,quiet){
  var g=S.stk[grnId];if(!g){var sn=await db.doc('stk/'+grnId).get();g=sn&&sn.exists?Object.assign({id:grnId},sn.data()):null}
  if(!g)return;if(stCredit(grnId)){toast('Already credited.');return}
  var eid='fp_'+uid();
  try{await put('feepay/'+eid,{t:'fe',type:'pay',method:'In kind',grn:grnId,stu:g.stu,amt:g.total,date:g.date,yr:+String(g.date).slice(0,4),term:feTermNow(),note:''});
    var s2=await db.doc('feepay/'+eid).get(),d=Object.assign({id:eid},s2.data?s2.data():{});auditLog('Fees paid in kind',(d.no||'')+' '+g.no);toast('Credited '+feM(g.total)+' to the fee account ('+(d.no||'')+').');setTimeout(function(){feReceiptPrint(d)},300)}
  catch(e){fail(e)}
}
function stIssueOpts(store){return opts(stItems().filter(function(i){return stBal(i.id,'',store)>0}),'',function(x){return x.id},function(x){return x.name+' — '+stN(stBal(x.id,'',store))+' '+x.unit+' in stock'})}
function stIssueDlg(){
  if(!stItems().some(function(i){return stBal(i.id)>0})){toast('Nothing is in stock to issue.');return}
  var reqs=prApprovedReqs();
  openModal('Issue stock','<div class="formgrid">'+(stHasStores()?'<label class="f">From store<select name="store" id="stIsStore">'+stStoreOpts('')+'</select></label>':'')+(reqs.length?'<label class="f">Against requisition<small>Optional. Only approved requisitions</small><select name="req" id="stIsReq"><option value="">Not against a requisition</option>'+reqs.map(function(r){return '<option value="'+esc(r.id)+'">'+esc(r.no+' · '+r.dept)+'</option>'}).join('')+'</select></label>':'')+'<label class="f">Item<select name="item" id="stIsItem" required>'+stIssueOpts('')+'</select></label><label class="f">Quantity<input name="qty" id="stIsQty" type="number" min="0" step="any" required></label><label class="f">Issued to<input name="issuedto" id="stIsTo" list="stTo" required maxlength="80"></label><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label></div><datalist id="stTo"><option>Kitchen</option><option>Dormitory</option><option>Sick bay</option><option>Maintenance</option><option>Office</option></datalist><label class="f">Note<input name="note" maxlength="300"></label>',
   async function(fd){try{var d={t:'sx',store:fd.get('store')||'',item:fd.get('item'),qty:Number(fd.get('qty')),to:String(fd.get('issuedto')).trim(),date:fd.get('date'),note:String(fd.get('note')||'').trim()};if(fd.get('req'))d.req=fd.get('req');await put('stk/sx_'+uid(),d);closeModal();toast('Issued.')}catch(e){fail(e)}},{ok:'Issue'});
}
function stSupPayDlg(id){
  var s=S.stk[id];if(!s)return;
  openModal('Pay '+s.name,'<p class="sub">We owe '+esc(s.name)+' <b>'+(S.cfg.currency||'')+' '+feM(stSupBal(id))+'</b></p><div class="formgrid"><label class="f">Amount<input name="amt" type="number" min="1" step="0.01" required></label><label class="f">Paid by<select name="method">'+opts(['Cash','M-Pesa','Bank','Cheque','Other'],'Bank',function(x){return x},function(x){return x})+'</select></label><label class="f">Reference<input name="ref" maxlength="60"></label><label class="f">Invoice paid<input name="inv" maxlength="40"></label><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label></div><label class="f">Note<input name="note" maxlength="300"></label>',
   async function(fd){try{await put('stk/sy_'+uid(),{t:'sy',sup:id,amt:Number(fd.get('amt')),method:fd.get('method'),ref:String(fd.get('ref')||'').trim(),inv:String(fd.get('inv')||'').trim(),date:fd.get('date'),note:String(fd.get('note')||'').trim()});closeModal();toast('Payment recorded.')}catch(e){fail(e)}},{ok:'Record payment'});
}
function stSupLedger(id){
  var rows=[];stAll('sg').forEach(function(g){if(g.sup===id&&g.kind==='purchase'&&!g.void)rows.push({d:g.date,t:g.at||0,ref:g.no+(g.inv?' · invoice '+g.inv:'')+(g.dnote?' · DN '+g.dnote:''),dr:g.total,cr:0,what:stLines(g)})});
  stAll('sy').forEach(function(p){if(p.sup===id&&!p.void)rows.push({d:p.date,t:p.at||0,ref:p.no+' · '+p.method+(p.ref?' '+p.ref:''),dr:0,cr:p.amt,what:'Payment'+(p.inv?' of invoice '+p.inv:'')})});
  rows.sort(function(a,b){return a.d<b.d?-1:a.d>b.d?1:a.t-b.t});var bal=0;rows.forEach(function(r){bal+=r.dr-r.cr;r.bal=bal});return rows;
}
function stSupStmt(id){
  var s=S.stk[id],rows=stSupLedger(id);
  var h=rows.map(function(r){return '<tr><td class="mono">'+esc(r.d)+'</td><td>'+esc(r.ref)+'<small>'+esc(r.what)+'</small></td><td class="num">'+(r.dr?feM(r.dr):'')+'</td><td class="num">'+(r.cr?feM(r.cr):'')+'</td><td class="num">'+feM(r.bal)+'</td></tr>'}).join('');
  openModal('Statement: '+s.name,(rows.length?tbl(['Date','Details','#Invoiced','#Paid','#Balance'],[h]):'<p class="sub">Nothing yet.</p>')+'<p><b>We owe: '+(S.cfg.currency||'')+' '+feM(stSupBal(id))+'</b></p><div class="actions"><button type="button" class="btn" data-act="stSupPrint" data-id="'+esc(id)+'">Print statement</button></div>',null,{wide:true});
}
function stSupPrint(id){
  var s=S.stk[id],rows=stSupLedger(id);
  feSheet('<div style="font:13px/1.45 system-ui,sans-serif;color:#111;max-width:720px;margin:0 auto;padding:10px">'+feHeader('SUPPLIER STATEMENT')+'<p><b>'+esc(s.name)+'</b>'+(s.pin?' · PIN '+esc(s.pin):'')+'<br>As at '+esc(todayS())+'</p><table style="width:100%;border-collapse:collapse"><thead><tr style="text-align:left;border-bottom:2px solid #333"><th>Date</th><th>Details</th><th style="text-align:right">Invoiced</th><th style="text-align:right">Paid</th><th style="text-align:right">Balance</th></tr></thead><tbody>'+rows.map(function(r){return '<tr style="border-bottom:1px solid #ccc"><td>'+esc(r.d)+'</td><td>'+esc(r.ref)+' '+esc(r.what)+'</td><td style="text-align:right">'+(r.dr?feM(r.dr):'')+'</td><td style="text-align:right">'+(r.cr?feM(r.cr):'')+'</td><td style="text-align:right">'+feM(r.bal)+'</td></tr>'}).join('')+'</tbody></table><p><b>Balance owed: '+(S.cfg.currency||'')+' '+feM(stSupBal(id))+'</b></p>'+feFoot()+'</div>');
}
function stGrnPrint(id){
  var g=S.stk[id];if(!g)return;var ink=g.kind==='inkind',cur=S.cfg.currency||'';
  var tr=(g.lines||[]).map(function(l){var it=stItem(l.item);return '<tr style="border-bottom:1px solid #ccc"><td>'+esc(it.name)+'</td><td style="text-align:right">'+stN(l.qty)+' '+esc(it.unit)+'</td><td style="text-align:right">'+feM(l.price)+'</td><td style="text-align:right">'+feM(l.qty*l.price)+'</td></tr>'}).join('');
  feSheet('<div style="font:13px/1.45 system-ui,sans-serif;color:#111;max-width:680px;margin:0 auto;padding:10px;border:2px solid '+(curBrand().accent||'#0B2A5B')+'">'+feHeader('GOODS RECEIVED NOTE'+(ink?' · FEES IN KIND':''))+'<div style="display:flex;justify-content:space-between;margin:10px 0"><div>GRN no: <b>'+esc(g.no||'')+'</b></div><div>Date: <b>'+esc(g.date)+'</b></div></div><p>'+(ink?'Received from: ':'Supplier: ')+'<b>'+esc(stWho(g))+'</b>'+(g.dnote?'<br>Delivery note: <b>'+esc(g.dnote)+'</b>':'')+(g.inv?'<br>Invoice: <b>'+esc(g.inv)+'</b>':'')+'</p><table style="width:100%;border-collapse:collapse"><thead><tr style="text-align:left;border-bottom:2px solid #333"><th>Item</th><th style="text-align:right">Quantity</th><th style="text-align:right">'+(ink?'Value per unit':'Price')+'</th><th style="text-align:right">Total</th></tr></thead><tbody>'+tr+'</tbody></table><p style="text-align:right"><b>Total '+(ink?'value credited to fees: ':'')+cur+' '+feM(g.total)+'</b></p>'+(g.note?'<p>'+esc(g.note)+'</p>':'')+'<div style="display:flex;justify-content:space-between;margin-top:26px"><div style="border-top:1px solid #333;padding-top:3px;min-width:170px">Received by (storekeeper): '+esc((S.staff[g.by]||{}).name||'')+'</div><div style="border-top:1px solid #333;padding-top:3px;min-width:140px">'+(ink?'Parent signature':'Delivered by')+'</div></div>'+feFoot()+'</div>');
}
async function stVoid(id){
  var r=S.stk[id];if(!r)return;var why=prompt('Why is this being voided? (required)');if(!why||!why.trim())return;
  try{await db.doc('stk/'+id).update({void:true,voidWhy:why.trim()});auditLog('Stores entry voided',(r.no||'')+': '+why.trim());toast('Voided.')}catch(e){fail(e)}
}
async function stStarter(){
  var have={};stItems(true).forEach(function(i){have[i.name.toLowerCase()]=1});
  var L=[['Maize','kg','Food'],['Beans','kg','Food'],['Rice','kg','Food'],['Maize flour','kg','Food'],['Sugar','kg','Food'],['Cooking oil','litre','Food'],['Firewood','bundle','Firewood and fuel']].filter(function(x){return !have[x[0].toLowerCase()]});
  if(!L.length){toast('They are all there already.');return}
  try{await writeAll(L.map(function(x){return ['stk/si_'+uid(),{t:'si',name:x[0],unit:x[1],cat:x[2],val:0,reorder:0,active:true}]}));toast(L.length+' items added. Open each to set its value per unit.')}catch(e){fail(e)}
}
/* ---------- reports ---------- */
var ST_REPS=[
 {id:'st_stock',name:'Stores: stock balances',min:1,st:1,f:'asat'},
 {id:'st_move',name:'Stores: stock movement by item',min:1,st:1,f:'range'},
 {id:'st_grn',name:'Stores: goods received register',min:1,st:1,f:'range'},
 {id:'st_iss',name:'Stores: issues register',min:1,st:1,f:'range'},
 {id:'st_sup',name:'Stores: supplier accounts',min:1,st:1,f:'asat'},
 {id:'st_ink',name:'Stores: fees received in kind',min:1,st:1,f:'range'},
 {id:'st_store',name:'Stores: stock by store',min:1,st:1,f:'asat'},
 {id:'st_trf',name:'Stores: transfers between stores',min:1,st:1,f:'range'},
 {id:'st_low',name:'Stores: items to re-order',min:1,st:1,f:'asat'},
 {id:'st_val',name:'Stores: stock valuation by category',min:1,st:1,f:'asat'}];
function stRepOk(r){return stAccess()&&(r.id!=='st_ink'||stInkindOn())}
function stRep(id){
  var from=ui.repFrom||'',to=ui.repTo||todayS(),inR=function(d){return (!from||d>=from)&&(!to||d<=to)},cur=S.cfg.currency||'';
  if(id==='st_stock')return {cols:['Item','Category','Unit','#In stock','#Re-order level','#Value per unit','#Stock value','Status'],rows:stItems(true).map(function(it){var b=stBal(it.id,to);return [it.name,it.cat||'',it.unit,b,it.reorder||'',it.val||0,Math.round(b*(it.val||0)*100)/100,it.active===false?'Inactive':(it.reorder>0&&b<=it.reorder?'Re-order':'')]})};
  if(id==='st_move')return {cols:['Item','Unit','#Opening','#Received','#Issued','#Closing'],rows:stItems(true).map(function(it){var op=from?stBal(it.id,addD(from,-1)):0,rc=0,is=0;stAll('sg').forEach(function(g){if(g.void||!inR(g.date))return;(g.lines||[]).forEach(function(l){if(l.item===it.id)rc+=l.qty})});stAll('sx').forEach(function(x){if(!x.void&&x.item===it.id&&inR(x.date))is+=x.qty});return [it.name,it.unit,op,Math.round(rc*1000)/1000,Math.round(is*1000)/1000,Math.round((op+rc-is)*1000)/1000]})};
  if(id==='st_grn'){var rows=[];stGrns().slice().reverse().filter(function(g){return inR(g.date)}).forEach(function(g){(g.lines||[]).forEach(function(l,i){var it=stItem(l.item);rows.push([g.date,g.no||'',g.kind==='inkind'?'Fees in kind':'Purchase',stWho(g),g.dnote||'',g.inv||'',it.name,it.unit,l.qty,l.price,Math.round(l.qty*l.price*100)/100,g.void?'VOID: '+(g.voidWhy||''):''])})});return {cols:['Date','GRN no','Type','From','Delivery note','Invoice','Item','Unit','#Quantity','#Price','#Value','Status'],rows:rows}}
  if(id==='st_iss')return {cols:['Date','Issue no','Item','Unit','#Quantity','Issued to','Note','Status'],rows:stIss().slice().reverse().filter(function(x){return inR(x.date)}).map(function(x){var it=stItem(x.item);return [x.date,x.no||'',it.name,it.unit,x.qty,x.to,x.note||'',x.void?'VOID: '+(x.voidWhy||''):'']})};
  if(id==='st_sup')return {cols:['Supplier','Phone','KRA PIN','#Invoiced','#Paid','#We owe'],rows:stSups(true).map(function(s){var inv=0,pd=0;stAll('sg').forEach(function(g){if(!g.void&&g.kind==='purchase'&&g.sup===s.id&&g.date<=to)inv+=g.total});stAll('sy').forEach(function(p){if(!p.void&&p.sup===s.id&&p.date<=to)pd+=p.amt});return [s.name,s.phone||'',s.pin||'',Math.round(inv*100)/100,Math.round(pd*100)/100,Math.round((inv-pd)*100)/100]})};
  if(id==='st_ink'){var r2=[];stGrns().slice().reverse().filter(function(g){return g.kind==='inkind'&&inR(g.date)}).forEach(function(g){var s=S.pu.st[g.stu]||{},c=stCredit(g.id);(g.lines||[]).forEach(function(l){var it=stItem(l.item);r2.push([g.date,g.no||'',s.adm||'',s.name||'',scName(S.sc.cl,s.cls),g.from||'',it.name,it.unit,l.qty,Math.round(l.qty*l.price*100)/100,g.void?'VOID':c?c.no:(feAccess()?'Not yet credited':'')])})});return {cols:['Date','GRN no','Adm no','Student','Class','Brought by','Item','Unit','#Quantity','#Value','Fee receipt'],rows:r2}}
  if(id==='st_store'){var sts=[{id:'',name:'Main store'}].concat(stStores(true)),rows3=stItems(true).map(function(it){var r=[it.name,it.unit],tot=0;sts.forEach(function(x){var b=stBal(it.id,to,x.id);tot+=b;r.push(b||'')});r.push(Math.round(tot*1000)/1000);return r});return {cols:['Item','Unit'].concat(sts.map(function(x){return '#'+x.name})).concat(['#All stores']),rows:rows3}}
  if(id==='st_trf'){var r4=[];stTrfs().slice().reverse().filter(function(m){return inR(m.date)}).forEach(function(m){(m.lines||[]).forEach(function(l){var it=stItem(l.item);r4.push([m.date,m.no||'',stStoreName(m.from),stStoreName(m.to),it.name,it.unit,l.qty,m.note||'',m.void?'VOID: '+(m.voidWhy||''):''])})});return {cols:['Date','Transfer no','From','To','Item','Unit','#Quantity','Note','Status'],rows:r4}}
  if(id==='st_low')return {cols:['Item','Category','Unit','#In stock','#Re-order level','#Short by'],rows:stItems().filter(function(it){return it.reorder>0&&stBal(it.id,to)<=it.reorder}).map(function(it){var b=stBal(it.id,to);return [it.name,it.cat||'',it.unit,b,it.reorder,Math.round((it.reorder-b)*1000)/1000]})};
  if(id==='st_val'){var cat={},rows5=[],tv=0;stItems(true).forEach(function(it){var v=Math.max(0,stBal(it.id,to))*(it.val||0),c=it.cat||'No category';cat[c]=cat[c]||{n:0,v:0};if(stBal(it.id,to)>0)cat[c].n++;cat[c].v+=v;tv+=v});Object.keys(cat).sort().forEach(function(c){rows5.push([c,cat[c].n,Math.round(cat[c].v*100)/100])});rows5.push(['TOTAL','',Math.round(tv*100)/100]);return {cols:['Category','#Items in stock','#Stock value'],rows:rows5}}
  return {cols:[],rows:[]};
}
/* ---------- events ---------- */
document.addEventListener('change',function(ev){
  var t=ev.target;if(!t)return;
  if(t.id==='stIsStore'){var it=document.getElementById('stIsItem');if(it)it.innerHTML=stIssueOpts(t.value);return}
  if(t.id==='stIsReq'){var r=S.stk[t.value];if(!r)return;var to=document.getElementById('stIsTo');if(to)to.value=r.dept;var left=prReqLeft(r).filter(function(l){return l.qty>0})[0],itm=document.getElementById('stIsItem'),q=document.getElementById('stIsQty');if(left&&itm){itm.value=left.item;if(q)q.value=left.qty}return}
  if(t.id==='stPo'){var o=S.stk[t.value],f=t.form;if(!o||!f)return;if(f.elements.sup)f.elements.sup.value=o.sup;prOutstanding(o).filter(function(l){return l.qty>0}).slice(0,ST_LINES).forEach(function(l,i){var a=document.getElementById('stIt'+i),b=document.getElementById('stQty'+i),c=document.getElementById('stPr'+i);if(a)a.value=l.item;if(b)b.value=l.qty;if(c)c.value=l.price});return}
  if(t.id==='stTrFrom'||(t.id&&/^stTi\d$/.test(t.id))){var fr=document.getElementById('stTrFrom');for(var k=0;k<6;k++){var sel=document.getElementById('stTi'+k),h=document.getElementById('stTh'+k);if(sel&&h)h.value=sel.value?stN(stBal(sel.value,'',fr?fr.value:''))+' '+stItem(sel.value).unit:''}return}
  if(t.dataset&&t.dataset.line!=null){var i=t.dataset.line,pr=document.getElementById('stPr'+i),q2=document.getElementById('stQty'+i),it2=S.stk[t.value];
    if(it2&&pr&&!pr.value&&it2.val)pr.value=it2.val;if(q2&&!q2.value&&t.value)q2.focus()}
});
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;if(a.indexOf('st')!==0||a==='stAccess')return;
  if(a==='stRecv')stRecvDlg('purchase');
  else if(a==='stRecvInk')stRecvDlg('inkind',id);
  else if(a==='stIssue')stIssueDlg();
  else if(a==='stItemEdit')stItemDlg(id);
  else if(a==='stSupEdit')stSupDlg(id);
  else if(a==='stSupPay')stSupPayDlg(id);
  else if(a==='stSupStmt')stSupStmt(id);
  else if(a==='stSupPrint')stSupPrint(id);
  else if(a==='stGrnPrint')stGrnPrint(id);
  else if(a==='stCreditFee')stCreditFee(id);
  else if(a==='stVoid')stVoid(id);
  else if(a==='stStarter')stStarter();
  else if(a==='stTrf')stTrfDlg();
  else if(a==='stTrfPrint')stTrfPrint(id);
  else if(a==='stStoreEdit')stStoreDlg(id);
});
