/* ================= bulk SMS: parents, staff and any list; Africa's Talking or a phone with a SIM card ================= */
S.sl={};var smSubbed=0;
function smsAccess(){return hasMod('sms')&&hasRight('sms')}
function smsSubscribe(){if(smSubbed||!smsAccess())return;smSubbed=1;db.collection('smslog').where('at','>=',Date.now()-120*86400000).onSnapshot(function(q){S.sl=mapDocs(q);sched()},function(){})}
function smNorm(p){var s=String(p||'').replace(/[\s\-().]/g,'');if(/^\+\d{8,15}$/.test(s))return s;if(/^00\d{8,15}$/.test(s))return '+'+s.slice(2);if(/^254\d{9}$/.test(s))return '+'+s;if(/^0[17]\d{8}$/.test(s))return '+254'+s.slice(1);if(/^[17]\d{8}$/.test(s))return '+254'+s;return ''}
var SM_GSM=/^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;
function smParts(m){var n=Array.from(m).length;if(!n)return 0;return SM_GSM.test(m)?(n<=160?1:Math.ceil(n/153)):(n<=70?1:Math.ceil(n/67))}
var SM_TPL=[['Fee reminder','Dear parent, {student} ({adm}) has a fee balance of KES {balance}. Please clear it or see the bursar. Thank you. {org}'],['Meeting','Dear parent, you are invited to a meeting at {org} on [date] at [time]. Your attendance is important.'],['School closing','Dear parent, {org} closes on [date] and reopens on [date]. {student} should report in full uniform.'],['Results out','Dear parent, {student}\'s results are out. Open the portal or see the class teacher. {org}'],['Staff notice','Dear colleague, please note: [message]. {org}']];
function smMerge(t,s){var bal='';if(s&&feAccess()){try{bal=feM(Math.max(0,feStmt(s).balance))}catch(e){}}return String(t).replace(/\{student\}/g,s?s.name:'').replace(/\{adm\}/g,s?(s.adm||''):'').replace(/\{class\}/g,s?scName(S.sc.cl,s.cls):'').replace(/\{balance\}/g,bal).replace(/\{org\}/g,S.cfg.org||'')}
function smPlan(){
  var A=ui.smAud||'parents',text=ui.smText||'',items=[],invalid=[],per=/\{(student|adm|class|balance)\}/.test(text);
  function add(phone,name,stu){var n=smNorm(phone);if(!n){invalid.push((name||'?')+(phone?' ('+phone+')':' (no number)'));return}items.push({to:n,name:name||'',msg:smMerge(text,stu),ref:stu?stu.id:''})}
  if(A==='parents'||A==='owing'){
    var cl=ui.smCls||[],bd=ui.smBd||'';
    scStudents('').filter(function(s){return (!cl.length||cl.indexOf(s.cls)>-1)&&(!bd||(bd==='boarding')===(s.boarding===true))&&(A!=='owing'||(feAccess()&&feStmt(s).balance>0))}).forEach(function(s){add(s.phone,s.guardian||('Parent of '+s.name),s)});
  }else if(A==='staff'){
    var dp=ui.smDept||[];staffList().filter(function(s){return !dp.length||dp.indexOf(s.deptId)>-1}).forEach(function(s){add(s.mobile,s.name,null)});
  }else{
    String(ui.smNums||'').split(/\n|;/).forEach(function(l){l=l.trim();if(!l)return;var q=l.split(','),ph=q[0].trim(),nm=(q[1]||'').trim();add(ph,nm,null)});
  }
  if(!per){var seen={};items=items.filter(function(i){if(seen[i.to])return false;seen[i.to]=1;return true})}
  else{var seen2={};items=items.filter(function(i){var k=i.to+'|'+i.ref;if(seen2[k])return false;seen2[k]=1;return true})}
  var parts=items.reduce(function(a,i){return a+smParts(i.msg)},0);
  return {items:items,invalid:invalid,parts:parts};
}
function smInfo(){
  var P=smPlan(),t=ui.smText||'',n=Array.from(t).length,sample=P.items[0];
  return '<div class="stats">'+stat('Recipients',P.items.length,P.invalid.length?P.invalid.length+' without a valid number':'with a valid number')+stat('Message length',n+' characters',smParts(t)+' SMS each')+stat('Total SMS',P.parts,'to be charged')+'</div>'+(sample?'<div class="note"><span><b>First message, to '+esc(sample.name||sample.to)+':</b><br>'+esc(sample.msg)+'</span></div>':'')+(P.invalid.length?'<details><summary>Skipped: no valid number ('+P.invalid.length+')</summary><p class="sub">'+P.invalid.slice(0,60).map(esc).join(', ')+(P.invalid.length>60?'…':'')+'</p></details>':'');
}
function vSms(){
  smsSubscribe();var adm=level()>=3,tabs=[['c','Compose'],['l','Sent messages']].concat(adm?[['s','Setup']]:[]),tab=ui.tab.sm;if(!tabs.some(function(t){return t[0]===tab}))tab='c';
  return head('SMS','Send messages to parents, staff or any list',opsTabs('sm',tabs,tab))+({c:smCompose,l:smLog,s:smSetup}[tab])();
}
function smChips(key,list,sel){return list.map(function(x){return '<button type="button" class="btn sm" data-act="smTog" data-k="'+key+'" data-v="'+esc(x[0])+'" aria-pressed="'+(sel.indexOf(x[0])>-1)+'">'+esc(x[1])+'</button>'}).join(' ')}
function smCompose(){
  var A=ui.smAud||'parents',auds=[['parents','Parents and guardians'],['owing','Parents who owe fees'],['staff','Staff'],['custom','Any numbers']].filter(function(a){return a[0]!=='owing'||feAccess()});
  var sel='<div class="filters"><select data-bind="smAud" aria-label="Send to">'+opts(auds,A,function(x){return x[0]},function(x){return x[1]})+'</select><select aria-label="Template" id="smTpl"><option value="">Message templates…</option>'+SM_TPL.map(function(t,i){return '<option value="'+i+'">'+esc(t[0])+'</option>'}).join('')+'</select></div>';
  var who='';
  if(A==='parents'||A==='owing')who='<div class="card"><h3>Which classes</h3><p class="sub">Leave all unticked to include every class.</p>'+smChips('smCls',scClasses().map(function(c){return [c.id,c.name]}),ui.smCls||[])+'<div class="filters" style="margin-top:8px"><select data-bind="smBd" aria-label="Day or boarding"><option value="">Day and boarding</option><option value="day"'+(ui.smBd==='day'?' selected':'')+'>Day scholars</option><option value="boarding"'+(ui.smBd==='boarding'?' selected':'')+'>Boarders</option></select></div><p class="sub">Messages go to the guardian\'s phone on each student\'s record.</p></div>';
  else if(A==='staff')who='<div class="card"><h3>Which departments</h3><p class="sub">Leave all unticked to include every department. Add each person\'s mobile on the employee form.</p>'+smChips('smDept',Object.keys(S.depts).map(function(k){return [k,S.depts[k].name]}),ui.smDept||[])+'</div>';
  else who='<div class="card"><h3>Numbers</h3><label class="f">One per line, with an optional name after a comma<textarea id="smNums" rows="5" placeholder="0712345678, Mrs Wanjiru&#10;0722000111">'+esc(ui.smNums||'')+'</textarea></label></div>';
  return sel+who+'<div class="card"><h3>Message</h3><div class="filters">'+['student','adm','class','balance','org'].map(function(k){return '<button type="button" class="btn sm" data-act="smIns" data-v="{'+k+'}">{'+k+'}</button>'}).join(' ')+'</div><textarea id="smText" rows="5" maxlength="480" style="width:100%" placeholder="Type the message">'+esc(ui.smText||'')+'</textarea><p class="sub">Fields like {student} are replaced for each parent. One SMS is 160 characters; longer messages count as several. The limit is 480 characters.</p></div><div id="smInfo">'+smInfo()+'</div><div class="actions"><button class="btn primary" data-act="smSend">Send now</button></div><div id="smProg" class="sub" role="status"></div>';
}
async function smPost(path,body){var r=await fetch(path,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});var j=await r.json().catch(function(){return {}});if(!r.ok)throw new Error((j.error&&j.error.message)||'The SMS service said no.');return j}
async function smSendItems(items,label){
  var P=$('#smProg'),sent=0,failed=0,bad=[],batch='b'+Date.now().toString(36);
  for(var i=0;i<items.length;i+=40){
    if(P)P.textContent='Sending '+Math.min(i+40,items.length)+' of '+items.length+'…';
    try{var j=await smPost('/api/sms/send',{items:items.slice(i,i+40),batch:batch});sent+=j.sent;failed+=j.failed;j.results.forEach(function(r){if(r.status==='failed'||r.status==='invalid')bad.push(r.to+': '+(r.err||'failed'))})}
    catch(e){failed+=items.length-i;bad.push(e.message);break}
  }
  if(P)P.textContent='';
  openModal('Sending finished','<p><b>'+sent+'</b> accepted, <b>'+failed+'</b> not sent.</p>'+(bad.length?'<details open><summary>What went wrong</summary><p class="sub">'+bad.slice(0,40).map(esc).join('<br>')+(bad.length>40?'<br>…':'')+'</p></details>':'')+'<p class="sub">Every message is listed under Sent messages, where failed ones can be sent again.</p>',null,{ok:'Close'});
}
function smLogRows(){return Object.keys(S.sl).map(function(k){return S.sl[k]}).sort(function(a,b){return (b.at||0)-(a.at||0)})}
function smLog(){
  var st=ui.smSt||'',L=smLogRows().filter(function(m){return !st||m.status===st}),q=String(ui.smQ||'').toLowerCase().trim();if(q)L=L.filter(function(m){return String(m.to+' '+m.name+' '+m.msg).toLowerCase().indexOf(q)>-1});
  var rows=L.slice(0,300).map(function(m){var d=new Date(m.at);return '<tr><td>'+esc(d.toLocaleDateString('en-GB'))+'<small>'+esc(d.toTimeString().slice(0,5))+'</small></td><td>'+esc(m.name||'')+'<small>'+esc(m.to)+'</small></td><td>'+esc(m.msg)+'</td><td>'+esc({sent:'Sent',queued:'Queued on phone',failed:'Failed',invalid:'Not valid'}[m.status]||m.status)+(m.err?'<small>'+esc(m.err)+'</small>':'')+'</td></tr>'}).join('');
  var failed=L.filter(function(m){return m.status==='failed'});
  return '<div class="stats">'+stat('Messages (120 days)',smLogRows().length,'')+stat('Failed',smLogRows().filter(function(m){return m.status==='failed'}).length,'can be sent again')+'</div><div class="filters"><select data-bind="smSt" aria-label="Status"><option value="">All</option>'+opts([['sent','Sent'],['queued','Queued on phone'],['failed','Failed']],st,function(x){return x[0]},function(x){return x[1]})+'</select><input id="smQ" data-bind="smQ" type="search" placeholder="Search" value="'+esc(ui.smQ||'')+'">'+(failed.length?'<button class="btn" data-act="smRetry">Send the '+failed.length+' failed again</button>':'')+'<button class="btn" data-act="smCsv">Download list</button></div><div class="card"><h2>Sent messages</h2>'+(rows?tbl(['When','To','Message','Status'],[rows]):'<p class="sub">Nothing sent yet.</p>')+'</div>';
}
var smCfg=null;
function smSetup(){
  if(!smCfg){smPost('/api/sms/config',{}).then(function(j){smCfg=j.cfg;sched()}).catch(function(e){toast(e.message)});return '<p class="sub">Loading…</p>'}
  var c=smCfg,at=c.at||{},ph=c.phone||{};
  return '<div class="card"><h2>How messages are sent</h2><form id="smCfgForm"><label class="f">Method<select name="provider" id="smProv">'+opts([['none','Not set up'],['at','Africa\'s Talking (bulk SMS service, sender name)'],['phone','Android phone with a SIM card (your own GSM line)']],c.provider,function(x){return x[0]},function(x){return x[1]})+'</select></label>'+
   '<div id="smAt" style="display:'+(c.provider==='at'?'block':'none')+'"><p class="sub">Create an account at africastalking.com, then paste the username and the API key. The service bills you per message; load credit there. A registered sender name (up to 11 letters) shows instead of a number; leave it empty to use their default. Use the username <b>sandbox</b> and tick Sandbox to test without cost.</p><div class="formgrid"><label class="f">Username<input name="atUser" maxlength="60" value="'+esc(at.username)+'"></label><label class="f">API key<small>'+(at.hasKey?'A key is saved. Type a new one only to replace it.':'Paste it here. It is kept on the server only.')+'</small><input name="atKey" type="password" autocomplete="new-password" maxlength="200"></label><label class="f">Sender name (optional)<input name="atFrom" maxlength="11" value="'+esc(at.from)+'"></label></div><label class="chk"><input type="checkbox" name="atSand"'+(at.sandbox?' checked':'')+'> Sandbox (test only)</label>'+(at.hasKey?'<button type="button" class="btn" data-act="smBal">Check balance</button>':'')+'</div>'+
   '<div id="smPh" style="display:'+(c.provider==='phone'?'block':'none')+'"><p class="sub">Install an SMS gateway app on an Android phone that has a SIM with airtime or a bundle (for example the free open-source <b>SMS Gateway for Android</b>, sms-gate.app). Keep the phone charged and online. In the app, turn on the gateway and copy the address, username and password it shows. <b>Cloud system:</b> use the app\'s cloud mode (address <code>https://api.sms-gate.app/3rdparty/v1/messages</code>). <b>Office server working offline:</b> use the phone\'s local mode (an address like <code>http://192.168.1.50:8080/messages</code>, phone and server on the same Wi-Fi). Set it up on each system you want to send from.</p><div class="formgrid"><label class="f">Gateway address<input name="phUrl" maxlength="300" value="'+esc(ph.url)+'" placeholder="https://api.sms-gate.app/3rdparty/v1/messages"></label><label class="f">Username<input name="phUser" maxlength="80" value="'+esc(ph.user)+'"></label><label class="f">Password<small>'+(ph.hasPass?'A password is saved. Type a new one only to replace it.':'Kept on the server only.')+'</small><input name="phPass" type="password" autocomplete="new-password" maxlength="120"></label></div></div>'+
   '<div class="formgrid"><label class="f">Daily limit (SMS)<small>Stops a mistake from sending too many</small><input name="cap" type="number" min="10" max="20000" value="'+esc(c.cap)+'"></label><label class="f">Country code<small>Numbers like 0712… become +254712…</small><input name="cc" maxlength="4" value="'+esc(c.cc)+'"></label></div><button class="btn primary" type="submit">Save</button></form></div>';
}
/* ---------- events ---------- */
document.addEventListener('input',function(ev){
  var t=ev.target;if(!t)return;
  if(t.id==='smText'||t.id==='smNums'){ui[t.id==='smText'?'smText':'smNums']=t.value;var i=$('#smInfo');if(i)i.innerHTML=smInfo()}
});
document.addEventListener('change',function(ev){
  var t=ev.target;if(!t)return;
  if(t.id==='smTpl'&&t.value!==''){ui.smText=SM_TPL[+t.value][1];render()}
  else if(t.id==='smProv'){var a=$('#smAt'),p=$('#smPh');if(a)a.style.display=t.value==='at'?'block':'none';if(p)p.style.display=t.value==='phone'?'block':'none'}
});
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act;if(a.indexOf('sm')!==0||a==='smsAccess')return;
  if(a==='smTog'){var k=b.dataset.k,v=b.dataset.v,L=(ui[k]||[]).slice(),i=L.indexOf(v);if(i>-1)L.splice(i,1);else L.push(v);ui[k]=L;render()}
  else if(a==='smIns'){var ta=$('#smText');if(!ta)return;var s=ta.selectionStart||ta.value.length;ta.value=ta.value.slice(0,s)+b.dataset.v+ta.value.slice(ta.selectionEnd||s);ui.smText=ta.value;ta.focus();var i2=$('#smInfo');if(i2)i2.innerHTML=smInfo()}
  else if(a==='smSend'){var P=smPlan();if(!(ui.smText||'').trim()){toast('Type the message first.');return}if(!P.items.length){toast('Nobody to send to. Check the numbers.');return}
    if(!confirm('Send '+P.items.length+' message(s) ('+P.parts+' SMS in all)? Messages cannot be recalled.'))return;smSendItems(P.items)}
  else if(a==='smRetry'){var F=smLogRows().filter(function(m){return m.status==='failed'}),seen={},items=[];F.forEach(function(m){var k=m.to+'|'+m.msg;if(!seen[k]){seen[k]=1;items.push({to:m.to,name:m.name,msg:m.msg,ref:m.ref||''})}});if(!items.length)return;if(!confirm('Send '+items.length+' failed message(s) again?'))return;smSendItems(items)}
  else if(a==='smCsv'){download('sms-log.csv',csv([['Date','Time','To','Name','Message','Status','Detail']].concat(smLogRows().map(function(m){var d=new Date(m.at);return [d.toLocaleDateString('en-GB'),d.toTimeString().slice(0,5),m.to,m.name||'',m.msg,m.status,m.err||'']}))))}
  else if(a==='smBal'){smPost('/api/sms/balance',{}).then(function(j){toast('Balance: '+j.balance)}).catch(function(e){toast(e.message)})}
});
document.addEventListener('submit',function(ev){
  if(!ev.target||ev.target.id!=='smCfgForm')return;ev.preventDefault();var fd=new FormData(ev.target);
  smPost('/api/sms/config',{action:'save',provider:fd.get('provider'),cap:fd.get('cap'),cc:fd.get('cc'),at:{username:fd.get('atUser'),apiKey:fd.get('atKey'),from:fd.get('atFrom'),sandbox:!!fd.get('atSand')},phone:{url:fd.get('phUrl'),user:fd.get('phUser'),pass:fd.get('phPass')}}).then(function(j){smCfg=j.cfg;toast('Saved.');sched()}).catch(function(e){toast(e.message)});
});
