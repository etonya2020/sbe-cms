
/* ================= employees ================= */
function acctState(s){var a=S.auth[s.id];return !a||!a.hash?['off','Not activated']:a.must?['warn','Temporary password']:['ok','Active login']}
function vEmployees(){
  var st=ui.tab.empSt||'active',all=filtered(true).filter(function(s){return st==='all'||(st==='active'?s.active!==false:s.active===false)});
  var seg='<div class="seg" role="group" aria-label="Status"><button data-act="tab" data-t="empSt" data-v="active" aria-pressed="'+(st==='active')+'">Active</button><button data-act="tab" data-t="empSt" data-v="inactive" aria-pressed="'+(st==='inactive')+'">Inactive</button><button data-act="tab" data-t="empSt" data-v="all" aria-pressed="'+(st==='all')+'">All</button></div>';
  if(!staffList(true).length)return head('Employees','People on the register')+emptyStaff();
  var rows=all.map(function(s){var a=acctState(s);
    return '<tr><td class="mono">'+esc(s.code||'')+'</td><td>'+who(s)+'</td><td>'+esc(deptName(s.deptId))+'</td><td>'+esc(ROLES[s.role]||'Employee')+'</td><td class="mono">'+esc(s.username||'')+'</td><td>'+(s.offDay===''||s.offDay==null?'<small>Rostered by leave</small>':DOW[s.offDay])+'</td><td class="mono">'+esc(s.start||'')+'</td><td>'+(s.active===false?'<span class="pill off"><i></i>Inactive</span>':'<span class="pill ok"><i></i>Active</span>')+'</td><td><span class="pill '+a[0]+'">'+a[1]+'</span></td><td style="text-align:right">'+(hasRight('employees')?'<button class="btn sm" data-act="editStaff" data-id="'+s.id+'">Edit</button>':'')+'</td></tr>'}).join('');
  return head('Employees',scopeStaff(true).length+' people on the register'+(level()===2?' in your department':''),seg+(hasRight('employees')?'<button class="btn primary" data-act="addStaff">Add employee</button>':''))+
  '<div class="filters">'+filterBar()+'</div>'+tbl(['Staff no','Employee','Department','Role','Username','Weekly off','Start date','Status','Account',''],[rows||'<tr><td colspan="10">No one matches.</td></tr>']);
}
function staffForm(s){
  if(!hasRight('employees'))return;
  var ex=!!s,admin=level()>=3,canPay=hasMod('payroll')&&hasRight('payroll');s=s||{};var p=(ex&&S.pay[s.id])||{type:'monthly',basic:0,allow:[],st:{}};
  var depts=Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)});
  var stf=p.st||{},ck=function(k,l){return '<label class="chk"><input type="checkbox" name="st_'+k+'"'+(stf[k]===false?'':' checked')+'>'+l+'</label>'};
  openModal(ex?'Edit '+s.name:'Add employee',
   '<div class="row2"><label class="f">Full name<input name="name" required value="'+esc(s.name||'')+'"></label>'+(ex?(admin?'<label class="f">Staff number<small>Linked to payroll, payslips and welfare. Must be unique</small><input name="code" value="'+esc(s.code||'')+'"></label>':'<label class="f">Staff number<small>Only HR and administrators change it</small><input value="'+esc(s.code||'')+'" disabled></label>'):'<label class="f">Staff number<small>Issued automatically</small><input value="'+esc(nextNo('staff'))+'" disabled></label>')+'</div>'+
   '<div class="row2"><label class="f">Username<small>Used to sign in</small><input name="username" required autocapitalize="none" value="'+esc(s.username||'')+'"></label><label class="f">Job title<input name="title" value="'+esc(s.title||'')+'"></label></div>'+
   (hasMod('school')?'<div class="row2"><label class="chk"><input type="checkbox" name="isTeacher"'+(s.isTeacher?' checked':'')+'>This person is a teacher</label><label class="f">TSC number<small>Teachers Service Commission number</small><input name="tsc" maxlength="20" value="'+esc(s.tsc||'')+'"'+(s.isTeacher?'':' disabled')+'></label></div>':'')+
   '<div class="row2"><label class="f">Department<select name="deptId"><option value="">None</option>'+opts(depts,s.deptId,function(x){return x.id},function(x){return x.name})+'</select></label><label class="f">System role<select name="role"'+(admin?'':' disabled')+'>'+opts(Object.keys(ROLES),s.role||'employee',null,function(k){return ROLES[k]})+'</select></label></div>'+
   shiftSel(s.shift,'staff')+'<div class="row3"><label class="f">Start date<input name="start" type="date" required value="'+esc(s.start||todayS())+'"></label><label class="f">Weekly-off day<select name="offDay"><option value="">Rostered by leave</option>'+opts([0,1,2,3,4,5,6],s.offDay===undefined||s.offDay===null?'':s.offDay,null,function(d){return DOW[d]})+'</select></label><label class="f">Accumulated off, opening<small>Days brought forward</small><input name="accOpen" type="number" step="0.5" value="'+esc(s.accOpen||0)+'"></label></div>'+
   '<label class="f">Mobile phone<small>Used when the school sends SMS to staff</small><input name="mobile" maxlength="20" inputmode="tel" value="'+esc(s.mobile||'')+'"></label>'+
   '<label class="chk"><input type="checkbox" name="active"'+(s.active===false?'':' checked')+'>Active on the register</label>'+
   (admin?'<div class="sec">Special rights</div><p class="sub" style="margin:0">Extra things this person may do, on top of their role. They only apply to functions in your package.</p><div class="mods" style="display:grid;gap:6px">'+RIGHTS.filter(function(r){return !RIGHT_MOD[r[0]]||hasMod(RIGHT_MOD[r[0]])}).map(function(r){return '<label class="chk"><input type="checkbox" name="right_'+r[0]+'"'+((s.rights||[]).indexOf(r[0])>-1?' checked':'')+'><span>'+esc(r[1])+(r[2]?'<small>'+esc(r[2])+'</small>':'')+'</span></label>'}).join('')+'</div>':'')+
   (canPay?'<div class="sec">Pay and statutory details</div>'+
   '<div class="row3"><label class="f">Pay type<select name="ptype"><option value="monthly"'+(p.type==='monthly'?' selected':'')+'>Monthly salary</option><option value="daily"'+(p.type==='daily'?' selected':'')+'>Daily rate</option></select></label><label class="f">Basic ('+esc(S.cfg.currency)+')<small>Per month, or per day</small><input name="basic" type="number" min="0" step="any" value="'+esc(p.basic||0)+'"></label><label class="f">Phone<input name="phone" value="'+esc(p.phone||'')+'"></label></div>'+
   (pgList().length?'<label class="f">Payroll group<small>Each group is run and finalised separately</small><select name="pgroup"><option value="">Main payroll</option>'+opts(pgList(),p.group||'',function(x){return x.id},function(x){return x.name})+'</select></label>':'')+
   '<label class="f">Other allowances<small>One per line: name | amount. Example: Housing | 5000</small><textarea name="allow" rows="3">'+esc((p.allow||[]).map(function(x){return x.n+' | '+x.a}).join('\n'))+'</textarea></label>'+
   '<div class="row2"><label class="f">National ID number<input name="idNo" value="'+esc(p.idNo||'')+'"></label><label class="f">KRA PIN<input name="kra" value="'+esc(p.kra||'')+'"></label></div><div class="row2"><label class="f">NSSF number<input name="nssfNo" value="'+esc(p.nssf||'')+'"></label><label class="f">SHA (SHIF) number<input name="shifNo" value="'+esc(p.shif||'')+'"></label></div>'+
   '<div><b style="font-size:13px">Deduct from this employee</b><div class="days" style="margin-top:6px">'+ck('paye','PAYE')+ck('nssf','NSSF')+ck('shif','SHIF')+ck('ahl','Housing levy')+'</div></div>':''),
   async function(fd){
     var name=String(fd.get('name')).trim(),user=String(fd.get('username')).trim(),lc=user.toLowerCase();
     if(!name||!user){toast('Name and username are required.');return}
     if(staffList(true).some(function(x){return x.id!==s.id&&String(x.username||'').toLowerCase()===lc})){toast('That username is already used by someone else.');return}
     if(staffList(true).some(function(x){return x.id!==s.id&&x.name.trim().toLowerCase().replace(/\s+/g,' ')===name.toLowerCase().replace(/\s+/g,' ')&&(x.deptId||'')===(fd.get('deptId')||'')})){toast('An employee called '+name+' is already in this department. Add a middle name or initial to tell them apart.');return}
     if(lc==='developer'){toast('The username "developer" is reserved.');return}
     var newCode=ex?(admin?String(fd.get('code')).trim():(s.code||'')):'';
     if(newCode&&staffList(true).some(function(x){return x.id!==s.id&&String(x.code||'').trim().toLowerCase()===newCode.toLowerCase()})){toast('The staff number '+newCode+' is already used by another employee.');return}
     var id=s.id||'s'+uid(),off=fd.get('offDay');
     var doc={id:id,name:name,code:newCode,username:user,title:String(fd.get('title')||'').trim(),deptId:fd.get('deptId')||'',role:admin?fd.get('role'):(s.role||'employee'),start:fd.get('start'),offDay:off===''?'':Number(off),shift:fd.has('shift')?String(fd.get('shift')||''):(s.shift||''),accOpen:Number(fd.get('accOpen'))||0,active:!!fd.get('active'),mobile:String(fd.get('mobile')||'').replace(/[^0-9+ ()\-]/g,'').trim().slice(0,20)};
     if(hasMod('school')){doc.isTeacher=!!fd.get('isTeacher');doc.tsc=doc.isTeacher?String(fd.get('tsc')||'').trim():'';}
     var allow=String(fd.get('allow')||'').split('\n').map(function(l){return l.trim()}).filter(Boolean).map(function(l){var q=l.split('|');return {n:q[0].trim(),a:Number((q[1]||'0').replace(/[, ]/g,''))||0}});
     var pay={group:fd.get('pgroup')==null?(p.group||''):String(fd.get('pgroup')),type:fd.get('ptype'),basic:Number(fd.get('basic'))||0,allow:allow,phone:String(fd.get('phone')||'').trim(),idNo:String(fd.get('idNo')||'').trim(),kra:String(fd.get('kra')||'').trim(),nssf:String(fd.get('nssfNo')||'').trim(),shif:String(fd.get('shifNo')||'').trim(),st:{paye:!!fd.get('st_paye'),nssf:!!fd.get('st_nssf'),shif:!!fd.get('st_shif'),ahl:!!fd.get('st_ahl')}};
     if(admin){var rg=RIGHTS.map(function(r){return r[0]}).filter(function(r){return fd.get('right_'+r)});if(rg.length)doc.rights=rg}else if(s.rights&&s.rights.length)doc.rights=s.rights;
     try{await put('staff/'+id,doc);var no=doc.code;if(!ex){try{var sv=await db.doc('staff/'+id).get();if(sv&&sv.exists&&sv.data().code)no=sv.data().code}catch(e2){}}if(canPay)await put('payroll/'+id,pay);await auditLog(ex?'Employee updated':'Employee added',name+(no?' ('+no+')':''));closeModal();toast('Saved '+name+(no?' \u00b7 '+no:''))}catch(e){fail(e)}
   },{wide:true});
}

