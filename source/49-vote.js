/* ================= elections and voting: setup, nominations, voter roll, ballots, counting, ranking, announcing ================= */
S.vt={ev:{},nm:{},ld:{}};var vtSubbed=0,vtX={roll:{},tally:{},meta:null,mine:null,slips:{},busy:{}};
var VT_KINDS=[['student','Student leaders (prefects, councils)'],['class','Class representatives (parents)'],['club','Club or society leaders'],['welfare','Welfare committee'],['staff','Staff representatives'],['exec','Executive (voted by the chosen leaders)'],['custom','Other']];
var VT_STATUS={draft:['Draft','off'],nomination:['Nominations open','pend'],voting:['Voting open','on'],closed:['Voting closed','pend'],published:['Results announced','on']};
var VT_SRC=[['students','Students'],['parents','Parents (one vote per student)'],['staff','Staff'],['welfare','Welfare members'],['club','Club members'],['elected','Leaders elected in an earlier election']];
var VT_TEMPLATES={student:{v:'students',c:'students',posts:'Head prefect | 1\nDeputy head prefect | 1\nAcademic prefect | 1\nGames captain | 1\nDining hall prefect | 2'},
 class:{v:'parents',c:'parents',posts:'Class representative | 1'},club:{v:'club',c:'club',posts:'Chairperson | 1\nVice chairperson | 1\nSecretary | 1\nTreasurer | 1'},
 welfare:{v:'welfare',c:'welfare',posts:'Chairperson | 1\nVice chairperson | 1\nSecretary | 1\nTreasurer | 1\nCommittee members | 3'},staff:{v:'staff',c:'staff',posts:'Staff representative | 1'},
 exec:{v:'elected',c:'elected',posts:'President | 1\nVice president | 1\nSecretary | 1'},custom:{v:'students',c:'students',posts:''}};
