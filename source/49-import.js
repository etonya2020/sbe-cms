/* ---- Import from a file (CSV, tab-separated text, Excel "save as CSV", or a JSON list) ----
   The file is read in the browser, the columns are matched by their headings, the first rows are shown for checking, and the rows are sent in batches.
   Each row is checked on its own: good rows are added, bad rows are listed with the reason, and nothing is added twice by mistake (duplicates are refused). */
function impNorm(s){return String(s==null?'':s).toLowerCase().replace(/[^a-z0-9]/g,'')}
function impParse(text){
  text=String(text||'').replace(/^﻿/,'').trim();if(!text)return [];
  if(text[0]==='['||text[0]==='{'){try{var j=JSON.parse(text);if(!Array.isArray(j))j=j.rows||j.data||j.tenants||j.members||j.workers||[];return j.filter(function(x){return x&&typeof x==='object'})}catch(e){}}
  var first=text.split(/\r?\n/)[0],dl=(first.split('\t').length>first.split(',').length)?'\t':(first.split(';').length>first.split(',').length?';':',');
  var rows=[],row=[],cur='',q=false;
  for(var i=0;i<text.length;i++){var c=text[i];
    if(q){if(c==='"'){if(text[i+1]==='"'){cur+='"';i++}else q=false}else cur+=c}
    else if(c==='"')q=true;else if(c===dl){row.push(cur);cur=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cur);cur='';if(row.some(function(x){return x.trim()}))rows.push(row);row=[]}else cur+=c}
  row.push(cur);if(row.some(function(x){return x.trim()}))rows.push(row);
  if(rows.length<2)return [];var head=rows[0].map(impNorm);
  return rows.slice(1).map(function(r){var o={};head.forEach(function(h,i){if(h)o[h]=(r[i]||'').trim()});return o})
}
function impMap(rows,fields){
  var keys={};rows.slice(0,50).forEach(function(r){Object.keys(r).forEach(function(k){keys[k]=1})});
  var map={};fields.forEach(function(f){var al=[impNorm(f.k),impNorm(f.label)].concat((f.aliases||[]).map(impNorm));var hit=Object.keys(keys).filter(function(k){return al.indexOf(k)>=0})[0];if(hit)map[f.k]=hit});
  return map
}
function impOpen(kind){
  var spec=IMP_SPECS[kind];if(!spec)return;var st={rows:[],map:{}};
  openModal(spec.title,'<p class="sub">'+spec.note+'</p><p class="sub"><b>Columns:</b> '+spec.fields.map(function(f){return esc(f.label)+(f.req?'*':'')}).join(', ')+'. The first line of the file must name the columns; the order does not matter and extra columns are ignored.</p><label class="f">Choose the file<input type="file" id="impFile" accept=".csv,.tsv,.txt,.json"></label><label class="f">Or paste the rows here (with the heading line)<textarea id="impText" rows="5" style="width:100%"></textarea></label><div id="impPrev"></div>',async function(){
    if(!st.rows.length){toast('Choose a file or paste the rows first.');return 'keep'}
    var done=0,errs=[];
    for(var i=0;i<st.rows.length;i+=200){var part=st.rows.slice(i,i+200).map(function(r){var o={};spec.fields.forEach(function(f){var h=st.map[f.k];if(h&&r[h]!=null&&String(r[h]).trim()!=='')o[f.k]=r[h]});return spec.fix?spec.fix(o):o});
      var j=await spec.post(part);done+=j.added;(j.errors||[]).forEach(function(e){errs.push('Row '+(i+e.row)+': '+e.msg)})}
    if(spec.after)spec.after();
    if(errs.length){openModal('Imported '+done+' · '+errs.length+' not added','<p class="sub">Fix these rows in the file and import them again; the rows already added will be refused as duplicates.</p><ul>'+errs.slice(0,60).map(function(e){return '<li>'+esc(e)+'</li>'}).join('')+'</ul>',null,{});return 'keep'}
    toast(done+' added.')
  },{ok:'Import',wide:true});
  var show=function(text){st.rows=impParse(text);st.map=impMap(st.rows,spec.fields);var el=document.getElementById('impPrev');if(!el)return;
    if(!st.rows.length){el.innerHTML='<p class="sub">No rows found. Check that the first line has the column names.</p>';return}
    var miss=spec.fields.filter(function(f){return f.req&&!st.map[f.k]}).map(function(f){return f.label});
    el.innerHTML='<p class="sub"><b>'+st.rows.length+' rows found.</b> '+(miss.length?'<span style="color:#b00">Missing column: '+esc(miss.join(', '))+'.</span> ':'')+'Columns matched: '+esc(spec.fields.filter(function(f){return st.map[f.k]}).map(function(f){return f.label}).join(', ')||'none')+'.</p>'+tbl(spec.fields.filter(function(f){return st.map[f.k]}).map(function(f){return f.label}),[st.rows.slice(0,6).map(function(r){return '<tr>'+spec.fields.filter(function(f){return st.map[f.k]}).map(function(f){return '<td>'+esc(r[st.map[f.k]]||'')+'</td>'}).join('')+'</tr>'}).join('')]);
    if(miss.length)st.rows=[]};
  var fi=document.getElementById('impFile'),tx=document.getElementById('impText');
  if(fi)fi.onchange=function(){var f=fi.files[0];if(!f)return;if(f.size>3e6){toast('The file is too big. Split it.');return}var r=new FileReader();r.onload=function(){show(String(r.result))};r.readAsText(f)};
  if(tx)tx.oninput=function(){show(tx.value)}
}
var IMP_SPECS={
  tenants:{title:'Import tenants from a file',note:'Add many tenants at once from a spreadsheet saved as CSV, or a list exported from another system.',post:function(rows){return rtPost('tenant-import',{rows:rows})},after:function(){RT.d={};sched()},
    fields:[{k:'name',label:'Name',req:1,aliases:['fullname','tenant','tenantname']},{k:'phone',label:'Phone',req:1,aliases:['mobile','tel','telephone','phonenumber','msisdn']},{k:'idNo',label:'ID number',req:1,aliases:['id','nationalid','idnumber','passport','idno']},{k:'email',label:'Email'},{k:'kin',label:'Next of kin',aliases:['nextofkin']},{k:'kinPhone',label:'Kin phone',aliases:['nextofkinphone']},{k:'employer',label:'Employer'},{k:'address',label:'Address'},{k:'note',label:'Note',aliases:['notes','remarks']}]},
  members:{title:'Import chama members from a file',note:'Add many members at once. Members get an M-Pesa payout to their phone number.',post:function(rows){return impEach(rows,function(r){return cmPost('mem-add',{data:r})})},after:function(){cmReset()},
    fields:[{k:'name',label:'Name',req:1,aliases:['fullname','member','membername']},{k:'idno',label:'ID number',req:1,aliases:['id','nationalid','idnumber','passport']},{k:'phone',label:'Phone',aliases:['mobile','tel','telephone','phonenumber','msisdn']}],
    fix:function(o){o.pay={type:'mpesa',acc:o.phone||''};return o}},
  workers:{title:'Import workers from a file',note:'Casual, temporary, contract, permanent or family workers with their usual rate.',post:function(rows){return bzPost('worker-import',{rows:rows.map(function(r){return {data:r}}).map(function(x){return x.data})})},after:function(){bzReset()},
    fields:[{k:'name',label:'Name',req:1,aliases:['fullname','worker']},{k:'kind',label:'Type',aliases:['workertype','category']},{k:'phone',label:'Phone',aliases:['mobile','tel']},{k:'idNo',label:'ID number',aliases:['id','nationalid','idnumber']},{k:'rate',label:'Rate',aliases:['pay','dailyrate','wage']},{k:'unit',label:'Per (day, hour…)',aliases:['per','unit']},{k:'note',label:'Note'}]},
  household:{title:'Import household members from a file',note:'Spouses, children, parents or beneficiaries of the household.',post:function(rows){return bzPost('member-import',{rows:rows})},after:function(){bzReset()},
    fields:[{k:'name',label:'Name',req:1,aliases:['fullname']},{k:'rel',label:'Relation',aliases:['relationship']},{k:'phone',label:'Phone',aliases:['mobile']},{k:'school',label:'School',aliases:['college']},{k:'note',label:'Note'}]},
  owners:{title:'Import owners, directors and beneficiaries',note:'People with a stake who do not clock in. Roles: owner, director, shareholder, partner, investor, landlord, trustee, beneficiary. Leave Scope blank for all projects, or type “rental”.',post:function(rows){return bzPost('sh-import',{rows:rows})},after:function(){bzReset();if(typeof RT!=='undefined')RT.d.sk=null},
    fields:[{k:'name',label:'Name',req:1,aliases:['fullname']},{k:'role',label:'Role'},{k:'share',label:'Share %',aliases:['share','percent','percentage']},{k:'scope',label:'Scope'},{k:'fee',label:'Fee %',aliases:['managementfee']},{k:'phone',label:'Phone',aliases:['mobile']},{k:'email',label:'Email'},{k:'idNo',label:'ID number',aliases:['id','nationalid']},{k:'bank',label:'Bank or M-Pesa'},{k:'acc',label:'Account',aliases:['accountnumber']},{k:'note',label:'Note'}]}
};
async function impEach(rows,one){var out={added:0,errors:[]};for(var i=0;i<rows.length;i++){try{await one(rows[i]);out.added++}catch(e){out.errors.push({row:i+1,msg:e.message||'Invalid row'})}}return out}
document.addEventListener('click',function(ev){var b=ev.target.closest('[data-act="impOpen"]');if(b)impOpen(b.dataset.k)});
