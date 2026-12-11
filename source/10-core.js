(function(){
'use strict';
/* ================= helpers ================= */
var $=function(s,r){return (r||document).querySelector(s)};
var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
var pad=function(n){return String(n).padStart(2,'0')};
var clone=function(o){return JSON.parse(JSON.stringify(o))};
var uid=function(){return Date.now().toString(36)+Math.random().toString(36).slice(2,6)};
var sleep=function(ms){return new Promise(function(r){setTimeout(r,ms)})};
var dstr=function(ms){var d=new Date(ms);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
var todayS=function(){return dstr(Date.now())};
var pd=function(s){var p=s.split('-').map(Number);return new Date(p[0],p[1]-1,p[2])};
var addD=function(s,n){var d=pd(s);d.setDate(d.getDate()+n);return dstr(d.getTime())};
var hmOf=function(ms){var d=new Date(ms);return pad(d.getHours())+':'+pad(d.getMinutes())};
var msOf=function(ds,hm){var p=ds.split('-').map(Number),q=String(hm).split(':').map(Number);return new Date(p[0],p[1]-1,p[2],q[0]||0,q[1]||0).getTime()};
var fmtDur=function(m){m=Math.max(0,Math.round(m));return Math.floor(m/60)+'h '+pad(m%60)+'m'};
var hrs=function(m){return (m/60).toFixed(1)};
var money=function(n){return new Intl.NumberFormat('en-KE',{maximumFractionDigits:0}).format(Math.round(n||0))};
var ini=function(n){return String(n||'?').trim().split(/\s+/).slice(0,2).map(function(w){return w[0]||''}).join('').toUpperCase()};
var DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
var fmtDate=function(s,o){return pd(s).toLocaleDateString(undefined,o||{weekday:'short',day:'numeric',month:'short'})};
var monthOf=function(ds){return ds.slice(0,7)};
var monLabel=function(m){var p=m.split('-').map(Number);return new Date(p[0],p[1]-1,1).toLocaleDateString(undefined,{month:'long',year:'numeric'})};
var lastDay=function(m){var p=m.split('-').map(Number);return new Date(p[0],p[1],0).getDate()};
var opts=function(list,sel,val,lab){return list.map(function(x){var v=val?val(x):x,l=lab?lab(x):x;return '<option value="'+esc(v)+'"'+(String(v)===String(sel)?' selected':'')+'>'+esc(l)+'</option>'}).join('')};
function monthOptions(n){var a=[],d=new Date();for(var i=0;i<(n||18);i++){var x=new Date(d.getFullYear(),d.getMonth()-i,1);a.push(x.getFullYear()+'-'+pad(x.getMonth()+1))}return a}

/* ================= constants ================= */
var LT=[
 {id:'annual',name:'Annual leave',paid:true,cap:'annual'},
 {id:'weeklyoff',name:'Weekly-off',paid:true},
 {id:'accoff',name:'Accumulated weekly-off',paid:true,acc:true},
 {id:'maternity',name:'Maternity leave',paid:true,cap:'maternity'},
 {id:'sick',name:'Sick leave',paid:true,cap:'sick'},
 {id:'study',name:'Study leave',paid:true,cap:'study'},
 {id:'unpaid',name:'Unpaid leave',paid:false}];
var LTM={};LT.forEach(function(t){LTM[t.id]=t});
var ltName=function(id){return (LTM[id]||{name:id}).name};
var ROLES={employee:'Employee',supervisor:'Supervisor',hr:'HR',admin:'Administrator'};
var DEF={org:'Your Organisation',currency:'KES',workHours:9,breakAllow:60,startTime:'08:00',graceMin:10,payDays:30,idleMin:10,requireGps:false,brand:{},sites:[],
 leave:{annual:21,sick:14,maternity:90,study:0},
 stat:{nssfRate:6,nssfLEL:9000,nssfUEL:108000,shifRate:2.75,shifMin:300,ahlRate:1.5,relief:2400,nita:50,
  bands:[[24000,10],[32333,25],[500000,30],[800000,32.5],[0,35]]}};
function mergeCfg(st){var c=clone(DEF);if(st)Object.keys(st).forEach(function(k){if(k==='leave'||k==='stat')c[k]=Object.assign({},c[k],st[k]);else c[k]=st[k]});return c}

/* ================= package: which functions this organisation has ================= */
var hasMod=function(m){var a=window.STK_MODS;return !a||a.indexOf(m)>-1};
var VMOD={biz:'biz',hotel:'hotel',rental:'rental',fuel:'fuel',market:'market',chama:'chama',levies:'levies',admissions:'admissions',tickets:'tickets',elections:'elections',procure:'procure',assets:'assets',accounts:'accounts',stores:'stores',sms:'sms',discipline:'discipline',health:'health',fees:'fees',school:'school',patrol:'patrol',welfare:'welfare',clock:'clock',attendance:'attendance',leaves:'leave',approvals:'approvals',payroll:'payroll',reports:'reports',kiosk:'station',audit:'audit'};
var viewOn=function(v){return v==='reports'?(hasMod('chama')||hasMod('levies')||hasMod('admissions')||hasMod('reports')||hasMod('patrol')||hasMod('school')||hasMod('fees')||hasMod('discipline')||hasMod('health')||hasMod('stores')||hasMod('procure')||hasMod('assets')||hasMod('accounts')||hasMod('elections')||hasMod('tickets')||hasMod('market')||hasMod('fuel')||hasMod('rental')||hasMod('hotel')||hasMod('biz')):(!VMOD[v]||hasMod(VMOD[v]))};
var CMOD={pj:'biz',ht:'hotel',rt:'rental',rtc:'rental',fl:'fuel',fls:'fuel',mk:'market',mks:'market',cm:'chama',lev:'levies',adm:'admissions',tix:'tickets',vote:'elections',ast:'assets',acc:'accounts',stk:'stores',smslog:'sms',disc:'discipline',sick:'health',fees:'fees',feepay:'fees',school:'school',pupils:'school',rolls:'school',patrol:'patrol',punches:'patrol',welfare:'welfare',leaves:'leave',payroll:'payroll',runs:'payroll',kiosk:'station',stations:'station',photos:'station'};
var colOn=function(c){return !CMOD[c]||hasMod(CMOD[c])};
var RMOD={wf_con:'welfare',wf_paid:'welfare',wf_unpaid:'welfare',wf_def:'welfare',wf_member:'welfare',wf_recv:'welfare',wf_occ:'welfare',wf_members:'welfare',wf_bens:'welfare',wf_pay:'welfare',wf_friends:'welfare',wf_cash:'welfare',leaves:'leave',balances:'leave',approvals:'leave',payroll:'payroll',statutory:'payroll',audit:'audit'};

/* ================= look: colours and logo ================= */
var THEMES=[['Navy and gold','#0B2A5B','#B8860B'],['Forest green','#14532D','#CA8A04'],['Crimson','#9B1C1C','#B8860B'],['Charcoal','#1F2937','#D97706'],['Teal','#0F5C63','#C2410C'],['Royal purple','#4C1D95','#D4A017']];
function curBrand(){return window.STK_SERVER?(window.STK_BRAND||{}):((S&&S.cfg&&S.cfg.brand)||{})}
function applyBrand(over){
  var b=Object.assign({},curBrand(),over||{}),css='',hex=/^#[0-9a-f]{6}$/i;
  if(hex.test(b.accent||''))css+='--accent:'+b.accent+';--face:'+b.accent+';--lv:'+b.accent+';';
  if(hex.test(b.gold||''))css+='--gold:'+b.gold+';';
  try{var sl=window.STK_TENANT||'',qq=sl?'?c='+sl+'&':'?',v=b.logo?b.logo.length:0;
    var ic=document.querySelector('link[rel=icon]'),ap=document.querySelector('link[rel=apple-touch-icon]'),tc=document.querySelector('meta[name=theme-color]');
    if(b.logo){if(ic)ic.href='/api/icon'+qq+'s=64&v='+v;if(ap)ap.href='/api/icon'+qq+'s=180&v='+v}
    if(tc&&hex.test(b.accent||''))tc.setAttribute('content',b.accent)}catch(e){}
  var BCOL={main:'var(--accent)',accent:'var(--gold)',black:'#0A0A0A',white:'#FFFFFF'};
  if(b.bw>=1&&b.bw<=4)css+='--bw:'+Math.floor(b.bw)+'px;';
  if(BCOL[b.bMod])css+='--bc-mod:'+BCOL[b.bMod]+';';if(BCOL[b.bMain])css+='--bc-main:'+BCOL[b.bMain]+';';if(BCOL[b.bHead])css+='--bc-head:'+BCOL[b.bHead]+';';
  var el=document.getElementById('brandcss');if(!el){el=document.createElement('style');el.id='brandcss';document.head.appendChild(el)}
  el.textContent=css?':root{'+css+'}':'';
  var mo=document.getElementById('orgMotto');if(mo){mo.textContent=b.motto||'';mo.hidden=!b.motto}
  var lg=document.getElementById('orgLogo');if(lg){if(b.logo){lg.src=b.logo;lg.hidden=false}else{lg.removeAttribute('src');lg.hidden=true}}
}
window.stkApplyBrand=function(){try{applyBrand()}catch(e){}};
function hexRgb(h,d){var m=/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h||'');return m?[parseInt(m[1],16),parseInt(m[2],16),parseInt(m[3],16)]:d}
function pdfCol(){var b=curBrand();return {a:hexRgb(b.accent,[11,42,91]),g:hexRgb(b.gold,[184,134,11])}}
/* draw the logo into a jsPDF page; anchor l (x is left edge), c (x is centre) or r (x is right edge); returns [width,height] used */
function pdfLogo(doc,x,y,maxW,maxH,anchor){
  var b=curBrand();if(!b.logo)return [0,0];
  var r=b.logoRatio||1,w=Math.min(maxW,maxH*r),h=w/r,x0=anchor==='c'?x-w/2:anchor==='r'?x-w:x;
  try{doc.addImage(b.logo,/^data:image\/png/.test(b.logo)?'PNG':'JPEG',x0,y,w,h)}catch(e){return [0,0]}
  return [w,h];
}
var ORBIT='<span class="orbit" aria-hidden="true"><i><img src="/platform/dev-icon-32.png" alt=""></i></span>';
function logoTag(cls){var b=curBrand();return b.logo?'<img class="orglogo '+(cls||'')+'" src="'+b.logo+'" alt="">':''}
/* read a picture the person chose, shrink it and return a small PNG or JPEG as text */
function logoFromFile(file){
  return new Promise(function(res,rej){
    if(!file){rej(new Error('Choose a picture file.'));return}
    if(!/^image\//.test(file.type)){rej(new Error('That is not a picture. Use PNG, JPG, WebP or SVG.'));return}
    if(file.size>6e6){rej(new Error('That picture is too large. Choose one under 6 MB.'));return}
    var fr=new FileReader();fr.onerror=function(){rej(new Error('Could not read that file.'))};
    fr.onload=function(){
      var im=new Image();im.onerror=function(){rej(new Error('Could not open that picture.'))};
      im.onload=function(){
        var w=im.naturalWidth||im.width||0,h=im.naturalHeight||im.height||0;if(!w||!h){w=300;h=300}
        var svg=file.type==='image/svg+xml',sizes=[360,280,200,140,100];
        for(var i=0;i<sizes.length;i++){
          var sc=svg?sizes[i]/Math.max(w,h):Math.min(1,sizes[i]/Math.max(w,h)),cw=Math.max(1,Math.round(w*sc)),ch=Math.max(1,Math.round(h*sc));
          var c=document.createElement('canvas');c.width=cw;c.height=ch;var x=c.getContext('2d');x.drawImage(im,0,0,cw,ch);
          var out=c.toDataURL('image/png');
          if(out.length>110000){x.globalCompositeOperation='destination-over';x.fillStyle='#fff';x.fillRect(0,0,cw,ch);out=c.toDataURL('image/jpeg',.82)}
          if(out.length<=110000){res({data:out,ratio:cw/ch});return}
        }
        rej(new Error('That picture is too detailed. Try a simpler or smaller logo.'));
      };
      im.src=fr.result;
    };
    fr.readAsDataURL(file);
  });
}

/* ================= state ================= */
var S={wf:{cfg:null,mem:{},occ:{},con:{},ext:{}},resets:[],cfg:mergeCfg(null),dev:null,depts:{},staff:{},pay:{},auth:{},leaves:{},att:{},runs:{},audit:{},ready:{}};
var SRV=!!window.STK_SERVER;
var db=null,uCap=null,dlCap=null,busy=false,sess=null,lastAct=Date.now();
var ui={view:'clock',mon:monthOf(todayS()),date:todayS(),q:'',dept:'',tab:{},fix:null,fixMsg:'Checking location…',brk:'Lunch',loginMode:'kiosk',loginErr:'',lock:{n:0,until:0},rep:'daily',repMon:monthOf(todayS()),repDate:todayS(),repFrom:addD(todayS(),-30),repTo:todayS(),repSt:'',auFrom:addD(todayS(),-7),auTo:todayS(),auQ:'',lvYear:todayS().slice(0,4)};
var lvIdx=null;
var curEmp=function(){return sess&&!sess.dev?S.staff[sess.id]||null:null};
function level(){if(!sess)return 0;if(sess.dev)return 4;var e=curEmp();if(!e)return 0;return (e.role==='admin'||e.role==='hr')?3:e.role==='supervisor'?2:1}
var RIGHTS=[['biz','Projects and household: owner / finance','Start projects, record everything, move money between projects, transfer ownership, reverse entries, run all reports.'],['bizm','Project operator','Record for the projects their household member owns or manages.'],['bizv','Projects and household: view only','See projects, entries and reports.'],['hotelwt','Waiter / sales attendant','Open bills and post orders to the selling points; see only own bills.'],['hotelcs','Cashier','Open a shift, see all waiters’ bills, receipt payments, customer account payments, own sales.'],['hotelcx','Cashier supervisor extras','With Cashier: merge, split and transfer bills; cancel started items; centre reports.'],['hotelsp','Selling point staff (kitchen, bar…)','See and prepare orders sent to the selling points they are assigned to.'],['hotel','Hotel manager','Set up room types, rooms, rates and the price list; change rates; remove charges; reverse payments and refund; take rooms out of service; run hotel reports.'],['hotelfd','Front desk / reception','Make and confirm bookings, check guests in and out, add charges, take payments, update housekeeping.'],['rental','Property manager','Set up blocks, units and rates; approve applications; create agreements; bill rent and utilities; add penalties; reverse payments; settle exits; run rental reports.'],['rentalcl','Rental clerk / caretaker','Register tenants and applications, record payments, enter meter readings, send notices, view tenants and units.'],['fuel','Station manager','Set up pumps, tanks and prices; receive fuel; record dips; manage credit customers; close any shift; run station reports.'],['fuelatt','Pump attendant','Open a shift with meter readings, record credit sales and close your own shift with the cash-up.'],['market','Shop manager','Manage products, prices, stock, suppliers, promotions and setup; refund and void sales; close shifts; run shop reports.'],['marketcash','Shop cashier','Open a shift, sell at the till, take customer payments and close your own shift.'],['chama','Chama treasurer','Register members, receive contributions and loan repayments, run monthly interest and penalties, disburse loans, record payouts and expenses.'],['tbleader','Table banking leader','Run the table banking groups you are named leader of: meetings, shares, loans, kitty and share-out.'],['saccomgr','SACCO manager','Approve share refunds, share transfers and large withdrawals sent by the officer, approve dividends, pay tax over, close a period.'],['chamateller','Chama teller','Open a till, take cash deposits and repayments, pay cash withdrawals, count the till at the close.'],['chamacom','Chama loans committee','Assess loan applications, add guarantors and securities, approve or decline loans.'],['levies','Levies officer','Set class levies, receive handovers from collectors, waive and reverse payments.'],['levcol','Levy collector','Collect levy money for the classes the levies officer gives you and hand it over to the bursar.'],['admissions','Admissions officer','Admit students, keep student files, promote, transfer and exit students, and issue letters and certificates.'],['employees','Manage employees and departments','Add and edit people and departments. Cannot change roles, rights or passwords.'],['attendance','See and correct everyone\u2019s attendance',''],['leave','See and decide all leave','Any department'],['payroll','Payroll and payslips',''],['reports','Reports','Payroll reports also need the payroll right'],['audit','Audit log',''],['welfare','Welfare officer','Runs the welfare scheme like the treasurer'],['school','Academic head','Sets up classes, subjects, students and the timetable and sees every teacher\u2019s work'],['patrol','Security supervisor','Manages patrol points, the patrol team and incidents, and opens patrol reports'],['sms','Messaging (SMS)','Sends bulk SMS to parents, staff and other lists'],['discipline','Discipline and guidance','Records discipline, welfare and counselling notes on students'],['health','School nurse (sick bay)','Records sick-bay visits and keeps students\u2019 health profiles'],['fees','Bursar (school fees)','Sets fee structures, receives payments, issues receipts and opens fee reports'],['stores','Storekeeper (stores and inventory)','Keeps items and suppliers, receives deliveries including fees paid in kind, issues stock and records supplier payments'],['tickets','Ticket sales','Sells tickets and packages, receives cash, sees sales, prints receipts and vouchers'],['tixfin','Ticket payment approval','Approves M-Pesa, bank, cheque and card payments, voids receipts, issues gift vouchers (accountant)'],['tixgate','Gate scanner','Scans entry vouchers at the gate and checks receipts'],['elections','Elections officer','Sets up elections, enters and vets nominations, opens and closes voting, counts and announces results'],['accounts','Accountant (accounts and finance)','Keeps the books: vouchers, petty cash, banking and reconciliation, and opens the financial statements'],['procure','Procurement officer','Raises purchase orders and keeps suppliers. Approving orders and requisitions needs an administrator or manager.'],['assets','Assets officer','Keeps the assets register: registers, moves, maintains and reports on fixed assets']];
var RIGHT_MOD={biz:'biz',bizm:'biz',bizv:'biz',hotelwt:'hotel',hotelcs:'hotel',hotelcx:'hotel',hotelsp:'hotel',hotel:'hotel',hotelfd:'hotel',rental:'rental',rentalcl:'rental',fuel:'fuel',fuelatt:'fuel',market:'market',marketcash:'market',chama:'chama',chamacom:'chama',chamateller:'chama',saccomgr:'chama',tbleader:'chama',levies:'levies',levcol:'levies',admissions:'admissions',payroll:'payroll',leave:'leave',attendance:'attendance',reports:'reports',audit:'audit',welfare:'welfare',sms:'sms',discipline:'discipline',health:'health',fees:'fees',school:'school',patrol:'patrol',stores:'stores',accounts:'accounts',procure:'procure',assets:'assets',elections:'elections',tickets:'tickets',tixfin:'tickets',tixgate:'tickets'};
function hasRight(r){if(!sess)return false;if(sess.dev||level()>=3)return true;var e=curEmp();return !!(e&&(e.rights||[]).indexOf(r)>-1)}
function anyRight(){var e=curEmp();return !!(e&&(e.rights||[]).some(function(r){return ['employees','attendance','leave','payroll','reports'].indexOf(r)>-1}))}
var VRIGHT={employees:'employees',departments:'employees',payroll:'payroll',reports:'reports',audit:'audit',approvals:'leave'};
var actor=function(){return sess?(sess.dev?'Developer':(curEmp()||{name:'Unknown'}).name):'System'};
var deptName=function(id){return (S.depts[id]||{}).name||'No department'};
function staffList(all){return Object.keys(S.staff).map(function(k){return S.staff[k]}).filter(function(s){return all||s.active!==false}).sort(function(a,b){return String(a.name).localeCompare(String(b.name))})}
function scopeStaff(all){
  var l=level(),me=curEmp(),list=staffList(all);
  if(l>=3||anyRight())return list;
  if(l===2&&me)return list.filter(function(s){return s.deptId===me.deptId||s.id===me.id});
  return me?[me]:[];
}
function filtered(all){var q=ui.q.trim().toLowerCase();return scopeStaff(all).filter(function(s){return (!ui.dept||s.deptId===ui.dept)&&(!q||(s.name+' '+(s.code||'')+' '+(s.title||'')).toLowerCase().indexOf(q)>-1)})}
var inScope=function(id){return scopeStaff(true).some(function(s){return s.id===id})};

/* ================= attendance engine ================= */
var DAYMS=86400000;
/*@@WSCHED@@*/
S.wsch=null;
function tzOff(){return -new Date().getTimezoneOffset()}
S.ros={};var rosSubs={};
function dsOfMs(ms){return new Date(ms+tzOff()*60000).toISOString().slice(0,10)}
function loadRoster(wk){if(!db||rosSubs[wk])return;S.ros[wk]=S.ros[wk]||{};rosSubs[wk]=db.collection('roster').where('week','==',wk).onSnapshot(function(q){var o={};q.docs.forEach(function(d){var x=d.data();o[x.dept]=x});S.ros[wk]=o;sched()},function(){})}
function rosId(st,ds){if(!st||!st.deptId||!ds)return '';var wk=wsMonday(ds),d=(S.ros[wk]||{})[st.deptId],r=d&&d.rows&&d.rows[st.id];return r?(r[wsDow(ds)]||''):''}
function patFor(st,ds){return wsPattern(S.wsch,st,st&&S.depts[st.deptId],rosId(st,ds||todayS()))}
function cfgFor(s,ds){var st=s&&S.staff[s.id||s]||s;return wsEff(S.cfg,patFor(st,ds))}
function reqWork(s,ds){return wsReq(cfgFor(s,ds))}
function attDoc(m,id){return (S.att[m]||{})[id]}
function rec(id,ds){var d=attDoc(ds.slice(0,7),id);return (d&&d.days&&d.days[ds.slice(8)])||null}
function brk(r,now){var t=0;(r.b||[]).forEach(function(x){var e=x.e||r.o||now;t+=Math.max(0,e-x.s)});return Math.round(t/60000)}
function endOf(r,now){return r.o||((now-r.i>20*3600000)?r.i:now)}
function workedMin(r,now){return Math.max(0,Math.round((endOf(r,now)-r.i)/60000)-brk(r,now))}
function projOut(r,now,s){return wsProj(cfgFor(s||null,dsOfMs(r.i)),r.i,brk(r,now),tzOff())}
function schedLine(e){var c=cfgFor(e),p=patFor(S.staff[e.id]||e);
  if(c.mode==='open')return 'Your schedule ('+esc(p.name)+') has no fixed hours: clock in and out whenever you work.';
  if(c.mode==='timed')return 'Your schedule is '+esc(p.name)+': '+esc(p.start)+' to '+esc(p.end)+', with up to '+c.breakAllow+' minutes of breaks.';
  return 'Your clock-out time is projected for '+fmtDur(Math.round(c.workHours*60))+' later, including up to '+c.breakAllow+' minutes of breaks.'}
function projTxt(r,now,s){var p=projOut(r,now,s);return p?'<span title="Projected clock-out">~'+hmOf(p)+'</span>':'<span title="No fixed finishing time">Open</span>'}
function openRec(id){
  var now=Date.now(),a=[dstr(now),addD(dstr(now),-1)];
  for(var i=0;i<a.length;i++){var r=rec(id,a[i]);if(r&&r.i&&!r.o&&now-r.i<20*3600000)return {ds:a[i],r:r}}
  return null;
}
function leaveOn(id,ds){
  if(!lvIdx){lvIdx={};Object.keys(S.leaves).forEach(function(k){var l=S.leaves[k];if(l.status==='approved')(lvIdx[l.empId]=lvIdx[l.empId]||[]).push(l)})}
  var a=lvIdx[id]||[];for(var i=0;i<a.length;i++)if(a[i].from<=ds&&ds<=a[i].to)return a[i];return null;
}
function isOffDay(s,ds){return s.offDay!==undefined&&s.offDay!==''&&s.offDay!==null&&Number(s.offDay)===pd(ds).getDay()}
function dayStatus(s,ds){
  var r=rec(s.id,ds),now=Date.now(),t=todayS();
  if(r&&r.i){
    if(r.o)return {k:workedMin(r,now)>=reqWork(s,ds)?'done':'short',r:r};
    if(now-r.i>20*3600000)return {k:'noout',r:r};
    return {k:(r.b||[]).some(function(x){return !x.e})?'break':'working',r:r};
  }
  if(s.start&&ds<s.start)return {k:'na'};
  var lv=leaveOn(s.id,ds);if(lv)return {k:'leave',lv:lv};
  if(isOffDay(s,ds))return {k:'off'};
  if(ds>t)return {k:'future'};
  return {k:ds===t?'notin':'absent'};
}
var PILL={working:['ok','Working'],break:['warn','On break'],done:['ok','Completed'],short:['warn','Short hours'],noout:['bad','No clock-out'],leave:['lv','On leave'],off:['off','Weekly off'],absent:['bad','Absent'],notin:['off','Not in yet'],future:['off','Scheduled'],na:['off','Not started']};
function pill(i){var p=PILL[i.k],t=p[1];if(i.k==='leave')t=ltName(i.lv.type);return '<span class="pill '+p[0]+'"><i></i>'+esc(t)+'</span>'}
function gpsPill(r){
  var g=r&&r.g&&r.g.i;if(!r)return '<span class="pill off">–</span>';
  if(!g||g.na)return '<span class="pill off" title="Location was not captured">No fix</span>';
  if(g.ok===true)return '<span class="pill ok" title="'+esc(g.site)+' · '+g.dist+' m">On site</span>';
  if(g.ok===false)return '<span class="pill bad" title="'+g.dist+' m from '+esc(g.site)+'">Off site</span>';
  return '<span class="pill lv" title="Location captured">Located</span>';
}
function lateMin(r,s){if(!r||!r.i)return 0;return wsLate(cfgFor(s,dsOfMs(r.i)),r.i,tzOff())}
function periodStats(id,m){return periodRange(id,m+'-01',m+'-'+pad(lastDay(m)))}
function periodRange(id,from,to){
  var s=S.staff[id],t=todayS(),now=Date.now(),r={present:0,worked:0,brk:0,leaveP:0,leaveU:0,off:0,absent:0,noout:0,short:0,acc:0,late:0,lateMin:0,lv:{}};
  if(!s)return r;
  for(var ds=from;ds<=to&&ds<=t;ds=addD(ds,1)){
    var i=dayStatus(s,ds);
    if(i.r){r.present++;r.worked+=workedMin(i.r,now);r.brk+=brk(i.r,now);if(i.k==='short')r.short++;if(i.k==='noout')r.noout++;if(isOffDay(s,ds))r.acc++;var lm=lateMin(i.r,s);if(lm){r.late++;r.lateMin+=lm}}
    else if(i.k==='leave'){var paid=(LTM[i.lv.type]||{paid:true}).paid;if(paid)r.leaveP++;else r.leaveU++;r.lv[i.lv.type]=(r.lv[i.lv.type]||0)+1}
    else if(i.k==='off')r.off++;
    else if(i.k==='absent')r.absent++;
  }
  r.unworked=r.absent+r.leaveU;r.paidDays=r.present+r.leaveP;
  return r;
}

/* ================= payroll engine ================= */
function payeTax(taxable,c){var tax=0,prev=0;for(var i=0;i<c.bands.length;i++){var up=c.bands[i][0]||Infinity,rate=c.bands[i][1];if(taxable>prev)tax+=(Math.min(taxable,up)-prev)*rate/100;prev=up;if(taxable<=up)break}return tax}
function computeStat(earned,st,c){
  st=st||{};var o={nssf:0,nssf1:0,nssf2:0,shif:0,ahl:0,taxable:0,tax:0,paye:0};
  if(!(earned>0))return o;
  if(st.nssf!==false){o.nssf1=Math.round(Math.min(earned,c.nssfLEL)*c.nssfRate/100);o.nssf2=Math.round(Math.max(0,Math.min(earned,c.nssfUEL)-c.nssfLEL)*c.nssfRate/100);o.nssf=o.nssf1+o.nssf2}
  if(st.shif!==false)o.shif=Math.max(Math.round(earned*c.shifRate/100),c.shifMin);
  if(st.ahl!==false)o.ahl=Math.round(earned*c.ahlRate/100);
  o.taxable=Math.max(0,earned-o.nssf-o.shif-o.ahl);
  if(st.paye!==false){o.tax=Math.round(payeTax(o.taxable,c));o.paye=Math.max(0,o.tax-c.relief)}
  return o;
}
/* payroll groups: each group is run, finalised and reported separately (e.g. teachers, non-teaching staff, casuals) */
function pgList(){return (S.cfg.pgroups||[]).filter(function(g){return g&&g.id&&g.name})}
function pgOf(id){var g=(S.pay[id]||{}).group||'';return pgList().some(function(x){return x.id===g})?g:''}
function pgName(g){if(!g)return pgList().length?'Main payroll':'';var x=pgList().filter(function(y){return y.id===g})[0];return x?x.name:''}
function runKey(m,g){return g?m+'~'+g:m}
function pgSel(){var g=ui.pg||'';return pgList().some(function(x){return x.id===g})?g:''}
function pgMatch(s){return !pgList().length||pgOf(s.id)===pgSel()}
function pgRepMatch(s){var g=ui.repPg||'*';return !pgList().length||g==='*'||pgOf(s.id)===(g==='_'?'':g)}
function calcPay(s,m,live){
  var g=pgOf(s.id),run=S.runs[runKey(m,g)];
  if(!live&&run&&run.final&&run.lines&&run.lines[s.id])return Object.assign({final:true},run.lines[s.id]);
  if(!live&&g&&!(run&&run.final)){var mr=S.runs[m];if(mr&&mr.final&&mr.lines&&mr.lines[s.id])return Object.assign({final:true},mr.lines[s.id])}   // pay frozen before the groups were set up stays as it was
  var p=S.pay[s.id]||{type:'monthly',basic:0,allow:[]},c=S.cfg,st=periodStats(s.id,m),adj=((run&&run.adj)||{})[s.id]||{};
  var allow=(p.allow||[]).reduce(function(a,x){return a+(+x.a||0)},0);
  var basic=p.type==='daily'?Math.round((+p.basic||0)*st.paidDays):Math.round(+p.basic||0);
  var addl=+adj.addl||0,gross=basic+allow+addl;
  var unwDays=Math.min(st.unworked,c.payDays);
  var unwDed=p.type==='daily'?0:Math.round((basic+allow)/c.payDays*unwDays);
  var earned=Math.max(0,gross-unwDed),t=computeStat(earned,p.st,c.stat);
  var adv=+adj.adv||0,oth=+adj.oth||0,wel=typeof wfDeduct==='function'?wfDeduct(s.id,m):0;
  var net=earned-t.paye-t.nssf-t.shif-t.ahl-adv-oth-wel;
  return {id:s.id,name:s.name,code:s.code||'',deptId:s.deptId||'',title:s.title||'',grp:pgName(g),type:p.type,rate:+p.basic||0,paidDays:st.paidDays,present:st.present,unworked:st.unworked,
    basic:basic,allow:p.allow||[],allowTot:allow,addl:addl,gross:gross,unwDed:unwDed,earned:earned,nssf1:t.nssf1,nssf2:t.nssf2,nssf:t.nssf,shif:t.shif,ahl:t.ahl,
    taxable:t.taxable,tax:t.tax,relief:t.tax?Math.min(t.tax,c.stat.relief):0,paye:t.paye,adv:adv,oth:oth,wel:wel,othNote:adj.note||'',net:net,erNssf:t.nssf,erAhl:t.ahl,nita:c.stat.nita,
    kra:(p.kra||''),nssfNo:(p.nssf||''),shifNo:(p.shif||''),idNo:(p.idNo||''),final:false};
}

/* ================= leave balances ================= */
function leaveUsed(id,type,year){var n=0;Object.keys(S.leaves).forEach(function(k){var l=S.leaves[k];if(l.empId===id&&l.type===type&&l.status==='approved'&&String(l.from).slice(0,4)===year)n+=(+l.days||0)});return n}
function leavePending(id,type,year){var n=0;Object.keys(S.leaves).forEach(function(k){var l=S.leaves[k];if(l.empId===id&&l.type===type&&l.status==='pending'&&String(l.from).slice(0,4)===year)n+=(+l.days||0)});return n}
function accEarned(s,year){var n=0;for(var m=1;m<=12;m++){var mm=year+'-'+pad(m),d=attDoc(mm,s.id);if(!d||!d.days)continue;Object.keys(d.days).forEach(function(dd){if(d.days[dd]&&d.days[dd].i&&isOffDay(s,mm+'-'+dd))n++})}return n}
function accBalance(s,year){return (+s.accOpen||0)+accEarned(s,year)-leaveUsed(s.id,'accoff',year)}
function balanceOf(s,type,year){
  var t=LTM[type],cap=t.cap?(+S.cfg.leave[t.cap]||0):0;
  if(t.acc)return {ent:null,used:leaveUsed(s.id,type,year),pend:leavePending(s.id,type,year),bal:accBalance(s,year)};
  var used=leaveUsed(s.id,type,year),pend=leavePending(s.id,type,year);
  return {ent:cap||null,used:used,pend:pend,bal:cap?cap-used:null};
}

/* ================= persistence ================= */
var clean=function(o){return JSON.parse(JSON.stringify(o))};
/* automatic numbers: staff SSR-001, SSR-002 ... and departments DEP-001 ... (the server issues them; this shows the next one) */
function cleanPfx(p,d){return String(p||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)||d}
function orgPfx(n){var w=String(n||'').split(/[^A-Za-z0-9]+/).filter(Boolean);return cleanPfx(w.length>1?w.map(function(x){return x[0]}).join(''):(w[0]||'').slice(0,3),'STF')}
function numPfx(kind){return kind==='dept'?cleanPfx(S.cfg.deptPrefix,'DEP'):cleanPfx(S.cfg.staffPrefix,orgPfx(S.cfg.org))}
function numMax(kind){var p=numPfx(kind),re=new RegExp('^'+p+'-(\\d+)$','i'),mx=0,src=kind==='dept'?S.depts:S.staff;Object.keys(src).forEach(function(k){var m=re.exec(String(src[k].code||'').trim());if(m)mx=Math.max(mx,parseInt(m[1],10))});return mx}
function numFmt(kind,n){return numPfx(kind)+'-'+String(n).padStart(3,'0')}
function nextNo(kind){return numFmt(kind,numMax(kind)+1)}
async function put(path,data){await db.doc(path).set(clean(data))}
async function merge(path,data){
  try{await db.doc(path).update(clean(data))}
  catch(e){if(e&&e.code==='invalid_argument')await db.doc(path).set(clean(data));else throw e}
}
async function del(path){await db.doc(path).delete()}
async function auditLog(action,detail){
  try{var t=Date.now(),k='t'+t+Math.random().toString(36).slice(2,5),o={};
    o[k]={at:t,by:actor(),a:action,d:detail||''};
    await merge('audit/'+dstr(t),{date:dstr(t),items:o});
  }catch(e){}
}
async function saveDay(empId,ds,r){
  var m=ds.slice(0,7),dd=ds.slice(8),path='attendance/'+m+'_'+empId,s=S.staff[empId];
  if(r===null){
    var cur=attDoc(m,empId);if(!cur)return;
    var nd=clone(cur);delete nd.days[dd];await put(path,nd);return;
  }
  var days={};days[dd]=r;
  await merge(path,{month:m,empId:empId,n:s?s.name:'',days:days});
}
function mapDocs(q){var o={};q.docs.forEach(function(d){var x=Object.assign({},d.data());if(x.id===undefined)x.id=d.id;o[d.id]=x});return o}
var sched=(function(){var raf=0;return function(){if(raf)return;raf=requestAnimationFrame(function(){raf=0;render()})}})();
function subscribeBase(){
  var er=function(n){return function(e){console.warn('db '+n,e&&e.code)}};
  db.doc('settings/main').onSnapshot(function(s){S.cfg=mergeCfg(s.exists?s.data():null);S.ready.cfg=1;applyBrand();sched()},er('cfg'));
  db.doc('settings/wsch').onSnapshot(function(d){S.wsch=d.exists?d.data():null;sched()},function(){});
  db.doc('settings/dev').onSnapshot(function(s){S.dev=s.exists?s.data():null;S.ready.dev=1;sched()},er('dev'));
  db.collection('departments').onSnapshot(function(q){S.depts=mapDocs(q);S.ready.depts=1;sched()},er('depts'));
  db.collection('staff').onSnapshot(function(q){S.staff=mapDocs(q);S.ready.staff=1;sched()},er('staff'));
  db.collection('auth').onSnapshot(function(q){S.auth=mapDocs(q);S.ready.auth=1;sched()},er('auth'));
  if(hasMod('welfare'))db.collection('welfare').onSnapshot(function(q){var m=mapDocs(q),w={cfg:null,mem:{},occ:{},con:{},ext:{}};Object.keys(m).forEach(function(k){var d=m[k];if(d.t==='cfg')w.cfg=d;else if(d.t==='mem')w.mem[d.emp]=d;else if(d.t==='occ')w.occ[k.slice(2)]=d;else if(d.t==='con')w.con[k]=d;else if(d.t==='ext')w.ext[d.id]=d});S.wf=w;S.ready.wf=1;sched()},er('welfare'));
  ptSubscribe();
  scSubscribe();feSubscribe();opsSubscribe();smsSubscribe();stSubscribe();acSubscribe();asSubscribe();vtSubscribe();txSubscribe();adSubscribe();
  if(hasMod('leave'))db.collection('leaves').where('to','>=',addD(todayS(),-400)).onSnapshot(function(q){S.leaves=mapDocs(q);lvIdx=null;S.ready.leaves=1;sched()},er('leaves'));else{S.ready.leaves=1}
}
var monSubs={},adminSub=false;
function loadMonth(m){
  if(!db||monSubs[m])return;S.att[m]=S.att[m]||{};
  (function(){var a=m+'-01';for(var d=wsMonday(a);d<=m+'-31'&&d<=addD(todayS(),14);d=addD(d,7))loadRoster(d)})();
  monSubs[m]=db.collection('attendance').where('month','==',m).onSnapshot(function(q){var o={};q.docs.forEach(function(d){var x=d.data();o[x.empId]=x});S.att[m]=o;sched()},function(){});
}
function loadRange(from,to){for(var m=from.slice(0,7);m<=to.slice(0,7)&&m<=monthOf(todayS());m=monthOf(addD(m+'-01',32)))loadMonth(m)}
function loadYear(y){for(var i=1;i<=12;i++){var m=y+'-'+pad(i);if(m<=monthOf(todayS()))loadMonth(m)}}
function subscribeAdmin(){
  if(adminSub||!db)return;adminSub=true;
  if(level()>=3)db.doc('settings/resets').onSnapshot(function(d){S.resets=d.exists?(d.data().list||[]):[];sched()},function(){});
  if(hasMod('payroll')){db.collection('payroll').onSnapshot(function(q){S.pay=mapDocs(q);sched()},function(){});
  db.collection('runs').onSnapshot(function(q){S.runs=mapDocs(q);sched()},function(){})}
  if(hasMod('station')){db.collection('stations').onSnapshot(function(q){S.stations=mapDocs(q);sched()},function(){});
  db.collection('kiosk').onSnapshot(function(q){var o=mapDocs(q);delete o._secret;S.kioskDocs=o;sched()},function(){});
  db.collection('photos').orderBy('at','desc').limit(24).onSnapshot(function(q){S.photos=mapDocs(q);sched()},function(){})}
}
var auSub=null,auKey='';
function loadAudit(){
  var key=ui.auFrom+'|'+ui.auTo;if(!db||auKey===key)return;auKey=key;if(auSub)auSub();
  auSub=db.collection('audit').where('date','>=',ui.auFrom).where('date','<=',ui.auTo).limit(400).onSnapshot(function(q){S.audit=mapDocs(q);sched()},function(){});
}

/* ================= passwords & session ================= */
function hex(buf){return Array.prototype.map.call(new Uint8Array(buf),function(b){return pad(b.toString(16)).slice(-2)}).join('')}
function rndHex(n){var a=new Uint8Array(n);(window.crypto||{getRandomValues:function(x){for(var i=0;i<x.length;i++)x[i]=Math.floor(Math.random()*256)}}).getRandomValues(a);return hex(a)}
async function hashPw(pw,salt){
  try{var enc=new TextEncoder(),k=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveBits']);
    var bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:60000,hash:'SHA-256'},k,256);return 'p1:'+hex(bits)}
  catch(e){var h=2166136261,s=salt+pw;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return 'f1:'+(h>>>0).toString(36)}
}
async function makeCred(pw){var salt=rndHex(12);return {salt:salt,hash:await hashPw(pw,salt)}}
async function checkCred(c,pw){return !!(c&&c.hash&&c.salt&&(await hashPw(pw,c.salt))===c.hash)}
function tempPw(){var a='abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789',s='';var r=new Uint8Array(9);crypto.getRandomValues(r);for(var i=0;i<9;i++)s+=a[r[i]%a.length];return s}
function saveSess(){try{sessionStorage.setItem('stk.sess'+(window.STK_TENANT||''),JSON.stringify(sess?Object.assign({t:Date.now()},sess):null))}catch(e){}}
function loadSess(){try{var j=JSON.parse(sessionStorage.getItem('stk.sess'+(window.STK_TENANT||''))||'null');if(j&&Date.now()-j.t<S.cfg.idleMin*60000&&(j.dev||S.staff[j.id])){if(SRV){var me=window.__stkMe;if(!me||(j.dev?!me.dev:me.id!==j.id))return null}delete j.t;return j}}catch(e){}return null}

/* ================= GPS ================= */
function getFix(){
  return new Promise(function(res){
    if(!navigator.geolocation){res(null);return}
    var done=false,t=setTimeout(function(){if(!done){done=true;res(null)}},8000);
    try{navigator.geolocation.getCurrentPosition(function(p){if(done)return;done=true;clearTimeout(t);res({lat:p.coords.latitude,lng:p.coords.longitude,acc:Math.round(p.coords.accuracy||0)})},function(){if(done)return;done=true;clearTimeout(t);res(null)},{enableHighAccuracy:true,timeout:7000,maximumAge:0})}catch(e){clearTimeout(t);res(null)}
  });
}
function haversine(a,b){var R=6371000,r=function(x){return x*Math.PI/180},dLat=r(b.lat-a.lat),dLng=r(b.lng-a.lng),h=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dLng/2)*Math.sin(dLng/2);return Math.round(2*R*Math.asin(Math.sqrt(h)))}
function siteCheck(fix){
  var sites=S.cfg.sites||[];if(!fix||!sites.length)return {ok:null,site:'',dist:0};
  var best=null;sites.forEach(function(s){var d=haversine(fix,s);if(!best||d<best.d)best={d:d,s:s}});
  return {ok:best.d<=(+best.s.radius||100)+Math.min(fix.acc||0,50),site:best.s.name,dist:best.d};
}
async function refreshFix(){
  var f=await getFix();ui.fix=f;
  if(!f)ui.fixMsg=S.cfg.requireGps?'Location is required but not available on this device':'Location not available'+(SRV?'. Allow location access in your browser to record where you clock.':' in this view');
  else{var c=siteCheck(f);ui.fixMsg=c.ok===true?'On site: '+c.site+' ('+c.dist+' m)':c.ok===false?'Off site: '+c.dist+' m from '+c.site:'Location found (±'+f.acc+' m)';ui.fixOk=c.ok}
  var el=$('#gpsLine');if(el){el.className='gps '+(f?(ui.fixOk===false?'bad':'ok'):'');el.querySelector('span').textContent=ui.fixMsg}
}
async function punch(kind,extra){
  if(busy)return;busy=true;
  try{
    var e=curEmp();if(!e)throw {message:'Sign in as an employee to clock.'};
    var now=Date.now(),fix=await getFix(),chk=siteCheck(fix);
    if(S.cfg.requireGps&&(!fix||chk.ok===false)){toast(!fix?'Clocking needs your location, which is not available on this device or view.':'You are '+chk.dist+' m from '+chk.site+'. Move closer to clock in.');busy=false;return}
    var gps=fix?{lat:+fix.lat.toFixed(6),lng:+fix.lng.toFixed(6),acc:fix.acc,ok:chk.ok,site:chk.site,dist:chk.dist}:{na:1};
    var o=openRec(e.id),ds=dstr(now);
    if(kind==='in'){
      var td=rec(e.id,ds);
      if(o){toast('You are already clocked in.');busy=false;return}
      if(td&&td.o){toast('You already clocked out today. Ask HR to correct it if this was a mistake.');busy=false;return}
      await saveDay(e.id,ds,{i:now,o:0,b:[],src:'clock',g:{i:gps}});
      await auditLog('Clock in',e.name+' at '+hmOf(now)+(fix?'':' (no location)'));
      toast('Clocked in at '+hmOf(now)+'. '+(function(){var p=wsProj(cfgFor(e,todayS()),now,0,tzOff());return p?'Projected clock-out '+hmOf(p)+'.':'No fixed finishing time.'})());
    }else{
      if(!o){toast('You are not clocked in.');busy=false;return}
      var r=o.r,b=clone(r.b||[]);
      if(kind==='bstart'){
        if(b.some(function(x){return !x.e})){toast('You are already on a break.');busy=false;return}
        var nb={k:extra||'Lunch',s:now,e:0,gs:gps},why='';
        if(nb.k==='Other'){var wh=String(ui.brkW||'').replace(/[<>]/g,'').trim().slice(0,80);
          if(wh.length<2){toast('Type where you are going.');busy=false;return}
          if(ui.brkP!=='official'&&ui.brkP!=='personal'){toast('Choose official duty or personal.');busy=false;return}
          nb.w=wh;nb.p=ui.brkP;why=' ('+(nb.p==='official'?'official duty':'personal')+': '+wh+')'}
        b.push(nb);
        await saveDay(e.id,o.ds,{b:b});toast(nb.k+' break started at '+hmOf(now)+why);
        await auditLog('Break out',e.name+' · '+nb.k+why+' at '+hmOf(now));ui.brkW='';ui.brkP='';
      }else if(kind==='bend'){
        var ob=b.filter(function(x){return !x.e})[0];if(!ob){toast('You are not on a break.');busy=false;return}
        ob.e=now;ob.ge=gps;await saveDay(e.id,o.ds,{b:b});toast('Back from break at '+hmOf(now)+' ('+fmtDur((now-ob.s)/60000)+')');
        await auditLog('Break in',e.name+' · '+ob.k+' '+fmtDur((now-ob.s)/60000));
      }else if(kind==='out'){
        b.forEach(function(x){if(!x.e){x.e=now;x.ge=gps}});
        var g=Object.assign({},r.g||{});g.o=gps;
        var patch={o:now,b:b,g:g};if(extra)patch.note=extra;
        await saveDay(e.id,o.ds,patch);
        var w=workedMin(Object.assign({},r,{o:now,b:b}),now);
        toast('Clocked out at '+hmOf(now)+'. Worked '+fmtDur(w)+'.');
        await auditLog('Clock out',e.name+' at '+hmOf(now)+' · worked '+fmtDur(w));
      }else if(kind==='undo'){
        var td2=rec(e.id,ds);if(!td2||!td2.o||now-td2.o>10*60000){toast('Undo is only available for 10 minutes after clocking out.');busy=false;return}
        await saveDay(e.id,ds,{o:0});toast('Clock-out undone. You are clocked in again.');
        await auditLog('Undo clock out',e.name);
      }
    }
  }catch(x){fail(x)}
  busy=false;sched();
}

