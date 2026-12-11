
/* ================= sign-in ================= */
var NAVG=[['People and time',['clock','dashboard','employees','departments','roster','attendance','leaves','approvals','welfare','patrol']],['School',['school','admissions','levies','fees','discipline','health']],['Projects and household',[['biz','dash','Overview'],['biz','proj','Projects'],['biz','entry','Entries'],['biz','sheet','Casual workers'],['biz','owners','Owners and beneficiaries'],['biz','agency','M-Pesa agency'],['biz','cafe','Cyber cafe'],['biz','plan','Budget planner'],['biz','profit','Projection and profit'],['biz','layout','Layout designs'],['biz','assets','Assets and structures'],['biz','people','Household and workers'],['biz','needs','Household needs'],['biz','owed','Money owed'],['biz','rep','Reports and statements'],['biz','setup','Setup']]],['Hospitality',[['hotel','desk','Front desk'],['hotel','res','Reservations'],['hotel','rooms','Rooms'],['hotel','items','Price list'],['hotel','msg','Messages'],['hotel','orders','Orders'],['hotel','cash','Cashier'],['hotel','queue','Selling points'],['hotel','centres','Centres setup'],['hotel','sales','Sales reports'],['hotel','setup','Setup']]],['Rental',[['rental','dash','Overview'],['rental','apps','Applications'],['rental','tenants','Tenants'],['rental','units','Blocks and units'],['rental','agr','Agreements'],['rental','bill','Billing'],['rental','pay','Payments'],['rental','exit','Exits'],['rental','owners','Owners and beneficiaries'],['rental','msg','Notices and messages'],['rental','chat','Group chat'],['rental','setup','Setup']]],['Petrol station',[['fuel','shift','My shift'],['fuel','prices','Fuel and prices'],['fuel','tanks','Tanks and deliveries'],['fuel','customers','Credit customers'],['fuel','shifts','Shifts and cash-up'],['fuel','setup','Setup']]],['Shop and retail',[['market','till','Till'],['market','products','Products'],['market','stock','Stock and suppliers'],['market','customers','Customers and loyalty'],['market','promos','Promotions'],['market','shifts','Shifts and cash-up'],['market','setup','Setup']]],['Chama and savings',[['chama','members','Members'],['chama','front','Front office'],['chama','shares','Shares and equity'],['chama','tb','Table banking'],['chama','pm','Payments and banks'],['chama','back','Back office'],['chama','pay','Receive payments'],['chama','savings','Savings and interest'],['chama','loans','Loans and guarantors'],['chama','fines','Fines and charges'],['chama','meet','Meetings and attendance'],['chama','div','Dividends'],['chama','bank','Wallets and standing orders'],['chama','till','Teller counter'],['chama','calc','Calculator and projections'],['chama','setup','Setup and M-Pesa']]],['Money and stock',['accounts','payroll','stores','procure','assets']],['Events and access',['tickets','elections','idcards','kiosk']],['Reports and system',['reports','data','sms','security','audit','setup']]];
var NAVSUBV=['chama','market','fuel','rental','hotel','biz'];
var VIEWS=[['biz','Projects and household',9],['hotel','Hospitality',9],['rental','Rental',9],['fuel','Petrol station',9],['market','Supermarket',9],['chama','Chama',9],['levies','Class levies',9],['admissions','Admissions',9],['clock','Clock portal',1],['dashboard','Dashboard',2],['employees','Employees',2],['departments','Departments',3],['roster','Shift roster',1],['attendance','Attendance',1],['leaves','Leaves',1],['approvals','Leave approvals',2],['welfare','Welfare',1],['patrol','Patrol and incidents',1],['school','Academics',1],['fees','Fees',1],['stores','Stores',1],['procure','Procurement',1],['assets','Assets',1],['accounts','Accounts',1],['elections','Elections',1],['idcards','ID cards',9],['tickets','Ticketing',9],['sms','SMS',1],['discipline','Discipline',1],['health','Sick bay',1],['payroll','Payroll',3],['reports','Reports',2],['data','Data centre',3],['kiosk','Clock stations',3],['security','Security',3],['audit','Audit log',3],['setup','System setup',4]];
async function srvAuth(op,body){
  try{var r=await fetch('/api/auth/'+op,{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(body)});var j=await r.json().catch(function(){return {}});if(!r.ok)return {error:j.error||('Request failed ('+r.status+')')};return j}
  catch(e){return {error:'Could not reach the server. Check your connection.'}}
}
var canEditPage=function(){try{return !!(uCap&&uCap.canEdit&&uCap.canEdit())}catch(e){return false}};
var isOwner=function(){try{return !!(uCap&&uCap.isOwner&&uCap.isOwner())}catch(e){return false}};
function loginHtml(){
  var m=ui.loginMode,brand='<div>'+logoTag('login')+'<h1>'+ORBIT+'Small Business Enterprise and Chama Management System V@@VER@@</h1><p>'+esc(S.cfg.org)+'</p>'+(curBrand().motto?'<p><em>'+esc(curBrand().motto)+'</em></p>':'')+'</div>',err='<div class="err" id="loginErr" role="alert"></div>';
  if(m==='act')return brand+'<form class="card" id="actForm"><h2>Activate your account</h2><p>Use the username HR gave you and your staff number to choose a password.</p><label class="f">Username<input id="a_user" name="user" autocomplete="username" required></label><label class="f">Staff number<input id="a_code" name="code" required></label><label class="f">New password<small>At least 6 characters</small><input id="a_pw" name="pw" type="password" autocomplete="new-password" required minlength="6"></label><label class="f">Repeat password<input id="a_pw2" name="pw2" type="password" autocomplete="new-password" required></label>'+err+'<button class="btn primary" type="submit">Activate and sign in</button><button type="button" class="linkbtn" data-act="lmode" data-v="in">Back to sign in</button></form>';
  if(m==='devsetup'||m==='devreset')return brand+'<form class="card" id="devForm"><h2>'+(m==='devsetup'?'Create the developer password':'Reset the developer password')+'</h2><p>The developer account controls System setup. Keep this password safe. Sign in with the username <b>developer</b>.</p><label class="f">New password<small>At least 8 characters</small><input id="d_pw" name="pw" type="password" autocomplete="new-password" required minlength="8"></label>'+'<label class="f">Repeat password<input id="d_pw2" name="pw2" type="password" autocomplete="new-password" required></label>'+err+'<button class="btn primary" type="submit">Save password</button><button type="button" class="linkbtn" data-act="lmode" data-v="in">Back to sign in</button></form>';
  if(m==='forgot')return brand+'<form class="card" id="forgotForm"><h2>Forgot your password?</h2><p>Enter your username. Your request goes to HR and the System Administrator, who will give you a temporary password. Sign in with it and choose your own.</p><label class="f">Username<input id="f_user" name="user" autocomplete="username" required autocapitalize="none"></label>'+err+'<button class="btn primary" type="submit">Send request to HR</button><button type="button" class="linkbtn" data-act="lmode" data-v="in">Back to sign in</button></form>';
  if(m==='chg')return brand+'<form class="card" id="chgForm"><h2>Change your password</h2><p>Enter your username and your current password, then choose a new one. No two people may use the same password.</p><label class="f">Username<input id="c_user" name="user" autocomplete="username" required autocapitalize="none"></label><label class="f">Current password<input name="cur" type="password" autocomplete="current-password" required></label><label class="f">New password<small>At least 6 characters</small><input name="pw" type="password" autocomplete="new-password" required minlength="6"></label><label class="f">Repeat new password<input name="pw2" type="password" autocomplete="new-password" required></label>'+err+'<button class="btn primary" type="submit">Change password</button><button type="button" class="linkbtn" data-act="lmode" data-v="in">Back to sign in</button></form>';
  var extra='';
  if(SRV){extra=!S.dev?'<div class="note"><span>The developer password has not been created yet. The platform owner sets it at the platform control panel.</span></div>':''}
  else if(!S.dev){extra=canEditPage()?'<div class="note info"><span>No developer password exists yet.</span><button type="button" class="btn sm" data-act="lmode" data-v="devsetup">Set it up</button></div>':'<div class="note"><span>This system has not been set up yet. The page owner needs to open it first and create the developer password.</span></div>'}
  else if(isOwner())extra='<button type="button" class="linkbtn" data-act="lmode" data-v="devreset">Reset the developer password (page owner)</button>';
  return brand+'<form class="card" id="loginForm"><h2>Sign in</h2>'+(ui.loginOk?'<div class="note info" role="status"><span>'+esc(ui.loginOk)+'</span></div>':'')+'<label class="f">Username<input id="l_user" name="user" autocomplete="username" required autocapitalize="none"></label><label class="f">Password<input id="l_pw" name="pw" type="password" autocomplete="current-password" required></label>'+err+'<button class="btn primary" type="submit">Sign in</button><button type="button" class="linkbtn" data-act="lmode" data-v="act">First time here? Activate your account</button>'+(SRV?'<button type="button" class="linkbtn" data-act="lmode" data-v="forgot">Forgot password?</button><button type="button" class="linkbtn" data-act="lmode" data-v="chg">Change password</button>':'')+(SRV&&window.PublicKeyCredential?'<button type="button" class="btn" data-act="passkeyLogin">Sign in with fingerprint or face</button>':'')+''+(hasMod('station')?'<button type="button" class="linkbtn" data-act="lmode" data-v="kiosk">Back to the clock station</button>':'')+(window.STK_MODS&&window.STK_MODS.indexOf('school')>-1?'<a class="linkbtn" href="'+esc(scPortalUrl())+'">Students and parents: open the portal</a>':'')+(window.STK_MODS&&window.STK_MODS.indexOf('rental')>-1?'<a class="linkbtn" href="'+esc(location.origin+'/rent/'+(location.pathname.match(/^\/c\/([^/]+)/)?'?c='+location.pathname.match(/^\/c\/([^/]+)/)[1]:''))+'">Tenants and applicants: open the rental portal</a>':'')+(window.STK_MODS&&window.STK_MODS.indexOf('hotel')>-1?'<a class="linkbtn" href="'+esc(location.origin+'/stay/'+(location.pathname.match(/^\/c\/([^/]+)/)?'?c='+location.pathname.match(/^\/c\/([^/]+)/)[1]:''))+'">Guests: book a room online</a>':'')+'</form>'+extra+(SRV?'':'<p class="sub">Signing in identifies you inside this system. Who can open this page at all is set by its Share settings.</p>');
}
function showLogin(){
  $('#shell').hidden=true;$('#kiosk').hidden=true;$('#login').hidden=false;
  var key=ui.loginMode+'|'+(S.dev?1:0)+'|'+(canEditPage()?1:0)+'|'+(isOwner()?1:0);
  if(ui.loginKey!==key){ui.loginKey=key;$('#login').innerHTML=loginHtml();var f=$('#login input');if(f)f.focus()}
  var e=$('#loginErr');if(e)e.textContent=ui.loginErr||'';
}
function loginFail(msg){
  ui.lock.n++;if(ui.lock.n>=5){ui.lock.until=Date.now()+60000;ui.lock.n=0;msg='Too many attempts. Wait a minute and try again.'}
  ui.loginErr=msg;var e=$('#loginErr');if(e)e.textContent=msg;
}
function locked(){if(Date.now()<ui.lock.until){ui.loginErr='Too many attempts. Wait a minute and try again.';var e=$('#loginErr');if(e)e.textContent=ui.loginErr;return true}return false}
async function doLogin(fd){
  if(locked()||busy)return;busy=true;ui.loginOk='';
  try{
    var u=String(fd.get('user')||'').trim().toLowerCase(),pw=String(fd.get('pw')||'');
    if(SRV){var r=await srvAuth('login',{user:u,pw:pw});if(r.error){loginFail(r.error);busy=false;return}
      window.stkSetMe(r.sess);startSess(r.sess);await auditLog('Sign in',r.sess.dev?'Developer':((S.staff[r.sess.id]||{}).name||''));if(r.must)changePwModal(true);busy=false;return}
    if(u==='developer'){
      if(!S.dev){loginFail('The developer password has not been created yet.');busy=false;return}
      if(!(await checkCred(S.dev,pw))){loginFail('Username or password is not right.');busy=false;return}
      startSess({dev:true});await auditLog('Sign in','Developer');busy=false;return;
    }
    var s=staffList(true).filter(function(x){return String(x.username||'').toLowerCase()===u})[0];
    if(!s||s.active===false){loginFail(s&&s.active===false?'This account is deactivated. Ask HR.':'Username or password is not right.');busy=false;return}
    var a=S.auth[s.id];
    if(!a||!a.hash){loginFail('This account is not activated yet. Use "First time here?" below.');busy=false;return}
    if(!(await checkCred(a,pw))){loginFail('Username or password is not right.');busy=false;return}
    startSess({id:s.id});await auditLog('Sign in',s.name);
    if(a.must)changePwModal(true);
  }catch(e){loginFail('Could not sign in: '+((e&&e.message)||'error'))}
  busy=false;
}
async function doActivate(fd){
  if(locked()||busy)return;busy=true;
  try{
    var u=String(fd.get('user')||'').trim().toLowerCase(),code=String(fd.get('code')||'').trim().toLowerCase(),pw=String(fd.get('pw')||'');
    if(pw!==String(fd.get('pw2')||'')){loginFail('The two passwords do not match.');busy=false;return}
    if(pw.length<6){loginFail('Use at least 6 characters.');busy=false;return}
    if(SRV){var r=await srvAuth('activate',{user:u,code:code,pw:pw});if(r.error){loginFail(r.error);busy=false;return}
      window.stkSetMe(r.sess);startSess(r.sess);await auditLog('Account activated',(S.staff[r.sess.id]||{}).name||'');busy=false;return}
    var s=staffList().filter(function(x){return String(x.username||'').toLowerCase()===u&&String(x.code||'').toLowerCase()===code})[0];
    if(!s){loginFail('That username and staff number do not match an active employee.');busy=false;return}
    if(S.auth[s.id]&&S.auth[s.id].hash&&!S.auth[s.id].must){loginFail('This account is already activated. Sign in, or ask HR to reset your password.');busy=false;return}
    var c=await makeCred(pw);c.must=false;c.at=Date.now();
    await put('auth/'+s.id,c);startSess({id:s.id});await auditLog('Account activated',s.name);
  }catch(e){loginFail('Could not activate: '+((e&&e.message)||'error'))}
  busy=false;
}
async function doForgot(fd){
  if(locked()||busy)return;busy=true;
  try{var r=await srvAuth('forgot',{user:String(fd.get('user')||'').trim().toLowerCase()});if(r.error){loginFail(r.error);busy=false;return}
    ui.loginOk=r.dev?'The developer password is reset by the platform owner at the platform control panel. Contact your provider.':'Your request has been sent to HR and the System Administrator. Ask either of them for a temporary password, then sign in with it and choose your own.';ui.loginMode='in';ui.loginErr='';ui.loginKey='';render()}
  catch(e){loginFail('Could not send: '+((e&&e.message)||'error'))}
  busy=false;
}
async function doChgPw(fd){
  if(locked()||busy)return;busy=true;
  try{
    var pw=String(fd.get('pw')||'');
    if(pw!==String(fd.get('pw2')||'')){loginFail('The two passwords do not match.');busy=false;return}
    if(pw.length<6){loginFail('Use at least 6 characters.');busy=false;return}
    var r=await srvAuth('changepw',{user:String(fd.get('user')||'').trim().toLowerCase(),cur:String(fd.get('cur')||''),pw:pw});if(r.error){loginFail(r.error);busy=false;return}
    ui.loginOk='Password changed. Sign in with your new password.';ui.loginMode='in';ui.loginErr='';ui.loginKey='';render();
  }catch(e){loginFail('Could not change: '+((e&&e.message)||'error'))}
  busy=false;
}
async function doDevPw(fd){
  if(busy)return;busy=true;
  try{
    var pw=String(fd.get('pw')||'');
    if(pw!==String(fd.get('pw2')||'')){loginFail('The two passwords do not match.');busy=false;return}
    if(pw.length<8){loginFail('Use at least 8 characters.');busy=false;return}
    if(SRV){loginFail('The developer password is set by the platform owner, at the platform control panel.');busy=false;return}
    var c=await makeCred(pw);await put('settings/dev',Object.assign(c,{at:Date.now()}));
    startSess({dev:true});await auditLog(S.dev?'Developer password reset':'Developer password created','');
  }catch(e){loginFail('Could not save: '+((e&&e.code==='invalid_argument'?'you need Editor access to this page':(e&&e.message))||'error'))}
  busy=false;
}
function startSess(s){
  sess=s;lastAct=Date.now();saveSess();ui.loginErr='';ui.loginKey='';ui.lock={n:0,until:0};
  loadMonth(monthOf(todayS()));loadMonth(monthOf(addD(todayS(),-31)));
  if(level()>=3||hasRight('payroll'))subscribeAdmin();
  ui.view=level()>=2?'dashboard':'clock';ui.q='';ui.dept='';
  render();window.scrollTo(0,0);
}
async function logout(msg){
  if(sess)await auditLog('Sign out',actor());
  if(SRV){try{await srvAuth('logout',{});window.stkSetMe(null)}catch(e){}}
  sess=null;saveSess();ui.loginMode=msg?'in':'kiosk';ui.k=kfresh();MINE=null;ui.loginKey='';ui.loginErr=msg||'';closeModal();render();
}
function changePwModal(forced){
  openModal(forced?'Choose a new password':'Change password',
   (forced?'<p class="sub">You signed in with a temporary password. Choose your own to continue.</p>':'')+
   '<label class="f">'+(forced?'Temporary password':'Current password')+'<input name="cur" type="password" autocomplete="current-password" required></label><label class="f">New password<small>At least '+(sess&&sess.dev?8:6)+' characters</small><input name="pw" type="password" autocomplete="new-password" required></label><label class="f">Repeat new password<input name="pw2" type="password" autocomplete="new-password" required></label>',
   async function(fd){
     var min=sess.dev?8:6,pw=String(fd.get('pw'));
     if(pw.length<min){toast('Use at least '+min+' characters.');return}
     if(pw!==String(fd.get('pw2'))){toast('The two passwords do not match.');return}
     if(SRV){var rr=await srvAuth('changepw',{cur:String(fd.get('cur')),pw:pw});if(rr.error){toast(rr.error);return}await auditLog('Password changed',actor());closeModal();toast('Password changed.');return}
     var cred=sess.dev?S.dev:S.auth[sess.id];
     if(!(await checkCred(cred,String(fd.get('cur'))))){toast('The current password is not right.');return}
     try{var c=await makeCred(pw);c.at=Date.now();if(sess.dev)await put('settings/dev',c);else{c.must=false;await put('auth/'+sess.id,c)}
       await auditLog('Password changed',actor());closeModal();toast('Password changed.')}catch(e){fail(e)}
   },{ok:'Change password',extra:forced?'':''});
  if(forced){var x=$('#modal .x');if(x)x.hidden=true;var sc=$('#modal .scrim');if(sc)sc.removeAttribute('data-act');var cb=$('#dlgForm footer [data-act=closeModal]');if(cb){cb.textContent='Sign out';cb.setAttribute('data-act','logout')}}
}

