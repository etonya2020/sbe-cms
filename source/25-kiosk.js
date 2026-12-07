
/* ================= clock station (kiosk) ================= */
/* The landing screen. It holds no one's details: it loads no staff data, and after every clock it clears itself for the next person. */
var KDEF={pin:true,qr:true,bio:true,face:false,faceTol:0.5,photo:false,trusted:false,doneSecs:5};
var kcfg=function(){var c=Object.assign({},KDEF,S.cfg.kiosk||{});if(!hasMod('face'))c.face=false;return c};
var kfresh=function(){return {step:'idle',action:'',kind:'',where:'',purpose:'',pin:'',buf:'',bufAt:0,msg:'',busy:false,res:null,cam:false,status:ui.kstatus||null,at:Date.now()}};
ui.k=kfresh();
var kTimers={};
var kCam={stream:null,loop:0,det:null,photoStream:null};
var KLABEL={in:'Clock in',out:'Clock out',bstart:'Break out',bend:'Break in'};

async function kioskApi(op,body,method){
  if(!SRV){
    if(window.stkKioskLocal)return window.stkKioskLocal(op,Object.assign({},body||{},{_me:sess&&sess.id,_lvl:level()}));
    throw {message:'Clock station is not available.'};
  }
  var h={'content-type':'application/json'},tok='';try{tok=localStorage.getItem('stk.station'+(window.STK_TENANT||''))||''}catch(e){}
  if(tok)h['x-station']=tok;
  var r,j;
  try{r=await fetch('/api/kiosk/'+op,{method:method||'POST',credentials:'same-origin',headers:h,body:method==='GET'?undefined:JSON.stringify(body||{})});j=await r.json().catch(function(){return {}})}
  catch(e){throw {message:'Could not reach the server. Check the connection.'}}
  if(!r.ok){var x=j&&j.error;throw {code:(x&&x.code)||'error',message:(x&&x.message)||(typeof x==='string'?x:'Request failed')}}
  return j;
}

function showKiosk(){
  $('#shell').hidden=true;$('#login').hidden=true;$('#kiosk').hidden=false;
  if(!ui.k.status&&!ui.kLoading){ui.kLoading=true;kioskApi('status',null,'GET').then(function(s){ui.kstatus=s;ui.k.status=s;ui.kLoading=false;renderKiosk()}).catch(function(){ui.kLoading=false;ui.kstatus={registered:false,offline:true};ui.k.status=ui.kstatus;renderKiosk()})}
  renderKiosk();
}
function kReset(){
  kStopCam();kStopFace();kStopPhoto();clearTimeout(kTimers.idle);clearTimeout(kTimers.done);
  var st=ui.kstatus;ui.k=kfresh();ui.k.status=st;renderKiosk();
}
function kArmIdle(){clearTimeout(kTimers.idle);if(ui.k.step==='method'||ui.k.step==='kind'||ui.k.step==='where')kTimers.idle=setTimeout(kReset,45000)}

