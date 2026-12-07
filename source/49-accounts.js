/* ================= accounts and finance: chart, vouchers, petty cash, transfers, journals, bank reconciliation, statements ================= */
/*@@ACALC@@*/
S.acc={};S.afp={};S.astk={};var acSubbed=0,AC={rec:null,pc:'',lg:'',lgFrom:'',lgTo:'',q:''};
function acAccess(){return hasMod('accounts')&&hasRight('accounts')}
function acSubscribe(){
  if(acSubbed||!acAccess())return;acSubbed=1;
  db.collection('acc').onSnapshot(function(q){S.acc=mapDocs(q);sched()},function(){});
  if(hasMod('fees'))db.collection('feepay').onSnapshot(function(q){S.afp=mapDocs(q);sched()},function(){});
  if(hasMod('stores'))db.collection('stk').onSnapshot(function(q){S.astk=mapDocs(q);sched()},function(){});
}
function acAll(k){return Object.keys(S.acc).filter(function(i){return docKind(i)===k}).map(function(i){return S.acc[i]})}
function acList(all){return acAll('ac').filter(function(a){return all||a.active!==false}).sort(function(a,b){return String(a.code).localeCompare(String(b.code),undefined,{numeric:true})})}
function acCfg(){return S.acc.cfg||{map:{},post:{}}}
function acA(id){return S.acc[id]&&S.acc[id].t==='ac'?S.acc[id]:{id:id,code:'',name:'(removed account)',type:'asset',kind:''}}
function acLabel(a){return (a.code?a.code+' ':'')+a.name}
function acCash(){return acList().filter(function(a){return a.type==='asset'&&CASHK.indexOf(a.kind)>-1})}
function acPosts(){return postingsOf({docs:S.acc,fp:Object.keys(S.afp).map(function(k){return S.afp[k]}),stk:S.astk})}
function acM(n){n=Number(n)||0;return n.toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2})}
function acCache(){var k=Object.keys(S.acc).length+'|'+Object.keys(S.afp).length+'|'+Object.keys(S.astk).length+'|'+JSON.stringify(Object.keys(S.acc).map(function(i){return S.acc[i].void?1:0}).join('')),c=AC.c;if(c&&c.k===k)return c.v;var v=acPosts();AC.c={k:k,v:v};return v}
function vAcc(){
  acSubscribe();
  var tabs=[['ov','Overview'],['vo','Vouchers'],['pc','Petty cash'],['jv','Journals'],['bk','Bank reconciliation'],['lg','Ledger'],['rp','Statements'],['fy','Financial years'],['se','Setup']],tab=ui.tab.ac;
  if(!tabs.some(function(t){return t[0]===tab}))tab='ov';
  if(!acList(true).length&&tab!=='se')tab='se';
  return head('Accounts and finance','Vouchers, petty cash, banking and the financial statements',opsTabs('ac',tabs,tab))+({ov:acOv,vo:acVo,pc:acPc,jv:acJv,bk:acBk,lg:acLg,rp:acRp,fy:acFy,se:acSe}[tab])();
}
function acBar(){return '<div class="actions"><button class="btn primary" data-act="acPay">New payment</button><button class="btn" data-act="acRcv">New receipt</button><button class="btn" data-act="acTrf">Transfer</button><button class="btn" data-act="acJnl">Journal</button></div>'}
function acOv(){
  var P=acCache(),posts=P.posts,list=acList(true),cur=S.cfg.currency||'',t=todayS(),m1=t.slice(0,8)+'01';
  var cash=acCash().map(function(a){var l=ledger(posts,a,'',t);return '<tr><td><b>'+esc(acLabel(a))+'</b><small>'+esc(a.kind)+'</small></td><td class="num"><b>'+acM(l.closing)+'</b></td></tr>'}).join('');
  var is=incomeStatement(posts,list,m1,t),tb=trialBalance(posts,list,t);
  var warn='';if(P.warn.fees)warn+='<div class="note"><span>'+P.warn.fees+' fee entries are not posted yet because the accounts for them are not mapped. Open Setup.</span></div>';if(P.warn.stores)warn+='<div class="note"><span>'+P.warn.stores+' stores records are not posted yet because the accounts for them are not mapped. Open Setup.</span></div>';
  if(!tb.ok)warn+='<div class="note"><span>The trial balance does not balance (debits '+acM(tb.dr)+', credits '+acM(tb.cr)+'). Check the journals.</span></div>';
  var lk=acCfg().lock?'<p class="sub">Books are closed up to <b>'+esc(acCfg().lock)+'</b>. Entries on or before that date cannot be made or voided.</p>':'';
  return acBar()+warn+'<div class="stats">'+stat('Income this month',cur+' '+acM(is.income.total),'since '+m1)+stat('Expenses this month',cur+' '+acM(is.expense.total),'since '+m1)+stat('Surplus this month',cur+' '+acM(is.surplus),is.surplus<0?'deficit':'surplus')+'</div>'+(cash?'<div class="card"><h3>Cash and bank balances</h3>'+tbl(['Account','#Balance'],[cash])+'</div>':'')+lk;
}
/* ----- vouchers ----- */
function acTx(){
  var out=[];
  ['ax','ay','at'].forEach(function(k){acAll(k).forEach(function(d){out.push(d)})});
  return out.sort(function(a,b){return (b.date>a.date?1:b.date<a.date?-1:0)||(b.n||0)-(a.n||0)});
}
function acWhat(d){
  if(d.t==='ax')return {who:d.payee,acct:d.lines.map(function(l){return acA(l.acc).name}).join(', '),via:acA(d.pay).name,kind:d.no&&d.no.indexOf('PC-')===0?'Petty cash payment':'Payment'};
  if(d.t==='ay')return {who:d.from,acct:d.lines.map(function(l){return acA(l.acc).name}).join(', '),via:acA(d.to).name,kind:'Receipt'};
  return {who:'',acct:'',via:acA(d.from).name+' → '+acA(d.to).name,kind:'Transfer'};
}
function acVo(){
  var L=acTx(),q=String(ui.acQ||'').toLowerCase().trim();
  if(q)L=L.filter(function(d){var w=acWhat(d);return (d.no+' '+w.who+' '+w.acct+' '+w.via+' '+(d.desc||'')+' '+(d.ref||'')).toLowerCase().indexOf(q)>-1});
  var rows=L.slice(0,300).map(function(d){var w=acWhat(d),tot=d.t==='at'?d.amt:d.total;
    return '<tr><td class="mono">'+esc(d.date)+'</td><td class="mono">'+esc(d.no)+'<small>'+w.kind+'</small></td><td>'+esc(w.who)+'<small>'+esc(w.acct)+(d.desc?' · '+esc(d.desc):'')+'</small></td><td>'+esc(w.via)+'<small>'+esc(d.ref||'')+'</small></td><td class="num">'+acM(tot)+'</td><td style="text-align:right;white-space:nowrap">'+(d.void?'<span class="pill off"><i></i>Void</span>':'<button class="btn sm" data-act="acPrint" data-id="'+esc(d.id)+'">Print</button> <button class="btn sm warn" data-act="acVoid" data-id="'+esc(d.id)+'">Void</button>')+'</td></tr>'}).join('');
  return acBar()+'<div class="filters"><input id="acq" data-bind="acQ" type="search" placeholder="Search number, payee, account, reference" value="'+esc(ui.acQ||'')+'"></div>'+(rows?tbl(['Date','No','Details','Account','#Amount',''],[rows]):'<div class="card empty"><p>No vouchers yet.</p></div>');
}
function acOpts(filter,sel){return opts(acList().filter(filter),sel||'',function(a){return a.id},acLabel)}
function acLines(n,filter,label){var o='<option value="">'+'</option>'+acOpts(filter),h='';for(var i=0;i<n;i++)h+='<div class="row3" style="align-items:end"><label class="f">'+(i?'':label)+'<select name="a'+i+'">'+o+'</select></label><label class="f">'+(i?'':'Amount')+'<input name="m'+i+'" type="number" min="0" step="0.01"></label><label class="f">'+(i?'':'Note')+'<input name="n'+i+'" maxlength="100"></label></div>';return h}
function acReadLines(fd,n){var ls=[];for(var i=0;i<n;i++){var a=fd.get('a'+i),m=Number(fd.get('m'+i));if(!a&&!m)continue;if(!a||!(m>0)){toast('Line '+(i+1)+': choose the account and an amount.');return null}ls.push({acc:a,amt:m,note:String(fd.get('n'+i)||'').trim()})}if(!ls.length){toast('Add at least one line.');return null}return ls}
function acPayDlg(petty){
  var cash=acCash();if(!cash.length){toast('Add a cash or bank account first (Setup).');return}
  var from=petty?cash.filter(function(a){return a.kind==='petty'}):cash;if(!from.length){toast('There is no petty cash account. Add one in Setup.');return}
  openModal(petty?'Petty cash payment':'New payment','<div class="formgrid"><label class="f">Paid to<input name="payee" required maxlength="80"></label><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label><label class="f">Paid from<select name="pay" required>'+opts(from,petty?(AC.pc||''):'',function(a){return a.id},acLabel)+'</select></label><label class="f">How paid<select name="method">'+opts(['Cash','M-Pesa','Bank','Cheque'],'',function(x){return x},function(x){return x})+'</select></label><label class="f">Receipt, invoice or cheque no.<input name="ref" maxlength="60"></label><label class="f">Description<input name="desc" maxlength="200"></label></div><h3 style="margin:10px 0 4px">What it was for</h3>'+acLines(5,function(a){return a.type==='expense'||a.type==='liability'||(a.type==='asset'&&CASHK.indexOf(a.kind)<0)},'Charge to account'),
   async function(fd){var ls=acReadLines(fd,5);if(!ls)return;var tot=0;ls.forEach(function(l){tot+=l.amt});
     var pa=acA(fd.get('pay'));if(pa.kind==='petty'){var bal=ledger(acCache().posts,pa,'',todayS()).closing;if(tot>bal+0.005&&!confirm('Petty cash holds only '+acM(bal)+'. This payment is '+acM(tot)+'. Save it anyway?'))return}
     var id='ax_'+uid();try{await put('acc/'+id,{t:'ax',date:fd.get('date'),payee:String(fd.get('payee')).trim(),pay:fd.get('pay'),method:fd.get('method'),ref:String(fd.get('ref')||'').trim(),desc:String(fd.get('desc')||'').trim(),lines:ls});closeModal();toast('Payment saved.');setTimeout(function(){acPrint(id)},500)}catch(e){fail(e)}},{ok:'Save payment',wide:true});
}
function acRcvDlg(){
  var cash=acCash();if(!cash.length){toast('Add a cash or bank account first (Setup).');return}
  openModal('New receipt','<div class="formgrid"><label class="f">Received from<input name="from" required maxlength="80"></label><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label><label class="f">Paid into<select name="to" required>'+opts(cash,'',function(a){return a.id},acLabel)+'</select></label><label class="f">How received<select name="method">'+opts(['Cash','M-Pesa','Bank','Cheque'],'',function(x){return x},function(x){return x})+'</select></label><label class="f">Reference<input name="ref" maxlength="60"></label><label class="f">Description<input name="desc" maxlength="200"></label></div><p class="sub">School fees are posted automatically from the Fees module. Use this for other money received: donations, grants, hall hire, sales, loans.</p><h3 style="margin:10px 0 4px">Credited to</h3>'+acLines(4,function(a){return a.type==='income'||a.type==='liability'||a.type==='equity'||(a.type==='asset'&&CASHK.indexOf(a.kind)<0)},'Income or other account'),
   async function(fd){var ls=acReadLines(fd,4);if(!ls)return;var id='ay_'+uid();try{await put('acc/'+id,{t:'ay',date:fd.get('date'),from:String(fd.get('from')).trim(),to:fd.get('to'),method:fd.get('method'),ref:String(fd.get('ref')||'').trim(),desc:String(fd.get('desc')||'').trim(),lines:ls});closeModal();toast('Receipt saved.');setTimeout(function(){acPrint(id)},500)}catch(e){fail(e)}},{ok:'Save receipt',wide:true});
}
function acTrfDlg(from,to,amtv,desc){
  var cash=acCash();if(cash.length<2){toast('Add at least two cash or bank accounts first (Setup).');return}
  openModal('Transfer between accounts','<div class="formgrid"><label class="f">From<select name="from" required>'+opts(cash,from||'',function(a){return a.id},function(a){return acLabel(a)+' — '+acM(ledger(acCache().posts,a,'',todayS()).closing)})+'</select></label><label class="f">To<select name="to" required>'+opts(cash,to||'',function(a){return a.id},acLabel)+'</select></label><label class="f">Amount<input name="amt" type="number" min="0.01" step="0.01" required value="'+esc(amtv||'')+'"></label><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label><label class="f">Reference<input name="ref" maxlength="60"></label><label class="f">Description<input name="desc" maxlength="200" value="'+esc(desc||'')+'"></label></div><p class="sub">For example banking cash, withdrawing for petty cash, or moving M-Pesa to the bank.</p>',
   async function(fd){var id='at_'+uid();try{await put('acc/'+id,{t:'at',date:fd.get('date'),from:fd.get('from'),to:fd.get('to'),amt:Number(fd.get('amt')),ref:String(fd.get('ref')||'').trim(),desc:String(fd.get('desc')||'').trim()});closeModal();toast('Transfer saved.')}catch(e){fail(e)}});
}
function acJnlDlg(){
  var all=acList();if(!all.length){toast('Load the chart of accounts first (Setup).');return}var o='<option value=""></option>'+opts(all,'',function(a){return a.id},acLabel),rows='';
  for(var i=0;i<8;i++)rows+='<div class="row3" style="align-items:end"><label class="f">'+(i?'':'Account')+'<select name="a'+i+'">'+o+'</select></label><label class="f">'+(i?'':'Debit')+'<input name="d'+i+'" type="number" min="0" step="0.01"></label><label class="f">'+(i?'':'Credit')+'<input name="c'+i+'" type="number" min="0" step="0.01"></label></div>';
  openModal('Journal entry','<div class="formgrid"><label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label><label class="f">Reference<input name="ref" maxlength="60"></label><label class="f">Narration<input name="desc" required maxlength="200" placeholder="For example Opening balances, Depreciation, Correction"></label></div><p class="sub">Total debits must equal total credits. Use journals for opening balances, depreciation, accruals and corrections.</p>'+rows,
   async function(fd){var ls=[],dr=0,cr=0;for(var i=0;i<8;i++){var a=fd.get('a'+i),d=Number(fd.get('d'+i))||0,c=Number(fd.get('c'+i))||0;if(!a&&!d&&!c)continue;if(!a||(d>0)===(c>0)){toast('Line '+(i+1)+': choose the account and fill either the debit or the credit.');return}ls.push({acc:a,dr:d,cr:c});dr+=d;cr+=c}
     if(ls.length<2){toast('A journal needs at least two lines.');return}if(Math.abs(dr-cr)>0.005){toast('Debits '+acM(dr)+' and credits '+acM(cr)+' are not equal.');return}
     try{await put('acc/aj_'+uid(),{t:'aj',date:fd.get('date'),ref:String(fd.get('ref')||'').trim(),desc:String(fd.get('desc')).trim(),lines:ls});closeModal();toast('Journal saved.')}catch(e){fail(e)}},{ok:'Save journal',wide:true});
}
function acJv(){
  var L=acAll('aj').sort(function(a,b){return (b.date>a.date?1:b.date<a.date?-1:0)||(b.n||0)-(a.n||0)});
  var rows=L.slice(0,200).map(function(d){return '<tr><td class="mono">'+esc(d.date)+'</td><td class="mono">'+esc(d.no)+'</td><td>'+esc(d.desc)+'<small>'+d.lines.map(function(l){return (l.dr?'Dr ':'Cr ')+esc(acA(l.acc).name)+' '+acM(l.dr||l.cr)}).join(' · ')+'</small></td><td class="num">'+acM(d.total)+'</td><td style="text-align:right">'+(d.void?'<span class="pill off"><i></i>Void</span>':'<button class="btn sm warn" data-act="acVoid" data-id="'+esc(d.id)+'">Void</button>')+'</td></tr>'}).join('');
  return '<div class="actions"><button class="btn primary" data-act="acJnl">New journal</button></div>'+(rows?tbl(['Date','No','Narration','#Amount',''],[rows]):'<div class="card empty"><p>No journals yet. Enter the opening balances as the first journal.</p></div>');
}
async function acVoid(id){var r=S.acc[id];if(!r)return;var why=prompt('Why is this being voided? (required)');if(!why||!why.trim())return;try{await db.doc('acc/'+id).update({void:true,voidWhy:why.trim()});auditLog('Accounting entry voided',(r.no||'')+': '+why.trim());toast('Voided.')}catch(e){fail(e)}}
function acPrint(id){
  var d=S.acc[id];if(!d)return;var cur=S.cfg.currency||'',w=acWhat(d),title=d.t==='ay'?'RECEIPT VOUCHER':d.t==='at'?'TRANSFER VOUCHER':(d.no.indexOf('PC-')===0?'PETTY CASH VOUCHER':'PAYMENT VOUCHER');
  var lines=d.t==='at'?'<tr><td>'+esc(d.desc||'Transfer')+'</td><td style="text-align:right">'+acM(d.amt)+'</td></tr>':d.lines.map(function(l){return '<tr style="border-bottom:1px solid #ccc"><td>'+esc(acLabel(acA(l.acc)))+(l.note?' · '+esc(l.note):'')+'</td><td style="text-align:right">'+acM(l.amt)+'</td></tr>'}).join('');
  feSheet('<div style="font:13px/1.45 system-ui,sans-serif;color:#111;max-width:680px;margin:0 auto;padding:10px;border:2px solid '+(curBrand().accent||'#0B2A5B')+'">'+feHeader(title)+'<div style="display:flex;justify-content:space-between;margin:10px 0"><div>No: <b>'+esc(d.no)+'</b></div><div>Date: <b>'+esc(d.date)+'</b></div></div><p>'+(d.t==='ay'?'Received from: ':d.t==='at'?'':'Paid to: ')+'<b>'+esc(w.who)+'</b>'+(d.t==='at'?'From <b>'+esc(acA(d.from).name)+'</b> to <b>'+esc(acA(d.to).name)+'</b>':'<br>'+(d.t==='ay'?'Paid into: ':'Paid from: ')+'<b>'+esc(w.via)+'</b>'+(d.method?' ('+esc(d.method)+')':''))+(d.ref?'<br>Reference: <b>'+esc(d.ref)+'</b>':'')+(d.desc?'<br>'+esc(d.desc):'')+'</p><table style="width:100%;border-collapse:collapse"><thead><tr style="text-align:left;border-bottom:2px solid #333"><th>Particulars</th><th style="text-align:right">'+cur+'</th></tr></thead><tbody>'+lines+'</tbody></table><p style="text-align:right"><b>Total '+cur+' '+acM(d.t==='at'?d.amt:d.total)+'</b></p><div style="display:flex;justify-content:space-between;margin-top:30px;gap:10px"><div style="border-top:1px solid #333;padding-top:3px;flex:1">Prepared by: '+esc((S.staff[d.by]||{}).name||'')+'</div><div style="border-top:1px solid #333;padding-top:3px;flex:1">Approved by</div><div style="border-top:1px solid #333;padding-top:3px;flex:1">'+(d.t==='ay'?'Received by':'Received by (payee)')+'</div></div>'+feFoot()+'</div>');
}
/* ----- petty cash ----- */
function acPc(){
  var pets=acCash().filter(function(a){return a.kind==='petty'});if(!pets.length)return '<div class="card empty"><p>There is no petty cash account. Add one in Setup (kind: petty cash).</p></div>';
  var sel=pets.filter(function(a){return a.id===AC.pc})[0]||pets[0];AC.pc=sel.id;
  var P=acCache(),from=ui.repFrom&&0,l=ledger(P.posts,sel,'',todayS()),rows=l.rows.slice().reverse().slice(0,200).map(function(r){return '<tr><td class="mono">'+esc(r.p.date)+'</td><td class="mono">'+esc(r.p.no)+'</td><td>'+esc(r.p.desc)+'</td><td class="num">'+(r.p.dr?acM(r.p.dr):'')+'</td><td class="num">'+(r.p.cr?acM(r.p.cr):'')+'</td><td class="num">'+acM(r.bal)+'</td></tr>'}).join('');
  return '<div class="filters">'+(pets.length>1?'<select data-bind="acPcSel">'+opts(pets,sel.id,function(a){return a.id},acLabel)+'</select>':'')+'</div><div class="stats">'+stat('Petty cash balance',(S.cfg.currency||'')+' '+acM(l.closing),acLabel(sel))+'</div>'+
   '<div class="actions"><button class="btn primary" data-act="acPetty">Petty cash payment</button><button class="btn" data-act="acTopup">Top up from bank or cash</button><button class="btn" data-act="acCount">Cash count</button></div>'+
   (rows?tbl(['Date','No','Details','#Received','#Paid','#Balance'],[rows]):'<div class="card empty"><p>No petty cash movements yet.</p></div>')+'<p class="sub">Petty cash is a float. Pay small expenses from it with a petty cash voucher, and top it up from the bank when it runs low. Count the cash regularly: the Cash count button records any difference.</p>';
}
function acCountDlg(){
  var sel=acA(AC.pc),book=ledger(acCache().posts,sel,'',todayS()).closing;
  openModal('Petty cash count','<p class="sub">The book says <b>'+acM(book)+'</b> should be in the tin. Enter what you counted.</p><label class="f">Cash counted<input name="cnt" type="number" min="0" step="0.01" required></label><label class="f">Account for any difference<select name="exp">'+opts(acList().filter(function(a){return a.type==='expense'}),(acCfg().map&&acCfg().map.stockUsed)&&'',function(a){return a.id},acLabel)+'</select></label>',
   async function(fd){var c=Number(fd.get('cnt')),diff=Math.round((c-book)*100)/100;if(!diff){toast('The count agrees with the book. Nothing to record.');closeModal();return}
     if(!confirm((diff<0?'Shortage of ':'Surplus of ')+acM(Math.abs(diff))+'. Record it as a journal?'))return;
     var lines=diff<0?[{acc:fd.get('exp'),dr:-diff,cr:0},{acc:sel.id,dr:0,cr:-diff}]:[{acc:sel.id,dr:diff,cr:0},{acc:fd.get('exp'),dr:0,cr:diff}];
     try{await put('acc/aj_'+uid(),{t:'aj',date:todayS(),desc:'Petty cash count: '+(diff<0?'shortage':'surplus')+' on '+sel.name,lines:lines});closeModal();toast('Recorded.')}catch(e){fail(e)}},{ok:'Record the difference'});
}
/* ----- bank reconciliation ----- */
function acBkAccs(){return acCash().filter(function(a){return a.kind==='bank'||a.kind==='mpesa'})}
function acClearedMap(accId){var c={},before=0,last=null;acAll('ak').filter(function(k){return k.acc===accId&&!k.void}).sort(function(a,b){return (a.n||0)-(b.n||0)}).forEach(function(k){k.items.forEach(function(i){c[i.k]=k.no});last=k});if(last)before=last.stmt;return {map:c,before:before,last:last}}
function acBk(){
  var banks=acBkAccs();if(!banks.length)return '<div class="card empty"><p>Add a bank or M-Pesa account in Setup to reconcile it.</p></div>';
  var R=AC.rec=AC.rec||{acc:banks[0].id,date:todayS(),stmt:'',sel:{}};if(!banks.some(function(b){return b.id===R.acc}))R.acc=banks[0].id;
  var a=acA(R.acc),cm=acClearedMap(a.id),P=acCache(),un=unreconciled(P.posts,a.id,R.date,cm.map);
  var sel=0,tot=0;un.forEach(function(p){if(R.sel[p.key]){sel++;tot+=p.dr-p.cr}});tot=Math.round(tot*100)/100;
  var stmtN=R.stmt===''?null:Number(R.stmt),diff=stmtN==null?null:reconDiff(stmtN,cm.before,un.filter(function(p){return R.sel[p.key]}).map(function(p){return {amt:p.dr-p.cr}}));
  var rows=un.map(function(p){var v=p.dr-p.cr;return '<tr><td><input type="checkbox" data-acck="'+esc(p.key)+'"'+(R.sel[p.key]?' checked':'')+' aria-label="Cleared"></td><td class="mono">'+esc(p.date)+'</td><td class="mono">'+esc(p.no)+'</td><td>'+esc(p.desc)+'<small>'+esc(p.ref||'')+'</small></td><td class="num">'+(v>0?acM(v):'')+'</td><td class="num">'+(v<0?acM(-v):'')+'</td></tr>'}).join('');
  var hist=acAll('ak').sort(function(a,b){return (b.n||0)-(a.n||0)}).slice(0,30).map(function(k){return '<tr><td class="mono">'+esc(k.date)+'</td><td class="mono">'+esc(k.no)+'</td><td>'+esc(acA(k.acc).name)+'</td><td class="num">'+acM(k.stmt)+'</td><td class="num">'+k.items.length+'</td><td>'+(k.void?'<span class="pill off"><i></i>Void</span>':'<button class="btn sm warn" data-act="acVoid" data-id="'+esc(k.id)+'">Void</button>')+'</td></tr>'}).join('');
  return '<div class="card"><h3>Reconcile</h3><div class="filters"><select data-bind="acBkAcc">'+opts(banks,R.acc,function(b){return b.id},acLabel)+'</select><input type="date" data-bind="acBkDate" value="'+esc(R.date)+'" max="'+todayS()+'" aria-label="Statement date"><input type="number" step="0.01" data-bind="acBkStmt" placeholder="Closing balance on the statement" value="'+esc(R.stmt)+'" aria-label="Statement balance"></div>'+
   '<p class="sub">Tick every line that appears on the bank statement. The difference must be zero before you can save. Balance last reconciled: <b>'+acM(cm.before)+'</b>'+(cm.last?' ('+esc(cm.last.date)+')':'')+'.</p>'+
   (rows?tbl(['','Date','No','Details','#Money in','#Money out'],[rows]):'<p class="sub">Every entry up to this date has been reconciled.</p>')+
   '<div class="stats">'+stat('Ticked',sel,acM(tot)+' net')+stat('Statement balance',stmtN==null?'-':acM(stmtN),'entered')+stat('Difference',diff==null?'-':acM(diff),diff===0?'agrees':'must be zero')+'</div><div class="actions"><button class="btn primary" data-act="acRecSave"'+(diff===0&&sel?'':' disabled')+'>Save reconciliation</button><button class="btn" data-act="acRecAll">Tick all</button><button class="btn" data-act="acRecNone">Clear ticks</button></div></div>'+
   (hist?'<div class="card"><h3>Past reconciliations</h3>'+tbl(['Statement date','No','Account','#Statement balance','#Entries',''],[hist])+'</div>':'');
}
async function acRecSave(){
  var R=AC.rec,a=acA(R.acc),cm=acClearedMap(a.id),un=unreconciled(acCache().posts,a.id,R.date,cm.map).filter(function(p){return R.sel[p.key]});
  try{await put('acc/ak_'+uid(),{t:'ak',date:R.date,acc:a.id,stmt:Number(R.stmt),before:cm.before,items:un.map(function(p){return {k:p.key,amt:Math.round((p.dr-p.cr)*100)/100}})});toast('Reconciled.');AC.rec={acc:a.id,date:todayS(),stmt:'',sel:{}}}catch(e){fail(e)}
}
/* ----- ledger ----- */
function acLg(){
  var list=acList(true);if(!list.length)return '';var sel=list.filter(function(a){return a.id===AC.lg})[0]||list[0];AC.lg=sel.id;
  var from=AC.lgFrom||todayS().slice(0,4)+'-01-01',to=AC.lgTo||todayS(),l=ledger(acCache().posts,sel,from,to);
  var rows=l.rows.map(function(r){return '<tr><td class="mono">'+esc(r.p.date)+'</td><td class="mono">'+esc(r.p.no)+'</td><td>'+esc(r.p.desc)+'</td><td class="num">'+(r.p.dr?acM(r.p.dr):'')+'</td><td class="num">'+(r.p.cr?acM(r.p.cr):'')+'</td><td class="num">'+acM(r.bal)+'</td></tr>'}).join('');
  return '<div class="filters"><select data-bind="acLgAcc">'+opts(list,sel.id,function(a){return a.id},acLabel)+'</select><input type="date" data-bind="acLgFrom" value="'+esc(from)+'" aria-label="From"><input type="date" data-bind="acLgTo" value="'+esc(to)+'" aria-label="To"></div><div class="stats">'+stat('Opening balance',acM(l.opening),from)+stat('Closing balance',acM(l.closing),to)+'</div>'+(rows?tbl(['Date','No','Details','#Debit','#Credit','#Balance'],[rows]):'<div class="card empty"><p>No entries in this period.</p></div>')+'<p class="sub">Every cash and bank account\'s ledger is its cash book. For full printable and exportable ledgers use Reports.</p>';
}
/* ----- statements ----- */
function acRp(){
  var items=AC_REPS.filter(function(r){return acRepOk(r)});
  return '<div class="card"><h3>Final accounts and records</h3><p class="sub">Open any statement in Reports, where it can be previewed, printed and saved as PDF or Excel for any period.</p>'+tbl(['Statement',''],[items.map(function(r){return '<tr><td><b>'+esc(r.name.replace(/^Accounts: /,''))+'</b></td><td style="text-align:right"><button class="btn sm primary" data-act="acOpenRep" data-id="'+r.id+'">Open</button></td></tr>'}).join('')])+'</div>';
}
/* ----- setup ----- */
function acSe(){
  var list=acList(true),cfg=acCfg(),M=cfg.map||{},kinds={'':'',cash:'Cash in hand',bank:'Bank',petty:'Petty cash',mpesa:'M-Pesa',receivable:'Fees receivable',inventory:'Stores and inventory',payable:'Suppliers'};
  var rows=list.map(function(a){return '<tr><td class="mono">'+esc(a.code)+'</td><td><b>'+esc(a.name)+'</b>'+(a.active===false?' <span class="pill off"><i></i>Inactive</span>':'')+'</td><td>'+esc(TYPE_NAME[a.type]||a.type)+'</td><td>'+esc(kinds[a.kind||'']||'')+'</td><td style="text-align:right"><button class="btn sm" data-act="acEdit" data-id="'+esc(a.id)+'">Edit</button></td></tr>'}).join('');
  var map=function(key,label,type){return '<label class="f">'+label+'<select data-acmap="'+key+'"><option value="">Not mapped</option>'+opts(list.filter(function(a){return a.type===type&&a.active!==false}),M[key]||'',function(a){return a.id},acLabel)+'</select></label>'};
  return '<div class="actions"><button class="btn primary" data-act="acEdit">Add account</button>'+(list.length?'':'<button class="btn" data-act="acSeed">Load the standard chart of accounts</button>')+'</div>'+
   (!list.length?'<div class="note"><span>Start by loading the standard chart of accounts. It suits a school or a resort, and you can add, rename or switch off accounts afterwards. Then enter the opening balances as the first journal.</span></div>':'')+
   (rows?tbl(['Code','Account','Type','Kind',''],[rows]):'')+
   (list.length?'<div class="card"><h3>Automatic postings</h3><p class="sub">Fees received, supplier purchases and payments and stores issues are posted to these accounts for you. Fees are recorded when received (cash basis); goods received as fees in kind go to stock.</p><div class="formgrid">'+map('cash','Cash received','asset')+map('mpesa','M-Pesa received','asset')+map('bank','Bank and cheques','asset')+map('inventory','Stores and inventory','asset')+map('payable','Suppliers (creditors)','liability')+map('feesIncome','School fees income','income')+map('stockUsed','Cost of stock issued','expense')+(hasMod('market')?map('mkSales','Shop sales income (excl. VAT)','income')+map('mkVat','VAT output payable','liability')+map('mkCogs','Cost of goods sold','expense')+map('mkDebtors','Shop customer accounts','asset')+map('mkShort','Cash shortages and overs','expense'):'')+(hasMod('fuel')?map('fuSales','Fuel sales income (excl. VAT)','income')+map('fuVat','Fuel VAT output payable','liability')+map('fuCogs','Cost of fuel sold','expense')+map('fuDebtors','Fuel credit customers','asset')+map('fuShort','Fuel cash shortages and overs','expense')+map('fuLoss','Fuel stock losses and gains','expense'):'')+(hasMod('rental')?map('rtRec','Tenants rent and bills receivable','asset')+map('rtRent','Rent income','income')+map('rtWater','Water charges','income')+map('rtElec','Electricity charges','income')+map('rtPen','Late penalties and damages','income')+map('rtOther','Other rental charges','income')+map('rtDep','Tenant deposits held','liability'):'')+(hasMod('hotel')?map('htRec','Hotel guest accounts','asset')+map('htRoom','Room revenue','income')+map('htFood','Food and beverage sales','income')+map('htOther','Laundry and other hotel services','income')+map('htVat','VAT payable (hotel)','liability'):'')+(hasMod('biz')?map('petty','Petty cash (paid from petty cash)','asset')+map('bzInc','Project sales and income','income')+map('bzExp','Project costs (general)','expense')+map('bzExpLab','Project labour','expense')+map('bzExpInp','Project inputs and stock','expense')+map('bzExpHouse','Household and education costs','expense')+map('bzDebtors','Project customers owing','asset')+map('bzAssets','Project assets and structures','asset')+map('bzCapital','Owner capital put in','equity')+map('bzDraw','Owner drawings','equity')+map('bzLoan','Project loans','liability')+map('bzGain','Gain or loss on sale of assets','income'):'')+'</div>'+
   (hasMod('biz')?'<label class="chk"><input type="checkbox" id="acPostBiz"'+(cfg.post&&cfg.post.biz===false?'':' checked')+'> Post project and household entries automatically</label>':'')+'<label class="chk"><input type="checkbox" id="acPostFees"'+(cfg.post&&cfg.post.fees===false?'':' checked')+'> Post school fees automatically</label><label class="chk"><input type="checkbox" id="acPostStores"'+(cfg.post&&cfg.post.stores===false?'':' checked')+'> Post stores purchases, payments and issues automatically</label>'+
   '<div class="formgrid"><label class="f">Books start on<small>Nothing can be dated earlier</small><input type="date" id="acOpen" value="'+esc(cfg.open||'')+'"></label><label class="f">Books closed up to<small>No entries or voids on or before this date. It can only move forward.</small><input type="date" id="acLock" value="'+esc(cfg.lock||'')+'"></label></div><div class="actions"><button class="btn primary" data-act="acCfgSave">Save settings</button></div></div>':'');
}
function acEditDlg(id){
  var a=id?S.acc[id]:null;
  openModal(a?'Edit account':'Add account','<div class="formgrid"><label class="f">Code<input name="code" required maxlength="10" value="'+esc(a?a.code:'')+'"'+(a?' disabled':'')+'></label><label class="f">Account name<input name="name" required maxlength="80" value="'+esc(a?a.name:'')+'"></label><label class="f">Type<select name="type"'+(a?' disabled':'')+'>'+opts(TYPES,a?a.type:'expense',function(x){return x},function(x){return TYPE_NAME[x]})+'</select></label><label class="f">Kind<small>Cash, bank, M-Pesa and petty cash accounts hold money</small><select name="kind"'+(a?' disabled':'')+'>'+opts([['','Ordinary account'],['cash','Cash in hand'],['bank','Bank account'],['mpesa','M-Pesa account'],['petty','Petty cash'],['receivable','Fees receivable'],['inventory','Stores and inventory'],['payable','Suppliers (creditors)']],a?a.kind||'':'',function(x){return x[0]},function(x){return x[1]})+'</select></label></div><label class="chk"><input type="checkbox" name="active"'+(!a||a.active!==false?' checked':'')+'> Active</label>'+(a?'<p class="sub">The code, type and kind cannot change once the account exists.</p>':''),
   async function(fd){try{var d=a?{t:'ac',name:String(fd.get('name')).trim(),active:!!fd.get('active')}:{t:'ac',code:String(fd.get('code')).trim(),name:String(fd.get('name')).trim(),type:fd.get('type'),kind:fd.get('kind')||'',active:!!fd.get('active')};if(a)d=Object.assign({},a,d);await put('acc/'+(a?a.id:'ac_'+uid()),d);closeModal();toast('Saved.')}catch(e){fail(e)}});
}
async function acSeed(){
  try{var ch=standardChart(),items=ch.map(function(c){return ['acc/ac_'+c.code.replace(/[^A-Za-z0-9]/g,'')+uid().slice(0,6),Object.assign({t:'ac',active:true},c)]});await writeAll(items);
    var all=items.map(function(i){return Object.assign({id:i[0].slice(4)},i[1])});await put('acc/cfg',{t:'cfg',open:'',lock:'',map:defaultMap(all),post:{fees:true,stores:true,market:true,fuel:true,rental:true,hotel:true,biz:true}});toast('Chart of accounts loaded. Enter the opening balances as a journal.')}catch(e){fail(e)}
}
async function acCfgSave(){
  var c=Object.assign({},acCfg(),{t:'cfg'}),M=Object.assign({},c.map||{});
  ['cash','mpesa','bank','inventory','payable','feesIncome','stockUsed','mkSales','mkVat','mkCogs','mkDebtors','mkShort','fuSales','fuVat','fuCogs','fuDebtors','fuShort','fuLoss','rtRec','rtRent','rtWater','rtElec','rtPen','rtOther','rtDep','htRec','htRoom','htFood','htOther','htVat','petty','bzInc','bzExp','bzExpLab','bzExpInp','bzExpHouse','bzDebtors','bzAssets','bzCapital','bzDraw','bzLoan','bzGain'].forEach(function(k){var e=document.querySelector('[data-acmap="'+k+'"]');if(e)M[k]=e.value});M.cheque=M.bank;
  c.map=M;c.post={fees:!!$('#acPostFees').checked,stores:!!$('#acPostStores').checked,market:true,fuel:true,rental:true,hotel:true,biz:!$('#acPostBiz')||!!$('#acPostBiz').checked};c.open=$('#acOpen').value;c.lock=$('#acLock').value;
  try{await put('acc/cfg',c);toast('Saved.')}catch(e){fail(e)}
}
/* ----- reports ----- */
var AC_REPS=[
 {id:'ac_tb',name:'Accounts: trial balance',min:1,ac:1,f:'asat'},
 {id:'ac_fy',name:'Accounts: financial years (open, closed, surplus carried forward)',min:1,ac:1,f:'asat'},
 {id:'ac_is',name:'Accounts: income statement (income and expenditure)',min:1,ac:1,f:'range'},
 {id:'ac_bs',name:'Accounts: balance sheet (statement of financial position)',min:1,ac:1,f:'asat'},
 {id:'ac_cf',name:'Accounts: cash flow statement',min:1,ac:1,f:'range'},
 {id:'ac_gl',name:'Accounts: general ledger',min:1,ac:1,f:'range acct'},
 {id:'ac_cb',name:'Accounts: cash book (cash, bank and petty cash)',min:1,ac:1,f:'range acct'},
 {id:'ac_pc',name:'Accounts: petty cash book',min:1,ac:1,f:'range'},
 {id:'ac_ex',name:'Accounts: expenses by account',min:1,ac:1,f:'range'},
 {id:'ac_je',name:'Accounts: vouchers and journals register',min:1,ac:1,f:'range'},
 {id:'ac_br',name:'Accounts: bank reconciliation statement',min:1,ac:1,f:'asat acct'}];