/* ================= render ================= */
/* departments and people without a number are numbered automatically, in order, continuing from the last number (Accounts becomes DEP-001, and so on) */
function autoNumber(){
  if(ui.autoNum||!SRV||!db)return;
  var n=numCheck();if(!n.dBlank.length&&!n.sBlank.length)return;
  ui.autoNum=true;
  var items=[],ms=numMax('staff'),md=numMax('dept');
  n.dBlank.slice().sort(function(a,b){return String(a.name).trim().localeCompare(String(b.name).trim())}).forEach(function(x){items.push(['departments/'+x.id,Object.assign({},x,{code:numFmt('dept',++md)})])});
  n.sBlank.slice().sort(function(a,b){return (a.start||'')<(b.start||'')?-1:(a.start||'')>(b.start||'')?1:a.name.localeCompare(b.name)}).forEach(function(x){items.push(['staff/'+x.id,Object.assign({},x,{code:numFmt('staff',++ms)})])});
  writeAll(items).then(function(){return auditLog('Numbers assigned automatically',items.length+' record(s)')}).catch(function(){});
}
function render(){
  var needAll=!SRV||sess||sessionStorage.getItem('stk.sess'+(window.STK_TENANT||''));
  var ready=S.ready.cfg&&S.ready.dev&&(!needAll||(S.ready.staff&&S.ready.depts&&S.ready.auth&&S.ready.leaves));
  if(!ready&&!ui.waited){if(!ui.waitT){ui.waitT=setTimeout(function(){ui.waited=true;render()},7000)}return}
  $('#boot').hidden=true;
  if(!sess){var j=loadSess();if(j){sess=j;lastAct=Date.now();loadMonth(monthOf(todayS()));loadMonth(monthOf(addD(todayS(),-31)));if(level()>=3||hasRight('payroll'))subscribeAdmin()}}
  if(!sess){if(ui.loginMode==='kiosk'&&!hasMod('station'))ui.loginMode='in';if(ui.loginMode==='kiosk'){showKiosk();return}$('#kiosk').hidden=true;showLogin();return}
  if(!sess.dev&&!curEmp()){logout('Your account is no longer available.');return}
  if(level()>=3&&S.ready.depts&&S.ready.staff)autoNumber();
  $('#login').hidden=true;$('#kiosk').hidden=true;$('#shell').hidden=false;
  $('#orgName').textContent=S.cfg.org;applyBrand();
  var l=level(),pend=pendingFor().length;
  var vok=function(v){return (l>=v[2]||(v[0]==='idcards'&&idAccess())||(v[0]==='tickets'&&txAccess())||(v[0]==='admissions'&&adAccess())||(v[0]==='levies'&&lvAccess())||(v[0]==='chama'&&cmAccess())||(v[0]==='market'&&mkAccess())||(v[0]==='fuel'&&flAccess())||(v[0]==='rental'&&rtAccess())||(v[0]==='biz'&&bzAccess())||(v[0]==='hotel'&&htAccess())||(v[0]==='reports'&&(cmAccess()||mkAccess()||flAccess()||rtAccess()||htAccess()||lvAccess()||adAccess()||wfOfficer()||ptOfficer()||scOfficer()||feAccess()||dnAccess()||hlAccess()||stAccess()||prAccess()||asAccess()||acAccess()||vtOfficer()||txAccess()))||(VRIGHT[v[0]]&&hasRight(VRIGHT[v[0]])))&&(v[0]!=='clock'||curEmp())&&(v[0]!=='patrol'||ptAccess())&&(v[0]!=='school'||scAccess())&&(v[0]!=='fees'||feAccess())&&(v[0]!=='stores'||stAccess())&&(v[0]!=='procure'||prAccess())&&(v[0]!=='assets'||asAccess())&&(v[0]!=='accounts'||acAccess())&&(v[0]!=='elections'||vtAccess())&&(v[0]!=='sms'||smsAccess())&&(v[0]!=='discipline'||dnAccess())&&(v[0]!=='health'||hlAccess())&&viewOn(v[0])};
  if(!VIEWS.some(function(v){return v[0]===ui.view&&vok(v)})){var av=VIEWS.filter(vok),pref=av.filter(function(v){return v[0]===(l>=2?'dashboard':'clock')})[0]||av[0];ui.view=pref?pref[0]:'none'}
  var badge=function(v){return (v==='approvals'&&pend?'<span class="badge">'+pend+'</span>':'')+(v==='security'&&(S.resets||[]).length?'<span class="badge">'+S.resets.length+'</span>':'')+(v==='patrol'&&ptBadge()?'<span class="badge">'+ptBadge()+'</span>':'')+(v==='welfare'&&(wfMyDue()+wfNeedBens())?'<span class="badge">'+(wfMyDue()+wfNeedBens())+'</span>':'')};
  var okv={};VIEWS.filter(vok).forEach(function(v){okv[v[0]]=v});
  var item=function(v,tab,label){var tk=({market:'mk',fuel:'fu',rental:'rt',hotel:'hl',biz:'bz'})[v]||'cm',on=ui.view===v&&(!tab||ui.tab[tk]===tab);return '<button data-act="nav" data-v="'+v+'"'+(tab?' data-tab="'+tab+'"':'')+(on?' aria-current="page"':'')+'>'+esc(label)+badge(v)+'</button>'};
  var seen={},groups=NAVG.map(function(g){var its=[],hot=false;g[1].forEach(function(k){if(typeof k==='string'){if(okv[k]){seen[k]=1;its.push(item(k,'',okv[k][1]));if(ui.view===k)hot=true}}else if(okv[k[0]]){seen[k[0]]=1;its.push(item(k[0],k[1],k[2]));if(ui.view===k[0]&&ui.tab[({market:'mk',fuel:'fu'})[k[0]]||'cm']===k[1])hot=true}});
    if(!its.length)return '';var open=ui.ngOpen===g[0];return '<div class="ng'+(hot?' hot':'')+(open?' open':'')+'"><button type="button" class="ngb" data-act="ngToggle" data-g="'+esc(g[0])+'" aria-haspopup="true" aria-expanded="'+(open?'true':'false')+'"><span>'+esc(g[0])+'</span><i aria-hidden="true">&#9656;</i></button><div class="ngm" role="menu">'+its.join('')+'</div></div>'}).join('');
  var rest=VIEWS.filter(function(v){return okv[v[0]]&&!seen[v[0]]&&NAVSUBV.indexOf(v[0])<0}).map(function(v){return item(v[0],'',v[1])}).join('');
  var navHtml=groups+rest;if(ui.navHtml!==navHtml){ui.navHtml=navHtml;$('#nav').innerHTML=navHtml}
  var e=curEmp();
  $('#me').innerHTML='<div class="who"><span class="av">'+esc(sess.dev?'DV':ini(e.name))+'</span><div>'+esc(sess.dev?'Developer':e.name)+'<small>'+esc(sess.dev?'System setup access':ROLES[e.role]+(e.deptId?' · '+deptName(e.deptId):''))+'</small></div></div><div class="actions">'+(SRV&&sess.dev?'':'<button class="btn sm" data-act="changePw">Password</button>')+'<button class="btn sm" data-act="logout">Log out</button></div>';
  var a=document.activeElement;
  if(a&&$('#main').contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&!(a.dataset&&a.dataset.bind)&&a.closest('form'))return;
  var cm=monthOf(todayS());loadMonth(cm);loadMonth(monthOf(addD(todayS(),-31)));
  if(ui.view==='attendance'||ui.view==='payroll'||ui.view==='reports'){loadMonth(ui.view==='reports'?ui.repMon:ui.mon);if(ui.view==='attendance'&&ui.date)loadMonth(ui.date.slice(0,7))}
  if(ui.view==='leaves')loadYear(ui.lvYear);
  if(ui.view==='audit')loadAudit();
  var fn={biz:vBiz,roster:vRoster,hotel:vHotel,rental:vRental,fuel:vFuel,market:vMarket,chama:vChama,levies:vLevies,admissions:vAdmissions,clock:vClock,dashboard:vDashboard,employees:vEmployees,departments:vDepartments,attendance:vAttendance,leaves:vLeaves,approvals:vApprovals,welfare:vWelfare,patrol:vPatrol,school:vSchool,fees:vFees,stores:vStores,procure:vProc,assets:vAssets,accounts:vAcc,elections:vElections,idcards:vIdCards,tickets:vTickets,sms:vSms,data:vData,discipline:vDisc,health:vHealth,payroll:vPayroll,reports:vReports,kiosk:vKiosk,security:vSecurity,audit:vAudit,setup:vSetup}[ui.view]||function(){return head('Nothing here yet','')+'<div class="card empty"><h2>No functions are available to you</h2><p>Your organisation\'s package does not include a page for your role. Ask your administrator.</p></div>'};
  var id=a&&a.id,ss=null,se=null;if(a&&a.tagName==='INPUT'&&a.type==='search'){ss=a.selectionStart;se=a.selectionEnd}
  $('#main').innerHTML=fn();
  if(id){var el=document.getElementById(id);if(el&&el!==document.activeElement){el.focus();if(ss!=null)try{el.setSelectionRange(ss,se)}catch(x){}}}
  tick();
  if(ui.view==='clock'&&!ui.fixAt){ui.fixAt=Date.now();refreshFix()}
}
function pendingFor(){
  var me=curEmp();
  return Object.keys(S.leaves).map(function(k){return S.leaves[k]}).filter(function(l){return l.status==='pending'&&inScope(l.empId)&&(!me||l.empId!==me.id)});
}
function tick(){
  var n=new Date(),c=$('#bigclock');if(c)c.textContent=pad(n.getHours())+':'+pad(n.getMinutes())+':'+pad(n.getSeconds());
  var e=curEmp();if(!e||ui.view!=='clock')return;
  var o=openRec(e.id);if(!o||!$('#liveWorked'))return;
  var now=Date.now(),r=o.r,w=workedMin(r,now),b=brk(r,now),proj=projOut(r,now,e),left=Math.round((proj-now)/60000);
  $('#liveWorked').textContent=fmtDur(w);$('#liveBreak').textContent=b+' min';
  $('#liveProj').textContent=proj?hmOf(proj):'Open';
  $('#liveLeft').textContent=!proj?'no fixed finishing time':left>0?'in '+fmtDur(left):'reached '+fmtDur(-left)+' ago';
  var bar=$('#liveBar');if(bar){var pct=Math.min(100,(reqWork(e)?Math.round(w/reqWork(e)*100):100));bar.style.width=pct+'%'}
}