function kTile(act,cls,label,sub){return '<button class="ktile '+cls+'" data-act="kAct" data-v="'+act+'"><b>'+label+'</b><span>'+sub+'</span></button>'}
function kDots(){var s='';for(var i=0;i<6;i++)s+='<i'+(i<ui.k.pin.length?' class="on"':'')+'></i>';return s}
function kPad(){
  var keys=['1','2','3','4','5','6','7','8','9','C','0','⌫'],h='';
  keys.forEach(function(k){h+='<button type="button" class="kkey" data-act="kKey" data-v="'+k+'" aria-label="'+(k==='C'?'Clear':k==='⌫'?'Delete':k)+'">'+k+'</button>'});
  return '<div class="kpad">'+h+'</div>';
}
function renderKiosk(){
  var el=$('#kiosk');if(!el||el.hidden)return;
  var k=ui.k,c=kcfg(),st=k.status||{},org=esc(S.cfg.org||st.org||''),links='<nav class="klinks"><button class="linkbtn" data-act="lmode" data-v="in">Staff and administrator sign-in</button>'+(hasMod('school')?'<a class="linkbtn" href="'+esc(scPortalUrl())+'">Students and parents</a>':'')+(hasMod('elections')?'<a class="linkbtn" href="'+esc(vtPublicUrl())+'">Vote in an election</a>':'')+'</nav>';
  var head='<header class="khead"><div>'+logoTag('kiosk')+'<b>'+org+'</b><span>'+ORBIT+(curBrand().motto?esc(curBrand().motto)+' · ':'Small Business Enterprise and Chama Management System ')+'V@@VER@@</span></div>'+links+'</header>';
  var clock='<div class="kclock"><div id="kclock">--:--:--</div><div id="kdate"></div></div>';
  var body='';
  if(!k.status){body='<div class="kcard"><p>Loading…</p></div>'}
  else if(!st.registered&&!st.offline){
    body='<div class="kcard"><h2>This device is not a clock station yet</h2><p>An administrator signs in once on this device and registers it under <b>Clock stations</b>. Staff can clock from their own phone by signing in.</p><div class="kactions"><button class="kbtn primary" data-act="lmode" data-v="in">Sign in</button></div></div>';
  }else if(st.offline){
    body='<div class="kcard"><h2>Cannot reach the server</h2><p>Check the internet connection, then try again.</p><div class="kactions"><button class="kbtn primary" data-act="kRetry">Try again</button></div></div>';
  }else if(k.step==='idle'){
    body='<div class="khint">Choose what you want to do, then identify yourself.</div><div class="ktiles">'+kTile('in','in','Clock in','Start work')+kTile('bstart','bstart','Break out','Breakfast or lunch')+kTile('bend','bend','Break in','Back from break')+kTile('out','out','Clock out','End of day')+'</div>';
  }else if(k.step==='kind'){
    body='<div class="kcard"><h2>Break out</h2><p>Which break?</p><div class="ktiles three"><button class="ktile bstart" data-act="kKind" data-v="Breakfast"><b>Breakfast</b></button><button class="ktile bstart" data-act="kKind" data-v="Lunch"><b>Lunch</b></button><button class="ktile bstart" data-act="kKind" data-v="Other"><b>Other</b><small>Going out of the workplace</small></button></div><div class="kactions"><button class="kbtn" data-act="kCancel">Cancel</button></div></div>';
  }else if(k.step==='where'){
    body='<div class="kcard"><h2>Break out: Other</h2><p>Where are you going?</p><input id="kWhere" maxlength="80" autocomplete="off" placeholder="e.g. Bank, hospital, supplier, town" value="'+esc(k.where)+'" style="width:100%;font-size:1.2em;padding:12px;margin:8px 0;text-align:center"><p>Is it official duty or personal?</p><div class="ktiles"><button class="ktile bstart" data-act="kPurp" data-v="official" aria-pressed="'+(k.purpose==='official')+'"'+(k.purpose==='official'?' style="outline:4px solid var(--gold,#c9a227)"':'')+'><b>Official duty</b></button><button class="ktile bstart" data-act="kPurp" data-v="personal" aria-pressed="'+(k.purpose==='personal')+'"'+(k.purpose==='personal'?' style="outline:4px solid var(--gold,#c9a227)"':'')+'><b>Personal</b></button></div><div class="kmsg" id="kwmsg" role="alert"></div><div class="kactions"><button class="kbtn" data-act="kCancel">Cancel</button><button class="kbtn primary" data-act="kWhereGo">Continue</button></div></div>';
  }else if(k.step==='method'){
    var m='';
    if(c.pin)m+='<div class="kpin"><div class="kdots" id="kdots" aria-label="PIN entered">'+kDots()+'</div>'+kPad()+'</div>';
    var side='';
    if(c.qr)side+='<button class="kbtn" data-act="kCam">'+(k.cam?'Stop camera':'Scan badge with camera')+'</button><p class="ksmall">Or hold your badge to a scanner.</p>';
    if(c.bio&&SRV&&window.PublicKeyCredential)side+='<button class="kbtn" data-act="kBio">Phone fingerprint or face unlock</button><p class="ksmall">Uses your phone or security key.</p>';
    if(c.face&&SRV&&navigator.mediaDevices)side+='<button class="kbtn" data-act="kFace">'+(k.face?'Stop face check':'Face')+'</button><p class="ksmall">Look at the camera.</p>';
    if(st.trusted)side+='<p class="ksmall">Staff number scanners are accepted here.</p>';
    body='<div class="kcard wide"><h2>'+KLABEL[k.action]+(k.kind&&k.action==='bstart'?': '+esc(k.kind)+(k.kind==='Other'&&k.where?' ('+(k.purpose==='official'?'official duty':'personal')+', '+esc(k.where)+')':''):'')+'</h2><p>'+(c.pin?'Enter your 6 digit PIN':'Identify yourself')+(c.qr?', or scan your badge.':'.')+'</p>'+
      '<div class="kgrid">'+m+'<div class="kside">'+side+(k.cam?'<video id="kvideo" playsinline muted></video>':'')+(k.face?'<video id="kfacev" class="kfacev" playsinline muted></video>':'')+'</div></div>'+
      '<div class="kmsg" id="kmsg" role="alert">'+esc(k.msg)+'</div><div class="kactions"><button class="kbtn" data-act="kCancel">Cancel</button></div></div>';
  }else if(k.step==='result'){
    var r=k.res;
    body='<div class="kcard ok"><div class="kcheck" aria-hidden="true">&#10003;</div><h2>'+esc(r.greet)+'</h2><p class="kbig">'+esc(r.text)+'</p><p>'+esc(r.detail||'')+'</p><div class="kbar"><i style="animation-duration:'+r.secs+'s"></i></div><div class="kactions"><button class="kbtn primary" data-act="kCancel">Done</button></div><p class="ksmall">This screen clears itself for the next person.</p></div>';
  }
  el.innerHTML='<div class="kwrap">'+head+clock+body+'</div>';
  kTick();
  if(k.cam)kStartCam();
  if(k.face){if(kFace.stream){var fv=$('#kfacev');if(fv){fv.srcObject=kFace.stream;fv.play().catch(function(){})}}else kStartFace()}
}
function kTick(){
  var n=new Date(),a=$('#kclock'),b=$('#kdate');
  if(a)a.textContent=pad(n.getHours())+':'+pad(n.getMinutes())+':'+pad(n.getSeconds());
  if(b)b.textContent=n.toLocaleDateString(undefined,{weekday:'long',year:'numeric',month:'long',day:'numeric'});
}
function kSetMsg(m){ui.k.msg=m;var e=$('#kmsg');if(e)e.textContent=m}