function vtAccess(){return hasMod('elections')&&!!sess}
function vtOfficer(){return hasMod('elections')&&hasRight('elections')}
function vtSubscribe(){if(vtSubbed||!vtAccess())return;vtSubbed=1;db.collection('vote').onSnapshot(function(q){var m=mapDocs(q),o={ev:{},nm:{},ld:{}};Object.keys(m).forEach(function(k){var d=m[k];if(o[d.t])o[d.t][k]=d});S.vt=o;sched()},function(){})}
function vtModal(t,b,fn,o){return openModal(t,b,fn?async function(fd){try{var r=await fn(fd);if(r!=='keep')closeModal()}catch(e){toast(e.message)}}:null,o)}
async function vtPost(act,body){var r=await fetch('/api/vote/'+act,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body||{})});var j=await r.json().catch(function(){return {}});if(!r.ok)throw new Error((j.error&&j.error.message)||'The elections service said no.');if(act!=='roll'&&act!=='people'&&act!=='meta'&&window.stkSetMe)window.stkSetMe(window.__stkMe);return j}
function vtEvs(){return Object.keys(S.vt.ev).map(function(k){return S.vt.ev[k]}).sort(function(a,b){return (b.at||0)-(a.at||0)})}
function vtNoms(ev){return Object.keys(S.vt.nm).map(function(k){return S.vt.nm[k]}).filter(function(n){return n.ev===ev}).sort(function(a,b){return String(a.name).localeCompare(b.name)})}
function vtPill(s){var p=VT_STATUS[s]||['?','off'];return '<span class="pill '+p[1]+'"><i></i>'+p[0]+'</span>'}
function vtSrcName(c){var n=(VT_SRC.filter(function(x){return x[0]===c.src})[0]||['','?'])[1],f=[];if(c.cls&&c.cls.length)f.push(c.cls.map(function(id){return ((vtX.meta&&vtX.meta.classes||[]).filter(function(x){return x.id===id})[0]||{name:id}).name}).join(', '));if(c.levels&&c.levels.length)f.push(c.levels.join(', '));if(c.club)f.push(((vtX.meta&&vtX.meta.clubs||[]).filter(function(x){return x.id===c.club})[0]||{name:c.club}).name);if(c.depts&&c.depts.length)f.push(c.depts.map(function(id){return deptName(id)}).join(', '));if(c.src==='elected'&&c.ev&&S.vt.ev[c.ev])f.push(S.vt.ev[c.ev].title);return n+(f.length?' ('+f.join('; ')+')':'')}
function vtMeta(){if(vtX.meta||vtX.busy.meta||!vtOfficer())return;vtX.busy.meta=1;vtPost('meta').then(function(j){vtX.meta=j;vtX.busy.meta=0;sched()}).catch(function(e){vtX.busy.meta=0;toast(e.message)})}
function vtLoadRoll(id,force){if((vtX.roll[id]&&!force)||vtX.busy['r'+id])return;vtX.busy['r'+id]=1;vtPost('roll',{ev:id}).then(function(j){vtX.roll[id]=j.roll;vtX.busy['r'+id]=0;sched()}).catch(function(e){vtX.busy['r'+id]=0;vtX.roll[id]=[];toast(e.message)})}
function vtLoadTally(id,force){var e=S.vt.ev[id];if(!e||['closed','published'].indexOf(e.status)<0)return;if((vtX.tally[id]&&!force)||vtX.busy['t'+id])return;vtX.busy['t'+id]=1;vtPost('tally',{ev:id}).then(function(j){vtX.tally[id]=j.tally;vtX.busy['t'+id]=0;sched()}).catch(function(er){vtX.busy['t'+id]=0;toast(er.message)})}
function vtRefresh(id){delete vtX.roll[id];delete vtX.tally[id];vtLoadRoll(id,true);vtLoadTally(id,true)}
function vElections(){
  vtSubscribe();var off=vtOfficer(),tabs=off?[['list','Elections'],['vote','Vote'],['lead','Leaders']]:[['vote','Vote'],['lead','Leaders'],['pub','Results']],tab=ui.tab.vt;
  if(!tabs.some(function(t){return t[0]===tab}))tab=tabs[0][0];
  if(off&&tab==='list'&&ui.vtEv&&S.vt.ev[ui.vtEv])return vtDetail(S.vt.ev[ui.vtEv]);
  if(off)vtMeta();
  return head('Elections and voting','Nominations, secret ballots, counting and results',opsTabs('vt',tabs,tab))+({list:vtList,vote:vtVoteTab,lead:vtLeaders,pub:vtResultsTab}[tab])();
}
function vtList(){
  var L=vtEvs();
  var rows=L.map(function(e){var n=vtNoms(e.id).filter(function(x){return x.status==='approved'}).length;return '<tr><td><b>'+esc(e.title)+'</b><small>'+esc((VT_KINDS.filter(function(k){return k[0]===e.kind})[0]||[0,'Election'])[1])+(e.year?' · '+esc(e.year):'')+'</small></td><td>'+esc(vtSrcName(e.voters))+'</td><td class="num">'+e.posts.length+'</td><td class="num">'+n+'</td><td>'+vtPill(e.status)+'</td><td><button class="btn sm primary" data-act="vtOpen" data-id="'+esc(e.id)+'">Manage</button></td></tr>'}).join('');
  return '<div class="actions"><button class="btn primary" data-act="vtNew">New election</button></div>'+
   '<div class="stats">'+stat('Elections',L.length,'set up')+stat('Nominations open',L.filter(function(e){return e.status==='nomination'}).length,'')+stat('Voting open',L.filter(function(e){return e.status==='voting'}).length,'')+stat('Announced',L.filter(function(e){return e.status==='published'}).length,'')+'</div>'+
   (rows?tbl(['Election','Voters','#Posts','#Nominees','Stage',''],[rows]):'<div class="card empty"><h2>No elections yet</h2><p>Press New election, choose the kind, and the voters and posts are filled in for you.</p></div>')+
   '<p class="sub">Every person on a voter roll can vote once. Students and parents vote with their own code on the voting page; staff and welfare members vote after signing in.</p>';
}
/* ---------- one election ---------- */
function vtDetail(e){
  var tabs=[['setup','Setup'],['nom','Nominations'],['roll','Voters'],['res','Results'],['log','Activity']],tab=ui.tab.vtd;
  if(!tabs.some(function(t){return t[0]===tab}))tab='setup';
  return head(esc(e.title),vtPill(e.status)+' '+esc(vtSrcName(e.voters)),'<button class="btn" data-act="vtBack">All elections</button>'+opsTabs('vtd',tabs,tab))+({setup:vtSetupTab,nom:vtNomTab,roll:vtRollTab,res:vtResTab,log:vtLogTab}[tab])(e);
}
function vtSteps(e){
  var s=['draft','nomination','voting','closed','published'],i=s.indexOf(e.status);
  return '<div class="seg" role="list" style="margin:8px 0">'+s.map(function(x,k){return '<span class="pill '+(k<i?'on':k===i?'pend':'off')+'" role="listitem"><i></i>'+(k+1)+'. '+VT_STATUS[x][0]+'</span>'}).join(' ')+'</div>';
}
function vtSetupTab(e){
  var a='';
  if(e.status==='draft')a+='<button class="btn primary" data-act="vtStage" data-id="'+esc(e.id)+'" data-to="nomination">Open nominations</button> ';
  if(e.status==='nomination')a+='<button class="btn" data-act="vtStage" data-id="'+esc(e.id)+'" data-to="draft">Back to draft</button> <button class="btn primary" data-act="vtOpenVoting" data-id="'+esc(e.id)+'">Close nominations and open voting</button> ';
  if(e.status==='voting')a+='<button class="btn primary" data-act="vtClose" data-id="'+esc(e.id)+'">Close voting</button> <button class="btn" data-act="vtAddVoters" data-id="'+esc(e.id)+'">Add late voters</button> ';
  if(e.status==='closed')a+='<button class="btn" data-act="vtReopen" data-id="'+esc(e.id)+'">Reopen voting</button> <button class="btn primary" data-act="vtPublish" data-id="'+esc(e.id)+'">Announce results</button> ';
  if(e.status==='published')a+='<button class="btn" data-act="vtNotice" data-id="'+esc(e.id)+'">Print announcement</button> <button class="btn" data-act="vtUnpub" data-id="'+esc(e.id)+'">Withdraw announcement</button> ';
  a+='<button class="btn" data-act="vtEdit" data-id="'+esc(e.id)+'">'+(['draft','nomination'].indexOf(e.status)>-1?'Edit setup':'Edit details')+'</button>';
  if(['draft','nomination'].indexOf(e.status)>-1)a+=' <button class="btn warn" data-act="vtDel" data-id="'+esc(e.id)+'">Delete</button>';
  var posts=e.posts.map(function(p){return '<tr><td><b>'+esc(p.name)+'</b></td><td class="num">'+p.seats+'</td><td>'+esc(vtSrcName(p.cat))+'</td></tr>'}).join('');
  var fm=function(ms){return ms?dstr(ms)+' '+hmOf(ms):'Not set'};
  return '<div class="actions">'+a+'</div>'+vtSteps(e)+(e.desc?'<p class="sub">'+esc(e.desc)+'</p>':'')+
   '<div class="stats">'+stat('Posts',e.posts.length,'to fill')+stat('Voters',esc(vtSrcName(e.voters).split(' (')[0]),'who may vote')+stat('Voting starts',fm(e.from),'')+stat('Voting ends',fm(e.to),'')+'</div>'+
   tbl(['Post','#Seats','Candidates come from'],[posts])+
   '<p class="sub">'+(e.selfNom?'Staff may put themselves forward during nominations. ':'')+'The election officer enters and vets nominations. Each person may stand for one post. Counts stay hidden until voting is closed. Voter public page: <b>'+esc(vtPublicUrl())+'</b></p>';
}
function vtPublicUrl(){return location.origin+'/vote/'+(ST_SLUG()?'?c='+ST_SLUG():'')}
function ST_SLUG(){var m=/^\/c\/([a-z0-9-]+)/.exec(location.pathname);return m?m[1]:(new URLSearchParams(location.search).get('c')||'')}
function vtNomTab(e){
  var noms=vtNoms(e.id),can=vtOfficer()&&e.status==='nomination',a=can?'<div class="actions"><button class="btn primary" data-act="vtNom" data-id="'+esc(e.id)+'">Add a nomination</button></div>':'';
  if(e.status==='nomination'&&!vtOfficer()&&e.selfNom)a='<div class="actions"><button class="btn primary" data-act="vtNom" data-id="'+esc(e.id)+'">Put myself forward</button></div>';
  var pend=noms.filter(function(n){return n.status==='pending'}).length;
  return a+(pend?'<div class="note info"><span>'+pend+' nomination(s) wait for a decision.</span></div>':'')+e.posts.map(function(p){
    var L=noms.filter(function(n){return n.post===p.id}),rows=L.map(function(n){var b='';if(can){if(n.status!=='approved')b+='<button class="btn sm primary" data-act="vtVet" data-id="'+esc(n.id)+'" data-s="approved">Approve</button> ';if(n.status!=='rejected')b+='<button class="btn sm" data-act="vtVet" data-id="'+esc(n.id)+'" data-s="rejected">Reject</button> ';b+='<button class="btn sm warn" data-act="vtVet" data-id="'+esc(n.id)+'" data-s="remove">Remove</button>'}
      return '<tr><td><b>'+esc(n.name)+'</b><small>'+esc(n.cls||'')+(n.adm?' · '+esc(n.adm):'')+'</small></td><td>'+esc(n.proposer||'')+(n.seconder?'<small>Seconded by '+esc(n.seconder)+'</small>':'')+'</td><td>'+esc(n.manifesto||'')+'</td><td><span class="pill '+(n.status==='approved'?'on':n.status==='rejected'?'bad':'pend')+'"><i></i>'+esc(n.status==='approved'?'Approved':n.status==='rejected'?'Rejected':'Waiting')+'</span></td><td>'+b+'</td></tr>'}).join('');
    return '<h3 style="text-align:center">'+esc(p.name)+' <small>('+p.seats+' seat'+(p.seats>1?'s':'')+')</small></h3>'+(rows?tbl(['Nominee','Proposed by','Message to voters','Status',''],[rows]):'<div class="card empty"><p>No nominees yet.</p></div>');
  }).join('');
}
function vtRollTab(e){
  if(e.status==='draft'||e.status==='nomination')return '<div class="card empty"><h2>The voter roll is made when voting opens</h2><p>The system lists everyone in the voter category ('+esc(vtSrcName(e.voters))+') at that moment. Each person gets one vote.</p></div>';
  vtLoadRoll(e.id);var R=vtX.roll[e.id];if(!R)return '<p class="sub">Loading…</p>';
  var q=String(ui.vtQ||'').toLowerCase(),f=ui.vtF||'all',L=R.filter(function(r){return (f==='all'||(f==='yes'?r.voted:!r.voted))&&(!q||(r.name+' '+r.cls+' '+r.adm).toLowerCase().indexOf(q)>-1)}),v=R.filter(function(r){return r.voted}).length;
  var rows=L.slice(0,600).map(function(r){return '<tr><td><b>'+esc(r.name)+'</b><small>'+esc(r.child?'Parent of '+r.child:'')+'</small></td><td>'+esc(r.cls||'')+(r.adm?'<small>'+esc(r.adm)+'</small>':'')+'</td><td>'+esc(r.type==='staff'?'Staff':r.type==='parent'?'Parent':'Student')+'</td><td>'+(r.voted?'<span class="pill on"><i></i>Voted</span>':'<span class="pill off"><i></i>Not yet</span>')+'</td><td>'+(!r.voted&&r.type!=='staff'&&e.status==='voting'?'<button class="btn sm" data-act="vtReissue" data-id="'+esc(e.id)+'" data-k="'+esc(r.key)+'">New code</button>':'')+'</td></tr>'}).join('');
  return '<div class="actions"><button class="btn" data-act="vtRefresh" data-id="'+esc(e.id)+'">Refresh</button>'+(vtX.slips[e.id]?' <button class="btn primary" data-act="vtSlips" data-id="'+esc(e.id)+'">Ballot slips</button>':'')+'</div>'+
   '<div class="stats">'+stat('On the roll',R.length,'may vote')+stat('Voted',v,'')+stat('Turnout',(R.length?Math.round(v/R.length*1000)/10:0)+'%','')+stat('Not yet voted',R.length-v,'')+'</div>'+
   '<div class="filters"><input data-bind="vtQ" type="search" placeholder="Search name, class or number" value="'+esc(ui.vtQ||'')+'"><select data-bind="vtF"><option value="all"'+(f==='all'?' selected':'')+'>Everyone</option><option value="yes"'+(f==='yes'?' selected':'')+'>Voted</option><option value="no"'+(f==='no'?' selected':'')+'>Not yet voted</option></select></div>'+
   (rows?tbl(['Voter','Class','Type','Vote',''],[rows]):'<div class="card empty"><p>Nobody matches.</p></div>')+'<p class="sub">This list shows who has voted, never how they voted. Ballot slips with codes can be printed only right after voting opens or after you press New code for a person.</p>';
}
function vtResTab(e){
  if(['closed','published'].indexOf(e.status)<0)return '<div class="card empty"><h2>Counts stay hidden while voting is open</h2><p>Results, rankings and analysis appear after you close voting. This keeps the election fair for everyone.</p></div>';
  vtLoadTally(e.id);var T=vtX.tally[e.id];if(!T)return '<p class="sub">Counting…</p>';
  var a='<div class="actions"><button class="btn" data-act="vtRefresh" data-id="'+esc(e.id)+'">Recount</button> <button class="btn" data-act="vtNotice" data-id="'+esc(e.id)+'">Print results</button>'+(e.status==='closed'?' <button class="btn primary" data-act="vtPublish" data-id="'+esc(e.id)+'">Announce results</button>':'')+'</div>';
  var tn=T.turnout;
  return a+'<div class="stats">'+stat('Eligible voters',tn.eligible,'')+stat('Ballots cast',T.cast,'')+stat('Turnout',tn.pct+'%','')+stat('Ties to settle',T.unresolved,T.unresolved?'before announcing':'')+'</div>'+
   T.posts.map(function(p){
    var rows=p.rows.map(function(r){return '<tr><td class="num">'+r.rank+'</td><td><b>'+esc(r.name)+'</b><small>'+esc(r.cls)+'</small></td><td class="num">'+r.votes+'</td><td class="num">'+r.pct+'%</td><td>'+(r.win?'<span class="pill on"><i></i>Elected'+(r.unopposed?' unopposed':'')+'</span>':r.tied?'<span class="pill pend"><i></i>Tied</span>':'')+'</td></tr>'}).join('');
    var tie='';if(p.tie&&e.status==='closed')tie='<div class="note info"><span>Tie at '+p.tie.votes+' votes between '+esc(p.tie.names.join(', '))+'. '+p.tie.need+' place'+(p.tie.need>1?'s are':' is')+' left.</span><button class="btn sm primary" data-act="vtTie" data-id="'+esc(e.id)+'" data-p="'+esc(p.id)+'">Settle tie</button></div>';
    return '<h3 style="text-align:center">'+esc(p.name)+' <small>('+p.seats+' seat'+(p.seats>1?'s':'')+')</small></h3>'+tie+(rows?tbl(['#Rank','Candidate','#Votes','#Share','Result'],[rows]):'')+'<p class="sub">'+p.voted+' of '+T.cast+' ballots chose someone for this post; '+p.abstained+' left it blank.'+(p.margin!=null&&!p.unopposed?' Margin between first and second: '+p.margin+' vote'+(p.margin===1?'':'s')+'.':'')+'</p>'}).join('')+
   '<h3 style="text-align:center">Turnout</h3>'+vtGrp(tn.byType,'Voter type',function(x){return x==='staff'?'Staff':x==='parent'?'Parents':x==='student'?'Students':x})+(tn.byLevel.length>1||(tn.byLevel[0]&&tn.byLevel[0].name!=='—')?vtGrp(tn.byLevel,'Level'):'')+(tn.byClass.length>1||(tn.byClass[0]&&tn.byClass[0].name!=='—')?vtGrp(tn.byClass,'Class'):'');
}
function vtGrp(L,h,nm){return tbl([h,'#Eligible','#Voted','#Turnout'],[L.map(function(x){return '<tr><td>'+esc(nm?nm(x.name):x.name)+'</td><td class="num">'+x.eligible+'</td><td class="num">'+x.voted+'</td><td class="num">'+x.pct+'%</td></tr>'}).join('')])}
function vtLogTab(e){var rows=(e.log||[]).slice().reverse().map(function(l){return '<tr><td class="mono">'+esc(dstr(l.at)+' '+hmOf(l.at))+'</td><td>'+esc(l.by)+'</td><td>'+esc(l.a)+'</td></tr>'}).join('');return rows?tbl(['When','Who','What'],[rows]):'<div class="card empty"><p>Nothing yet.</p></div>'}
function vtLeaders(){
  var L=Object.keys(S.vt.ld).map(function(k){return S.vt.ld[k]}).sort(function(a,b){return (b.at||0)-(a.at||0)});
  if(!L.length)return '<div class="card empty"><h2>No announced leaders yet</h2><p>Leaders appear here when the results of an election are announced.</p></div>';
  return L.map(function(l){return '<h3 style="text-align:center">'+esc(l.title)+' <small>'+esc(dstr(l.at))+'</small></h3>'+tbl(['Post','Leader','Class','#Votes'],[l.leaders.map(function(x){return '<tr><td>'+esc(x.post)+'</td><td><b>'+esc(x.name)+'</b></td><td>'+esc(x.cls||'')+'</td><td class="num">'+(x.unopposed?'unopposed':x.votes)+'</td></tr>'}).join('')])}).join('');
}
/* ---------- voting (staff who are on a roll) ---------- */
function vtVoteTab(){
  if(!vtX.mine&&!vtX.busy.mine){vtX.busy.mine=1;vtPost('mine').then(function(j){vtX.mine=j.elections;vtX.busy.mine=0;sched()}).catch(function(e){vtX.busy.mine=0;vtX.mine=[];toast(e.message)})}
  if(!vtX.mine)return '<p class="sub">Loading…</p>';
  if(!vtX.mine.length)return '<div class="card empty"><h2>Nothing to vote on</h2><p>When an election is open and you are on its voter roll, it appears here. Students and parents vote on the voting page with their own code.</p></div>';
  return vtX.mine.map(function(m){return '<div class="card"><h2>'+esc(m.title)+'</h2>'+(m.desc?'<p>'+esc(m.desc)+'</p>':'')+(m.voted?'<p><span class="pill on"><i></i>You have voted. Thank you.</span></p>':m.open?'<button class="btn primary" data-act="vtBallot" data-id="'+esc(m.id)+'">Vote now</button>':'<p class="sub">Voting is not open at this time.</p>')+'</div>'}).join('');
}
function vtResultsTab(){
  var L=vtEvs().filter(function(e){return e.status==='published'});
  if(!L.length)return '<div class="card empty"><h2>No results announced yet</h2></div>';
  return L.map(function(e){return '<div class="card"><h2>'+esc(e.title)+'</h2><p class="sub">Announced '+esc(dstr(e.publishedAt))+'</p><button class="btn" data-act="vtPubRes" data-id="'+esc(e.id)+'">See the results</button></div>'}).join('');
}
async function vtBallotDlg(id){
  try{var j=await vtPost('ballot',{ev:id});if(j.voted){toast('You have already voted in this election.');return}
  var B=j.ballot;
  vtModal(B.title,'<div id="vtBallot">'+B.posts.map(function(p){return '<fieldset class="card" data-post="'+esc(p.id)+'" data-seats="'+p.seats+'"><legend><b>'+esc(p.name)+'</b> <small>choose '+(p.seats>1?'up to '+p.seats:'one')+'</small></legend>'+p.cands.map(function(c){return '<label class="chk" style="display:block;text-align:left;margin:6px 0"><input type="'+(p.seats>1?'checkbox':'radio')+'" name="p_'+esc(p.id)+'" value="'+esc(c.id)+'"> <b>'+esc(c.name)+'</b>'+(c.cls?' <small>'+esc(c.cls)+'</small>':'')+(c.manifesto?'<small style="display:block">'+esc(c.manifesto)+'</small>':'')+'</label>'}).join('')+'</fieldset>'}).join('')+'<p class="sub">Your vote is secret. It cannot be changed after you submit.</p></div>',async function(){
    var picks={};[].forEach.call(document.querySelectorAll('#vtBallot fieldset'),function(f){picks[f.dataset.post]=[].map.call(f.querySelectorAll('input:checked'),function(i){return i.value});if(picks[f.dataset.post].length>+f.dataset.seats)throw new Error('Choose at most '+f.dataset.seats+' for a post.')});
    var any=Object.keys(picks).some(function(k){return picks[k].length});if(!confirm(any?'Submit your vote? You cannot change it afterwards.':'You have not chosen anyone. Submit a blank ballot? You cannot vote again.'))return 'keep';
    await vtPost('cast',{ev:id,picks:picks});toast('Your vote has been recorded.');vtX.mine=null;sched()},{ok:'Submit my vote'})}
  catch(e){toast(e.message)}
}
async function vtPubResDlg(id){
  try{var r=await fetch('/api/vote/pub-results',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({ev:id})}),j=await r.json();if(!r.ok)throw new Error((j.error&&j.error.message)||'Not available');
  vtModal(j.title,vtResultHtml(j),null,{wide:true})}catch(e){toast(e.message)}
}
function vtResultHtml(j){return '<div class="pv">'+j.posts.map(function(p){return '<h3 style="text-align:center">'+esc(p.name)+'</h3>'+tbl(['#Rank','Candidate','#Votes','Result'],[p.rows.map(function(r){return '<tr><td class="num">'+r.rank+'</td><td><b>'+esc(r.name)+'</b><small>'+esc(r.cls||'')+'</small></td><td class="num">'+(r.votes==null?'':r.votes)+'</td><td>'+(r.win?'<b>Elected'+(p.unopposed?' unopposed':'')+'</b>':'')+'</td></tr>'}).join('')])}).join('')+'<p class="sub">Turnout: '+j.turnout.voted+' of '+j.turnout.eligible+' ('+j.turnout.pct+'%)</p></div>'}
/* ---------- forms ---------- */
function vtSel(name,list,cur,multi,none){return '<select name="'+name+'"'+(multi?' multiple size="5"':'')+'>'+(multi?'':'<option value="">'+esc(none||'Choose')+'</option>')+list.map(function(x){var sel=multi?(cur||[]).indexOf(x[0])>-1:cur===x[0];return '<option value="'+esc(x[0])+'"'+(sel?' selected':'')+'>'+esc(x[1])+'</option>'}).join('')+'</select>'}
function vtFilters(pfx,c){
  var M=vtX.meta||{classes:[],levels:[],clubs:[],depts:[],elected:[]};c=c||{};
  return '<div class="formgrid"><label class="f">Only these levels<small>Empty means all</small>'+vtSel(pfx+'_levels',M.levels.map(function(x){return [x,x]}),c.levels,true)+'</label><label class="f">Only these classes<small>Empty means all</small>'+vtSel(pfx+'_cls',M.classes.map(function(x){return [x.id,x.name]}),c.cls,true)+'</label><label class="f">Club (for club members)'+vtSel(pfx+'_club',M.clubs.map(function(x){return [x.id,x.name]}),c.club,false,'No club')+'</label><label class="f">Only these departments (staff)<small>Empty means all</small>'+vtSel(pfx+'_depts',M.depts.map(function(x){return [x.id,x.name]}),c.depts,true)+'</label><label class="f">Earlier election (for chosen leaders)'+vtSel(pfx+'_ev',M.elected.map(function(x){return [x.id,x.name+' ('+x.n+' leaders)']}),c.ev,false,'None')+'</label></div>';
}
function vtGrab(fd,pfx,src){var g=function(n){return fd.getAll(pfx+'_'+n)};return {src:src,levels:g('levels'),cls:g('cls'),club:fd.get(pfx+'_club')||'',depts:g('depts'),ev:fd.get(pfx+'_ev')||''}}
function vtEditDlg(id){
  var e=id?S.vt.ev[id]:null,locked=e&&['draft','nomination'].indexOf(e.status)<0;
  if(!vtX.meta){vtMeta();toast('Loading the lists…');return}
  var p0=e&&e.posts[0]?e.posts[0].cat:{},lt=function(ms){if(!ms)return '';var d=new Date(ms-new Date(ms).getTimezoneOffset()*60000);return d.toISOString().slice(0,16)};
  vtModal(e?'Edit election':'New election','<div class="formgrid"><label class="f">Election name<input name="title" required maxlength="120" value="'+esc(e?e.title:'')+'" placeholder="e.g. Student council elections 2027"></label><label class="f">Year<input name="year" maxlength="10" value="'+esc(e?e.year||'':String(new Date().getFullYear()))+'"></label>'+
   (locked?'':'<label class="f">Kind of election<small>Choosing one fills in the voters, candidates and posts</small><select name="kind" data-vtkind="1">'+VT_KINDS.map(function(k){return '<option value="'+k[0]+'"'+(e&&e.kind===k[0]?' selected':'')+'>'+esc(k[1])+'</option>'}).join('')+'</select></label>')+'</div>'+
   '<label class="f">Description (shown to voters)<textarea name="desc" rows="2" maxlength="600">'+esc(e?e.desc||'':'')+'</textarea></label>'+
   '<div class="formgrid"><label class="f">Voting starts<small>Optional</small><input type="datetime-local" name="from" value="'+lt(e&&e.from)+'"></label><label class="f">Voting ends<small>Optional. Closing is still done by the officer</small><input type="datetime-local" name="to" value="'+lt(e&&e.to)+'"></label></div>'+
   (locked?'<p class="sub">Voting has started, so only the name, description and dates can change.</p>':'<h3>Who may vote</h3><label class="f">Voters<select name="vsrc" id="vtVsrc">'+VT_SRC.map(function(s){return '<option value="'+s[0]+'"'+(e&&e.voters.src===s[0]?' selected':'')+'>'+esc(s[1])+'</option>'}).join('')+'</select></label>'+vtFilters('v',e&&e.voters)+
    '<h3>Posts and who may stand</h3><label class="f">Posts, one per line: name | seats<textarea name="posts" rows="6" id="vtPosts" placeholder="Head prefect | 1">'+esc(e?e.posts.map(function(p){return p.name+' | '+p.seats}).join('\n'):VT_TEMPLATES.student.posts)+'</textarea></label><label class="f">Candidates come from<select name="csrc" id="vtCsrc">'+VT_SRC.map(function(s){return '<option value="'+s[0]+'"'+(p0.src===s[0]||(!e&&s[0]==='students')?' selected':'')+'>'+esc(s[1])+'</option>'}).join('')+'</select></label>'+vtFilters('c',p0)+
    '<label class="chk"><input type="checkbox" name="selfNom"'+(e&&e.selfNom?' checked':'')+'> Staff may put themselves forward (only when candidates are staff)</label>'),
   async function(fd){
     var data={title:fd.get('title'),year:fd.get('year'),desc:fd.get('desc'),kind:fd.get('kind')||(e&&e.kind)||'custom',from:fd.get('from')?new Date(fd.get('from')).getTime():0,to:fd.get('to')?new Date(fd.get('to')).getTime():0};
     if(!locked){data.voters=vtGrab(fd,'v',fd.get('vsrc'));var cat=vtGrab(fd,'c',fd.get('csrc'));data.selfNom=fd.get('selfNom')==='on';
       var old=e?e.posts:[];data.posts=String(fd.get('posts')||'').split('\n').map(function(l){return l.trim()}).filter(Boolean).map(function(l){var q=l.split('|'),nm=q[0].trim(),o=old.filter(function(x){return x.name===nm})[0];return {id:o?o.id:'',name:nm,seats:+(q[1]||1)||1,cat:cat}})}
     var j=await vtPost('save',{ev:id||'',data:data});toast('Saved.');if(!id)ui.vtEv=j.id;ui.tab.vt='list';closeModal();render();return false},{wide:true,ok:'Save'});
}
document.addEventListener('change',function(ev){var t=ev.target;if(t&&t.dataset&&t.dataset.vtkind){var T=VT_TEMPLATES[t.value];if(!T)return;var f=t.closest('form');f.querySelector('#vtVsrc').value=T.v;f.querySelector('#vtCsrc').value=T.c;if(T.posts)f.querySelector('#vtPosts').value=T.posts}});
async function vtNomDlg(id){
  var e=S.vt.ev[id];if(!e)return;var off=vtOfficer();
  var post0=e.posts[0];
  vtModal(off?'Add a nomination':'Put myself forward','<label class="f">Post<select name="post" id="vtNPost">'+e.posts.map(function(p){return '<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>'}).join('')+'</select></label><label class="f">Find the person<input id="vtNQ" type="search" placeholder="Type a name, class or number" autocomplete="off"></label><label class="f">Candidate<select name="who" id="vtNWho" size="7"><option value="">Loading…</option></select></label>'+
   (off?'<label class="f">Name to show<small>Leave empty to use the name on record. For parents, type the parent\'s name</small><input name="name" maxlength="80"></label><div class="formgrid"><label class="f">Proposed by<input name="proposer" maxlength="80"></label><label class="f">Seconded by<input name="seconder" maxlength="80"></label></div>':'')+'<label class="f">Message to voters (optional)<textarea name="manifesto" rows="2" maxlength="400"></textarea></label>',
   async function(fd){var w=String(fd.get('who')||'').split('|');if(w.length<2||!w[1])throw new Error('Choose the candidate.');await vtPost('nominate',{ev:id,post:fd.get('post'),type:w[0],ref:w.slice(1).join('|'),name:fd.get('name')||'',proposer:fd.get('proposer')||'',seconder:fd.get('seconder')||'',manifesto:fd.get('manifesto')||''});toast(off?'Nomination added.':'Your nomination was sent for approval.');closeModal();return false},{wide:true,ok:'Add'});
  var pool=[],fill=function(){var q=String(document.getElementById('vtNQ').value||'').toLowerCase(),sel=document.getElementById('vtNWho');sel.innerHTML=pool.filter(function(p){return !q||(p.name+' '+p.cls+' '+p.adm).toLowerCase().indexOf(q)>-1}).slice(0,300).map(function(p){return '<option value="'+esc(p.type+'|'+p.ref)+'">'+esc(p.name+(p.child?' (parent of '+p.child+')':'')+(p.cls?' · '+p.cls:'')+(p.adm?' · '+p.adm:''))+'</option>'}).join('')||'<option value="">Nobody found</option>'};
  var load=async function(){var pid=document.getElementById('vtNPost').value,p=e.posts.filter(function(x){return x.id===pid})[0];try{var j=await vtPost('people',{src:p.cat.src,f:p.cat});pool=j.people;if(!off){var me=curEmp();pool=pool.filter(function(x){return me&&x.type==='staff'&&x.ref===me.id})}}catch(er){pool=[];toast(er.message)}fill()};
  document.getElementById('vtNPost').addEventListener('change',load);document.getElementById('vtNQ').addEventListener('input',fill);load();
}
async function vtTieDlg(id,pid){
  var T=vtX.tally[id],p=T&&T.posts.filter(function(x){return x.id===pid})[0];if(!p||!p.tie)return;
  vtModal('Settle the tie: '+p.name,'<p>'+esc(p.tie.names.join(', '))+' have '+p.tie.votes+' votes each. Choose '+p.tie.need+' to take the place'+(p.tie.need>1?'s':'')+' (for example after a draw or a runoff agreed by the committee).</p>'+p.tie.ids.map(function(x,i){return '<label class="chk" style="display:block;text-align:left"><input type="'+(p.tie.need>1?'checkbox':'radio')+'" name="w" value="'+esc(x)+'"> '+esc(p.tie.names[i])+'</label>'}).join('')+'<label class="f">How it was decided<input name="note" maxlength="120" placeholder="e.g. Draw by the head teacher"></label>',
   async function(fd){await vtPost('decide',{ev:id,post:pid,ids:fd.getAll('w'),note:fd.get('note')||''});vtRefresh(id);toast('Tie settled.');closeModal();return false},{ok:'Save decision'});
}
function vtSlipsHtml(id){
  var e=S.vt.ev[id],L=vtX.slips[id]||[],url=vtPublicUrl();
  return '<div class="pv slips">'+L.map(function(s){return '<div class="slip" style="display:inline-block;width:46%;vertical-align:top;border:1px dashed #888;margin:6px 1.5%;padding:8px;text-align:center;page-break-inside:avoid"><b>'+esc(S.cfg.org)+'</b><br>'+esc(e.title)+'<br><br>'+esc(s.name)+(s.child?'<br><small>Parent of '+esc(s.child)+'</small>':'')+'<br>'+esc(s.cls||'')+(s.adm?' · Adm '+esc(s.adm):'')+'<br><br>Your voting code<br><b style="font-size:22px;letter-spacing:2px">'+esc(s.code)+'</b><br><small>Vote at '+esc(url)+'<br>Use the admission number and this code. One vote only.</small></div>'}).join('')+'<div class="pvfoot">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</div></div>';
}
function vtSlipsDlg(id){
  var L=vtX.slips[id]||[];if(!L.length){toast('There are no new slips to print.');return}
  vtModal('Ballot slips ('+L.length+')','<p class="sub">Each slip has a code that works once. Print and hand them out, or send the codes by SMS. This list is not stored: print now.</p>'+vtSlipsHtml(id),null,{wide:true});
  $('#dlgForm footer').insertAdjacentHTML('afterbegin','<button type="button" class="btn left" data-act="vtSlipCsv" data-id="'+esc(id)+'">Download list</button>'+(smsAccess()?'<button type="button" class="btn" data-act="vtSlipSms" data-id="'+esc(id)+'">SMS the codes</button>':'')+'<button type="button" class="btn primary" data-act="vtSlipPrint" data-id="'+esc(id)+'">Print</button>');
}
function vtPrintHtml(html){$('#printsheet').innerHTML=html;try{window.print()}catch(e){toast('Printing is not available in this view.')}setTimeout(function(){$('#printsheet').innerHTML=''},1500)}
async function vtNotice(id){
  var e=S.vt.ev[id];await vtLoadTallyNow(id);var T=vtX.tally[id];if(!T)return;var showV=e.status!=='published'||e.showVotes!==false;
  var h='<div class="pv">'+logoTag('pvl')+'<h2>'+esc(S.cfg.org)+'</h2><h2>'+esc(e.title)+(e.status==='published'?': results':': provisional results')+'</h2>'+(e.publishedAt?'<p>Announced on '+esc(dstr(e.publishedAt))+'</p>':'')+T.posts.map(function(p){var w=p.rows.filter(function(r){return r.win});return '<h3 style="text-align:center">'+esc(p.name)+'</h3><p style="text-align:center"><b>'+(w.length?w.map(function(r){return esc(r.name)+(r.cls?' ('+esc(r.cls)+')':'')+(showV&&!r.unopposed?' – '+r.votes+' votes':r.unopposed?' – unopposed':'')}).join('<br>'):'No winner')+'</b></p>'+(showV?'<table><thead><tr><th class="num">Rank</th><th>Candidate</th><th class="num">Votes</th></tr></thead><tbody>'+p.rows.map(function(r){return '<tr><td class="num">'+r.rank+'</td><td>'+esc(r.name)+'</td><td class="num">'+r.votes+'</td></tr>'}).join('')+'</tbody></table>':'')}).join('')+'<p style="text-align:center">Turnout: '+T.turnout.voted+' of '+T.turnout.eligible+' voters ('+T.turnout.pct+'%)</p><p style="margin-top:36px">Returning officer: ______________________ Signature: ______________ Date: ___________</p><div class="pvfoot">'+esc(COPYLINE())+'<br>'+esc(DEVLINE)+'</div></div>';
  vtPrintHtml(h);
}
function vtLoadTallyNow(id){return vtPost('tally',{ev:id}).then(function(j){vtX.tally[id]=j.tally}).catch(function(e){toast(e.message)})}
/* ---------- click handling ---------- */
document.addEventListener('click',async function(ev){
  var b=ev.target.closest('[data-act^="vt"]');if(!b)return;var a=b.dataset.act,id=b.dataset.id;
  try{
  if(a==='vtNew')vtEditDlg();
  else if(a==='vtEdit')vtEditDlg(id);
  else if(a==='vtOpen'){ui.vtEv=id;ui.tab.vtd='setup';render()}
  else if(a==='vtBack'){ui.vtEv='';render()}
  else if(a==='vtStage'){await vtPost('stage',{ev:id,to:b.dataset.to});toast('Done.')}
  else if(a==='vtDel'){if(confirm('Delete this election and its nominations?')){await vtPost('remove',{ev:id});ui.vtEv='';toast('Deleted.');render()}}
  else if(a==='vtNom')vtNomDlg(id);
  else if(a==='vtVet'){if(b.dataset.s==='remove'){if(!confirm('Remove this nomination?'))return;await vtPost('vet',{id:id,remove:true})}else await vtPost('vet',{id:id,status:b.dataset.s,reason:''})}
  else if(a==='vtOpenVoting'){if(!confirm('Close nominations and open voting? Nominees and the voter roll are fixed from this moment.'))return;var j=await vtPost('open',{ev:id});vtX.slips[id]=j.slips;delete vtX.roll[id];toast('Voting is open.');ui.tab.vtd='roll';if(j.slips.length)vtSlipsDlg(id);render()}
  else if(a==='vtAddVoters'){var j2=await vtPost('addvoters',{ev:id});vtX.slips[id]=(vtX.slips[id]||[]).concat(j2.slips);delete vtX.roll[id];toast(j2.slips.length?j2.slips.length+' voter(s) added.':'Nobody new to add.');if(j2.slips.length)vtSlipsDlg(id);render()}
  else if(a==='vtClose'){if(!confirm('Close voting? Nobody can vote after this.'))return;await vtPost('close',{ev:id});vtRefresh(id);ui.tab.vtd='res';toast('Voting closed.')}
  else if(a==='vtReopen'){if(!confirm('Reopen voting? Any tie decisions will be cleared.'))return;await vtPost('reopen',{ev:id});vtRefresh(id);toast('Voting reopened.')}
  else if(a==='vtPublish'){if(!confirm('Announce the results? They become visible to everyone on the voting page.'))return;var sv=confirm('Show the number of votes each candidate got?\nOK = show votes, Cancel = show only who was elected.');await vtPost('publish',{ev:id,showVotes:sv});vtRefresh(id);toast('Results announced.')}
  else if(a==='vtUnpub'){if(!confirm('Withdraw the announcement?'))return;await vtPost('unpublish',{ev:id});vtRefresh(id);toast('Announcement withdrawn.')}
  else if(a==='vtRefresh'){vtRefresh(id);toast('Refreshing…')}
  else if(a==='vtReissue'){var j3=await vtPost('reissue',{ev:id,key:b.dataset.k});vtX.slips[id]=[j3.slip];vtSlipsDlg(id)}
  else if(a==='vtSlips')vtSlipsDlg(id);
  else if(a==='vtSlipPrint')vtPrintHtml(vtSlipsHtml(id));
  else if(a==='vtSlipCsv'){var e=S.vt.ev[id];await download('voting-codes-'+e.id+'.csv',csv([[S.cfg.org+' - '+e.title+' - voting codes'],['Name','Parent of','Class','Admission','Phone','Code']].concat((vtX.slips[id]||[]).map(function(s){return [s.name,s.child||'',s.cls||'',s.adm||'',s.phone||'',s.code]}))))}
  else if(a==='vtSlipSms'){var ev2=S.vt.ev[id],items=[],miss=0;(vtX.slips[id]||[]).forEach(function(s){var n=smNorm(s.phone);if(!n){miss++;return}items.push({to:n,name:s.name,msg:ev2.title+': your voting code is '+s.code+(s.child?' (for '+s.child+')':'')+'. Vote at '+vtPublicUrl()+' with the admission number and this code.',ref:''})});if(!items.length){toast('No phone numbers on record.');return}if(!confirm('Send '+items.length+' SMS'+(miss?' ('+miss+' have no valid number)':'')+'?'))return;smSendItems(items)}
  else if(a==='vtTie')vtTieDlg(id,b.dataset.p);
  else if(a==='vtNotice')vtNotice(id);
  else if(a==='vtBallot')vtBallotDlg(id);
  else if(a==='vtPubRes')vtPubResDlg(id);
  }catch(e){toast(e.message)}
});
/* ---------- reports ---------- */
var VT_REPS=[
 {id:'vt_res',name:'Election: results and ranking by post',min:1,vt:1,f:'ev'},
 {id:'vt_win',name:'Election: elected leaders',min:1,vt:1,f:'ev'},
 {id:'vt_turn',name:'Election: turnout by type, level and class',min:1,vt:1,f:'ev'},
 {id:'vt_roll',name:'Election: voter register (who has voted)',min:1,vt:1,f:'ev'},
 {id:'vt_not',name:'Election: voters who have not voted',min:1,vt:1,f:'ev'},
 {id:'vt_nom',name:'Election: nominees and decisions',min:1,vt:1,f:'ev'},
 {id:'vt_all',name:'Leaders register (all announced elections)',min:1,vt:1,f:'asat'}];
