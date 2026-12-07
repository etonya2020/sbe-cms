/* ================= school fees: structure, payments, receipts, balances, arrears ================= */
/*@@FCALC@@*/
S.fe={cfg:null,fs:{}};S.fp={};var feY=0,feP=null,feSubbed=0;
function feAccess(){return hasMod('fees')&&hasMod('school')&&hasRight('fees')}
function feCfg(){var c=S.fe.cfg||{};return {portal:c.portal===true,note:c.note||'',cur:c.cur||'KES'}}
function feYear(){return ui.feYr||new Date().getFullYear()}
function feM(n){n=Math.round((+n||0)*100)/100;return (n<0?'-':'')+Math.abs(n).toLocaleString('en-KE',{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2})}
function feSubscribe(){
  if(!feAccess()||feSubbed)return;feSubbed=1;
  db.collection('fees').onSnapshot(function(q){var m=mapDocs(q),o={cfg:null,fs:{}};Object.keys(m).forEach(function(k){var d=m[k];if(d.t==='cfg')o.cfg=d;else if(d.t==='fs')o.fs[k]=d});S.fe=o;sched()},function(){});
  feLoad(feYear());
}
function feLoad(y){
  if(!db||!feAccess()||feY===y)return;feY=y;if(typeof feP==='function')try{feP()}catch(e){}
  feP=db.collection('feepay').where('yr','==',y).onSnapshot(function(q){S.fp=mapDocs(q);sched()},function(){});
}
function feStructs(){return Object.keys(S.fe.fs).map(function(k){return S.fe.fs[k]})}
function feEntries(){return Object.keys(S.fp).map(function(k){return S.fp[k]})}
function feLevels(){var o={};scClasses().forEach(function(c){o[scLevel(c)]=1});return Object.keys(o).sort()}
function feThrough(){return ui.feAll?(feYear()+'-12-31'):todayS()}
function feStmt(st,through){return feStatement(st,scLevel(S.sc.cl[st.cls]),feStructs(),feEntries(),scCfg().terms,feYear(),through||feThrough())}
function feRows(through,cls){return scStudents(cls||'').map(function(s){var m=feStmt(s,through),cr=0,w=0;m.rows.forEach(function(r){if(r.kind==='waiver')w+=r.cr});return {s:s,m:m,waived:w}})}
function feWords(n){
  n=Math.floor(Math.abs(n));if(!n)return 'Zero';var a=['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'],b=['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  function h(x){var s='';if(x>=100){s+=a[Math.floor(x/100)]+' hundred';x%=100;if(x)s+=' and '}if(x>=20){s+=b[Math.floor(x/10)]+(x%10?'-'+a[x%10].toLowerCase():'')}else if(x)s+=a[x];return s}
  var o=[],g=[[1e9,'billion'],[1e6,'million'],[1e3,'thousand']];g.forEach(function(p){if(n>=p[0]){o.push(h(Math.floor(n/p[0]))+' '+p[1]);n%=p[0]}});if(n)o.push(h(n));return o.join(', ')
}
/* ---------- the page ---------- */
function vFees(){
  var tabs=[['ov','Overview'],['rec','Receive payment'],['bal','Balances and arrears'],['str','Fee structure'],['set','Setup']],tab=ui.tab.fe;if(!tabs.some(function(t){return t[0]===tab}))tab=tabs[0][0];
  feSubscribe();
  var seg='<div class="seg" role="group" aria-label="Fees">'+tabs.map(function(t){return '<button data-act="tab" data-t="fe" data-v="'+t[0]+'" aria-pressed="'+(tab===t[0])+'">'+esc(t[1])+'</button>'}).join('')+'</div>';
  var yrs=[];for(var y=new Date().getFullYear()+1;y>=new Date().getFullYear()-4;y--)yrs.push(y);
  var yr='<select data-bind="feYr" aria-label="Year">'+opts(yrs,feYear(),function(x){return x},function(x){return x})+'</select>';
  var body={ov:feOverview,rec:feReceive,bal:feBalances,str:feStructure,set:feSetup}[tab]();
  return head('School fees','Fee structure, payments, receipts, balances and arrears',yr+seg+'<button class="btn" data-act="feReports">Reports</button>')+(scTerms&&!scCfg().terms.length?'<div class="note bad"><span>Add the school terms first: Academics, then Setup, Terms. Fees are billed term by term.</span></div>':'')+body;
}
function feOverview(){
  var R=feRows(),cur=feCfg().cur,billed=0,paid=0,bal=0,w=0;R.forEach(function(x){billed+=x.m.charged;paid+=x.m.paid;bal+=x.m.balance;w+=x.waived});
  var td=todayS(),today=feEntries().filter(function(e){return e.type==='pay'&&!e.void&&e.date===td}),tsum=today.reduce(function(a,e){return a+e.amt},0);
  var by={};R.forEach(function(x){var c=x.s.cls;by[c]=by[c]||{n:0,b:0,p:0,bal:0};by[c].n++;by[c].b+=x.m.charged;by[c].p+=x.m.paid;by[c].bal+=x.m.balance});
  var rows=Object.keys(by).sort(function(a,b){return scName(S.sc.cl,a).localeCompare(scName(S.sc.cl,b))}).map(function(c){var v=by[c];return '<tr><td>'+esc(scName(S.sc.cl,c))+'</td><td class="num">'+v.n+'</td><td class="num">'+feM(v.b)+'</td><td class="num">'+feM(v.p)+'</td><td class="num"><b>'+feM(v.bal)+'</b></td><td class="num">'+(v.b?Math.round(v.p*100/v.b):0)+'%</td></tr>'}).join('');
  var rec=feEntries().filter(function(e){return !e.void}).sort(function(a,b){return (b.at||0)-(a.at||0)}).slice(0,8).map(function(e){var s=S.pu.st[e.stu]||{};return '<tr><td>'+esc(e.date)+'</td><td class="mono">'+esc(e.no||'')+'</td><td>'+esc(s.name||'')+'</td><td>'+esc(e.type==='pay'?e.method:e.type)+'</td><td class="num">'+feM(e.amt)+'</td><td style="text-align:right">'+(e.type==='pay'?'<button class="btn sm" data-act="feRcpt" data-id="'+esc(e.id)+'">Receipt</button>':'')+'</td></tr>'}).join('');
  return '<div class="stats">'+stat('Billed '+feYear(),cur+' '+feM(billed),'terms started')+stat('Collected',cur+' '+feM(paid),billed?Math.round(paid*100/billed)+'% of billed':'')+stat('Outstanding',cur+' '+feM(bal),R.filter(function(x){return x.m.balance>0}).length+' students owe')+stat('Collected today',cur+' '+feM(tsum),today.length+' receipt(s)')+'</div>'+
   '<div class="card"><h2>By class<small>'+feYear()+'</small></h2>'+(rows?tbl(['Class','#Students','#Billed','#Collected','#Balance','#Rate'],[rows]):'<p class="sub">No students yet.</p>')+'</div>'+
   '<div class="card"><h2>Latest entries</h2>'+(rec?tbl(['Date','No','Student','Type','#Amount',''],[rec]):'<p class="sub">Nothing recorded for '+feYear()+' yet. Open Receive payment.</p>')+'</div>';
}
function feReceive(){
  var q=String(ui.feQ||'').toLowerCase().trim(),L=q?scStudents('').filter(function(s){return String(s.name+' '+s.adm+' '+(s.guardian||'')).toLowerCase().indexOf(q)>-1}).slice(0,12):[];
  var rows=L.map(function(s){var m=feStmt(s);return '<tr><td>'+esc(s.adm||'')+'</td><td>'+esc(s.name)+'</td><td>'+esc(scName(S.sc.cl,s.cls))+'</td><td class="num"><b>'+feM(m.balance)+'</b></td><td style="text-align:right;white-space:nowrap"><button class="btn primary sm" data-act="fePay" data-id="'+esc(s.id)+'">Receive payment</button><button class="btn sm" data-act="feStmt" data-id="'+esc(s.id)+'">Statement</button></td></tr>'}).join('');
  return '<div class="card"><h2>Receive a payment</h2><div class="filters"><input id="feQ" data-bind="feQ" type="search" placeholder="Type the student\'s name, admission number or parent\'s name" value="'+esc(ui.feQ||'')+'" style="min-width:280px" autofocus></div>'+(q?(rows?tbl(['Adm no','Student','Class','#Balance',''],[rows]):'<p class="sub">No student matches.</p>'):'<p class="sub">Search for the student, press Receive payment, and the receipt prints at once.</p>')+'</div>';
}
function feBalances(){
  var cls=ui.feCls||'',st=ui.feSt||'owing',q=String(ui.feBq||'').toLowerCase().trim(),cur=feCfg().cur,R=feRows(feThrough(),cls).filter(function(x){return (st==='all'||(st==='owing'&&x.m.balance>0)||(st==='clear'&&x.m.balance<=0&&(x.m.charged||x.m.rows.length))||(st==='credit'&&x.m.balance<0))&&(!q||String(x.s.name+' '+x.s.adm).toLowerCase().indexOf(q)>-1)}).sort(function(a,b){return b.m.balance-a.m.balance});
  var tb=R.reduce(function(a,x){return a+x.m.balance},0),tp=R.reduce(function(a,x){return a+x.m.paid},0),tc=R.reduce(function(a,x){return a+x.m.charged},0);
  var rows=R.map(function(x){return '<tr><td>'+esc(x.s.adm||'')+'</td><td>'+esc(x.s.name)+'<small>'+esc(x.s.guardian||'')+(x.s.phone?' · '+esc(x.s.phone):'')+'</small></td><td>'+esc(scName(S.sc.cl,x.s.cls))+'</td><td class="num">'+feM(x.m.charged)+'</td><td class="num">'+feM(x.m.paid)+'</td><td class="num"><b>'+feM(x.m.balance)+'</b></td><td style="text-align:right;white-space:nowrap"><button class="btn primary sm" data-act="fePay" data-id="'+esc(x.s.id)+'">Receive</button><button class="btn sm" data-act="feStmt" data-id="'+esc(x.s.id)+'">Statement</button></td></tr>'}).join('');
  var f='<div class="filters"><select data-bind="feCls" aria-label="Class"><option value="">All classes</option>'+opts(scClasses(),cls,function(x){return x.id},function(x){return x.name})+'</select><select data-bind="feSt" aria-label="Show">'+opts([['owing','Owing'],['clear','Cleared'],['credit','Overpaid'],['all','Everyone']],st,function(x){return x[0]},function(x){return x[1]})+'</select><input id="feBq" data-bind="feBq" type="search" placeholder="Search" value="'+esc(ui.feBq||'')+'"><label class="chk"><input type="checkbox" data-bind="feAll"'+(ui.feAll?' checked':'')+'> Include terms not yet started</label><button class="btn" data-act="feRemind">Print fee reminders</button>'+(smsAccess()?'<button class="btn" data-act="feSms">SMS the parents who owe</button>':'')+'<button class="btn" data-act="feCarry">Carry balances to '+(feYear()+1)+'</button></div>';
  return f+'<div class="card"><h2>Balances<small>'+R.length+' students · billed '+cur+' '+feM(tc)+' · paid '+cur+' '+feM(tp)+' · outstanding '+cur+' '+feM(tb)+'</small></h2>'+(rows?tbl(['Adm no','Student','Class','#Billed','#Paid','#Balance',''],[rows]):'<p class="sub">Nobody matches. If everyone shows zero, set up the Fee structure for the term.</p>')+'</div>';
}
function feStructure(){
  var terms=scCfg().terms.filter(function(t){return feTermYear(t)===feYear()}).map(function(t){return t.name}),term=terms.indexOf(ui.feTerm)>-1?ui.feTerm:(terms[0]||''),cur=feCfg().cur;
  var L=feStructs().filter(function(s){return s.term===term}).sort(function(a,b){return String(a.level).localeCompare(b.level)});
  var rows=L.map(function(s){var tot=s.items.reduce(function(a,i){return a+i.amt},0);return '<tr><td>'+esc(s.level==='*'?'All levels':s.level)+'</td><td>'+s.items.map(function(i){return esc(i.name)+' '+feM(i.amt)+(i.who&&i.who!=='all'?' ('+i.who+')':'')}).join('<br>')+'</td><td class="num"><b>'+feM(tot)+'</b></td><td style="text-align:right"><button class="btn sm" data-act="feStrEdit" data-id="'+esc(s.id)+'">Edit</button></td></tr>'}).join('');
  return '<div class="filters"><select data-bind="feTerm" aria-label="Term">'+(terms.length?opts(terms,term,function(x){return x},function(x){return x}):'<option value="">No terms for '+feYear()+'</option>')+'</select><button class="btn primary" data-act="feStrNew">Add fees for a level</button><button class="btn" data-act="feStrCopy">Copy fees from another term</button></div><div class="card"><h2>Fees for '+esc(term||'')+'<small>amounts in '+cur+' per student</small></h2>'+(rows?tbl(['Level','Items','#Total',''],[rows]):'<p class="sub">No fees set for this term. Press Add fees for a level. Items marked day or boarding apply only to those students (set a student\'s Day or Boarding on the student form).</p>')+'</div>';
}
function feSetup(){
  var c=feCfg();
  return '<div class="card"><h2>Fees setup</h2><form id="feCfgForm"><label class="chk"><input type="checkbox" name="portal"'+(c.portal?' checked':'')+'> Show each student\'s fee balance and statement on the student and parent portal</label><label class="f">Payment instructions<small>Printed on statements and reminders, for example the bank account and M-Pesa paybill</small><textarea name="note" rows="3" maxlength="300">'+esc(c.note)+'</textarea></label><label class="f">Currency<input name="cur" maxlength="5" value="'+esc(c.cur)+'" style="width:100px"></label><button class="btn primary" type="submit">Save</button></form><p class="sub" style="margin-top:10px">Receipts are numbered automatically (RCPT-000001...). A recorded payment can never be edited or deleted; if it was a mistake, open the student\'s statement and void it with a reason.</p></div>';
}
/* ---------- dialogs ---------- */
function feTermNow(){var t=scTerm(todayS());return t?t.name:''}
function fePayDlg(id,type){
  var s=S.pu.st[id],m=feStmt(s),terms=scCfg().terms.filter(function(t){return feTermYear(t)===feYear()}).map(function(t){return t.name}),T=type||'pay',cur=feCfg().cur;
  var TN={pay:'Receive payment',waiver:'Waiver or bursary',charge:'Extra charge',refund:'Refund'};
  openModal(TN[T]+': '+s.name,'<p class="sub">'+esc(s.adm||'')+' · '+esc(scName(S.sc.cl,s.cls))+' · balance now <b>'+cur+' '+feM(m.balance)+'</b></p><div class="formgrid"><label class="f">Amount ('+cur+')<input name="amt" type="number" min="1" step="0.01" required autofocus></label>'+(T==='pay'||T==='refund'?'<label class="f">Paid by<select name="method">'+opts(['Cash','M-Pesa','Bank','Cheque','Other'],'Cash',function(x){return x},function(x){return x})+'</select></label><label class="f">Reference<small>M-Pesa code, bank slip or cheque number</small><input name="ref" maxlength="60"></label>':'')+'<label class="f">Date<input name="date" type="date" required max="'+todayS()+'" value="'+todayS()+'"></label><label class="f">For term<select name="term"><option value="">None</option>'+opts(terms,feTermNow(),function(x){return x},function(x){return x})+'</select></label></div><label class="f">'+(T==='pay'?'Note (optional)':'Reason')+'<input name="note" maxlength="200"'+(T==='pay'?'':' required')+'></label>',
   async function(fd){
     var amt=+fd.get('amt');if(!(amt>0)){toast('Enter an amount.');return}
     var e={t:'fe',type:T,stu:id,amt:amt,date:fd.get('date'),yr:feYear(),term:fd.get('term')||'',note:String(fd.get('note')||'').trim(),method:fd.get('method')||'',ref:String(fd.get('ref')||'').trim()},eid='fp_'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
     try{await put('feepay/'+eid,e);closeModal();auditLog('Fee entry',T+' '+feM(amt)+' for '+s.name);
       if(T==='pay'){var sn=await db.doc('feepay/'+eid).get();var d=Object.assign({id:eid},sn.data?sn.data():e);setTimeout(function(){feReceiptPrint(d)},300)}else toast('Saved.')}
     catch(er){fail(er)}
   },{ok:T==='pay'?'Save and print receipt':'Save'});
}
function feStmtDlg(id){
  var s=S.pu.st[id],m=feStmt(s),cur=feCfg().cur,rows=m.rows.map(function(r){return '<tr'+(r.void?' style="text-decoration:line-through"':'')+'><td>'+esc(r.date)+'</td><td>'+esc(r.label)+(r.no?'<small>'+esc(r.no)+(r.method?' · '+esc(r.method):'')+(r.ref?' · '+esc(r.ref):'')+'</small>':'')+'</td><td class="num">'+(r.dr?feM(r.dr):'')+'</td><td class="num">'+(r.cr?feM(r.cr):'')+'</td><td class="num">'+feM(r.bal)+'</td><td style="text-align:right;white-space:nowrap">'+(r.id?(r.kind==='pay'?'<button type="button" class="btn sm" data-act="feRcpt" data-id="'+esc(r.id)+'">Receipt</button>':'')+'<button type="button" class="btn sm warn" data-act="feVoid" data-id="'+esc(r.id)+'">Void</button>':'')+'</td></tr>'}).join('');
  openModal('Statement: '+s.name,'<p class="sub">'+esc(s.adm||'')+' · '+esc(scName(S.sc.cl,s.cls))+' · '+feYear()+'</p>'+(rows?'<div style="overflow:auto">'+tbl(['Date','Description','#Owed','#Paid','#Balance',''],[rows])+'</div>':'<p class="sub">Nothing yet this year.</p>')+'<p><b>Balance: '+cur+' '+feM(m.balance)+'</b></p><div class="actions"><button type="button" class="btn primary" data-act="fePay" data-id="'+esc(id)+'">Receive payment</button><button type="button" class="btn" data-act="feWaive" data-id="'+esc(id)+'">Waiver or bursary</button><button type="button" class="btn" data-act="feCharge" data-id="'+esc(id)+'">Extra charge</button><button type="button" class="btn" data-act="feStmtPrint" data-id="'+esc(id)+'">Print statement</button>'+(stWrite()?'<button type="button" class="btn" data-act="stRecvInk" data-id="'+esc(id)+'">Receive in kind (goods)</button>':'')+'</div>',null,{wide:true});
}
function feStrDlg(id){
  var s=id?S.fe.fs[id]:null,terms=scCfg().terms.filter(function(t){return feTermYear(t)===feYear()}).map(function(t){return t.name}),lv=feLevels();
  if(!terms.length){toast('Add the school terms first (Academics, Setup).');return}
  openModal(s?'Edit fees':'Add fees for a level','<div class="formgrid"><label class="f">Term<select name="term">'+opts(terms,s?s.term:(ui.feTerm||terms[0]),function(x){return x},function(x){return x})+'</select></label><label class="f">Level<select name="level">'+opts([['*','All levels']].concat(lv.map(function(x){return [x,x]})),s?s.level:'',function(x){return x[0]},function(x){return x[1]})+'</select></label></div><label class="f">Fee items<small>One per line: name | amount | who. Who is all, day or boarding (leave it out for all). Example: Tuition | 20000</small><textarea name="items" rows="7" required>'+esc(s?s.items.map(function(i){return i.name+' | '+i.amt+(i.who&&i.who!=='all'?' | '+i.who:'')}).join('\n'):'')+'</textarea></label>'+(s?'<div class="actions"><button type="button" class="btn warn" data-act="feStrDel" data-id="'+esc(s.id)+'">Delete</button></div>':''),
   async function(fd){
     var items=String(fd.get('items')).split('\n').map(function(l){return l.trim()}).filter(Boolean).map(function(l){var q=l.split('|').map(function(x){return x.trim()});return {name:q[0],amt:+String(q[1]||'').replace(/,/g,''),who:/^(day|boarding)/i.test(q[2]||'')?q[2].toLowerCase().replace(/^d.*/,'day').replace(/^b.*/,'boarding'):'all'}});
     if(items.some(function(i){return !i.name||!(i.amt>=0)||isNaN(i.amt)})){toast('Each line needs a name and an amount, like: Tuition | 20000');return}
     var term=fd.get('term'),level=fd.get('level'),dup=feStructs().filter(function(x){return x.term===term&&x.level===level&&(!s||x.id!==s.id)})[0];if(dup){toast('Fees for that term and level already exist. Edit them instead.');return}
     try{await put('fees/'+(s?s.id:'fs_'+uid()),{t:'fs',term:term,level:level,items:items});ui.feTerm=term;closeModal();toast('Saved.')}catch(e){fail(e)}
   },{ok:'Save'});
}
function feCopyDlg(){
  var terms=scCfg().terms.map(function(t){return t.name});openModal('Copy fees from another term','<div class="formgrid"><label class="f">Copy from<select name="from">'+opts(terms,'',function(x){return x},function(x){return x})+'</select></label><label class="f">Copy to<select name="to">'+opts(terms,ui.feTerm||'',function(x){return x},function(x){return x})+'</select></label></div><p class="sub">Levels that already have fees in the target term are left alone.</p>',
   async function(fd){var from=fd.get('from'),to=fd.get('to');if(from===to){toast('Choose two different terms.');return}
     var src=feStructs().filter(function(s){return s.term===from}),have={};feStructs().filter(function(s){return s.term===to}).forEach(function(s){have[s.level]=1});
     var items=src.filter(function(s){return !have[s.level]}).map(function(s){return ['fees/fs_'+uid(),{t:'fs',term:to,level:s.level,items:s.items}]});if(!items.length){toast('Nothing to copy.');return}
     try{await writeAll(items);ui.feTerm=to;closeModal();toast(items.length+' level(s) copied.')}catch(e){fail(e)}},{ok:'Copy'});
}
/* ---------- receipts, statements, reminders ---------- */
function feHeader(title){var b=curBrand(),blue=b.accent||'#0B2A5B';return '<div style="text-align:center;color:'+blue+'"><h2 style="margin:0">'+esc(S.cfg.org||'')+'</h2><div style="font-weight:700;letter-spacing:.05em;margin-top:2px">'+title+'</div></div>'}
function feFoot(){var b=curBrand();return '<p style="margin:12px 0 0;border-top:3px solid '+(b.gold||'#B8860B')+';padding-top:5px;font-size:10px;color:#555;text-align:center">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</p>'}
function feReceiptHtml(e){
  var s=S.pu.st[e.stu]||{},cl=S.sc.cl[s.cls]||{},m=feStmt(s),cur=feCfg().cur,cash=S.staff[e.by]?S.staff[e.by].name:(e.by==='developer'?'Developer':''),blue=(curBrand().accent||'#0B2A5B');
  return '<div style="font:13px/1.45 system-ui,sans-serif;color:#111;max-width:560px;margin:0 auto;border:2px solid '+blue+';padding:14px">'+feHeader(e.method==='In kind'?'OFFICIAL RECEIPT · PAID IN KIND':'OFFICIAL RECEIPT')+
   '<div style="display:flex;justify-content:space-between;margin:10px 0"><div>Receipt no: <b>'+esc(e.no||'')+'</b></div><div>Date: <b>'+esc(e.date)+'</b></div></div>'+
   '<table style="width:100%;border-collapse:collapse"><tbody>'+[['Received from',s.guardian||'Parent or guardian of '+s.name],['Student',s.name+' ('+(s.adm||'')+')'],['Class',cl.name||''],['For',(e.term?e.term+' ':'')+'school fees '+e.yr+(e.note?' — '+e.note:'')],['Paid by',e.method==='In kind'?'IN KIND (goods, not cash) · delivery '+(e.ref||''):e.method+(e.ref?' · '+e.ref:'')]].concat(e.method==='In kind'&&e.ik?[['Item supplied',e.ik.map(function(x){return x.name+': '+x.qty+' '+x.unit+(x.price?' @ '+feM(x.price)+' = '+feM(x.qty*x.price):'')}).join('; ')]]:[]).concat([['Amount'+(e.method==='In kind'?' (value credited)':''),cur+' '+feM(e.amt)],['In words',feWords(e.amt)+' '+(cur==='KES'?'shillings':cur)+' only'],['Balance after this payment',cur+' '+feM(m.balance)]]).map(function(r){return '<tr><td style="padding:4px 0;color:#555;width:38%">'+r[0]+'</td><td style="padding:4px 0;border-bottom:1px dotted #aaa"><b>'+esc(r[1])+'</b></td></tr>'}).join('')+'</tbody></table>'+
   '<div style="display:flex;justify-content:space-between;margin-top:22px"><div style="border-top:1px solid #333;padding-top:3px;min-width:160px">Received by: '+esc(cash)+'</div><div style="border-top:1px solid #333;padding-top:3px;min-width:120px">Stamp</div></div>'+feFoot()+'</div>';
}
function feSheet(html,size){
  $('#printsheet').innerHTML=html;var st=document.getElementById('pagesz');if(!st){st=document.createElement('style');st.id='pagesz';document.head.appendChild(st)}
  st.textContent='@media print{@page{size:'+(size||'A4 portrait')+';margin:10mm}}';
  try{window.print()}catch(e){toast('Printing is not available in this view.')}
  setTimeout(function(){$('#printsheet').innerHTML='';st.textContent=''},1500);
}
function feReceiptPrint(e){rcPrint('<div style="padding:6px">'+feReceiptHtml(e)+'</div>')}
function feStmtHtml(s){
  var m=feStmt(s,feThrough()),cur=feCfg().cur,note=feCfg().note,rows=m.rows.map(function(r){return '<tr><td style="padding:3px 6px;border-bottom:1px solid #ddd">'+esc(r.date)+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd;text-align:left">'+esc(r.label)+(r.no?' ('+esc(r.no)+')':'')+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd;text-align:right">'+(r.dr?feM(r.dr):'')+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd;text-align:right">'+(r.cr?feM(r.cr):'')+'</td><td style="padding:3px 6px;border-bottom:1px solid #ddd;text-align:right">'+feM(r.bal)+'</td></tr>'}).join('');
  return '<div style="font:13px/1.4 system-ui,sans-serif;color:#111;max-width:720px;margin:0 auto;padding:12px;border:2px solid '+(curBrand().accent||'#0B2A5B')+'">'+feHeader('FEE STATEMENT '+feYear())+'<p style="text-align:left"><b>'+esc(s.name)+'</b> · '+esc(s.adm||'')+' · '+esc(scName(S.sc.cl,s.cls))+'<br>Printed '+esc(todayS())+'</p><table style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:left">Date</th><th style="text-align:left">Description</th><th style="text-align:right">Owed</th><th style="text-align:right">Paid</th><th style="text-align:right">Balance</th></tr></thead><tbody>'+rows+'</tbody></table><p style="text-align:right;font-size:15px"><b>Balance due: '+cur+' '+feM(m.balance)+'</b></p>'+(note?'<p style="text-align:left"><small>'+esc(note).replace(/\n/g,'<br>')+'</small></p>':'')+feFoot()+'</div>';
}
function feRemindHtml(s,m){
  var cur=feCfg().cur,note=feCfg().note;
  return '<div style="font:14px/1.5 system-ui,sans-serif;color:#111;max-width:640px;margin:0 auto;padding:16px;border:2px solid '+(curBrand().accent||'#0B2A5B')+';page-break-after:always;text-align:left">'+feHeader('FEE REMINDER')+'<p>Date: '+esc(todayS())+'</p><p>Dear Parent or Guardian of <b>'+esc(s.name)+'</b> ('+esc(s.adm||'')+', '+esc(scName(S.sc.cl,s.cls))+'),</p><p>Our records show an outstanding school fee balance of <b>'+cur+' '+feM(m.balance)+'</b> for '+feYear()+', after payments of '+cur+' '+feM(m.paid)+' against fees of '+cur+' '+feM(m.charged)+'. Kindly clear the balance as soon as you can, or see the school bursar to agree a payment plan.</p>'+(note?'<p>'+esc(note).replace(/\n/g,'<br>')+'</p>':'')+'<p>If you have paid recently, please bring your receipt or reference and ignore this reminder.</p><p>Thank you.<br><br>Bursar<br>'+esc(S.cfg.org||'')+'</p>'+feFoot()+'</div>';
}
async function feCarry(){
  var y=feYear(),R=feRows(y+'-12-31').filter(function(x){return Math.abs(x.m.balance)>=0.01});if(!R.length){toast('Every balance is zero.');return}
  if(!confirm('Carry '+R.length+' balance(s) from '+y+' into '+(y+1)+'? Run this once, when the year is finished and every payment is recorded.'))return;
  var have={};try{var q=await db.collection('feepay').where('yr','==',y+1).get();q.docs.forEach(function(d){var x=d.data();if(x.type==='bf'||x.type==='bfc')have[x.stu]=1})}catch(e){}
  var items=R.filter(function(x){return !have[x.s.id]}).map(function(x){return ['feepay/fp_bf'+(y+1)+String(x.s.id).replace(/[^A-Za-z0-9]/g,'').slice(0,24),{t:'fe',type:x.m.balance>0?'bf':'bfc',stu:x.s.id,amt:Math.abs(x.m.balance),date:(y+1)+'-01-01',yr:y+1,term:'',note:'Carried forward from '+y}]});
  if(!items.length){toast('Already carried forward.');return}
  try{await writeAll(items);auditLog('Fee balances carried forward',items.length+' from '+y);toast(items.length+' balance(s) carried into '+(y+1)+'.')}catch(e){fail(e)}
}
/* ---------- reports ---------- */
var FE_REPS=[
 {id:'fe_coll',name:'Fees: receipts and entries',min:1,fe:1,f:'range'},
 {id:'fe_daily',name:'Fees: daily collection',min:1,fe:1,f:'range'},
 {id:'fe_class',name:'Fees: class summary',min:1,fe:1,f:'asat'},
 {id:'fe_bal',name:'Fees: student balances',min:1,fe:1,f:'asat cls'},
 {id:'fe_arr',name:'Fees: arrears (who owes)',min:1,fe:1,f:'asat cls'},
 {id:'fe_waiv',name:'Fees: waivers and bursaries',min:1,fe:1,f:'range'},
 {id:'fe_stmt',name:'Fees: ledger lines by class',min:1,fe:1,f:'asat cls'},
 {id:'fe_struct',name:'Fees: fee structure',min:1,fe:1,f:''}];
function feRepOk(r){return feAccess()}
function feRepCtl(f){return ''}
function feRep(id){
  var through=ui.repTo||todayS(),from=ui.repFrom||'',to=ui.repTo||'',cls=ui.scRepCls||'',cur=feCfg().cur,nm=scName;
  var ent=feEntries().sort(function(a,b){return (a.at||0)-(b.at||0)}),inR=function(e){return (!from||e.date>=from)&&(!to||e.date<=to)};
  if(id==='fe_coll')return {cols:['Date','Receipt no','Student','Adm no','Class','Type','Paid by','Reference','#Amount','Cashier','Status'],rows:ent.filter(inR).map(function(e){var s=S.pu.st[e.stu]||{};return [e.date,e.no||'',s.name||'',s.adm||'',nm(S.sc.cl,s.cls),({pay:'Payment',waiver:'Waiver',charge:'Charge',refund:'Refund',bf:'Brought forward',bfc:'Credit brought forward'})[e.type],e.method||'',e.ref||'',e.amt,S.staff[e.by]?S.staff[e.by].name:e.by||'',e.void?'VOID: '+(e.voidWhy||''):'']})};
  if(id==='fe_daily'){var d={};ent.filter(function(e){return e.type==='pay'&&!e.void&&inR(e)}).forEach(function(e){var k=e.date,m=d[k]=d[k]||{n:0,Cash:0,'M-Pesa':0,Bank:0,Cheque:0,Other:0,'In kind':0,t:0};m.n++;m[e.method]+=e.amt;m.t+=e.amt});return {cols:['Date','#Receipts','#Cash','#M-Pesa','#Bank','#Cheque','#Other','#In kind','#Total'],rows:Object.keys(d).sort().map(function(k){var m=d[k];return [k,m.n,m.Cash,m['M-Pesa'],m.Bank,m.Cheque,m.Other,m['In kind'],m.t]})}}
  if(id==='fe_waiv')return {cols:['Date','Reference','Student','Class','Reason','#Amount','Entered by'],rows:ent.filter(function(e){return e.type==='waiver'&&!e.void&&inR(e)}).map(function(e){var s=S.pu.st[e.stu]||{};return [e.date,e.no||'',s.name||'',nm(S.sc.cl,s.cls),e.note||'',e.amt,S.staff[e.by]?S.staff[e.by].name:e.by||'']})};
  if(id==='fe_struct')return {cols:['Term','Level','Item','For','#Amount'],rows:feStructs().sort(function(a,b){return String(a.term+a.level).localeCompare(b.term+b.level)}).reduce(function(o,s){s.items.forEach(function(i){o.push([s.term,s.level==='*'?'All levels':s.level,i.name,i.who||'all',i.amt])});return o},[])};
  var R=feRows(through,cls);
  if(id==='fe_class'){var by={};R.forEach(function(x){var c=by[x.s.cls]=by[x.s.cls]||{n:0,b:0,p:0,w:0,bal:0};c.n++;c.b+=x.m.charged;c.p+=x.m.paid;c.w+=x.waived;c.bal+=x.m.balance});return {cols:['Class','#Students','#Billed','#Collected','#Waived','#Balance','#Collected %'],rows:Object.keys(by).sort(function(a,b){return nm(S.sc.cl,a).localeCompare(nm(S.sc.cl,b))}).map(function(c){var v=by[c];return [nm(S.sc.cl,c),v.n,v.b,v.p,v.w,v.bal,v.b?Math.round(v.p*100/v.b):0]})}}
  if(id==='fe_bal')return {cols:['Adm no','Student','Class','#Billed','#Paid','#Waived','#Balance'],rows:R.map(function(x){return [x.s.adm||'',x.s.name,nm(S.sc.cl,x.s.cls),x.m.charged,x.m.paid,x.waived,x.m.balance]})};
  if(id==='fe_arr')return {cols:['Adm no','Student','Class','Parent or guardian','Phone','#Billed','#Paid','#Owing'],rows:R.filter(function(x){return x.m.balance>0}).sort(function(a,b){return b.m.balance-a.m.balance}).map(function(x){return [x.s.adm||'',x.s.name,nm(S.sc.cl,x.s.cls),x.s.guardian||'',x.s.phone||'',x.m.charged,x.m.paid,x.m.balance]})};
  if(id==='fe_stmt')return {cols:['Student','Adm no','Date','Description','Receipt','#Owed','#Paid','#Balance'],rows:R.reduce(function(o,x){x.m.rows.forEach(function(r){o.push([x.s.name,x.s.adm||'',r.date,r.label,r.no||'',r.dr||'',r.cr||'',r.bal])});return o},[])};
  return null;
}
/* ---------- clicks ---------- */
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;if(a.indexOf('fe')!==0)return;if(a==='feReports'){ui.view='reports';render();return}
  if(a==='fePay'){if(document.getElementById('dlgForm'))closeModal();fePayDlg(id,'pay')}
  else if(a==='feWaive'){closeModal();fePayDlg(id,'waiver')}
  else if(a==='feCharge'){closeModal();fePayDlg(id,'charge')}
  else if(a==='feStmt')feStmtDlg(id);
  else if(a==='feStmtPrint')feSheet('<div style="padding:6px">'+feStmtHtml(S.pu.st[id])+'</div>');
  else if(a==='feRcpt'){var e=S.fp[id];if(e)feReceiptPrint(e)}
  else if(a==='feVoid'){var e2=S.fp[id];if(!e2)return;var why=prompt('Why is this entry being voided? (required)');if(!why||!why.trim())return;(async function(){try{await merge('feepay/'+id,{void:true,voidWhy:why.trim()});auditLog('Fee entry voided',(e2.no||'')+': '+why.trim());closeModal();toast('Voided.')}catch(er){fail(er)}})()}
  else if(a==='feStrNew')feStrDlg();
  else if(a==='feStrEdit')feStrDlg(id);
  else if(a==='feStrDel'){if(confirm('Delete these fees?'))(async function(){try{await del('fees/'+id);closeModal();toast('Deleted.')}catch(er){fail(er)}})()}
  else if(a==='feStrCopy')feCopyDlg();
  else if(a==='feRemind'){var R=feRows(feThrough(),ui.feCls||'').filter(function(x){return x.m.balance>0});if(!R.length){toast('Nobody owes.');return}feSheet(R.map(function(x){return feRemindHtml(x.s,x.m)}).join(''))}
  else if(a==='feCarry')feCarry();
  else if(a==='feSms'){ui.smAud='owing';ui.smCls=ui.feCls?[ui.feCls]:[];ui.smText=SM_TPL[0][1];ui.tab.sm='c';ui.view='sms';render()}
});
document.addEventListener('submit',function(ev){
  if(ev.target&&ev.target.id==='feCfgForm'){ev.preventDefault();var fd=new FormData(ev.target);(async function(){try{var c=Object.assign({},S.fe.cfg||{});delete c.id;await put('fees/cfg',Object.assign(c,{t:'cfg',portal:!!fd.get('portal'),note:String(fd.get('note')||'').trim(),cur:String(fd.get('cur')||'KES').trim().toUpperCase()||'KES'}));toast('Saved.')}catch(e){fail(e)}})()}
});
