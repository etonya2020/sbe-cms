
/* ================= QR code (for printed badges) ================= */
/* Small QR encoder: byte mode, error correction M, versions 1 to 6 (up to 106 characters). */
var QR=(function(){
  var EXP=[],LOG=[];(function(){var x=1;for(var i=0;i<255;i++){EXP[i]=x;LOG[x]=i;x<<=1;if(x&256)x^=0x11d}for(i=255;i<512;i++)EXP[i]=EXP[i-255]})();
  var gmul=function(a,b){return a&&b?EXP[LOG[a]+LOG[b]]:0};
  function rsGen(n){var g=[1];for(var i=0;i<n;i++){var ng=new Array(g.length+1).fill(0);for(var j=0;j<g.length;j++){ng[j]^=g[j];ng[j+1]^=gmul(g[j],EXP[i])}g=ng}return g}
  function rsEnc(data,n){var g=rsGen(n),r=new Array(n).fill(0);data.forEach(function(d){var f=d^r[0];r.shift();r.push(0);for(var i=0;i<n;i++)r[i]^=gmul(g[i+1],f)});return r}
  // version: [ecc per block, [[count, data codewords per block], ...]]
  var V={1:[10,[[1,16]]],2:[16,[[1,28]]],3:[26,[[1,44]]],4:[18,[[2,32]]],5:[24,[[2,43]]],6:[16,[[4,27]]]};
  var ALIGN={1:[],2:[6,18],3:[6,22],4:[6,26],5:[6,30],6:[6,34]};
  function dataCap(v){return V[v][1].reduce(function(a,b){return a+b[0]*b[1]},0)}
  function bits(text){var b=unescape(encodeURIComponent(text)),n=b.length,v;for(v=1;v<=6;v++)if(n<=dataCap(v)-2)break;if(v>6)throw new Error('Text too long for the QR code');
    var out=[],put=function(val,len){for(var i=len-1;i>=0;i--)out.push((val>>i)&1)};
    put(4,4);put(n,8);for(var i=0;i<n;i++)put(b.charCodeAt(i),8);
    var cap=dataCap(v)*8;put(0,Math.min(4,cap-out.length));while(out.length%8)out.push(0);
    var cw=[];for(i=0;i<out.length;i+=8){var x=0;for(var j=0;j<8;j++)x=x*2+out[i+j];cw.push(x)}
    for(var pd=0;cw.length<dataCap(v);pd++)cw.push(pd%2?0x11:0xec);
    return {v:v,cw:cw}}
  function interleave(v,cw){var ecc=V[v][0],blocks=[],pos=0;
    V[v][1].forEach(function(g){for(var i=0;i<g[0];i++){blocks.push(cw.slice(pos,pos+g[1]));pos+=g[1]}});
    var eccs=blocks.map(function(b){return rsEnc(b,ecc)}),out=[],maxd=Math.max.apply(null,blocks.map(function(b){return b.length}));
    for(var i=0;i<maxd;i++)blocks.forEach(function(b){if(i<b.length)out.push(b[i])});
    for(i=0;i<ecc;i++)eccs.forEach(function(e){out.push(e[i])});return out}
  function matrix(text){
    var q=bits(text),v=q.v,n=17+4*v,M=[],F=[];for(var i=0;i<n;i++){M.push(new Array(n).fill(0));F.push(new Array(n).fill(false))}
    var set=function(r,c,val,fn){if(r<0||c<0||r>=n||c>=n)return;M[r][c]=val?1:0;if(fn!==false)F[r][c]=true};
    function finder(r,c){for(var dr=-1;dr<=7;dr++)for(var dc=-1;dc<=7;dc++){var on=dr>=0&&dr<=6&&dc>=0&&dc<=6&&(dr===0||dr===6||dc===0||dc===6||(dr>=2&&dr<=4&&dc>=2&&dc<=4));set(r+dr,c+dc,on)}}
    finder(0,0);finder(0,n-7);finder(n-7,0);
    for(i=8;i<n-8;i++){set(6,i,i%2===0);set(i,6,i%2===0)}
    var al=ALIGN[v];al.forEach(function(r){al.forEach(function(c){if((r===6&&c===6)||(r===6&&c===al[al.length-1])||(c===6&&r===al[al.length-1]))return;for(var dr=-2;dr<=2;dr++)for(var dc=-2;dc<=2;dc++)set(r+dr,c+dc,Math.max(Math.abs(dr),Math.abs(dc))!==1)})});
    set(n-8,8,1);
    for(i=0;i<9;i++){F[8][i]=true;F[i][8]=true}for(i=0;i<8;i++){F[8][n-1-i]=true;F[n-1-i][8]=true}
    var data=interleave(v,q.cw),bitsArr=[];data.forEach(function(d){for(var k=7;k>=0;k--)bitsArr.push((d>>k)&1)});
    var rem=v===1?0:7;for(i=0;i<rem;i++)bitsArr.push(0);
    var best=null,bestScore=1e9;
    for(var mask=0;mask<8;mask++){
      var T=M.map(function(r){return r.slice()}),bi=0,up=true;
      for(var c=n-1;c>0;c-=2){if(c===6)c--;
        for(var k=0;k<n;k++){var r=up?n-1-k:k;for(var dc=0;dc<2;dc++){var cc=c-dc;if(F[r][cc])continue;var bit=bitsArr[bi++]||0;
          var m=mask===0?(r+cc)%2===0:mask===1?r%2===0:mask===2?cc%3===0:mask===3?(r+cc)%3===0:mask===4?(Math.floor(r/2)+Math.floor(cc/3))%2===0:mask===5?(r*cc)%2+(r*cc)%3===0:mask===6?((r*cc)%2+(r*cc)%3)%2===0:((r+cc)%2+(r*cc)%3)%2===0;
          T[r][cc]=bit^(m?1:0)}}up=!up}
      // format information: error level M (00) + mask
      var f=(0<<3|mask)<<10,rr=f;for(i=14;i>=10;i--)if((rr>>i)&1)rr^=0x537<<(i-10);var fmt=((0<<3|mask)<<10|rr)^0x5412;
      for(i=0;i<15;i++){var bit2=(fmt>>i)&1;
        if(i<6)T[i][8]=bit2;else if(i<8)T[i+1][8]=bit2;else T[n-15+i][8]=bit2;
        if(i<8)T[8][n-1-i]=bit2;else if(i<9)T[8][15-i]=bit2;else T[8][14-i]=bit2}
      T[n-8][8]=1;
      var sc=score(T,n);if(sc<bestScore){bestScore=sc;best=T}
    }
    return best}
  function score(T,n){var s=0,r,c,k;
    for(r=0;r<n;r++){var run=1;for(c=1;c<n;c++){if(T[r][c]===T[r][c-1])run++;else{if(run>=5)s+=run-2;run=1}}if(run>=5)s+=run-2}
    for(c=0;c<n;c++){run=1;for(r=1;r<n;r++){if(T[r][c]===T[r-1][c])run++;else{if(run>=5)s+=run-2;run=1}}if(run>=5)s+=run-2}
    for(r=0;r<n-1;r++)for(c=0;c<n-1;c++){var v=T[r][c];if(v===T[r][c+1]&&v===T[r+1][c]&&v===T[r+1][c+1])s+=3}
    var p1=[1,0,1,1,1,0,1,0,0,0,0],p2=[0,0,0,0,1,0,1,1,1,0,1];
    for(r=0;r<n;r++)for(c=0;c<=n-11;c++){var a=true,b=true;for(k=0;k<11;k++){if(T[r][c+k]!==p1[k])a=false;if(T[r][c+k]!==p2[k])b=false}if(a||b)s+=40}
    for(c=0;c<n;c++)for(r=0;r<=n-11;r++){a=true;b=true;for(k=0;k<11;k++){if(T[r+k][c]!==p1[k])a=false;if(T[r+k][c]!==p2[k])b=false}if(a||b)s+=40}
    var dark=0;for(r=0;r<n;r++)for(c=0;c<n;c++)dark+=T[r][c];s+=Math.floor(Math.abs(dark*100/(n*n)-50)/5)*10;return s}
  function svg(text,px){var T=matrix(text),n=T.length,q=5,sz=n+2*q,d='';
    for(var r=0;r<n;r++)for(var c=0;c<n;c++)if(T[r][c])d+='M'+(c+q)+' '+(r+q)+'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+sz+' '+sz+'" width="'+(px||180)+'" height="'+(px||180)+'" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="'+sz+'" height="'+sz+'" fill="#fff"/><path d="'+d+'" fill="#000"/></svg>'}
  return {matrix:matrix,svg:svg};
})();
