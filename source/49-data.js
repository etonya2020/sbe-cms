/* ================= Data centre: import and export ================= */
/*@@DCALC@@*/
var DC={plan:null,busy:false};
function dcCan(ds){
  if(ds==='students'||ds==='pcontacts'||ds==='classes')return hasMod('school');
  if(ds==='balances'||ds==='feeentries')return hasMod('fees')&&hasMod('school')&&hasRight('fees');
  if(ds==='pay')return hasMod('payroll')&&hasRight('payroll');
  return true;
}
var DC_SETS=[
  ['staff','Staff (workers) list','Employees with their department, job title, role, start date, mobile number and, if you may see pay, their pay details.','im ex'],
  ['depts','Departments','Department names and heads.','im ex'],
  ['econtacts','Staff contacts','Only phone numbers of staff already on the register. Use it to feed or correct mobile numbers quickly.','im ex'],
  ['students','Students list','Admission number, name, class, gender, day or boarding, parent or guardian, phone and other details.','im ex'],
  ['pcontacts','Parent and guardian contacts','Only the guardian name and phone of students already on the register. Ready for bulk SMS.','im ex'],
  ['balances','Previous fee balances (opening balances)','What each student owed, or has in credit, before you began using the system. Becomes a Brought forward entry.','im ex'],
  ['classes','Classes','Class names, levels and class teachers.','ex'],
  ['feeentries','Fee entries (receipts, waivers, charges)','Every fee entry of the year, with receipt numbers.','ex']
];
function dcSets(mode){return DC_SETS.filter(function(d){return d[3].indexOf(mode)>-1&&dcCan(d[0])})}
/* the column definitions drive the template, the import and the export, so an exported file can be imported back */
function dcSpec(ds){
  var A=function(k,l,req,ex,h){return {k:k,l:l,req:!!req,ex:ex||'',h:h||[]}};
  if(ds==='staff'){var s=[A('name','Full name',1,'Jane Wanjiru Kamau',['employee','employeename','staffname']),A('username','Username',0,'jane.kamau',['login','user']),A('code','Staff number',0,'',['staffno','staffnumber','empno','employeeno']),A('dept','Department',0,'Housekeeping',['departmentname']),A('title','Job title',0,'Housekeeper',['position','jobtitle','designation']),A('role','Role',0,'Employee',['accesslevel']),A('start','Start date',0,'2024-02-01',['datejoined','dateofemployment','joined']),A('mobile','Mobile',0,'0712345678',['mobilenumber','cell','sms','phonenumber'])];
    if(dcCan('pay'))s=s.concat([A('ptype','Pay type',0,'monthly',['paytype']),A('basic','Basic pay',0,'25000',['basic','salary','basicsalary','rate']),A('idno','National ID number',0,'',['idnumber','nationalid','id']),A('kra','KRA PIN',0,'',['krapin','pin']),A('nssf','NSSF number',0,'',['nssfno']),A('shif','SHA number',0,'',['shifnumber','shanumber','sha','shif'])]);
    return s.concat([A('active','Status',0,'Active',['active'])])}
  if(ds==='depts')return [A('name','Department',1,'Housekeeping',['departmentname','name']),A('head','Head',0,'jane.kamau',['departmenthead','headusername','hod'])];
  if(ds==='econtacts')return [A('key','Staff number or username',1,'SSR-001',['staffnumber','staffno','username','code','empno']),A('name','Name',0,'Jane Kamau',['fullname']),A('mobile','Mobile',0,'0712345678',['mobilenumber','phone','cell'])];
  if(ds==='students')return [A('adm','Admission number',0,'ADM-0001',['admno','admissionno','adm','admission']),A('name','Name',1,'Amina Otieno',['studentname','fullname','pupil']),A('cls','Class',1,'Grade 4 East',['classname','stream','form','grade']),A('gender','Gender',0,'Female',['sex']),A('boarding','Day or boarding',0,'day',['boarding','dayboarding','boarder']),A('guardian','Parent or guardian',0,'Mary Otieno',['guardian','parent','parentname','guardianname']),A('phone','Phone',0,'0712000000',['guardianphone','parentphone','mobile','contact','phonenumber']),A('yr','Year of admission',0,String(new Date().getFullYear()),['yearadmitted','admitted','year']),A('dob','Date of birth',0,'2015-03-21',['dateofbirth','birthdate']),A('upi','UPI or NEMIS number',0,'',['upi','nemis','nemisnumber']),A('active','Status',0,'Active',['active'])];
  if(ds==='pcontacts')return [A('adm','Admission number',1,'ADM-0001',['admno','admissionno','adm']),A('name','Student',0,'Amina Otieno',['studentname','name']),A('guardian','Parent or guardian',0,'Mary Otieno',['guardian','parent','parentname']),A('phone','Phone',0,'0712000000',['guardianphone','parentphone','mobile','contact'])];
  if(ds==='balances')return [A('adm','Admission number',1,'ADM-0001',['admno','admissionno','adm']),A('name','Student',0,'Amina Otieno',['studentname','name']),A('bal','Balance owed',1,'12500',['balance','amount','arrears','balancebf','owed','previousbalance']),A('note','Note',0,'Balance at 31 Dec',['description','remarks','narration'])];
  return [];
}
/* ---------- export rows ---------- */
function dcDeptName(id){return S.depts[id]?S.depts[id].name:''}
function dcRows(ds){
  var cur=S.cfg.currency||'';
  if(ds==='staff')return staffList(true).map(function(s){var p=S.pay[s.id]||{};return {name:s.name,username:s.username||'',code:s.code||'',dept:dcDeptName(s.deptId),title:s.title||'',role:ROLES[s.role]||'Employee',start:s.start||'',mobile:s.mobile||'',ptype:p.type||'',basic:p.basic||'',idno:p.idNo||'',kra:p.kra||'',nssf:p.nssf||'',shif:p.shif||'',active:s.active===false?'Inactive':'Active'}});
  if(ds==='depts')return Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}).map(function(d){var h=S.staff[d.head];return {name:d.name,head:h?(h.username||h.name):''}});
  if(ds==='econtacts')return staffList(true).map(function(s){return {key:s.code||s.username||'',name:s.name,mobile:s.mobile||''}});
  if(ds==='students')return scStudents('',true).map(function(s){return {adm:s.adm||'',name:s.name,cls:scName(S.sc.cl,s.cls),gender:s.gender||'',boarding:s.boarding===true?'boarding':'day',guardian:s.guardian||'',phone:s.phone||'',yr:s.yr||'',dob:s.dob||'',upi:s.upi||'',active:s.active===false?'Inactive':'Active'}});
  if(ds==='pcontacts')return scStudents('',true).map(function(s){return {adm:s.adm||'',name:s.name,guardian:s.guardian||'',phone:s.phone||''}});
  if(ds==='balances')return feRows(feYear()+'-12-31').map(function(x){return {adm:x.s.adm||'',name:x.s.name,bal:x.m.balance,note:''}});
  return [];
}
function dcTable(ds){
  if(ds==='classes')return {cols:['Class','Level','Class teacher','Students'],rows:Object.keys(S.sc.cl).map(function(k){return S.sc.cl[k]}).sort(function(a,b){return String(a.name).localeCompare(String(b.name),undefined,{numeric:true})}).map(function(c){return [c.name,c.level||'',scName(S.staff,c.teacher),scStudents(c.id,true).length]})};
  if(ds==='feeentries'){var TN={pay:'Payment',waiver:'Waiver',charge:'Charge',refund:'Refund',bf:'Brought forward',bfc:'Credit brought forward'};return {cols:['Date','Receipt number','Admission number','Student','Type','Paid by','Reference','Amount','Note','Status'],rows:feEntries().sort(function(a,b){return String(a.date).localeCompare(String(b.date))||(a.n||0)-(b.n||0)}).map(function(e){var s=S.pu.st[e.stu]||{};return [e.date,e.no||'',s.adm||'',s.name||'',TN[e.type]||e.type,e.method||'',e.ref||'',e.amt,e.note||'',e.void?'VOID: '+(e.voidWhy||''):'']})}}
  var sp=dcSpec(ds);return {cols:sp.map(function(s){return s.l}),rows:dcRows(ds).map(function(r){return sp.map(function(s){return r[s.k]==null?'':r[s.k]})})};
}
function dcSetName(ds){var d=DC_SETS.filter(function(x){return x[0]===ds})[0];return d?d[1]:ds}
function dcFile(ds,ext){return String(S.cfg.org||'org').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'-'+ds+'-'+todayS()+'.'+ext}
async function dcSave(ds,cols,rows,xlsx){
  var X=window.XLSX;
  if(xlsx&&X){
    var aoa=[cols].concat(rows).concat([[],[COPYLINE()],[DEVLINE]]),ws=X.utils.aoa_to_sheet(aoa);
    ws['!cols']=cols.map(function(c,i){var w=String(c).length;rows.slice(0,200).forEach(function(r){w=Math.max(w,String(r[i]==null?'':r[i]).length)});return {wch:Math.min(40,w+2)}});
    var wb=X.utils.book_new();X.utils.book_append_sheet(wb,ws,dcSetName(ds).replace(/[\\\/\?\*\[\]:]/g,' ').slice(0,31));
    return download(dcFile(ds,'xlsx'),X.write(wb,{type:'array',bookType:'xlsx'}));
  }
  if(xlsx)toast('The Excel tool did not load. Downloading CSV instead.');
  return download(dcFile(ds,'csv'),csv([cols].concat(rows)));
}
async function dcExport(ds,xlsx){var t=dcTable(ds);if(!t.rows.length){toast('There is nothing to export yet.');return}auditLog('Data exported',dcSetName(ds)+' ('+t.rows.length+' rows)');await dcSave(ds,t.cols,t.rows,xlsx)}
async function dcExportAll(){
  var X=window.XLSX;if(!X){toast('The Excel tool did not load.');return}
  var wb=X.utils.book_new(),n=0;
  DC_SETS.filter(function(d){return dcCan(d[0])}).forEach(function(d){var t=dcTable(d[0]);if(!t.rows.length)return;var ws=X.utils.aoa_to_sheet([t.cols].concat(t.rows).concat([[],[COPYLINE()],[DEVLINE]]));X.utils.book_append_sheet(wb,ws,d[1].replace(/[\\\/\?\*\[\]:]/g,' ').slice(0,31));n++});
  if(!n){toast('There is nothing to export yet.');return}
  auditLog('Data exported','All lists ('+n+' sheets)');
  await download(dcFile('all-data','xlsx'),X.write(wb,{type:'array',bookType:'xlsx'}));
}
function dcTemplate(ds,xlsx){var sp=dcSpec(ds);return dcSave(ds+'-template',sp.map(function(s){return s.l}),[sp.map(function(s){return s.ex})],xlsx)}
/* ---------- reading a file ---------- */
function dcRead(file){
  return new Promise(function(res,rej){
    var fr=new FileReader(),isX=/\.(xlsx|xls|xlsm)$/i.test(file.name);
    fr.onerror=function(){rej(new Error('Could not read that file.'))};
    fr.onload=function(){
      try{
        if(isX){var X=window.XLSX;if(!X)throw new Error('The Excel tool did not load. Save the sheet as CSV and try again.');var wb=X.read(fr.result,{type:'array'}),ws=wb.Sheets[wb.SheetNames[0]];res(X.utils.sheet_to_json(ws,{header:1,raw:true,defval:''}))}
        else res(parseCsv(fr.result));
      }catch(e){rej(e)}
    };
    if(isX)fr.readAsArrayBuffer(file);else fr.readAsText(file);
  });
}
/* ---------- planning ---------- */
function dcLow(v){return String(v==null?'':v).trim().toLowerCase()}
function dcStatus(v){var t=dcLow(v);if(!t)return null;if(/^(inactive|no|n|false|0|left|former|archived)$/.test(t))return false;return true}
function dcRole(v){var t=dcLow(v);if(!t)return '';var k=Object.keys(ROLES).filter(function(r){return r===t||dcLow(ROLES[r])===t})[0];return k||null}
function dcFindStaff(key){var t=dcLow(key);if(!t)return null;return staffList(true).filter(function(s){return dcLow(s.code)===t||dcLow(s.username)===t})[0]||null}
async function dcPlan(ds,grid,opt){
  var sp=dcSpec(ds),M=mapGrid(grid,sp),P={ds:ds,missing:M.missing,unknown:M.unknown,items:[],writes:[],upd:!!opt.upd,extra:''};
  if(M.missing.length){P.fatal='The file has no column for: '+M.missing.map(function(k){return sp.filter(function(s){return s.k===k})[0].l}).join(', ')+'. Download the template to see the headings.';return P}
  if(!M.rows.length){P.fatal='The file has no data rows.';return P}
  if(M.rows.length>2000){P.fatal='That file has '+M.rows.length+' rows. Import at most 2000 rows at a time.';return P}
  var add=function(n,label,st,msg){P.items.push({n:n,label:label,st:st,msg:msg||''})};
  var cc=(S.cfg&&S.cfg.cc)||'254';
  if(ds==='staff'){
    var taken={},byCode={},byNameDept={},deptNew={},deptByName={};
    staffList(true).forEach(function(s){if(s.username)taken[dcLow(s.username)]=s;if(s.code)byCode[dcLow(s.code)]=s});
    Object.keys(S.depts).forEach(function(k){deptByName[dcLow(S.depts[k].name)]=S.depts[k].id;if(S.depts[k].code)deptByName[dcLow(S.depts[k].code)]=S.depts[k].id});
    var seenName={},usedUser={};Object.keys(taken).forEach(function(u){usedUser[u]=1});
    M.rows.forEach(function(r){
      var v=r.v,err=[],name=v.name.replace(/\s+/g,' ').trim();
      if(!name){add(r.n,'(no name)','error','The name is empty.');return}
      var ex=null;
      if(v.username&&taken[dcLow(v.username)])ex=taken[dcLow(v.username)];
      else if(v.code&&byCode[dcLow(v.code)])ex=byCode[dcLow(v.code)];
      var deptId='',dn=v.dept.trim();
      if(dn){deptId=deptByName[dcLow(dn)]||'';if(!deptId){if(!deptNew[dcLow(dn)])deptNew[dcLow(dn)]={id:'d'+uid(),name:dn,head:'',code:''};deptId=deptNew[dcLow(dn)].id}}
      if(!ex&&!v.username){var cand=staffList(true).filter(function(s){return sameName(s.name,name)&&(s.deptId||'')===deptId})[0];if(cand)ex=cand}
      var role=dcRole(v.role);if(role===null)err.push('Role "'+v.role+'" is not one of: '+Object.keys(ROLES).map(function(k){return ROLES[k]}).join(', '));
      var sd=parseDate(v.start);if(!sd.ok)err.push('Start date "'+v.start+'" is not a date (use 2024-02-01 or 01/02/2024)');
      var mb=tidyPhone(v.mobile,cc);if(!mb.ok)err.push('Mobile "'+v.mobile+'" is not a valid number');
      var pt=dcLow(v.ptype);if(v.ptype&&pt!=='monthly'&&pt!=='daily')err.push('Pay type must be monthly or daily');
      var bs=parseMoney(v.basic);if(!bs.ok)err.push('Basic pay "'+v.basic+'" is not an amount');
      var key=dcLow(name)+'|'+deptId;
      if(!ex&&seenName[key]&&!v.username)err.push('Same name and department as row '+seenName[key]);
      if(err.length){add(r.n,name,'error',err.join('; '));return}
      var payTouched=dcCan('pay')&&(v.ptype||v.basic!==''||v.idno||v.kra||v.nssf||v.shif);
      var act=dcStatus(v.active);
      if(ex){
        if(!opt.upd){add(r.n,name,'skip','Already on the register ('+(ex.code||ex.username)+'). Tick "Update existing" to change it.');return}
        var d=Object.assign({},ex);d.name=name;if(deptId)d.deptId=deptId;if(v.title)d.title=v.title.trim();if(role)d.role=role;if(sd.v)d.start=sd.v;if(mb.v)d.mobile=mb.v;if(act!==null)d.active=act;
        if(v.username&&dcLow(v.username)!==dcLow(ex.username||'')){if(usedUser[dcLow(v.username)]){add(r.n,name,'error','Username "'+v.username+'" belongs to someone else.');return}d.username=v.username.trim();usedUser[dcLow(d.username)]=1}
        P.writes.push(['staff/'+ex.id,d]);
        if(payTouched){var p=Object.assign({group:'',type:'monthly',basic:0,allow:[],st:{paye:true,nssf:true,shif:true,ahl:true}},S.pay[ex.id]||{});if(pt)p.type=pt;if(bs.v!=null)p.basic=bs.v;if(v.idno)p.idNo=v.idno;if(v.kra)p.kra=v.kra.toUpperCase();if(v.nssf)p.nssf=v.nssf;if(v.shif)p.shif=v.shif;if(mb.v&&!p.phone)p.phone=mb.v;P.writes.push(['payroll/'+ex.id,p])}
        add(r.n,name,'update','Existing employee '+(ex.code||ex.username)+' will be updated.');seenName[key]=r.n;return;
      }
      var un=v.username?v.username.trim():userFrom(name,usedUser);
      if(!/^[A-Za-z0-9._@-]{2,40}$/.test(un)){add(r.n,name,'error','Username "'+un+'" may use letters, numbers and . _ - only.');return}
      if(usedUser[dcLow(un)]){add(r.n,name,'error','Username "'+un+'" is already used'+(v.username?'':' (could not make a free one)')+'.');return}
      usedUser[dcLow(un)]=1;seenName[key]=r.n;
      var id='s'+uid(),doc={id:id,name:name,code:'',username:un,title:v.title.trim(),deptId:deptId,role:role||'employee',start:sd.v||todayS(),offDay:'',accOpen:0,active:act!==false,mobile:mb.v};
      P.writes.push(['staff/'+id,doc]);
      if(payTouched){P.writes.push(['payroll/'+id,{group:'',type:pt||'monthly',basic:bs.v||0,allow:[],phone:'',idNo:v.idno,kra:v.kra.toUpperCase(),nssf:v.nssf,shif:v.shif,st:{paye:true,nssf:true,shif:true,ahl:true}}])}
      add(r.n,name,'new','New employee, username '+un+(v.username?'':' (made from the name)')+'. Staff number is issued automatically.');
    });
    var used={};P.writes.forEach(function(w){if(w[0].indexOf('staff/')===0&&w[1].deptId)used[w[1].deptId]=1});
    var dl=Object.keys(deptNew).filter(function(k){return used[deptNew[k].id]}).map(function(k){return deptNew[k]});
    dl.forEach(function(d){P.writes.unshift(['departments/'+d.id,d])});
    if(dl.length)P.extra=dl.length+' new department'+(dl.length>1?'s':'')+' will be created: '+dl.map(function(d){return d.name}).join(', ')+'.';
  }
  else if(ds==='depts'){
    var seen={};
    M.rows.forEach(function(r){
      var v=r.v,name=v.name.replace(/\s+/g,' ').trim(),head='',err='';
      if(v.head){var h=dcFindStaff(v.head)||staffList(true).filter(function(s){return sameName(s.name,v.head)})[0];if(h)head=h.id;else err='Head "'+v.head+'" is not on the staff register.'}
      if(err){add(r.n,name,'error',err);return}
      if(seen[dcLow(name)]){add(r.n,name,'error','Repeated in this file (row '+seen[dcLow(name)]+').');return}seen[dcLow(name)]=r.n;
      var ex=Object.keys(S.depts).map(function(k){return S.depts[k]}).filter(function(d){return dcLow(d.name)===dcLow(name)})[0];
      if(ex){if(!opt.upd||!head){add(r.n,name,'skip',head?'Already exists. Tick "Update existing" to set the head.':'Already exists.');return}P.writes.push(['departments/'+ex.id,Object.assign({},ex,{head:head})]);add(r.n,name,'update','Head will be set.');return}
      var id='d'+uid();P.writes.push(['departments/'+id,{id:id,name:name,head:head,code:''}]);add(r.n,name,'new','New department. Code is issued automatically.');
    });
  }
  else if(ds==='econtacts'){
    M.rows.forEach(function(r){
      var v=r.v,s=dcFindStaff(v.key),label=v.name||v.key;
      if(!s){add(r.n,label,'error','No employee has staff number or username "'+v.key+'".');return}
      var mb=tidyPhone(v.mobile,cc);if(!mb.ok){add(r.n,s.name,'error','"'+v.mobile+'" is not a valid number.');return}
      if(!mb.v){add(r.n,s.name,'skip','No number given.');return}
      if(s.mobile===mb.v){add(r.n,s.name,'skip','Already has this number.');return}
      P.writes.push(['staff/'+s.id,Object.assign({},s,{mobile:mb.v})]);add(r.n,s.name,'update',(s.mobile?s.mobile+' → ':'')+mb.v);
    });
  }
  else if(ds==='students'){
    var cls={},nextA=0,admTaken={},seenS={};
    scClasses().forEach(function(c){cls[dcLow(c.name)]=c});
    scStudents('',true).forEach(function(s){if(s.adm)admTaken[dcLow(s.adm)]=s});
    M.rows.forEach(function(r){
      var v=r.v,name=v.name.replace(/\s+/g,' ').trim(),err=[];
      var c=cls[dcLow(v.cls)];if(!c)err.push('Class "'+v.cls+'" does not exist. Add it under Academics, Classes first.');
      var ph=tidyPhone(v.phone,cc);if(!ph.ok)err.push('Phone "'+v.phone+'" is not a valid number');
      var dbo=parseDate(v.dob);if(!dbo.ok)err.push('Date of birth "'+v.dob+'" is not a date');
      var yr=v.yr===''?'':Number(v.yr);if(v.yr!==''&&!(yr>=1950&&yr<=2100))err.push('Year of admission must be a year like 2024');
      var g=dcLow(v.gender);if(g&&!/^(f|m|female|male)$/.test(g))err.push('Gender must be Female or Male');
      var bd=dcLow(v.boarding),isB=null;if(bd){if(/^(boarding|boarder|b|yes|y)$/.test(bd))isB=true;else if(/^(day|day scholar|d|no|n)$/.test(bd))isB=false;else err.push('Day or boarding must be day or boarding')}
      if(err.length){add(r.n,name,'error',err.join('; '));return}
      var ex=v.adm?admTaken[dcLow(v.adm)]:null;
      if(!ex&&!v.adm)ex=scStudents('',true).filter(function(s){return sameName(s.name,name)&&s.cls===c.id})[0]||null;
      var act=dcStatus(v.active),gd=g?(/^f/.test(g)?'Female':'Male'):'';
      if(ex){
        if(!opt.upd){add(r.n,name,'skip','Already on the register ('+ex.adm+'). Tick "Update existing" to change it.');return}
        var d=Object.assign({},ex);d.name=name;d.cls=c.id;if(gd)d.gender=gd;if(isB!==null)d.boarding=isB;if(v.guardian)d.guardian=v.guardian.trim();if(ph.v)d.phone=ph.v;if(yr!=='')d.yr=yr;if(dbo.v)d.dob=dbo.v;if(v.upi)d.upi=v.upi.trim();if(act!==null)d.active=act;
        P.writes.push(['pupils/'+ex.id,d]);add(r.n,name,'update','Existing student '+ex.adm+' will be updated.');return;
      }
      var adm=v.adm?v.adm.trim():scNextAdm(nextA++);
      if(seenS[dcLow(adm)]){add(r.n,name,'error','Admission number '+adm+' repeated (row '+seenS[dcLow(adm)]+').');return}seenS[dcLow(adm)]=r.n;
      if(v.adm)admTaken[dcLow(adm)]={};
      P.writes.push(['pupils/st_'+uid()+r.n,{t:'st',name:name,adm:adm,cls:c.id,gender:gd,boarding:isB===true,guardian:v.guardian.trim(),phone:ph.v,yr:yr===''?new Date().getFullYear():yr,dob:dbo.v,upi:v.upi.trim(),acts:[],active:act!==false}]);
      add(r.n,name,'new','New student, admission number '+adm+(v.adm?'':' (given automatically)')+'.');
    });
  }
  else if(ds==='pcontacts'){
    var byAdm={};scStudents('',true).forEach(function(s){if(s.adm)byAdm[dcLow(s.adm)]=s});
    M.rows.forEach(function(r){
      var v=r.v,s=byAdm[dcLow(v.adm)];
      if(!s){add(r.n,v.name||v.adm,'error','No student has admission number "'+v.adm+'".');return}
      var ph=tidyPhone(v.phone,cc);if(!ph.ok){add(r.n,s.name,'error','"'+v.phone+'" is not a valid number.');return}
      if(!v.guardian&&!ph.v){add(r.n,s.name,'skip','Nothing to change.');return}
      var d=Object.assign({},s);if(v.guardian)d.guardian=v.guardian.trim();if(ph.v)d.phone=ph.v;
      if(d.guardian===s.guardian&&d.phone===s.phone){add(r.n,s.name,'skip','Already the same.');return}
      P.writes.push(['pupils/'+s.id,d]);add(r.n,s.name,'update',(d.guardian||'-')+' · '+(d.phone||'-'));
    });
  }
  else if(ds==='balances'){
    var y=+opt.year||new Date().getFullYear(),have={},byA={};
    scStudents('',true).forEach(function(s){if(s.adm)byA[dcLow(s.adm)]=s});
    try{var q=await db.collection('feepay').where('yr','==',y).get();q.docs.forEach(function(d){var x=d.data();if((x.type==='bf'||x.type==='bfc')&&!x.void)have[x.stu]=x.no||'earlier entry'})}catch(e){P.fatal='Could not check existing balances: '+((e&&e.message)||e);return P}
    var seenB={},tot=0,n=0;
    M.rows.forEach(function(r){
      var v=r.v,s=byA[dcLow(v.adm)];
      if(!s){add(r.n,v.name||v.adm,'error','No student has admission number "'+v.adm+'".');return}
      var m=parseMoney(v.bal);if(!m.ok||m.v==null){add(r.n,s.name,'error','Balance "'+v.bal+'" is not an amount.');return}
      if(m.v===0){add(r.n,s.name,'skip','Balance is zero.');return}
      if(have[s.id]){add(r.n,s.name,'skip','Already has an opening balance for '+y+' ('+have[s.id]+'). A fee entry cannot be changed; void it first.');return}
      if(seenB[s.id]){add(r.n,s.name,'error','Student repeated (row '+seenB[s.id]+').');return}seenB[s.id]=r.n;
      var date=y+'-01-01';if(date>todayS())date=todayS();
      P.writes.push(['feepay/fp_bf'+y+String(s.id).replace(/[^A-Za-z0-9]/g,'').slice(0,24),{t:'fe',type:m.v>0?'bf':'bfc',stu:s.id,amt:Math.abs(m.v),date:date,yr:y,term:'',note:(v.note||'Opening balance imported').slice(0,200)}]);
      tot+=m.v;n++;add(r.n,s.name,'new',(m.v>0?'Owes ':'Credit ')+(S.cfg.currency||'')+' '+Math.abs(m.v).toLocaleString('en-KE'));
    });
    P.extra='Opening balances for '+y+': '+n+' students, net '+(S.cfg.currency||'')+' '+tot.toLocaleString('en-KE')+'.';
  }
  return P;
}
function dcCounts(P){var c={new:0,update:0,skip:0,error:0};P.items.forEach(function(i){c[i.st]++});return c}
/* ---------- the page ---------- */
function vData(){
  var tabs=[['im','Import'],['ex','Export']];if(level()>=3&&SRV)tabs.push(['bk','Backup and fresh start']);var tab=ui.tab.dc;if(!tabs.some(function(t){return t[0]===tab}))tab='im';
  return head('Data centre','Import lists to feed the system, or export them for Excel and analysis',opsTabs('dc',tabs,tab))+(tab==='bk'?dcBackupTab():tab==='ex'?dcExportTab():dcImportTab());
}
function dcExportTab(){
  var rows=dcSets('ex').map(function(d){var n=d[0]==='classes'||d[0]==='feeentries'?dcTable(d[0]).rows.length:dcRows(d[0]).length;
    return '<tr><td><b>'+esc(d[1])+'</b><small>'+esc(d[2])+'</small></td><td class="num">'+n+'</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-act="dcExp" data-id="'+d[0]+'">CSV</button> <button class="btn sm primary" data-act="dcExpX" data-id="'+d[0]+'">Excel</button></td></tr>'}).join('');
  return '<div class="card"><h2>Export lists</h2><p class="sub">CSV opens in Excel and Google Sheets. Every file carries the organisation and developer lines at the bottom. The exported columns are the same as the import templates, so a list can be corrected in Excel and imported back.</p>'+tbl(['List','#Rows',''],[rows])+'<div class="actions" style="margin-top:12px"><button class="btn primary" data-act="dcExpAll">Download everything in one Excel workbook</button></div></div>'+
   '<div class="card"><h3>Reports and backups</h3><p class="sub">Attendance, leave, payroll, welfare, fee and patrol reports are exported from Reports (Preview, PDF, Excel). A full backup for safe-keeping is on the Security page.</p></div>';
}
function dcImportTab(){
  var sets=dcSets('im'),ds=ui.dcDs&&sets.some(function(d){return d[0]===ds})?ui.dcDs:sets[0][0];ds=ui.dcDs&&sets.some(function(d){return d[0]===ui.dcDs})?ui.dcDs:sets[0][0];
  if(DC.plan&&DC.plan.ds!==ds)DC.plan=null;
  var d=sets.filter(function(x){return x[0]===ds})[0],sp=dcSpec(ds);
  var cols=sp.map(function(s){return '<li><b>'+esc(s.l)+'</b>'+(s.req?' <span class="pill off" style="padding:0 6px">required</span>':'')+(s.ex?'<small>for example: '+esc(s.ex)+'</small>':'')+'</li>'}).join('');
  var yr=ds==='balances'?'<label class="f" style="max-width:200px">Balances are as at the start of<select data-bind="dcYr" aria-label="Year">'+opts([new Date().getFullYear()+1,new Date().getFullYear(),new Date().getFullYear()-1],ui.dcYr||new Date().getFullYear(),function(x){return x},function(x){return x})+'</select></label>':'';
  var h='<div class="card"><h2>Import a list</h2><div class="filters"><select data-bind="dcDs" aria-label="What to import">'+opts(sets,ds,function(x){return x[0]},function(x){return x[1]})+'</select></div><p class="sub">'+esc(d[2])+'</p>'+
   '<details open><summary><b>Columns the file may have</b> (the heading names are matched loosely, order does not matter)</summary><ul class="sub" style="margin:8px 0 0 18px;display:grid;gap:4px">'+cols+'</ul></details>'+yr+
   '<label class="chk" style="margin-top:8px"><input type="checkbox" id="dcUpd"'+(ui.dcUpd===false?'':' checked')+'> Update records that already exist (matched by '+(ds==='staff'?'username or staff number, or the same name in the same department':ds==='students'?'admission number, or the same name in the same class':ds==='depts'?'name':ds==='econtacts'?'staff number or username':'admission number')+')</label>'+
   '<div class="actions" style="margin-top:10px"><button class="btn" data-act="dcTpl" data-id="'+ds+'">Template (CSV)</button><button class="btn" data-act="dcTplX" data-id="'+ds+'">Template (Excel)</button><label class="btn primary" style="cursor:pointer">Choose file to import<input type="file" id="dcFile" accept=".csv,.txt,.tsv,.xlsx,.xls,.xlsm,text/csv" hidden></label></div>'+
   '<p class="sub" style="margin-top:8px">Accepted: CSV or Excel (first sheet), up to 2000 rows at a time. Nothing is saved until you press Import on the preview.</p></div>';
  if(DC.busy)h+='<div class="card"><p class="sub" id="dcProg">Importing… please keep this page open.</p></div>';
  else if(DC.plan)h+=dcPreview(DC.plan);
  return h;
}
function dcPreview(P){
  if(P.fatal)return '<div class="card"><h3>Cannot import this file</h3><div class="note"><span>'+esc(P.fatal)+'</span></div><div class="actions"><button class="btn" data-act="dcClear">Clear</button></div></div>';
  var c=dcCounts(P),go=c.new+c.update,pill={new:'on',update:'warn',skip:'off',error:'off'},lab={new:'New',update:'Update',skip:'Skipped',error:'Error'};
  var rows=P.items.slice(0,300).map(function(i){return '<tr><td class="num">'+i.n+'</td><td>'+esc(i.label)+'</td><td><span class="pill '+pill[i.st]+'"><i></i>'+lab[i.st]+'</span></td><td>'+esc(i.msg)+'</td></tr>'}).join('');
  return '<div class="card"><h2>Preview</h2><div class="stats">'+stat('New',c.new,'will be added')+stat('Updated',c.update,'existing records')+stat('Skipped',c.skip,'left as they are')+stat('Errors',c.error,c.error?'not imported':'none')+'</div>'+(P.extra?'<div class="note"><span>'+esc(P.extra)+'</span></div>':'')+(P.unknown&&P.unknown.length?'<p class="sub">Columns not used: '+esc(P.unknown.join(', '))+'.</p>':'')+
   '<div class="actions"><button class="btn primary" data-act="dcGo"'+(go?'':' disabled')+'>Import '+go+' row'+(go===1?'':'s')+'</button>'+(c.error||c.skip?'<button class="btn" data-act="dcErr">Download the problems list</button>':'')+'<button class="btn" data-act="dcClear">Cancel</button></div>'+
   (c.error?'<p class="sub">Rows with errors are left out. Correct them in the file and import again; rows already imported are skipped or updated safely.</p>':'')+
   tbl(['#Row','Name','Result','Details'],[rows])+(P.items.length>300?'<p class="sub">Showing the first 300 of '+P.items.length+' rows.</p>':'')+'</div>';
}
async function dcGo(){
  var P=DC.plan;if(!P||DC.busy)return;var c=dcCounts(P);
  if(!P.writes.length)return;
  if(!confirm('Import '+(c.new+c.update)+' row(s): '+c.new+' new and '+c.update+' updated? Rows with errors or marked Skipped are left out.'))return;
  DC.busy=true;render();
  try{
    await writeAll(P.writes,function(a,b){var e=$('#dcProg');if(e)e.textContent='Importing… '+a+' of '+b})
    await auditLog('Data imported',dcSetName(P.ds)+': '+c.new+' new, '+c.update+' updated');
    toast('Imported: '+c.new+' new, '+c.update+' updated.');DC.plan=null;
  }catch(e){fail(e)}
  DC.busy=false;render();
}
document.addEventListener('change',async function(ev){
  var t=ev.target;if(!t)return;
  if(t.id==='dcUpd'){ui.dcUpd=t.checked;DC.plan=null;return}
  if(t.id==='dcFile'){
    var f=t.files&&t.files[0];if(!f)return;var sets=dcSets('im'),ds=ui.dcDs&&sets.some(function(d){return d[0]===ui.dcDs})?ui.dcDs:sets[0][0];
    try{var grid=await dcRead(f);DC.plan=await dcPlan(ds,grid,{upd:ui.dcUpd!==false,year:ui.dcYr});render()}
    catch(e){DC.plan=null;toast((e&&e.message)||'Could not read that file.')}
    t.value='';
  }
});
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b)return;var a=b.dataset.act;if(a.indexOf('dc')!==0)return;var id=b.dataset.id;
  if(a==='dcExp')dcExport(id,false);
  else if(a==='dcExpX')dcExport(id,true);
  else if(a==='dcExpAll')dcExportAll();
  else if(a==='dcTpl')dcTemplate(id,false);
  else if(a==='dcTplX')dcTemplate(id,true);
  else if(a==='dcClear'){DC.plan=null;render()}
  else if(a==='dcGo')dcGo();
  else if(a==='dcErr'&&DC.plan){var lab={new:'New',update:'Update',skip:'Skipped',error:'Error'};download(dcFile(DC.plan.ds+'-problems','csv'),csv([['Row','Name','Result','Details']].concat(DC.plan.items.filter(function(i){return i.st==='error'||i.st==='skip'}).map(function(i){return [i.n,i.label,lab[i.st],i.msg]}))))}
});