function kChoose(act){
  var k=ui.k;k.action=act;k.msg='';k.pin='';
  if(act==='bstart'){k.step='kind';renderKiosk();kArmIdle();return}
  k.step='method';renderKiosk();kArmIdle();kStartPhoto();
}
function kKey(v){
  var k=ui.k;if(k.step!=='method'||k.busy)return;
  if(v==='C')k.pin='';else if(v==='⌫')k.pin=k.pin.slice(0,-1);else if(k.pin.length<6)k.pin+=v;
  var d=$('#kdots');if(d)d.innerHTML=kDots();
  kSetMsg('');kArmIdle();
  if(k.pin.length===6)kSubmit('pin',k.pin);
}
async function kSubmit(method,cred,extra){
  var k=ui.k;if(k.busy)return false;k.busy=true;kSetMsg('Checking…');
  try{
    var body=Object.assign({action:k.action,kind:k.kind,where:k.where,purpose:k.purpose,method:method,cred:cred},extra||{}),ph=kGrabPhoto();if(ph)body.photo=ph;
    var r=await kioskApi('punch',body);
    var first=String(r.name||'').split(' ')[0],h=new Date().getHours(),greet=(h<12?'Good morning':h<17?'Good afternoon':'Good evening')+', '+first;
    kStopCam();kStopFace();kStopPhoto();
    ui.k.step='result';ui.k.busy=false;ui.k.pin='';ui.k.res={greet:greet,text:r.text,detail:r.detail,secs:kcfg().doneSecs||5};
    renderKiosk();clearTimeout(kTimers.idle);clearTimeout(kTimers.done);kTimers.done=setTimeout(kReset,(kcfg().doneSecs||5)*1000);
    return true;
  }catch(e){
    k.busy=false;k.pin='';var d=$('#kdots');if(d)d.innerHTML=kDots();
    kSetMsg((e&&e.message)||'Could not clock. Try again.');
    return false;
  }
}

/* scanners and keyboards: a badge scanner types the code and presses Enter */
document.addEventListener('keydown',function(ev){
  var kv=$('#kiosk');if(!kv||kv.hidden||ui.k.step!=='method'||ui.k.busy)return;
  var t=ev.target;if(t&&/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))return;
  var k=ui.k,now=Date.now();
  if(ev.key==='Escape'){kReset();return}
  if(/^\d$/.test(ev.key)&&kcfg().pin&&!k.buf){ev.preventDefault();kKey(ev.key);return}
  if(ev.key==='Backspace'&&!k.buf){kKey('⌫');return}
  if(ev.key==='Enter'){
    var code=k.buf.trim();k.buf='';
    if(!code)return;ev.preventDefault();
    if(/^STK1\./.test(code))kSubmit('qr',code);else if(ui.k.status&&ui.k.status.trusted)kSubmit('code',code);else kSetMsg('That code is not recognised.');
    return;
  }
  if(ev.key.length===1){if(now-k.bufAt>1500)k.buf='';k.buf+=ev.key;k.bufAt=now}
});

/* camera: badge scanning and optional photo */
async function kStartCam(){
  if(kCam.stream)return;
  try{
    kCam.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
    var v=$('#kvideo');if(!v){kStopCam();return}v.srcObject=kCam.stream;await v.play();
    if('BarcodeDetector' in window){kCam.det=new BarcodeDetector({formats:['qr_code']})}
    else if(!window.jsQR){await new Promise(function(ok,no){var s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.min.js';s.onload=ok;s.onerror=no;document.head.appendChild(s)})}
    var cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
    clearInterval(kCam.loop);
    kCam.loop=setInterval(async function(){
      var vv=$('#kvideo');if(!vv||!vv.videoWidth||ui.k.busy)return;var val='';
      try{
        if(kCam.det){var f=await kCam.det.detect(vv);if(f.length)val=f[0].rawValue}
        else if(window.jsQR){cv.width=vv.videoWidth;cv.height=vv.videoHeight;cx.drawImage(vv,0,0);var im=cx.getImageData(0,0,cv.width,cv.height),q=window.jsQR(im.data,cv.width,cv.height);if(q)val=q.data}
      }catch(e){}
      if(/^STK1\./.test(val)){kSubmit('qr',val)}
    },300);
  }catch(e){ui.k.cam=false;kStopCam();kSetMsg('The camera could not be started. Allow camera access, or use your PIN.');renderKiosk()}
}
function kStopCam(){clearInterval(kCam.loop);if(kCam.stream){kCam.stream.getTracks().forEach(function(t){t.stop()});kCam.stream=null}ui.k.cam=false}
async function kStartPhoto(){
  if(!kcfg().photo||kCam.photoStream||!navigator.mediaDevices)return;
  try{
    kCam.photoStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:320},audio:false});
    var v=document.getElementById('kphoto');if(!v){v=document.createElement('video');v.id='kphoto';v.setAttribute('playsinline','');v.muted=true;v.style.cssText='position:fixed;left:-9999px;width:2px;height:2px';document.body.appendChild(v)}
    v.srcObject=kCam.photoStream;await v.play();
  }catch(e){kStopPhoto()}
}
function kStopPhoto(){if(kCam.photoStream){kCam.photoStream.getTracks().forEach(function(t){t.stop()});kCam.photoStream=null}var v=document.getElementById('kphoto');if(v)v.remove()}
function kGrabPhoto(){
  var v=document.getElementById('kphoto');if(!kCam.photoStream||!v||!v.videoWidth){v=document.getElementById('kfacev');if(!v||!v.videoWidth)return ''}
  try{var c=document.createElement('canvas'),w=240,h=Math.round(240*v.videoHeight/v.videoWidth);c.width=w;c.height=h;c.getContext('2d').drawImage(v,0,0,w,h);var d=c.toDataURL('image/jpeg',.6);return d.length<65000?d:''}catch(e){return ''}
}

/* ================= face recognition =================
   The browser finds the face and turns it into 128 numbers (no picture leaves the device). The server compares those numbers with the enrolled ones. */