/* ================= departments ================= */
function vDepartments(){
  var list=Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)});
  var rows=list.map(function(d){var n=staffList(true).filter(function(s){return s.deptId===d.id}),a=n.filter(function(s){return s.active!==false}).length,h=S.staff[d.head];
    return '<tr><td class="mono">'+esc(d.code||'')+'</td><td><b>'+esc(d.name)+'</b></td><td>'+(h?esc(h.name):'<small>Not set</small>')+'</td><td class="num">'+a+'</td><td class="num">'+(n.length-a)+'</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-act="editDept" data-id="'+d.id+'">Edit</button> <button class="btn sm warn" data-act="delDept" data-id="'+d.id+'">Delete</button></td></tr>'}).join('');
  return head('Departments',list.length+' departments',hasRight('employees')?'<button class="btn primary" data-act="addDept">Add department</button>':'')+(list.length?tbl(['Code','Department','Head','#Active staff','#Inactive',''],[rows]):'<div class="card empty"><p>No departments yet. Add the first one.</p></div>');
}
function shiftSel(cur,kind){var w=S.wsch;if(!w||!(w.patterns||[]).length)return '';
  var def=(w.patterns.filter(function(p){return p.id===w.def})[0]||{}).name;
  return '<label class="f">Work schedule<small>'+(kind==='staff'?'Overrides the department schedule':'For everyone in this department unless a person has their own')+'</small><select name="shift"><option value="">'+(kind==='staff'?'Same as department or organisation default':'Organisation default')+(def?' ('+esc(def)+')':'')+'</option>'+w.patterns.map(function(p){return '<option value="'+esc(p.id)+'"'+(cur===p.id?' selected':'')+'>'+esc(p.name)+(p.type==='timed'?' ('+esc(p.start)+' to '+esc(p.end)+')':p.type==='hours'?' ('+p.hours+' h)':' (no limits)')+'</option>'}).join('')+'</select></label>'}
