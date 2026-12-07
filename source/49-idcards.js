/* ================= ID cards and name tags ================= */
/* Staff, student, club-member and welfare-member cards in ID size (85.6 x 54 mm), with a passport photo and a QR code. */
var idSubbed=0;
var ID_KINDS=[['staff','Staff'],['student','Students'],['club','Club members'],['welfare','Welfare members']];
function idAccess(){return level()>=3||hasRight('employees')||(hasMod('school')&&hasRight('school'))}
function idSubscribe(){if(idSubbed||!idAccess())return;idSubbed=1;S.idp={};db.collection('idp').onSnapshot(function(q){S.idp=mapDocs(q);sched()},function(){})}
function idPhoto(key){var d=(S.idp||{})[key];return d&&d.ph||''}
function idCfg(){var d={valid:'Dec '+new Date().getFullYear(),ret:'',sign:'',layout:'card',mirror:true};try{var s=JSON.parse(localStorage.getItem('stk_idcfg_'+(window.STK_TENANT||''))||'null');if(s)Object.keys(d).forEach(function(k){if(s[k]!==undefined)d[k]=s[k]})}catch(e){}return d}
function idCfgSave(c){try{localStorage.setItem('stk_idcfg_'+(window.STK_TENANT||''),JSON.stringify(c))}catch(e){}}
/* the people behind each tab. key is the photo key; q is the QR text */
function idPeople(kind){
  var out=[],yr=function(v){return v?String(v).slice(0,4):''};
  if(kind==='staff'){staffList().filter(function(s){return s.active!==false}).forEach(function(s){out.push({id:'sf:'+s.id,pk:'sf_'+s.id,kind:'staff',name:s.name,no:s.code||'',grp:s.deptId||'',l1:deptName(s.deptId),l2:s.title||'',yr:yr(s.start),q:'STKI:SF:'+(s.code||s.id),title:'STAFF'})})}
  else if(kind==='welfare'){if(!hasMod('welfare'))return out;wfMemList().filter(function(m){return m.status==='active'}).forEach(function(m){var s=S.staff[m.emp];if(!s)return;out.push({id:'wf:'+m.emp,pk:'sf_'+m.emp,kind:'welfare',name:s.name,no:s.code||'',grp:s.deptId||'',l1:deptName(s.deptId),l2:'Welfare member',yr:yr(m.joined),q:'STKI:WF:'+(s.code||s.id),title:'WELFARE MEMBER'})})}
  else if(hasMod('school')&&S.pu){
    var cl=S.sc.cl,A=scCfg().acts;
    scStudents('',false).forEach(function(s){
      var c=cl[s.cls]||{},base={pk:s.id,name:s.name,no:s.adm||'',grp:s.cls||'',l1:c.name||'',l2:(s.boarding===true?'Boarder':'Day scholar'),yr:s.yr||'',dob:s.dob||'',upi:s.upi||'',guardian:s.guardian||'',phone:s.phone||'',level:c.level||''};
      if(kind==='student')out.push(Object.assign({id:'st:'+s.id,kind:'student',q:'STKI:ST:'+(s.adm||s.id),title:'STUDENT'},base));
      else (s.acts||[]).forEach(function(aid){var a=A.filter(function(x){return x.id===aid})[0];if(a)out.push(Object.assign({},base,{id:'cl:'+aid+':'+s.id,kind:'club',club:a.name,grp:aid,q:'STKI:CL:'+(s.adm||s.id)+':'+aid,title:'CLUB MEMBER'}))})});
  }
  return out.sort(function(a,b){return String(a.name).localeCompare(b.name)});
}
function idGroups(kind){
  if(kind==='staff'||kind==='welfare')return {label:'All departments',list:Object.keys(S.depts).map(function(k){return S.depts[k]}).sort(function(a,b){return a.name.localeCompare(b.name)}).map(function(d){return [d.id,d.name]})};
  if(kind==='student')return {label:'All classes',list:scClasses().map(function(c){return [c.id,c.name]})};
  return {label:'All clubs',list:scCfg().acts.map(function(a){return [a.id,a.name]})};
}
function vIdCards(){
  idSubscribe();
  if(!ui.tab.idk||!ID_KINDS.some(function(k){return k[0]===ui.tab.idk}))ui.tab.idk='staff';
  var kind=ui.tab.idk,tabs=ID_KINDS.filter(function(k){return k[0]==='staff'||(k[0]==='welfare'?hasMod('welfare'):hasMod('school'))});
  var g=idGroups(kind),grp=ui.idG&&g.list.some(function(x){return x[0]===ui.idG})?ui.idG:'',q=String(ui.idQ||'').toLowerCase();
  var L=idPeople(kind).filter(function(p){return (!grp||p.grp===grp)&&(!q||(p.name+' '+p.no).toLowerCase().indexOf(q)>-1)});
  ui.idSel=ui.idSel||{};var nsel=L.filter(function(p){return ui.idSel[p.id]}).length,nph=L.filter(function(p){return idPhoto(p.pk)}).length;
  var rows=L.map(function(p){var ph=idPhoto(p.pk);return '<tr><td><input type="checkbox" data-act="idTog" data-id="'+esc(p.id)+'" aria-label="Select '+esc(p.name)+'"'+(ui.idSel[p.id]?' checked':'')+'></td><td>'+(ph?'<img class="idthumb" src="'+ph+'" alt="">':'<span class="idthumb none">No photo</span>')+'</td><td><b>'+esc(p.name)+'</b><small>'+esc(p.no)+(p.club?' · '+esc(p.club):'')+'</small></td><td>'+esc(p.l1)+'<small>'+esc(p.l2)+'</small></td><td style="text-align:right"><button class="btn sm" data-act="idPhoto" data-pk="'+esc(p.pk)+'" data-n="'+esc(p.name)+'">'+(ph?'Change photo':'Add photo')+'</button><button class="btn sm" data-act="idOne" data-id="'+esc(p.id)+'">Print</button></td></tr>'}).join('');
  var nores=kind==='student'||kind==='club'?(hasMod('school')?'No students to show. Add them under Academics, Classes.':'Turn on the Academics module to print student and club cards.'):'No one to show.';
  return head('ID cards and name tags','Staff, students, club members and welfare members, with passport photo and QR code',opsTabs('idk',tabs.map(function(k){return k}),kind))+
   '<div class="card"><h2>'+esc((ID_KINDS.filter(function(k){return k[0]===kind})[0]||[0,''])[1])+'<small>'+L.length+' shown · '+nph+' with photo · '+nsel+' selected</small></h2>'+
   '<div class="filters"><select data-bind="idG" aria-label="Filter"><option value="">'+esc(g.label)+'</option>'+opts(g.list,grp,function(x){return x[0]},function(x){return x[1]})+'</select><input data-bind="idQ" type="search" placeholder="Search name or number" value="'+esc(ui.idQ||'')+'" aria-label="Search">'+
   '<button class="btn" data-act="idAll">Select all shown</button><button class="btn" data-act="idNone">Clear</button><button class="btn" data-act="idBulk">Add many photos</button><button class="btn primary" data-act="idPrint"'+(nsel?'':' disabled')+'>Print selected ('+nsel+')</button></div>'+
   (L.length?tbl(['','Photo','Name and number',kind==='staff'||kind==='welfare'?'Department and title':'Class and type',''],[rows]):'<p class="sub">'+nores+'</p>')+
   '<p class="sub">Tip: photos are shrunk to passport size when added, so a phone picture is fine. Cards print on A4 in ID size, nine to a sheet, front and back.</p></div>';
}
/* ---------- photos ---------- */
function idShrink(file){
  return new Promise(function(ok,no){
    var url=URL.createObjectURL(file),im=new Image();
    im.onerror=function(){URL.revokeObjectURL(url);no(new Error('That file is not a picture.'))};
    im.onload=function(){
      try{var W=200,H=250,c=document.createElement('canvas');c.width=W;c.height=H;var x=c.getContext('2d'),r=W/H,sw=im.width,sh=im.height,cw=sw,ch=sw/r;if(ch>sh){ch=sh;cw=sh*r}
        x.fillStyle='#fff';x.fillRect(0,0,W,H);x.drawImage(im,(sw-cw)/2,(sh-ch)/3,cw,ch,0,0,W,H);URL.revokeObjectURL(url);ok(c.toDataURL('image/jpeg',0.72))}catch(e){no(e)}};
    im.src=url;
  });
}
function idPickFile(multi){return new Promise(function(ok){var i=document.createElement('input');i.type='file';i.accept='image/*';if(multi)i.multiple=true;else i.setAttribute('capture','user');i.style.display='none';document.body.appendChild(i);i.onchange=function(){var f=[].slice.call(i.files||[]);i.remove();ok(f)};i.click()})}
async function idSetPhoto(pk,file){var ph=await idShrink(file);await put('idp/'+pk,{ph:ph,at:Date.now()})}
async function idBulkPhotos(){
  var files=await idPickFile(true);if(!files.length)return;
  var all=idPeople('staff').concat(idPeople('student')),by={};all.forEach(function(p){if(p.no)by[p.no.toLowerCase().replace(/[^a-z0-9]/g,'')]=p});
  var ok=0,miss=[];toast('Adding '+files.length+' photos…');
  for(var i=0;i<files.length;i++){var f=files[i],k=f.name.replace(/\.[^.]+$/,'').toLowerCase().replace(/[^a-z0-9]/g,''),p=by[k];
    if(!p){miss.push(f.name);continue}
    try{await idSetPhoto(p.pk,f);ok++}catch(e){miss.push(f.name)}}
  toast(ok+' photo(s) added.'+(miss.length?' Not matched: '+miss.slice(0,5).join(', ')+(miss.length>5?' and '+(miss.length-5)+' more':'')+'. Name each file after the admission or staff number.':''));
}
/* ---------- the cards ---------- */
function idLines(p){
  var r=[];
  if(p.kind==='student'){r.push(['Adm No',p.no]);r.push(['Class',p.l1]);if(p.yr)r.push(['Admitted',p.yr]);r.push(['',p.l2])}
  else if(p.kind==='club'){r.push(['Club',p.club]);r.push(['Adm No',p.no]);r.push(['Class',p.l1]);if(p.yr)r.push(['Admitted',p.yr])}
  else if(p.kind==='welfare'){r.push(['Staff No',p.no]);r.push(['Dept',p.l1]);if(p.yr)r.push(['Member since',p.yr])}
  else{r.push(['Staff No',p.no]);r.push(['Dept',p.l1]);if(p.l2)r.push(['Title',p.l2]);if(p.yr)r.push(['Joined',p.yr])}
  return r.filter(function(x){return x[1]});
}
function idFront(p,c,tag){
  var ph=idPhoto(p.pk);
  return '<div class="idc'+(tag?' tag':'')+'"><div class="idh">'+logoTag('idlogo')+'<div><b>'+esc(S.cfg.org||'')+'</b><span>'+esc(p.title)+(tag?'':' ID CARD')+'</span></div></div>'+
   '<div class="idb"><div class="idph">'+(ph?'<img src="'+ph+'" alt="">':'<i>PHOTO</i>')+'</div><div class="idi"><div class="idn">'+esc(p.name)+'</div>'+idLines(p).map(function(x){return '<div class="idl">'+(x[0]?'<span>'+esc(x[0])+'</span>':'')+esc(x[1])+'</div>'}).join('')+'</div><div class="idq">'+QR.svg(p.q,tag?64:60)+'</div></div></div>';
}
function idBack(p,c){
  var r=[];
  if(p.kind==='student'||p.kind==='club'){if(p.dob)r.push(['Date of birth',fmtDate(p.dob,{day:'numeric',month:'short',year:'numeric'})]);if(p.upi)r.push(['UPI / NEMIS',p.upi]);if(p.guardian)r.push(['Parent / guardian',p.guardian]);if(p.phone)r.push(['Emergency phone',p.phone]);if(p.kind==='student'&&p.level)r.push(['Level',p.level])}
  r.push(['Valid until',c.valid||'']);
  return '<div class="idc back"><div class="idh slim"><b>'+esc(S.cfg.org||'')+'</b></div><div class="idbk">'+r.filter(function(x){return x[1]}).map(function(x){return '<div class="idl"><span>'+esc(x[0])+'</span>'+esc(x[1])+'</div>'}).join('')+
   '<p class="idret">'+esc(c.ret?'If found, please return to: '+c.ret:'If found, please return this card to the school or office.')+'</p></div><div class="idsig"><div class="line"></div>'+esc(c.sign||'Authorised signature')+'</div><div class="idf">'+esc(DEVLINE)+'</div></div>';
}
function idSheet(list,c){
  var tag=c.layout==='tag',per=9,pages=[],i;
  for(i=0;i<list.length;i+=per)pages.push(list.slice(i,i+per));
  var foot='<div class="idfoot">'+esc(DEVLINE)+'</div>',html='';
  pages.forEach(function(pg){
    html+='<div class="idpage"><div class="idgrid">'+pg.map(function(p){return idFront(p,c,tag)}).join('')+'</div>'+foot+'</div>';
    if(c.layout==='card'){
      var bk=pg.map(function(p){return idBack(p,c)});
      if(c.mirror){var m=[];for(var r=0;r<bk.length;r+=3){var row=bk.slice(r,r+3);while(row.length<3)row.push('<div class="idc blank"></div>');m=m.concat(row.reverse())}bk=m}
      html+='<div class="idpage"><div class="idgrid">'+bk.join('')+'</div>'+foot+'</div>';
    }
  });
  return html;
}
function idPrintDlg(list){
  var c=idCfg(),noph=list.filter(function(p){return !idPhoto(p.pk)}).length;
  openModal('Print '+list.length+' card'+(list.length===1?'':'s'),(noph?'<div class="note"><span>'+noph+' of these have no photo yet. They print with an empty photo box.</span></div>':'')+
   '<label class="f">Layout<select name="layout"><option value="card"'+(c.layout==='card'?' selected':'')+'>ID card, front and back</option><option value="front"'+(c.layout==='front'?' selected':'')+'>ID card, front only</option><option value="tag"'+(c.layout==='tag'?' selected':'')+'>Name tag, front only</option></select></label>'+
   '<label class="f">Valid until<input name="valid" maxlength="30" value="'+esc(c.valid)+'"></label>'+
   '<label class="f">Return address or phone (back of card)<input name="ret" maxlength="90" value="'+esc(c.ret)+'" placeholder="P.O. Box 1, Town · 07xx xxx xxx"></label>'+
   '<label class="f">Signatory (under the signature line)<input name="sign" maxlength="50" value="'+esc(c.sign)+'" placeholder="Principal / Director"></label>'+
   '<label class="f" style="flex-direction:row;gap:8px;align-items:center"><input type="checkbox" name="mirror"'+(c.mirror?' checked':'')+'> Mirror the backs for double-sided printing</label>',
   async function(fd){
     var n={layout:fd.get('layout'),valid:String(fd.get('valid')||'').trim(),ret:String(fd.get('ret')||'').trim(),sign:String(fd.get('sign')||'').trim(),mirror:!!fd.get('mirror')};
     idCfgSave(n);closeModal();
     $('#printsheet').innerHTML='<div class="idsheet">'+idSheet(list,n)+'</div>';
     try{window.print()}catch(e){toast('Printing is not available in this view.')}
     setTimeout(function(){$('#printsheet').innerHTML=''},2500);
   },{ok:'Print'});
}
document.addEventListener('click',async function(ev){
  var b=ev.target.closest('[data-act^="id"]');if(!b)return;var a=b.dataset.act;
  if(['idTog','idAll','idNone','idPhoto','idOne','idPrint','idBulk'].indexOf(a)<0)return;
  try{
    if(a==='idTog'){ui.idSel=ui.idSel||{};if(b.checked)ui.idSel[b.dataset.id]=1;else delete ui.idSel[b.dataset.id];render()}
    else if(a==='idAll'||a==='idNone'){var kind=ui.tab.idk||'staff',g=ui.idG||'',q=String(ui.idQ||'').toLowerCase();ui.idSel=ui.idSel||{};idPeople(kind).filter(function(p){return (!g||p.grp===g)&&(!q||(p.name+' '+p.no).toLowerCase().indexOf(q)>-1)}).forEach(function(p){if(a==='idAll')ui.idSel[p.id]=1;else delete ui.idSel[p.id]});render()}
    else if(a==='idPhoto'){var f=await idPickFile(false);if(!f.length)return;await idSetPhoto(b.dataset.pk,f[0]);toast('Photo saved for '+b.dataset.n+'.')}
    else if(a==='idBulk')await idBulkPhotos();
    else if(a==='idOne'){var one=idPeople(ui.tab.idk||'staff').filter(function(p){return p.id===b.dataset.id});if(one.length)idPrintDlg(one)}
    else if(a==='idPrint'){var sel=idPeople(ui.tab.idk||'staff').filter(function(p){return ui.idSel&&ui.idSel[p.id]});if(!sel.length){toast('Select at least one person.');return}idPrintDlg(sel)}
  }catch(e){fail(e)}
});
