/* ================= procurement: requisitions, purchase orders (LPO) with approval, receiving against an order, suppliers ================= */
function prAccess(){return hasMod('procure')&&(hasRight('procure')||hasRight('stores'))}
function prWrite(){return hasMod('procure')&&hasRight('procure')}
function prBoss(){return level()>=3}
function prSort(a,b){return (b.date>a.date?1:b.date<a.date?-1:0)||(b.n||0)-(a.n||0)}
function prReqs(){return stAll('sr').sort(prSort)}
function prPos(){return stAll('so').sort(prSort)}
function prRecvd(po,item){var r=0;stAll('sg').forEach(function(g){if(g.po===po&&!g.void)(g.lines||[]).forEach(function(l){if(l.item===item)r+=l.qty})});return r}
function prOutstanding(po){return (po.lines||[]).map(function(l){return {item:l.item,qty:Math.round((l.qty-prRecvd(po.id,l.item))*1000)/1000,price:l.price}})}
function prDelivered(po){var o=0,r=0;(po.lines||[]).forEach(function(l){o+=l.qty;r+=Math.min(l.qty,prRecvd(po.id,l.item))});return o?Math.round(r/o*100):0}
function prPoState(po){if(po.void)return 'Void';if(po.closed)return 'Closed short';if(!po.appr)return 'Awaiting approval';var p=prDelivered(po);return p>=100?'Delivered':p>0?'Part delivered':'Approved, not delivered'}
function prOpenOrders(){return prPos().filter(function(o){return o.appr&&!o.void&&!o.closed&&prOutstanding(o).some(function(l){return l.qty>0})})}
function prIssued(req,item){var r=0;stAll('sx').forEach(function(x){if(x.req===req&&x.item===item&&!x.void)r+=x.qty});return r}
function prReqLeft(r){return (r.lines||[]).map(function(l){return {item:l.item,qty:Math.round((l.qty-prIssued(r.id,l.item))*1000)/1000}})}
function prReqState(r){if(r.void)return 'Void';if(r.dec==='rejected')return 'Rejected';if(r.dec!=='approved')return 'Awaiting approval';var l=prReqLeft(r),open=l.filter(function(x){return x.qty>0}).length;return open===0?'Issued':open<l.length||l.some(function(x,i){return x.qty<r.lines[i].qty})?'Part issued':'Approved'}
function prApprovedReqs(){return prReqs().filter(function(r){return r.dec==='approved'&&!r.void&&prReqLeft(r).some(function(l){return l.qty>0})})}
function prPill(t){var c=/Awaiting|Part/.test(t)?'warn':/Void|Rejected|Closed/.test(t)?'off':'on';return '<span class="pill '+c+'"><i></i>'+esc(t)+'</span>'}
function vProc(){
  stSubscribe();
  var tabs=[['po','Purchase orders'],['rq','Requisitions'],['su','Suppliers']],tab=ui.tab.pr;
  if(!tabs.some(function(t){return t[0]===tab}))tab='po';
  return head('Procurement','Requisitions, purchase orders and suppliers',opsTabs('pr',tabs,tab))+({po:prPoTab,rq:prRqTab,su:stSu}[tab])();
}
function prPoTab(){
  var L=prPos(),open=prOpenOrders(),wait=L.filter(function(o){return !o.appr&&!o.void}).length,late=open.filter(function(o){return o.expected&&o.expected<todayS()}).length,val=0;open.forEach(function(o){prOutstanding(o).forEach(function(l){if(l.qty>0)val+=l.qty*l.price})});
  var rows=L.slice(0,300).map(function(o){var st=prPoState(o),w=prWrite(),a='<button class="btn sm" data-act="pqPoPrint" data-id="'+esc(o.id)+'">Print</button>';
    if(!o.void&&!o.closed&&!o.appr&&prBoss())a+=' <button class="btn sm primary" data-act="pqPoApprove" data-id="'+esc(o.id)+'">Approve</button>';
    if(o.appr&&!o.void&&!o.closed&&stWrite()&&prOutstanding(o).some(function(l){return l.qty>0}))a+=' <button class="btn sm primary" data-act="pqPoReceive" data-id="'+esc(o.id)+'">Receive goods</button>';
    if(o.appr&&!o.void&&!o.closed&&w&&prDelivered(o)<100)a+=' <button class="btn sm" data-act="pqPoClose" data-id="'+esc(o.id)+'">Close short</button>';
    if(w&&!o.void&&!o.closed&&prDelivered(o)===0)a+=' <button class="btn sm warn" data-act="stVoid" data-id="'+esc(o.id)+'">Void</button>';
    return '<tr><td class="mono">'+esc(o.date)+'</td><td class="mono">'+esc(o.no||'')+'<small>'+(o.expected?'Due '+esc(o.expected):'')+'</small></td><td>'+esc((S.stk[o.sup]||{}).name||'?')+'<small>'+esc(stLines(o))+'</small></td><td class="num">'+feM(o.total)+'</td><td>'+prPill(st)+'<small>'+(o.appr?prDelivered(o)+'% delivered':'')+'</small></td><td style="text-align:right;white-space:nowrap">'+a+'</td></tr>'}).join('');
  return (prWrite()?'<div class="actions"><button class="btn primary" data-act="pqPoNew">New purchase order</button></div>':'')+'<div class="stats">'+stat('Awaiting approval',wait,wait?'needs an administrator':'none')+stat('Open orders',open.length,late?late+' overdue':'goods still to come')+stat('Value outstanding',(S.cfg.currency||'')+' '+feM(val),'not yet delivered')+'</div>'+
   (L.length?tbl(['Date','LPO no','Supplier and goods','#Value','Status',''],[rows]):'<div class="card empty"><p>No purchase orders yet.</p></div>')+'<p class="sub">An order is approved by an administrator before goods can be received against it. The storekeeper receives the goods against the order, and the supplier\'s invoice then follows the delivery into the supplier\'s account.</p>';
}
function prRqTab(){
  var L=prReqs(),rows=L.slice(0,300).map(function(r){var st=prReqState(r),a='<button class="btn sm" data-act="pqReqPrint" data-id="'+esc(r.id)+'">Print</button>';
    if(!r.void&&!r.dec&&prBoss())a+=' <button class="btn sm primary" data-act="pqReqOk" data-id="'+esc(r.id)+'">Approve</button> <button class="btn sm warn" data-act="pqReqNo" data-id="'+esc(r.id)+'">Reject</button>';
    if(r.dec==='approved'&&!r.void&&prWrite())a+=' <button class="btn sm" data-act="pqPoNew" data-id="'+esc(r.id)+'">Make an order</button>';
    if(!r.void&&(prWrite()||stWrite())&&st!=='Issued'&&st!=='Part issued')a+=' <button class="btn sm warn" data-act="stVoid" data-id="'+esc(r.id)+'">Void</button>';
    return '<tr><td class="mono">'+esc(r.date)+'</td><td class="mono">'+esc(r.no||'')+'<small>'+(r.needed?'Needed '+esc(r.needed):'')+'</small></td><td>'+esc(r.dept)+'<small>'+esc(stLines(r))+'</small></td><td>'+prPill(st)+'<small>'+esc(r.decWhy||'')+'</small></td><td style="text-align:right;white-space:nowrap">'+a+'</td></tr>'}).join('');
  return '<div class="actions"><button class="btn primary" data-act="pqReqNew">New requisition</button></div>'+(L.length?tbl(['Date','No','Department and items','Status',''],[rows]):'<div class="card empty"><p>No requisitions yet. A department asks for goods with a requisition; once approved, the storekeeper issues from stock or the procurement officer orders what is not in stock.</p></div>');
}
function prLinesHtml(n,pre,price,items,fill){var h='';for(var i=0;i<n;i++){var f=fill&&fill[i]||{};h+='<div class="row3" style="align-items:end"><label class="f">'+(i?'':'Item')+'<select name="it'+i+'" id="'+pre+'It'+i+'" data-prl="'+pre+'"><option value=""></option>'+opts(items,f.item||'',function(x){return x.id},function(x){return x.name+' ('+x.unit+')'})+'</select></label><label class="f">'+(i?'':'Quantity')+'<input name="qty'+i+'" type="number" min="0" step="any" value="'+esc(f.qty||'')+'"></label>'+(price?'<label class="f">'+(i?'':'Price per unit')+'<input name="pr'+i+'" id="'+pre+'Pr'+i+'" type="number" min="0" step="0.01" value="'+esc(f.price||'')+'"></label>':'<span></span>')+'</div>'}return h}
function prReadLines(fd,n,price){var ls=[];for(var i=0;i<n;i++){var it=fd.get('it'+i),q=Number(fd.get('qty'+i));if(!it&&!q)continue;if(!it||!(q>0)){toast('Line '+(i+1)+': choose the item and a quantity.');return null}var l={item:it,qty:q};if(price)l.price=Number(fd.get('pr'+i))||0;ls.push(l)}if(!ls.length){toast('Add at least one item.');return null}return ls}
function prReqDlg(){
  var items=stItems();if(!items.length){toast('Add the items first (Stores, Items tab).');return}
  openModal('New requisition','<div class="formgrid"><label class="f">Department or person asking<input name="dept" required maxlength="80" list="stTo" placeholder="For example Kitchen"></label><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label><label class="f">Needed by<input name="needed" type="date"></label>'+(stHasStores()?'<label class="f">Store to supply it<select name="store">'+stStoreOpts('')+'</select></label>':'')+'</div><h3 style="margin:10px 0 4px">Goods needed</h3>'+prLinesHtml(6,'prq',false,items)+'<label class="f">Reason or note<input name="note" maxlength="300"></label>',
   async function(fd){var ls=prReadLines(fd,6,false);if(!ls)return;try{await put('stk/sr_'+uid(),{t:'sr',date:fd.get('date'),dept:String(fd.get('dept')).trim(),needed:fd.get('needed')||'',store:fd.get('store')||'',lines:ls,note:String(fd.get('note')||'').trim()});closeModal();toast('Requisition sent for approval.')}catch(e){fail(e)}},{ok:'Submit',wide:true});
}
function prLastPrice(sup,item){var p=0,d='';stAll('sg').forEach(function(g){if(g.void||g.kind!=='purchase'||g.sup!==sup)return;(g.lines||[]).forEach(function(l){if(l.item===item&&g.date>=d){d=g.date;p=l.price}})});return p||(stItem(item).val||0)}
function prPoDlg(reqId){
  var items=stItems(),sups=stSups();if(!items.length){toast('Add the items first (Stores, Items tab).');return}if(!sups.length){toast('Add the supplier first (Suppliers tab).');return}
  var rq=reqId?S.stk[reqId]:null,fill=rq?prReqLeft(rq).filter(function(l){return l.qty>0}).map(function(l){return {item:l.item,qty:l.qty,price:stItem(l.item).val||''}}):null;
  openModal('New purchase order'+(rq?' for '+rq.no:''),'<div class="formgrid"><label class="f">Supplier<select name="sup" id="prSup" required><option value="">Choose supplier</option>'+opts(sups,'',function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label><label class="f">Delivery expected<input name="expected" type="date"></label>'+(stHasStores()?'<label class="f">Deliver into store<select name="store">'+stStoreOpts(rq?rq.store||'':'')+'</select></label>':'')+'<label class="f">Terms<small>For example 30 days credit</small><input name="terms" maxlength="120"></label></div><h3 style="margin:10px 0 4px">Goods ordered</h3>'+prLinesHtml(8,'prp',true,items,fill)+'<label class="f">Note<input name="note" maxlength="300"></label><p class="sub">The order must be approved by an administrator before goods can be received against it.</p>',
   async function(fd){var ls=prReadLines(fd,8,true);if(!ls)return;var d={t:'so',date:fd.get('date'),sup:fd.get('sup'),expected:fd.get('expected')||'',store:fd.get('store')||'',terms:String(fd.get('terms')||'').trim(),lines:ls,note:String(fd.get('note')||'').trim()};if(rq)d.req=rq.id;var id='so_'+uid();
     try{await put('stk/'+id,d);closeModal();toast('Order saved. It now needs approval.')}catch(e){fail(e)}},{ok:'Save order',wide:true});
}
async function prDecide(id,dec){
  var why='';if(dec==='rejected'){why=prompt('Why is it rejected? (required)');if(!why||!why.trim())return}
  try{await db.doc('stk/'+id).update(dec==='rejected'?{dec:dec,decWhy:why.trim()}:{dec:dec});auditLog('Requisition '+dec,(S.stk[id]||{}).no||id);toast(dec==='approved'?'Approved.':'Rejected.')}catch(e){fail(e)}
}
async function prApprove(id){try{await db.doc('stk/'+id).update({appr:true});auditLog('Purchase order approved',(S.stk[id]||{}).no||id);toast('Approved.')}catch(e){fail(e)}}
async function prClose(id){var why=prompt('Why is the order being closed before all goods came? (required)');if(!why||!why.trim())return;try{await db.doc('stk/'+id).update({closed:true,closeWhy:why.trim()});toast('Order closed.')}catch(e){fail(e)}}
function prReceive(id){stRecvDlg('purchase');setTimeout(function(){var s=document.getElementById('stPo');if(s){s.value=id;s.dispatchEvent(new Event('change',{bubbles:true}))}},50)}
function prDocPrint(title,d,kind){
  var cur=S.cfg.currency||'',sp=S.stk[d.sup]||{},tr=(d.lines||[]).map(function(l){var it=stItem(l.item);return '<tr style="border-bottom:1px solid #ccc"><td>'+esc(it.name)+'</td><td style="text-align:right">'+stN(l.qty)+' '+esc(it.unit)+'</td>'+(kind==='po'?'<td style="text-align:right">'+feM(l.price)+'</td><td style="text-align:right">'+feM(l.qty*l.price)+'</td>':'')+'</tr>'}).join('');
  feSheet('<div style="font:13px/1.45 system-ui,sans-serif;color:#111;max-width:680px;margin:0 auto;padding:10px;border:2px solid '+(curBrand().accent||'#0B2A5B')+'">'+feHeader(title)+'<div style="display:flex;justify-content:space-between;margin:10px 0"><div>No: <b>'+esc(d.no||'')+'</b></div><div>Date: <b>'+esc(d.date)+'</b></div></div>'+(kind==='po'?'<p>Supplier: <b>'+esc(sp.name||'')+'</b>'+(sp.pin?' · PIN '+esc(sp.pin):'')+(sp.phone?'<br>Phone: '+esc(sp.phone):'')+(d.expected?'<br>Delivery expected: <b>'+esc(d.expected)+'</b>':'')+(stHasStores()?'<br>Deliver to: <b>'+esc(stStoreName(d.store))+'</b>':'')+(d.terms?'<br>Terms: '+esc(d.terms):'')+'</p>':'<p>Department: <b>'+esc(d.dept)+'</b>'+(d.needed?'<br>Needed by: <b>'+esc(d.needed)+'</b>':'')+'</p>')+'<table style="width:100%;border-collapse:collapse"><thead><tr style="text-align:left;border-bottom:2px solid #333"><th>Item</th><th style="text-align:right">Quantity</th>'+(kind==='po'?'<th style="text-align:right">Price</th><th style="text-align:right">Total</th>':'')+'</tr></thead><tbody>'+tr+'</tbody></table>'+(kind==='po'?'<p style="text-align:right"><b>Total '+cur+' '+feM(d.total)+'</b></p>':'')+(d.note?'<p>'+esc(d.note)+'</p>':'')+'<div style="display:flex;justify-content:space-between;margin-top:30px;gap:10px"><div style="border-top:1px solid #333;padding-top:3px;flex:1">Prepared by: '+esc((S.staff[d.by]||{}).name||'')+'</div><div style="border-top:1px solid #333;padding-top:3px;flex:1">'+(d.appr||d.dec==='approved'?'Approved by: '+esc((S.staff[d.apprBy||d.decBy]||{}).name||(d.apprBy||d.decBy)||''):'Approved by')+'</div></div>'+feFoot()+'</div>');
}
/* ---------- reports ---------- */
var PR_REPS=[
 {id:'pr_po',name:'Procurement: purchase orders register',min:1,pr:1,f:'range'},
 {id:'pr_out',name:'Procurement: orders outstanding (goods not yet delivered)',min:1,pr:1,f:'asat'},
 {id:'pr_req',name:'Procurement: requisitions register',min:1,pr:1,f:'range'},
 {id:'pr_spend',name:'Procurement: purchases by supplier',min:1,pr:1,f:'range'}];
function prRepOk(r){return prAccess()}
function prRep(id){
  var from=ui.repFrom||'',to=ui.repTo||todayS(),inR=function(d){return (!from||d>=from)&&(!to||d<=to)};
  if(id==='pr_po'){var r=[];prPos().slice().reverse().filter(function(o){return inR(o.date)}).forEach(function(o){(o.lines||[]).forEach(function(l){var it=stItem(l.item);r.push([o.date,o.no||'',(S.stk[o.sup]||{}).name||'',it.name,it.unit,l.qty,l.price,Math.round(l.qty*l.price*100)/100,Math.round(prRecvd(o.id,l.item)*1000)/1000,prPoState(o)])})});return {cols:['Date','LPO no','Supplier','Item','Unit','#Ordered','#Price','#Value','#Received','Status'],rows:r}}
  if(id==='pr_out'){var r2=[];prOpenOrders().filter(function(o){return !to||o.date<=to}).forEach(function(o){prOutstanding(o).forEach(function(l){if(l.qty<=0)return;var it=stItem(l.item);r2.push([o.no||'',o.date,(S.stk[o.sup]||{}).name||'',o.expected||'',o.expected&&o.expected<todayS()?'Overdue':'',it.name,it.unit,l.qty,Math.round(l.qty*l.price*100)/100])})});return {cols:['LPO no','Date','Supplier','Expected','Late','Item','Unit','#Outstanding','#Value'],rows:r2}}
  if(id==='pr_req'){var r3=[];prReqs().slice().reverse().filter(function(q){return inR(q.date)}).forEach(function(q){var left=prReqLeft(q);(q.lines||[]).forEach(function(l,i){var it=stItem(l.item);r3.push([q.date,q.no||'',q.dept,it.name,it.unit,l.qty,Math.round((l.qty-left[i].qty)*1000)/1000,prReqState(q),(S.staff[q.decBy]||{}).name||''])})});return {cols:['Date','No','Department','Item','Unit','#Requested','#Issued','Status','Decided by'],rows:r3}}
  if(id==='pr_spend'){var m={};stAll('sg').forEach(function(g){if(g.void||g.kind!=='purchase'||!inR(g.date))return;var k=g.sup;m[k]=m[k]||{n:0,v:0};m[k].n++;m[k].v+=g.total});var rows=Object.keys(m).map(function(k){return [(S.stk[k]||{}).name||'?',m[k].n,Math.round(m[k].v*100)/100]}).sort(function(a,b){return b[2]-a[2]}),tot=0;rows.forEach(function(x){tot+=x[2]});rows.push(['TOTAL','',Math.round(tot*100)/100]);return {cols:['Supplier','#Deliveries','#Value purchased'],rows:rows}}
  return {cols:[],rows:[]};
}
document.addEventListener('change',function(ev){
  var t=ev.target;if(!t||!t.dataset||t.dataset.prl!=='prp')return;var i=t.id.replace('prpIt',''),p=document.getElementById('prpPr'+i),sup=document.getElementById('prSup');
  if(p&&!p.value&&t.value)p.value=prLastPrice(sup?sup.value:'',t.value)||'';
});
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;if(a.indexOf('pq')!==0)return;
  if(a==='pqReqNew')prReqDlg();else if(a==='pqPoNew')prPoDlg(id);else if(a==='pqReqOk')prDecide(id,'approved');else if(a==='pqReqNo')prDecide(id,'rejected');
  else if(a==='pqPoApprove')prApprove(id);else if(a==='pqPoClose')prClose(id);else if(a==='pqPoReceive')prReceive(id);
  else if(a==='pqPoPrint')prDocPrint('LOCAL PURCHASE ORDER',S.stk[id],'po');else if(a==='pqReqPrint')prDocPrint('STORES REQUISITION',S.stk[id],'rq');
});