var FACE_LIB='https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.12/dist/face-api.js',FACE_MODELS=['/models/face/','https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.12/model/'],faceReady=null;
function loadFaceLib(){
  if(faceReady)return faceReady;
  faceReady=(async function(){
    if(!window.faceapi)await new Promise(function(ok,no){var s=document.createElement('script');s.src=FACE_LIB;s.onload=ok;s.onerror=function(){no(new Error('The face tool could not be loaded. Check the internet connection.'))};document.head.appendChild(s)});
    var fa=window.faceapi;
    for(var i=0;i<FACE_MODELS.length;i++){
      try{await fa.nets.tinyFaceDetector.loadFromUri(FACE_MODELS[i]);await fa.nets.faceLandmark68Net.loadFromUri(FACE_MODELS[i]);await fa.nets.faceRecognitionNet.loadFromUri(FACE_MODELS[i]);return fa}catch(e){}
    }
    throw new Error('The face models could not be loaded. Check the internet connection.');
  })();
  faceReady.catch(function(){faceReady=null});
  return faceReady;
}
async function faceDescribe(el){
  var fa=await loadFaceLib();
  var r=await fa.detectSingleFace(el,new fa.TinyFaceDetectorOptions({inputSize:320,scoreThreshold:.5})).withFaceLandmarks().withFaceDescriptor();
  if(!r)return null;
  var w=el.videoWidth||el.naturalWidth||el.width||1,bw=r.detection&&r.detection.box?r.detection.box.width:0;
  return {d:Array.prototype.slice.call(r.descriptor),size:bw/w};
}
function faceDist(a,b){var s=0;for(var i=0;i<a.length;i++){var d=a[i]-b[i];s+=d*d}return Math.sqrt(s)}
function faceAvg(list){var o=[];for(var i=0;i<list[0].length;i++){var s=0;for(var j=0;j<list.length;j++)s+=list[j][i];o.push(s/list.length)}return o}
var kFace={stream:null,timer:0,hist:[],busy:false};
function kStopFace(){clearInterval(kFace.timer);kFace.timer=0;if(kFace.stream){kFace.stream.getTracks().forEach(function(t){t.stop()});kFace.stream=null}kFace.hist=[];kFace.busy=false;ui.k.face=false}
async function kStartFace(){
  if(kFace.stream)return;
  try{
    kSetMsg('Starting the camera…');
    kFace.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:640},audio:false});
    var v=$('#kfacev');if(!v){kStopFace();return}v.srcObject=kFace.stream;await v.play();
    kSetMsg('Loading the face check…');await loadFaceLib();
    if(!ui.k.face)return;
    ui.k.miss=0;kFace.hist=[];kSetMsg('Look at the camera.');kFace.timer=setInterval(kFaceTick,700);
  }catch(e){kStopFace();var nm=e&&e.name;kSetMsg(nm==='NotAllowedError'||nm==='NotFoundError'?'The camera could not be started. Allow camera access, or use your PIN.':((e&&e.message)||'The face check did not start.'));var f=$('.kbtn[data-act=kFace]');if(f)f.textContent='Face';var vv=$('#kfacev');if(vv)vv.remove()}
}
async function kFaceTick(){
  var v=$('#kfacev');if(!v||!v.videoWidth||kFace.busy||ui.k.busy||ui.k.step!=='method')return;
  kFace.busy=true;
  try{
    var r=await faceDescribe(v);
    if(!ui.k.face)return;
    if(!r||r.size<.18){kFace.hist=[];kSetMsg(r?'Come a little closer.':'Look at the camera.');return}
    var h=kFace.hist;h.push(r.d);if(h.length>3)h.shift();
    if(h.length<3||faceDist(h[0],h[1])>.35||faceDist(h[1],h[2])>.35){kSetMsg('Hold still…');return}
    clearInterval(kFace.timer);kFace.timer=0;
    var ok=await kSubmit('face',null,{descriptor:faceAvg(h)});
    if(!ok&&ui.k.face&&ui.k.step==='method'){
      ui.k.miss=(ui.k.miss||0)+1;kFace.hist=[];
      if(ui.k.miss>=3){kStopFace();renderKiosk();kSetMsg('Face not recognised. Please use your PIN or badge, or see HR.')}
      else setTimeout(function(){if(ui.k.face&&!kFace.timer&&ui.k.step==='method')kFace.timer=setInterval(kFaceTick,700)},2500);
    }
  }catch(e){kSetMsg((e&&e.message)||'The face check failed.')}
  finally{kFace.busy=false}
}