function deptForm(d){
  var ex=!!d;d=d||{};
  openModal(ex?'Edit department':'Add department','<label class="f">Department code<small>'+(ex?'Assigned when the department was created':'Issued automatically')+'</small><input value="'+esc(ex?(d.code||'-'):nextNo('dept'))+'" disabled></label><label class="f">Name<input name="name" required value="'+esc(d.name||'')+'"></label>'+shiftSel(d.shift,'dept')+'<label class="f">Department head<select name="head"><option value="">Not set</option>'+opts(staffList(),d.head,function(x){return x.id},function(x){return x.name})+'</select></label>',
   async function(fd){var name=String(fd.get('name')).trim();if(!name)return;var id=d.id||'d'+uid();
     if(Object.keys(S.depts).some(function(k){return k!==id&&S.depts[k].name.toLowerCase()===name.toLowerCase()})){toast('A department with that name exists.');return}
     try{await put('departments/'+id,{id:id,name:name,head:fd.get('head')||'',code:d.code||'',shift:fd.has('shift')?String(fd.get('shift')||''):(d.shift||'')});await auditLog(ex?'Department updated':'Department added',name);closeModal();toast('Saved '+name)}catch(e){fail(e)}});
}
function delDept(id){
  var d=S.depts[id],n=staffList(true).filter(function(s){return s.deptId===id}).length;
  if(n){openModal('Cannot delete '+d.name,'<p>'+n+' employee'+(n>1?'s are':' is')+' still in this department. Move them first.</p>',null);return}
  openModal('Delete '+d.name+'?','<p>This removes the department. It cannot be undone.</p>',async function(){try{await del('departments/'+id);await auditLog('Department deleted',d.name);closeModal();toast('Deleted')}catch(e){fail(e)}},{ok:'Delete',danger:true});
}