/* ================= clock portal ================= */
function stat(l,v,em,idv){return '<div class="stat"><span>'+esc(l)+'</span><b'+(idv?' id="'+idv+'"':'')+'>'+v+'</b><em>'+(em||'')+'</em></div>'}
function vClock(){
  var e=curEmp();
  if(!e)return head('Clock portal')+'<div class="card empty"><p>The developer account does not clock in or out. Sign in with an employee account to use the clock portal.</p></div>';
  var now=Date.now(),o=openRec(e.id),ds=dstr(now),tr=rec(e.id,ds),c=S.cfg,st=periodStats(e.id,monthOf(ds)),inner='',showRec=null,showDs=ds;
  if(o){
    var r=o.r,ob=(r.b||[]).filter(function(x){return !x.e})[0];showRec=r;showDs=o.ds;
    inner='<div class="stats">'+stat('Clocked in',hmOf(r.i),esc(fmtDate(o.ds)))+stat('Projected clock-out','<span id="liveProj">'+(projOut(r,now,e)?hmOf(projOut(r,now,e)):'Open')+'</span>','<span id="liveLeft"></span>')+stat('Worked so far','<span id="liveWorked">0h 00m</span>',(reqWork(e)?'of '+fmtDur(reqWork(e))+' needed':'no required hours'))+stat('Breaks','<span id="liveBreak">0 min</span>',(cfgFor(e).mode==='open'?'no limit':'of '+cfgFor(e).breakAllow+' min allowed'))+'</div><div class="bar" aria-hidden="true"><i id="liveBar" class="c-ok" style="width:0%"></i></div>';
    if(ob)inner+='<div class="card punch"><h2>On '+esc(ob.k)+' break<small>since '+hmOf(ob.s)+(ob.w?' · '+(ob.p==='official'?'Official duty':'Personal')+': '+esc(ob.w):'')+'</small></h2><button class="bigbtn alt" data-act="punch" data-k="bend">Break in: I am back</button></div>';
    else inner+='<div class="card punch"><h2>Break out</h2><div class="chips" role="group" aria-label="Break type">'+['Breakfast','Lunch','Other'].map(function(k){return '<button data-act="brkType" data-v="'+k+'" aria-pressed="'+(ui.brk===k)+'">'+k+'</button>'}).join('')+'</div>'+(ui.brk==='Other'?'<label class="f" style="text-align:left">Where are you going?<input id="brkWhere" maxlength="80" autocomplete="off" placeholder="e.g. Bank, hospital, supplier, town" value="'+esc(ui.brkW||'')+'"></label><div class="chips" role="group" aria-label="Official duty or personal">'+[['official','Official duty'],['personal','Personal']].map(function(p){return '<button data-act="brkPurp" data-v="'+p[0]+'" aria-pressed="'+(ui.brkP===p[0])+'">'+p[1]+'</button>'}).join('')+'</div>':'')+'<button class="bigbtn alt" data-act="punch" data-k="bstart">Break out for '+esc(ui.brk.toLowerCase())+'</button></div>';
    inner+='<button class="bigbtn out" data-act="clockoutDlg"'+(ob?' disabled title="Break in first"':'')+'>Clock out</button>';
  }else if(tr&&tr.o){
    showRec=tr;
    inner='<div class="card punch"><h2>Done for today</h2><p class="sub">You clocked in at <b>'+hmOf(tr.i)+'</b> and out at <b>'+hmOf(tr.o)+'</b>. Worked <b>'+fmtDur(workedMin(tr,now))+'</b> with '+brk(tr,now)+' min of breaks.</p>'+(now-tr.o<10*60000?'<button class="btn" data-act="punch" data-k="undo">Undo clock-out (clocked out by mistake)</button>':'<p class="sub">If you clocked out by mistake, ask HR to correct the record.</p>')+'</div>';
  }else{
    inner='<div class="card punch"><h2>Ready to start?</h2><p class="sub">Clock in when you arrive. '+schedLine(e)+'</p><button class="bigbtn" data-act="punch" data-k="in">Clock in</button></div>';
  }
  var evs=[];
  if(showRec){var r2=showRec;evs.push([r2.i,'Clocked in',gpsPill({g:{i:(r2.g||{}).i}})]);(r2.b||[]).forEach(function(x){evs.push([x.s,x.k+' break out',gpsEv(x.gs)]);if(x.e)evs.push([x.e,x.k+' break in',gpsEv(x.ge)])});if(r2.o)evs.push([r2.o,'Clocked out',gpsEv((r2.g||{}).o)]);evs.sort(function(a,b){return a[0]-b[0]})}
  var tl=evs.length?'<ul class="tl">'+evs.map(function(x){return '<li><time>'+hmOf(x[0])+'</time><div>'+esc(x[1])+' '+x[2]+'</div></li>'}).join('')+'</ul>':'<p class="sub">Nothing recorded yet today.</p>';
  var n=new Date();
  return head('Clock portal','Hello '+esc(e.name.split(' ')[0])+'. Your clock, breaks and projected clock-out in one place.')+
  '<div class="portal"><div class="face"><div class="t" id="bigclock">'+pad(n.getHours())+':'+pad(n.getMinutes())+':'+pad(n.getSeconds())+'</div><div class="d">'+esc(fmtDate(ds,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))+'</div><div class="gps'+(ui.fix?(ui.fixOk===false?' bad':' ok'):'')+'" id="gpsLine"><i></i><span>'+esc(ui.fixMsg)+'</span></div><div class="s">Times come from this device\'s clock'+(c.requireGps?'. A location fix is required to clock.':'.')+'</div></div>'+
  '<div style="display:grid;gap:16px;min-width:0">'+inner+(hasMod('station')?mineCard():'')+'<div class="grid2"><div class="card"><h2>Today<small>'+esc(fmtDate(showDs))+'</small></h2>'+tl+'</div><div class="card"><h2>This month<small>'+esc(monLabel(monthOf(ds)))+'</small></h2><ul class="tl"><li><time>Days</time><div>'+st.present+' worked</div></li><li><time>Hours</time><div>'+hrs(st.worked)+' h</div></li><li><time>Leave</time><div>'+(st.leaveP+st.leaveU)+' days</div></li><li><time>Absent</time><div>'+st.absent+' days</div></li></ul></div></div></div></div>';
}
function gpsEv(g){if(!g||g.na)return '<small>No location</small>';return g.ok===true?'<small>On site</small>':g.ok===false?'<small>Off site, '+g.dist+' m away</small>':'<small>Location captured</small>'}
function clockOutDlg(){
  var e=curEmp(),o=e&&openRec(e.id);if(!o)return;
  var now=Date.now(),r=o.r,proj=projOut(r,now,e),early=proj?Math.round((proj-now)/60000):0,w=workedMin(Object.assign({},r,{o:now}),now);
  openModal('Clock out','<ul class="tl"><li><time>In</time><div>'+hmOf(r.i)+'</div></li><li><time>Now</time><div>'+hmOf(now)+'</div></li><li><time>Worked</time><div>'+fmtDur(w)+' after '+brk(r,now)+' min of breaks</div></li><li><time>Projected</time><div>'+(proj?hmOf(proj):'No fixed finishing time')+'</div></li></ul>'+
   (early>0?'<div class="note"><span>You are leaving '+fmtDur(early)+' before your projected clock-out.</span></div><label class="f">Reason<small>Optional, shown to your supervisor</small><input name="note"></label>':'<p class="sub">'+(proj?'You have completed your '+fmtDur(reqWork(e))+' of work.':'Your schedule has no fixed finishing time.')+'</p>'),
   async function(fd){closeModal();await punch('out',String(fd.get('note')||'').trim())},{ok:'Clock out'});
}