function vtRepOk(r){return vtOfficer()}
function vtRepCtl(f){if(f.indexOf('ev')<0)return '';vtSubscribe();var L=vtEvs().filter(function(e){return e.status!=='draft'});if(!ui.vtRepEv||!S.vt.ev[ui.vtRepEv])ui.vtRepEv=L.length?L[0].id:'';return '<select data-bind="vtRepEv" aria-label="Election">'+opts(L,ui.vtRepEv,function(e){return e.id},function(e){return e.title})+'</select>'}
function vtRep(id){
  vtSubscribe();var r=function(c,rows){return {cols:c,rows:rows}},wait=r(['Report'],[['Loading the figures… press the report again in a moment.']]);
  if(id==='vt_all'){var rows=[];Object.keys(S.vt.ld).map(function(k){return S.vt.ld[k]}).sort(function(a,b){return (b.at||0)-(a.at||0)}).forEach(function(l){l.leaders.forEach(function(x){rows.push([l.title,dstr(l.at),x.post,x.name,x.cls||'',x.unopposed?'unopposed':x.votes])})});return r(['Election','Announced','Post','Leader','Class','#Votes'],rows)}
  var ev=ui.vtRepEv,e=S.vt.ev[ev];if(!e)return r(['Report'],[['Choose an election.']]);
  if(id==='vt_nom')return r(['Post','Nominee','Class','Proposed by','Seconded by','Status','Message'],vtNoms(ev).map(function(n){var p=e.posts.filter(function(x){return x.id===n.post})[0]||{};return [p.name||'',n.name,n.cls||'',n.proposer||'',n.seconder||'',n.status==='approved'?'Approved':n.status==='rejected'?'Rejected':'Waiting',n.manifesto||'']}));
  if(id==='vt_roll'||id==='vt_not'){vtLoadRoll(ev);var R=vtX.roll[ev];if(!R)return wait;return r(['Voter','Class','Admission or staff no','Type','Voted'],R.filter(function(x){return id==='vt_roll'||!x.voted}).map(function(x){return [x.name,x.cls||'',x.adm||'',x.type==='staff'?'Staff':x.type==='parent'?'Parent':'Student',x.voted?'Yes':'No']}))}
  if(['closed','published'].indexOf(e.status)<0)return r(['Report'],[['Counts are available after voting is closed.']]);
  vtLoadTally(ev);var T=vtX.tally[ev];if(!T)return wait;
  if(id==='vt_res'){var o=[];T.posts.forEach(function(p){p.rows.forEach(function(x){o.push([p.name,x.rank,x.name,x.cls,x.votes,x.pct,x.win?'Elected'+(x.unopposed?' unopposed':''):x.tied?'Tied':''])})});return r(['Post','#Rank','Candidate','Class','#Votes','#Share %','Result'],o)}
  if(id==='vt_win'){var w=[];T.posts.forEach(function(p){p.rows.filter(function(x){return x.win}).forEach(function(x){w.push([p.name,x.name,x.cls,x.unopposed?'unopposed':x.votes])})});return r(['Post','Leader','Class','#Votes'],w)}
  if(id==='vt_turn'){var t=[['All voters','',T.turnout.eligible,T.turnout.voted,T.turnout.pct]];T.turnout.byType.forEach(function(x){t.push(['Type',x.name==='staff'?'Staff':x.name==='parent'?'Parents':'Students',x.eligible,x.voted,x.pct])});T.turnout.byLevel.forEach(function(x){t.push(['Level',x.name,x.eligible,x.voted,x.pct])});T.turnout.byClass.forEach(function(x){t.push(['Class',x.name,x.eligible,x.voted,x.pct])});return r(['Group','Name','#Eligible','#Voted','#Turnout %'],t)}
  return r(['Report'],[['Unknown report.']]);
}
