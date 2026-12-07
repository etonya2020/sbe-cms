
/* ================= Weekly shift roster: the head of a department allocates shifts to the juniors ================= */
var RO={wk:'',dept:'',draft:{},msg:''};
function roAdmin(){return level()>=3||hasRight('employees')}
function roMyId(){var e=curEmp();return (e&&e.id)||''}
function roDepts(){var all=Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return String(a.name).localeCompare(String(b.name))});
  if(roAdmin())return all.map(function(d){return {d:d,edit:true}});
  var me=roMyId(),own=(S.staff[me]||{}).deptId;
  return all.filter(function(d){return d.head===me||d.id===own}).map(function(d){return {d:d,edit:d.head===me}})}
function roPatName(p){return p?p.name+(p.type==='timed'?' '+p.start+'-'+p.end:p.type==='hours'?' '+p.hours+'h':''):''}
function roVal(dept,wk,sid){var k=dept+'|'+wk;if(RO.draft[k]&&RO.draft[k][sid])return RO.draft[k][sid];var d=(S.ros[wk]||{})[dept],r=d&&d.rows&&d.rows[sid];return r?r.slice():['','','','','','','']}
function roSet(dept,wk,sid,i,v){var k=dept+'|'+wk;RO.draft[k]=RO.draft[k]||{};var r=RO.draft[k][sid]||roVal(dept,wk,sid);r=r.slice();if(i<0)r=[v,v,v,v,v,v,v];else r[i]=v;RO.draft[k][sid]=r}
function roRows(dept,wk){var o={};staffList().filter(function(s){return s.deptId===dept}).forEach(function(s){o[s.id]=roVal(dept,wk,s.id)});return o}
function vRoster(){
  var w=S.wsch,pats=(w&&w.patterns)||[],ds=roDepts();RO.wk=RO.wk||wsMonday(todayS());
  if(!ds.length)return head('Shift roster','')+'<div class="card empty"><p>You are not in a department yet, so there is no roster to show.</p></div>';
  if(!ds.some(function(x){return x.d.id===RO.dept}))RO.dept=ds[0].d.id;
  var cur=ds.filter(function(x){return x.d.id===RO.dept})[0],edit=cur.edit&&pats.length,wk=RO.wk,pw=addD(wk,-7);loadRoster(wk);loadRoster(pw);loadRoster(addD(wk,7));
  var days=[0,1,2,3,4,5,6].map(function(i){return addD(wk,i)}),nm=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],me=roMyId(),saved=(S.ros[wk]||{})[RO.dept];
  var opt=function(v){return '<option value="">'+(pats.length?'Default':'-')+'</option><option value="off"'+(v==='off'?' selected':'')+'>Off</option>'+pats.map(function(p){return '<option value="'+esc(p.id)+'"'+(v===p.id?' selected':'')+'>'+esc(roPatName(p))+'</option>'}).join('')};
  var lab=function(v){return v==='off'?'<span style="color:var(--off)">Off</span>':v?esc(roPatName(pats.filter(function(p){return p.id===v})[0])||v):'<span class="sub">Default</span>'};
  var staff=staffList().filter(function(s){return s.deptId===RO.dept});
  var rows=staff.map(function(s){var r=roVal(RO.dept,wk,s.id);return '<tr'+(s.id===me?' style="background:var(--off-soft)"':'')+'><td><b>'+esc(s.name)+'</b><small>'+esc(s.title||'')+'</small></td>'+days.map(function(d,i){return '<td>'+(edit?'<select data-ro="'+esc(s.id)+'" data-i="'+i+'">'+opt(r[i])+'</select>':lab(r[i]))+'</td>'}).join('')+(edit?'<td><select data-roall="'+esc(s.id)+'"><option value="__">Set whole week…</option>'+opt('').replace('<option value="">Default</option>','<option value="">Default</option>')+'</select></td>':'')+'</tr>'}).join('');
  var sel='<label class="f" style="margin:0">Department<select id="roDept">'+ds.map(function(x){return '<option value="'+esc(x.d.id)+'"'+(x.d.id===RO.dept?' selected':'')+'>'+esc(x.d.name)+'</option>'}).join('')+'</select></label>';
  var nav='<div class="actions"><button class="btn" data-act="roWk" data-n="-7">&larr; Previous week</button><b>Week of '+esc(fmtDate(wk))+' to '+esc(fmtDate(days[6]))+'</b><button class="btn" data-act="roWk" data-n="7">Next week &rarr;</button><button class="btn" data-act="roWk" data-n="0">This week</button></div>';
  var tools=edit?'<div class="actions"><button class="btn primary" data-act="roSave">Save this week</button><button class="btn" data-act="roCopy">Copy last week</button><button class="btn" data-act="roRotate">Rotate from last week</button><button class="btn" data-act="roClear">Clear the week</button><button class="btn" data-act="roPrint">Print</button></div>':'<div class="actions"><button class="btn" data-act="roPrint">Print</button></div>';
  var note=!pats.length?'<div class="note"><span>No shifts are set up yet. The system owner adds the shift patterns (for example Morning 06:00-14:00, Evening 14:00-22:00, Night 22:00-06:00) for this organisation, and then heads of department can allocate them here.</span></div>':(edit?'<p class="sub">Choose a shift for each person and day, then save. “Default” means the person’s normal schedule. “Off” is a rest day. People see their own shifts here and on their clock page, and lateness is worked out from the shift of that day. The week can be changed any time before or after it starts.</p>':'<p class="sub">Your head of department allocates the shifts. Your own row is shaded.</p>');
  return head('Shift roster',esc(cur.d.name)+(saved?' · saved '+esc(fmtDate(dstr(saved.at))):' · not yet allocated'),'')+'<div class="card"><div class="actions">'+sel+'</div>'+nav+note+(staff.length?'<form id="roForm" onsubmit="return false"><div class="tw"><table class="tbl"><thead><tr><th>Staff</th>'+days.map(function(d,i){return '<th>'+nm[i]+'<small>'+d.slice(8)+'/'+d.slice(5,7)+'</small></th>'}).join('')+(edit?'<th></th>':'')+'</tr></thead><tbody>'+rows+'</tbody></table></div></form>':'<p class="sub">No active staff in this department.</p>')+tools+(RO.msg?'<p class="sub">'+esc(RO.msg)+'</p>':'')+'</div>';
}
function roPrev(){var d=(S.ros[addD(RO.wk,-7)]||{})[RO.dept];return d&&d.rows||null}
function roPrint(){var pats=(S.wsch&&S.wsch.patterns)||[],wk=RO.wk,days=[0,1,2,3,4,5,6].map(function(i){return addD(wk,i)}),nm=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  var rows=staffList().filter(function(s){return s.deptId===RO.dept}).map(function(s){var r=roVal(RO.dept,wk,s.id);return '<tr><td>'+esc(s.name)+'</td>'+days.map(function(d,i){var v=r[i],p=pats.filter(function(x){return x.id===v})[0];return '<td>'+(v==='off'?'Off':p?esc(p.name)+(p.type==='timed'?'<br>'+esc(p.start)+'-'+esc(p.end):''):'Default')+'</td>'}).join('')+'</tr>'}).join('');
  adPrint('<div class="adl"><div class="adh"><h1>'+esc(S.cfg.org||'')+'</h1></div><h2>Shift roster · '+esc((S.depts[RO.dept]||{}).name||'')+'</h2><p>Week of '+esc(fmtDate(wk))+' to '+esc(fmtDate(days[6]))+'</p>'+tbl(['Staff'].concat(days.map(function(d,i){return nm[i]+' '+d.slice(8)})),[rows])+'<p>Head of department: '+esc(((S.staff[(S.depts[RO.dept]||{}).head]||{}).name)||'')+'</p><div class="adf">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</div></div>')}