/* ================= attendance ================= */
function vAttendance(){
  var tab=ui.tab.att||'day',list=filtered();
  if(!staffList().length)return head('Attendance','Daily records and the monthly register')+emptyStaff();
  var seg='<div class="seg" role="group" aria-label="Layout"><button data-act="tab" data-t="att" data-v="day" aria-pressed="'+(tab==='day')+'">Day</button><button data-act="tab" data-t="att" data-v="month" aria-pressed="'+(tab==='month')+'">Month register</button></div>';
  var bar=level()>=2?'<input id="q" data-bind="q" type="search" placeholder="Search" value="'+esc(ui.q)+'">'+deptSel(ui.dept):'';
  if(tab==='day'){
    var ds=ui.date,now=Date.now();
    var rows=list.map(function(s){var i=dayStatus(s,ds),r=i.r;
      var out=r?(r.o?hmOf(r.o):(i.k==='noout'?'–':projTxt(r,now,s))):'–';
      return '<tr><td>'+who(s)+'</td><td class="mono">'+(r?hmOf(r.i):'–')+'</td><td class="num">'+(r&&(r.b||[]).length?(r.b||[]).length+' · '+brk(r,now)+' min':'–')+'</td><td class="mono">'+out+'</td><td class="num">'+(r?hrs(workedMin(r,now)):'–')+'</td><td>'+pill(i)+(r&&r.note?'<small>'+esc(r.note)+'</small>':'')+'</td><td>'+(r?gpsPill(r):'')+'</td><td style="text-align:right">'+(hasRight('attendance')?'<button class="btn sm" data-act="editEntry" data-id="'+s.id+'" data-date="'+ds+'">'+(r?'Edit':'Add')+'</button>':'')+'</td></tr>'}).join('');
    return head('Attendance','Clock times, breaks and hours for each person',seg)+
    '<div class="filters"><button class="btn" data-act="dshift" data-v="-1" aria-label="Previous day">&larr;</button><input id="dsel" data-bind="date" type="date" value="'+ds+'"><button class="btn" data-act="dshift" data-v="1" aria-label="Next day">&rarr;</button><button class="btn" data-act="dshift" data-v="0">Today</button>'+bar+'</div>'+
    tbl(['Employee','Clock in','#Breaks','Clock out','#Hours','Status','Location',''],[rows||'<tr><td colspan="8">No one matches.</td></tr>']);
  }
  var last=lastDay(ui.mon),hd='<th>Employee</th>',d;
  for(d=1;d<=last;d++){var dd=ui.mon+'-'+pad(d),dw=pd(dd).getDay();hd+='<th class="'+(dw===0?'we':'')+'" title="'+esc(fmtDate(dd))+'">'+d+'<br>'+DOW[dw][0]+'</th>'}
  hd+='<th>Days</th><th>Hrs</th><th>Abs</th><th>Lv</th>';
  var body=list.map(function(s){var r='<tr><td>'+esc(s.name)+'</td>',tot=0,days=0,ab=0,lv=0;
    for(var x=1;x<=last;x++){var ds2=ui.mon+'-'+pad(x),i=dayStatus(s,ds2),cell='',cl='',now2=Date.now();
      if(i.r){var w=workedMin(i.r,now2);tot+=w;days++;cell=i.k==='noout'?'!':(w/60).toFixed(1).replace(/\.0$/,'');cl=i.k==='noout'?'g-bang':i.k==='short'?'g-S':'g-P'}
      else if(i.k==='leave'){cell='L';cl='g-L';lv++}else if(i.k==='off'){cell='O';cl='g-O'}else if(i.k==='absent'){cell='A';cl='g-A';ab++}else if(i.k==='na')cell='·';
      r+='<td class="'+cl+'" title="'+esc(fmtDate(ds2))+' · '+esc(PILL[i.k][1])+'">'+cell+'</td>'}
    return r+'<td>'+days+'</td><td>'+hrs(tot)+'</td><td>'+ab+'</td><td>'+lv+'</td></tr>'}).join('');
  return head('Attendance','Monthly register',seg)+
  '<div class="filters"><select id="mon" data-bind="mon" aria-label="Month">'+opts(monthOptions(),ui.mon,null,monLabel)+'</select>'+bar+'<button class="btn" data-act="csvRegister">Download CSV</button></div>'+
  '<div class="tw"><table class="reg"><thead><tr>'+hd+'</tr></thead><tbody>'+body+'</tbody></table></div>'+
  '<div class="legend"><span>Numbers are hours worked</span><span><b style="color:var(--lv)">L</b> Leave</span><span><b style="color:var(--off)">O</b> Weekly off</span><span><b style="color:var(--bad)">A</b> Absent</span><span><b style="color:var(--bad)">!</b> No clock-out</span><span><b style="color:var(--warn)">amber</b> under '+hrs(reqWork())+' h</span></div>';
}
function entryForm(id,ds){
  var s=S.staff[id],r=rec(id,ds)||{b:[]},bs=r.b||[],row=function(i){var x=bs[i]||{};return '<div class="row3"><label class="f">Break '+(i+1)+'<select name="bk'+i+'"><option value="">None</option>'+opts(['Breakfast','Lunch','Other'],x.k||'')+'</select></label><label class="f">Out<input name="bs'+i+'" type="time" value="'+(x.s?hmOf(x.s):'')+'"></label><label class="f">In<input name="be'+i+'" type="time" value="'+(x.e?hmOf(x.e):'')+'"></label></div><div class="row2"><label class="f">Where (Other break)<input name="bw'+i+'" maxlength="80" value="'+esc(x.w||'')+'"></label><label class="f">Official or personal<select name="bp'+i+'"><option value="">—</option>'+opts([['official','Official duty'],['personal','Personal']],x.p||'',function(a){return a[0]},function(a){return a[1]})+'</select></label></div>'};
  openModal('Attendance: '+s.name,'<p class="sub">'+esc(fmtDate(ds,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))+'</p><div class="row2"><label class="f">Clock in<input name="in" type="time" value="'+(r.i?hmOf(r.i):'')+'"></label><label class="f">Clock out<input name="out" type="time" value="'+(r.o?hmOf(r.o):'')+'"></label></div>'+row(0)+row(1)+row(2)+'<label class="f">Note<input name="note" value="'+esc(r.note||'')+'"></label><label class="f">Reason for this change<small>Saved in the audit log</small><input name="reason" required></label>',
   async function(fd){
     var inn=fd.get('in');if(!inn){toast('Clock-in time is required. Use Delete record to remove this day.');return}
     var i=msOf(ds,inn),o=0,out=fd.get('out');if(out){o=msOf(ds,out);if(o<=i)o+=DAYMS}
     var b=[];for(var k=0;k<3;k++){var bs2=fd.get('bs'+k),be=fd.get('be'+k);if(!bs2)continue;var sm=msOf(ds,bs2);if(sm<i)sm+=DAYMS;var em=0;if(be){em=msOf(ds,be);if(em<=sm)em+=DAYMS}var kk=fd.get('bk'+k)||'Other',nbk={k:kk,s:sm,e:em},ww=String(fd.get('bw'+k)||'').replace(/[<>]/g,'').trim().slice(0,80),pp=fd.get('bp'+k);if(kk==='Other'&&(ww.length<2||(pp!=='official'&&pp!=='personal'))){toast('Break '+(k+1)+' is Other: type where and choose official duty or personal.');return}if(kk==='Other'){nbk.w=ww;nbk.p=pp}b.push(nbk)}
     try{await saveDay(id,ds,{i:i,o:o,b:b,note:String(fd.get('note')||''),src:'manual',by:actor()});await auditLog('Attendance edited',s.name+' · '+ds+' · '+inn+(out?' to '+out:'')+' · '+fd.get('reason'));closeModal();toast('Attendance saved')}catch(e){fail(e)}
   },{extra:r.i?'<button type="button" class="btn warn left" data-act="delEntry" data-id="'+id+'" data-date="'+ds+'">Delete record</button>':''});
}
async function exportRegister(){
  var last=lastDay(ui.mon),h=['Employee','Staff no','Department'],d;for(d=1;d<=last;d++)h.push(d);h=h.concat(['Days worked','Hours','Absent','Leave days']);var r=[h];
  filtered().forEach(function(s){var row=[s.name,s.code||'',deptName(s.deptId)],tot=0,days=0,ab=0,lv=0;
    for(var x=1;x<=last;x++){var i=dayStatus(s,ui.mon+'-'+pad(x)),v='';if(i.r){var w=workedMin(i.r,Date.now());tot+=w;days++;v=(w/60).toFixed(1)}else if(i.k==='leave'){v='L';lv++}else if(i.k==='off')v='O';else if(i.k==='absent'){v='A';ab++}row.push(v)}
    r.push(row.concat([days,hrs(tot),ab,lv]))});
  await download('attendance-register-'+ui.mon+'.csv',csv(r));
}