function acRepOk(r){return acAccess()}

/* ---------- financial years ---------- */
function acFys(){return acAll('fy').slice().sort(function(a,b){return String(a.start).localeCompare(b.start)})}
function acAddDay(d,n){var x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
function acYearEnd(start){var x=new Date(start+'T00:00:00Z');x.setUTCFullYear(x.getUTCFullYear()+1);x.setUTCDate(x.getUTCDate()-1);return x.toISOString().slice(0,10)}
function acFyNet(f){var P=acCache(),list=acList(true),b=balances(P.posts.filter(function(p){return !p.closing}),list,f.start,f.end),inc=0,exp=0,lines=[];
  list.forEach(function(a){var x=b[a.id];if(!x)return;if(a.type==='income'){var n=Math.round((x.cr-x.dr)*100)/100;if(n){inc+=n;lines.push({acc:a.id,dr:n>0?n:0,cr:n<0?-n:0})}}else if(a.type==='expense'){var m=Math.round((x.dr-x.cr)*100)/100;if(m){exp+=m;lines.push({acc:a.id,dr:m<0?-m:0,cr:m>0?m:0})}}});
  inc=Math.round(inc*100)/100;exp=Math.round(exp*100)/100;return {inc:inc,exp:exp,sur:Math.round((inc-exp)*100)/100,lines:lines}}
function acFy(){
  var F=acFys(),openF=F.filter(function(f){return f.status!=='closed'}),cur=S.cfg.currency||'';
  var rows=F.map(function(f){var n=f.status==='closed'?f.sum||{}:null,live=f.status!=='closed'?acFyNet(f):null,over=f.end<todayS();return '<tr><td><b>'+esc(f.name)+'</b></td><td>'+esc(f.start)+' to '+esc(f.end)+'</td><td>'+(f.status==='closed'?'<span class="pill off"><i></i>Closed</span>':'<span class="pill ok"><i></i>Open</span>')+'</td><td class="num">'+acM(n?n.income:live.inc)+'</td><td class="num">'+acM(n?n.expense:live.exp)+'</td><td class="num"><b>'+acM(n?n.surplus:live.sur)+'</b></td><td style="text-align:right;white-space:nowrap">'+(f.status==='closed'?esc(f.closedAt?'Closed '+dstr(f.closedAt):''):'<button class="btn sm" data-act="acFyEdit" data-id="'+esc(f.id)+'">Edit</button> '+(over&&openF[0]&&openF[0].id===f.id?'<button class="btn sm primary" data-act="acFyClose" data-id="'+esc(f.id)+'">Close year</button>':''))+'</td></tr>'}).join('');
  var last=F[F.length-1];
  return '<div class="card"><h2>Financial years<small>'+F.length+'</small></h2><div class="actions"><button class="btn primary" data-act="acFyNew"'+(last&&last.status!=='closed'?' disabled title="Close the current year first"':'')+'>Open a financial year</button></div>'+(F.length?tbl(['Year','Period','Status','#Income','#Expenses','#Surplus or deficit',''],[rows]):'<p class="sub">No financial year yet. Open the first one with its start and end dates.</p>')+
   '<p class="sub">Closing a year moves its income and expenses into the retained surplus (a closing journal dated the last day), locks the books to that date, and opens the next year. Balances in bank, cash, debtors, stores and creditors simply carry on. The year\u2019s income statement still shows its figures after closing. A closed year can no longer be changed.</p></div>';
}
function acFyDlg(id){
  var f=id?S.acc[id]:null,F=acFys(),last=F[F.length-1],start=f?f.start:(last?acAddDay(last.end,1):(acCfg().open||todayS().slice(0,4)+'-01-01')),eq=acList().filter(function(a){return a.type==='equity'});
  openModal(f?'Edit financial year':'Open a financial year','<div class="formgrid"><label class="f">Name<input name="name" required maxlength="40" value="'+esc(f?f.name:start.slice(0,4)+(start.slice(5)==='01-01'?'':'/'+(+start.slice(0,4)+1)))+'"></label><label class="f">Starts<input type="date" name="start" required value="'+esc(start)+'"'+(f?' disabled':'')+'></label><label class="f">Ends<input type="date" name="end" required value="'+esc(f?f.end:acYearEnd(start))+'"'+(f?' disabled':'')+'></label><label class="f">Retained surplus account<small>Where each year\u2019s surplus or deficit is carried</small><select name="re"><option value="">Choose when closing</option>'+opts(eq,f?f.re||'':'',function(a){return a.id},acLabel)+'</select></label></div><label class="f">Note<input name="note" maxlength="200" value="'+esc(f?f.note||'':'')+'"></label>',
   async function(fd){try{var d={t:'fy',name:fd.get('name'),start:fd.get('start'),end:fd.get('end'),re:fd.get('re'),note:fd.get('note')};if(f)await db.doc('acc/'+id).update(clean({name:d.name,re:d.re,note:d.note}));else await put('acc/fy_'+uid(),d);closeModal();toast('Saved.')}catch(e){fail(e)}},{ok:'Save'});
}
function acFyClose(id){
  var f=S.acc[id],n=acFyNet(f),eq=acList().filter(function(a){return a.type==='equity'});
  if(!eq.length){toast('Add a retained surplus (equity) account in Setup first.');return}
  var guess=f.re||(eq.filter(function(a){return /retain|accumul|surplus|reserve/i.test(a.name)})[0]||eq[0]).id;
  if(!n.lines.length){toast('This year has no income or expenses, so there is nothing to close. Enter the year\u2019s entries first.');return}
  openModal('Close '+f.name,'<p>Period <b>'+esc(f.start)+' to '+esc(f.end)+'</b></p><div class="stats">'+stat('Income','KES '+acM(n.inc),'')+stat('Expenses','KES '+acM(n.exp),'')+stat(n.sur>=0?'Surplus':'Deficit','KES '+acM(Math.abs(n.sur)),'')+'</div><label class="f">Carry the result to<select name="re" required>'+opts(eq,guess,function(a){return a.id},acLabel)+'</select></label><p class="sub">This enters a closing journal dated '+esc(f.end)+', locks the books to that date and opens the next year. Check the bank reconciliations and the trial balance first. It cannot be undone.</p>',
   async function(fd){
     try{
       var lines=n.lines.slice(),re=fd.get('re'),eqDr=n.sur<0?-n.sur:0,eqCr=n.sur>0?n.sur:0;if(eqDr||eqCr)lines.push({acc:re,dr:eqDr,cr:eqCr});
       var jid='aj_'+uid();await put('acc/'+jid,{t:'aj',date:f.end,desc:'Close financial year '+f.name,ref:f.name,close:id,lines:lines});
       var lk=acCfg().lock;if(!lk||lk<f.end)await db.doc('acc/cfg').update(clean({lock:f.end}));
       await db.doc('acc/'+id).update(clean({status:'closed',cj:jid,re:re,sum:{income:n.inc,expense:n.exp,surplus:n.sur}}));
       var ns=acAddDay(f.end,1);await put('acc/fy_'+uid(),{t:'fy',name:ns.slice(0,4)+(ns.slice(5)==='01-01'?'':'/'+(+ns.slice(0,4)+1)),start:ns,end:acYearEnd(ns),re:re});
       auditLog('Financial year closed',f.name+', surplus '+n.sur);closeModal();toast(f.name+' closed. The next year is open.');
     }catch(e){fail(e)}},{ok:'Close the year'});
}
function acRepCtl(f){if(f.indexOf('acct')<0)return '';var l=(AC_REPS.filter(function(r){return r.id===ui.rep})[0]||{}).id==='ac_br'?acBkAccs():acList(true);return '<select data-bind="acRepAcc" aria-label="Account"><option value="">'+(ui.rep==='ac_br'?'Choose account':ui.rep==='ac_cb'?'All cash and bank accounts':'All accounts')+'</option>'+opts(l,ui.acRepAcc||'',function(a){return a.id},acLabel)+'</select>'}
function acRep(id){
  var from=ui.repFrom||'',to=ui.repTo||todayS(),list=acList(true),P=acCache(),posts=P.posts,cur=S.cfg.currency||'',blank='',sel=ui.acRepAcc||'';
  var sec=function(rows,title,sign,out){out.push(['',title.toUpperCase(),blank]);rows.rows.forEach(function(r){out.push([r.code,r.name,r.amt])});out.push(['','Total '+title.toLowerCase(),rows.total])};
  if(id==='ac_fy'){return {cols:['Year','Starts','Ends','Status','#Income','#Expenses','#Surplus or deficit carried forward','Closed on','Closed by'],rows:acFys().map(function(f){var c=f.sum||{};return [f.name,f.start,f.end,f.status==='closed'?'Closed':'Open',f.status==='closed'?c.income:'',f.status==='closed'?c.expense:'',f.status==='closed'?c.surplus:'',f.closedAt?dstr(f.closedAt):'',f.closedBy||'']})}}
  if(id==='ac_tb'){var t=trialBalance(posts,list,to),rows=t.rows.map(function(r){return [r.code,r.name,TYPE_NAME[r.type],r.dr||blank,r.cr||blank]});rows.push(['','TOTAL','',t.dr,t.cr]);if(!t.ok)rows.push(['','OUT OF BALANCE','',blank,Math.round((t.dr-t.cr)*100)/100]);return {cols:['Code','Account','Type','#Debit','#Credit'],rows:rows}}
  if(id==='ac_is'){var s=incomeStatement(posts,list,from,to),out=[];sec(s.income,'Income',1,out);sec(s.expense,'Expenses',1,out);out.push(['',s.surplus<0?'DEFICIT FOR THE PERIOD':'SURPLUS FOR THE PERIOD',s.surplus]);return {cols:['Code','Account','#Amount ('+cur+')'],rows:out}}
  if(id==='ac_bs'){var b=balanceSheet(posts,list,to),o=[];sec(b.assets,'Assets',1,o);sec(b.liabilities,'Liabilities',1,o);o.push(['','EQUITY',blank]);b.equity.rows.forEach(function(r){o.push([r.code,r.name,r.amt])});o.push(['','Accumulated surplus (all periods to date)',b.surplus]);o.push(['','Total equity',b.equityTotal]);o.push(['','TOTAL LIABILITIES AND EQUITY',Math.round((b.liabilities.total+b.equityTotal)*100)/100]);if(!b.ok)o.push(['','OUT OF BALANCE',b.diff]);return {cols:['Code','Account','#Amount ('+cur+')'],rows:o}}
  if(id==='ac_cf'){var c=cashFlow(posts,list,from,to),o2=[];o2.push(['','Cash and bank at the start',c.opening]);o2.push(['','CASH RECEIVED',blank]);c.inflow.rows.forEach(function(r){o2.push([r.code,r.name,r.amt])});o2.push(['','Total received',c.inflow.total]);o2.push(['','CASH PAID OUT',blank]);c.outflow.rows.forEach(function(r){o2.push([r.code,r.name,r.amt])});o2.push(['','Total paid out',c.outflow.total]);o2.push(['','Net movement',c.net]);o2.push(['','CASH AND BANK AT THE END',c.closing]);return {cols:['Code','Account','#Amount ('+cur+')'],rows:o2}}
  if(id==='ac_gl'||id==='ac_cb'||id==='ac_pc'){
    var accs=id==='ac_pc'?acCash().filter(function(a){return a.kind==='petty'}):id==='ac_cb'?acCash():list;if(sel)accs=accs.filter(function(a){return a.id===sel});
    var o3=[];accs.forEach(function(a){var l=ledger(posts,a,from,to);if(!l.rows.length&&!l.opening)return;o3.push([acLabel(a),'','Opening balance','',blank,l.opening]);l.rows.forEach(function(r){o3.push([acLabel(a),r.p.date,(r.p.no?r.p.no+' ':'')+r.p.desc,r.p.ref||'',r.p.dr||blank,r.p.cr||blank,r.bal])});o3.push([acLabel(a),'','Closing balance','',blank,blank,l.closing])});
    return {cols:['Account','Date','Details','Reference','#Debit','#Credit','#Balance'],rows:o3.map(function(r){return r.length===7?r:[r[0],r[1],r[2],r[3],r[4],r[4]===blank?blank:blank,r[5]]})};
  }
  if(id==='ac_ex'){var s2=incomeStatement(posts,list,from,to),rr=s2.expense.rows.map(function(r){return [r.code,r.name,r.amt]});rr.push(['','TOTAL EXPENSES',s2.expense.total]);return {cols:['Code','Account','#Amount ('+cur+')'],rows:rr}}
  if(id==='ac_je'){var o4=[];acAll('aj').concat(acTx()).sort(function(a,b){return a.date<b.date?-1:a.date>b.date?1:(a.no<b.no?-1:1)}).forEach(function(d){if(d.date<from||d.date>to)return;var w=d.t==='aj'?{who:d.desc,acct:'',via:'',kind:'Journal'}:acWhat(d);o4.push([d.date,d.no,w.kind,w.who+(w.acct?' ('+w.acct+')':''),w.via,d.t==='at'?d.amt:d.total,d.void?'VOID: '+(d.voidWhy||''):''])});return {cols:['Date','No','Type','Details','Account','#Amount','Status'],rows:o4}}
  if(id==='ac_br'){
    var a=sel?acA(sel):acBkAccs()[0];if(!a)return {cols:['Item','#Amount'],rows:[]};var cm=acClearedMap(a.id),led=ledger(posts,a,'',to).closing,un=unreconciled(posts,a.id,to,cm.map),o5=[];
    var inT=0,outT=0;un.forEach(function(p){var v=p.dr-p.cr;if(v>0)inT+=v;else outT+=-v});inT=Math.round(inT*100)/100;outT=Math.round(outT*100)/100;
    var bankBal=Math.round((led-inT+outT)*100)/100;
    o5.push(['Balance per cash book as at '+to+' ('+acLabel(a)+')',led]);o5.push(['Less: money in not yet on the statement',blank]);un.filter(function(p){return p.dr-p.cr>0}).forEach(function(p){o5.push(['   '+p.date+' '+p.no+' '+p.desc,-(p.dr-p.cr)])});o5.push(['Add: money out not yet on the statement',blank]);un.filter(function(p){return p.dr-p.cr<0}).forEach(function(p){o5.push(['   '+p.date+' '+p.no+' '+p.desc,p.cr-p.dr])});o5.push(['BALANCE PER BANK STATEMENT (expected)',bankBal]);
    return {cols:['Item','#Amount ('+cur+')'],rows:o5};
  }
  return {cols:[],rows:[]};
}
/* ----- events ----- */
document.addEventListener('change',function(ev){
  var t=ev.target;if(!t)return;
  if(t.dataset&&t.dataset.acck!==undefined&&AC.rec){if(t.checked)AC.rec.sel[t.dataset.acck]=1;else delete AC.rec.sel[t.dataset.acck];render();return}
  var b=t.dataset&&t.dataset.bind;if(!b)return;
  if(b==='acBkAcc'){AC.rec={acc:t.value,date:AC.rec?AC.rec.date:todayS(),stmt:'',sel:{}};render()}
  else if(b==='acBkDate'&&AC.rec){AC.rec.date=t.value;AC.rec.sel={};render()}
  else if(b==='acBkStmt'&&AC.rec){AC.rec.stmt=t.value;render()}
  else if(b==='acLgAcc'){AC.lg=t.value;render()}else if(b==='acLgFrom'){AC.lgFrom=t.value;render()}else if(b==='acLgTo'){AC.lgTo=t.value;render()}
  else if(b==='acPcSel'){AC.pc=t.value;render()}
});
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;if(a.indexOf('ac')!==0||a==='acAccess')return;
  if(a==='acPay')acPayDlg(false);else if(a==='acPetty')acPayDlg(true);else if(a==='acRcv')acRcvDlg();else if(a==='acTrf')acTrfDlg();
  else if(a==='acTopup'){var bk=acCash().filter(function(x){return x.kind!=='petty'})[0];acTrfDlg(bk&&bk.id,AC.pc,'','Petty cash top-up')}
  else if(a==='acJnl')acJnlDlg();else if(a==='acCount')acCountDlg();else if(a==='acVoid')acVoid(id);else if(a==='acPrint')acPrint(id);
  else if(a==='acFyNew')acFyDlg();else if(a==='acFyEdit')acFyDlg(id);else if(a==='acFyClose')acFyClose(id);
  else if(a==='acEdit')acEditDlg(id);else if(a==='acSeed')acSeed();else if(a==='acCfgSave')acCfgSave();else if(a==='acRecSave')acRecSave();
  else if(a==='acRecAll'&&AC.rec){var cm=acClearedMap(AC.rec.acc);unreconciled(acCache().posts,AC.rec.acc,AC.rec.date,cm.map).forEach(function(p){AC.rec.sel[p.key]=1});render()}
  else if(a==='acRecNone'&&AC.rec){AC.rec.sel={};render()}
  else if(a==='acOpenRep'){ui.rep=id;ui.view='reports';render()}
});