document.addEventListener('change',function(ev){var t=ev.target;if(!t||!t.dataset)return;
  if(t.id==='roDept'){RO.dept=t.value;RO.msg='';sched();return}
  if(t.dataset.ro!==undefined){roSet(RO.dept,RO.wk,t.dataset.ro,Number(t.dataset.i),t.value);return}
  if(t.dataset.roall!==undefined){if(t.value==='__')return;roSet(RO.dept,RO.wk,t.dataset.roall,-1,t.value);sched()}});
document.addEventListener('click',async function(ev){var b=ev.target.closest('[data-act^="ro"]');if(!b)return;var a=b.dataset.act,k=RO.dept+'|'+RO.wk;
  try{
    if(a==='roWk'){var n=Number(b.dataset.n);RO.wk=n?addD(RO.wk,n):wsMonday(todayS());RO.msg='';sched()}
    else if(a==='roSave'){await put('roster/'+RO.dept+'_'+RO.wk,{dept:RO.dept,week:RO.wk,rows:roRows(RO.dept,RO.wk)});delete RO.draft[k];RO.msg='Saved.';toast('Shifts saved.');sched()}
    else if(a==='roCopy'){var p=roPrev();if(!p){toast('Last week has no shifts to copy.');return}RO.draft[k]={};staffList().filter(function(s){return s.deptId===RO.dept}).forEach(function(s){RO.draft[k][s.id]=(p[s.id]||['','','','','','','']).slice()});RO.msg='Copied from last week. Press Save to keep it.';sched()}
    else if(a==='roRotate'){var p2=roPrev(),pats=((S.wsch&&S.wsch.patterns)||[]).filter(function(x){return x.type!=='open'}).map(function(x){return x.id});if(!p2){toast('Last week has no shifts to rotate.');return}if(pats.length<2){toast('Rotation needs at least two shifts.');return}
      RO.draft[k]={};staffList().filter(function(s){return s.deptId===RO.dept}).forEach(function(s){RO.draft[k][s.id]=(p2[s.id]||['','','','','','','']).map(function(v){var i=pats.indexOf(v);return i<0?v:pats[(i+1)%pats.length]})});RO.msg='Each person moved to the next shift. Press Save to keep it.';sched()}
    else if(a==='roClear'){RO.draft[k]={};staffList().filter(function(s){return s.deptId===RO.dept}).forEach(function(s){RO.draft[k][s.id]=['','','','','','','']});RO.msg='Cleared. Press Save to keep it.';sched()}
    else if(a==='roPrint')roPrint();
  }catch(e){toast(e.message)}
});