/* enrol: administrators for anyone, staff for themselves. Camera, or photo files chosen from the computer; the pictures themselves are never stored. */
var FE={stream:null,id:null};
window.stkModalClosed=function(){if(FE.stream){FE.stream.getTracks().forEach(function(t){t.stop()});FE.stream=null}FE.id=null};
function faceEnrolDialog(id){
  var s=S.staff[id]||{},self=id===(sess&&sess.id);FE.id=id;
  openModal('Enrol face: '+(s.name||''),'<div class="faceenrol"><video id="fev" class="kfacev" playsinline muted></video><div id="festat" class="sub" role="status">Start the camera, or choose photo files.</div>'+
   '<label class="chk"><input type="checkbox" id="feconsent">'+(self?'I agree that my face is turned into a numeric template and kept to clock me in. I can have it removed at any time.':'This employee has agreed, in person, that their face is turned into a numeric template and kept to clock them in. They can ask for it to be removed at any time.')+'</label>'+
   '<p class="sub">Only numbers describing the face are kept, never the picture. Use good, even light, no hat or sunglasses, and look straight at the camera.</p></div>',null,
   {extra:'<button type="button" class="btn left" data-act="feStart">Start camera</button><button type="button" class="btn primary" data-act="feCapture">Capture</button><label class="btn" style="cursor:pointer">Use photo files<input type="file" id="feFiles" accept="image/*" multiple hidden></label>'});
}
function feSay(t){var e=$('#festat');if(e)e.textContent=t}
async function feStart(){
  try{
    if(FE.stream)return;feSay('Starting the camera…');
    FE.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:640},audio:false});
    var v=$('#fev');v.srcObject=FE.stream;await v.play();feSay('Loading the face check…');await loadFaceLib();feSay('Ready. Look at the camera and press Capture.');
  }catch(e){feSay((e&&e.name==='NotAllowedError')?'Camera access was refused. Allow it, or choose photo files.':((e&&e.message)||'The camera could not be started.'))}
}
async function feSend(list){
  try{
    await kioskApi('face/enrol',{staffId:FE.id,descriptors:list,consent:true});
    var s=S.staff[FE.id]||{},mine=FE.id===(sess&&sess.id);await auditLog('Face enrolled',s.name||'');
    closeModal();toast('Face enrolled.');if(mine)await loadMine();render();
  }catch(e){feSay((e&&e.message)||'Could not save the face.')}
}
async function feCapture(){
  if(!$('#feconsent').checked){feSay('Tick the consent box first.');return}
  if(!FE.stream){await feStart();if(!FE.stream)return}
  var v=$('#fev'),got=[],tries=0;
  while(got.length<3&&tries<14){
    tries++;feSay('Hold still… sample '+(got.length+1)+' of 3');
    try{var r=await faceDescribe(v);if(r&&r.size>=.2)got.push(r.d);else if(!r)feSay('No face found. Look at the camera.');else feSay('Come a little closer.')}catch(e){feSay((e&&e.message)||'The face check failed.');return}
    await sleep(600);
  }
  if(got.length<3){feSay('Could not get three clear samples. Check the light and try again.');return}
  feSay('Saving…');await feSend(got);
}
async function feFiles(files){
  if(!$('#feconsent').checked){feSay('Tick the consent box first.');return}
  var got=[];feSay('Reading photos…');
  for(var i=0;i<Math.min(5,files.length);i++){
    try{
      var u=URL.createObjectURL(files[i]),im=new Image();await new Promise(function(ok,no){im.onload=ok;im.onerror=no;im.src=u});
      var r=await faceDescribe(im);URL.revokeObjectURL(u);if(r)got.push(r.d)
    }catch(e){feSay((e&&e.message)||'Could not read that photo.');return}
  }
  if(!got.length){feSay('No clear face was found in those photos. Use a front-facing photo in good light.');return}
  feSay('Saving…');await feSend(got);
}
async function faceRemove(id){try{await kioskApi('face/remove',{staffId:id});await auditLog('Face removed',(S.staff[id]||{}).name||'');toast('Face removed.');if(id===(sess&&sess.id))await loadMine();render()}catch(e){fail(e)}}
document.addEventListener('change',function(ev){var t=ev.target;if(t&&t.id==='feFiles'&&t.files&&t.files.length){var f=Array.prototype.slice.call(t.files);t.value='';feFiles(f)}});