/* ================= dashboard ================= */
/* ---------- portals and public pages, shown on the dashboard ---------- */
function dbPortals(){
  var m=(location.pathname.match(/^\/c\/([^/]+)/)||[])[1],q=m?'?c='+m:'',o=location.origin,mods=window.STK_MODS||[],on=function(k){return mods.indexOf(k)>-1},L=[];
  if(on('rental'))L.push(['Tenant portal','Tenants see their balance, bills, payments and notices, and chat. Applicants see vacant units.',o+'/rent/'+q]);
  if(on('school'))L.push(['Student and parent portal','Results, report cards, assignments and fee balances once released.',scPortalUrl()]);
  if(on('hotel'))L.push(['Guest booking page','Guests book a room online and check their booking.',o+'/stay/'+q]);
  if(on('elections'))L.push(['Voting page','Students, parents and members vote here during an open election.',o+'/vote/'+q]);
  if(!L.length)return '';
  return '<div class="card"><h2>Portals<small>pages for your customers, tenants, parents and guests</small></h2><div class="grid3">'+L.map(function(x,i){return '<div><b>'+esc(x[0])+'</b><p class="sub">'+esc(x[1])+'</p><div class="actions"><a class="btn primary" href="'+esc(x[2])+'" target="_blank" rel="noopener">Open</a><button class="btn" data-act="dbCopy" data-u="'+esc(x[2])+'">Copy link</button></div></div>'}).join('')+'</div></div>';
}
document.addEventListener('click',function(ev){var b=ev.target.closest&&ev.target.closest('[data-act="dbCopy"]');if(!b)return;var u=b.dataset.u;try{navigator.clipboard.writeText(u).then(function(){toast('Link copied.')},function(){toast(u)})}catch(e){toast(u)}});
function vDashboard(){
  var list=scopeStaff(),t=todayS();
  if(!staffList().length)return head('Dashboard','Today at '+esc(S.cfg.org))+dbPortals()+emptyStaff();
  var c={on:0,brk:0,out:0,notin:0,lv:0,off:0,noout:0,absent:0},f=filtered();
  list.forEach(function(s){var i=dayStatus(s,t);if(i.k==='working')c.on++;else if(i.k==='break'){c.on++;c.brk++}else if(i.k==='done'||i.k==='short')c.out++;else if(i.k==='notin')c.notin++;else if(i.k==='leave')c.lv++;else if(i.k==='off')c.off++;else if(i.k==='noout')c.noout++});
  var seg=function(n,cl){return n?'<i class="'+cl+'" style="flex:'+n+'"></i>':''};
  var now=Date.now(),rows=f.map(function(s){var i=dayStatus(s,t),r=i.r;
    var out=r?(r.o?hmOf(r.o):(i.k==='noout'?'–':projTxt(r,now,s))):'–';
    return '<tr><td>'+who(s)+'</td><td>'+esc(deptName(s.deptId))+'</td><td class="mono">'+(r?hmOf(r.i):'–')+'</td><td class="num">'+(r?brk(r,now)+' min':'–')+'</td><td class="mono">'+out+'</td><td class="num">'+(r?hrs(workedMin(r,now)):'–')+'</td><td>'+pill(i)+'</td><td>'+(r?gpsPill(r):'')+'</td></tr>'}).join('');
  var days=[],k;for(k=13;k>=0;k--)days.push(addD(t,-k));
  var mx=1,cols=days.map(function(ds){var q={p:0,l:0,a:0};if(ds<t||true)list.forEach(function(s){var i=dayStatus(s,ds);if(i.r)q.p++;else if(i.k==='leave'||i.k==='off')q.l++;else if(i.k==='absent')q.a++});var tot=q.p+q.l+q.a;if(tot>mx)mx=tot;return {ds:ds,q:q,tot:tot}});
  var sg=function(v,cl){return v?'<i class="'+cl+'" style="flex:'+v+'"></i>':''};
  var trend=cols.map(function(x){return '<div class="col" title="'+esc(fmtDate(x.ds))+': '+x.q.p+' present, '+x.q.l+' leave or off, '+x.q.a+' absent"><div class="stack" style="height:'+Math.max(4,Math.round(x.tot/mx*92))+'px">'+sg(x.q.p,'c-ok')+sg(x.q.l,'c-lv')+sg(x.q.a,'c-bad')+'</div><small>'+pd(x.ds).getDate()+'</small></div>'}).join('');
  var pend=pendingFor(),pl=pend.length?pend.slice(0,5).map(function(l){var s=S.staff[l.empId];return '<tr><td>'+esc(s?s.name:l.empName||'Removed')+'<small>'+esc(ltName(l.type))+' · '+esc(fmtDate(l.from))+(l.to!==l.from?' to '+esc(fmtDate(l.to)):'')+' · '+l.days+' d</small></td><td style="text-align:right;white-space:nowrap"><button class="btn sm good" data-act="decide" data-id="'+l.id+'" data-v="approved">Approve</button> <button class="btn sm warn" data-act="decide" data-id="'+l.id+'" data-v="rejected">Decline</button></td></tr>'}).join(''):'<tr><td>No requests waiting.</td></tr>';
  /* ---- summary of the day ---- */
  var exp=c.on+c.out+c.notin+c.noout,here=c.on+c.out+c.noout,late=0,hsum=0,hn=0;
  list.forEach(function(s){var r=rec(s.id,t);if(r&&r.i){if(lateMin(r,s)>0)late++;hsum+=workedMin(r,now);hn++}});
  var rate=exp?Math.round(here/exp*100):0,avgH=hn?hrs(Math.round(hsum/hn)):'–';
  var sumCards='<div class="stats">'+stat('Present today',here+' / '+exp,rate+'% of expected')+stat('On duty now',c.on,c.brk+' on a break')+stat('Clocked out',c.out,'finished today')+stat('Not in yet',c.notin,'expected today')+stat('Late today',late,'after the start of each schedule')+stat('Average hours',avgH,'so far today')+stat('Leave or off',c.lv+c.off,c.lv+' leave, '+c.off+' weekly off')+(c.noout?stat('No clock-out',c.noout,'open for over 20 hours'):'')+'</div>';
  /* ---- snapshot of who is in and out ---- */
  var inL=[],outL=[],notL=[];
  list.forEach(function(s){var i=dayStatus(s,t),r=i.r;
    if(i.k==='working'||i.k==='break')inL.push({s:s,r:r,br:i.k==='break'});
    else if(i.k==='done'||i.k==='short'||i.k==='noout')outL.push({s:s,r:r,k:i.k});
    else if(i.k==='notin')notL.push(s)});
  inL.sort(function(a,b){return a.r.i-b.r.i});outL.sort(function(a,b){return (b.r.o||0)-(a.r.o||0)});
  var lst=function(h,n,rows,empty){return '<div class="card snap"><h2>'+h+'<small>'+n+'</small></h2><div class="snaplist">'+(rows||'<p class="sub">'+empty+'</p>')+'</div></div>'};
  var li=function(s,right,sub,cl){return '<div class="snaprow"><span class="av '+(cl||'')+'">'+esc(ini(s.name))+'</span><div><b>'+esc(s.name)+'</b><small>'+esc(sub)+'</small></div><span class="mono">'+right+'</span></div>'};
  var snap='<div class="grid3">'+
   lst('Clocked in now',inL.length,inL.map(function(x){return li(x.s,hmOf(x.r.i),deptName(x.s.deptId)+(x.br?' · on break':''))}).join(''),'No one is clocked in.')+
   lst('Clocked out today',outL.length,outL.map(function(x){return li(x.s,x.r.o?hmOf(x.r.o):'–',deptName(x.s.deptId)+' · in '+hmOf(x.r.i)+' · '+hrs(workedMin(x.r,now)))}).join(''),'No one has clocked out yet.')+
   lst('Not in yet',notL.length,notL.map(function(s){return li(s,'–',deptName(s.deptId))}).join(''),'Everyone expected is in.')+'</div>';
  /* ---- charts ---- */
  var hb=function(items,empty){var mx=1;items.forEach(function(x){if(x.v>mx)mx=x.v});return items.length?'<div class="hbars">'+items.map(function(x){return '<div class="hb"><span title="'+esc(x.l)+'">'+esc(x.l)+'</span><div class="trk"><i class="'+(x.cl||'c-lv')+'" style="width:'+Math.round(x.v/mx*100)+'%"></i></div><b>'+x.v+(x.u||'')+'</b></div>'}).join('')+'</div>':'<p class="sub">'+empty+'</p>'};
  var byD={};list.forEach(function(s){var i=dayStatus(s,t),k=s.deptId||'',o=byD[k]||(byD[k]={n:deptName(k),p:0,e:0});if(i.k==='working'||i.k==='break'||i.k==='done'||i.k==='short'||i.k==='noout'){o.p++;o.e++}else if(i.k==='notin'){o.e++}});
  var deptBars=hb(Object.keys(byD).map(function(k){return byD[k]}).filter(function(o){return o.e}).sort(function(a,b){return b.e-a.e}).map(function(o){return {l:o.n,v:o.p,u:' / '+o.e,cl:'c-ok'}}),'No one is expected today.');
  var yr=String(new Date().getFullYear()),byT={},mon=monthOf(t),lvc={pending:0,approved:0,rejected:0},away=[];
  Object.keys(S.leaves).forEach(function(k){var l=S.leaves[k];if(!inScope(l.empId))return;
    if(l.status==='approved'&&String(l.from).slice(0,4)===yr&&l.type!=='weeklyoff'){byT[l.type]=(byT[l.type]||0)+(+l.days||0)}
    if(String(l.from).slice(0,7)===mon&&lvc[l.status]!==undefined)lvc[l.status]++;
    if(l.status==='approved'&&l.to>=t&&l.from<=addD(t,7))away.push(l)});
  away.sort(function(a,b){return a.from<b.from?-1:1});
  var leaveBars=hb(Object.keys(byT).sort(function(a,b){return byT[b]-byT[a]}).map(function(k){return {l:ltName(k),v:byT[k],u:' d',cl:'c-lv'}}),'No approved leave this year.');
  var awayRows=away.slice(0,6).map(function(l){var s=S.staff[l.empId];return '<div class="snaprow"><span class="av">'+esc(ini(s?s.name:l.empName||'?'))+'</span><div><b>'+esc(s?s.name:l.empName||'Removed')+'</b><small>'+esc(ltName(l.type))+' · '+l.days+' d</small></div><span class="mono">'+esc(fmtDate(l.from))+(l.to!==l.from?' – '+esc(fmtDate(l.to)):'')+'</span></div>'}).join('');
  var leaveCard=hasMod('leave')?'<div class="card"><h2>Leave summary<small>'+esc(yr)+'</small></h2><div class="stats" style="margin-bottom:12px">'+stat('Waiting',pend.length,'for a decision')+stat('This month',lvc.approved,'approved ('+lvc.rejected+' declined)')+stat('On leave today',c.lv,'')+'</div><h3 class="sub" style="margin:8px 0 4px">Days taken by type</h3>'+leaveBars+'<h3 class="sub" style="margin:12px 0 4px">Away in the next 7 days</h3><div class="snaplist" style="max-height:170px">'+(awayRows||'<p class="sub">No one is booked away.</p>')+'</div></div>':'';
  var wcard='';
  if(hasMod('welfare')){
    var wo=wfOccList().filter(function(o){return o.status==='open'}),me2=curEmp();
    if(wfOfficer()){var col=0,bal=0;wfConList().forEach(function(c2){var o=S.wf.occ[c2.occ];if(o&&o.status!=='cancelled'){col+=wfPaid(c2);bal+=wfBal(c2)}});Object.keys(S.wf.ext||{}).forEach(function(k){var x=S.wf.ext[k],o=S.wf.occ[x.occ];if(o&&o.status!=='cancelled')col+=(+x.amount||0)});
      wcard='<div class="card"><h2>Staff welfare<small>'+wo.length+' open</small></h2><div class="stats">'+stat('Members',wfMemList().filter(function(m){return m.status==='active'}).length,'active')+stat('Collected',money(col),esc(S.cfg.currency||''))+stat('Outstanding',money(bal),esc(S.cfg.currency||''))+'</div><div class="actions" style="margin-top:10px"><button class="btn" data-act="nav" data-v="welfare">Open welfare</button></div></div>'}
    else if(me2&&(wfMyDue()||wfNeedBens())){wcard='<div class="card"><h2>Staff welfare</h2><div class="note info"><span>'+(wfMyDue()?'You have '+wfMyDue()+' welfare contribution(s) to pay.':'Please add your welfare beneficiaries.')+'</span><button class="btn sm" data-act="nav" data-v="welfare">Open</button></div></div>'}
  }
  return head('Dashboard',esc(fmtDate(t,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))+' · '+esc(S.cfg.org)+(level()===2?' · your department':''))+dbPortals()+
  '<div class="card"><h2>Summary of the day</h2>'+sumCards+'<div class="bar" style="margin-top:12px">'+seg(c.on-c.brk,'c-ok')+seg(c.brk,'c-warn')+seg(c.out,'c-lv')+seg(c.notin,'c-off')+seg(c.lv+c.off,'c-off')+seg(c.noout,'c-bad')+'</div><div class="legend"><span><i class="c-ok"></i>Working '+(c.on-c.brk)+'</span><span><i class="c-warn"></i>On break '+c.brk+'</span><span><i class="c-lv"></i>Clocked out '+c.out+'</span><span><i class="c-off"></i>Not in or off '+(c.notin+c.lv+c.off)+'</span>'+(c.noout?'<span><i class="c-bad"></i>No clock-out '+c.noout+'</span>':'')+'</div></div>'+
  snap+
  '<div class="grid2"><div class="card"><h2>Last 14 days<small>people by outcome</small></h2><div class="trend">'+trend+'</div><div class="legend"><span><i class="c-ok"></i>Present</span><span><i class="c-lv"></i>Leave or weekly off</span><span><i class="c-bad"></i>Absent</span></div></div>'+
  '<div class="card"><h2>Presence by department<small>today</small></h2>'+deptBars+'</div></div>'+
  '<div class="grid2">'+leaveCard+wcard+'</div>'+
  (hasMod('leave')?'<div class="card"><h2>Leave waiting<small>'+pend.length+'</small></h2><div class="tw"><table><tbody>'+pl+'</tbody></table></div></div>':'')+
  '<div class="card"><h2>Today by person<small>'+f.length+' shown</small></h2><div class="filters" style="margin-bottom:10px">'+filterBar()+'</div>'+tbl(['Staff','Department','Clock in','#Breaks','Clock out','#Hours','Status','Location'],[rows||'<tr><td colspan="8">No one matches.</td></tr>'])+'<p class="sub" style="margin-top:8px">A ~ before a time is the projected clock-out, '+S.cfg.workHours+' hours after clock-in.</p></div>';
}
function emptyStaff(){return '<div class="card empty"><h2>No employees yet</h2><p>'+(hasRight('employees')?'Add your first employee, or import your existing staff from a backup under Security.':'HR has not added any employees yet.')+'</p>'+(hasRight('employees')?'<div class="actions"><button class="btn primary" data-act="addStaff">Add employee</button><button class="btn" data-act="nav" data-v="security">Open Security</button></div>':'')+'</div>'}