/* ================= ui plumbing ================= */
function toast(m){var t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(function(){t.hidden=true},4200)}
function fail(e){var c=e&&e.code;if(c==='invalid_argument'&&SRV&&e.message&&e.message!=='Document does not exist'&&e.message!=='Bad document path'){toast(e.message);return}if(c==='clock_skew'){toast('The date or time on this device is more than 5 minutes wrong. Correct it in your phone settings and try again.');return}toast(c==='permission_denied'?'Your role does not allow this change.':c==='unauthenticated'?'Your sign-in has expired. Sign in again.':c==='invalid_argument'&&SRV?'That record no longer exists.':c==='invalid_argument'?'You do not have permission to change this. Editor access to the page is needed for HR changes.':c==='quota_exceeded'?'The data store is full.':'Could not save: '+((e&&e.message)||'unknown error'))}
var modalSubmit=null;
function openModal(title,body,submit,o){
  o=o||{};
  $('#modal').innerHTML='<div class="scrim" data-act="closeModal"></div><form class="dlg'+(o.wide?' wide':'')+'" id="dlgForm" autocomplete="off" role="dialog" aria-modal="true" aria-label="'+esc(title)+'"><header><h2>'+esc(title)+'</h2><button type="button" class="x" data-act="closeModal" aria-label="Close">&times;</button></header><div class="dlgbody">'+body+'</div><footer>'+(o.extra||'')+'<button type="button" class="btn" data-act="closeModal">'+(submit?'Cancel':'Close')+'</button>'+(submit?'<button class="btn '+(o.danger?'warn':'primary')+'" type="submit">'+esc(o.ok||'Save')+'</button>':'')+'</footer></form>';
  $('#modal').hidden=false;modalSubmit=submit;
  var f=$('#dlgForm input:not([type=hidden]):not([type=checkbox]),#dlgForm select,#dlgForm textarea');if(f&&!o.nofocus)f.focus();
}
function closeModal(){if(window.stkModalClosed)try{window.stkModalClosed()}catch(e){}$('#modal').hidden=true;$('#modal').innerHTML='';modalSubmit=null}
function head(t,sub,act){return '<div class="head"><div><h1>'+esc(t)+'</h1>'+(sub?'<p>'+sub+'</p>':'')+'</div><div class="actions">'+(act||'')+'</div></div>'}
function tbl(h,rows,cls){return '<div class="tw"><table'+(cls?' class="'+cls+'"':'')+'><thead><tr>'+h.map(function(x){return '<th'+(x[0]==='#'?' class="num"':'')+'>'+esc(x.replace(/^#/,''))+'</th>'}).join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>'}
function who(s){return '<div class="who"><span class="av">'+esc(ini(s.name))+'</span><div>'+esc(s.name)+'<small>'+esc(s.title||'')+(s.code?(s.title?' · ':'')+esc(s.code):'')+'</small></div></div>'}
function deptSel(sel,id){return '<select id="'+(id||'dept')+'" data-bind="dept" aria-label="Department"><option value="">All departments</option>'+opts(Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}),sel,function(x){return x.id},function(x){return x.name})+'</select>'}
function filterBar(){return '<input id="q" data-bind="q" type="search" placeholder="Search name, code or title" value="'+esc(ui.q)+'">'+(level()>=2||anyRight()?deptSel(ui.dept):'')}
function denied(){return '<div class="card empty"><h2>Not available</h2><p>Your account does not have access to this module.</p></div>'}
var DEVLINE='Developed by: ettylinks.dev@gmail.com | Contact: +254786317916 / +254726960303';
function COPYLINE(){return '© '+new Date().getFullYear()+' '+((S&&S.cfg&&S.cfg.org)||'')+'. All rights reserved.'}
function csv(rows){rows=rows.concat([[],[COPYLINE()],[DEVLINE]]);return '﻿'+rows.map(function(r){return r.map(function(v){v=String(v==null?'':v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}).join(',')}).join('\r\n')}
async function download(name,data){
  try{if(dlCap===null)dlCap=await window.claude.use('downloads')}catch(e){dlCap=false}
  if(dlCap){try{await dlCap.save({filename:name,data:data});return true}catch(e){if(e&&e.code==='declined')return false}}
  if(typeof data==='string'){openModal('Copy '+name,'<p class="sub">Downloads are not available in this view. Copy the text below into a file instead.</p><textarea readonly rows="10">'+esc(data)+'</textarea>',null)}
  else toast('Downloads are not available in this view.');
  return false;
}
async function writeAll(items,onProg){
  items=items.filter(function(it){return colOn(String(it[0]).split('/')[0])});
  if(SRV&&db.batchSet){for(var c=0;c<items.length;c+=40){await db.batchSet(items.slice(c,c+40).map(function(it){return [it[0],clean(it[1])]}));if(onProg)onProg(Math.min(c+40,items.length),items.length)}return}
  var i=0,done=0,n=items.length;
  async function w(){while(i<n){var it=items[i++];for(var tr=0;tr<4;tr++){try{await db.doc(it[0]).set(clean(it[1]));break}catch(e){if(e&&e.code==='resource_exhausted'&&tr<3){await sleep(900*(tr+1));continue}throw e}}done++;if(onProg&&(done%10===0||done===n))onProg(done,n)}}
  var ws=[];for(var k=0;k<5;k++)ws.push(w());await Promise.all(ws);
}