/* fingerprint or face: passkeys on the person's own phone or security key */
var b64u=function(buf){var s='',u=new Uint8Array(buf);for(var i=0;i<u.length;i++)s+=String.fromCharCode(u[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')};
var unb64u=function(s){s=s.replace(/-/g,'+').replace(/_/g,'/');var b=atob(s),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u};
async function bioAssert(){
  var ch=await kioskApi('bio/challenge',{});
  var cred=await navigator.credentials.get({publicKey:{challenge:new TextEncoder().encode(ch.challenge),rpId:ch.rpId,userVerification:'required',timeout:60000}});
  var r=cred.response;
  return {id:cred.id,clientDataJSON:b64u(r.clientDataJSON),authenticatorData:b64u(r.authenticatorData),signature:b64u(r.signature),userHandle:r.userHandle?b64u(r.userHandle):''};
}
async function kBio(){
  if(ui.k.busy)return;kSetMsg('Use your fingerprint or face on your phone or key…');
  try{var a=await bioAssert();await kSubmit('bio',a)}
  catch(e){kSetMsg(e&&e.name==='NotAllowedError'?'The check was cancelled.':((e&&e.message)||'The check did not work.'))}
}
async function passkeyLogin(){
  var e=$('#loginErr');
  try{
    var a=await bioAssert(),r=await srvAuth('passkey',{assertion:a});
    if(r.error){loginFail(r.error);return}
    window.stkSetMe(r.sess);startSess(r.sess);await auditLog('Sign in','Fingerprint or face');
  }catch(x){var m=x&&x.name==='NotAllowedError'?'The check was cancelled.':((x&&x.message)||'The check did not work.');loginFail(m)}
}
async function bioRegister(){
  try{
    var o=await kioskApi('bio/register-begin',{});
    var cred=await navigator.credentials.create({publicKey:{rp:{name:S.cfg.org||'Small Business Enterprise and Chama Management System',id:o.rpId},user:{id:unb64u(o.user.id),name:o.user.name,displayName:o.user.displayName},challenge:new TextEncoder().encode(o.challenge),
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],authenticatorSelection:{residentKey:'required',requireResidentKey:true,userVerification:'required'},attestation:'none',timeout:60000,
      excludeCredentials:(o.exclude||[]).map(function(id){return {type:'public-key',id:unb64u(id)}})}});
    var r=cred.response;if(!r.getPublicKey)throw {message:'This browser cannot add a fingerprint or face sign-in. Update it, or use Chrome, Edge or Safari.'};
    await kioskApi('bio/register-finish',{label:(/iPhone|iPad/.test(navigator.userAgent)?'iPhone or iPad':/Android/.test(navigator.userAgent)?'Android phone':'This computer'),attestation:{id:cred.id,clientDataJSON:b64u(r.clientDataJSON),publicKey:b64u(r.getPublicKey()),alg:r.getPublicKeyAlgorithm()}});
    toast('Fingerprint or face sign-in added.');await loadMine();render();
  }catch(e){toast(e&&e.name==='NotAllowedError'?'The check was cancelled.':((e&&e.message)||'Could not add it.'))}
}

document.addEventListener('click',function(ev){
  var b=ev.target.closest('#kiosk [data-act]');if(!b)return;var a=b.dataset.act,v=b.dataset.v;
  if(a==='kAct')kChoose(v);
  else if(a==='kKind'){ui.k.kind=v;ui.k.msg='';ui.k.pin='';if(v==='Other'){ui.k.step='where';renderKiosk();kArmIdle();var w=$('#kWhere');if(w)w.focus()}else{ui.k.where='';ui.k.purpose='';ui.k.step='method';renderKiosk();kArmIdle();kStartPhoto()}}
  else if(a==='kPurp'){var w1=$('#kWhere');if(w1)ui.k.where=w1.value;ui.k.purpose=v;renderKiosk();kArmIdle()}
  else if(a==='kWhereGo'){var w2=$('#kWhere'),ww=String(w2?w2.value:ui.k.where).trim();ui.k.where=ww;var mm=$('#kwmsg');if(ww.length<2){if(mm)mm.textContent='Type where you are going.';return}if(!ui.k.purpose){if(mm)mm.textContent='Choose official duty or personal.';return}ui.k.step='method';ui.k.msg='';ui.k.pin='';renderKiosk();kArmIdle();kStartPhoto()}
  else if(a==='kKey')kKey(v);
  else if(a==='kCancel')kReset();
  else if(a==='kCam'){if(ui.k.cam){kStopCam()}else{ui.k.cam=true}renderKiosk()}
  else if(a==='kBio')kBio();
  else if(a==='kFace'){if(ui.k.face){kStopFace();renderKiosk()}else{kStopCam();ui.k.face=true;ui.k.miss=0;renderKiosk()}}
  else if(a==='kRetry'){ui.kstatus=null;ui.k.status=null;showKiosk()}
});
setInterval(function(){var kv=$('#kiosk');if(kv&&!kv.hidden)kTick()},1000);

/* ================= clock methods: staff and administrators ================= */
var MINE=null;
async function loadMine(){try{MINE=await kioskApi('me',null,'GET')}catch(e){MINE=MINE||{hasPin:false,bio:[],qrVer:1}}}
function showBadge(id,rotate){
  kioskApi('badge',{staffId:id,rotate:!!rotate}).then(function(r){
    var s=S.staff[id]||{};
    openModal('Badge: '+(s.name||''),'<div class="pv" style="justify-items:center;text-align:center">'+QR.svg(r.code,200)+'<b>'+esc(s.name||'')+'</b><span>'+esc(s.code||'')+'</span><span class="sub">Hold this to the scanner at the clock station. Keep it private: it works like a key.</span></div>',function(){printBadges([{s:s,code:r.code}])},{ok:'Print badge'});
  }).catch(fail);
}
function badgeCard(s,code){return '<div class="bcard"><div class="bh">'+logoTag('badge')+'<b>'+esc(S.cfg.org||'')+'</b><span>Small Business Enterprise and Chama Management System</span></div><div class="bq">'+QR.svg(code,150)+'</div><div class="bn">'+esc(s.name)+'</div><div class="bs">'+esc(s.code||'')+(s.deptId?' · '+esc(deptName(s.deptId)):'')+'</div><div class="bf">'+esc(DEVLINE)+'</div></div>'}
function printBadges(list){
  $('#printsheet').innerHTML='<div class="badges">'+list.map(function(x){return badgeCard(x.s,x.code)}).join('')+'</div>';
  closeModal();
  try{window.print()}catch(e){toast('Printing is not available in this view.')}
  setTimeout(function(){$('#printsheet').innerHTML=''},2000);
}
async function printAllBadges(){
  var L=filtered().filter(function(s){return s.active!==false});if(!L.length){toast('No employees to print.');return}
  var out=[];toast('Preparing '+L.length+' badges…');
  try{for(var i=0;i<L.length;i++){var r=await kioskApi('badge',{staffId:L[i].id});out.push({s:L[i],code:r.code})}printBadges(out)}catch(e){fail(e)}
}
function pinDialog(id,generate){
  var s=S.staff[id]||{};
  if(generate){
    openModal('New PIN for '+s.name,'<p>This creates a new 6 digit PIN. The old one stops working.</p>',async function(){
      try{var r=await kioskApi('setpin',{staffId:id,generate:true});await auditLog('Clock PIN created',s.name);
        openModal('PIN for '+s.name,'<p>Give this PIN to <b>'+esc(s.name)+'</b> in person. It is shown only now.</p><div class="note info" style="justify-content:center"><b style="font:500 28px var(--mono);letter-spacing:.2em;user-select:all">'+esc(r.pin)+'</b></div>',null)}catch(e){fail(e)}
    },{ok:'Create PIN'});return;
  }
  openModal('Set my clock PIN','<p class="sub">Six digits. You use it at the clock station. Do not share it.</p><label class="f">New PIN<input name="pin" inputmode="numeric" pattern="\\d{6}" maxlength="6" autocomplete="off" required></label>',async function(fd){
    try{await kioskApi('setpin',{pin:String(fd.get('pin')).trim()});closeModal();toast('PIN saved.');await loadMine();render()}catch(e){toast(e.message||'Could not save the PIN.')}
  },{ok:'Save PIN'});
}
async function clearPin(id){try{await kioskApi('clearpin',{staffId:id});toast('PIN removed.');if(id===(sess&&sess.id))await loadMine();render()}catch(e){fail(e)}}
async function bioRemove(id,credId){try{await kioskApi('bio/remove',{staffId:id,credId:credId});toast('Removed.');if(id===(sess&&sess.id))await loadMine();render()}catch(e){fail(e)}}

function mineCard(){
  if(!hasMod('station'))return '';
  if(!MINE){loadMine().then(render);return '<div class="card"><h2>My clock methods</h2><p class="sub">Loading…</p></div>'}
  var c=kcfg(),m=MINE,id=sess.id;
  var devs=(m.bio||[]).map(function(b){return '<span class="pill ok"><i></i>'+esc(b.n||'Device')+'</span> <button class="linkbtn" data-act="bioRemove" data-id="'+id+'" data-v="'+esc(b.id)+'">remove</button>'}).join(' ');
  return '<div class="card"><h2>My clock methods</h2><p class="sub">Other ways to clock at the clock station.</p><div class="kvlist">'+
   (c.pin?'<div><span>PIN</span><b>'+(m.hasPin?'Set':'Not set')+'</b><button class="btn sm" data-act="mySetPin">'+(m.hasPin?'Change':'Set PIN')+'</button>'+(m.hasPin?'<button class="btn sm" data-act="clearPin" data-id="'+id+'">Remove</button>':'')+'</div>':'')+
   (c.qr?'<div><span>Badge</span><b>QR code</b><button class="btn sm" data-act="showBadge" data-id="'+id+'">Show my badge</button></div>':'')+
   (c.face&&SRV&&navigator.mediaDevices?'<div><span>Face</span><b>'+(m.hasFace?'Enrolled':'Not enrolled')+'</b><button class="btn sm" data-act="faceEnrol" data-id="'+id+'">'+(m.hasFace?'Enrol again':'Enrol my face')+'</button>'+(m.hasFace?'<button class="btn sm" data-act="faceRemove" data-id="'+id+'">Remove</button>':'')+'</div>':'')+
   (c.bio&&SRV?'<div><span>Phone fingerprint or face unlock</span><b>'+((m.bio||[]).length?devs:'None')+'</b>'+(window.PublicKeyCredential?'<button class="btn sm" data-act="bioRegister">Add this device</button>':'')+'</div>':'')+
   '</div></div>';
}

/* administrators: stations and everyone's methods */
function stationHere(){try{return localStorage.getItem('stk.station'+(window.STK_TENANT||''))||''}catch(e){return ''}}
function vKiosk(){
  if(level()<3)return denied();
  var c=kcfg(),here=stationHere(),ss=Object.keys(S.stations||{}).map(function(k){return Object.assign({id:k},S.stations[k])}).sort(function(a,b){return (a.at||0)-(b.at||0)});
  var stRows=ss.map(function(s){return '<tr><td>'+esc(s.name)+'</td><td>'+(s.trusted?'Trusted terminal':'Clock station')+'</td><td>'+esc(s.by||'')+'</td><td>'+(s.at?dstr(s.at):'')+'</td><td>'+(s.last?dstr(s.last)+' '+hmOf(s.last):'Not used yet')+'</td><td><button class="btn sm warn" data-act="delStation" data-id="'+s.id+'">Remove</button></td></tr>'}).join('');
  var thisDev=SRV?(here?'<p class="sub">This device is registered as a clock station.</p><div class="actions"><button class="btn primary" data-act="kioskOpen">Open the clock station</button><button class="btn" data-act="forgetStation">Stop using this device as a station</button></div>':
    '<form id="stForm" style="display:grid;gap:10px"><label class="f">Name of this station<small>For example Main gate, Kitchen door</small><input name="name" required maxlength="60"></label><label class="chk"><input type="checkbox" name="trusted">Trusted terminal: a fingerprint or face machine that sends staff numbers</label><div class="actions"><button class="btn primary" type="submit">Register this device as a clock station</button></div></form>'):
    '<p class="sub">In this test version every browser is a clock station.</p><div class="actions"><button class="btn primary" data-act="kioskOpen">Open the clock station</button></div>';
  var list=filtered().filter(function(s){return s.active!==false}),rows=list.map(function(s){
    var d=(S.kioskDocs||{})[s.id]||{},bio=(d.bio||[]);
    return '<tr><td>'+who(s)+'</td><td>'+(d.hasPin?'<span class="pill ok"><i></i>Set</span>':'<span class="pill off"><i></i>None</span>')+'</td><td>'+(bio.length?bio.length+' device'+(bio.length>1?'s':''):'None')+'</td><td>'+(d.hasFace?'<span class="pill ok"><i></i>Enrolled</span>':'<span class="pill off"><i></i>None</span>')+'</td><td class="actions">'+(c.face&&SRV?'<button class="btn sm" data-act="faceEnrol" data-id="'+s.id+'">'+(d.hasFace?'Enrol face again':'Enrol face')+'</button>'+(d.hasFace?'<button class="btn sm" data-act="faceRemove" data-id="'+s.id+'">Remove face</button>':''):'')+'<button class="btn sm" data-act="genPin" data-id="'+s.id+'">'+(d.hasPin?'New PIN':'Create PIN')+'</button>'+(d.hasPin?'<button class="btn sm" data-act="clearPin" data-id="'+s.id+'">Remove PIN</button>':'')+'<button class="btn sm" data-act="showBadge" data-id="'+s.id+'">Badge</button><button class="btn sm" data-act="newBadge" data-id="'+s.id+'">Replace badge</button>'+(bio.length?'<button class="btn sm" data-act="bioRemove" data-id="'+s.id+'" data-v="all">Remove fingerprint/face</button>':'')+'</td></tr>'}).join('');
  var photos=Object.keys(S.photos||{}).map(function(k){return S.photos[k]}).sort(function(a,b){return b.at-a.at}).slice(0,24);
  return head('Clock stations','Where staff clock, and how they identify themselves')+
  '<div class="grid2"><div class="card"><h2>This device</h2>'+thisDev+'</div>'+
  '<form id="kcfgForm" class="card" style="display:grid;gap:10px"><h2>Clock station settings</h2><label class="chk"><input type="checkbox" name="pin"'+(c.pin?' checked':'')+'>PIN (6 digits)</label><label class="chk"><input type="checkbox" name="qr"'+(c.qr?' checked':'')+'>Badge with QR code (camera or scanner)</label><label class="chk"><input type="checkbox" name="bio"'+(c.bio?' checked':'')+'>Phone or security-key fingerprint and face unlock (passkeys)</label><label class="chk"><input type="checkbox" name="face"'+(c.face?' checked':'')+'>Face recognition with the station camera</label><label class="f">Face matching strictness<small>Stricter refuses more look-alikes but may ask people to try again</small><select name="faceTol"><option value="0.42"'+(c.faceTol<0.46?' selected':'')+'>Strict</option><option value="0.5"'+(c.faceTol>=0.46&&c.faceTol<0.54?' selected':'')+'>Normal</option><option value="0.58"'+(c.faceTol>=0.54?' selected':'')+'>Relaxed</option></select></label><p class="sub" style="margin:0">Faces are biometric data. Get each person\'s written consent first, tell them how it is used, and take the legal steps your country requires (in Kenya, the Data Protection Act 2019 treats it as sensitive personal data). Only numbers are stored, never pictures. A printed photo may fool a camera, so use face clocking at a supervised entrance and keep &ldquo;Take a small photo with every clock&rdquo; on.</p><label class="chk"><input type="checkbox" name="photo"'+(c.photo?' checked':'')+'>Take a small photo with every clock</label>'+
  '<div class="formgrid"><label class="f">Seconds the result stays on screen<input name="doneSecs" type="number" min="2" max="20" value="'+(c.doneSecs||5)+'"></label><label class="f">Time zone, minutes from UTC<small>Kenya is 180</small><input name="tzOffset" type="number" step="15" value="'+(S.cfg.tzOffset==null?180:S.cfg.tzOffset)+'"></label></div><div class="actions"><button class="btn primary" type="submit">Save</button></div></form></div>'+
  '<div class="card"><h2>Stations<small>'+ss.length+'</small></h2>'+(stRows?tbl(['Name','Type','Registered by','Since','Last used',''],[stRows]):'<p class="sub">No stations yet. Register a tablet or computer at each entrance.</p>')+'</div>'+
  '<div class="card"><h2>Clock methods by employee<small>'+list.length+' shown</small></h2><div class="filters" style="margin-bottom:10px">'+filterBar()+'<button class="btn" data-act="printBadges">Print badges for these employees</button></div>'+(rows?tbl(['Employee','PIN','Phone biometrics','Face','Actions'],[rows]):'<p class="sub">No employees match.</p>')+
  '<p class="sub" style="margin-top:8px">PINs and badges are checked on the server and are not stored in a readable form. Staff add their own fingerprint or face under Clock portal on their phone.</p></div>'+
  (c.photo?'<div class="card"><h2>Recent photos</h2>'+(photos.length?'<div class="photos">'+photos.map(function(p){return '<figure><img alt="" src="'+esc(p.jpg)+'"><figcaption>'+esc(p.n)+'<br>'+esc(p.a)+' '+esc(dstr(p.at)+' '+hmOf(p.at))+'</figcaption></figure>'}).join('')+'</div>':'<p class="sub">No photos yet.</p>')+'</div>':'');
}
document.addEventListener('submit',function(ev){
  var f=ev.target;
  if(f.id==='stForm'){ev.preventDefault();var fd=new FormData(f);
    kioskApi('register',{name:String(fd.get('name')),trusted:!!fd.get('trusted')}).then(function(r){try{localStorage.setItem('stk.station'+(window.STK_TENANT||''),r.token)}catch(e){}ui.kstatus=null;auditLog('Clock station registered',r.name);toast('This device is now a clock station.');render()}).catch(fail)}
  else if(f.id==='kcfgForm'){ev.preventDefault();var d=new FormData(f);
    var k={pin:!!d.get('pin'),qr:!!d.get('qr'),bio:!!d.get('bio'),face:!!d.get('face'),faceTol:Number(d.get('faceTol'))||0.5,photo:!!d.get('photo'),trusted:false,doneSecs:Math.max(2,Math.min(20,Number(d.get('doneSecs'))||5))};
    put('settings/main',Object.assign({},S.cfg,{kiosk:k,tzOffset:Number(d.get('tzOffset'))})).then(function(){ui.kstatus=null;auditLog('Clock station settings changed','PIN '+k.pin+', badge '+k.qr+', biometric '+k.bio+', face '+k.face+', photo '+k.photo);toast('Saved.')}).catch(fail)}
});
document.addEventListener('click',function(ev){
  var b=ev.target.closest('[data-act]');if(!b||b.closest('#kiosk'))return;var a=b.dataset.act,id=b.dataset.id,v=b.dataset.v;
  if(a==='kioskOpen'){ui.kstatus=null;ev.stopImmediatePropagation();logout()}
  else if(a==='forgetStation'){try{localStorage.removeItem('stk.station'+(window.STK_TENANT||''))}catch(e){}ui.kstatus=null;render()}
  else if(a==='delStation'){kioskApi('unregister',{id:id}).then(function(){return auditLog('Clock station removed','')}).then(function(){toast('Station removed.')}).catch(fail)}
  else if(a==='genPin')pinDialog(id,true);
  else if(a==='mySetPin')pinDialog(null,false);
  else if(a==='clearPin')clearPin(id);
  else if(a==='showBadge')showBadge(id,false);
  else if(a==='newBadge')openModal('Replace badge?','<p>The old printed badge stops working at once. Print the new one.</p>',function(){closeModal();showBadge(id,true)},{ok:'Replace'});
  else if(a==='printBadges')printAllBadges();
  else if(a==='bioRegister')bioRegister();
  else if(a==='faceEnrol')faceEnrolDialog(id);
  else if(a==='faceRemove')faceRemove(id);
  else if(a==='feStart')feStart();
  else if(a==='feCapture')feCapture();
  else if(a==='bioRemove')bioRemove(id,v);
},true);
