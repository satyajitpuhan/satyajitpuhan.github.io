
"use strict";
const $ = s => document.querySelector(s);
const S = { W:0, H:0, rgba:null, lum:null, chroma:null, axes:null, box:null, t:2,
  ticksX:[], ticksY:[], cal:{x:null,y:null}, excl:[], autoExcl:[], series:[], seriesMeta:{},
  mode:null, drag:null, overlay:true, tokens:{x:[],y:[]}, busy:false };
const view = $('#view'), vctx = view.getContext('2d');
let work = document.createElement('canvas'), wctx = work.getContext('2d', {willReadFrequently:true});

/* ---------------- status ---------------- */
function log(msg, cls=''){ const d=document.createElement('div'); d.className=cls; d.textContent=msg; $('#status').appendChild(d); $('#status').scrollTop=1e9; }
function clearLog(){ $('#status').innerHTML=''; }

/* ---------------- input ---------------- */
const drop=$('#drop');
drop.onclick=()=>$('#file').click();
$('#file').onchange=e=>{ if(e.target.files[0]) loadFile(e.target.files[0]); };
['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('hover');}));
['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('hover');}));
drop.addEventListener('drop',e=>{ const f=e.dataTransfer.files[0]; if(f) loadFile(f); });
document.addEventListener('dragover',e=>e.preventDefault());
document.addEventListener('drop',e=>{ e.preventDefault(); const f=e.dataTransfer&&e.dataTransfer.files[0]; if(f&&(f.type.startsWith('image/')||isPdf(f))&&!e.target.closest('#drop')) loadFile(f); });
window.addEventListener('paste',e=>{ for(const it of (e.clipboardData||{}).items||[]){ if(it.type.startsWith('image/')){ loadFile(it.getAsFile()); break; } } });
$('#bNew').onclick=()=>{ $('#file').value=''; $('#file').click(); };

function loadFile(file){ if(isPdf(file)){ openPdf(file); return; } document.body.classList.remove('pdf','pdfopen');
  S.fileName=(file.name||'plot').replace(/\.[^.]+$/,'');
  const img=new Image();
  img.onload=()=>{ start(img).catch(err=>{ console.error(err); log('Error: '+err.message,'err'); }); };
  img.src=URL.createObjectURL(file);
}
window.loadFromURL = (url,name)=>new Promise(res=>{ const img=new Image(); img.onload=async()=>{ S.fileName=name||'plot'; await start(img); res(true); }; img.src=url; });

/* ---------------- pipeline ---------------- */
function prepare(img,w,h){ // put an image (or a crop) on the working canvas and compute lightness / colourfulness
  S.below=false; let s=1, m=Math.max(w,h);
  if(m<1100) s=Math.min(3,1100/m); else if(m>2600) s=2600/m;
  S.scale=s; S.W=Math.round(w*s); S.H=Math.round(h*s); S.faded=null; S.legendBox=null;
  work=document.createElement('canvas'); wctx=work.getContext('2d',{willReadFrequently:true});
  work.width=S.W; work.height=S.H;
  wctx.fillStyle='#fff'; wctx.fillRect(0,0,S.W,S.H);
  wctx.imageSmoothingEnabled=true; wctx.imageSmoothingQuality='high';
  wctx.drawImage(img,0,0,S.W,S.H);
  S.rgba=wctx.getImageData(0,0,S.W,S.H).data;
  darkRim();
  const N=S.W*S.H; S.lum=new Uint8Array(N); S.chroma=new Uint8Array(N);
  for(let i=0,j=0;i<N;i++,j+=4){ const r=S.rgba[j],g=S.rgba[j+1],b=S.rgba[j+2];
    S.lum[i]=(0.299*r+0.587*g+0.114*b)|0; S.chroma[i]=Math.max(r,g,b)-Math.min(r,g,b); }
  { const h=new Uint32Array(256); for(let i=0;i<N;i++) h[S.lum[i]]++; let c=0,k=0; for(;k<256;k++){ c+=h[k]; if(c>=N/2) break; } S.bg=k; S.darkT=Math.max(90,Math.min(170,k-80)); }
  view.width=S.W; view.height=S.H;
}
function darkRim(){ // a screenshot with a black rim or black rounded corners around a light page: the rim is painted white
  const {W,H,rgba}=S, L=(x,y)=>{ const j=4*(y*W+x); return 0.299*rgba[j]+0.587*rgba[j+1]+0.114*rgba[j+2]; };
  const side=(n,f)=>{ let k=0,m=0; for(let i=0;i<n;i+=3){ m++; if(f(i)<70) k++; } return k/m; }; const D=[side(W,i=>L(i,1)),side(W,i=>L(i,H-2)),side(H,i=>L(1,i)),side(H,i=>L(W-2,i))]; if(D.filter(v=>v>=0.4).length<3) return;
  let n=0,l=0; for(let y=Math.round(0.1*H);y<0.9*H;y+=5) for(let x=Math.round(0.1*W);x<0.9*W;x+=5){ n++; if(L(x,y)>200) l++; } if(l<0.5*n) return; // a dark page stays dark
  const mark=new Uint8Array(W*H), run=(len,max,at)=>{ let last=-1; for(let k=0;k<max;k++){ if(L(...at(k))<235) last=k; else if(k-last>4) break; } if(last>=max-1) return; for(let k=0;k<=last;k++){ const [x,y]=at(k); mark[y*W+x]=1; } }; const mx=Math.round(0.06*W), my=Math.round(0.08*H);
  for(let x=0;x<W;x++){ run(H,my,k=>[x,k]); run(H,my,k=>[x,H-1-k]); } for(let y=0;y<H;y++){ run(W,mx,k=>[k,y]); run(W,mx,k=>[W-1-k,y]); }
  for(let i=0;i<mark.length;i++) if(mark[i]) rgba[4*i]=rgba[4*i+1]=rgba[4*i+2]=rgba[4*i+3]=255; wctx.putImageData(new ImageData(rgba,W,H),0,0);
}
/* ---------------- old prints and scans ---------------- */
function cleanScan(img){ // even out yellowed or shaded paper, remove grain, straighten a small tilt
  S.scan=null; const w=img.naturalWidth,h=img.naturalHeight; if(w<80||h<80||w*h>3.2e7) return img;
  let cv=document.createElement('canvas'); cv.width=w; cv.height=h; let cx=cv.getContext('2d',{willReadFrequently:true}); cx.fillStyle='#fff'; cx.fillRect(0,0,w,h); cx.drawImage(img,0,0,w,h);
  const id=cx.getImageData(0,0,w,h), d=id.data, info={};
  // paper colour and grain from the outer margin
  const M=[], mg=Math.max(3,Math.round(0.02*Math.min(w,h))), step=Math.max(1,Math.round((w+h)/900)); const L=j=>0.299*d[j]+0.587*d[j+1]+0.114*d[j+2];
  for(let y=1;y<h-1;y+=step) for(let x=1;x<w-1;x+=(y<mg||y>=h-mg)?step:(x<mg?1:(x<w-mg?w-mg-x:1))){ const j=4*(y*w+x); M.push([L(j),Math.max(d[j],d[j+1],d[j+2])-Math.min(d[j],d[j+1],d[j+2]),Math.abs(L(j)-L(j+4))]); }
  const q=(k,f)=>{ const a=M.map(m=>m[k]).sort((a,b)=>a-b); return a[Math.floor(a.length*f)]; }; const paper=q(0,0.5), tint=q(1,0.5), grain=q(2,0.6)/0.95, spread=q(0,0.9)-q(0,0.1);
  const scan=(paper<249||tint>8)&&(grain>=0.9||spread>9)&&paper>70;
  let changed=false;
  if(scan){ // smooth paper brightness: quadratic surface fitted to the bright pixels, per colour channel
    const P=[], st=Math.max(2,Math.round(Math.sqrt(w*h/14000))); for(let y=0;y<h;y+=st) for(let x=0;x<w;x+=st) P.push([x/w-0.5,y/h-0.5,4*(y*w+x)]);
    const F=p=>[1,p[0],p[1],p[0]*p[0],p[0]*p[1],p[1]*p[1]]; const fit=[];
    for(let c=0;c<3;c++){ let co=null; for(let it=0;it<6;it++){ const A=Array.from({length:6},()=>new Float64Array(7)); let n=0; const tol=it<2?26:it<4?16:11;
        for(const p of P){ const v=d[p[2]+c], f=F(p); if(co){ let s=0; for(let k=0;k<6;k++) s+=co[k]*f[k]; if(v<s-tol||v>s+2.5*tol) continue; } n++; for(let a=0;a<6;a++){ for(let b=0;b<6;b++) A[a][b]+=f[a]*f[b]; A[a][6]+=f[a]*v; } }
        if(n<200) break; for(let a=0;a<6;a++){ let m=a; for(let b=a+1;b<6;b++) if(Math.abs(A[b][a])>Math.abs(A[m][a])) m=b; [A[a],A[m]]=[A[m],A[a]]; if(Math.abs(A[a][a])<1e-9) break; for(let b=0;b<6;b++) if(b!==a){ const r=A[b][a]/A[a][a]; for(let k=a;k<7;k++) A[b][k]-=r*A[a][k]; } } co=A.map((r,k)=>r[6]/r[k]); }
      fit.push(co); }
    const lo=[]; { const a=[]; for(const p of P){ const f=F(p); let s=0; for(let k=0;k<6;k++) s+=fit[1][k]*f[k]; a.push(d[p[2]+1]/Math.max(40,s)); } a.sort((x,y)=>x-y); lo.push(Math.min(0.6,a[Math.floor(a.length*0.004)])); }
    const g=255/(1-lo[0]*0.85), out=new Float32Array(w*h*3);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const f=F([x/w-0.5,y/h-0.5]), j=4*(y*w+x); for(let c=0;c<3;c++){ let s=0; for(let k=0;k<6;k++) s+=fit[c][k]*f[k]; out[3*(y*w+x)+c]=255-(1-d[j+c]/Math.max(40,s))*g; } }
    const nz=grain*255/paper*g/255; if(nz>1.6){ const r=1, t=new Float32Array(out.length), W0=nz>5?1:0.6; for(let y=0;y<h;y++) for(let x=0;x<w;x++) for(let c=0;c<3;c++){ const i0=3*(y*w+x)+c; let dp=0; for(let b=-1;b<=1;b++) for(let a=-1;a<=1;a++){ const X=x+a,Y=y+b; if(X>=0&&Y>=0&&X<w&&Y<h) dp+=255-out[3*(Y*w+X)+c]; } dp/=9; const W1=dp>4.5*nz+6?0.12:W0; let s=0,n=0; for(let b=-r;b<=r;b++) for(let a=-r;a<=r;a++){ const X=x+a,Y=y+b; if(X<0||Y<0||X>=w||Y>=h) continue; const k=(a||b)?W1:1; s+=k*out[3*(Y*w+X)+c]; n+=k; } t[3*(y*w+x)+c]=s/n; } out.set(t); }
    const cut=Math.max(8,2.2*nz); for(let i=0;i<w*h;i++) for(let c=0;c<3;c++){ let v=out[3*i+c]; const e=255-v; if(e<cut) v=255; else if(e<2*cut) v=255-2*(e-cut); d[4*i+c]=Math.max(0,Math.min(255,v)); }
    cx.putImageData(id,0,0); changed=true; info.paper=true; }
  // tilt: the angle at which the dark pixels line up best in rows and columns
  const D=[]; { const dark=scan?150:Math.min(150,paper-70); const all=[]; for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(L(4*(y*w+x))<dark) all.push(x,y); const n=all.length/2, s=Math.max(1,Math.ceil(n/45000)); if(n<0.25*w*h) for(let k=0;k<n;k+=s) D.push([all[2*k]-w/2,all[2*k+1]-h/2]); }
  if(D.length>300){ const R=Math.ceil(Math.hypot(w,h)/2)+3, H1=new Float32Array(2*R),H2=new Float32Array(2*R); const score=deg=>{ H1.fill(0);H2.fill(0); const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a); for(const [x,y] of D){ const u=x*c-y*s+R,v=x*s+y*c+R; const iu=Math.floor(u),iv=Math.floor(v),fu=u-iu,fv=v-iv; H1[iu]+=1-fu;H1[iu+1]+=fu;H2[iv]+=1-fv;H2[iv+1]+=fv; } let t=0; for(let k=0;k<2*R;k++) t+=H1[k]*H1[k]+H2[k]*H2[k]; return t; };
    const s0=score(0); let best=[0,s0]; for(let a=-3;a<=3.001;a+=0.15){ const v=score(a); if(v>best[1]) best=[a,v]; } const c0=best[0]; for(let a=c0-0.14;a<=c0+0.141;a+=0.02){ const v=score(a); if(v>best[1]) best=[a,v]; }
    if(Math.abs(best[0])>=0.08&&best[1]>1.1*s0){ const c2=document.createElement('canvas'); c2.width=w; c2.height=h; const x2=c2.getContext('2d',{willReadFrequently:true}); x2.fillStyle='#fff'; x2.fillRect(0,0,w,h); x2.imageSmoothingQuality='high'; x2.translate(w/2,h/2); x2.rotate(best[0]*Math.PI/180); x2.drawImage(cv,-w/2,-h/2); cv=c2; changed=true; info.tilt=best[0]; } }
  if(!changed) return img;
  cv.naturalWidth=w; cv.naturalHeight=h; S.scan=info;
  if(info.paper) log('✓ Old print or scan: paper colour and shading removed','ok'); if(info.tilt) log(`✓ Tilt of ${Math.abs(info.tilt).toFixed(2)}° corrected`,'ok');
  return cv;
}
async function start(img){
  if(S.busy) return; S.busy=true;
  try{
    clearLog(); try{ img=cleanScan(img); }catch(e){ console.warn(e); } S.grid=null; $('#overview').style.display='none'; $('#bCsvSep').textContent='One CSV per series';
    const w=img.naturalWidth,h=img.naturalHeight;
    prepare(img,w,h);
    document.body.classList.add('work'); for(const id of ['seriesCard','dataCard','axesCard']) $('#'+id).style.display='none'; isBusy(true); $('#viewWrap').style.display='block'; $('#tools').style.display='flex';
    S.excl=[]; S.autoExcl=[]; S.autoMask=null; S.textRows=[]; S.seriesMeta={}; S.series=[]; S.box=null; S.cal={x:null,y:null};
    log(`Image ${w}×${h}px`+(S.scale!==1?` (working at ${S.W}×${S.H})`:''));
    render();
    S.panelIdx=0; S.force=false; S.own={x:true,y:true}; $('#notPlot').style.display='none';
    S.found=null; if(typeof findByModel==='function') try{ S.found=await findByModel(img); }catch(e){ console.warn(e); }
    let cells=null; if(S.found&&S.found.boxes.length) cells=framesOfModel(); else cells=findGrid();
    if(cells){ await readGrid(img,cells); return; }
    detectAxes(); if(S.found&&S.found.one) useFrame(S.found.one,0,0);
    if(S.panels&&S.panels.length>1) log(`✓ ${S.panels.length} plot panels found — using the largest (change under Axes)`,'ok');
    else if(S.axes.ok) log('✓ Plot frame / axis lines found','ok'); else log('! Axis lines unclear — using estimated plot area (drag "Set plot area" to fix)','warn');
    buildPanelUI();
    await analysePanel();
  } finally { S.busy=false; showResult(); }
}

/* ---------------- figures with several plots ---------------- */
function findGrid(){ // panels of equal size, at least two side by side or three in all; boxes in original pixels
  pageBackground();
  const {W,H}=S, near=(a,b,t)=>Math.abs(a-b)<=t;
  for(const [pred,tk] of [[isDarkIdx,0],[isDarkIdx,Math.round(8+0.012*Math.max(W,H))],[isLightLineIdx,0]]){
    if(pred===isLightLineIdx){ const g=detectGrayPanel(); if(g&&(g.R-g.L)*(g.B-g.T)>0.4*W*H) return null; }
    const all=detectPanels(pred,0.07,0.07,tk).filter(p=>p.axes.top&&p.axes.right || pred===isDarkIdx&&!tk);
    const glued=touchingPlots(all,pred); if(glued) return inRows(glued);
    const twin=all.filter(p=>all.some(q=>q!==p&&near(q.R-q.L,p.R-p.L,0.03*(p.R-p.L)+3)&&near(q.B-q.T,p.B-p.T,0.03*(p.B-p.T)+3)&&(near(q.L,p.L,6)||near(q.T,p.T,6))));
    const keep=[]; for(const p of twin){ if(keep.some(q=>Math.min(p.R,q.R)-Math.max(p.L,q.L)>4&&Math.min(p.B,q.B)-Math.max(p.T,q.T)>4)) continue; keep.push(p); }
    const side=keep.some(p=>keep.some(q=>q.L>=p.R-4&&near(q.T,p.T,6)));
    const more=mates(keep,pred), pair=keep.length===2&&keep.every(p=>p.axes.top&&p.axes.right&&p.B-p.T>0.2*H)&&near(keep[0].L,keep[1].L,6); if(!(side&&keep.length>=2) && !(keep.length>=3) && !more && !pair) continue; if(more){ keep.length=0; keep.push(...more); }
    return inRows(keep);
  }
  return null;
}
function inRows(P){ // boxes in original pixels, numbered row by row
  const s=S.scale, out=[]; cluster(P,'T',8).forEach((r,ri)=>r.sort((a,b)=>a.L-b.L).forEach((p,ci)=>out.push({L:p.L/s,R:p.R/s,T:p.T/s,B:p.B/s,row:ri+1,col:ci+1,th:(p.th||median([p.axes.left.c1-p.axes.left.c0+1,p.axes.bottom.c1-p.axes.bottom.c0+1]))/s,of:p.of?{L:p.of.L/s,R:p.of.R/s,T:p.of.T/s,B:p.of.B/s}:null})));
  return out;
}
/* ---- plots that touch each other: lines as strong as the frame, with the same tick marks standing on them, part one frame into cells ---- */
function touchingPlots(all,pred){
  const ar=p=>(p.R-p.L)*(p.B-p.T), F=all.filter(p=>p.axes.top&&p.axes.right).sort((a,b)=>ar(b)-ar(a)), O=[];
  for(const p of F) if(!O.some(q=>p.L>=q.L-4&&p.R<=q.R+4&&p.T>=q.T-4&&p.B<=q.B+4)) O.push(p);
  let n=0; const C=[]; for(const p of O){ const c=cutFrame(p,pred); if(c.length>1){ n++; for(const q of c) q.of=p; } C.push(...c); } if(!n) return null;
  const big=Math.max(...C.map(ar)); return C.filter(p=>p.of||ar(p)>0.15*big);
}
function cutFrame(p,pred){
  const {W,H}=S, at=(x,y)=>x>=0&&y>=0&&x<W&&y<H&&pred(y*W+x), A=p.axes, th=Math.max(1,median([A.left.c1-A.left.c0+1,A.bottom.c1-A.bottom.c0+1,A.top.c1-A.top.c0+1,A.right.c1-A.right.c0+1]));
  // tick marks on one side of a line; a mark that runs through the whole plot is a line of its own
  const comb=(hz,g,a,b,s,z0,z1)=>{ const o=[]; let st=-1; for(let i=a+3;i<=b-2;i++){ let n=0; if(i<b-2) for(let d=1;d<=5;d++){ const q=s<0?g[0]-d:g[1]+d; if(hz?at(i,q):at(q,i)) n++; } if(n>=3){ if(st<0) st=i; continue; } if(st<0) continue; const w=i-st, c=(st+i-1)/2; st=-1; if(w>Math.max(7,2*th+2)) continue;
      let k=0,t=0; for(let q=z0+8;q<z1-8;q+=3){ t++; for(let e=-1;e<=1;e++) if(hz?at(Math.round(c)+e,q):at(q,Math.round(c)+e)){ k++; break; } } if(k<0.6*t) o.push(c); } return o; };
  const same=(a,b)=>{ if(b.length<2||b.length>150) return false; const hit=b.filter(v=>a.some(q=>Math.abs(q-v)<=1.6)).length; return b.length>=3?hit>=0.75*b.length&&a.length<=1.8*b.length+3:hit===b.length&&a.length<=4; };
  const cuts=(c,hz)=>{ const [a,b,z0,z1]=hz?[c.L,c.R,c.T,c.B]:[c.T,c.B,c.L,c.R], g0=hz?c.t:c.l, g1=hz?c.b:c.r, len=z1-z0, out=[]; if(len<0.1*(hz?H:W)||b-a<30) return out;
    const full=(z,st)=>{ let n=0,t=0; for(let i=a+1;i<b;i+=st){ t++; if(hz?at(i,z):at(z,i)) n++; else if(t-n>3+0.05*(b-a)/st) return false; } return n>=0.95*t; }, whole=z=>{ let g=0,k=0; const e=Math.max(6,0.05*(b-a)); for(let i=a+1;i<b;i++){ if(hz?at(i,z):at(z,i)){ k=0; continue; } if(!k) g++; k++; if(g>4||(i-a<e||b-i<e)&&k>2) return false; } return true; }; /* dashes and a tall error bar are no border */ let B=null;
    for(let z=Math.round(z0+Math.max(14,0.07*len));z<z1-Math.max(14,0.07*len);z++){ if(!full(z,5)||!full(z,1)) continue; let e=z; while(e<z+30&&full(e+1,1)) e++; const w=e-z+1, g=[z,e]; let sound=false; for(let q=z;q<=e;q++) if(whole(q)){ sound=true; break; } z=e+1; if(!sound) continue; if(w>2.4*th+2||w<0.45*th) continue;
      if(!B) B={i0:comb(hz,g0,a,b,1,z0,z1),o0:comb(hz,g0,a,b,-1,z0,z1),i1:comb(hz,g1,a,b,-1,z0,z1),o1:comb(hz,g1,a,b,1,z0,z1)}; const u=comb(hz,g,a,b,-1,z0,z1), d=comb(hz,g,a,b,1,z0,z1);
      if(!(out.length&&g[0]-out[out.length-1][1]<Math.max(14,0.05*len))){ g.ok=[[u,B.i1],[d,B.i0],[d,B.o1],[u,B.o0],[u,B.i0],[d,B.i1]].some(([x,y])=>same(x,y)); if(S.debug) (S.cutlog=S.cutlog||[]).push([hz?'h':'v',...g,g.ok,u.length,d.length,B.i1.length,B.i0.length,B.o1.length,B.o0.length]); out.push(g); } }
    if(out.some(g=>!g.ok)){ const ax=hz?c.l:c.b, own=g=>{ for(let i=g[0]-1;i<=g[1]+1;i++) for(const s of [-1,1]){ let k=1; while(k<=4&&(hz?at(s<0?ax[0]-k:ax[1]+k,i):at(i,s<0?ax[0]-k:ax[1]+k))) k++; if(k>4&&(s<0)===hz) return 1; } return 0; }; // a line drawn at a tick mark (y = 1) is more likely a line of the plot than a border: it is asked last
      for(const g of out.filter(g=>!g.ok&&g[1]-g[0]+1>=Math.min(0.65*th,Math.max(1,th-1))&&g[1]-g[0]+1<=1.5*th+1).map(g=>[own(g),g]).sort((a,b)=>a[0]-b[0]||a[1][0]-b[1][0]).map(q=>q[1])){ const lo=[g0,...out.filter(q=>q.ok&&q[0]<g[0])].pop(), hi=[...out.filter(q=>q.ok&&q[0]>g[0]),g1][0]; g.ok=restart(c,hz,lo[1],g,hi[0]); } }
    return out.filter(g=>g.ok); };
  // the numbers on the other axis start again at the line: its tick marks do not go on evenly, or the same numbers are printed twice
  const even=t=>{ if(t.length<3) return null; const e=t.slice(1).map((v,i)=>v-t[i]), m0=Math.min(...e), L=t[t.length-1]-t[0]; if(m0<8) return null; for(let n=1;L/n>=0.45*m0&&n+1-t.length<=1+0.25*t.length;n++){ const m=L/n; if(t.every(v=>{ const k=(v-t[0])/m; return Math.abs(k-Math.round(k))*m<=1.7; })) return true; } return false; }; // do all tick marks stand on one even ladder, with no more than one or two missing?
  const restart=(c,hz,z0,g,z1)=>{ const ax=hz?c.l:c.b, pos=(s,a,b)=>{ const o=[]; let st=-1,ln=0; const reach=i=>{ let k=0; while(k<40){ const q=s<0?ax[0]-1-k:ax[1]+1+k; if(!(hz?at(q,i):at(i,q))) break; k++; } return k; };
      for(let i=Math.round(a)+2;i<=b-1;i++){ const k=i<b-1?reach(i):0; if(k>=3){ if(st<0){ st=i; ln=0; } ln=Math.max(ln,k); } else if(st>=0){ if(i-st<=Math.max(7,2*th+2)&&ln<40) o.push({p:(st+i-1)/2,k:ln}); st=-1; } } return o; };
    for(const s of hz?[-1,1]:[1,-1]){ const A=pos(s,z0,g[0]), D=pos(s,g[1],z1), all=[...A,...D]; if(S.debug) (S.rlog=S.rlog||[]).push([hz?'h':'v',s,z0,...g,z1,A.map(t=>t.p+'/'+t.k).join(' '),D.map(t=>t.p+'/'+t.k).join(' ')]); if(A.length<2&&D.length<2) continue; const ks=all.map(t=>t.k).sort((a,b)=>b-a), mx=ks[Math.min(ks.length-1,2)], M=q=>q.filter(t=>t.k>=0.8*mx).map(t=>t.p), a=M(A), d=M(D), lo=t=>t.k>=Math.min(0.8*mx,mx-1), a2=A.filter(lo).map(t=>t.p), d2=D.filter(lo).map(t=>t.p); if(a2.length&&d2.length&&even([...a2,...d2])===false&&even([...a,...d])!==true) return true; if(!a.length||!d.length||Math.max(a.length,d.length)<2) continue;
      const lat=t=>{ if(t.length<2) return null; const e=t.slice(1).map((v,i)=>v-t[i]), m=median(e); return e.every(v=>{ const k=Math.round(v/m); return k>=1&&Math.abs(v-k*m)<=1.6+0.03*m; })?(t[t.length-1]-t[0])/Math.round((t[t.length-1]-t[0])/m):null; }, la=lat(a), ld=lat(d); if(a.length>1&&!la||d.length>1&&!ld) continue;
      if(la&&ld&&Math.abs(la-ld)>0.06*Math.max(la,ld)+1) return true; const l=a.length>=d.length?la:ld, [p,q]=a.length>=d.length?[a,d]:[d,a]; if(l<12) continue; const off=q.filter(v=>{ const k=(v-p[0])/l; return Math.abs(k-Math.round(k))*l>Math.max(3,0.12*l); }).length; if(off===q.length&&q.length+p.length>=4) return true; }
    // the same numbers beside both parts
    const h0=g[0]-z0, h1=z1-g[1]; if(Math.abs(h0-h1)>3||h0<40) return false; const n=Math.round(Math.min(h0,h1)), wd=Math.round(0.12*(hz?W:H)), ink=(k,i)=>{ const q=hz?ax[0]-4-k:ax[1]+4+k; return hz?at(q,i):at(i,q); }; let best=0;
    for(let sh=-2;sh<=2;sh++){ let u=0,b=0; for(let k=0;k<wd;k+=2) for(let i=Math.round(0.08*n);i<0.92*n;i++){ const x=ink(k,Math.round(z0)+i), y=ink(k,Math.round(g[1])+i+sh); if(x||y) u++; if(x&&y) b++; } if(u>40) best=Math.max(best,b/u); } return best>0.6; };
  const go=(c,k)=>{ if(k>4) return [c]; for(const hz of [true,false]){ const g=cuts(c,hz); if(!g.length||g.length>12) continue; const o=[]; let a=hz?c.t:c.l; for(const e of [...g,hz?c.b:c.r]){ o.push(hz?{...c,t:a,b:e,T:a[1],B:e[0]}:{...c,l:a,r:e,L:a[1],R:e[0]}); a=e; } return o.flatMap(q=>go(q,k+1)); } return [c]; };
  const o=go({L:p.L,R:p.R,T:p.T,B:p.B,l:[A.left.c0,A.left.c1],r:[A.right.c0,A.right.c1],t:[A.top.c0,A.top.c1],b:[A.bottom.c0,A.bottom.c1]},0); if(o.length<2) return [p];
  // every plot has a drawn bottom and left side; an empty place in the last row has not
  const side=(g,a,b,hz)=>{ let n=0; for(let i=Math.round(a);i<=b;i++) for(let z=g[0]-1;z<=g[1]+1;z++) if(hz?at(i,z):at(z,i)){ n++; break; } return n/Math.max(1,b-a+1); };
  const ln=(g,a,b)=>({c0:g[0],c1:g[1],a0:a,a1:b}); return o.filter(c=>side(c.b,c.L,c.R,true)>=0.6&&side(c.l,c.T,c.B,false)>=0.6).map(c=>({L:c.L,R:c.R,T:c.T,B:c.B,th,axes:{left:ln(c.l,c.T,c.B),right:ln(c.r,c.T,c.B),top:ln(c.t,c.L,c.R),bottom:ln(c.b,c.L,c.R),ok:true}}));
}
const PANEL_FIELDS=['legend','textOnly','legendBox','faded','inkMap','W','H','scale','rgba','lum','chroma','bg','darkT','pageRGB','pageLum','lineMode','panelRGB','panels','axes','box','t','ticksX','ticksY','cal','excl','autoExcl','autoMask','textRows','series','seriesMeta','tokens','inner','titleX','titleY','check','force','model'];
function savePanel(){ const g=S.grid; if(!g||g.cur<0) return; const st={work,log:$('#status').innerHTML}; for(const k of PANEL_FIELDS) st[k]=S[k]; st.titleX=$('#xTitle').value; st.titleY=$('#yTitle').value; if(S.debug) st.ci=(g.cells[g.cur].st&&g.cells[g.cur].st.ci)||S.ci; g.cells[g.cur].st=st; }
function showPanel(i){ const g=S.grid; savePanel(); const st=g.cells[i].st; if(!st) return; g.cur=i;
  for(const k of PANEL_FIELDS) S[k]=st[k]; work=st.work; wctx=work.getContext('2d'); view.width=S.W; view.height=S.H;
  $('#axesCard').style.display='block'; fillAxisUI(); buildSeriesUI(); convertAndShow(); $('#panelSel').value=i; drawOverview(); }
async function readGrid(img,cells){
  const w=img.naturalWidth,h=img.naturalHeight; S.grid={img,cells,cur:-1};
  log(`✓ ${cells.length} separate plots found; reading each one with its own axes`,'ok');
  const summary=$('#status').innerHTML; $('#bCsvSep').textContent='One CSV per series'; drawOverview();
  for(let i=0;i<cells.length;i++){
    const c=cells[i], cw=c.R-c.L, ch=c.B-c.T;
    const cut=cells.some(q=>q.of), g=cut?2.5*c.th+3:0, oth=cells.filter(q=>q!==c), tch={l:false,r:false,t:false,b:false}; // plots glued to this one
    if(cut) for(const q of oth){ const ov=Math.min(q.B,c.B)-Math.max(q.T,c.T)>4, oh=Math.min(q.R,c.R)-Math.max(q.L,c.L)>4; if(ov&&Math.abs(q.R-c.L)<=g) tch.l=true; if(ov&&Math.abs(q.L-c.R)<=g) tch.r=true; if(oh&&Math.abs(q.B-c.T)<=g) tch.t=true; if(oh&&Math.abs(q.T-c.B)<=g) tch.b=true; }
    const left=Math.max(0,...oth.filter(q=>q.R<=c.L+3&&q.T<c.B-3&&q.B>c.T+3&&!(tch.l&&Math.abs(q.R-c.L)<=g)).map(q=>q.R+c.th+2));
    const right=Math.min(w,...oth.filter(q=>q.L>=c.R-3&&q.T<c.B-3&&q.B>c.T+3&&!(tch.r&&Math.abs(q.L-c.R)<=g)).map(q=>q.L-c.th-2));
    const below=Math.min(h,...oth.filter(q=>q.T>=c.B-3&&q.L<c.R-3&&q.R>c.L+3&&!(tch.b&&Math.abs(q.T-c.B)<=g)).map(q=>q.T-c.th-2));
    const above=Math.max(0,...oth.filter(q=>q.B<=c.T+3&&q.L<c.R-3&&q.R>c.L+3&&!(tch.t&&Math.abs(q.B-c.T)<=g)).map(q=>q.B+c.th+1));
    const mx=c.th+Math.min(0.4*cw,0.03*w+6), my=c.th+Math.min(0.3*ch,0.02*h+4);
    const x0=Math.max(0,Math.floor(tch.l?c.L-mx:Math.max(left,c.L-0.6*cw))), x1=Math.min(w,Math.ceil(tch.r?c.R+mx:Math.min(c.R+0.07*cw,Math.max(right,c.R+3),w)));
    const y0=Math.max(0,Math.floor(tch.t?c.T-my:Math.max(above,c.T-0.05*ch))), y1=Math.min(h,Math.ceil(tch.b?c.B+my:Math.min(below,c.B+0.5*ch)));
    const cv=document.createElement('canvas'); cv.width=x1-x0; cv.height=y1-y0; const cc=cv.getContext('2d',{willReadFrequently:true}); cc.drawImage(img,x0,y0,x1-x0,y1-y0,0,0,x1-x0,y1-y0);
    if(cut) alone(cc,c,oth,x0,y0,x1-x0,y1-y0,tch);
    if(S.grid.cur>=0) savePanel(); S.grid.cur=-1;
    $('#status').innerHTML=summary; log(`Plot ${i+1} of ${cells.length} (row ${c.row}, column ${c.col})`);
    prepare(cv,cv.width,cv.height); c.x0=x0; c.y0=y0; S.cellNo=i+1; S.below=below<h||tch.b;
    S.seriesMeta={}; S.series=[]; S.box=null; S.panelIdx=0; S.force=true;
    detectAxes(); S.panels=S.panels.slice(0,1);
    if(!S.axes.ok||Math.abs(S.box.L/S.scale+x0-c.L)>6||Math.abs(S.box.B/S.scale+y0-c.B)>6||(cut||S.found)&&(Math.abs(S.box.R/S.scale+x0-c.R)>3||Math.abs(S.box.T/S.scale+y0-c.T)>3)){ // trust the box found in the full figure
      const s=S.scale,L=Math.round((c.L-x0)*s),R=Math.round((c.R-x0)*s),T=Math.round((c.T-y0)*s),B=Math.round((c.B-y0)*s);
      S.box={L,T,R,B}; S.t=Math.max(1,Math.round(s*(cut?c.th:1))); const u=cut?S.t-1:1; S.axes={left:{c0:L-u,c1:L,a0:T,a1:B},bottom:{c0:B,c1:B+u,a0:L,a1:R},top:null,right:null,ok:true}; }
    try{ await analysePanel(); }catch(e){ console.error(e); log('Error: '+e.message,'err'); }
    c.ownInk=S.own; S.grid.cur=i; savePanel(); drawOverview();
    await new Promise(r=>setTimeout(r,0));
  }
  S.grid.cur=-1; try{ voteAxes(); }catch(e){ console.warn(e); } shareAxes(); buildPanelUI(); for(let i=cells.length-1;i>=0;i--) showPanel(i);
  const bad=cells.filter(c=>!c.st.cal.x||!c.st.cal.y).length, pts=cells.reduce((t,c)=>t+c.st.series.reduce((u,s)=>u+s.points.length,0),0);
  $('#status').innerHTML=summary; log(`✓ ${cells.length-bad} of ${cells.length} plots read, ${pts} points in all`,bad?'warn':'ok');
  if(bad) log('! Plots marked red need two reference values: click one above and fill in its axes','warn');
  cells.forEach(c=>{ c.st.log=null; }); drawOverview();
}
function alone(cc,c,oth,x0,y0,w,h,tch){ // one plot of a glued figure by itself: its neighbours are painted over, and so are numbers that the cut runs through
  const id=cc.getImageData(0,0,w,h), d=id.data, pg=S.pageRGB, t=Math.ceil(c.th)+1, own=(x,y)=>x>=c.L-x0-t&&x<=c.R-x0+t&&y>=c.T-y0-t&&y<=c.B-y0+t; const wipe=(x,y)=>{ const j=4*(y*w+x); d[j]=pg[0]; d[j+1]=pg[1]; d[j+2]=pg[2]; d[j+3]=255; };
  for(const q of oth) for(let y=Math.max(0,Math.floor(q.T-y0-t));y<=Math.min(h-1,q.B-y0+t);y++) for(let x=Math.max(0,Math.floor(q.L-x0-t));x<=Math.min(w-1,q.R-x0+t);x++) if(!own(x,y)) wipe(x,y);
  const b=new Uint8Array(w*h), pl=0.299*pg[0]+0.587*pg[1]+0.114*pg[2]; for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(!own(x,y)){ const j=4*(y*w+x); if(0.299*d[j]+0.587*d[j+1]+0.114*d[j+2]<pl-30) b[y*w+x]=1; }
  const C=[], seen=new Uint8Array(w*h); for(let i=0;i<w*h;i++){ if(!b[i]||seen[i]) continue; const q=[i]; seen[i]=1; const r={x0:w,x1:0,y0:h,y1:0,q}; for(let k=0;k<q.length;k++){ const x=q[k]%w,y=(q[k]/w)|0; r.x0=Math.min(r.x0,x); r.x1=Math.max(r.x1,x); r.y0=Math.min(r.y0,y); r.y1=Math.max(r.y1,y); for(let v=-1;v<=1;v++) for(let u=-1;u<=1;u++){ const X=x+u,Y=y+v,n=Y*w+X; if(X>=0&&Y>=0&&X<w&&Y<h&&b[n]&&!seen[n]){ seen[n]=1; q.push(n); } } } C.push(r); }
  const bad=C.filter(r=>tch.l&&r.x0<=0||tch.r&&r.x1>=w-1||tch.t&&r.y0<=0||tch.b&&r.y1>=h-1), S1=new Set(bad); for(let k=0;k<bad.length;k++){ const a=bad[k], H1=a.y1-a.y0+1; for(const r of C) if(!S1.has(r)){ const g=Math.max(r.x0-a.x1,a.x0-r.x1), H2=Math.max(H1,r.y1-r.y0+1); if(g<=0.45*H2&&H2<0.09*h+14&&Math.min(a.y1,r.y1)-Math.max(a.y0,r.y0)>-0.2*H2){ S1.add(r); bad.push(r); } } }
  for(const r of bad) for(const i of r.q){ const x=i%w,y=(i/w)|0; for(let v=-1;v<=1;v++) for(let u=-1;u<=1;u++){ const X=x+u,Y=y+v; if(X>=0&&Y>=0&&X<w&&Y<h&&!own(X,Y)) wipe(X,Y); } }
  cc.putImageData(id,0,0);
}
function ownLabels(){ // is anything printed where this plot's axis numbers would be?
  const b=S.box,w=b.R-b.L,h=b.B-b.T, out=k=>k.length?Math.max(0,...k.map(t=>t.out)):0;
  const near=(T,v)=>T.some(t=>Math.abs(t.p-v)<=S.t+2); // the outward tick marks and the frame of the next plot are no numbers
  const ink=(x0,y0,x1,y1,down)=>{ x0=Math.max(0,Math.round(x0)); y0=Math.max(0,Math.round(y0)); x1=Math.min(S.W,Math.ceil(x1)); y1=Math.min(S.H,Math.ceil(y1)); const A=down?[y0,y1,x0,x1]:[x0,x1,y0,y1]; let n=0;
    for(let a=A[0];a<A[1];a++){ let k=0,r=0; for(let c=A[2];c<A[3];c++) if(isDarkIdx(down?a*S.W+c:c*S.W+a)){ r++; if(!down||!near(S.ticksX,c)) k++; } if(down&&r>0.6*(A[3]-A[2])) break; n+=k; } return n>12; };
  return {x:ink(b.L+4,b.B+S.t+out(S.ticksX)+3,b.R-4,b.B+S.t+out(S.ticksX)+Math.max(8,0.065*h),true), y:ink(Math.max(4*S.scale,b.L-0.13*w),b.T+4,b.L-S.t-out(S.ticksY)-3,b.B-4)};
}
function voteAxes(){ // plots of one size with the same tick marks and the same printed numbers have the same axis: their numbers are read together
  const {cells:C,img}=S.grid, w=img.naturalWidth, h=img.naturalHeight, cv=document.createElement('canvas'); cv.width=w; cv.height=h; const cx=cv.getContext('2d',{willReadFrequently:true}); cx.fillStyle='#fff'; cx.fillRect(0,0,w,h); cx.drawImage(img,0,0,w,h); const d=cx.getImageData(0,0,w,h).data, ink=(x,y)=>{ if(x<0||y<0||x>=w||y>=h) return false; const j=4*(y*w+x); return 0.299*d[j]+0.587*d[j+1]+0.114*d[j+2]<S.pageLum-70; };
  for(const ax of ['x','y']){ const X=ax==='x', lo=X?'L':'T', hi=X?'R':'B', off=X?'x0':'y0', H=C.filter(c=>c.st&&c.ownInk[ax]).map(c=>{ const s=c.st.scale, len=c[hi]-c[lo], t=(X?c.st.ticksX:c.st.ticksY).filter(t=>!t.grid), rel=p=>p/s+c[off]-c[lo], out=Math.max(0,...t.map(q=>q.out||0))/s;
      // the strip that holds the printed numbers: rows (columns) of ink until the first clear gap
      const a=Math.round(c[lo]+0.09*len), b=Math.round(c[hi]-0.09*len), z=Math.round(X?c.B+c.th+out+1:c.L-c.th-out-2), at=(k,i)=>X?ink(i,z+k):ink(z-k,i), any=k=>{ for(let i=a;i<=b;i++) if(at(k,i)) return true; return false; }; let k0=0; while(k0<0.05*h&&!any(k0)) k0++; let k1=k0, gap=0; for(let k=k0;k<k0+(X?0.07*h:0.12*w);k++){ if(any(k)){ k1=k; gap=0; } else if(++gap>=(X?2:7)) break; }
      const P=[]; for(let k=k0;k<=k1;k++) for(let i=a;i<=b;i++) if(at(k,i)) P.push([k-k0,i-Math.round(c[lo])]); return {c,s,len,rel,T:t.map(q=>rel(q.p)),P,on:new Set(P.map(q=>q[0]*8192+q[1])),wd:k1-k0,see:(k,i)=>at(k0+k,i+Math.round(c[lo]))}; });
    const hit=(p,q)=>p.filter(v=>q.some(u=>Math.abs(u-v)<=1.7)).length/p.length, ticks=(a,b)=>Math.abs(a.len-b.len)<=2.5&&Math.min(a.T.length,b.T.length)>=3&&hit(a.T,b.T)>=0.8&&hit(b.T,a.T)>=0.8;
    const give=(q,use)=>{ const own=q.c.st.cal[ax]; if(own&&own.net&&own.pts.length>=3) return; /* read by the trained reader: stays */ const c0=use.c, s1=use.q.s, o1=use.q.c[off]-use.q.c[lo], m=p=>(p/s1+o1+q.c[lo]-q.c[off])*q.s; q.c.st.cal={...q.c.st.cal,[ax]:{mode:c0.mode,a0:m(c0.a0),a1:c0.a1/s1*q.s,pts:c0.pts.map(p=>({...p,p:m(p.p)})),ref:c0.ref.map(r=>({p:round2(m(r.p)),v:r.v}))}}; };
    const same=(a,b)=>{ if(a.P.length<12||b.P.length<12||Math.abs(a.wd-b.wd)>3||!ticks(a,b)) return false;
      let best=0; for(let u=-1;u<=1;u++) for(let v=-2;v<=2;v++){ const f=(p,q,m)=>{ let n=0; for(const [k,i] of p){ let ok=false; for(let y=-1;y<=1&&!ok;y++) for(let x=-1;x<=1&&!ok;x++) if(q.has((k+m*u+y)*8192+i+m*v+x)) ok=true; if(ok) n++; } return n/p.length; }; best=Math.max(best,Math.min(f(a.P,b.on,1),f(b.P,a.on,-1))); } return best>=0.92; };
    const G=[]; for(const c of H){ const g=G.find(g=>same(g[0],c)); if(g) g.push(c); else G.push([c]); }
    for(const g of G){ if(g.length<2) continue; const K=g.filter(q=>q.c.st.cal[ax]).map(q=>{ const c=q.c.st.cal[ax], f=r=>((r+q.c[lo]-q.c[off])*q.s-c.a0)/c.a1; return {q,c,u:f(0),v:f(q.len),n:c.pts.length}; }); if(!K.length) continue;
      const near=(a,b)=>a.c.mode===b.c.mode&&Math.max(Math.abs(a.u-b.u),Math.abs(a.v-b.v))<0.012*Math.abs(b.v-b.u); let best=null; for(const k of K){ const m=K.filter(q=>near(q,k)), sc=m.reduce((t,q)=>t+q.n,0)+0.01*k.n; if(!best||sc>best.sc) best={sc,k,m}; }
      let use=best.k.n>=3||best.m.length>=2?best.k:null; if(best.k.n<=3&&K.every(k=>k.c.mode==='linear')){ // few numbers in each plot: all of them together
        const r=g.slice().sort((a,b)=>b.T.length-a.T.length)[0], TK=[]; for(const q of g) for(const t of (q.c.st.tokens||{})[ax]||[]){ if(!t.cands||!t.cands.length) continue; const p=q.rel(X?t.cx:t.cy)*r.s, o=TK.find(z=>Math.abs(z.p-p)<=0.012*r.len*r.s+2); if(o){ o.n++; o.ps.push(p); for(const c of t.cands) if(!o.cands.some(z=>z.v===c.v)) o.cands.push(c); } else TK.push({p,ps:[p],n:1,cands:t.cands.slice(),text:t.text,h:t.h}); }
        for(const t of TK) t.p=median(t.ps); const tk=(X?r.c.st.ticksX:r.c.st.ticksY).map(t=>({...t,p:r.rel(t.p)*r.s})), f=TK.length>=3?fitAxis(TK,'p',X?1:-1,r.len*r.s,tk):null; if(f&&f.mode==='linear'&&f.pts.length>=3&&f.pts.length>=best.k.n){ const z=v=>(v-f.a0)/f.a1; use={q:{c:{...r.c,[off]:r.c[lo]},s:r.s,len:r.len},c:f,u:z(0),v:z(r.len*r.s),n:f.pts.length}; } }
      if(!use) continue; for(const q of g){ q.use=use; const k=K.find(k=>k.q===q); if(!(k&&near(k,use))) give(q,use); } }
    // a title that runs into the numbers: the numbers of the other plots must be found under it
    const ends=q=>{ const c=q.c.st.cal[ax], f=r=>((r+q.c[lo]-q.c[off])*q.s-c.a0)/c.a1; return c&&!c.segs?[f(0),f(q.len)]:null; }, twins=q=>{ const a=ends(q); return !!a&&H.some(c=>{ if(c===q||!ticks(c,q)) return false; const b=ends(c); return b&&c.c.st.cal[ax].mode===q.c.st.cal[ax].mode&&Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]))<0.012*Math.abs(b[1]-b[0]); }); };
    for(const q of H){ const k=q.c.st.cal[ax]; if(q.use||k&&k.pts.length>=3||k&&twins(q)) continue; const b=H.filter(b=>b!==q&&b.P.length>=12&&ticks(b,q)&&((b.use?b.use.n:b.c.st.cal[ax]?b.c.st.cal[ax].pts.length:0)>=3||twins(b))).map(b=>{ let f=0; for(let u=-1;u<=1;u++) for(let v=-2;v<=2;v++){ let n=0; for(const [k,i] of b.P) if(q.see(k+u,i+v)) n++; f=Math.max(f,n/b.P.length); } return {b,f}; }).sort((a,c)=>c.f-a.f)[0]; if(!b||b.f<0.88) continue;
      give(q,b.b.use||{q:b.b,c:b.b.c.st.cal[ax]}); } }
}
function shareAxes(){ // plots without their own numbers take them from a plot in the same column (x) or row (y)
  const C=S.grid.cells, n=c=>c?c.pts.length:0;
  // two numbers printed over each other (1.0 and 0.0) can be read as one wrong number: an axis of two numbers that has one in common with two equal neighbours takes theirs
  for(const ax of ['x','y']){ const lo=ax==='x'?'L':'T', hi=ax==='x'?'R':'B', off=ax==='x'?'x0':'y0', V=c=>c.st.cal[ax].pts.map(p=>[p.p/c.st.scale+c[off]-c[lo],p.v]), at=(c,r)=>{ const k=c.st.cal[ax], u=((r+c[lo]-c[off])*c.st.scale-k.a0)/k.a1; return k.mode==='log'?10**u:u; }, G=C.filter(c=>n(c.st.cal[ax])>=2&&!c.st.cal[ax].shared);
    for(const c of G){ if(c.st.cal[ax].pts.length!==2||c.st.cal[ax].mode!=='linear') continue; const len=c[hi]-c[lo], K=G.filter(q=>q!==c&&q.st.cal[ax].mode==='linear'&&Math.abs(q[hi]-q[lo]-len)<=3), eq=(p,q)=>{ const s=Math.abs(at(p,len)-at(p,0)); return Math.abs(at(p,0)-at(q,0))<0.02*s&&Math.abs(at(p,len)-at(q,len))<0.02*s; };
      const ref=K.find(q=>!eq(q,c)&&K.filter(r=>eq(q,r)).length>=2); if(!ref||K.some(q=>eq(q,c))) continue; const s=Math.abs(at(ref,len)-at(ref,0)), ok=V(c).filter(([r,v])=>Math.abs(at(ref,r)-v)<0.02*s).length; if(ok===1){ const k=ref.st.cal[ax], s1=ref.st.scale, s2=c.st.scale, m=p=>(p/s1+ref[off]-ref[lo]+c[lo]-c[off])*s2; c.st.cal={...c.st.cal,[ax]:{mode:k.mode,a0:m(k.a0),a1:k.a1/s1*s2,pts:k.pts.map(p=>({...p,p:m(p.p)})),ref:k.ref.map(r=>({p:round2(m(r.p)),v:r.v})),shared:true,far:true,fixed:true}}; } } }
  for(const pass of [0,1]) for(const [ax,lo,hi,off,pick] of [['x','L','R','x0',(a,b)=>b.T-a.T],['y','T','B','y0',(a,b)=>a.L-b.L]]) for(const c of C){ // first the same column or row, then plots of the same size with the same tick marks
    if(c.st.cal[ax]||c.ownInk[ax]) continue; // it has numbers of its own: never guess from a neighbour
    let src=C.filter(q=>q!==c&&n(q.st.cal[ax])>=2&&(!q.st.cal[ax].shared||q.st.cal[ax].fixed)&&Math.abs(q[lo]-c[lo])<5&&Math.abs(q[hi]-c[hi])<5).sort((a,b)=>{ const w=q=>ax==='x'?q.T<c.T:q.L>c.L; return w(a)-w(b)||Math.abs(pick(c,a))-Math.abs(pick(c,b)); })[0], far=false; // the numbers stand below (x) or on the left (y); the other side only if there are none
    if(!src&&!pass) continue; if(!src){ const rel=q=>(ax==='x'?q.st.ticksX:q.st.ticksY).filter(t=>!t.grid).map(t=>t.p/q.st.scale+q[off]-q[lo]), len=q=>q[hi]-q[lo], T=rel(c), all=C.filter(q=>q!==c&&Math.abs(len(q)-len(c))<=3).flatMap(rel), like=q=>{ const U=rel(q), f=(a,b)=>a.filter(v=>b.some(w=>Math.abs(w-v)<=2)).length/a.length; return Math.abs(len(q)-len(c))<=3&&T.length>=4&&U.length>=4&&(f(T,U)>=0.8&&f(U,T)>=0.4||f(U,T)>=0.8&&f(T,all)>=0.8); };
      let K=C.filter(q=>q!==c&&n(q.st.cal[ax])>=2&&!q.st.cal[ax].far&&like(q)); if(!K.some(q=>n(q.st.cal[ax])>=3)&&K.filter(q=>!q.st.cal[ax].shared).length<2) K=[]; const ends=q=>{ const k=q.st.cal[ax], f=r=>((r+q[lo]-q[off])*q.st.scale-k.a0)/k.a1; return [k.mode,f(0),f(len(q))]; }; if(!K.length) continue; const e=ends(K[0]); if(!K.every(q=>{ const g=ends(q); return g[0]===e[0]&&Math.max(Math.abs(g[1]-e[1]),Math.abs(g[2]-e[2]))<0.015*Math.abs(e[2]-e[1]); })) continue; src=K[0]; far=true; }
    const k=src.st.cal[ax], s1=src.st.scale, s2=c.st.scale, m=p=>(p/s1+src[off]-c[off]+(far?c[lo]-src[lo]:0))*s2;
    c.st.cal={...c.st.cal,[ax]:{mode:k.mode,a0:m(k.a0),a1:k.a1/s1*s2,pts:k.pts.map(p=>({...p,p:m(p.p)})),ref:k.ref.map(r=>({p:round2(m(r.p)),v:r.v})),shared:true,far}};
  }
}
function drawOverview(){
  const g=S.grid, cv=$('#overview'); if(!g){ cv.style.display='none'; return; }
  const w=g.img.naturalWidth,h=g.img.naturalHeight, k=Math.min(1,1200/w,520/h); cv.width=Math.round(w*k); cv.height=Math.round(h*k); cv.style.display='block';
  const x=cv.getContext('2d'); x.imageSmoothingQuality='high'; x.drawImage(g.img,0,0,cv.width,cv.height);
  g.cells.forEach((c,i)=>{ const ok=c.st&&c.st.cal.x&&c.st.cal.y&&c.st.series.length, col=!c.st?'#94a3b8':ok?'#16a34a':'#dc2626';
    x.lineWidth=i===g.cur?4:2; x.strokeStyle=i===g.cur?'#2563eb':col; x.strokeRect(c.L*k,c.T*k,(c.R-c.L)*k,(c.B-c.T)*k);
    x.fillStyle=col; x.fillRect(c.L*k,c.T*k,20,17); x.fillStyle='#fff'; x.font='bold 12px system-ui'; x.textAlign='center'; x.fillText(i+1,c.L*k+10,c.T*k+13); });
}
async function analysePanel(){
  if(S.debug) S.ci=[];
  S.ocrLines=[]; refade(); S.legendBox=null;
  S.excl=[]; S.autoExcl=[]; S.autoMask=null; S.textRows=[]; S.cal={x:null,y:null}; S.titleX=''; S.titleY='';
  if(S.box&&!(S.box.R-S.box.L>=40&&S.box.B-S.box.T>=40)){ S.check={plot:false}; if(!S.force&&!S.recordOnly){ S.box={L:0,T:0,R:S.W-1,B:S.H-1}; showNotPlot(); return; } }
  detectTicks();
  S.own=S.grid?ownLabels():{x:true,y:true}; S.byModel=null; if(S.found) try{ S.byModel=axesOfModel(); for(const a of ['x','y']){ if(S.byModel[a].cal) S.own[a]=true; else if(S.grid&&!S.byModel[a].toks.length) S.own[a]=false; } }catch(e){ console.warn(e); }
  render();
  await runOCR();
  S.check=plotCheck();
  if(!S.check.plot&&!S.force&&!S.recordOnly){ showNotPlot(); return; }
  hideNotPlot();
  detectLegend();
  try{ await detectInnerText(); }catch(e){ console.warn(e); }
  guardBoxes();
  S.textOnly=[]; S.legend=[]; S.ocrLines=S.ocrLines||[]; try{ await findText(); }catch(e){ console.warn(e); }
  try{ textFrames(); }catch(e){ console.warn(e); }
  try{ legendKeys(); await legendNames(); }catch(e){ console.warn(e); }
  try{ if(S.legendBox&&S.autoExcl.includes(S.legendBox)){ S.autoExcl=[S.legendBox,...S.autoExcl.filter(r=>r!==S.legendBox)]; unfade(); } }catch(e){ console.warn(e); }
  $('#axesCard').style.display='block';
  fillAxisUI();
  S.model=null; if(typeof readByModel==='function') try{ S.model=await readByModel(); }catch(e){ console.warn(e); }
  extract();
}
function buildPanelUI(){
  const row=$('#panelRow'), sel=$('#panelSel');
  if(S.grid){ row.style.display='flex'; sel.innerHTML=''; S.grid.cells.forEach((c,i)=>{ const o=document.createElement('option'); o.value=i; o.textContent=`Plot ${i+1} (row ${c.row}, column ${c.col})`; sel.appendChild(o); }); return; }
  const P=S.panels||[];
  row.style.display=P.length>1?'flex':'none'; sel.innerHTML='';
  P.forEach((p,i)=>{ const o=document.createElement('option'); o.value=i; o.textContent=`Panel ${i+1} — ${i===0?'largest':'y '+Math.round(p.T/S.scale)+'–'+Math.round(p.B/S.scale)+' px'}`; sel.appendChild(o); });
  sel.value=S.panelIdx||0;
}

/* ---------------- is this a plot at all? ---------------- */
function realTicks(tk){ // tick marks or grid lines, at least three, spaced evenly or in a repeating (log) pattern
  const p=tk.map(t=>t.p); if(p.length<3) return false;
  const d=p.slice(1).map((v,i)=>v-p[i]).sort((a,b)=>a-b), m=d[d.length>>1];
  if(d.filter(v=>Math.abs(v-m)<=Math.max(2.5,0.06*m)).length>=0.7*d.length) return true;
  if(p.length<8) return false;
  const all=new Set(); for(const v of p) for(const o of [-1,0,1]) all.add(Math.round(v)+o);
  for(const a of p) for(const b of p){ const s=b-a; if(s<40) continue; const inside=p.filter(v=>v+s<=p[p.length-1]+1); if(inside.length>=5&&inside.filter(v=>all.has(Math.round(v+s))).length>=0.8*inside.length) return true; }
  return false;
}
function plotCheck(){
  const nx=S.cal.x?S.cal.x.pts.length:0, ny=S.cal.y?S.cal.y.pts.length:0, frame=!!S.axes.ok;
  const tx=realTicks(S.ticksX), ty=realTicks(S.ticksY);
  const marks=realTicks(S.ticksX.filter(t=>!t.grid))&&realTicks(S.ticksY.filter(t=>!t.grid)); // drawn tick marks, not table rules
  const well=frame&&((ny>=4&&S.ticksY.filter(t=>!t.grid).length>=4)||(nx>=4&&S.ticksX.filter(t=>!t.grid).length>=4));
  const plot = well || (nx>=3&&ny>=3) || (nx>=2&&ny>=2&&(frame||tx||ty)) || (frame&&(nx>=3||ny>=3)) || (frame&&(nx>=2||ny>=2)&&(tx||ty)) || (frame&&marks) || (S.lineMode==='panel'&&nx+ny>=2&&(tx||ty));
  return {plot,nx,ny,frame,tx,ty,marks};
}
function showNotPlot(){
  S.series=[]; S.box=null; S.autoExcl=[];
  for(const id of ['axesCard','seriesCard','dataCard']) $('#'+id).style.display='none';
  $('#panelRow').style.display='none'; $('#tools').style.display='none'; $('#notPlot').style.display='block';
  clearLog(); log('! This does not look like a plot, so nothing was extracted','warn');
  render();
}
function hideNotPlot(){ $('#notPlot').style.display='none'; $('#tools').style.display='flex'; }

/* ---------------- axis lines ---------------- */
function isDarkIdx(i){ return S.lum[i]<S.darkT && S.chroma[i]<70; }
function longestRun(len,get,gap=3){ let best=[0,-1],s=-1,last=-99; for(let k=0;k<len;k++){ if(get(k)){ if(s<0||k-last>gap+1) s=k; last=k; if(k-s>best[1]-best[0]) best=[s,k]; } } return best; }
function groupLines(cands){ // cands: [{c, a0, a1}] sorted by c
  const g=[]; for(const d of cands){ const L=g[g.length-1]; if(L && d.c-L.c1<=1){ L.c1=d.c; L.a0=Math.min(L.a0,d.a0); L.a1=Math.max(L.a1,d.a1); } else g.push({c0:d.c,c1:d.c,a0:d.a0,a1:d.a1}); } return g; }
function segRuns(len,get,minLen,gap=3){ const out=[]; let s=-1,last=-99;
  for(let k=0;k<len;k++){ if(!get(k)) continue; if(s<0) s=k; else if(k-last>gap+1){ if(last-s+1>=minLen) out.push([s,last]); s=k; } last=k; }
  if(s>=0&&last-s+1>=minLen) out.push([s,last]); return out; }
function groupSegs(list){ const g=[]; for(const d of list){ const m=g.find(q=>d.c-q.c1<=1&&d.c>q.c1-1&&Math.abs(q.a0-d.a0)<8&&Math.abs(q.a1-d.a1)<8); if(m){ m.c1=d.c; m.a0=Math.min(m.a0,d.a0); m.a1=Math.max(m.a1,d.a1); } else g.push({c0:d.c,c1:d.c,a0:d.a0,a1:d.a1}); } return g; }
function isLightLineIdx(i){ return S.lum[i]<S.pageLum-28 && S.chroma[i]<40; }
function joinLines(list,gap){ const g=list.map(q=>({...q})).sort((a,b)=>a.a0-b.a0); let again=true;
  while(again){ again=false; for(let i=0;i<g.length&&!again;i++) for(let j=i+1;j<g.length;j++){ const a=g[i],b=g[j]; if(b.a0>a.a1+gap) break; const near=Math.max(0,b.c0-a.c1,a.c0-b.c1); if(near>2||Math.max(a.c1,b.c1)-Math.min(a.c0,b.c0)>11) continue; g[i]={c0:Math.min(a.c0,b.c0),c1:Math.max(a.c1,b.c1),a0:Math.min(a.a0,b.a0),a1:Math.max(a.a1,b.a1)}; g.splice(j,1); again=true; break; } }
  return g; }
function detectPanels(pred=isDarkIdx,minW=0.25,minH=0.08,tk=0){ const P=tk?detectPanels1(pred,minW,minH,false,tk):detectPanels0(pred,minW,minH); try{ return wholeFrame(P,pred); }catch(e){ console.warn(e); return P; } }
function detectPanels0(pred,minW,minH){
  const P=detectPanels1(pred,minW,minH,false); if(pred!==isDarkIdx||minW<0.2) return P;
  if(P.length&&P[0].axes.top&&P[0].axes.right) return P; const Q=detectPanels1(pred,minW,minH,true).filter(p=>p.axes.top&&p.axes.right); if(!Q.length) return P;
  const ar=p=>(p.R-p.L)*(p.B-p.T); return !P.length||ar(Q[0])>1.05*ar(P[0])||P[0].R-P[0].L<Q[0].R-Q[0].L-8?Q:P; }
function detectPanels1(pred,minW,minH,loose,tk=0){ // tk: tick marks at a corner make a frame line this much longer
  const {W,H}=S; const hs=[],vs=[];
  const lw=loose?0.05:minW, lh=loose?0.05:minH;
  for(let y=0;y<H;y++) for(const r of segRuns(W,x=>pred(y*W+x),lw*W)) hs.push({c:y,a0:r[0],a1:r[1]});
  for(let x=0;x<W;x++) for(const r of segRuns(H,y=>pred(y*W+x),lh*H)) vs.push({c:x,a0:r[0],a1:r[1]});
  let hg=groupSegs(hs), vg=groupSegs(vs); if(loose){ hg=joinLines(hg,0.03*W).filter(g=>g.a1-g.a0>=minW*W); vg=joinLines(vg,0.03*H).filter(g=>g.a1-g.a0>=0.2*H); }
  hg=hg.filter(g=>g.c1-g.c0<12); vg=vg.filter(g=>g.c1-g.c0<12); const E=loose?5:0;
  const panels=[];
  for(const v of vg) for(const hz of hg){
    if(tk?v.a1<hz.c1-6||v.a1>hz.c1+6+tk||hz.a0>v.c0+6||hz.a0<v.c0-6-tk:Math.abs(v.a1-hz.c1)>6+E||Math.abs(hz.a0-v.c0)>6+E) continue;
    const top=hg.find(q=>q!==hz&&(tk?q.a0<=v.c0+6&&q.a0>=v.c0-6-tk&&Math.abs(q.a1-hz.a1)<=8+tk:Math.abs(q.a0-hz.a0)<=8+E&&Math.abs(q.a1-hz.a1)<=8+E)&&Math.abs(q.c0-v.a0)<=6+E+(tk||0));
    const right=vg.find(q=>q!==v&&Math.abs(q.c1-hz.a1)<=6+E+(tk||0)&&Math.abs(q.a1-v.a1)<=8+E+(tk||0));
    const P={L:v.c1,B:hz.c0,T:top?top.c1:v.a0,R:right?right.c0:hz.a1,axes:{left:v,bottom:hz,top:top||null,right:right||null,ok:true}};
    if(P.R-P.L<minW*W||P.B-P.T<minH*H) continue;
    if(panels.some(q=>Math.abs(q.L-P.L)<5&&Math.abs(q.B-P.B)<5)) continue;
    panels.push(P);
  }
  if(!loose) for(const f of brokenFrames(hg,vg,pred)){ if(f.R-f.L<minW*W||f.B-f.T<minH*H||panels.some(q=>q.axes.top&&q.axes.right&&Math.abs(q.L-f.L)<8&&Math.abs(q.B-f.B)<8&&Math.abs(q.R-f.R)<8&&Math.abs(q.T-f.T)<8)) continue;
    for(let i=panels.length-1;i>=0;i--){ const q=panels[i]; if(!(q.axes.top&&q.axes.right)&&q.L>=f.L-8&&q.R<=f.R+8&&q.T>=f.T-8&&q.B<=f.B+8&&(Math.abs(q.L-f.L)<8&&Math.abs(q.B-f.B)<8)) panels.splice(i,1); } panels.push(f); }
  panels.sort((a,b)=>(b.R-b.L)*(b.B-b.T)-(a.R-a.L)*(a.B-a.T));
  return panels;
}
function brokenFrames(hg,vg,pred){ // three whole sides and a fourth that symbols or numbers interrupt
  const {W,H}=S, near=(a,b)=>Math.abs(a-b)<=8, mid=g=>(g.c0+g.c1)/2, out=[];
  const side=(hz,c,a,b)=>{ c=Math.round(c); let best=null; for(let q=c-4;q<=c+4;q++){ let n=0,f=-1,l=-1; for(let i=a;i<=b;i++) if(q>=0&&(hz?q<H&&pred(q*W+i):q<W&&pred(i*W+q))){ n++; if(f<0) f=i; l=i; } if(n>=0.45*(b-a+1)&&f-a<=12&&b-l<=12&&(!best||n>best.n)) best={q,n}; } if(!best) return null; let c0=best.q,c1=best.q; const thick=q=>{ let n=0; for(let i=a;i<=b;i++) if(hz?pred(q*W+i):pred(i*W+q)) n++; return n>=0.8*best.n; }; while(c0>0&&best.q-c0<6&&thick(c0-1)) c0--; while(c1<(hz?H:W)-1&&c1-best.q<6&&thick(c1+1)) c1++; return {c0,c1,a0:a,a1:b}; };
  const add=(l,r,t,b)=>{ if(l&&r&&t&&b&&!out.some(p=>near(p.L,l.c1)&&near(p.R,r.c0)&&near(p.T,t.c1)&&near(p.B,b.c0))) out.push({L:l.c1,R:r.c0,T:t.c1,B:b.c0,axes:{left:l,right:r,top:t,bottom:b,ok:true}}); };
  for(const h of hg){ const L=vg.filter(v=>near(mid(v),h.a0)), R=vg.filter(v=>near(mid(v),h.a1)); for(const l of L) for(const r of R){ if(r.c0-l.c1<20) continue;
      if(near(l.a0,mid(h))&&near(r.a0,mid(h))&&near(l.a1,r.a1)) add(l,r,h,side(true,(l.a1+r.a1)/2,l.c1+1,r.c0-1)); if(near(l.a1,mid(h))&&near(r.a1,mid(h))&&near(l.a0,r.a0)) add(l,r,side(true,(l.a0+r.a0)/2,l.c1+1,r.c0-1),h); } }
  for(const v of vg){ const T=hg.filter(h=>near(mid(h),v.a0)), B=hg.filter(h=>near(mid(h),v.a1)); for(const t of T) for(const b of B){ if(b.c0-t.c1<20) continue;
      if(near(t.a0,mid(v))&&near(b.a0,mid(v))&&near(t.a1,b.a1)) add(v,side(false,(t.a1+b.a1)/2,t.c1+1,b.c0-1),t,b); if(near(t.a1,mid(v))&&near(b.a1,mid(v))&&near(t.a0,b.a0)) add(side(false,(t.a0+b.a0)/2,t.c1+1,b.c0-1),v,t,b); } }
  return out;
}
function pageBackground(){
  const {W,H,rgba}=S, m=new Map(); let best=null;
  const add=(x,y)=>{ const j=4*(y*W+x), k=(rgba[j]>>3)<<10|(rgba[j+1]>>3)<<5|(rgba[j+2]>>3); const v=(m.get(k)||0)+1; m.set(k,v); if(!best||v>best.v) best={k,v,j}; };
  for(let x=0;x<W;x+=2){ add(x,0); add(x,1); add(x,H-1); add(x,H-2); } for(let y=0;y<H;y+=2){ add(0,y); add(1,y); add(W-1,y); add(W-2,y); }
  const j=best.j; S.pageRGB=[rgba[j],rgba[j+1],rgba[j+2]]; S.pageLum=S.lum[j/4];
}
function detectGrayPanel(){
  // ggplot / R style: no axis lines, the plot area is a filled rectangle (usually light grey)
  const {W,H,rgba}=S, m=new Map(); let best=null, tot=0;
  for(let y=Math.round(0.2*H);y<0.8*H;y+=2) for(let x=Math.round(0.2*W);x<0.8*W;x+=2){ const j=4*(y*W+x);
    if(Math.abs(rgba[j]-S.pageRGB[0])+Math.abs(rgba[j+1]-S.pageRGB[1])+Math.abs(rgba[j+2]-S.pageRGB[2])<24) { tot++; continue; }
    const k=(rgba[j]>>3)<<10|(rgba[j+1]>>3)<<5|(rgba[j+2]>>3); const v=(m.get(k)||0)+1; m.set(k,v); tot++; if(!best||v>best.v) best={k,v,j}; }
  if(!best||best.v<0.25*tot) return null;
  const c=[rgba[best.j],rgba[best.j+1],rgba[best.j+2]];
  const is=(x,y)=>{ const j=4*(y*W+x); return Math.abs(rgba[j]-c[0])+Math.abs(rgba[j+1]-c[1])+Math.abs(rgba[j+2]-c[2])<24; };
  const col=new Float32Array(W); for(let x=0;x<W;x++){ let n=0; for(let y=0;y<H;y+=2) if(is(x,y)) n++; col[x]=n; }
  const span=(prof,len,mid)=>{ let mx=0; for(let k=0;k<len;k++) mx=Math.max(mx,prof[k]); const t=0.45*mx; let a=mid,b=mid; if(prof[mid]<t) return null;
    const ok=k=>{ for(let d=0;d<=6;d++){ if(k+d<len&&prof[k+d]>=t) return true; } return false; };
    const okL=k=>{ for(let d=0;d<=6;d++){ if(k-d>=0&&prof[k-d]>=t) return true; } return false; };
    while(a>0&&okL(a-1)) a--; while(b<len-1&&ok(b+1)) b++;
    while(prof[a]<t&&a<b) a++; while(prof[b]<t&&b>a) b--; return [a,b]; };
  const cx=span(col,W,Math.round(W/2)); if(!cx) return null;
  const row=new Float32Array(H); for(let y=0;y<H;y++){ let n=0; for(let x=cx[0];x<=cx[1];x+=2) if(is(x,y)) n++; row[y]=n; const m=Math.max(3,Math.round(0.02*(cx[1]-cx[0]))); let e=0; for(let k=2;k<2+m;k++) e+=(is(cx[0]+k,y)?1:0)+(is(cx[1]-k,y)?1:0); if(e>=0.6*m) row[y]=Math.max(n,0.3*(cx[1]-cx[0])); }
  const cy=span(row,H,Math.round(H/2)); if(!cy) return null;
  const [L,R]=cx,[T,B]=cy; if(R-L<0.25*W||B-T<0.2*H) return null;
  S.panelRGB=c;
  return {L,T,R,B,axes:{left:{c0:L-1,c1:L-1,a0:T,a1:B},bottom:{c0:B+1,c1:B+1,a0:L,a1:R},top:null,right:null,ok:true,panel:true}};
}
function detectAxes(){
  pageBackground();
  let panels=detectPanels(); S.lineMode='dark';
  if(panels.length&&panels[0].B-panels[0].T<0.24*S.H){ const ar=p=>(p.R-p.L)*(p.B-p.T), Q=detectPanels(isLightLineIdx).filter(q=>q.axes.top&&q.axes.right).sort((a,b)=>ar(b)-ar(a)); if(Q.length&&ar(Q[0])>2*ar(panels[0])&&!(panels[0].T>=Q[0].T-4&&panels[0].B<=Q[0].B+4&&panels.length>1)){ panels=Q; S.lineMode='light'; } } // a dark legend box next to a thin plot frame
  if(!panels.length){ const gp=detectGrayPanel(); if(gp){ panels=[gp]; S.lineMode='panel'; } }
  if(!panels.length){ panels=detectPanels(isLightLineIdx); if(panels.length) S.lineMode='light'; }
  S.panels=panels;
  if(panels.length){ const P=panels[S.panelIdx||0]||panels[0]; S.axes=P.axes; S.box={L:P.L,T:P.T,R:P.R,B:P.B}; S.t=P.axes.panel?0:Math.max(1,P.axes.left.c1-P.axes.left.c0+1,P.axes.bottom.c1-P.axes.bottom.c0+1); return; }
  detectAxesLegacy();
}
function detectAxesLegacy(){
  const {W,H}=S; const rows=[],cols=[];
  for(let y=0;y<H;y++){ const r=longestRun(W,x=>isDarkIdx(y*W+x)); if(r[1]-r[0]+1>=0.3*W) rows.push({c:y,a0:r[0],a1:r[1]}); }
  for(let x=0;x<W;x++){ const r=longestRun(H,y=>isDarkIdx(y*W+x)); if(r[1]-r[0]+1>=0.3*H) cols.push({c:x,a0:r[0],a1:r[1]}); }
  const hg=groupLines(rows).filter(g=>g.c1-g.c0<12), vg=groupLines(cols).filter(g=>g.c1-g.c0<12);
  let bottom=null,top=null,left=null,right=null;
  for(const g of hg){ const c=(g.c0+g.c1)/2; if(c>0.35*H && (!bottom||c>(bottom.c0+bottom.c1)/2)) bottom=g; }
  for(const g of vg){ const c=(g.c0+g.c1)/2; if(c<0.65*W && (!left||c<(left.c0+left.c1)/2)) left=g; }
  const bY=bottom?bottom.c0:H, lX=left?left.c1:0;
  for(const g of hg){ if(g===bottom) continue; const c=(g.c0+g.c1)/2; if(c<bY-0.25*H && (!top||c<(top.c0+top.c1)/2)) top=g; }
  for(const g of vg){ if(g===left) continue; const c=(g.c0+g.c1)/2; if(c>lX+0.25*W && (!right||c>(right.c0+right.c1)/2)) right=g; }
  // top/right must be a real frame (similar extent)
  if(top&&bottom&&(Math.abs(top.a0-bottom.a0)>0.05*W)) top=null;
  if(right&&left&&(Math.abs(right.a1-left.a1)>0.05*H)) right=null;
  const L= left?left.c1: (bottom?bottom.a0:Math.round(0.12*W));
  const B= bottom?bottom.c0: (left?left.a1:Math.round(0.88*H));
  const T= top?top.c1: (left?left.a0:Math.round(0.06*H));
  const R= right?right.c0: (bottom?bottom.a1:Math.round(0.96*W));
  const t=Math.max(1, left?left.c1-left.c0+1:1, bottom?bottom.c1-bottom.c0+1:1);
  S.axes={bottom,top,left,right,ok:!!(bottom&&left)}; S.t=t;
  S.box={L,T,R,B};
}

/* ---------------- ticks ---------------- */
function tickScan(n, lenAt, outAt){
  const lens=new Array(n); for(let k=0;k<n;k++) lens[k]=lenAt(k);
  const sorted=lens.slice().sort((a,b)=>a-b); const base=sorted[Math.floor(n*0.5)]||0;
  const ticks=[]; let cur=null;
  for(let k=0;k<n;k++){ const on=lens[k]>=base+3; if(on){ if(cur&&k-cur.e<=1){cur.e=k;cur.len=Math.max(cur.len,lens[k]);} else {cur={s:k,e:k,len:lens[k]}; ticks.push(cur);} } }
  return ticks.filter(t=>t.e-t.s<10).map(t=>({p:(t.s+t.e)/2,len:t.len,out:outAt(Math.round((t.s+t.e)/2))}));
}
const TL=()=>Math.max(25,Math.round(0.018*Math.max(S.W,S.H)));
function ticksOnBottom(bottom,L,R){ const {W,H}=S; const run=(x,y,dx,dy,max)=>{ let n=0; for(let k=0;k<max;k++){ const X=x+dx*k,Y=y+dy*k; if(X<0||Y<0||X>=W||Y>=H||!isDarkIdx(Y*W+X)) break; n++; } return n; };
  const x0=Math.max(0,L-3), x1=Math.min(W-1,R+3);
  return tickScan(x1-x0+1,k=>{ const x=x0+k; const o=run(x,bottom.c1+1,0,1,TL()); const i=run(x,bottom.c0-1,0,-1,TL()); return Math.max(o, i>=TL()?0:i); }, k=>run(x0+k,bottom.c1+1,0,1,TL())).map(t=>({...t,p:t.p+x0})); }
function detectTicks(){
  const {W,H}=S, {bottom,left}=S.axes, bx=S.box; S.ticksX=[]; S.ticksY=[];
  const run=(x,y,dx,dy,max)=>{ let n=0; for(let k=0;k<max;k++){ const X=x+dx*k,Y=y+dy*k; if(X<0||Y<0||X>=W||Y>=H||!isDarkIdx(Y*W+X)) break; n++; } return n; };
  if(bottom){ const x0=Math.max(0,bx.L-3), x1=Math.min(W-1,bx.R+3);
    S.ticksX=tickScan(x1-x0+1,k=>{ const x=x0+k; const o=run(x,bottom.c1+1,0,1,TL()); const i=run(x,bottom.c0-1,0,-1,TL()); return Math.max(o, i>=TL()?0:i); }, k=>run(x0+k,bottom.c1+1,0,1,TL())).map(t=>({...t,p:t.p+x0})); }
  if(left){ const y0=Math.max(0,bx.T-3), y1=Math.min(H-1,bx.B+3);
    S.ticksY=tickScan(y1-y0+1,k=>{ const y=y0+k; const o=run(left.c0-1,y,-1,0,TL()); const i=run(left.c1+1,y,1,0,TL()); return Math.max(o, i>=TL()?0:i); }, k=>run(left.c0-1,y0+k,-1,0,TL())).map(t=>({...t,p:t.p+y0})); }
  // light marks on a dark ground (maps)
  const light=(n0,n1,at)=>{ const e=[]; for(let z=n0;z<=n1;z+=2) e.push(at(z,4)); const g=median(e); if(!(g<135)) return null; const run=z=>{ let n=0; while(n<TL()&&at(z,n)>g+75) n++; return n>=TL()?0:n; }, T=[]; for(let z=n0;z<=n1;z++){ if(run(z)<2) continue; let u=z,m=0; while(u<=n1&&run(u)>=2){ m=Math.max(m,run(u)); u++; } if(u-z<=2*S.t+5) T.push({p:(z+u-1)/2,len:m,out:0}); z=u; } return T.length>=3?T:null; };
  if(bottom){ const T=light(bx.L+S.t+2,bx.R-S.t-2,(x,k)=>S.lum[Math.max(0,bottom.c0-2-k)*W+x]); if(T) S.ticksX=T.concat(S.ticksX.filter(t=>t.out>0)); }
  if(left){ const T=light(bx.T+S.t+2,bx.B-S.t-2,(y,k)=>S.lum[y*W+Math.min(W-1,left.c1+2+k)]); if(T) S.ticksY=T.concat(S.ticksY.filter(t=>t.out>0)); }
  // marks longer than usual (large figures): at least two inner marks of one length
  const longer=(T,n0,n1,size,at)=>{ const mx=Math.round(0.07*size), A=[]; if(mx<=TL()) return; for(let z=n0;z<=n1;z++){ const n=at(z,mx); if(n>=TL()&&n<mx) A.push([z,n]); } const R=[]; for(const a of A){ const l=R.at(-1); if(l&&a[0]===l.b+1&&Math.abs(a[1]-l.n)<3) l.b=a[0]; else R.push({a:a[0],b:a[0],n:a[1]}); } const Q=R.filter(q=>q.b-q.a<=2*S.t+3), G=Q.filter(q=>Q.filter(o=>Math.abs(o.n-q.n)<=2).length>=2); for(const q of G){ const p=(q.a+q.b)/2; if(!T.some(t=>Math.abs(t.p-p)<3)) T.push({p,len:q.n,out:0}); } };
  if(bottom) longer(S.ticksX,bx.L+S.t+2,bx.R-S.t-2,bx.B-bx.T,(x,m)=>run(x,bottom.c0-1,0,-1,m));
  if(left) longer(S.ticksY,bx.T+S.t+2,bx.B-S.t-2,bx.R-bx.L,(y,m)=>run(left.c1+1,y,1,0,m));
  const lumAt=(x,y)=>S.lum[Math.max(0,Math.min(H-1,y))*W+Math.max(0,Math.min(W-1,x))];
  const spans=(ax,g)=>{ const a0=(ax==='x'?bx.T:bx.L)+S.t+2,a1=(ax==='x'?bx.B:bx.R)-S.t-2,n=a1-a0,z=Math.max(6,Math.round(0.07*n)); const hit=(s,e)=>{ let k=0,t=0; for(let q=s;q<e;q++){ t++; let m=0; for(let d=-2;d<=2;d++) m=Math.max(m,Math.abs((ax==='x'?lumAt(Math.round(g)+d,q):lumAt(q,Math.round(g)+d))-(ax==='x'?lumAt(Math.round(g)+6,q):lumAt(q,Math.round(g)+6)))); if(m>=5) k++; } return k/t; }; let bad=hit(a0,a0+z)<0.12||hit(a1-z,a1)<0.12?9:0; for(let k=0;k<14;k++) if(hit(Math.round(a0+k*n/14),Math.round(a0+(k+1)*n/14))<0.1) bad++; return bad<=1; };
  const gx=gridLines('x').filter(g=>spans('x',g)), gy=gridLines('y').filter(g=>spans('y',g));
  for(const g of gx) if(!S.ticksX.some(t=>Math.abs(t.p-g)<3)) S.ticksX.push({p:g,len:0,out:0,grid:true});
  for(const g of gy) if(!S.ticksY.some(t=>Math.abs(t.p-g)<3)) S.ticksY.push({p:g,len:0,out:0,grid:true});
  if(S.found&&S.axes) for(const [T,A] of [[S.ticksX,['left','right']],[S.ticksY,['top','bottom']]]) for(const k of A){ const l=S.axes[k]; if(!l||l.c1-l.c0>8) continue; const c=(l.c0+l.c1)/2; for(const t of T) if(Math.abs(t.p-c)<=S.t+2) t.p=c; } // a mark at the corner lies on the middle of the frame line
  S.ticksX.sort((a,b)=>a.p-b.p); S.ticksY.sort((a,b)=>a.p-b.p);
}
function gridLines(ax){
  // straight lines spanning most of the plot area in a neutral colour that differs from the plot background
  const {W,rgba}=S, b=S.box, m=S.t+2; const x0=b.L+m,x1=b.R-m,y0=b.T+m,y1=b.B-m; if(x1-x0<20||y1-y0<20) return [];
  let bgL=0,n=0; for(let y=y0;y<=y1;y+=7) for(let x=x0;x<=x1;x+=7){ bgL+=S.lum[y*W+x]; n++; } bgL/=n;
  const line=i=>S.chroma[i]<30&&Math.abs(S.lum[i]-bgL)>=10;
  const out=[], len=ax==='x'?x1-x0+1:y1-y0+1, frac=new Float32Array(len);
  if(ax==='x') for(let x=x0;x<=x1;x++){ let c=0,t=0; for(let y=y0;y<=y1;y+=2){ t++; if(line(y*W+x)) c++; } frac[x-x0]=c/t; }
  else for(let y=y0;y<=y1;y++){ let c=0,t=0; for(let x=x0;x<=x1;x+=2){ t++; if(line(y*W+x)) c++; } frac[y-y0]=c/t; }
  for(let k=0;k<len;k++){ if(frac[k]<0.6) continue; let e=k; while(e+1<len&&frac[e+1]>=0.6) e++; if(e-k<6) out.push((ax==='x'?x0:y0)+(k+e)/2); k=e; }
  return out;
}

/* ---------------- OCR ---------------- */
let worker=null;
async function getWorker(){
  if(worker) return worker;
  if(typeof Tesseract==='undefined') throw new Error('OCR library could not load (offline?)');
  worker=await Tesseract.createWorker('eng',1,{logger:()=>{},workerPath:new URL('vendor/tesseract/worker.min.js',location.href).href,corePath:new URL('vendor/tesseract',location.href).href,langPath:new URL('vendor/tessdata',location.href).href,workerBlobURL:false});
  return worker;
}
function crop(x0,y0,x1,y1,scale,rotate){
  x0=Math.max(0,Math.floor(x0)); y0=Math.max(0,Math.floor(y0)); x1=Math.min(S.W,Math.ceil(x1)); y1=Math.min(S.H,Math.ceil(y1));
  const w=x1-x0,h=y1-y0; if(w<4||h<4) return null;
  const c=document.createElement('canvas'), ctx=c.getContext('2d');
  const pad=10;
  if(rotate){ c.width=h*scale+2*pad; c.height=w*scale+2*pad; ctx.fillStyle='#fff'; ctx.fillRect(0,0,c.width,c.height);
    ctx.translate(c.width-pad,pad); ctx.rotate(Math.PI/2); ctx.imageSmoothingQuality='high'; ctx.drawImage(work,x0,y0,w,h,0,0,w*scale,h*scale); }
  else { c.width=w*scale+2*pad; c.height=h*scale+2*pad; ctx.fillStyle='#fff'; ctx.fillRect(0,0,c.width,c.height); ctx.imageSmoothingQuality='high'; ctx.drawImage(work,x0,y0,w,h,pad,pad,w*scale,h*scale); }
  // grayscale + contrast stretch helps low-quality images
  const id=ctx.getImageData(0,0,c.width,c.height), d=id.data;
  for(let i=0;i<d.length;i+=4){ let v=0.299*d[i]+0.587*d[i+1]+0.114*d[i+2]; v=v<150?Math.max(0,(v-40)*1.4):255; d[i]=d[i+1]=d[i+2]=v; }
  ctx.putImageData(id,0,0);
  return {c,x0,y0,scale,pad};
}
function flatWords(d){ if(d.words&&d.words.length) return d.words; const out=[]; (d.blocks||[]).forEach(b=>(b.paragraphs||[]).forEach(p=>(p.lines||[]).forEach(l=>(l.words||[]).forEach(w=>out.push(w))))); return out; }
async function ocrWords(cr,psm,whitelist=''){
  const wk=await getWorker();
  await wk.setParameters({tessedit_pageseg_mode:String(psm), tessedit_char_whitelist:whitelist});
  const r=await wk.recognize(cr.c,{}, {blocks:true,text:true});
  return {text:r.data.text||'', words:flatWords(r.data).map(w=>{ const b=w.bbox;
    const X=v=>cr.x0+(v-cr.pad)/cr.scale, Y=v=>cr.y0+(v-cr.pad)/cr.scale;
    const x0=X(b.x0),x1=X(b.x1),y0=Y(b.y0),y1=Y(b.y1);
    return {text:w.text.trim(),conf:w.confidence,x0,x1,y0,y1,cx:(x0+x1)/2,cy:(y0+y1)/2,w:x1-x0,h:y1-y0}; }).filter(w=>w.text)};
}
async function ocrUnion(cr){
  if(!cr) return {words:[]};
  const all=[]; for(const psm of [11,6]){ const r=await ocrWords(cr,psm); all.push(...r.words); }
  const keep=[]; all.sort((a,b)=>b.conf-a.conf);
  for(const w of all){ if(keep.some(k=>{ const ix=Math.max(0,Math.min(k.x1,w.x1)-Math.max(k.x0,w.x0)), iy=Math.max(0,Math.min(k.y1,w.y1)-Math.max(k.y0,w.y0)); return ix*iy>0.3*Math.min(k.w*k.h,w.w*w.h); })) continue; keep.push(w); }
  return {words:keep};
}
function numCands(raw){
  let s=raw.replace(/[−–—‐‒]/g,'-').replace(/\s+/g,'');
  const out=[]; const add=(v,kind)=>{ if(isFinite(v)&&!out.some(o=>o.v===v)) out.push({v,kind}); };
  if(/^10[°º]$/.test(s)){ add(1,'exp'); return out; }
  s=s.replace(/(?<=\d)[Oo]|[Oo](?=\d)/g,'0').replace(/(?<=\d)[lI|]|[lI|](?=\d)/g,'1').replace(/(?<=\d)[Ss](?=\d)/g,'5');
  s=s.replace(/^[^\d\-+.]+/,'').replace(/[^\d)}]+$/,'');
  if(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s=s.replace(/,/g,'');
  else if(/^-?\d+,\d+$/.test(s)) s=s.replace(',','.');
  let m;
  if((m=s.match(/^([-+]?\d*\.?\d+)?[x×*·]?10\^?\{?\(?([-+]?\d{1,3})\)?\}?$/)) && (s.includes('^')||m[1])){ const mant=m[1]?parseFloat(m[1]):1, e=parseInt(m[2]); add(mant*10**e,'exp'); if(e>0&&!m[2].startsWith('+')) add(mant*10**-e,'exp'); }
  if(/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) add(parseFloat(s),'plain');
  if((m=s.match(/^10[7~_=—]([1-9])$/))) add(10**-parseInt(m[1]),'exp');
  if((m=s.match(/^10(-?)(\d{1,2})$/))){ const e=parseInt(m[2])*(m[1]?-1:1); add(10**e,'exp'); if(!m[1]&&e>0) add(10**-e,'exp'); }
  return out;
}
function mergeSuperscripts(ws){
  ws.sort((a,b)=>a.x0-b.x0);
  for(let i=0;i<ws.length;i++){ const a=ws[i]; if(!a||!/10$/.test(a.text)) continue;
    for(let j=0;j<ws.length;j++){ const b=ws[j]; if(!b||j===i) continue;
      if(b.h<0.9*a.h && b.x0-a.x1>-3 && b.x0-a.x1<0.8*a.h && b.cy<a.cy && /^[-−–]?\d{1,3}$/.test(b.text)){ a.text=a.text+'^'+b.text; a.x1=b.x1; a.y0=Math.min(a.y0,b.y0); a.cx=(a.x0+a.x1)/2; ws[j]=null; break; } } }
  return ws.filter(Boolean);
}
async function superscriptFix(tok){
  // re-read a possible exponent to the upper-right of a "10"
  const h=tok.h; const x0=tok.x0+Math.min(tok.w*0.62,h*1.05), y0=tok.y0-0.35*h, x1=tok.x1+0.9*h, y1=tok.y0+0.55*h;
  let ink=0; for(let y=Math.max(0,Math.floor(tok.y0-0.3*h));y<tok.y0+0.45*h;y++) for(let x=Math.ceil(tok.x1+1);x<tok.x1+0.8*h&&x<S.W;x++) if(S.lum[y*S.W+x]<140) ink++;
  if(!/\D/.test(tok.text.slice(2)) && ink<3) return;
  const cr=crop(x0,y0,x1,y1,5); if(!cr) return;
  const r=await ocrWords(cr,7,'0123456789-');
  const t=r.text.replace(/\s+/g,''); const m=t.match(/^(-?)(\d{1,2})$/);
  if(m){ const e=parseInt(m[2])*(m[1]?-1:1); tok.cands.push({v:10**e,kind:'exp'}); if(!m[1]&&e>0) tok.cands.push({v:10**-e,kind:'exp'}); tok.text+='^'+t; }
}
function cluster(items,key,tol){ const s=items.slice().sort((a,b)=>a[key]-b[key]); const g=[]; for(const it of s){ const L=g[g.length-1]; if(L&&it[key]-L[L.length-1][key]<=tol) L.push(it); else g.push([it]); } return g; }
function median(a){ if(!a.length) return 0; const s=a.slice().sort((x,y)=>x-y); return s[Math.floor(s.length/2)]; }

async function runOCR(){
  const bx=S.box,{W,H}=S,{bottom,left}=S.axes;
  const xb=bottom?bottom.c1:bx.B, yl=left?left.c0:bx.L;
  log('Reading axis labels…');
  const reach=T=>{ const o=T.map(t=>t.out||0).sort((a,b)=>b-a); if(o.length<4) return o[0]||0; const i=o.findIndex((v,k)=>k<o.length-1&&o[k+1]>=0.6*v-1); return i<0?0:o[i]; }; // one long 'tick' alone runs through a number
  let outX=reach(S.ticksX), outY=reach(S.ticksY);
  const past=(at,n)=>{ // pale tick marks outside the plot: first empty line beyond them
    let seen=false, wn=0; for(let k=1;k<=22;k++){ let c=0, run=0, wide=0, many=0; for(let q=0;q<n;q++) if(at(k,q)) { c++; if(++run===9) many++; if(run>wide) wide=run; } else run=0; if(c>0.3*n) { seen=false; continue; } if(many>=2&&wide<=0.06*n&&++wn>=2) return 0; if(c) seen=true; else if(seen||k>4) return seen?k:0; } return 0; }; // several wide runs are the numbers themselves, not tick marks
  const pale=(x,y)=>x>=0&&y>=0&&x<W&&y<H&&S.lum[y*W+x]<S.pageLum-35;
  if(!outX) outX=past((k,q)=>pale(bx.L+q,xb+k),bx.R-bx.L); if(!outY) outY=past((k,q)=>pale(yl-k,bx.T+q),bx.B-bx.T);
  const below=(S.panels||[]).filter(q=>q.T>xb&&q.R>bx.L&&q.L<bx.R).map(q=>q.T); const xLim=below.length?Math.min(...below)-2:H;
  const xRect=[bx.L-0.08*W, xb+2+outX, bx.R+0.08*W, Math.min(H-1, xLim, xb+Math.max(70,0.26*H))];
  const lft=(S.panels||[]).filter(q=>q.R<bx.L-0.045*W&&q.T<bx.B-0.3*(bx.B-bx.T)&&q.B>bx.T+0.3*(bx.B-bx.T)).map(q=>q.R+4), yFrom=lft.length?Math.max(...lft):ownColumn(bx,yl-2-outY);
  const yRect=[yFrom, bx.T-0.06*H, yl-2-outY, bx.B+0.06*H];
  const pickCluster=(toks,key,tol,pos,dir,len,ticks,nearFirst)=>{
    if(!toks.length) return {toks:[],cal:null};
    const groups=cluster(toks,key,tol).map(g=>({g,cal:fitAxis(g,pos,dir,len,ticks),d:nearFirst(g)}));
    groups.sort((A,B)=>((B.cal?B.cal.pts.length:0)-(A.cal?A.cal.pts.length:0)) || (A.d-B.d));
    return {toks:groups[0].g,cal:groups[0].cal};
  };
  const oneZero=ws=>{ for(const t of ws) if(t.text==='00'&&ws.some(q=>/^[1-9]\d$/.test(q.text)&&q.w>1.6*t.w)) { t.text='0'; t.cands=[{v:0,kind:'plain'}]; } }; // a round old-style zero taken for two
  const pickX=(ws,ticks)=>{ oneZero(ws); readDots(ws); const n=ws.filter(w=>w.cands.length&&w.cx>bx.L-0.06*W&&w.cx<bx.R+0.06*W); return pickCluster(n,'cy',Math.max(4,0.5*median(n.map(w=>w.h))),'cx',+1,bx.R-bx.L,ticks,g=>median(g.map(w=>w.cy))); };
  const pickY=ws=>{ oneZero(ws); readDots(ws); const n=ws.filter(w=>w.cands.length); return pickCluster(n,'x1',Math.max(6,1.5*median(n.map(w=>w.h))),'cy',-1,bx.B-bx.T,S.ticksY,g=>-median(g.map(w=>w.x1))); };
  const own0=S.own, MX=S.byModel&&S.byModel.x.cal?S.byModel.x:null, MY=S.byModel&&S.byModel.y.cal?S.byModel.y:null; if(MX||MY) S.own={x:own0.x&&!MX,y:own0.y&&!MY}; // the trained reader comes first
  // 1. built-in reader
  let px=pickX(readLabelStrip(...xRect),S.ticksX), py=pickY(readLabelStrip(...yRect));
  if(!S.own.x) px={toks:[],cal:null}; if(!S.own.y) py={toks:[],cal:null};
  if(!px.cal&&S.own.x){ // shared x axis: labels may sit under the lowest panel (e.g. a residual plot)
    const alt=(S.panels||[]).filter(q=>q.B>bx.B+10&&Math.abs(q.L-bx.L)<12&&Math.abs(q.R-bx.R)<12).sort((a,b)=>b.B-a.B)[0];
    if(alt){ const tk=ticksOnBottom(alt.axes.bottom,alt.L,alt.R); const ob=tk.length?Math.max(...tk.map(t=>t.out)):0; const ab=alt.axes.bottom.c1;
      const p2=pickX(readLabelStrip(bx.L-0.08*W, ab+2+ob, bx.R+0.08*W, Math.min(H-1, ab+Math.max(70,0.26*H))),tk);
      if(p2.cal){ px=p2; log('✓ X labels read from the shared axis of the lower panel','ok'); } }
  }
  // 2. OCR library as a fallback for an axis the reader could not solve, and for the axis titles
  let xw=[], ocrOK=true;
  const ocrAxis=async(rect)=>{ const cr=crop(rect[0],rect[1],rect[2],rect[3],3); const r=await ocrUnion(cr); const w=mergeSuperscripts(r.words); w.forEach(t=>t.cands=dotCands(t.text,numCands(t.text)));
    for(const t of w) if(t.cands.length&&/^10(\D{0,2})$/.test(t.text)&&!t.text.includes('^')) await superscriptFix(t); return w; };
  try{
    if(S.own.x&&(!px.cal||px.cal.pts.length<3)){ xw=await ocrAxis(xRect); const p2=pickX(xw,S.ticksX); if(p2.cal&&(!px.cal||p2.cal.pts.length>px.cal.pts.length)) px=p2; }
    if(S.own.y&&(!py.cal||py.cal.pts.length<3)){ const yw=await ocrAxis(yRect); const p2=pickY(yw); if(p2.cal&&(!py.cal||p2.cal.pts.length>py.cal.pts.length)) py=p2; }
    if(S.own.x&&(!px.cal||px.cal.pts.length<3)&&!logMajors(S.ticksX,1)){ const p2=await sharpLabels('x',xRect,w=>pickX(w,S.ticksX)); if(p2&&p2.cal.pts.length>=3&&p2.cal.pts.length>(px.cal?px.cal.pts.length:0)) px=p2; }
    if(S.own.y&&(!py.cal||py.cal.pts.length<3)&&!logMajors(S.ticksY,-1)){ const p2=await sharpLabels('y',yRect,w=>pickY(w)); if(p2&&p2.cal.pts.length>=3&&p2.cal.pts.length>(py.cal?py.cal.pts.length:0)) py=p2; }
  }catch(e){ console.warn(e); ocrOK=false; }
  // 2b. exponents that touch the axis line look like long outward ticks and push the label strip down, cutting the
  //     tops off the labels (10^-2 10^-1 10^0 under a frame with inward ticks): read again just under the axis
  for(const [ax,o] of [['x',outX]]){ if(!S.own[ax]||o<=2||(ax==='x'?px:py).cal) continue; // x only: on y axes (ratio panels) the reread misreads 1.0 and 0.5
    const r2=ax==='x'?[xRect[0],xb+2,xRect[2],xRect[3]]:[yRect[0],yRect[1],yl-2,yRect[3]], pick=w=>ax==='x'?pickX(w,S.ticksX):pickY(w);
    let p2=pick(readLabelStrip(...r2)); if(!p2.cal&&ocrOK) try{ p2=pick(await ocrAxis(r2)); }catch(e){ console.warn(e); }
    if(p2.cal&&(p2.cal.mode==='log'||p2.cal.pts.length>=3)){ if(ax==='x') px=p2; else py=p2; log(`✓ ${ax.toUpperCase()} labels read just under the axis`,'ok'); } }
  // 3. a log axis may show one label only: the spacing of its minor ticks gives the scale
  for(const [q,tk,lo,hi,nm] of [[px,S.ticksX,bx.L,bx.R,'X'],[py,S.ticksY,bx.T,bx.B,'Y']]) if(q.cal&&q.cal.mode==='log'&&q.cal.pts.length===2){
    const D=decadeFromTicks(tk,lo,hi); // two labels can hide a misread exponent; the minor ticks cannot
    if(D&&Math.abs(Math.abs(q.cal.a1)/D-1)>0.04){ log(`! ${nm} axis: a label was misread (the tick marks disagree)`,'warn'); q.cal=null; } }
  const comb={}; for(const [q,tk,ax] of [[px,S.ticksX,'x'],[py,S.ticksY,'y']]){ if(!S.own[ax]) continue; let c=null; try{ c=decadeComb(tk,ax==='x'?bx.L:bx.T,ax==='x'?bx.R:bx.B); }catch(e){ console.warn(e); } if(!c||c.M.length<2) continue; if(q.cal&&q.cal.mode==='log'&&q.cal.pts.length>=3&&Math.abs(Math.abs(q.cal.a1)/c.D-1)<0.02&&q.cal.pts.length>=c.M.length-1){ onDecades(q.cal,c); continue; } comb[ax]=true; if(ax==='x') c.M.reverse(); else c.gaps=axisGaps(); let v=null; try{ v=await combVote(c,ax,q.toks); }catch(e){ console.warn(e); } if(v) q.cal=v; else if(q.cal&&q.cal.mode==='log'&&Math.abs(Math.abs(q.cal.a1)/c.D-1)<0.03){} else if(!(q.cal&&q.cal.pts.length>=(q.cal.mode==='log'?3:4)&&!(c.sc>0.85&&q.cal.mode==='linear'))) q.cal=null; }
  for(const [q,tk,ax] of [[px,S.ticksX,'x'],[py,S.ticksY,'y']]){ if(!S.own[ax]||comb[ax]&&q.cal) continue; const m=logMajors(tk,ax==='x'?1:-1); if(!m) continue; if(q.cal&&q.cal.mode==='log'&&Math.abs(Math.abs(q.cal.a1)/m.D-1)<0.03&&q.cal.pts.length>=3) continue;
    try{ const c=await exponentVote(m,ax,q.toks); if(c){ q.cal=c; continue; } }catch(e){} if(q.cal&&q.cal.mode==='linear') q.cal=null; }
  if(S.own.y&&!(py.cal&&py.cal.segs)){ const m=logMajors(S.ticksY,-1); if(m&&m.M.length>=2) try{ const c=powerVote(m), o=py.cal; if(c&&!(o&&o.mode==='log'&&c.pts.every(t=>Math.abs((t.p-o.a0)/o.a1-t.fv)<0.12))) py.cal=c; }catch(e){ console.warn(e); } }
  if(S.own.x) { const m=logMajors(S.ticksX,1); if(m&&m.M.length>=2) try{ const c=powerVote(m,'x'), o=px.cal; if(c&&!(o&&o.mode==='log'&&c.pts.every(t=>Math.abs((t.p-o.a0)/o.a1-t.fv)<0.12))) px.cal=c; }catch(e){ console.warn(e); } }
  for(const [q,tk,ax] of [[px,S.ticksX,'x'],[py,S.ticksY,'y']]){ if(!S.own[ax]||comb[ax]) continue; const m=plainPowers(tk,q.toks,ax==='x'?'cx':'cy'); if(m) try{ let c=null; for(const st of [1,2,3,4,5]){ c=powerVote(m,ax,st); if(c) break; } if(c) q.cal=c; }catch(e){ console.warn(e); } }
  for(const [q,ax] of [[px,'x'],[py,'y']]) if(S.own[ax]&&(!q.cal||(q.cal.mode==='linear'&&q.cal.pts.length<4))) try{ const c=await shortLog(ax,q.toks); if(c) q.cal=c; }catch(e){ console.warn(e); }
  if(!px.cal) px.cal=logFromTicks(px.toks,'cx',+1,bx.L,bx.R,S.ticksX);
  if(!py.cal) py.cal=logFromTicks(py.toks,'cy',-1,bx.T,bx.B,S.ticksY);
  if(S.own.y&&(!py.cal||(py.cal.mode==='log'&&py.cal.pts.length<=2)||(py.cal.mode==='linear'&&py.cal.pts.length<=2))) try{ const c=await sciLabels(); if(c) py.cal=c; }catch(e){ console.warn(e); }
  if(S.own.y&&py.cal&&py.cal.mode==='log'&&!py.cal.segs&&py.cal.pts.length===2&&!logMajors(S.ticksY,-1)) try{ const o=py.cal, a=o.pts.map(t=>t.p), c=powerVote({D:Math.abs(a[0]-a[1]),M:a}); if(c&&!c.pts.every(t=>Math.abs((t.p-o.a0)/o.a1-t.fv)<0.12)) py.cal=c; }catch(e){ console.warn(e); }
  if(S.own.x) axisReview(px,'x',S.ticksX); if(S.own.y) axisReview(py,'y',S.ticksY);
  if(MX){ px={toks:MX.toks,cal:MX.cal}; MX.cal.net=true; } if(MY){ py={toks:MY.toks,cal:MY.cal}; MY.cal.net=true; } S.own=own0;
  const xNum=px.toks, yNum=py.toks;
  S.tokens={x:xNum,y:yNum};
  try{ // offset or multiplier printed at the end of the axis
    const hx=median(xNum.map(q=>q.h))||12, hy=median(yNum.map(q=>q.h))||12;
    if(!MX&&px.cal&&px.cal.mode==='linear'&&xNum.length){ const y=Math.max(...xNum.map(q=>q.y1)); const tk=readLabelStrip(bx.R-0.3*(bx.R-bx.L),y+1,Math.min(W-1,bx.R+0.1*W),Math.min(H-1,xLim,y+3.2*hx));
      for(const q of tk){ const o=parseOffset(q.text); if(o&&q.x1>bx.R-0.12*(bx.R-bx.L)){ applyOffset(px.cal,o); log('✓ X axis: offset '+o.text+' applied','ok'); break; } } }
    if(!MY&&py.cal&&py.cal.mode==='linear'&&yNum.length){ const tk=readLabelStrip(bx.L-0.06*W,Math.max(0,bx.T-3.2*hy),bx.L+0.3*(bx.R-bx.L),bx.T-S.t-1);
      for(const q of tk){ const o=parseOffset(q.text); if(o&&q.x0<bx.L+0.1*(bx.R-bx.L)){ applyOffset(py.cal,o); log('✓ Y axis: offset '+o.text+' applied','ok'); break; } } }
  }catch(e){ console.warn(e); }
  try{ if(S.own.x) onTicks(px.cal,S.ticksX,bx.R-bx.L); if(S.own.y) onTicks(py.cal,S.ticksY,bx.B-bx.T); }catch(e){ console.warn(e); }
  for(const [q,tk,ax] of [[px,S.ticksX,'X'],[py,S.ticksY,'Y']]) if(q.cal&&!roundTicks(q.cal,tk)){ log(`! ${ax} axis: the numbers found do not fit the tick marks`,'warn'); if(S.debug) (S.rt=S.rt||[]).push([S.cellNo||0,ax,q.cal.pts.map(p=>p.v+'@'+Math.round(p.p)).join(' '),tk.map(t=>Math.round(t.p)+'/'+(t.len||0)+(t.grid?'g':'')).join(' ')]); q.cal=null; S.own={...S.own,[ax.toLowerCase()]:false}; }
  S.cal.x=px.cal; S.cal.y=py.cal;
  for(const [ax,name] of [['x','X'],['y','Y']]){ const c=S.cal[ax];
    if(c) log(`✓ ${name} axis: ${c.mode} scale, labels ${c.pts.map(p=>fmt(p.v)).join(', ')}`,'ok');
    else log(`! ${name} axis labels not recognised — type two values`,'warn'); }
  // ---- titles (OCR library; optional) ----
  if(!ocrOK) return;
  try{
    const xLabY = xNum.length? Math.max(...xNum.map(w=>w.y1)) : xb+outX;
    const crX=crop(bx.L-0.02*W, xLabY+1, bx.R+0.02*W, Math.min(H-1, xLim, xLabY+Math.max(40,0.14*H)), 3);
    // a title is one line: page mode (6) can split it into pieces ("(Ge" "Vv?)"); keep the better of modes 6 and 7
    const bestWords=async(cr,keep)=>{ let best=null; for(const ps of [6,7]){ if(ps===7&&!best.w.length) break; /* nothing in mode 6: mode 7 alone gives junk such as "Aaa" */ const w=keep((await ocrWords(cr,ps)).words), sc=w.reduce((a,q)=>a+q.conf*q.text.length,0); if(!best||sc>best.sc) best={w,sc}; } return best.w; };
    if(crX){ S.titleX=(await bestWords(crX,ws=>nameWords(ws,median(xNum.map(q=>q.h))||0,S.below?xLabY:null).filter(w=>/[A-Za-z]/.test(w.text)))).sort((a,b)=>a.x0-b.x0).map(w=>w.text).join(' '); }
    const yLabX = yNum.length? Math.min(...yNum.map(w=>w.x0)) : yl-0.05*W;
    const crT=crop(0,bx.T,yLabX-2,bx.B,3,true);
    if(crT){ S.titleY=(await bestWords(crT,ws=>nameWords(ws,0,null).filter(w=>/[A-Za-z0-9()\[\]]/.test(w.text)))).map(w=>w.text).join(' ');
      if(!S.titleY){ // bold serif titles such as F_K(Q^2) come with a low confidence: take one only if it looks like a title
        const r=await ocrWords(crT,6), ok=w=>{ const t=w.text, br=(t.match(/[(\[]/g)||[]).length; return w.conf>=25&&t.length>=4&&(t.match(/[A-Za-z]/g)||[]).length>=2&&br>=1&&br===(t.match(/[)\]]/g)||[]).length; };
        const c=r.words.filter(ok).sort((a,b)=>b.conf-a.conf)[0]; if(c) S.titleY=c.text; } }
  }catch(e){}
  S.titleX=cleanTitle(S.titleX); S.titleY=cleanTitle(S.titleY);
  if(S.titleX||S.titleY) log(`✓ Axis titles: "${S.titleX||'—'}" / "${S.titleY||'—'}"`,'ok');
}
function nameWords(ws,h,y){ let W=ws.filter(w=>w.conf>40); if(y!==null&&h&&W.length&&Math.min(...W.map(w=>w.y0))-y>S.H-Math.max(...W.map(w=>w.y1))) return []; // closer to the panel below
  W=W.filter(w=>{ const n=(w.text.match(/[A-Za-z0-9]/g)||[]).length; return n>2||w.conf>=78||/^[\/(\[]/.test(w.text); });
  return W.map(w=>h&&/^[CKOPSUVWXZ]$/.test(w.text)&&w.y1-w.y0<0.86*h?{...w,text:w.text.toLowerCase()}:w); }
function cleanTitle(t){ return (t||'').replace(/[|_~`]/g,'').replace(/([A-Za-z)\]])\?(?=$|[\s)\]\/,])/g,'$1\u00b2').replace(/(\bQ|eV)\*(?=$|[\s)\]\/,])/g,'$1\u00b2').replace(/\s+/g,' ').trim(); } // a superscript 2 is read as ? (or * after Q or a unit; D* stays): Q? (GeV?) -> Q\u00b2 (GeV\u00b2)

function fitAxis(toks,pos,dir,len,ticks){
  if(!toks||toks.length<2) return null;
  const tol=Math.max(4,0.015*len); let best=null; const zeros=new Set(toks.filter(t=>t.cands.length===1&&t.cands[0].kind==='dot0').map(t=>String(t.text).replace('-','').length));
  for(const mode of ['linear','log']){
    const f=mode==='log'?(v=>v>0?Math.log10(v):NaN):(v=>v);
    const pts=[]; toks.forEach((t,i)=>t.cands.forEach(c=>{ const fv=f(c.v); if(isFinite(fv)) pts.push({i,p:t[pos],fv,c}); }));
    for(const a of pts) for(const b of pts){
      if(a.i>=b.i||Math.abs(a.p-b.p)<8||a.fv===b.fv) continue;
      const k=(b.fv-a.fv)/(b.p-a.p); if(dir*k<=0) continue;
      const inl=[]; let err=0, exp=0, pen=0;
      toks.forEach((t,i)=>{ let bb=null; for(const c of t.cands){ const fv=f(c.v); if(!isFinite(fv)) continue; const pred=a.p+(fv-a.fv)/k; const e=Math.abs(pred-t[pos]); const eff=e-(mode==='log'&&c.kind==='exp'?tol*0.5:0); if(e<tol&&(!bb||eff<bb.eff)) bb={e,eff,c,fv,t}; } if(bb){ inl.push(bb); err+=bb.e; if(bb.c.kind==='exp') exp++; if(bb.c.kind==='dot') pen+=300; else if(bb.c.kind==='expg') pen+=450; else if(bb.c.kind==='plain'&&zeros.has(String(t.text).replace('-','').length)&&/^-?\d+$/.test(t.text)) pen+=400; } });
      const vals=new Set(inl.map(q=>q.fv)); if(vals.size<inl.length) continue; if(mode==='log'&&!exp&&Math.max(...vals)-Math.min(...vals)<0.7) pen+=1600;
      const score=inl.length*1000 + exp*(mode==='log'?50:-50) - err - pen;
      if(!best||score>best.score) best={score,mode,inl};
    }
  }
  if(!best||best.inl.length<2) return null;
  // snap to ticks + least squares p = a0 + a1*f(v)
  const f=best.mode==='log'?Math.log10:(v=>v);
  // labels sit at one common distance from their ticks (10³ is printed a little high): find it, long ticks count more
  const mxLen=Math.max(1,...ticks.map(k=>k.len||0)); const wt=k=>k.grid?1:0.35+0.65*((k.len||0)/mxLen)**2; let sh={s:-1,d:0};
  for(let d=-tol*1.3;d<=tol*1.3;d+=0.5){ let s=0; for(const q of best.inl){ let g=0; for(const k of ticks){ const e=Math.abs(k.p-q.t[pos]-d); if(e<3.2) g=Math.max(g,wt(k)*(1-(e/3.2)**2*0.5)); } s+=g; } s-=0.02*Math.abs(d); if(s>sh.s) sh={s,d}; }
  const P=best.inl.map(q=>{ const p=q.t[pos]; let nb=null; for(const k of ticks){ const e=Math.abs(k.p-p-sh.d); if(e<4.5&&(!nb||e-2*wt(k)<nb.e)) nb={e:e-2*wt(k),p:k.p}; } return {p:nb?nb.p:p+(sh.s>=1?sh.d:0), snapped:!!nb, v:q.c.v, fv:f(q.c.v), raw:q.t.text}; });
  if(P.filter(q=>q.snapped).length>=2){ const n0=P.length; for(let k=n0-1;k>=0;k--) if(!P[k].snapped&&P.filter(q=>q.snapped).length>=Math.max(2,0.6*n0)) P.splice(k,1); }
  if(best.mode==='log') P.forEach(q=>{ const e=Math.round(q.fv); if(Math.abs(q.fv-e)<0.06&&/^10/.test(q.raw)) { q.v=10**e; q.fv=e; } });
  const n=P.length, mx=P.reduce((s,q)=>s+q.fv,0)/n, my=P.reduce((s,q)=>s+q.p,0)/n;
  let sxx=0,sxy=0; P.forEach(q=>{sxx+=(q.fv-mx)**2; sxy+=(q.fv-mx)*(q.p-my);});
  const a1=sxy/sxx, a0=my-a1*mx;
  P.sort((a,b)=>a.fv-b.fv);
  let A0=a0,A1=a1; const q2=refineByTicks(best.mode,a0,a1,P,ticks); if(q2){ A0=q2.a0; A1=q2.a1; }
  const cal={mode:best.mode,a0:A0,a1:A1,pts:P};
  cal.ref=[{p:round2(A0+A1*P[0].fv),v:P[0].v},{p:round2(A0+A1*P[n-1].fv),v:P[n-1].v}];
  return cal;
}
function refineByTicks(mode,a0,a1,P,ticks){ // each tick is a round fraction of the label step (linear) or 1..9 times a power of ten (log)
  const T=[...new Set(ticks.map(t=>t.p))]; if(T.length<4) return null; const F=[];
  if(mode==='log'){ const LG=[1,2,3,4,5,6,7,8,9].map(Math.log10); for(const p of T){ const v=(p-a0)/a1, e=Math.floor(v+1e-6); let b=e+1; for(const g of LG) if(Math.abs(e+g-v)<Math.abs(b-v)) b=e+g; if(Math.abs(b-v)*Math.abs(a1)<=3) F.push([b,p]); } if(F.length<0.8*T.length) return null; }
  else { const d=P.slice(1).map((q,i)=>q.fv-P[i].fv).filter(v=>v>0); if(!d.length) return null; const dv=Math.min(...d); let ok=null;
    for(const m of [1,2,4,5,10]){ const st=dv/m, sp=Math.abs(a1)*st; if(sp<7) break; const lim=Math.min(4.5,0.16*sp); const g=[]; for(const p of T){ const k=((p-a0)/a1-P[0].fv)/st, r=Math.round(k); if(Math.abs(k-r)*sp<=lim+Math.abs(r)*0.0) g.push([P[0].fv+r*st,p]); } if(g.length>=0.8*T.length){ ok=g; break; } }
    if(!ok) return null; F.push(...ok); }
  const n=F.length; if(n<4) return null; const mx=F.reduce((s,q)=>s+q[0],0)/n,my=F.reduce((s,q)=>s+q[1],0)/n; let xx=0,xy=0; for(const q of F){ xx+=(q[0]-mx)**2; xy+=(q[0]-mx)*(q[1]-my); } if(!xx) return null; const b1=xy/xx; if(Math.abs(b1/a1-1)>0.03) return null; return {a0:my-b1*mx,a1:b1}; }
function onTicks(cal,ticks,len){ // all tick marks of a log axis together place it better than the middles of two or three labels
  if(!cal||cal.mode!=='log'||cal.segs) return; const T=[...new Set(ticks.filter(t=>!t.grid).map(t=>t.p))]; if(T.length<9) return; const D=Math.abs(cal.a1); if(D<45) return; const LG=[1,2,3,4,5,6,7,8,9].map(Math.log10), mid=cal.pts.reduce((a,p)=>a+p.fv,0)/cal.pts.length;
  const near=(p,a0,a1)=>{ const v=(p-a0)/a1, k=Math.floor(v+1e-9); let b=null; for(const g of [...LG,1]){ const d=Math.abs(v-k-g); if(!b||d<b.d) b={d,f:k+g}; } return {f:b.f,e:b.d*Math.abs(a1)}; };
  const score=(a0,a1)=>{ let n=0,e=0; for(const p of T){ const q=near(p,a0,a1); if(q.e<=1.6){ n++; e+=q.e; } } return n-0.2*e; }; const own=score(cal.a0,cal.a1); if(own>=0.93*T.length) return; let best={v:own,a0:cal.a0,a1:cal.a1}; const pm=cal.a0+cal.a1*mid, R=0.045*D;
  for(let i=-30;i<=30;i++){ const a1=cal.a1*(1+0.001*i); for(let d=-R;d<=R;d+=1){ const a0=pm+d-a1*mid, v=score(a0,a1); if(v>best.v+0.01) best={v,a0,a1}; } } if(best.v<0.75*T.length||best.v<own+2) return;
  const Q=T.map(p=>({p,...near(p,best.a0,best.a1)})).filter(q=>q.e<=1.8), n=Q.length, mf=Q.reduce((s,q)=>s+q.f,0)/n, mp=Q.reduce((s,q)=>s+q.p,0)/n; let xy=0,xx=0; for(const q of Q){ xy+=(q.f-mf)*(q.p-mp); xx+=(q.f-mf)**2; } if(!(xx>0)) return; const a1=xy/xx, a0=mp-a1*mf; if(score(a0,a1)<best.v-1) return;
  cal.a0=a0; cal.a1=a1; cal.pts=cal.pts.map(q=>({...q,p:a0+a1*q.fv,snapped:true})); const f=cal.pts[0],l=cal.pts[cal.pts.length-1]; cal.ref=[{p:round2(f.p),v:f.v},{p:round2(l.p),v:l.v}]; if(S.debug) (S.ot=S.ot||[]).push([own,best.v,T.length]); }
function onDecades(cal,c){ // the middle of a printed 10 with its raised figure lies beside the tick: the tick itself counts
  if(cal.segs) return; const P=cal.pts.map(t=>({t,m:c.M.reduce((a,b)=>Math.abs(b-t.p)<Math.abs(a-t.p)?b:a)})); if(P.length<2||P.some(q=>Math.abs(q.m-q.t.p)>0.08*c.D)||P.every(q=>Math.abs(q.m-q.t.p)<1.5)) return; const n=P.length, mf=P.reduce((s,q)=>s+q.t.fv,0)/n, mm=P.reduce((s,q)=>s+q.m,0)/n; let xy=0,xx=0; for(const q of P){ xy+=(q.t.fv-mf)*(q.m-mm); xx+=(q.t.fv-mf)**2; } if(!xx) return; const a1=xy/xx,a0=mm-a1*mf; if(P.some(q=>Math.abs(a0+a1*q.t.fv-q.m)>2.5)) return; cal.a0=a0; cal.a1=a1; cal.pts=P.map(q=>({...q.t,p:q.m,snapped:true})); const f=cal.pts[0],l=cal.pts[n-1]; cal.ref=[{p:round2(a0+a1*f.fv),v:f.v},{p:round2(a0+a1*l.fv),v:l.v}]; }
function roundTicks(c,ticks){ // a linear axis read from two numbers: its tick marks must stand at round values (1, 2, 2.5, 4 or 5 times a power of ten)
  if(c.mode!=='linear'||c.pts.length>2) return true; const all=ticks.filter(t=>!t.grid), mx=Math.max(0,...all.map(t=>t.len||0)), pos=q=>[...new Set(q.map(t=>t.p))].sort((a,b)=>a-b); let T=pos(all.filter(t=>(t.len||0)>=0.6*mx)); if(T.length<4){ T=pos(all); if(T.length<6) return true; } const v=T.map(p=>(p-c.a0)/c.a1), d=v.slice(1).map((x,i)=>Math.abs(x-v[i])), m=median(d); if(!(m>0)) return true;
  const e=10**Math.floor(Math.log10(m)+0.02), r=m/e, nice=[1,1.25,1.5,2,2.5,3,4,5,6,7.5,8,10].find(k=>Math.abs(r/k-1)<0.035); if(!nice) return false; const st=nice*e; return v.filter(x=>Math.abs(x/st-Math.round(x/st))<0.12).length>=0.7*v.length; }
function plainPowers(ticks,toks,at){ // powers of ten beside evenly spaced ticks, with no smaller ticks between them
  const T=[...new Set(ticks.filter(t=>!t.grid).map(t=>t.p))].sort((a,b)=>a-b); if(T.length<3||T.length>14) return null; const g=T.slice(1).map((v,i)=>v-T[i]), D=median(g); if(D<25||g.some(v=>Math.abs(v-D)>Math.max(3,0.04*D))) return null;
  const n=T.filter(p=>(toks||[]).some(t=>Math.abs(t[at]-p)<0.3*D&&/^1[0Oo°º].*[^\s.,]/.test(t.text)&&!/^1[0Oo]0*$/.test(t.text))).length; return n>=2&&n>=0.5*T.length?{D,M:T}:null; }
function logMajors(ticks,dir){ // equally spaced long ticks with the 2..9 pattern between them; hand-drawn ones may be a few pixels off
  const T=[...new Map(ticks.map(t=>[t.p,t])).values()].sort((a,b)=>a.p-b.p); if(T.length<8) return null; const ls=T.map(t=>t.len).sort((a,b)=>a-b), md=ls[ls.length>>1], M=T.filter(t=>t.len>=1.25*md&&t.len>=md+2); if(M.length<2||M.length>0.45*T.length) return null;
  const g=M.slice(1).map((t,i)=>t.p-M[i].p), D=median(g); if(D<25||g.some(v=>Math.abs(v-D)>Math.max(3,0.04*D))) return null;
  const LG=[2,3,4,5,6,7,8,9].map(Math.log10); let n=0,e=0,hit=new Set(); for(const t of T){ if(M.includes(t)) continue; let k0=0; while(k0<M.length-2&&t.p>M[k0+1].p) k0++; const d0=t.p>=M[0].p&&t.p<=M[M.length-1].p?M[k0+1].p-M[k0].p:D, o0=t.p>M[M.length-1].p?M[M.length-1].p:M[k0].p; const f=((dir*(t.p-o0)/d0)%1+1)%1; let b=9,k=-1; LG.forEach((v,i)=>{ if(Math.abs(v-f)<b){ b=Math.abs(v-f); k=i; } }); n++; e+=b; hit.add(k); }
  if(hit.size<6||e/n>0.018) return null; return {D,M:M.map(t=>t.p)}; }
async function exponentVote(q,ax,toks){ // read every decade label; the exponents must run in steps of one
  const {W,H}=S,bx=S.box, reads=[]; const dir=ax==='x'?1:-1; const M=q.M.slice(); { const e0=ax==='x'?bx.L-S.t/2:bx.T-S.t/2, e1=ax==='x'?bx.R+S.t/2:bx.B+S.t/2, s=M.slice().sort((a,b)=>a-b), n=s.length-1; if(Math.abs(s[0]-q.D-e0)<=0.045*q.D) M.push(e0); if(Math.abs(s[n]+q.D-e1)<=0.045*q.D) M.push(e1); } // decades that fall on the frame itself
  const P=M.sort((a,b)=>dir*(a-b)); const at=ax==='x'?'cx':'cy';
  const h0=Math.max(9,Math.min(0.03*H,median(toks.map(t=>t.h))||0.02*H)), yl=S.axes.left?S.axes.left.c0:bx.L, xb=S.axes.bottom?S.axes.bottom.c1:bx.B, oY=Math.max(0,...S.ticksY.map(t=>t.out)), oX=Math.max(0,...S.ticksX.map(t=>t.out));
  const take=(k,s,w)=>{ s=String(s).replace(/[−–—~]/g,'-').replace(/[lI|]/g,'1').replace(/[Oo]/g,'0'); const m=s.match(/(-?)\s*(\d{1,2})\D{0,1}$/); if(m) reads.push({k,neg:m[1]==='-'||/-/.test(s),d:m[2],w}); };
  for(let k=0;k<P.length;k++){ const p=P[k]; for(const t of toks) if(Math.abs(t[at]-p)<0.9*h0&&/^-?10\^-?\d+$/.test(t.text)) take(k,t.text.split('^')[1],1.2);
    for(const [f,z] of [[3.1,1],[4.2,1],[2.6,1.7],[3.6,1.7]]){ if(z>1&&h0>0.035*H) continue; const h1=h0*z, c=ax==='y'?crop(Math.max(0,yl-oY-f*h1),Math.max(0,p-1.8*h1),yl-oY-2,p+0.3*h1,z>1?3:5):crop(p-0.6*h1,xb+oX+1,p+(f-1)*h1,Math.min(H-1,xb+oX+2.1*h1),z>1?3:5); if(!c) continue; const r=await ocrWords(c,7,'0123456789-'); take(k,r.text.replace(/\s+/g,''),0.9); } }
  if(!reads.length) return null; const H1=[]; for(let e0=-60;e0<=60;e0++){ let s=0; const ks=new Set(); for(const r of reads){ const e=e0+r.k, t=String(Math.abs(e)); if(r.d===t){ s+=r.w*(t.length>1?1:0.75)+((e<0)===r.neg?0.35:0); ks.add(r.k); } else if(t.length===2&&r.d.slice(-1)===t[1]&&r.d.length===1) { s+=0.35*r.w; } } H1.push({e0,s,n:ks.size}); }
  H1.sort((a,b)=>b.s-a.s); const [a,b]=H1; if(a.n<Math.min(2,P.length)||a.s<1.25*b.s||a.s<1.6) return null;
  const n=P.length,mk=(n-1)/2,mp=P.reduce((s,v)=>s+v,0)/n; let xy=0,xx=0; P.forEach((v,k)=>{xy+=(k-mk)*(v-mp);xx+=(k-mk)**2;}); const a1=xy/xx, a0=mp-a1*(mk+a.e0);
  const pts=P.map((p,k)=>({p,snapped:true,v:10**(a.e0+k),fv:a.e0+k,raw:'10^'+(a.e0+k)})); return {mode:'log',a0,a1,pts,ref:[{p:round2(a0+a1*a.e0),v:10**a.e0},{p:round2(a0+a1*(a.e0+n-1)),v:10**(a.e0+n-1)}]}; }
function decadeFromTicks(ticks,lo,hi){ // pixels per decade from the minor-tick pattern alone
  const T=[...new Set(ticks.filter(t=>t.p>lo+3&&t.p<hi-3).map(t=>t.p))]; if(T.length<8) return null;
  const len=hi-lo, LG=[1,2,3,4,5,6,7,8,9].map(Math.log10); const res=[];
  for(const dir of [1,-1]) for(const at of T) for(let D=0.1*len;D<3*len;D*=1.004){ let hit=0,want=0; const f=p=>dir*(p-at)/D;
    for(const p of T){ const fv=f(p), r=fv-Math.floor(fv+1e-9); let d=1-r; for(const g of LG) d=Math.min(d,Math.abs(r-g)); if(d*D<=2.5) hit++; }
    if(hit<0.95*T.length) continue;
    const a=Math.min(f(lo+4),f(hi-4)),b=Math.max(f(lo+4),f(hi-4)); let got=0; for(let e=Math.floor(a);e<=b;e++) for(const g of LG){ const v=e+g; if(v<a||v>b) continue; want++; const p=at+dir*v*D; if(T.some(q=>Math.abs(q-p)<=2.5)) got++; }
    if(want&&got>=0.95*want) res.push(D); }
  if(!res.length) return null; res.sort((a,b)=>a-b); const m=res[res.length>>1]; return res[res.length-1]/res[0]<1.08?m:null;
}
function logFromTicks(toks,pos,dir,lo,hi,ticks){
  const T=[...new Set(ticks.filter(t=>t.p>lo+3&&t.p<hi-3).map(t=>t.p))].sort((a,b)=>a-b); if(T.length<5||!toks) return null;
  const len=hi-lo, LG=[1,2,3,4,5,6,7,8,9].map(Math.log10); let best=null, second=0;
  for(const t of toks) for(const c of t.cands){ if(!(c.v>0)||c.kind!=='exp') continue;
    const at=T.reduce((a,b)=>Math.abs(b-t[pos])<Math.abs(a-t[pos])?b:a); if(Math.abs(at-t[pos])>0.02*len+4) continue;
    const f0=Math.log10(c.v);
    for(let D=0.18*len;D<6*len;D*=1.003){ // D = pixels per decade
      const f=p=>f0+dir*(p-at)/D; let miss=0,err=0;
      for(const p of T){ const fv=f(p), e=Math.floor(fv+1e-9), r=fv-e; let d=1-r; for(const g of LG) d=Math.min(d,Math.abs(r-g)); d*=D; if(d>2.5) miss++; else err+=d; }
      const a=Math.min(f(lo+4),f(hi-4)), b=Math.max(f(lo+4),f(hi-4)); let want=0,got=0;
      for(let e=Math.floor(a);e<=b;e++) for(const g of LG){ const v=e+g; if(v<a||v>b) continue; want++; const p=at+dir*(v-f0)*D; if(T.some(q=>Math.abs(q-p)<=2.5)) got++; }
      if(want<5) continue; const score=(1-miss/T.length)*(got/want)-0.002*err/T.length;
      if(!best||score>best.score){ if(best&&(best.v!==c.v||Math.abs(best.D/D-1)>0.05)) second=Math.max(second,best.score); best={score,D,at,v:c.v,f0,raw:t.text}; }
      else if(best.v!==c.v||Math.abs(best.D/D-1)>0.05) second=Math.max(second,score); } }
  if(!best||best.score<0.8||second>best.score-0.1) return null;
  // least squares on all ticks
  const P=[]; for(const p of T){ const fv=best.f0+dir*(p-best.at)/best.D, e=Math.floor(fv+1e-9); let bv=e+1; for(const g of LG) if(Math.abs(e+g-fv)<Math.abs(bv-fv)) bv=e+g; if(Math.abs(bv-fv)*best.D<=2.5) P.push({p,fv:bv,v:+(10**bv).toPrecision(3),raw:''}); }
  const n=P.length,mx=P.reduce((t,q)=>t+q.fv,0)/n,my=P.reduce((t,q)=>t+q.p,0)/n; let sxx=0,sxy=0; P.forEach(q=>{sxx+=(q.fv-mx)**2;sxy+=(q.fv-mx)*(q.p-my);});
  const a1=sxy/sxx,a0=my-a1*mx; P.sort((a,b)=>a.fv-b.fv); log('✓ One label only: log scale worked out from the small tick marks','ok');
  return {mode:'log',a0,a1,pts:P,ref:[{p:round2(a0+a1*P[0].fv),v:P[0].v},{p:round2(a0+a1*P[n-1].fv),v:P[n-1].v}]};
}
const round2=v=>Math.round(v*100)/100;
function calFromRefs(mode,r){ const f=mode==='log'?Math.log10:(v=>v); const f1=f(r[0].v),f2=f(r[1].v); if(!isFinite(f1)||!isFinite(f2)||f1===f2||r[0].p===r[1].p) return null; const a1=(r[1].p-r[0].p)/(f2-f1); return {mode,a1,a0:r[0].p-a1*f1,ref:r,pts:[]}; }
function pxToVal(cal,p){ const fv=(p-cal.a0)/cal.a1; return cal.mode==='log'?10**fv:fv; }
function valToPx(cal,v){ const fv=cal.mode==='log'?Math.log10(v):v; return cal.a0+cal.a1*fv; }

/* ---------------- tick-label reader (works offline, no OCR library) ----------------
   A label strip is binarised, split into connected components, grouped into words and glyphs.
   Minus signs, decimal points and superscript exponents are recognised from their geometry;
   the remaining glyphs are classified by a small neural network (GLYPH_NET) trained on digits
   rendered in ~20 fonts. Each label becomes a token {cx, cy, cands:[{v,kind}]} for fitAxis. */
const GLYPH_NET={"layers": [[260, 128, 0.01274444362309974, 0.0016261137376620074], [128, 64, 0.0067082418231513554, 0.0018775450197730478], [64, 16, 0.009329852156751738, 0.003027981425833514]], "b64": "AvMBBgv/BAcNAPz++gL1/P4NAgYL+fwJAfb4C/z45BQTA+gCAgoSBvf5CfUBAPgA/P30+gkB8fj9//zq+voC7/X2+foVBv4JBvYB+/r1+Pn4B/YABvIL9wcKBP8C/vj/AwD79RH5BRDwBgkC8hYFEA3vDQEJBAoB/fz+APj9+gAF5wX8CAL7/Aj8A/4D//0KBAn1BwIB6Q0A9v0H9gP7DxAMBwQNFgEHCPUD7er7/v/3B/z17gED9gMFA/QB9/rwAQME/Qjt8gH/+wAA9PUHBOkMBfUF/vsMDQEJAhAD+ggAAgj3Cwb5BPQB/gH0/QEHDQn//QYC/Pv8D+8IAfwK//T3+fr6+vEJCQjrCe/5Dfz9G+0RCvzyCQD5A/T3+f0GDvMG9Af6Af79Agv78QP69fLm9PX59wb67vYI8/v//vMA8/X2E/r2BAMG+A339/0K9vEA/AHz9fUT+QcDEPz77wb//Qj/9u8TART/AQsCBQQTFQgACQvy/g4V9vgJ8REA9gT4+PD8AAD3D+MU9uz87gQV5xYN/vT5AuTv+//28wH/7Pz/BgL7/Ab9Bej1/P//7vABA/4B+hH1Cg7++AD++wcG+AoS5f32Dwv/Dvvy/QD88AUA+wD2BQwGChMO/Q/w9v3uCPP87woT/fb+Egn7AQIG/wABBgIHAggA5gLw/v4BBPj/7wIQE/kC4Qvu8wkH+ALyBAH+9f3/8vkL+Ar0Gg30BQEC+AP3/QX/5Ob+Awj59hYNBgv2GP0PEPzy7wrj9A37AwTs9/kOA+v5/wULCAEA/w/qCvYQ+voJCAf4CfT9/egB/fTtBwEAAQAJEvz7DwIKCv/8+/UE/v0A+/AEAgcFAgLy9w4Q9wTqB/XzD/oD+PkSAAv8+vfy+QYLCewTDAIJBAcB8/4FAPP1+QEEAgL6FvwI/vYM+vgBC/nw/d7u/PH2//rwBgoG7fgCBQ8DCAzzFegW9BT6+P0C/vYKBvv/8/jxCPL+A/URAhgM/fMEBAMQBPb79Q36/vgJAwj+DAAC/vH0FATwC/kJ+vsGBvr38v36/An2/PYBEQQA7A4BCwMEBAMH/AwC+fkFBP74+P0NAgD78wD7BvgH+e0E8PoCAAUO7/oG+wDrCQYKFfoBCgcQ6A8JC+n49PkJBwAEAAUB+wQCBgAA9wIBDAkN/f3+BQwL9Qf7+QUA+gADAQALAPwB/fgC/P8L+Pz+/v35Cvj+BfYDEff+A/oPAQn6BBIHDv75+f4FAfL6BgT7/f8A+Ar3/gvzBPzz9fjz9QkD+f77B//7AAPuDQL/DwQY9wMF/AQFDAP/9f3++fwJ+gP//xLyAg38BwLzBAoBEgbz8QsC/AL49/b5/QUG+wn/BQsMAAD/8/71DAkL+QEA7QP//wAF8AkTA/oN+f/9+AMGBxULBgMA+/gG9PkQD/r4CAHz//X4DwH7A/fyBwD//AMR+gUAAgz6BOwLBAQCDAMECgUC8gT8/vns+/bw/f4LBwMEEu4PDgoE/P36AhQECPwCBfsJ/f/8Bu//Agz9C/kB+AAJD/z+9QAS+QcAAPz2AAwJ/PvvChj7+gYL+gL+AwECDQ4ICwkNDP/zAQQE/Pz+BQX8/gEE/wD99+4EBfYLBgr0DwoKEhH2+QD4CvwB9PX8+Pn5CvcJ7u74D/EECgT7CvwN+QwPAfYB/wUNAAYCCAQJBfwOBQL1//8OFAYDCgD7Df0H//3y/QUCAQQK/e4GCAAO+PYGCfr+DQL2BP8K+wMKFAIPBw0QDOv7+/kFC/v9DO7+FAYGAAX79AAJARYNGAn/AgQMAf3wDPj48wT7/Qr1AP8K/Bj6AAIOAgr8+v38/vz6FfUD9w37Bfz99/YH9AYJAwgLDQD59gQNDgn/+wEIBgz35vf7AwH8Avru+fsDBA4F8g4A8vj3/f3/DhUG/PYL/QntFwkKAAX68QX6EAAKAAQaEwEO/QL6AxQFDQoJEfkABfIGB/H84QgKE/X+BOwIBgn/Hvz7+AQBAwr09QwB/wMZ+vD1DfoG+QsB8hH2AAQDCAgF/Pr/AAcO9QgB+Qkb/Pj/+PcG+hoE/Q4OFwX7Dvn0AQwM/wP5Avz3Bfjo8Q/8BPD/9/4LAwDzBAMZCQ76+xL/BQb99PYREQoY/gQI9gj/7wr9BAD9/xEB+QUP6gXvCvcK/wcLGAwJB/T+CfoB9w7xBvj+9QH8EhL2/QT/APr9/QgEB/MDCP75Av/0/w4A+e8EAwn5EAQE+PkIAAQP7/X89wYCBwkB/u73+fD2DgQLAgjr+f/97ucG/gb2CvXw+Qn+AAYH8PgI9gX38wT2/AHyBv0B/gv5DQf0Av4E/vYH/fTtAwAFARUH7wIIAvb/BAsIBAH7BQAHC/P5Dfr8DgP6BvsL8/0F//EBAPAGCQYO9QTzDQAQ+Pr3BP/9/wf9CAsD/gH7Aw4L8fj1/fwfCfUJ/evzEQfw+P4IC/sJA+cIBPz//f/z+fL3BvHwAg//DO8DAf3xAQwLAv785QICBAYF8OgD/Pz0GPr6AvwABPkMDvn+AP4BBBIK+PsZBgYKBQLzAgDr9f79BvUA8gcE/AkC/wn//fv3+AkEC/L2FvUCCPcNAfj0/vz/8gf7+uMEBRL//PwdCvsCAP4OCfwC5Qny+f34CQb5DAIB/QP+9fj/E+4I/O8ACwUBAgPzBwL4EgX09vcHAgj19QACAAAB/fL9/AoI/QT39gH8/gIABxL+BwoIAfL0B/wJCgAE7Ab0Cv0R9vYF7fT2+P0IEA0C9gP5+/0M+PH9/Pr1DBDq9AAEDA8AAPn99fsA/gL++fEH+Q7+APsI/QH9AfXz9fX3/RQO+gf+9QUBBfr+CAQF/QQO/Pn3/vwD/BH78gMJAPL/G/4FFvkR/P37DAEPEO0FBwsMCfQE/O/y+AP7AAvxC/0RAf74Avn39vUBDAUIGQsB/Qbq+v/7+QPz/QAWEwAL8QwKCgIE/vb99f/wDwH97wb+CQf68AkC+Pj69fMKAvD1C+UADwD4GAj7+AEI4AQGAQb9/QgDDAUKCfb7Ag79AAYH/AUS+xILBfsCBxAGDv34/QoBCAQP+PUF/AYA7/359AQM/gn89fD/+/gI7gUNARL8+/H9EPP/8/T0/QMT3PsG9vUAAQoH+u/r+vb/8esC/wERAf/xAfkA/Ab/8Qb5/vMa+fYBCRALEPjz7v/17wEL//H8Ag78Bv8N8/7yCwHzDgsF6gkJB/8JEPcAAggB+wMBF/0FABHr7QD2Dv8DCfYD7gcDCu3/7Azw9xD2AwD1CQf+/QAP7vL+/v3u/Qrx6v0G/PX3DAT2/PP6BAjn9f4P/wr/GvMICQUFAPz6DQQCAhroBAMTDAQB//z+BvcBEgL1+fT2CPoIEgjxFen7AO4UA/z9DRICAfQOB/sS9wAFBfsVBgwLCvHvFe0F+wYR9vb4AgkL9gDrDgXzFPj+9/QI/QsDDwcA+fr9APP89/vy//r5BPv4Cgb97gEGDfMADgoG/gMN9gUPBev+BfgGDAr+C/gG+BAJBwkM9PsAAxAHA/f7+vcJ+AwN+/Ed8PkA+Q76AfcKAP8E+A8K/gL//AcOCwcGBgkH8/AMAPwACgX9A/sHAwnuCPP++AMPAwr/7wcGCgQL/fT2AQT//vIB+QUBBPr7AfsFA/YG+gcE7vsHCQD7BQ3++QwC8A327PsACPj/8gUBAQsF/Q39AwUAAwUE8/7w+vr5+AH3+hP6BADyCAL5AwIL/QAEBRIK+fv4+wMNEPsMBPv1/wv4Bv4ABAT9Af4GCfcD9wEJBgXyBPvtCAsCAPkEBQEN/QER8AT2/Qz59vz7BAoFCQMC/P3yBv0RDf/5Dfz6/gnr+vv8APoJCf3/CgcFAAcAFwYQBAEDDAXx/gQE8fcG+fv8//sD+vn8AwL3BA4JCPYRCQX9+P0BD/sDCQQHAwL4+gQE/A8M/gPz/w8A/PvuAwz9CvP+CvsC8v0AAvkI+wn//vr+CAkBDAL3AQUABQD5DAD3AfoMAg0IAwUDAP8BAwL1CPj6A/gGAP789PcPBv8MAhX/Dwr5/AQM+QTe+vX59/n/Bv39Dfj7Av///wD+AAwPCwD+BgL9AAkG+AMDCAEHAfgACgALCvT6/AkN/QP5BfP5/hEECgX7DxD2Awf/+/sH/RINBwUDDvsGCAIKAf/8AQX/DQn5BwoEAP768/H8BAQACwgHC/z6DPv3/A38BwUHDP0E+vz5AgQCCOj8+O/yCAUG9gAL9gn7/voI/gH+A/sBCgID+gAA//76/ggLEw0HBgEMAQsPAfXzBQ8BAAAC/v/7CgAM9OkBD/b5EQD+Bfb//Q4OAfwPBQoL+vERCgX7AQsS+QL4EAgL+//5/fcGAREXAQb6+w4R/vn0D/gH/AP+/wLt/vgG+hD+7AkG7PYMAvX7BAABBPv9BQv6Agb9+gcEB/0K8wkD9/f8ARESBw4K/gcIERP//PEJFA77+A76//kHDhD/8Af98gf9+/4E9wX1EgAVCg3+DQwG/AAG9P0E/ggI/v8NEAwGAAf0BA8DFwcBBfcHBQoKBfgR+fv2C+/5Ae8JDg7u/v33Bwb2AA38/v3//wgW/fj7EwIF/QbvAA7x/f33Aw4C9/70EAcP9g78/AQZB/v49BMJCgIEAPsQ/AwCA/r9CAD1B/kJBgUGCvf98hr+EPIDCA76AQH1/gUHChX3AhoLDgkC/vsKDQcSEgMA+AP+//wAAPfo9v8R6fkP6QEUFPUMDfv+FAL9/O/zDgD9Cxb89/0R/Af9BPQCEeYBCfcEAfwHAgMC/xD4/f7/Dxf48AX9AAX3BPz0DSAL+Qga+vwEDAYEAQf99vAC+efoE/YD9Af3DQX8+fsB9BEHCvYCExL9Cvn2+xkeDwsE/g76AfbwBg4M9/f/Fw3y/An0CPwP9xMJAAYFDwMC8vwCAP/4A/cA/xMA+u0UFfYK7g0BBgD6BAkCAf4EA/r8Af0HD/kB/fYA+vj5+fn1FwH2BAnw8gL/A/oMAA3r7vUC7fAD9g73Ce8DDwP96v0JHvoP9QcRDwb/9v75DP8EBvoDBv/zE/AK/wP1GQIP+gMG+wEAEBMC9en0Dgf/FfLu9AEC/wUX/v/+Evz9+P0M/QoF//0GAg0EAQT6+AAE+wD/AP8PBw3y//X7Cvf9/O8SAPgJCgUBBPzz/QYCCQjxAv/05xEJ/AYD5/sRAvsAAQQc8AL/9xIFA//3+gIF/PL39PcACQAO4gEGBuoIAAH9BffhBAQGCg3t8+78AAQQ/g/9+//z/hQK/gMEAv/5/Qz2BxD+Agf7+wf9B/bzAfgJ+wD4EAUO+gb9CfIA8Pn0+Q4B8wEN9Pv3+//4/fQF9wP7+/ns5PT2Bvj3AiD59AcACR35Cfz1CQcHAfgBCQQA/wP8+fzv/Ab/9PYI6Ab+9wUBC+b9Dv4RCOoH+AENGQD+DAQIAPgHAwYEBQgKCv3z//D+EfsCB/T6CA/+9//19wMCAPfz9vXv+w34/AEGAvUB9/r8FQoCBvb6/Qb58fgD9fkWAw7v/AoJ+Qf8BQD7AwD9/QP87QMAC/gC9PcE/gL+/f72/fD7BPcEB/YAD/r9/AkCDgICCg4A+wPx/Ab/DPj/CQEAB/8K/PoM9f/8B/QNEwQR5gkDA/T/AvD8BPP+CwwA+Pf//f8CAPv5/gj1AQH7CAgLCwIK/PsE+Pzy/PgDBgkJCAgBCQv/DBES8gPuAfj7/vv/Du7/BfT6+QcB9vn19gX6+PsK8QEHAfkb9Pf9AwYC/fv3/f7oDAIRCwYM+/r7CP0Q/RH8AgP/C/0GAf0J8wUN+wT8AAMJBA8I+wX+/gD2Au366BH/BPjwAP//Cfv7BQf/CPUG9/0D/QkA/Pzv9AP08QT99/wFCQPz9/H/8QPw8QYJ6PoD+/bwBgn3Afz1Af/++AbzA/z2AwgK+wH0Cvn9///v+fUEDfz7ABT89P8FAAn+C/z9CBAMAwsD8gX6AwgBBgIDBfYFCP33A/kJAAQB9fXyCAMI/P3xCvv7Cv8GCPQJAhAFBgr8/Pr39v4L//zsBPcD/PQHDQT3AgEBB+77BQH4+vn8Af4BFP8GBPkGAf/+Dv78AwAF/wEB+f0J9f78CPbw+v8QCPH+AfsM/fUABgIF+fcACwUEDA75Cfr8BvcQ/f8JAwT/++0E8goF/RT7++8GCwjw/gAMBgQI9QYI/wL7DQsRBwT19P8C/gD6A/v8/P708wkN+vz8/fUH6QD8/Pj4CgcHAQX+9AT+9/cI+f/8/QP9CwkPAQH68BH4DPcE/PH7+AcIAPYD9hf1AgAEAv/5+wUKCQcI+wH8+/4FCAoI/AAKBPbz8gT6CvwMEwP78/z++vIB+gL5ChL+Cf72BQQJ+w74/vz9BO8U7fv29fcMAv4A+P/2/Pf99PntCvkMBgQGB/z4CQX6AvL2+gYC/Ar5+PwUCgIG/gYDAPcC/Qr59fkF+QMCBPT/CPj+/gUF+Pr5/AMN/wb2CAf7ARL7B/kIBwkOBPf2Bf8G/gYCBQX+BQb98QLsCAYLE/r+EfkBDgQJBwEC/foK8hD3/vwI9gUC9/v6/v///wIDBPEM/AH9CPgE+QP9CfcV+/kJ/P35Bfv69/8E9voKBQ8F9wH/BgYCCgHrC/v28vILCPz9/Arw9fQB/fsA/wYMAPoFDfsICgn6DAIG/QD48vz/BvkD/v/2BQb5/eX/+f387f8FAQsB/f75BPv6AQUAAPv+Bvb3/gAEDgIC//kCAfn79gf7+/wJAfr3+vUGBwz9BAkABQYJ+Qn7+Af1/PcFEfj9/wgFAAEQ+esLAvoBBv0N+wMDCvHzAAUKBv7+AvwGBOz9/wIFBwD1BAUIAv729AAB//wH/vcH8QcK7v4E+QbwAQcLCfMK++0G/vb3/voKAQYD9wkB8wUF/f8I/gT9CfYFAgj+CvoL9wPy8wj+BgcRB//5/g3zAv7yAvv6AA0M8grx//0EBAIL6Ajz9P4F/gD0+vkH/P8A+gcH+v/9AQcG/foJ/gb9CvsIAQkOAvv8AA4G+AIAAPwCBP0F/QgEBfIHCBH8+QMM9wkDBf//Cw8EDP8LBwf2Dgn5/QUNAwEFBQsL/gAM+v8CCAP7CPwHCQYK+Qb+B/4HAP78/v/zAfwFEuwJBgMADQnw/gfx8wL0+voC/Af3+QQF/gX89vj2CQv9+/f3/RD6/QIGCgsPBwMACwf8+AL+8foG+Ab5+gER+hH5CQz/Afz9Awz8+P/3BfkL9hIDEgcBDQH7BA4K//36Cg8J9QL5CPYHBwP9DwYECAIG+wX+CAkD/AYDAvcR5vcQ8PkRBvb/CfQPB/nvAPD5/AMEAA339gkNCwYD/PcQ/ff6BgP/BAYO/w8IBAYEBf0FBf8B8/zqB/v2CvoC/QcFDf8ADwsQ/Qb/AgH8BP4D8BD9GQURAwgDBQQLCfkE/goMEAD2DwAF+gX4/AIJEAUR9wntAQoK9fwAB/cE9xHq+Q7x8xcB/wj9BgAEAP4M5/n+AAIDE/cGAgkJDgj5AAr93gsK9wT69QwIAgUHDv39/f0GBvoB+fD++fkLB/0CBBQQ/AT8AwsFCQcF/QQH/PgB/PEOBRT0+PsGCwT5+gX7AgQI8/EG/P/8Cf8FCBQFBQz5Cu7+/AEBAvgB+voOAfQDBP35Cfj5/Ar/C/4KBPTm8/sACAEC+w/xCvMNAw3+CfrjFwT8/P0IBwcI+gMJ+PADCvwCAAEM7wACBAX8APUM+gcDEf/8Ff8BAwkI9v7y/vr9/Qz//vHy9gYLC/T6/QQJAgb97vf4B/4G+fMK/QX4A/0LAQkK/gf+//8GCgD79fYC+gUMDwX48e///QAX9fD3/gEKAAMAAwn/9gcEBQYIBP4F+AX/CQQH/gf1Bvv/7AD7+v78AfL/7fwJ9/L39RAKCQILDAMU+gH0C/X7Af739gz4BQ8ACPT8/hH48f4D9Q4FBfvuCPn09Pf8/g74+wD2+QYEAATuAwQEAQUI8PkA+vT3/hAYA+/18wv3BBYEBwYFAQb8BRD7BgT5BwX+BQT6BgIABPb1+PwF/wAFCBH3AAcACvX0A/sH7wH7BfsEBQP9/RD+BQv/Av78+Q30APP5+PDtBAT+/P0DG/L3CQD7B/oA9f0G+Pj5AfoGAQcF//b8/u/3AvwGAgf5/gkC9Q4G8AcH/RcFAAfxAAoL/v//BvoACwT0CPQJ/Pn9C/8E/gINBAL39/QBCv0KBPz3ARAA8/gABf7+/vr5EQj3/Pzr/PwHA/kE8wH7BwLzCvgJAgr8DvMBCgAI/Qv2+g0BAAvoEwb6APwO7f7+A/36//wDBvz49fH/Avz/A/UVBfQDCPsNB/4DAQ31/PQMBAj+AfsIAgD+BQz+BRbvAQH49QcLCQH3B/MD+/wI7fQAAgMKEQDu/O/2BwQEBAgADAQIAf39/P0R+ALx/vr5AgIA/AQFB/4VBQUNCwL1CAfyCPj98wUKCPwI/f8E+Pv1CgAD/wfzAf74+vj1+//6AA/99gYNAwcACffuAfH4DggDCfkHAP7+/g8ADPwCDesC/P8B/gYJAgQC+gr/DAf29Az+BgEAAPj97/Pt+fcMCe0I+gQF8QIBCAML/AkSAwMD/QD/AfP1AgUGBwAEBPP9APj6Av/7CQH0C/P7AQnqAPEKDAcB/P8B9QcF+wIN/AUEFvv+AgQF+PgD9/ju9/4IBPP5A/z9+wcADfz+DvwC9gL/GgT3//r7BvwEA/74+fr6DAL9BgUA+/zzAPYN+AX79BL3+wcE+wsDBhADAgn7BQH9A/v4+Q0KA/0D+Qn6/fsGCQQB//X9/vsX/v71Bvb+/A8J+fsA7uf7A/n/CPcACQMB9P4I+/33BAAD8O3m9wv/7/r9AwYFDAACAvMB/f/9DvgJA/0E8PwG+AYO+fMN/gj89PzyDQP6//L+AP36C/35/A0AEvv7Af74DQgMCwUG+vz5/fQCBQr6Cwf6Bf/uB//6AQH/BfvrBAQD9P0E9/wBDAP1Be7v6fn1CPf3CP0BBQ/7DQjpB/8B9//07+sBCAb49v4JCggFAAIA/gn7/gwDAA36/Q739gsBEgwF9xH++P72DQMIAAQM+f0F+fj1Avz8CgEJEgL7BPf/BvkFCQb8+fUF7xj4AfwIAQr39PsB8vQQ+P8A+PEC/Ar3CAb7CPn8AesD9vfx8gsD+fsC/BL8AQAD/fMG/QkICfr8+fYIAfn9BAb/BAT+Bwj8CgL5CwcADvcAEgEEGfgJ+f8FCAIA+vAIARH/CgX8Bfj6/PUHAPUG/QkF/P4O7fj9+fUJ+Pr+8QjyGv33+P38/PYC9/Hy9fsBAP8B9gH6AP8D9/z7/Qf8/QzqBAP5Bf4G6P33EPj3AQgMEgH0AQn++gQY/QEICwXzBQcA/AQHA+/0/vz8AvL/6AYN9QQL8///BgAL9Pz/7/fyCwIB//70AvUF/vr65Qbz9PvyAPoBCQf19wEJA/r2CAET/f4B+///+gQJ/vX7+AEAA/j8CAD9CP0A/ff59wIJ//D7A/wI9gjs/gb+/fT5A/4O/PP+AvoHARQC+vkIAwMBDgz+A/v+6Pf/BvoGAv74/AT47PoN9QL6+fEHA/z08Pf6//0FBfkOAwgF9vL19wrt+foJ9wD78gX39QUHBvMGCxYI8wn++Qb1DQP2BgMDAwD+8gMOBfoDAgX+9gb9AfwK+wgHCggACvUI+vMD+//3BggG+wYF+P4PDv3/+gX0AQP++f778gLwBwX9AfMB//T7B//1+/8G/vsN9fv1+QH9BPkADwX18Q/9CQL5+gT6APwB8AgBAAL0CQn6Dvb79QYPBgIC+/v+AvsHBwUHEQ4FAAUEAA4H/AD3/gj4CP4FCRL7DQQC/AIJAg/1/vn6CP3+BA37BPsJ+/0SBPsH/wf4/Pz9/wIHDQH4AAUE/fny8f0PAwP3BgL2BwsAAvz2BQz08/4BCPXnDgwAAv4BAPT/DQX1Av0DDwUUCv0D///sBfgJ+gH1BgMX9Pz9CfwS/g0CCP4DBAL0/vUP9QAG+/8AFAb7Avv5Af0K+QEK+vIH+P/uCAUE9hEFCgsE7A8E/AUE+PgC/QnxBfj/Fv3/CAr/9xD/9gwDDvn/+BABB/7+Awb1//sG+u4B/v8K9vv9/gf99vsHCAgBDAoECAX59//69gHxDfgI+wID+wMFAgcFAfr3/QP9BOsB+wjz+v/3BvsJA/n2AesDCQsBBg8K8Qv+Cv3+DQrxCvYBBwr7Bgj++AnuBfcAAPgJAQkF+wQDBALyCPXxDvj/APf5/gQEBgsEA+wAAP/08wMJ7AD/C/7+BQb4+wwIBg4QCwH3+QD99vnz+ewG+AX7CQPzAgT+Cvn4BQT//wf9+wL18/YI8/4JCgb2++cJ8Pv8AgX/Agz9AAf7+woHBf8E9AgACQD4A/cI9vD7DAD4AfkCA/wBBQH7BwQC/fcGBQkF/vgDBv//Bf3++wL2A+4EAgn9B/z//AD8BvMI/wICCQoMB/4LCQgF9fwF7Af3CgT/9/UC//kB+PcD8vQICwvy+ev4+wsBAgUH+fr2BPwEBAEC+fsE/voA9/0B9woE+xn3/QD9DP34CAv29AP6AQX5/ggBAAwFCw4L9hD/8An6+AD7//0I9wz8/vT8/fsI5ff7B/z9BQ77CgIAAAj7Bf0IDA7u/gQF+vf9ChD4+AAFAQb99PX+BP0B8QDy/wEG/vkO+PvyBPsJCgYH9/f3AwsB+fn6+AgJ8//3/xL7Bvr+EQL/AwEJ9/YLBgML/AL9BgEDCw4T9PQM/P8ACf4B9v/8BQf8Bvvy/fsB//f/+Qr1+/QM+gH5EgUNAAf4AvMCAv77//cI/QD5//EFA+n7AvgJ/fMI+fwHAvwEAP7/BPjoBxD2+vYO/AUJ9Af/9wIJ+fr2Bvj3AgH9CAIBEQr8+gH9DPr+BfP4BgIDAPr9+wAGAvQM/RT8/PX6+wEEAQT0AAH+C/0E9AcD/gkNBgD27/P+8QQEB+/9BPsA//r59QcGAwb3+Qv5//sE/AfyDgMQAvwF8P3+AgAEAgIAAOsI//38BgMB9PQKCfn4/wH/+Pn7AvUI/P0F/gcH+gsB+gD+AAUA+wYC7wL5BQb8CxAC/wP0+wYDBfgB/v39EgMDBvMJ7P4J8QLs8wb+/gUHAPzy6wb9CgQJ8wABAf3x+fwGBhEF/v/4AwgI/QHt9/UB9wP9AwT7//0GBP4I/v7u8Q39Cwrx/QPsBfP5+wEEAAD1//EH+wwCB/8CDfcCCP0IDAMDBO4D/QH+//wEAwAJAv4A/AT+DQT78v0DCw4G9v4LCQH8/QL8B/cGAAUEBAEBBP7xBez99AP27QoCDQr7EAf9AwEG9g8ABg3+B/kD7fwB+QH8BAcJ9AD99wkGAfAD+wcZ8v8HBe4H8wEP9wAA8vz4BQT3+PwC9/gLA/b97gT0/Pr17u8E+g77/wcEAf8C/wIA8wUBAfT2CwAREQr//QUF9P8J/AAH/PII9fz/CgIEAvr68v7zBPf2GAMJFQAA/wr7Aw8NAAj3BwUF/QD/BQj9CAf4Cf7+BAH1DgIA8vn2CQwDAAQC8Q7+Av7z8Ab14fj+AecB/goI9AjyBvv6/Pz8BP0E6fgBCfr4AgoODQgC/w3y+wsJ9v4CCwMP9vXzChD++gz/8AQIAP4LBgYOAP0C4vD2A/YLAvUI9goICvsH/vz5BgwOAAoJ/vAB8AkD/AQMBgMB9fwBBvT+AgDzAO4DCgACAQYB+PAHB+nz+Pjg8vf7/wH9Cwj/AQYD+u398Pr+8P3qAwH8CA31CwsF8wf8AwL6CQHxBA//DQMADfsHDgABB/f8BvkC//f6/QkB8g318Pr1//z+/fsDCQMOCAsM7vsK+QcL/gb3+AH0AQAI8PYBCf/5Bfr98Qv2//wF+ff+Bvf7+fr5/gML+gPy9v3xD/7z+gz4Avj++QEBAgDx/AXvAfIH/AgQDPX9BwTyCQANAQUA+wX5+wYL+wYA+vsC8/kF+A4P8/T28AQHE/73BfP7//QD/gL//QkCAAIKCwXy+AL7AQEF+vX2BPwI8foG+f789ggMAAAC/PAA+gX6AfYJCgn7A/f3+wMD+fgJ+fIP8/v0AfcL/Ob+BwMEBvMIAvYA/BX1CggQCAYFEAH1Bf8H7vj6/gP6+ATtAQAHAAD98/cJAv/z+wAABPcE//YL+PsF+wf7+vHr//Lo8wYDAPQE/fLu9Qb4+e0H+wfy8//zAPz4CA32+QT78wD/CQcBAfoPAQcO/gX3APwD+gQLAfz2A90J9gLw9vz5EQcI/gkOBggP//8GAQ8D/gYVAQYAAgXp/v3y+vj68PIA6v3t6wP4AwP/9PXzBPb1+gEA9gsF7/gBCgT/6PP//vjz8gT09QYA+wf5/fgA6/kJ+//2/+8G+e3+BAIABwEAAAj9DQoH+f37CAv+BgAIBAn+Agb/CfX+8ggHCvQHAvr+FAj7+vQAAwoAA//3CwUEAwb7AwIDCv0GA/gE9gf09f/6Aun9/PL6CfwEC/sAAPcJ8AAIEvrpAPz9C+nuBfwDAun28fwFDvsHCAgMAPr2/w/3+/8H+PQB7AX6CAkE/Q7++QD5BQTxAfv9+vwJBwEFCgwH+QD5/gMA+f36AvAG+fgDChEL+QQMDf/2+wYK/f77CAP//AP//gL3+/r6A/AB/wby8PgL/v0GBPwD8P39BQrkAfsJ7t0G+wn+9O8K9vgP/wL1Av0JAxIKA//8+Ov0Cez5Cfr9AQ7z//f6DfwDC/sIAvoKCOz39wDyDQD8BwQLAQD+DgUC/Qv9Bw8G5/wABwUDAhHyAfwFAAH2+wsBAQUDBgb8//UNCvkV/v4MAfoBEff7+v4Q+gT1DAD1BPj7Bfb+/P7l8gX/+wT49gP2Bf71DPf99hEQBQoC/v36+AYC++8O8RD9CPv8BQgECv0LAP4A+vkL6/f1//gE+vUA/w/5/AD99gb6EPf/AQbfBf0KBP0JBvYI9wAPB/0ACAsI+O8ACv36/wr9DAwH/BH6AwAO8vX/DQAG+vQGCfX+AAAJ8AD2+ur1C/72+wIHCQEICfT9BgYD/QAECQYMBQT///by/gIEBgwMBQEBBAkG/P79CfQA9QD4BPv+AQv5+Q3/Bvny+QHuCQAKBP79CfT5+fX+Cf8I8Qj+Cgb6BgH4Cgn49gUM///69wYLB/4KAfr9+QT/BvkL+gj2+vj9BQcGAQD6/e8I7Af5CvQHAAIA9AP3/fz7BAL+/wYEAvsGAgX3Cvf2BwAPAAz8/QD+Agr2Av0D9AT4CPkB+/jnAvj59Af9B/P5D/cBDQ4CBgcJ9P/+/v73CvryAPQFCPoB/fsLDQX4A/oD+vj1/g71B/gKBgH6CP0FCgAJ+QT3A/r6AwgBBPwDAADpDP4RAPf2/gQBAAfqCP/6APr8EPQA/w0I9wL7BPQB+A/+BAX5CAADDQDx/frtBAj9Aff5//gF/QkDAvfw/+wG/AQGBQYJ+gXvAAIHDwD7+v3/9QX2/vcC+gQICgQB/P36/wX/C//7/wUK//0M/v339QABBvX6AfP/9wL9/AHx9+v6+/37+/IDCAr6CPYH+AcO9vwK9gEICwoB9QX87/QF8gH68gj6+AoLAvkA9/oAAP32AgH38fj7Bv79A/MD/QTzA/wA//QD/AAOBAH8/vTyCOj/+AcU/AP+BvsBAgf/APoG8Ab3EPj59gD7+gEK/vPx/fwE9An3CAYE+g4RAPXt8AMI/QD5AP0JCQn48fr0BPwABPH9+wj8Cgn8+/wC/gf8+vn6+/gJAAMB9wAE5f39APUACfMB9v0A+gf8CAYB+/n98g/+B/3+BwX5BP4AAvkIDPAHBAT1BfYI/wAMCPT9Avjz+gX68vvy+fwJCQn//AfrAPvqAfn5AwH7/gQA+e3mCfwAAAL/Bgn//f0K//f7DAn4+fEC/P//AfD59QoECwTwCf3/AQ39+gj5APD2EwwQA/sH/wL49AL7BQIHAfYFAQH2Bu/5BfQGBfoKAwUM+QYB7voB+/sJ9f30BAwHAgEG/gH1CgL0C/77DPLx+P4XBPgH/PD/BAv+BwwHFP4I8/YF/wAA+/b6BQAIA/v7BgoAAP369gQDCgQPA/T9B/0I//oHBvj+Cvz2Af7/+AgEAxr3AQn47gX4DAgB8gH3/AQM9e/y+/sD9QryBAH6+AD3Cf8G/vb7Df79Afz9/AALA/z/CwoJ+gIA/AQG/fr9Cwvx+QX7/Q38Ag8C9wUR/v/58QkDAvEN/O0LAQMCCPsMCRD5/foE/vUDAAYB+AoSAPoM9wb/APcD//UOB/73CxAGDQP2+/v5/+4FA/X//P71+ej16v73DgL4/fz2/Pz5/PQC7vrv9wEGAv7+DAD5BAP/BAMIAw32BAz4C/X3+AL3CfYGEgf2Bfz/AQT5ChP7+fXqBP3+7v//9QL5BQwIAP8HCPX2CgcA+QUIA//9CAf7+ggD9Qr7+QUDB/35AAEQ/QEBBgT/AwAA+f378/z1//T19/vwAQb8CAMCBAYD8ArtAQ7gB/II/QoLCPgF/wAECv8M9Aj/+gf7B/0KBv/4A/QB9fkP9wb++QL/DvgLDAD4+vb5+Pjy/QXwDvoCEfkFCAb79AQAB////v78AO4D/gEJ7vv8/v4H/wECDvUA8gYA+/AICP77/g3v9vsABfr1AvoH+/j3CwsH9/f//foICfIAA+L47gf+CgMOBwoGC/kBBg30BAgE9wP9BgH3+/n8Ag709/z9DQXx9Pr6+QETAfT7Agru+gP+DvQI+wL/+g8D+Af6/f8DAAf0A/f2+PXwBgDrBPoICxD9AgAJ7gDxAwDz6f4F/ggPBff4+gX88wn8+QwD/QENAQT57PkD+AoJ/QQM7QEFDfgEEP79DfgO+v/4CP7y/vzy+vgE/PQI6gf3AQT/AQoKDv31+wvwAggA/PoL/vr4DvsCCQH/Av35Afr6AfwI9/v0BukLAv7xAf0BBvf18/MHAQT+A/vpAAAEDQIBDAf7BwP8BPv++gD7AQL2DQoC+fsHAPT/BgYJBQQE8hH8CAQGAgv++wgK+gwE+wcADvUDA975+gPu9QjpBe/uAfAA/f0ADO8A+/kHBwIDDPYC9AYM+fT89/8B8wD/AQT7CQEIAfUD9g0C+vEF7gIH+AL+/fsBAv73AP/9+A4LBwb6/fr/DfoG9vgKCAADCf8D+f3y+Aj6+QwIBgf/+A38/wkSB/z5+PoF+/oMBgD4+gUNAfn54QQHCvH0A+sE7fkA/ggF//oP9gr09woA//oS9PP3//8D+/b9AQEJ7f/x/wED/gYG/AH1BfoICfj3BAbvBez4APoCBvoIAP8FAgMDBvj9BQX/BQz//gT7Bg73A/YF+wAKBvb97//9+RD9BQH7BggDDPj1+QL7+QkG8/kB+f/x+P70+/wC+gsD/AL67wj9AvUHCBbpCgH3DPECCBTu7vv+Bgnv/wT5Bw3xCAPz9P75EQcA+f76//oF8vwHCfQL+QYE+wADAgYVAAsRA/sN+wHv//QDDQMA/vwB+vcHAfX//wv8+vru/fkEBwgFBPEFAAEJCQP1DgYKBQr4AgH++AgN/f/4AAMF/vYB8v3k/QgI+gv+Ee35+AYI7QP4AeID+Qvz9/n6+wQBAu8NAPfwDP79Bvn8B//zAAP29AP+CgUJAwgIB/wF/woCAQQE/gb9APj9+AgH/gsGCfz4+v7w+/4LBfv//tT++vr9BfkH/An6+Qz+BQEB/A0N9PcDBv73/AL+DAH9/wsC9AP0+ukICwEDAQUMAvz29//uAgAA5fcLCvgA+AXx//8F8Pn+9wD9DPwC/AcEA/P3B/LyBwL9Awj9AAAH/w/7CgD/+QjvBAMCAQQIDPsKAQgFBvH2/On2/v0CBwgE1/30BAUE+Af//OYMBRQPBAAPAP39DPcD/wDuA/YT+QT8B/P+B/kD8wcFCPX5/wEB/AIJ9gn/8/rtAgYB+wb3B/b3/v0A/Pzz8P/+APkI+wz99vb7AvkGAA4F/QcFCQP7AwD/AQPvB/IM+/sA+vgGAwn////+/fYJ9vX+//8EAAn0Afz1C/kG/fAL8Pr7CgMDBwX6CQUN/gT7//EBBw4BCP0PB/0CBREDAAb+CAADCQX4BQf9BwHwB98N+AH58gQK/gsLAvX3AgP6+wAB6wQEBvz5APQH+v72/AYDBvz8A/EB+P3+Afb9CAID+vz+7/oD/PIC9f8F8gID+v7/BAAEDfL9+vQIAwH++/n5CfMKAfzzBP0CAfn6/vb97g8D/vUIAPkK/AME/Pf9+Af+Bf4GBfwH/AUGAf/87PT8B//+9/0F/QX/+vX89vz19Arw+AwIAAj6APT09/n2DAH3+fwB/AP49wAF9P4F/QEDCvQC+PYJBgAG/P/2Cfb8AAUG7gAQ9wEH+/4IA/IE6fQF+AX/+v8CDQMJCfoB/PvoAvn++QHvBPkE/w0L/gH4/gb5/fQN/Af+/gsA+Pzx7/wAB/T1AvoJAf35+vMG//8F++8F/f4JCfn2AAQFBfQEBucA//f4+/j2AP3xBvr48QH69AMI9QP0Bf4GAwYC/Qb4CfsDBAH/+wMB/QQL//wF5QES8e/y+gIG9gEDBP77/e71/fzz+vX2/gEC+QT6CwH1APcH+Pz2/wH//QAL+OQIBPwI+/cA/v4HBQX9Agj/Df7x+QEGAvgN8/EI+wQL/AH9+/L+BfwEBf7+/f8OAwwH/vf2APUCCfoGAw349QP6+wAK//n9+PgB9/75AgD6CvP6Cgn7BgX5+Qb+9wX4BAAH+AD9CfcIAf4H8PMB/A4D9f/5+wny/wL6/fUHAAD27fkMBgn89vMEAP4BBPIH/gMB8unzCgQO+wv9+A0I7AMN9fr6BfgK+woIA/8AAAUGDvP0+f3+APsH/AwFCPwC/vf29/4D//wICe0K/vwI/PoF/ggEB/sQ/fkHCATxAxD8/Pf/+QMKCwboA/Ty9fQKB/0CAv75+QcABvgM+hMACPMHAgIC/vn/9v8BDQQD8QIBBvX/8P7+/wcMCAoIBg/v/QsA+wkGAf/6+QX6/v8LE/sCAvgQBAIF+/z8A/7//QEA5fLy7fb9AwQG+gD3A/79/Qr9BfsF/PsJAAQNBPX/BgQM/vT+/Aj+/u7/7Av9C/wA/gEJCv0EBgIDC/z+CwIB9wL//ATz+gYHCvkMDQD0AQ76+PPwAgQF+wcDBv8GAfkHCPgC/v8FAgsGCgMA9xkC9v0B+Qj9DQj6A/z7+gH8A/jy8APtCwz/+/wDCvn7Avn+BNoM/BH89v/+BgEFAAAGABAGBAgBCAQBAAvyAvoN9/75AQwDCgL2AgsPAQ4JBP0H8RAACfj2AQID/vUPBg4DCwUHAQECAv35Bwb0/Qj3/vnu9/8GBQn/A/gG9wD9D/n97Q35AgT+CAD19AYAAfb8/P8D8gIDDvv09/sH/PkH7AMB4vv3/PQDCwUHA/z2Bfr6//4A+QQECfn/EfQA7wX//fwFAwADD/nzBA/2+BP+/Ab8BfkOAvL9Agj5BBEEDQUACvsAAgMOB/MJBvvqBeQGBOYG//kEAPcFCP3nAPIN/fnr+Qb+BQoG9fr1BP4CB/H4/wUHAfUA9wH/CA0E/gP48QXi/u4G8QAL9wIDBAP6+/8P/wH/B/75BQD+9PznA/8GCvP7BwQP9fn5BvMICADxCfoH9P/8A/oGAgX9AfADBv/2BP35/P0A+QsG/eYF7RL78/b9+/wJ/AQECPH+9fv38fXx/QYD+Q/3+gYN/QL5AAD+CQAC+QMABgoHCwX/AQfy/PoGAfHw/AsBBAQCBwD5AgHyBPsP4wwADfz7/vb8APsJAvgN+AkE/AUK8wj+AP0PBQPoBwf9AQD++fYPAvkDDP8JBwYF//vxBwkD/g33DP/uA/n+/f/8BPcB//zyAAP7AvkC+PoH/w3///oHCwgA9QP9Av/7Bf/9CfYC//r7AwQHDQ0B+/X8CPj+B/oD+f7+BfUG+fjvBPwL9/j58wQMBQT5CAwADBH7AAAEEwP/AwT3CesBA/vuCP7xAP339/MK+wD3Cf////oH+/sJ/fIFEOYC/gH/+vz2/wQLAwAB9vgLAwIJBPz3EgQADwQHAP35Av4IAQIH9wX0BP0BAAME+wMJDQcMDvgBCAH5+wEB8f3//P0E7/AF/Qr6Bf8FA//1/v4K+QYHD/oC+vUKAAH9CfwF+/74AfgA9PMHB/EH9gT9/fEK+P4ACPr0AgP6Av4M8wH7Cv0C/Pj+AQ4ACgD9BBUIBwAC/goTCQUPAwr8+f0K8wH9DwX8/+/6+AD+AwMPBQn/AAoP+/QKA/789vb0+QYM/wr3+QoGCvn+9v/5CPAECfr9DgQD9v3+Bvr8AQcJ8QQK+/z4+QT1A/0N6QD+BPkC8vz7/AILCAH7BQYEB/8DAwAMAwf8Bgv1DQMICAT6DQ32///3BPoL+fgCCf34BPj79QYM+f/64vX8+gL/BAwA9Pr5DxQC+AgC+wD7//n7Eff9CwEMAQsFAPnxDQEQ6fsNCwAC/PkCAvcG+gwD//rhAQX6+vYJBvr8BP7v/wjv9P4C8wT++Af19fADAf4CDQT+DAwFCf34/v0PAf77APwIDPsDBAT9AAID++/97uoL7u4EAwIIBPna/AH9Av/2/uzt8/8PFgP/B/sCBe4D+AAO/fEG/wn5BPb//+4S+wbvCBf9+vYFCAUFCPvyDwEJBOz+Cv8G/fcJ7vwDA+/3BgDzC/r+9AkFCAb6+AD6BQH8/wYA+ggBBQMB/wYCDu/9+AcF/fYM9AUD+PUJ8AX/8QPu+gcCEP39++8B///9Cf3/7fb+/v8BBQEJCwj38Qr9A/z+9v/9Avj4Ag0D+gL5A/ELFgL4BwILBfcC+/X///T37gQA/QX0/QP6B/oA+/wQAQMJ///2//z9+/j5+w0CDfP+BwL1Bw0A9Ab1/QIB7wj6Avv7AwL78/j/9A30BgDrCAn6CggA+/cF8/gKDPv98foG7vX+AvwMBvkMBQkBBf0EAwD5CPz5Av37Bfz9BPwKCv0GBgH8CAj79//5AwT/7fL5+/v7CwD9BQL7AQP5+ATzAf/+APH8/f39AvTuBfoI/PsO//T5CwP8BPzwABDq/wEA/P358AYIBAD5+v78DAUB/PEAAP7v9gnyCvj8+AcEBwfr6/gS/vf/CQINAAn/8vv0AvT6+wX//v4J9fv7//r88/70CA748//5A/r3/AAC9Aj3/AEN9fQHCv35De/89PLy/fv9/PgHC/8D7PcF/AIE+wH88/QB9PcMBPQAB/H+BfL39/bvDQsG/AD8BP8K9g36/P0SCfoGEP3//PsF/wr+Afr3A//38vML/gT5A/r+/P/1+QMB7vX3+vb78P31CwL5Avj2+/YC+/r0+gX4AP/4BQMFAAntAgEFCAMHB/73A/sMA/v6+vsBCAH08/z5+wEBAgL3/wP4/QQL8wMC9wMIBAb+CAMACPsHAAn8Cfz/Agvx+AL8+gf7BPsD/gn7Bwf57fIBA/AE+v7yAfz5Agf/BgryBvH86wn/9gf+Bvb/Cvv7+PUI+wH7C/sG+wL++fME+QIFBf8B/f4EEAUGAwfzDQDv7fUK9wr7AvkJBgvpBQT0BwAA/wYDCgv5AgL1CQb/8P/+//8H+wX6CAMLAAcO/+j7+f70+gL8+Qv3/vwFAfwM/QcA8xH5/QD3C/kECfsLAPcJBQIF+fkE+PUD+Q4F/vUHAfMJBgj8AQ75C/z/7xEBCAkK/Q4LBAv/AAXuAvoH+vns8AH/Cwj/CQwTDO34Afb9/Pv0AP0MDAP/BQELAwMDBwYDBfoMCwQE//sP+gvo7wfpBvAKBQP7/Pj/CgICBA0LA/P7BwcFAQL9+fT5/QII+/0BCQUB7Pbr/vb7+u0G8w79BAAE/hX8Bg4OBfzzAgz7BfP3BQT8AwMHCvUKCAED/PD1+vkNDPoLEg8MAwP99QEDCfkQAQsL+P8NCQ/+Cvj8BfsH/AkG+wH2/wv8/fP+/fj/+gIB6vkE9vP9A/j65QYPBgsBCPsM/wn6/gn8BAP4/AASBgj7+vIF+wAD7wHx+voB+AcEChEDChT8DwH9BQIJ+v4IB/gKCQH9/wD+BgH/9fj5+gMGBgsDEgP+/eL5/w4G/QYEBgHuAPkH/vP+/Aj6AgkI/Qj3B/wB/Pfz9/z4/PoDBQgA+QAAAgT39fjjEPjrBgAMAAEK9fX4CvgCBgMFBw4J/gj9BvTwDvjyDvj9DPgJAQcODgQGAPz6AAEP8gT/9wcODv32BAgBBQoDEAD1Awj9AxAR++sC8xcK7gb9A/cDDwIHBfP/AAUH7Oj6/vYG/Qr8/AEBDwEI8u39APwH+v/9DP/7B/z/CwbyB/4QBwX4+wr7DQ3xAAP7+wf9BgkI9P31/AT2AuYO9/sR8AoR/Az3BgwNAQr6AP39Aw/uAgH0AAwK/AEP/BAEAgIGDAL+/P31AA8D9Af1CQf1/Pb/Agn8/gIF+/r4/An5+f/88gYID/wFBv0S+P758wQJDBIBBgEGAgUG/vX7CwH4AhH++f8G9/T7/fkJ+vT+BP/9/g36AvwHCOUJ7gIIAwb+9wv+DQcOCgL6FPL//wr2/eoKCfsB/wH4+Qf3BQT/8QEJCwT7APsJBv3y+/4TBvX7+PL8/AgG/fwHAv8H9PkF+vL3+vwO+wH3+QkB//z7APsDC/wGBwb8Bwb6/AMI+/8FDgcAAP8KAPf2AfYE9QD+BwYDBfIK9woO9Aj5BgsM/QL//Qb/DQL+/wIK8v0HAf8R7/wBBfIM+v77/voCBwj5APn79/8GBgkKDQgCAAwO+ArzAPb7/PwA/gEF/vn7/AYFBfzy/woRDfj3AQAF8QMFCwX+/AkJAgD7C/oAAAMBBxASCfwN9wMGAvv7//4DAv0F+wgC9AT6/g38+v0DDPYADAD4/AAD/vz8BAEG/P0AAQT5B/f//QkI9gEQ+wT4CPT49gHx+woB/A8K/gT9/Q/6+foE7f8LBQL6Cv4BCvj1EwH6Bwn3/gMG/AAE/wUFBA/4CfcBDv0IAv/7BQQAAv8IAg76/QP+/RD+A/kD/Qb/BxL9+u72AQQE/QQCAwYS7wb/AgAB+gUE/vUC/w7+Cgf9EAL9AwQCDwH6BgP7BAX48Prt9+wA+gADA/f4D/38BAMB/gb4/Qv2/fcFAgsB/vwHAgoF/fkFBgb79PEH/fr1CvkG8/7/9v/q8wT+BQb/CP71BPUDDAgBCAEG+gT2BvwQBuwL9f35AfD8BvcDBv3vChAN/v8A/v/6+A71FPz+8PH/+QT9/wL89P4ACu38BfD0/+/u+AH7DgME+Ar/+fIEBgUMBQMAAvUH9QD/BQIL9P4MBwMF/AX+BP35/fv07/z8/PoCAgAFAPPxCQMHDf4M8ff9DQ8FEfr79wYF8AAEAgv36Qz1EvwB+gT6+RD5BfAICgsCC/n/CAoI+/QT/vv98Pn3//37CQv5AgP/7fYA9wP7/e0ABgsH+vj5/wYL/QMG/QENBv4A//72AP4K9Aj4CAEKAwn9+/f2/Aj3/vjqCvbuDQYGBAkP8PUM+gkFCv3+6vkOEPoR9/z/CAn4+AgFAgjnBvcL/PnzAAT+Ef4K8gAJAwIGAgz8CgIF8gIA+QP/BgH+Av76CwkG/PjyBQX+CQz7APb8C+8F/wP8EAb2/gUFAgMLCP0ACvf1APzx/QQEAAH/+/7+Bvzw+/4ICf0J/fQC/Qb5/gf0BQ4LAggEBvP1+w4M8wMA8gj4CfcJ+wMGA+UE8wfx9AABDAADBfoCAPv49AX2AwMJ9foACQDsAQ7u8P0CAQIGB/kD+vUHBu/6Agj6AAn7+Pz3+fz5Bv/1AQP69AYMBgMPBPcABvkIBfT3+vkBBAID+/T4//oU9wH6AP8MBQL4DfEHAAD6AvYKA+vyCxb5BAb5CfwGB/jzAf738AL0BfX/8QD38P72/wsFB/P/BwT9BAID+/MGAAYFCvgEBgb3+wkGDPwI8fsB/fgCBAD5BAsBBQP1//z2CQECAgTxAAoGCxMK8gD1+vr68An1BPkK/AMAB/f//Ab7/v/8/QcCDv8I9gX6AvoLAfv6DPsIAv0CAvsEB/z69PoB/Pz6//D5BQUBAPbz/fUMBwMD/Q74/Qj//AL/+wAADvMDBfwHEe8A/P38BAED+wf0/gz4APz5+/wCBPQADwEBCQH6CvgH+vn8Bfr0AgAA//sGBQT5AwwMBwn2Dfr/Cv8MBvYH/v31+wX89QACDwoECf38AQEAAPwB+fX1DQID9QIG/PcN9QH0+wX8+QDy9A4L/AP8+AQKAvf7AgQBBgEI8xH8Bg4EBwMBAf4O/hcDCf8A9P739f7+C/0GCvoH/uoC/QEE/gT6+fgACfkCBPsHCuv2BQv9DgkNAgYNC/sM+w0B6/nzCPsJAAP9CP8FCf32APQDEAL7BgT9/f4G8v0FAPsF6wEBB/YD9fEGA/4IEvwA/QoA+PwMCAX9/P37///xFv8EBgn9B/73/RAGAgEG8/z9AvjyBvoABwMQEhkO6fb7/QgAEvMCAgQFBf4OBw347P0D/wIEBAf/+w/9CAAJ/wDvA+b+8v38BfkM/v4JBP389gwR9gYEBP8B/AIL9f4ECwfj/gMEAfbs+uUI+Q4E9Arz+wX6+hAEAv0BBQgEAgEG/g8C8/0T/wQGDQkF/wgCAPMF+v369AwP/w8XDgvxA/QFAAwCAA0GBggC/gsDCPP9/gMHCgr9Awb/AQcJCPgA2vwF4f7z/wDw+gT39gX19gLjDAT1CwcL+gL0Dwfx//oP/ff+CQoC+/j19/wACfjcCwEBCw79AfYAEf8JCgMA9xMKDwj0BRIBAwr3Cvn9/QL++gf8+fkB9PsFB/4H8voL5/r7DQf8AQUF/uz+/QAI9fkB/fn/BA/0//78Aw0L9fvxAP/vAfcECPcACAYA+/gBBf0LCe/5CQj6+vr48vMBBgjzAAQKAAf7+QgECuoG/uYH/QsIDvn6/wgP8fgJ/f35DQwDAAf9EQD//v8MBQgGAPkDDvwFCf0BCwf/+vzxAwn5AfwB+wAMAgv49wMC8wT39/gA8QQNF+36BAwGCwHs8+wH+wT1C/b3/gYABgYIAvQK9/X+9/z6A///8wX2+AMABAAJAPsHBAUIEPn08QD59AEFChD9BvkNDAz5+f3///wBEAgICPwQBgMC9vsAB/z++fsUBQL2CQQGBQP3+vEA//n9CwAE+QX8Afz/BQX2/QIG+Qj2CAcK7vr+BAv/9fYB+/4AEgr+/wABBQn9AQcDB/YD/AD69gAB9wMFBQADDPoI8wMGCvv8A/0F+fLxBvQDDvsE+AEJ/w3+Cvb59P38C/wQCP76/ggDDQYG//oNA/fx/BUBDQoG9v4EC//y/P8H+gz9/P8ADwn/Awr59fIBBAX89/n2/w36+v37CPv1A/4KCPkQBQ8I/QkKBAIGCgUN9w0HC/j4Afv9A/8E/P0NBQD7DPz47/oEAgIA//T1AxESAf8A8ggDCQT9AP34AQD3ChQFBvz8/RADAP0E/ggCBfj4DPkC/gf9DQwL//0L/QoC+uz66gQJ9gf7CgIF7/v1EAb69Pn4CwoIAwX/CQD/9AEL+g7+Df4C9AD69/8GA//+FA4BAwMG/wIJA/31+wr5/gT8/gLu/QIJ/wL4+gMVDA8D/fX4Bg8P/Ar1BfL/B/gOBgT3A/YHDvwMCg/1/AEF9RAB9/3///4FDQ3++Qv9AgYH+gHtBwYEAvj8AQr6AQL8AAMK9ggF+wf7AvIHBPcBCf0GBQf6AwH9BAAFCPYFBQUXBQEGBQL0AwH3Avn5Dv4HCf8D+/P/Bv0G+wn/BQwFDgsKBPoBCAsFAf0H/QP/AAD+DvQA9w4J/Af8APv4Bwn7C/vy/Aj3CPsECwQLBAUKCPb/DPr///oABPz+/fv69QER+An+Awj7BAn9+wAC9PcD/f4K/Q33Cu33Cf8RCAYJ+hEH/QQFAPr4Af8M9/4KBQUD+AH/AAIH+APy9wj4CPgFCP8HC/z7CQb6AwMP+/z1APMN+woFBwP3DfsH+gAD/fYN/AQA/wb9+f0EAwwC+Arx+QoKDAz/AvfzC/z6+P0EBAoBEPz1A/f9CP33AvP6/Pj0CP75/gf7+fgMBAUJBQUA/fcI/AoM+/8A/A37/fj/EQPy+PMODAz2+QH0CPsEAAEK+AYFBP0QBQP8+wP89vMI/gn2/vf5AfcFA/37+Qr6Bv38++/9AP/6+/IHEfv79en6BwH/CgH6BAj//gD9Cvb9/vv8CPEH/gwD+/UD9uX19u4HAwj5A/n69ggIB/sI/fP2Av0JBBII+/4CDfYA+/wNBu0G+Ar9BQIHA/wGBAL4DQ4D9QX9BwD7A/r9AwD+AfwA9AEF8gj+Bv0F9u/+CwoJEPsF/gAK9AP7Cf8T/wsE9Pr6AP8BAQMHBfkC+eUD+gcEAgYECwn3BwAMBAr79gcE/woBCAQFCQX1AAEBBQb6+fwJCAvtEfv//f8H7Ab5AgIN9QDw9PX5+wkE+f/wAf0LCPwB/gQC+/z7BPwBAPkHAP/2Avz5AwkIBwAE7usD+/MR+QUE+QvyAQbyAgAHDAsAD/r9+wf2AAn+8AAP+PT76voEBQIACAb//wQDDgD9Bwj8BRoC9AcBAQABAfUJ/wb89ej+Bvz69fb9AvwAAP0F9vwAB+j7A/z2//v8A/UD/A4P9fwJ9/cBAfz/9/8AAv39+wMDAvP+/f4CAQr48gYDAAgL//wD/w74//75/f8L9PQB+fb+A/oKAff1AAX88/3z/f0E/wL4/wL++AL2Av8Q+/r38w8S9A35CgIB8/wACfcP9wcV//MG+gUKAf//9AX49O3/8vL//QoG8wACA/z3+P0GCvP2CQHx8/gBAAD7A/71A/wO/AcG8gf9Bvj6/gH8+/X8BQUGCwj8A/76+vgG+QEMDAH4CPUH8wL+A/L2+f0D8wf6AQIL/P3/AAb/AAP/A/cMAgQDA/4D//f/AgIJ9wP1Aw8P9/cC+wIL+/z6AfgHAAvr//P7AAH38f75D/nt+v8L/fwDBPH1AP4IAAD9BQYP/AgDAgb2BAYFAgUD9/zu9Qj2AQAMDP4L+AAH9/MFAgwKDvT1AQwL//3+9v4J5v4F9f78AQcF+Pr9Bf8CBAkBBwMM9wkEAPoK/gsI+Qj6DggGCgoMBQn1Agj4BfL9+wTuAPkA7Pr+8/73BwoUAfn79gD+BQv89/YAB/P+9vUR9/79DPoJAfj6AwH4Bfv8/fv9Df/9/A8MBgUPBRHyBfgD/AoCAwb/DAYG/wb2DPbw9gH08AD+CPz6CQsABAEJ+QcD/v/9Cu79CxQFA/v1/f30BA0GBwcGEAf3Agb88P7z/P0KDQbx9PYC9Av9A//uB/QC/gMA/fgHAAAN6QEK7QkCC/fxAAjsCPv8B/cO9/YC9ggKC/b6DgAC/w35/wEC7w4ABg4CBQUGD/0BAvYM/QL8AvH3+QsF8/v3Bv0K/AzcCvXz/u/89QUSAQgAAu/4Auj4AAMN+P8EBQIGAewDA/bv/A8SDef2/f8DBfT+/fH5APgECfwH/gYR/BDpAgT3D/j+7/EEGgAG9fwNAA0NAAoECgkQBP8ABv38D+4IB/nxAgEGEPQB9gD7BQD5/QT1Avj++w4GDAD3+v/+EAX3BO8MBeIC/f/5/wcEAAH76QP7+PMG8fX7+P35//8D7wQBB/cE/QYQ/vf8/wsI8//55wAKBg4M/v7sDP/8DfMB9ff9CQfv+QsZ+PgJBPkM+w4FA/r6B/4L/wb7/AgB8PsLAQYGAgAF9An39voBBfsABgEH8wD6BgoH8vj0+fUH/u8C8wAK+Ar+Af/8Av36BQUBBAAH5//+7fMAEPgF+/P6CP4B/RcQCBD3CAwLAfH6+/rw/f8CBAgDA/QCDwH4/wX9CAwHD+8IAQf+DQoBBwsFCPgN+f8CB/sD9AQK8vTu9f33BAb6DQb6+gsG7vn/Af7/Afv3C/8EAQn0+gMA8P38AAP+/wYJDw7+/v39Af71+f8F+wDsBPD59/kN9AYCCQAQAgT/Egf88AMD/A/j+wL7+AIK/v8B9gIC8gULAPX0AvgIAAoA+PoI/P8O/AYHCw34/gACC/X/CwvzDgsK/PP1A/gA+e3/8vf7BALvAf8F9/wO/foHBAEIEAn+8gMBCAT1/v4AAw0FDfkOAwkB+vT8AQv3BvYGB/X7/wD/BPf7Agv4/PkM+Pjm+wMLA/MF9gMIDw73Bvj3+wD9/AL2//gB/ggBERP5AvgDCAgS+v8HFfwOEAT+/fUEAfIT/vr8+wH/AQYH6//y+wH/BfsA/wb1Bgf9/vv/9AUOBgn79/YL/AP3/P4CAAEBBPn8BwDxA/j2BgAOAv4J9wD3D/4K+/IDCgP+BAT2C+sA9wb5BQX/+w8ADfQI+/z5BfcQ//QI+QIG+RAQEesCAwgLAwH4AwIIDAYD+/P4Bwv3ARAJEP72Dv4A/wr2B/EI+wH2/vr9/QIBAQAFAwkA/wT/Cwf5/AT28QILAgz/Bvb3+wULBv/6+gIDAw30Cv34/vkO9P39+PQMAgMH7vUF+A4HA/wAEf/8FAcN/Pr8APrvBwbzAv77AP0DDAMS9A0JBQgLCgYE+wf1EgIQ7/sF/wP1//kGA/cDBAf7BwAHAv4GA/H++QEJ+Qf79AcFAAP//wIMCAHw9/v49/z9BQP5/fr87f8DDAz5BAUECfcHDwAC+AX+/QIH/QwBAgP49PgCCP36Bf4D9v8EAQz79/YN9/oFCPr6BAn+BvT+Bxb1Bv8AAgIM9/cB/vwY/Av1BfsG+wEDBfcDAwUA/fX7BQQKCf/4/f4N/f0C/wsAEPcIAPjx9gMB9Or1/v718fQCAf0A//0E9gMGAwPw7w0HAgYBCA0HAgP+9gL8APkFDur6/gcBAQL79wgC9//9Aw/7AA3+/xAMAwcKCAQD8wH0EPMA+/kGAwQF8vv+AxsK/AICAA309fr+9g7/CAUC8/sKAf4I/Qn3+gID/f3/B/0RBQMFAfjzA/wA6gP54vHw+A8AB/sM8Pz7CwEB/u7qBQcG+/0ADwUAAgMH9f4J+fkF/Pr9CPwH+wkBAfr+AQADEP7xCQvwAQsH9gkUAAn4APED8Pn69v4IAgIC/vP3HQMLDAT7AP/y+QQG/BEMDf8CBwX3A/v9+/v+Av4F6/kE+gIACgcK8gYA8//tBvn49ggFCwQKBQD3+/0NDAH3/AII/AwAFf8K//0I8vnxB/T99w7zBPoE9vkBCvkKAAH7D/wJAfYPDPMMBvEGCgYABP3+8Pv8AQn0CfYFBff9+/UHAwUDBPEI9+/3Bf/z/AUUAPkA+vIGCfj/AQgDAA7zAf3x+P8L/w35+gv9+wIBBPoHAQAJ/wL6CQT/DAMH8AP7AAT07vcJ9PH5A/gC9fkA+fkGCvQD8gD/B/z99AEG+f8L+An19QsA8Az57foCCwAF/xIB8gsEBvkA+gkAA+n0BQL2/AkKAwAMC/oB8v38/AQF6wYA8wH+BgcFBfsA/AcABvgI/PcC/f0F/P0IAAYHBwX/9QkCAgoG/PoEBvT8/fr2CAvt+gUP9fz5AQoJ+ArtA/QG9AT69v7+FAL6AQr5DwH1/PYV//kMB/72Agf7APkM/gP5+gvvBf3w/vv//P0I/fUF+BL1+QT/+AYIDPL4BAD3CAEK+g4BBgUD/QH5+gD3BgYI//v6AAHz/wj8+AAOEgD+AAP3/gP7+/b39wMGBAD/A/cD+xIG+fcAAgABA/gC7/z4Bvz8+AILAQD7AAIMA+z5+wL4BRD48/0G8wYA+v8N/wwICvcLA/X+BgH4BgUDBff6BfYBAwb79wgJ9/8E8/kIDwQLCgL+//sDAvrsCgTt/f4D9fgA/AMJCgAG//gL8Ab1+Qb79fULDAIABwUGBAsA/vv3CQP6/ggHCwr/AQH6//QNDff6+Aj79P75Axf0APUI//QC/AIAAwH77AMCAhD3BPUJBhDv+fkL//sJ+vH49A0YDPkBDAv8DBL4CfQD8goHAw4D/gELDvgB/OsFBeb6/wD78Q0G/wwBBPkMBxX2AP7y+/n57g0REv0K9/sBCvj+B/gTAhECBP0FDvUAAPry+Q0L/fj8AvznEQEHC//78voK/gsH+AkF/wbpAgH9Av8C//sKD/IJAQIT+Q33+fXy/hQPCgEOCgT7FfAI7v/5Af4ADgj4/AcTAv0H+QcF+wf///7rBAcBAv8GBQr+D+QJ/e8J+AvyCgYJCvv67AQK6vv+7QH7BwoJCQ349P/89e4ABRIN7PMH/f4OAgwB+wEC8v8DAwIJBAjyC+oBAgEQ8wUC+xUV8/71BwMH//wACAMEBQEO/gcEB/0J9gv2/wMKDgoQ7/b/9w0H+gf7C/n+Avv9B/UFAf4DBf4LBP8P9vf16gf5CfAJ/gr/BPrrDP73/fvvAvkK/wb8CPT7B/4H+w8IARH39AENAPz9BfvfAwQBDP0DB/IE/vQJ9/zw/wD+DQkDDQTxBvkCBgv4A/gG+QMM/A4M+/EO7/fm/vcGBfn/Cgb7DAX+Avj+AgIECAn//fsVCQEABvoE/RAHCBIE+f7XAhD/AwQI/gUG9vYK+AfxAf0H9QIRB/4G/wsP/wr2GwkF/wUMDgcH7AD28OIKBwIFB/8EBQcJAPb6APL8/v4O8QoQ+/oMCxD6Bwz98AwFAQnwBg78/wz79/EA+/MS+gYH+PILCAvnB/sKEfwIAvsEDhED8A8E/AfxDA4HAwn4DekGAfwEB/YC+vr6+//5/OoD9/77+QMGAAIHBQj+DAoMBwTx+Q0AA/Hn+f/s8wINDvL1+hT2+g4E6wkB+AsE+gr/AgUDAA0SEPwNAfoIBP4AB/MCAP76B/z8APgE8Qz59/v4/wQCDfr0AAQJ+wf+/g4ACREDAgHz/vwJBP4CEQMP8wIDCwYDBv77/wHz/PkK7gz3/gD5//sAAgEKGAQDC//+A9//Bgb2+QMA/vv4EQgFBPv5//oHAgwB/wAIBwQACvsN/QACCQwG9QEL+woJ/fwB/gP8+wUJBgv5/PsCBPLsAuoCAAH//fEA/AcKEPULA/oBCvgR+QUH7QUFBgoQ/QL5+fwAA/gE+/cC+/37BgT7EAz5B/UV/Ab5+f4JAAD6+e8H7vkF/voMFvj2DfoN//r0+/j0+wEABQcF/goECwIO9Qr49A0HBvoA/Q4MBQf/CPIABP0ABQcDCgAG9Pn1APb2+wX6+vb9Af8I8/wGARELBfsC+gf/BP38//3/+f8GCv/37vkI8g/5Avjx7/UKAvUM+fr8AAzzAPf99w/+/vr6Af/6AAn2BwAa9f0T9v36/AEIAOj2Cv0FAwD//P0IDhcGAgL3AAsLCPoA+wMFCgf79PoI8QkG//8NAAAHA+8A+Pr+BAD3+vb9/Q7++/z9EQAJ/P4CBAj4/v/z9/z2+/sGDfUBAv//D/z4+/39+wAABwEE+AcED/4D+gEACwH2+PT6Av8IDfkC+gz1AwYEAAQB+wTy8wAM8wUQC/z/9wANFPwN+AH8/ATzAP/4BAYEBwQD+hDyAP3/AAEECA3+4wPzAP0A+QDz/QYADvsBAQAK+Az3Av8AB/rt7vYH7vTxBwQA9v8G/AQDAAb6+fP5DwL+/Qf0Cv79+gT6Bw8B/f0P8vrz/AwHAQTtBfYI+Ar4AvYFAvz3AAUJBgcP/gr8Cv4H+AMICAIH+fb1AgcCCgz/B/X1C/oEAwkEBwUEBgLn/PwBDAX9+e4MBQMA+BH9+AEB/AT4+fwB9gf7C/3o8OwFCQn2/wL0Av8CBvf8+PkL/gjv9/kL/Pr7Cf79BgkD+wn2APr5/QAECPoMAwwFBfn99vj8C/b/CQr/BwAAAAb9+QL4Afn9CQz9/Pn0A/sL/fsM/fv8B/sGAPj1CAUFEQUK/AQD/gDx9wP/Afn7+gb/AP8MBv0D8QQEAv8E+/HzDgINB/X6/PIQA/oN9PgB9Q/7BPX18A3+8vf9/fkMAAH4D+kF+/ryAPj9BBD7AAAK7P0E/wYG7gUD+gn9BQD89wr3D/8EAgIGBf8J+gfv/Q/6+fwC8/wC9AcHAvX4Cf8P+foG+wcIAAAKCPkA+PP2APr5CAH9CQH3CgUF/RD8+vgC/QwJ9/wC+QEDCQn0/gL1C/XzAQn79Qj1AQcK+woD//X//fjuBwQG+vvzAQb9/xL8C/z4///3DP4I9AwNAAUKAP///wQF6P7//AD38vr9AwgF/hUE/AP88AbzDvQBA/rt/Pv3AP74FP0G+AD2AfYC8/z+AfsO+w/7Df/5/Pn++v37+fr6EvoBEAoF/+fz9fL9AffzARX0Dfb/AAz7B/kA6gPvBPf8BQAPBvMJEf8P8fP/9gnw/fz98wIEDQ8AAwj//A78BPn89gEGC/zzA/36CPoGDfL+Cv0B9Pr78/8HAvgD/An6/gEJBwX5/u0B+Pv/+fz8APj5DgAJA/z3AgoBAwcHD/kD+AEH+gYH+PoH/wP8/P4BDfX+BfkHBA8K7gDs9gYC/QQMCQsH+An3BP/67/j9DfL7CfH89QQE+AD9+wcGDAAA+/T9AAf4BQkI9Qb/7wgD/QD7EAX5DAr39wr0/wAA9wD4BAMHAv/+//QGAPP7B/zs+vkB/AcC/ff/8RDjDAMC+v7/9A7+CAwKAwkCBgL1+/wI/wcG/Qz//wjz/vP99AcJ+wDyDgH8/PoIC/z3+AUCB/gB+PYFAfrt/fkBBwsDCAf9AQT/BAkC9hEHB/4FCg8G/P0GCgINBe75D/3t/QT3CwT5BwwEAf348AAA/f8N9u4GAf7/BwAN9/vwCNwR9/r7BAH6CAcNCwj5CPcJAgQE9AD6/v79+fz/AP0A8+sG+xXz+vsQAe8O+wwDBvz8A/z8CPcF/f7zB+sDAvMHAfsT9AoA/Pj1CAcFBfj1/wMACAj6BQoMDAUEAf75EfIF+Pv7DPUADAkD+wT0CPr2/vYB+/n7Dfr88wcECPMH6gP69vf6BgILEwoO/fn8BgL3Bvb6+vgD+/8DBAX29P7w//8HEwz68PwG9wYEEAQG9/jx/wf7AAT1CAcP7QP88QD2/hTsCvr59/wDCAIB8/cB//4IBxAH/wMH+gj2GPT/APwA9f708PYACgf5DvsN9v4F8gX99PAMCPn7+AEJ/wz4Avf4/voA9woGCAr5Afn7BP0A/fMB+AcD+AUIBAcD/PgF/QMF//MFEP0J+QEHAvr2+PkF+PYNAAAABAP6//b4+u76CwAV//X+8wwACAT36f/47wb4BwcM/fnwAuoW8wEPCf8KAPn0+PT+/wQI/gL2AvcB+gr2+Pz/APzxBQ7+Dv4LAu0LAgQA/PYH9wYHBgzu9fAGDAbwAg4Q+gwBAwwB/fgTCQoP9QMI+gbnEvnw8PcA/v37+Q789g4EA/sA9fMD8wT2/hb+8fYAC+wA/ADyDP/5DAEGAQv7+vwI+A/y+xn4Cf/7A/f++/wH/goG/AYM+P0HBwfsEPr0+eoIBAMK/wUC7xcMAQH8+wX4CwgEBfz18fr0BQf9BwX1BQ0REPv8Cg/9A/8CAQkD8uoN9eHnCwgF8Qn8EPIBDAfv/AADBgIBBPoKC/QB/Q8Q9AL/AAINAQr37/8KAP74Bv/2/vD2FPwD+P/++Af+9voA/Pr+Dv4DDAMCDv8LBPz+8AQK/RYMAAjzDf8IBgkD/fD4A/EBAfTwBggABfb9+gEJCg4EAfr8/Qb97wIL/gn39e8BA/MIBQb0AvoI+/gGA/wG/Qb9+wT5/QX18f8ICQX09vrzAgcBBf7y/vX3+/kI//oA9wIB8gT89Pv48QT37P8I+gYH/wcC//8C/RL8CgXxAfgMCQXxAPf89gYF8woEAPjz9PoLAewC+v/+9wz1BwQN/goDBAr9/Pjw/AD2+g0P6PgJ/v0FCwP/+v4JCfQPBgT9CwgHCPsHC/ECA/4B/fv7B/4J/gEU8voE9PsCCQ0IAQj8+vn17gb7+AD4APkD/Qnz+f0CEwP+BPcBAvMJAPYB/f4GAgcEBfr6/ArvB/cGAO0D8wr5+f4J/f/3/wACB/4HBADyBfv9AfwQ/wAK+Qr6Bhf0Af4HAgD37wgC+gcLCgAFAfgKBQAB8/gIBv7+/gME8wEIAgTy+Qry/vsBBQwB/Q/09gDy/v729/X28wgACvwLDfcP9gL7BwX4BQD89/j38/X1AgQIAAL3Bu0D/QcB/Qv8Dgz9/gQB/v4J/An5DAgJAvYD8PwBBgr9B/v+CQcN9P0D9Af8+fL0CAz/+RD//QP0BAUEBAD+BAUKB/YKEAAEDQkHAP32A/v/Av//9Q8BCAbo//n6Cvvy+fb6+v0G8wgH8QL+D+8DAPwB9+/89fzz/v77Dg73BAANCPsDBfz0/vsJDAsFDOsG+/kACwIFCg3/+wT3AgEACQr4APj+BfvzEPvy9ggM+ff++wH6AwL////+DQv4+P4F/Aj7AAAN+P8RDfn4BP0GBwADCP36A/4L/ukF9QL99gD89wgJ/QHzAgYJBwYJAgEG9PUA9/gDBe39/wQGBvj7/ggEBPv2+/b57QURGPz76Q4H+vn9+vwBBwH2/PwAAfb3Av/0+Q0KAgQKBfr9/vUB/v0LCfgF+QD/+AQIDQLsB/gD/PgN/Pb0/Q0C9wMEBQb8CAj69fUDAwUC9A4H/gcB//gEDgAB7vz//Pz2+wf9AQH7Bvv4Bv4J/QMBF/sAA/v+AAP+BAn5/vb1BfoL/QDx+AT6AQQF/wX4///+9f0LAvkBAPMCCwUN+gXr//f/9AT/+QMC+AIDAPb79AAA+/wK+fn6AAAB9/0FAQP2+vgG+QoDCPgFAfcK9wz3DQLxBgEA8wwCBQD65QP66OwJ++z3A/IH9vIICwH+BAH++fb0+v4VBAj79en8Avv5/gT8/Qb9AwgGCgICAvr/+PrvDgMP+f36AOkFBQL//fQD+fr7AfD7Bff9+AoACwYNAQPz/wT+Ag8F/g/6//kIAf3+EPv9CAUJD/cN/foDCuH6/ez7/fz+A/n7AADxBgPwDAQHAgX/BwgC/wUCAPkF/wUF+vIC+v4EBQUG7fcJ+voG+wcGB/7/+f4M/QcABgDz8PEA/wD8APsA8P4BBP/x/Pr4/f4K/wUM/AIIEQAIAwT8F/fy+AwI/QYGDPYI/PPz/P4Q9O4GAAj6+AoMBP36CAPyBwADAPT57vb8+/4B/vn6CQL5+v0K9wvtBf3uCgruBvgS9wH0/A3+APz5+P/7AfICCP4EAQX79w8DDwH5/Qf1/P/7+PYBB/UG+gr0DfED+Az6/f8J9fUHDgH4AAIACAADA/33AQoE/AUB+gH99fgDDgEO//gNCf8IC+/sDgANBAgCAQH2BwD9/v7/8gUK/P8E+vsF///1/vz6/PINDO0HCP31/wAD/wXyCggFBQIE+/0J7f0EAwn4/fgO/vsA/fUTAwn28fwNAv3tAP4M/wXt9/MHAgQE/AP3B/QABAH7A/cL/fb5CP0G+QABAgX//AgIAwUCBwkF/wgC+vMQDOoE/gEIAQH/DgcMBf79+QIA/gv76v0EC/j+Cv0F+fcH9QQI/vEC+wsFCfILDwELAQYGBg7t+wj++fz/Bf0D9wD1/Ar8//f8AAUH6fUDC/b+//n5Cv4EAgX/CAX+8gQJ/P/+8gv79vkJ+fj3CvH8+AYC+gwGCAL2+f/7DAv79QkQ6fv29voE6vYNAwn/BPkN+wYN+PH7+AEA+wAJAQsJ7g/lAwj99QAL//0M9Qr4+Qb/BvwDCOv19gz3APX/AQv9APoD+vsSA/T4AfQAAgf+/f73APUHAvwMAwMGBAD3Afj//Aj2EfD9/AsD9v8A8wXx/gDz/ggNA/379vwGA/8L/AH7CQn7+gby/gMLC/8J/f4BC/nx/wEAA/v59QYNB/wE+voM/A4EDvsBCAQA+wL4CwwFCQn48//sC/38+gf2CwUB8gUMBAMG9wQA9gP3BAr6BvMLBPvz9hAAAQIECvEA9e0AAu4V+Aj5/Ab2Agf0/PTx+fL1Df0F+wwB//P2/xUBAw///AgG+gL9+v8C/gnzBfYP9fUE+wH79QsE9AMDAgQC/QD2B/78+gP/AgD8/vkG+wL//wMDBAD79BD+CgMAAwUCCQYAAf/8Cf0FCOv+Au0E7gn6AAEC/gIE/fj29f8C9gjz7gb6DP33+v0N9wAA+/z59vkGCPv7AAH9+wICE/8EFf8OCPsACPoG+P3//v4J+QQE+wMB9Pj6BQkBCPsIBg3+/QMSBQQD/wD2//f3AwoB9wQCA+8GAv72BvgEBgX/AwUGC/oGAgYQAv7x9/r19AUA/gX6BfIEFPn3+gD7AP0CAgLqAQwI/Ab7+wDu+/cIBAH8BAQDBPn0+/QE+gcM8P0U9v/9Agf+/gMB/AAL9PgIBQcBAwoE+f78Cgv9/QkQAwwL/AkLAgb8+wgD+vkC/QYD/v4F/A3/8v7/9wsQDvYC7wj9AvnzCQv6BAUF+fj7Af0FCgEIBPwEAfsB/fsAAfkH9+sLBv/8+wkG+//+AQcBDP8R/vn3/+3/+wf/Afj39wX9AgD/+Qn2+fvzAAUG/wH8CPj++AECBgsLAATpBw34BggCAQr6///7+v/w9QH9AAjz+PgDBPPxB/79BxEJ7f32/wIBA///C/gGAgvz/hgE/v0K9wP58wX4/gvyCwQI9wD9+gYF+wIGCQIC+vX+/wYL/gsC9wP9+/gICwUB9v77/vn5B/oEA/X7/gH8Cwf6AfEKAvv9BAAF+xL2+Or0CQMFAgkB9/4CCP4J8/r//vfyCQYC/gQGAPj+AP8G/Qr0AAIC/Pb9+wcBAgwDBvgACgIHBP73BwP4Agz3/P4JAwD6CgfxBAH0BAwCCPv6Df72Av79C/kHC/YJCgYL+gT/Bvn8CvcJC/7zBP379P4JAgYI+hEE/QIABwMBB/74/goEBwQMCAT/+fsCBfwDBf4C/gEF/wAD/PT5/QX6CQgJEAIA8wf/BP0C+gANC/H6CgH1AfX2B/8J+PADAAb9AAv/BfoBFPwJBgEF//8CAgcM/gQOAAIH+PsI+gsCBPzw/wP7B+X59QIE9+n4+Pj9AP73AgLu/vkK/gr3BPz4/fP1EPX0+woCE/z4AQYQCAT9BvD/9AINEAQG7AID8v0CAfsOCwD9APj+/QMC+v7+BAoNCQID/P76+QX+CfwIBfgBAgEM+wQF/wv9AQD//gDwAAj6AQkCDv4AAPYIAwX88PYBBQYI9vv38ff69gP+DvT//vMGBQL5BfgB+PP1/PX+8Q8N/PQGAAsA/QP+AhUB+fr1Afv4DgYLBf34BQX//Avz/wsDAPUTCv8J9//7Afn+/QUJBwAA9fwFBgoF+gMF8QL8/wz5/wUE+vL0Bwj+/goM+vgB/AD9/v38AfoC/gL7+AsR+hP4Cgj3A/oC9QQPBQHwCA4C/vsP/wEBBP8IAgQABwLu/v8PA/kABwAIBwn++AP78/MHDRgC/PwL/P32+QkFBfUAAw3+BhAN7fr6+wIFCAv7Avv2/f3u/vv1DAb/APoB9fb/9wwL+gERBgcAAg4I//r39v/26/z2AQ8K+Pz3CQf4EO8NAvn/+vTyAwj8AAL8A/j47gr77gMB+wf08QP9BQIE+Pn5Agj4+Q8M/AcCAgX4Af0K/gL//f/yAfj7AQYI/gD//ukFBAf4+vPs7/3/AwAA9vX0/PoG+vz6AfwLCwAIDgP/9vv5BPb//f32DQz0AwTuBPoJ/QH28PsJ/QkE/QcA6gPz7/AB8f4B9gYA/uvxCP0K+AIF//UCDQX3/wz5+/r+/wsK9QP59xUB+P72A/n//xIJ+/f/7/71+gsB/wUAAP////H7/wQJBwjuCf7vCP0FAAf+9AgC+P39CBP9ABUP///66O0EDQHy9voODgP8/Oj0//j2AwcDA/vzAg76DPkDAPgHAAv0+gD4+//4+u/6+QUDB/gJ+RIBBPECAvz+BOv1BRL+CAD3Hvz0Bf/8/QL6EAEH9QX7/wH5DwgGAAkB/PoABv7++AoHCvv0Cfb+DAL9//T09wr8/voOBgAAEw/3+fcDBfz/B/76/gwKB/j9BAYLCfkB/vP/9PH+7OsTAQP5//j7FfoFAQP8Agfx/gf2BA4GAQr1Aff7AfX6+wAA+wsIBvL/AQYTDf0HBvz//grv7wzuBAcFCPoH/fn49QD+BhX0/fsA/wb3+/cEBQ8VAfb+9vv4AQ7z/Qv/7gAGBfUF7w4BBPsD+f7xBQEGCQv8BAD6Dfv7+fn7A/r96g0D8Q3w+P0U8fcEAQsAAfoA+fQKDA7xDv4E9wQLC/cB/Pz+EQsAARD7AA/4/foE9gQBDwH9Cuf0CAn09Pj3+Pn+AP3+BgQO/v4B/wDkAgH+BAoC8f0JAvn5CfMHCfv9AQwBBwD5CwQH+f//CPz4AwH++A0BCfQKDgUC9wIM+vPy+w/vBgYG9Qnp+gAIEAUKAAP9AgIH/QL7Cv/+/wb+Dgv3/gII/P77EPb7CgAE/vAEFRb/B/8O5/j9AQQEAP73DP0A6vr/CQ//9fP5+vcK/xL5BwP8CQQAAAkA+gMB/fEAAwL7AfwL+fr+9gD0/hAGCwXxDvP7Af8MCwP1CP/7B//zCP8DAgH4AfIDEhATAvYIAvwLCPX2+QYGAf31AgsB9wr6/gPxEAoH9/0I8wf/+gMSDvcLAgDxD/IA7/z2+u/99P/w8gYOBAT2BwX/+wUJAfgD/QsD/vz7BAIDB/n+/QD69/v8/BD8+/n6CwD+EQj9AvMCBO0GAwv7EAD3+wYF/P7+/Qr+BfcF+QEBDgv6+f738wgCAPv++gH9Bv8FBgcB+wcECfIB/wf/DQL3Af7oBwcGBQkD9wMJ+v7wBvME+QsI+/v5AgsKAP789vwHAw3+8wnvBv8CBv38DPL8+AUD//jxBfb6EQwIAv8ECvr++wUC/PoI8QYHBgAKAvL3AAAR/wT8BwX+/wsI+fT4BwMM/P79BPvwAfrx+PYNDQACBfoC+wD+/QT+9vQDDAMH9fgK/wb6B/b6//z+8PYJ8QgC/fcBAQcECgQQ+wH3CvUIBv/4DwQA+fsI9fIN/fb78/4A/vAB8+8KBPEBAfgJC/YB/v4DBgD0AAj0+/4A/wb4BwwB9QwHCP/8A/YJ//sKAvv+BP0C/vD9BP/5AP8QBwb0/Qvy+wX6AwXz+wcTBgXx+/z+CAD79wT2DQD48wr7Cfz8+f37A/75BQoCAfcMAfb+BwEG+vkG/wkC/BQG9fj5BQAMAAX/+REE//4BBgkB/fkI/AEKBREAAAQEBg0FBfUG/v33BAYHAAb29wUKBgQCCAD/CvgH8foJ9wL5FBD7C/IAAPoHC/MU+/kHAgb99fD8BP34+vkC/PoGAPzuCvL4/w3qAAAH+QH/DPwN8QcG/voBAgcDBgYOCg73Bvb2CvcQ/wcEBwMACf7/BQf6B/P7CAn7BQcLGP8DA/gJBwoEBAv09uwBCPULBvD1EPgH+f8FBAMI8QD3/vz3BfsKDfYI6f0K8//8AhL2BQAGBAX/8PUI9gT4+gj4APj4AfIABQQGBAEA7RD8AAgN+wr1/PP/+vcBCv0J+Q4NBfQE/P/4/gECDQESCwYHCQQC/QYC+fsBEP//+QAQ9vwKBgEFCwL6+f7+8vH7/QUB+f0OAAD8+wYC/gbpAAL2/gP/A/v69/rsEQcHAAj3DvT/Av8NDQMGDvf1/Pr3BPP79QsA7/v89gMK/wDwBgb6/gL3B/8J8QEM/PAA+ff+/wP88f3yAwL7/P0M+wcGBAsBBwMB/Pj/BAcC/gH8Cvb7Dfv8DgUM+Pj3Afn1+Qv+/wj47v/++wYDBwQI/vMN8QTv9wj5+/v6+fgEEAYPB/QDAg4HBgEC9//9BvcKCfUNCQz3EQP4+fz7+Qv5APcLBQENA/v5//wG+gj4+Af3CvX7CAAB8wII8vwB/gwN/PsBEfECAAHw9fQFDAP6AvoG+gn5/AH9/AX69PUABQX1BgXu+gH69grz+AH6/QAJ/AwD/gUH+/v9BP38BgT+/A8DCAX+Bf8LEQ//AP8F/vsH/Br8/fcIAwr8BwABAv3/8gMIAQn69/f++w35CPr8BfgB/fv1BQvz8QoC+O0CDAvyDgAB6gkA+vnz9/oNAAf9+gX5AgD2/foNBfX99QMCAvAE+/UGEPMK/QgAA/sHBwj2//j3BPz+Cf8ABv4B9+8G+Af/8QAK+vsDCvcH+f709wQRHA0DAPoCBvMNBgQL/f/9CA4GCwT1+AX/AP0G/Ar2AO7xDPT/B/H9CPUKAf8F+vYIBwLwCgT5BgP8Awb3Cv3s/ffuAP78/Qfv9/v9BgMF7AX38vAL+fL5BP8ACfkD+PT9//X29fkBBf/0A/4L7wPx8gADAO7+AgwO8/gGBfUAAwUXFxAA+Qf69BIF//r+APwH8wXvDfj9/v3nAAoBBAL9+ff/9f/5/w0C+wQGABMQFQH69Qr/9Qz6Cvr/Dv70D/MGDgUEAwr79AT7+QD4C+7n/gD79/0A9/v9BgAE/PX++g8LBf0P6xD+Dgj/CPUA/Pr/BA32AQD4CAf0APwD/AMIEA318/73A/oBCfwFBQgA6//88vMIFwMA9uwQ/A4F+wgGAQwM+wEAA/QD+wMAEREIAfPu9PsH/vz/9wMNBfb95/wIAPb3Cf0EDPcEC/EH9AIFBRL9Bvn9+P/6APz5/Qfq/AALCQ3wFAIN+PL4+u8B6AQGBgL9BPIE/PAQCP3r//oPCQTzDAEDB+4H9wkD+f0C/AUGBfoFCAoB/wECAxMBBAoEBPj6Dvn/+gUD6gASFgX+7QD5Cv74+vzyDAAHAgvs/v37/AYIAf8B7gsB1QbzAgn9+QUG9/X49f8CC/r+9vYB/BMBAOcM+vsC6PX9AwALBxb+Bg3+/w0E8wv++Pr6AP33+gDw/xAJ/g/18fv5APgLBPcL8w8JDQEXCAgAHRQB+wD/BfD7AgL+A/T2ABAD/v3y/f8J/P3yCO3+C/P//wAQCPD8EQXz8v78APTt/wT2//MH9hP6AQ38BwUQDQD9+AoMCfcP8wr98AXyBgsPAxH9EgD5AgILEAP+/AQBEw0O/QAO+QMJDvUBBejwBPEA8AUM/w37CAAC/AAIBw0CDfz6AQEB9gET/vkN6/n8BPL2/P0FBQf/AvwABvb4CwL9Af4F7QQPC//09AH/9OgEBP4I+RH0CekGEAgP/gYD/AMFBQkA9Q35EPX3CgIIBAz6/AYCBPwQ+woFAAL78/sRFv37Dgrs9/QL8gb27vYB9gD6AP78FgUEAPkA9wb+Df/1BgH8BQv/AQQDDwMFAfwA//4O8wIACPQFCPwNBvMN/AMP//oBCgIH//7+DQn+8/kC+QwEDgEQ8vkJDAsF+wX5+gwJAAL/Cg8H/gEUAgQFCwf6//QEABABAQYACvjwBA4CAAsFC+sN/Ar9/P/66v7+APwHCwcJAAEGBQP0C/cDCPkCBQkN+PoG/vgECfvz/Pb7AwMJAfcC8vcGAwwI/QEBAAID9wUECv4HA/4JCQbu/gD6Bf8E/wbwBwECC/r7+vT1B/cEDwP8/v0OBw/5Bvz8BQL7+QH5DPj3EAAI+OP+CwQDCwoD+AcBBfUD7wr6DPz/+vsAC/7+Bv//BgIJCvj3+vQEAwwABQYOCPT7AwME9/oN/AAIBQr+B/wMCAX5AvgIBv3xBgQE8gX7BfkDCQgF/gULCAkLCgP6CfcD+gYF+QcJBPUJ/vv79QUHCgP7CQQGAQ3/BfgB/QUSAAAD6foGDPoIAw31BfP07wn8DfUN/Pr//woCCQYFBQIABgAG+fME+fv7BwT7+QUL9AH6AfwD9fsF/wr88w4C/AoMBQz/CwsGBQEDBvgF//wA9gYBEPj3DPwRAwP59Q4FCf36Dg77+P78Af4D///zCP/8CfkHAfsGAfwMBvcHAwP6AfP8CgQO/f37/P0A+u/8EfQGBv/wBAUDCAoFEQAA/wMOAQP5+Q78AQH5/gP+DgP/CwYAAgYDA/0DCgzyEAQBCPwICAr59f3+B/v2BAMKCwsB+A309+kCB/0DDfb3Df4I9Pz9FQgB7AX/9Af8CQMRB/MP8gYN/wUJ/wgEAAz5DgT3+/QJ9Aj6/wDu+/348QAT+wgNDfv9/gQOCAYN/fz7/e3y/QgG/PoD9wsG/ff++Qr49Aj9AwoU/gYFAvQSAwgGBP0CCwMH/AgRAwb5AQwHAPT3Av0A/Af7/AEHAAIQCgL3BAQRCQnlC/8EEAP+BAL6+P31EQr4B//6EwYBCvcPBfjv/Qj8Agf8AQHu+f/79gAL9wcH9P39Dg0DCf0A/Qf93/IA/AgI+v33DPgSAvcEC/n8/v0O+w8GEggIBAXsAvv39QcE7/gF/BH7Bgf+EQEI/vT5EAcA+gj+BAD+/wAA/OsA/RQRA+sD9/0E9/4F/vX0+PEPGP77CAMJBwQL+QwH/QAKDu35//0R+vwCBgP59wv3CQH7BPECEPsIAfwBA/rr+gML8wMBAe4JAAn4BfMHA/8D/QcLB/P9CwUL/+IG9u73AQv8/fv7BP0KBhAPAQru++sL8vUD/wn2+vL6+wD/BQIHEP4L6Q/0/gP/+vz/+vz88gIVCAIG+wUMFAIJEAX+/wsA8Qr75Q37CfoMBP35/ukRA/oF7gv/+wH/+PwA+gQFAwoIBPQF9AIHDg335AMA7u//BA4CBQgJ/gz68fH87voHBvn+/v/0+PX8BvwHAPrv8wj2/gH1A/H88PT8CfTn/PsBAv7wB/EBAgjwAQb2//YDDfoEAAQB/AMOAfoJCgH38Qv+/wv0CQTvBf8IE/AE9wAD/gDqDQLzCAkIBgP7BwEHDQkG+fsEEPkDEfvsAvzm9AEXBfkTDg/y/QYE7wH08xIH+gDy9wbp9f3//PoP9/ru/wL0+vT+//8A+v3/+fIEABUBBPkIAfUDAfkO/P4F+wUB+/z09Abt8Qj97w0D+QP4/PHwARQKA/sJBwgE9Q7+D/v4//kTBPYJDf70CvX8C/QKC/gA9PUWAwUH/PIGCPcB/hoF+AILB/b98P3vAPT2FPf/+/j6/Or2//UDDPj++vYAAvHx+ADuAAAD9fz3CAAKCgAE6BAE+AcJ8A0B/v//ABD+AvT8Aw31/wD6DRP1Awf56f8DDBMGBQn4CAsBBwkIDPAA9RQA+QACCwX79ekQ+A0G+wf5AQkPAfPuBgQBBAIACRQN9/T7Cwj1EAAH9QIHBPgB6gsECAEI+fb8DAAB9gMBC+YB+wIDAA/4/Qb2AAEFAwXvE/3+BAj6A/4FAwwM+PoM+gAJF/cL/P/7//v+AwH/AgIF/wrk+QsSAwT69QH/+AD/AwDy9gMIBgoG8AoG+AkJCwX4C/z//f7+8xABCgALCwf07fL5+g0I/Pn9DwP8/vr0/gnw8Pn6AvcH9gANBAoIAwAKCAH5APQG/gL9C/UEB/IF/wIRA/QZ+Pr+8gAC8wvn/QML9vwK+w4K+wIR/O0Q8/8DBdP4DAUC7QL8Bv0BAAz7Av3+Af0ID/v39Ar++wz9Efr9BvoQ//wR/wX5AAcTCgTr5v4IDgjx/gIC/wf0Auv/B/gDBfj79Aj6DwbuCBEJ//4G/Aj9+f39BAMQ7AbqAQAACQcG6hH1/PTvBP37/gD8EfkC/f38+QL3Dgb58fsI+PQC9vkCFQL1AgL8/gQABvQTBQQCCfoGCgYNAAINGgX5+v/2+/0T//8H/fQEAAD8BOv8AAf7/v0IB/3+/gUIBAsL8gMFBPPw/gEJ9/8QDP8K7wcAEe7zCwYO/gL+EPcF9f/+/wz2FwH2/vfxCgkACQX/DQD7+QADB/wCAvIYC/gC+RfzBgIK8/cC8PL29PsJ8Qz1DfD4/P4BAQbxChEcDQD8DAL7Cgf9EQLw7gID9fcJ8PsJEe/zDQQABv79BfcTAfzoCggJ/v/9AQ/s+P0Q/AbyAvEb6vUGAP0FDAcH9wv9BQ4FBgAY8/MI/AYFA/sICgD1+A/1+ggHB/r/+wcMBwn4EPgD/hIB9/v3//33+/QFC/4O+PYGBv/+B/H7DggL+wIA/PsKBfsR/QL2A+z7/Qfs7gMT8AME/v7//wT+/g0A7gcNBv3+8/L///32+v/+AfUI///w7wb0CPv/Af/+FAABEgX3BAT8/wYADP4J9REB+v/7CPsEFP8R+fsACQb+/QMF8QXzCPb98vztAvb7BAUHCPoACf79DvcUAwYLAPIMBwcD9AQC9gL6AQYF6/YJEe34Bfz2DRAODgXy+wkMCPnz+AD7CQH1/woTEvn4Af779wT1Cff7+/cIAg/5/vEQ+QQY/P0CCfcFBPAE+g8CCQj/AQz99wAD/A0I6wcBEQL7/gf1Ev/6+A7zAu79CQL+/wAP+QMN/QMA+gIB/AcC9AQVAf/4/Pf77wkAFP7t+gMIBgD89vQH/wYK/gL3Bwf9Avj6CAD9Bvr5AQoCDwf6Cgb6//wDAfj78gYCDAAK8v73ARP+/P0BDAkDAAkB/fn+Bwr7AfPyCQr7BAfp/QX/AAj7/fIR+P7tC/8R8wQJAgX5/AD/AgsE9Qj6C/kEA/kCBQ32BvP8CgH2CvsEA/D5APr5+QnqBAEKAA//BgT9BAcF/gAD9gX9/wEKBwwPBAkEBQYHC/74BQkF/vgJ+/b5/fz6DfwC//kH+vgI/gsM+wcBB/0A/P0FCgkG9vYD9QkI/fkG+QD28PAUAAwACgX7+wEF/AEGCPbzAQIF/v/3+vkO+fwQAv4GAgMEBAUC9/f88wYCBe8F//oG/v8JAvnzAfULBAL+BQ0CDgIBAAEA9AEEAP0Q+v4ICfwJ/gISAfnoBf0GBQAEBgD8/gXuCAv8/Av8Awn2DgT8DPvuBQYCBAr/AfcJAfjy+Qv5/A3+9P78DQgLAwDz+fEB8fn+9ggK+v31BA4E8/YICPz1Efv4/wH8DPYM8gz4AQT37fYC+QL7/AX+/vULCwAB/uoDBPoDBgEABBPw9BD/B/H/AxABCOv78PsB/fv+BQDz+/z/Efr+EQQZA/gG/wL/9/AKD+36APz59fjz/PbxDQD4FQ7t+v4LE/f9/vz4+gP5/wT89Qv7A/UECQsCBPoIAPoG/v/9C/wM9wr9C+z9+gPy8//79AT/EfL2AggFCQgB9PYADAD9BP8LDvz9Dvn58v77DgMQ7vzu7vgC+gj6+AH29wYG/PsRARb+Cwn5Bfv/AQ4H8P/87/r5+AEKAu37B/kWEf4E9QEQ+v34AvwGAfr4BvwC/AEJ8v33Df/5/xH8+/b7CfkA9AgGAgYE8Pv59fP6D/b8CvwX+PoICvUF/f0B+AP+CQj4/QwA8QMGCvsD/QDxCQL0Aub++wUFAf0E+vfwBQ74ChIBFPoJ/wAO+AH++Qj6/gHz+w0A/g8H++0O/AoN+QQFCAT7/Pf5+/8BC/oF+gcQBQn48AEKB/X++wHv9AMAAPMGBAr0CQgG9wL3/fb6CvcF+gr9+g8F+fwI9gbxCf7/BfoD+wzvBfAA9eoA+/7//gEQ8/b9/fgD8/397/MKAPX9CAYDAAP/A/z7AAPwCPL0/fkJBuQI/AsL+xP5BAr+A/UCBwb88fz7AgEP/wf+DhEEBvcD+QgRBPn7AuzzAg4V6QUJ+uj9EQX2A/35CwL+8QD3//PyDgMM+gP4BP767vUSBAgEAAMC/Qn//wEC/wn7+Pr29gX89wMC+gruBwDz/O/+/wzp+goC/gAGB/cB+gYACREV9PwFBAb8EPwS+PgA+//wBAn+/vwG9gUL7wIL/AAB+hHwBxD+9xMI9vQAC//9CAQJ+gn6EfIFAPcSBA/oBgL47fn8Av8HBwQA4w38AfICAAED/gj8AfwAAA8CDQrvAQv0+AMEAfkG/vMM/wD7+gz4Eur3AvwCDf0IAQf3DPkCBREKAwYC+fj+BRP76gD6//oGCQX49f/19gD8BQMIBP/0EgH8+e30AgEFCQDs9xHrCOj+ERH2Bd//6PsVEf3iEwEbC+PtIPL+BwAC8A/6CAQLA/bwIvvLBw8CGv4WBP3x7gcDAvcIBxgUBxAHFR0HC/z9EAUPABHu3RMF6gIGH/z5/eryAA7qBu3xFQL/+AsQDvwQBvrwCxD59RgSAfX//e3vHAkB6wjt9QsC/e7+CPMI5QIIFAkE5f30AwoSA+sI/gcO6PcZ6/4IEfcOA/T+BBAP+fEXCtgMBwMZ/RUF+vb5CAAFAQn9DgYFDPoMCwwM+vkJDfwDD/bqEhXv+wQe8wIH+v76BPH9+vUK/vz3Awb/BhMQBuYHDgcDCBYF8QT38fIQ//jrB+sDDAf99iHnB8x/HO/d+PNaKBv3yMzbWMv31cxvNvs3yOLRB+vV2Aj+wQQ419Ttb/S0/asFxe4lElQhC+8Z3+zh5wjACsnf6q4N5vrT7QzHI0/I8T4VC6UgPO4E/wLiPrQRLNPM2v/Zx9se4NbxUOmbGwbJEjQg6g05SNT8NSbINhbG4gCl+e3l7AY92hLdwBhbvbzEMJDDzb3aJclLYC25MOjt3O+eIV/XRlWZ8rpE1Cr+Pr/J1+u/fXgPAfraoBrW/dZJMe4TYD7RX8C3SDRHQ9D2Fv4xCN3k6MKUEsIjsPlT+b6FA74AB0ka2Az61RD5NuZwVqfCLVp0Usj4hNr+B+LSACoVcAjYBtshLEYmz+8AYzoeBvO+LURn5uMC8BTlSV9/wD7MtFHpY+NpNjkv1aoeMu05v+gsRtMU8+ItATEgt8P7ZD7Y6AQyQyUVNMtUUltiO9Q+/jGW5RPqQWn7yi71Kc4N1ShOPncIqzJaFQBN/B1LGkSyxgkbJO3eFtjnweSuFL75LfsMPR3q+ezaNe4M0PUc3tYUPBTt1NgoIicU/uEi7Abn5/XnKvPZEjzm3zAE3NQhPuTvEygaHSX4Jw/uN/f2Fu8h1hwDKvMMJO8WA+UJBvEa+O0N1A/4/Pn7+BT5AwAI+QQwL/H78esPH/kC+eTkFxPl4CQTCvAN2+jhDhXgMgf9KRsaANjPBM/8FywZzRTvBiATAiLRI/4C9h7mIPQFBtkU7e4N6QgAA7n8J/cb8wYp5SgAxwcx+isDAu4jBUUaIe7l3wv4Bg4A9t8n7uMjBfzrEgMr/gvtDwoKCgnpByQPChbYCSwV2v/vHA0QHeMGEPDxG8r1HBbh9bD37Qzm6Mbf9v/1DNDa7br6FUdDDvUh0f/9Ytzk79kZ3Rr8yO7T+xTR3vjU6M/P8fXHHf7p3CBFSSEJJwriRPdW3Lo80sDl2+biHPQKDx7kETj6MAcKHe7y5Q8h3PAJJAcI2dr3IwzYzczo3gPZHfAFIiEO4zAvERMkEVwZ2x8JLDPq5NflI/8WKxTvExkLHAD9BBzkHvrxAAMQ4fY3CA8L3hQDAf8rAAYS8PzvIzAICBsF8tAXDP7u9B4MCT8N7gT0yecK6Q36/ggk7PUk/c4wHAwV4Nn6He3u+Tjl79YYI9/lAxAk0QL52R0RGSX3FNUMJgXdBvXN3xwK/P7pAuMcLPEU/Bvg/xYS4i3u6REruhju0/EIFOoBEyLjGAsi49EULdPlCCb29gnhESTgwh8P1xcRJOD+6ToJyu8fAxwd1voOCSD+5fbtFBEBCRH9+ez8G9/17e4KHRwRAx73F+bjDuL7DgD5CvMYEhPw4xwT9RMIOA8DIRP+9wv7JBfp8rUQ1f8b9BP1Ogv95+0cDh7OJwXxFBYQ6xD2CtgfA9cOAhrkyQb82yMc1v4NKOzg5QT+Gg0UCe8FLAr2GCcxAg/vASDtBeL5De4TIfToBR307x4RBBENCv//Gyjx8QDi3/rt6wP6BAAa/ATtJBX+/uHqJw0V6iEG/dQCAv30G+P6297DAhAC7hcIEecS/AsIAg0GD/IeCAP93vglHBURDPAY3xb+CBceAgwK9fUYCPEeCxrqAALsBgr/EyQHDBDuCQzt+BsX8e78CAIK1fX7F/LU5vYSCBP4BeHaAAHP/QYaFCHa8P/w9+cTBhP6KOLj/ev6GCEb6RL8DCQaBPgYD/waKSDoKd4XOtkrZBm/BdQNNiXoEB/IsTAyJPDt8ukaJSv+Adk3GtG6v6wT2yoUHbS5K/b6Cj013QkaCSRQLRMIzgwuEBEMCxsDBd38EfL/De0BAhPcFf4ZEtwHxyMGBfffGAD6MdwFBBjwHNgOFAblBfMiCATx/BIdCBMOAg8CGhEM5xb5GRkWBPMAEAYE8wYT8yHy8vAGHvT0IeskEg3qCfPt9hf8/RPw+/QS3yT0FRzs+QkU9Rj63RDq6vcK/vvoERTmHRgk9v8ODRD9COgXIOAe7REZzgzpGwMKJ/3YJff87xX9CusSIQj8Ghj9AObY/xUb8Prk++Xc3e8CDerw2iQVIgPbBysuAw8EwfUfFrlB9wMZCvkCLrz3KwIvBSEdB+sV5zT39Byw2AoW5OLTJUMf/Qog/M4JRuEpMNrLRAEk/+oCFALxDQYYCRcGARMl6vkY3+39AgsUAvUX//AMEQ/uKicDCScW+g4czR4fHdX+Hu0D7+IY5//rE/Pp3Ob27ggCGgYT0fw2Nwz3/eo+xA/l4O4p8844LhMKGfQ3Bfk37+8DHPTp8OQPCgbi9tcQygsg4CDOChr15t3s+MEukjLqDtccHAQVLwXxE+Dh5CPz9x31Dv4QzRkGHgnyGxYgMRf2DA7k5fgnEuv77/ccBAr9Ceze7QcC2RL3/wIZGhIFFjHvIA/yEf4J+ysQDAYjAQ8g8RkE9gAb+wwbGwPsFfnvCB0FDeMkGA7y5iQHBwXf6/Yq4wD58uz88PElEhUuCyIr9OwE6+YJKOLhGg/y7BTI8SEaEvAD0+QN1PTZCvnxyQccH/DOHvbp/SHv6P73MfEcFh4b9fcgCy39CNoJ8ybrB+IF/wzuBh0V7PTu/xTvFvobHxMI4+f/I+kdA+X1G/Us+/gM7ujy6RYODPD5IPnq597/Jef7Dh0V99zsCwcC+BcNAQkNJeDwBg3aCvML+BAgCwkYCe7/DA4cCRMa7fUe5wP/HOEdA/XyERkgJhjnFvst9Rv0Af8hD+/7KR7+8QoTDfjl++vz/wjaCBb31xkO9C8aEfAH9A/sFO3u5AYSIuP5Ch4D4N4HAxjdAOYSCv729gn2Aw0jFAAEBwLxEvkG8Ef7BAT/ERXP6OMJDtouFMHyIeYQCO0PFhTSDBvpPNy7MDPt/QDUGxcu6eri9OL+JBcL8hz7BL36MSr5F8Iw+uUaB+4ME/AMChUJHwr3IRLxBBgZ9yEKFOgAAwnx8BH/0AUCBwkWINwg5vwDFfnp+QgNAADqGuoI8iIOJObt+gcD2A4OMDjxAybo8PMIzwTV2Oyu7g8y6eEQESAn9h74/wzD9h/bLRkJ3STR5BMbAToOHxIRuR8v/uEg7OkW+QgV4j3/9iLv9//9Bf//5Qfw7fcv++0vvRv19NwZIwYHJRz09AgCMOkF5wcX8f3wGxQAJRzv6/EFLfLZKQYi4fc1DhoID19GdCYnWvvD1A3JMB0Ktq4G0DkNNDboQBRaXkLGyfQsLvgePwUKnQSTXdb3WKsUaMjqEkScCySoskGBSt759B4q7wjf7xM0/+whBt0DDOsoCxMc+h4oJBz5/w8nA+/zFSAE7w4TH+Un4gv6/gD27SXzCfED7Azu4swG+CcS5A0eJ/wE/RXb4hDROugcx60I9wfhFQIW9tn8DAUAEf/08Bz7FdYf9B8o2wcA8+sTFfID8g/cHQfgKQXqCucqLPL/CmGO8yMb5yatBu4EBOE+9vTxBu4lzTUXCAcuCin6UfAV+QrR0Dr6Rd3p+PjG9wnC/u8/ABz08dax9Uz6FRAM9RMa6BLr+fgS8gEL7fT0A/gVEeAADPwH9QLx/vn0FAAL//rXDAcDE+EWBfoAE+r1FPYdH90SH/DtBBb8IuEQKukAH+Ia7RcdBsUED+nq6gTo/fPkF/cEAQoET/IdEPge5PEiBR/sAOna9wgxJNoO1jf76+n68enoIwrnKNfkOgYWHfknG+zxF+gD9PgQAQDu5/4l8Pb5IvIIIvoY5P/z5vHsGN/17eL4EO7x/RsfEQ4IFQfzDQED+ugm9wUn8fYU6dvh9ADx+/fh6Rsb3ez03ycP/x3h+/LdEx0J4AzvBs8N7STl8f3E+wDSHgQrCvTx+x4m2h/r8fIXEgIR5+wVFS4LQusTCRznx8TgQdwU6MTpLv3SWxb4CBHhADYNPenZEx/jH/3cEzL8AAoX1M4k3gUi0yLnL9DfHwPLE+4kBCcXCBAPMTAZEgf+0+j4Lu026crp+BYNFxrgBAQ0Ohju1+Ia+B3lATXq8xbvAt0BSuwaCtAgCS/eChUI2Au+LAEb0voy+PQ0MxDxBBgEAfoHKQc0Jw3yCwwB/gExPC8/wPQ7Huf/7MgY8hgR+9bdFRj6+hn86jMc7SEB6hwL8B3+Q/fhAdXdGQcR2h0ZCM7/3A4yECfa7rgkGdETEMz0/98W2BocCb7w8O3s2dzmJAnwDu4XMiTqRBQyFur+JPX2/irrARsUD+0T8wLsFQbtFvP/E+724OwAIwkA/hn59gEI2ifn9f8D9fgMBgU19BPi7+4a/uIOAA79AiEaCPogAzTr8h4kGRe93gYnDvcwIATbFdwO7NISBuUi7QXuFfbhGibjCinJ9CHoGuMTE/4i7gfnFf7rGfUEDOUGCuvrD/4e/QID+QkAAPQACQAJ9QP1AAAAAAEA/wkA9wH0/gD+/wQAAAYCAAADA/wAEv//+/0E/wAMAf0B/gYKAAEADAUB/d7uEPEmBOr8+gQA+wAa6xwb/vXuCyMGIRPzGf3+8uEk/QL3BQ0cJBQI4SMgFgEKFvkRBAQn/ucFCREJEwQn7ekwGPf7+fIZJhAPARocFEHv6xbyEiDk7s8LzxkiMyom+CELMvHV994RCAUa6+UgKgHV/TPt0fYJExIh/xQMMf4iCgTz7Roy9u7m4tnkG9j8Ger+8ez2KNku+Rrz5Pbg8ffoKvAMAvUDHwYS9SQXDvD+7hnw7xANFvP/JA0UFwoIAe/+6Pbi+wwOCOnx8uMRLCcfKwrNA/cR/wf61R8zGQn+HwYaAwfWywDx+x0R4dXoH+LhABs5+/YGDScAIRvzA+jCCysD9EES4yMAGCfu/QLev9v2GwgNDBclEdf69iUbBCK/AAnbHxztBBW+yCQz6PxHBv/wvTJE9M8I57L78+vg8/0jAxj8Bi4LHfYGDAQL8+zrBQcy+xsE7wARKBgED/AmFzTd3Sf4/AEVGhfq8jHpNQYeEscECu34AgfpE+n49h/y8Oca5iFIKgICDv8YE/AGLBzrAPUBBxzz/yzxL+H4IfsXG+ff5d0dvgr97gQq6d/OOhzQCQIiJyfs9iv1ugfyIxjhLPb5F/8b8yD5JA32+xj/+BkSIwQcEvLo5BbGACv6AQnkGOXpHBYlGRkFNeMNEw4b5M7sGO0SBgodE+b9CfYA/A8gHhAg+Qr25QIRFvz5DwIZ5+T/9goHDAQT+R3nBewX+BkGHRjoHxD8Ihr54xQV+BMMFgbo6+f5/v4GFfwNHA0X1RgWDArx2y8KF93y/e/5IP8W4wP88hzl4v4R+gIMKRrcFQsZ2gUe9fHs8wrR+hsE9tL0EAU8AfH82+0p7RPs9AD28gr3HAX14RoN+hn8EPPwBRnc7wb67OkZ8boF7u//HA8M9fTm3BwZ8gsb8gvuHu/+9QMDDAwQBAQJ4/0I7iTzGfUFAQUc+t0g6i3b39fsKMDaJ/YC2gz88REI5v4wHecV3PwWBxglH/cw0yMb6t0WNPEGECYL6Rgc1vIVJ+77/vT1393z4gEHLQD5GsbKC/3J6fvz5Q8RCSbqPwIM6A0MDuznGfbe/dn1JDEt+PME7hwDAzj38d/P7wb15vj2Bvz9BSAG4wLn8uojENoT9APlG/nkDOsgCRgdBO4UD+ILIwgI/+8OIBkbBAbw+fQH7+Pe8gYcF/4FIuTwCQj99BABLQ0i1eDm/vwN9RD9y+UqL+ImL9r3M/r89gMxIR7qKAjwGNUCCRgQ4PEj0P0Z9f8GK/EYIhohDuXv8iTz9vsE7Pj9JfP8/v8Q8OoOIigIA94WKgb9+zv97jXvwyUL7SMQ5vIF8Ab3ARDmBeIO+PUf7/j04gcZHOgIFBrtNw4qDhIoDCr64akX3zHc++HN1vf8DwVr2PkALzcA7w/4MdcEBzMh2w8St0rl2CTULDGy+OQE1NIuBMQEkQch5w/p5g8XB+/5/+rqEewmEg70BQ7/9vUoIBv02uP61ib8BdkNBfvm/ygK+w3qDAvg6OgVDAX97AwPFfMZGSAXMjUF+PA6BQIX3uYiFuYh8eoPDR8wDuTL3vzaCPE4JPvqPhQGzg4pySTb/EMOuPIjOyyl/Cz2BBz7LfcuLRskHi/82O8H5gkE6RcK0vvS/QMEGNXVDhr85f4Q5QEb8Tr/Fgjc/PDa3e/x6dYE0STv6hfAGuzm+gz/HfAe0R4a893jCwUT7DIMIevzvv8qBAvu+hMd6PkcE/Hc0uMb9/3x5fRNB/YFD0MOAOEn/BX89xYiDbz1Ks3Z3R8AFVgM8A8IE/MOExf2Au7/6TLyBQgR9hb56hcG5gwRE/0jD/nm2xUi++sV4eX2/xgVAj4t4PnoBwnz8OQMCOIR+O0nCg0eFf/46hgN8wwNDBjyE+v8BOwSEQ0T5yMWG/MkDhv77e/pDwztAiX88fYMDO8iAgULHO4C0RgkIPju6gfr/vXy5u/n/fTlMSkb9PvYEk0N6gHyEEXKHwvUOuMkEwwLswcvDR7V+P4ZKAdHHO/CMg8h7yM90+nxwz47KBBQyxTo0Bvhrf/4G+IYAyTlMgkH8/cH5Rv1Ev8LIOvfBf/9JQv8FeYrBPziDADt8/jy5RQD/P3/Bt4C8f/3DRIfGwblIBEc+v4kEzMaCPH9EAIf7BAdFQAL/vP9JP35AeMU9hDpGAUB8TEW/uoM8uYd5/sU6/gT5g0T1g716yUAEPUH6QMMGw/o/AQYG+vvAh8Q6QT+GfkK/hjlBAX1HPvt2u8RKxz1DtMGEh8C3+Hu7gwDABEd5N4fEBvs6hry9fH4JCHf9cb76PETEfgL6wcOFhwMCO0K/h4oFPkU7QEk/CPr+wD+/Qvz7vbi+fXuDvAt1RkGG/oACyDcDvoE5A4K7OcR9fYZ7eYIF8n1V+LeCerNKzC1FvMwMDoRGi3t7vC62e/lTBjs/loHBePt/ss/6h40RNbcG/rf/QAY3b8MITcSDigMJioS/PUH8u3tARsFBBwYBQ4H/RgVIgP06gImBwoS/d/2/xf1+xUfBQYWFwob/SH27gfnBw4FBxkP8f8h+AL1Hwbo5hQY/QQD+hIOAeUTI/Ly/dsAMAcZGcwI7uPoFeLV/fXv+Qft/BMLAOz+9O4G9wUq7iUE/yb/ywwHKRMGHwEJDxHy5DMW/Q4bI/YEv94hJeEX5fYdCxceLgcMNQI2FBkTCAoRG+fzHgsxAeT8FATO8wHZCO8fCu3lAgIVFBESwQgqF/b1JAYRMxvjkPj7DPEsvTsVswsAOazu5KkkFVoQHM4eCij0IM4PAaYYORD99AhY2f43A/YMONszQxTgChJlABrO9+AY7OsXAPIcFfjuA+z4DP4E+uruAePlBQfwCyAE/QHyHR7H6hAX9fn69wURGQL8Dfr5GR4SERf1BN8Q++vsJwMO3uf1GB8TKvb/Gw7e/ggiDePvFCoxFf0qCecA9yEi6iXzARDnBcH3GBoU2xb1CPkDIwUt7hMYCPn6Fgf4790dHRPtEPT5Dx8UDPMK7B0L8SoIFtvsDQ/68gUK7P8Z5xIQ+xcX5PfZ/xYaJfwj/v3m9BLg+Rck6w7s5Sf60/EiKQL++doQDQ0I8isY9CsL/fHuGgYYEN4Q9fsP5u8bAyUU6uEB4yAJFQkW4vzUBuwI8wr4FesT8BIjG/cO+/nYCQhFDsMwE0H66xxBCgvLOOsOvtkiMOcT8iwU7gQB9jboECr1/DPuBNT7LUD9BAvuBggJ+szv6g0PNtzg8ujy5ULf/+DLxybm6QAh3BVBLxk8NQQIEgY4Ke/94P8JUfHeABz69ujLDxklATLQBhrrDeQIFCQaEN0i8vsX+e8qBPQCCQ33DCjzDP4X8hTa8PEB6w4M7yUOIgX099zu8N3tCfnsIx3/NgL75uUGLPDn+/H3D/YlCR0FFhP+Bv789NXb2vDxFM/2ANgENhPmPOIJEhjv9y/t89LRu+bWQQoNFDz41LhKEQoICP3zG+vdBdH72uIY8wnxT/679jTJJUbqNc0EEO0oEAYV7tAf++AlqO/K4fztGQfhLd0FGfYUAQND4xcNsy8j/+XI+eIiH/4/43gnEbDfORAXNvXyIggJAv34CBXgHwEAIBbTBjjtB+vVE/AQyBgK/dr0QQoEAfoO2t0M5+gp8BL1Fv8qABYFCMoW9/IL8Ary7hkT5BX7AzUW4QEY9+4UJfTQ9PklAfb/G+kL7h8VEtfs5wEPCgUw7Mw2FvvkBOkh7fIBAvDOxAYTKgPsAgTrAwjrDAkG5zgfK+PxBQgU+Bfh5CMm2ewJ7jUrGQIV5c/E9BwI7xv49hkd6e0L8toRAfrkEQnd9CEiBQv2I+gyIics3OoFJgoJ6QbqDhMq6yIa98Xd1SsYK+ktyb7hAEyu8NS0+jE6CEr/9y4ivh0KGjbUBC8WBdILINBNFtzc8xkJHzQt/+82LCQW8xgPw/Lt8+/2GhsVBdX9CwEC6PTn+un+KvT01eP6Febz2v/w9tzzIxDx7eb2B9gWCuEBBxr0A+/e7Q0e5RvTCu797AobGQgPFA8S9vf4GfL+CA4f5Pwf/AEI8AQKBxTx6OwBGx0OBBwA4hkdHhX+7gD2EgjlIxwLHe8BDuwFGALe5ggO6gz06PEM1Rb3AhNA7svXARHtBu32JBkp+Tr1GvH46fXaIRvZ0Dsg8sjwOau6C/TnFuoCRxIMEuQi2RAC7vwDEhYECPYu6O8F5fgfHO4P2ukc4/IEHi7EIOgDFR7gIfH85PcZ/gc5JO33+yThIhXfBNEQDfH8It/z8+vL9CHu7gr3BhDm/Rn6xBH0LwwSD/wEIAEKIwPRvlPg/ujsGeTvGvYGKPczEMLs6PcaNwTl/CUjKtQU7e36Dd0vA/4ABQEBAQAD8fcADgH9/P0A/wADAQAH+wAC+gIA9wAFAAj6EAD8/AD8AgUAAP8C+gEABAAJ8vYJ//4CCPgAAAUBBOoQCxw63OfDHuLJ5R/5IgTt7hseigAx5QHyGQAB9A/p3vgMuhMa7wMM3B7iEiD8MAnVJAwn+yMnDv7sARjd3xwX/wv3+QgJ9uz/+BESCgTt5/cg8g3+6iEB7SbgECIP/vkJGPP1BBLiKiP1DQMB6Ofz5w/mF/cOD/P34P/X/B4NGRrbAAMGCyYRE/gr/voI6vYD+/cJ2RICDxP7DBcr6isT6tEAxycVRhQc4uz7GPvY+wgdGPQRCPb4/i4pCTsjCQ/09RXmAxj/ExLu9PDm/Of6GfDbAQP7GSQCCuv3+gnx7RcWBBYIDPfrAx0XEfb2Gg7yA/MbFQsJCRj5DvUMFuQdAP8JEfXxDvAE9vkTBPf1ECIHFuohESYO6AbdBPLWJg4b4QXtFvUJHyQPI+4KAg3sCRMM9xcW9AgTIB3+Hg7eC+cr9ODzLdoV2xIO47r7+bPmC+/I4BXgJRsj8Oj1HPP7EdXvHNXsCCoSHPYdE9YvCQvq0wwaCgwY6QYP+gz/KP/0JewWGSkP/wEVDP0e+wQBCxnjH/ch9AEBCh7w4uwC9+32KR8FH+gYEgbyGvsVCSL78Mrq5uH6CgLs/9n4FQAHAwXk8RcACB0Z5QMUB/fv/vof3uwFFAPw7RUjGuQE8AwIFwvq/SopAOwEDxsQFusXCPjwHOsNBfzg8N8H6SEHIh/tDxoSGSD7FRQBAQIL/PkVIQ34+hoYEg79DhwIJPX17er3HC/0D/37DO0K/RHaCe0UEfgdAuoBDhv8Ge8aEiPtGx3y6QAnHAYJ/NcY+d74GAHx7u8GGwcVIwcP9fEi9+j8FBr57vM0GAIE6/j3Ig3dDe789uTmF+P59/zyCNrw5LLudAfmPx8oxSzNGzDu4BA44jHUD/rVBbkfI/s6Bd4J+04zX/kn2+v+yNP1CA35+dPw2R/2w9ch7BIP7+z67RH7/BQRDfIAJAsWAAIFFAHxCxQjDNssGPTj5ADnEygU8dgfAusCFQ4pAQ75BS3q/gv/1O4ODOUeERsPDw8KxhMW4t7w/BkR7+AqIenfEgr95f76FN4j4hb5JB4dJyv47wf83yINGbMO5xjy7gfZGOv0Le8DIu327ff/C/IaFiP+6PoJ8goABPAV/R8SExXu+hcTHP8GJxwZ/wL4AiHb/hYV4gzm4PLxHBX6IPb3AvQfEggH4Q/98BMjGAYCKST//Mv+EBsS7LPwJfL44vXZIuvfGNPuu+f59+zM6P0BRBAI/bQ6+N3uKMkC/S0F9xgWDjyR29odA+9CQRUnIuJdGcQm+ez8LwGT8hQJ0iDXV+TTG91B/R4uzxAhIU9Yzwb5Dhrv583yykz74Pz0DUTvKBznEv9i6VYT4+UoCyPVAhQWIRzuF+4S7B0A9gIV8fkbC+sWBeMnGBP1//YNBfvuFw31JOInE93bFt369eMFDc7lBSAIE9wh7+v1Cf0S3v7uHwsi+xsP+hoRF+8RBu7/CREJC9f45wjfFAoKBfjnGxH2Gf8Y8ggD0ivvHBUeIPEO/BPt1fYW9PPs6usG7tQDGxDfGxYL7CoRLhv0BQsZ4w0WIhzzDQ8f8vv77BPq/PrlABTtJQPZI+7u/fItHRMZ8xAM2/AcChT18vgK8gzbFAALE/Ln3QosBAYOARgWExDq8RTz4u8NCekPFPYB+vzFBBgjuxrl6g4K7DDrLg/r9/AZEOL1BfUp3u8X/fMFIePpGuofIQb+ARwA9hon4xL8++sHEQ7zE9cIHRv8EeMQChr09gMQGPT3/SIr+fcfCdz6GRoSCurv9Pb7HOci3h7/AQER7hX6+Q/k/QQkxyAG6AEZCubo1wrtHxcq6/IQ3/X0CuUFAgYY8vPr+fv43h0nHhTb+iEq3xMe8e4O5QkVCPUTFO7/C+kk3Q4R3+cV9eXo5A0pyO/gIeD8EOoSDP4y2fMg8uoLGPcL5OgQJewE5hUI9OnuHvsfCurx7e/16CQu2RT9xe856Mby7CYBGPshPNbz/lH1GDjb9ggvGh3v1/I06v/J/AsECg7x8sUPQiseJCkK1zTr+UAm8Q37FPLxI//wCi0QAQcE9QAK4BQT9BoH5gsOCxjfI+7z+vrcFsQL7QgvISUeFxEN8Rn/6AITHvXgBv0V5+kaDPT+7P4PJfvyCuwb/fAf3gH6Fc8h9dwBAhbo9usQCPD7BtkA+BcK4RAZ6/8QAfn89dcKEfLqHwEH6f4VDwYEH+7qCtUZIPkM9fsUBuoMGPv27gr/7/kS8Ozz9OwZCx4XFvsJGxMLGgwP+wMFEuwU5vr/HBQd/gHjCS396g/3Ff36BgEZ7wwEHvgd8R///P4K+/YL4A4JGAMK+PUBGQYNIfL1EPb9KcIX7Qz2ExgIADvzFyLr2tsTHfvqMfX4I+0U+AMc+SEl5D8d2UIb3uMnGOLeBRIjEucSwcT5++4GGBgOACgr3vsm1xL5EOvt8xsaEN8E8wAELhkJEOoMMO/2Hv8G2eX/9vcAAPsEAv8AAvwFCAD/CQMA/wD8AAD8/P3+/AUA/gAH/gAHAvv9BPvx/gMC////9wD/CgD+//wGA/cB//8E/vrqAwbkAttS7X8RsjUwysq4Nfzi+e/2UP2wclRLPLf4KFIQYFTTSlcoN1EnxlAo53cguWIuBtAKwEn0YTdfMVmvHf4K3Pav3woN4AgWJRviIKjL/AbUBhza4CUI4xkb9AIh8Sb43B3uExcLzsnv8/8G++0gJd7D1QQa4dwM8xvhGxsf9wEKEgzk7Cvo7+35KBQX7QroIt0XFiQh9/Ts6AwJCwnD9/TXGi3o1QncxB4qGOAX7BzjKAAf99QTGvkg9CEZ6/wW5xXzJ94buO8a9PkJFw8tHhwHuS0cHwDjyQWWxwQY4gkA5/bgARMTJuseIOfzA+rmxNMbzwP33CgkGuv3Lc4OLfIZ8eIOzvba7PH8GOckEBHZJOkm7+wP8iHd3O7eyuP9IwkB5NTrJREI/Rwg2Q7p/jIXHSENJ/TjBevX8e0dFCETzdgH5vT09hMI4AXVHCTcARD177DbGhz34+YDydbWBcoA8s4k+wwb+iMA6eX9/9TVyusFKOLXGBb8FvHyJt/b+yAmHt4E3uzfDST517bKFCX208DNwdbrA/McPQ3QtSH8H9kyFNwA+tUT/tXc1MgEJAUF8BoLCfMf0R3z2NAjB/IAyCDIH/z4GRTsAAvg+QsqFQrdK//h59gTy+sY/hUL+uP58QALzwH13v8SIbzs9rwv+RUE3A8CF/kBF8khO+wLEK7uyvqzxrzs0yLBB+fb5vz1Ks0d6AYX8B8esLry+c3u2g4UDjbmCB3jCBLrHQAvAwHy7PTb3eTm6NYiAyia0PbjGPm/5hzwGpkD8BPkF+AbHvUf1rTSDBD8A9v17vThFfHzAekX/+3/2B4a0BEhGd7v4+EJxBYiGCIC+hcX6gvcqhzUy+3Vu4E4zhwI0PXD9RYcIRb4/gAA3AQj+9MXAaHWEdYbEOfvGCf01Bv99wzk/CoU6RK70gUTCPDPDBrULA7vACH7GArw/uX09SUDsc5FqsPWF/zAFvP++B8QEvIF2dkGEALR0sieEQwfBCIWDCzUDuThEQSxzg4b2PYl2tf4KeEr98wZ8hgAGdsd7uf8FfEMDrsQGO4NAOEf6uLdDubW1wjVJMjMBg8PDgnzENTa4vIdKsgOGPolvDUN0OQQKrsNAxoaBS/s5Sgp9/nYxSP/7iMl1hDcDhbf79350g3Z6s0C4xnxDfocAhK67g0nAP3v0eQZDvDQB7ruGi4a/OX3FegT9f7uHe375Mf/NgW598QI2eYiKjXP4N4OrffL4ejcERoNGvsWChQYH/MS2OUL4scdHPuz5+ruFej+GNLh6uzM+hgP/xQOCtnjyBUg/+Tb7CLv+twZIxAO1xTn+h/ECPQa5/Lo/Qj0MeHRGBkaBfrEwsgb9vDpEtAZ0hzwBxck3/gO9B/kHPodMt0Lz/6+CNXw1zK1hN/HHB3dvenw2/jZEvv9HxgGLLMHAM8RLvsIu/IG6tjQE0Hz8OJE0PA+AS4RgU0Urss="};
const GLYPH_CLASSES=['0','1','2','3','4','5','6','7','8','9','-','.','e','x','+','?'];
const GN=16;
function inkRect(x0,y0,x1,y1){
  x0=Math.max(0,Math.floor(x0)); y0=Math.max(0,Math.floor(y0)); x1=Math.min(S.W-1,Math.ceil(x1)); y1=Math.min(S.H-1,Math.ceil(y1));
  const w=x1-x0+1,h=y1-y0+1; if(w<4||h<4) return null;
  const n=w*h, L=new Uint8Array(n), hist=new Uint32Array(256);
  for(let y=0;y<h;y++){ const o=(y+y0)*S.W+x0; for(let x=0;x<w;x++){ const v=S.lum[o+x]; L[y*w+x]=v; hist[v]++; } }
  let c=0,bg=255,dk=0; for(let k=0;k<256;k++){ c+=hist[k]; if(c>=n*0.5){bg=k;break;} }
  c=0; for(let k=0;k<256;k++){ c+=hist[k]; if(c>=Math.max(1,n*0.004)){dk=k;break;} }
  const span=Math.max(50,bg-dk), T=bg-Math.max(28,0.33*span), T2=bg-Math.max(16,0.16*span);
  const ink=new Float32Array(n), bits=new Uint8Array(n), weak=new Uint8Array(n);
  for(let k=0;k<n;k++){ const d=(bg-L[k])/span; ink[k]=d<0?0:d>1?1:d; if(L[k]<T) bits[k]=1; else if(L[k]<T2) weak[k]=1; }
  if(S.scan&&S.scan.paper){ const r=Math.max(2,Math.round(2.2*(S.scale||1))), mn=new Uint8Array(n), t=new Uint8Array(n);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){ let m=255; for(let a=Math.max(0,x-r);a<=Math.min(w-1,x+r);a++) if(L[y*w+a]<m) m=L[y*w+a]; t[y*w+x]=m; }
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){ let m=255; for(let a=Math.max(0,y-r);a<=Math.min(h-1,y+r);a++) if(t[a*w+x]<m) m=t[a*w+x]; mn[y*w+x]=m; }
    for(let k=0;k<n;k++) if(bits[k]&&bg-L[k]<0.55*(bg-mn[k])) bits[k]=0; }
  // faint blobs (a decimal point drawn at low resolution) that contain no strong pixel join the mask
  const seen=new Uint8Array(n), st=[];
  for(let i=0;i<n;i++){ if(!weak[i]||seen[i]) continue; const px=[]; let strong=false; st.push(i); seen[i]=1;
    while(st.length){ const p=st.pop(); px.push(p); const y=(p/w)|0,x=p-y*w;
      for(let dy=-1;dy<=1;dy++){ const yy=y+dy; if(yy<0||yy>=h) continue; for(let dx=-1;dx<=1;dx++){ const xx=x+dx; if(xx<0||xx>=w) continue; const q=yy*w+xx; if(bits[q]) strong=true; else if(weak[q]&&!seen[q]){seen[q]=1;st.push(q);} } } }
    if(!strong&&px.length>=2) for(const p of px) bits[p]=1; }
  return {x0,y0,w,h,ink,bits,bg,dk};
}
function ccRect(R){
  const {w,h,bits}=R, lab=new Int32Array(w*h).fill(-1), comps=[], st=[];
  for(let i=0;i<w*h;i++){ if(!bits[i]||lab[i]>=0) continue; const id=comps.length; let x0=1e9,x1=-1,y0=1e9,y1=-1,n=0; st.push(i); lab[i]=id;
    while(st.length){ const p=st.pop(); n++; const y=(p/w)|0,x=p-y*w; if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y;
      for(let dy=-1;dy<=1;dy++){ const yy=y+dy; if(yy<0||yy>=h) continue; for(let dx=-1;dx<=1;dx++){ const xx=x+dx; if(xx<0||xx>=w) continue; const q=yy*w+xx; if(bits[q]&&lab[q]<0){lab[q]=id;st.push(q);} } } }
    comps.push({id,x0,x1,y0,y1,n,w:x1-x0+1,h:y1-y0+1}); }
  return {comps,lab};
}
function glyphFeat(R,lab,g,H0,top,base){
  // 16x16 area-sampled ink image of the glyph (aspect preserved, centred) + 4 geometry features
  const f=new Float32Array(GN*GN+4), s=Math.max(g.w,g.h)/GN, ox=(GN-g.w/s)/2, oy=(GN-g.h/s)/2;
  for(let yy=g.y0;yy<=g.y1;yy++) for(let xx=g.x0;xx<=g.x1;xx++){ const k=yy*R.w+xx, l=lab[k]; if(l>=0&&l!==g.id) continue; const v=R.ink[k]; if(!v) continue;
    const tx0=ox+(xx-g.x0)/s, ty0=oy+(yy-g.y0)/s, tx1=tx0+1/s, ty1=ty0+1/s;
    for(let ty=Math.max(0,Math.floor(ty0));ty<Math.min(GN,Math.ceil(ty1));ty++){ const ay=Math.min(ty+1,ty1)-Math.max(ty,ty0); if(ay<=0) continue;
      for(let tx=Math.max(0,Math.floor(tx0));tx<Math.min(GN,Math.ceil(tx1));tx++){ const ax=Math.min(tx+1,tx1)-Math.max(tx,tx0); if(ax>0) f[ty*GN+tx]+=v*ax*ay; } } }
  let mx=0; for(let k=0;k<GN*GN;k++) if(f[k]>mx) mx=f[k]; if(mx>0) for(let k=0;k<GN*GN;k++) f[k]/=mx;
  f[GN*GN]=g.w/H0; f[GN*GN+1]=g.h/H0; f[GN*GN+2]=(g.y0-top)/H0; f[GN*GN+3]=(g.y1-base)/H0;
  return f;
}
function splitWords(R,comps){
  // union-find: glyphs overlapping vertically and close horizontally form a word
  const cs=comps.slice().sort((a,b)=>a.x0-b.x0), par=cs.map((_,i)=>i), find=i=>par[i]===i?i:(par[i]=find(par[i]));
  for(let i=0;i<cs.length;i++) for(let j=i+1;j<cs.length;j++){ const a=cs[i],b=cs[j], H=Math.max(a.h,b.h);
    if(b.x0-a.x1-1>1.6*H) break;
    let gap=b.x0-a.x1-1; for(let k=0;k<j;k++){ if(find(k)===find(i)) gap=Math.min(gap,b.x0-cs[k].x1-1); }
    const ov=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)+1;
    if(ov>=0.25*Math.min(a.h,b.h) && gap<=0.75*H) par[find(j)]=find(i); }
  const m=new Map(); cs.forEach((c,i)=>{ const r=find(i); if(!m.has(r)) m.set(r,[]); m.get(r).push(c); });
  return [...m.values()];
}
function wordGlyphs(R,lab,cs){
  // roles: main-line glyphs, decimal points, minus signs, superscript (exponent) glyphs
  cs=cs.slice().sort((a,b)=>a.x0-b.x0);
  const maxH=Math.max(...cs.map(c=>c.h)); const tall=cs.filter(c=>c.h>=0.6*maxH);
  const base=Math.max(...tall.map(c=>c.y1));
  const mainTall=tall.filter(c=>c.y1>=base-0.3*maxH); const H0=median(mainTall.map(c=>c.h))||maxH; const top=base-H0+1;
  const out=[];
  const firstMain=Math.min(...mainTall.map(c=>c.x0));
  for(const c of cs){ const cy=(c.y0+c.y1)/2; let role='main', kind='glyph';
    const flat=c.h<=0.38*H0 && c.w>=1.25*c.h && c.w<=1.2*H0;
    if(flat && cy>base-0.8*H0 && cy<base-0.12*H0 && c.x1<firstMain+0.3*H0) kind='minus';            // leading minus
    else if(c.h<=0.42*H0 && c.w<=0.5*H0 && c.y1>=base-0.22*H0 && c.w<=2.4*c.h) kind='dot';
    else if(c.y1<base-0.3*H0 && c.h<0.9*H0 && c.x0>firstMain){ role='sup'; if(flat) kind='minus'; }   // exponent
    else if(flat && cy>base-0.8*H0 && cy<base-0.12*H0) kind='minus';                                   // e-notation minus
    out.push({...c,role,kind}); }
  // split merged main glyphs (touching digits at low resolution): digits have equal advance widths
  const wide=out.filter(g=>g.role==='main'&&g.kind==='glyph'&&g.h>=0.6*H0);
  const normal=wide.filter(g=>g.w/g.h>=0.38&&g.w/g.h<=0.9).map(g=>g.w); const Dw=normal.length?median(normal):0.62*H0;
  const res=[];
  for(const g of out){
    if(g.role==='main'&&g.kind==='glyph'&&g.w>1.45*Dw&&g.w>0.95*H0){ const k=Math.min(6,Math.round(g.w/Dw)); if(k>=2){
      const col=new Float32Array(g.w); for(let y=g.y0;y<=g.y1;y++) for(let x=g.x0;x<=g.x1;x++){ const q=y*R.w+x; if(lab[q]===g.id) col[x-g.x0]+=R.ink[q]; }
      let cuts=[0]; for(let i=1;i<k;i++){ const c0=Math.round(i*g.w/k); let best=c0,bv=1e9; for(let d=-Math.round(0.25*g.w/k);d<=Math.round(0.25*g.w/k);d++){ const cc=c0+d; if(cc<=cuts[cuts.length-1]||cc>=g.w) continue; if(col[cc]<bv){bv=col[cc];best=cc;} } cuts.push(best); } cuts.push(g.w);
      for(let i=0;i<k;i++){ let x0=g.x0+cuts[i], x1=g.x0+cuts[i+1]-1, y0=1e9, y1=-1; for(let y=g.y0;y<=g.y1;y++) for(let x=x0;x<=x1;x++) if(lab[y*R.w+x]===g.id){ if(y<y0)y0=y; if(y>y1)y1=y; }
        if(y1>=y0) res.push({...g,x0,x1,y0,y1,w:x1-x0+1,h:y1-y0+1,split:true}); }
      continue; } }
    res.push(g); }
  const supH=median(res.filter(g=>g.role==='sup'&&g.kind==='glyph').map(g=>g.h))||0.7*H0;
  const supBase=Math.max(-1,...res.filter(g=>g.role==='sup'&&g.kind==='glyph').map(g=>g.y1));
  for(const g of res){ g.feat= g.role==='sup' ? glyphFeat(R,lab,g,supH,supBase-supH+1,supBase) : glyphFeat(R,lab,g,H0,top,base);
    if(g.kind==='glyph'&&g.h>=6&&g.w>=3&&g.feat){ const k=Math.max(1,Math.round(0.13*g.h)), w=new Float32Array(g.w), u=new Float32Array(g.w); let mx=0; for(let y=g.y0;y<=g.y1;y++) for(let x=g.x0;x<=g.x1;x++){ const q=y*R.w+x; if(lab[q]!==g.id) continue; const v=R.ink[q]; if(v>mx) mx=v; if(y>g.y1-k-1&&v>w[x-g.x0]) w[x-g.x0]=v; if(y<g.y0+k+1&&v>u[x-g.x0]) u[x-g.x0]=v; }
      const part=t=>{ let n=0; for(const v of t) if(v>=0.45*mx) n++; return n/g.w; }; g.feat.foot=part(w); g.feat.head=part(u); } } // a 2 stands on a flat foot, a 7 on a point
  return {glyphs:res,H0,base,top};
}
let GNET=null;
function glyphNet(){
  if(GNET||typeof GLYPH_NET==='undefined') return GNET;
  const raw=atob(GLYPH_NET.b64), q=new Int8Array(raw.length); for(let i=0;i<raw.length;i++) q[i]=raw.charCodeAt(i)<<24>>24;
  let o=0; GNET=GLYPH_NET.layers.map(([nin,nout,scW,scB])=>{ const W=new Float32Array(nin*nout), b=new Float32Array(nout);
    for(let i=0;i<nin*nout;i++) W[i]=q[o++]*scW; for(let i=0;i<nout;i++) b[i]=q[o++]*scB; return {nin,nout,W,b}; });
  return GNET;
}
function classifyGlyph(f){
  const net=glyphNet(); if(!net) return null;
  let a=f; for(let l=0;l<net.length;l++){ const {nin,nout,W,b}=net[l], z=new Float32Array(nout);
    for(let j=0;j<nout;j++){ let s=b[j]; for(let i=0;i<nin;i++) s+=a[i]*W[i*nout+j]; z[j]=l<net.length-1?Math.max(0,s):s; } a=z; }
  let mx=-1e9; for(const v of a) mx=Math.max(mx,v); let sum=0; const p=Array.from(a,v=>{ const e=Math.exp(v-mx); sum+=e; return e; });
  const o=p.map(v=>v/sum); if(f.foot!==undefined){ const i2=GLYPH_CLASSES.indexOf('2'), i7=GLYPH_CLASSES.indexOf('7'), a=o[i2], b=o[i7]; if(b>a&&b>0.25&&f.foot>=0.72||a>b&&a>0.25&&f.foot<=0.42&&f.head>=0.75){ o[i2]=b; o[i7]=a; } }
  return o;
}
function glyphChar(g){
  if(g.kind==='minus') return [{c:'-',p:1}]; if(g.kind==='dot') return [{c:'.',p:1}];
  const p=classifyGlyph(g.feat); if(!p) return [{c:'?',p:0}];
  const order=p.map((v,i)=>[v,i]).sort((a,b)=>b[0]-a[0]);
  return order.slice(0,2).map(([v,i])=>({c:GLYPH_CLASSES[i],p:v}));
}
function wordValues(main,sup){
  // main/sup: arrays of alternatives per glyph -> candidate numeric values
  const strings=(arr)=>{ let out=[{s:'',p:1}];
    const low=arr.map((a,i)=>[a[0].p,i]).filter(q=>q[0]<0.8).sort((a,b)=>a[0]-b[0]).slice(0,2).map(q=>q[1]);
    arr.forEach((alts,i)=>{ const use=low.includes(i)&&alts[1]?alts.slice(0,2):alts.slice(0,1); const nx=[]; for(const o of out) for(const a of use) nx.push({s:o.s+a.c,p:o.p*a.p}); out=nx; });
    return out.sort((a,b)=>b.p-a.p); };
  const M=strings(main), E=sup.length?strings(sup):[{s:'',p:1}];
  const vals=[];
  for(const m of M) for(const e of E){ let s=m.s.replace(/^\+/,''), ex=e.s;
    if(s.includes('?')||ex.includes('?')) continue;
    if(ex){ const mm=s.match(/^(-?\d*\.?\d*)x?10$/); if(!mm||!/^-?\d{1,3}$/.test(ex)) continue;
      let mant=mm[1]; if(mant.endsWith('x')) mant=mant.slice(0,-1); const mv= mant===''?1: mant==='-'?-1: parseFloat(mant); if(!isFinite(mv)) continue;
      vals.push({v:mv*10**parseInt(ex),kind:'exp',p:m.p*e.p,text:s+'^'+ex}); continue; }
    let mm;
    if((mm=s.match(/^(-?\d*\.?\d+)e([-+]?\d{1,3})$/))){ vals.push({v:parseFloat(mm[1])*10**parseInt(mm[2]),kind:'exp',p:m.p,text:s}); continue; }
    if(/^-?(\d+\.?\d*|\.\d+)$/.test(s)) vals.push({v:parseFloat(s),kind:'plain',p:m.p,text:s}); }
  const seen=new Set(); return vals.filter(v=>{ const k=v.v; if(seen.has(k)) return false; seen.add(k); return true; });
}
function dotCands(text,cands){ // '02' can only be 0.2; '175' may be 1.75 if the point was too faint
  const s=text.replace(/^(-?)[Oo](?=[\dOo])/,'$10').replace(/^[^\d-]+/,''), m=s.match(/^(-?)(\d{2,5})$/); if(!m) return cands; const v=parseInt(m[2]), sg=m[1]?-1:1, n=m[2].length;
  if(m[2][0]==='0') return [{v:sg*v/10**(n-1),kind:'dot0'}];
  const out=cands.slice(); const x=m[2].match(/^10(\d)$/); if(x&&sg>0) out.push({v:10**+x[1],kind:'expg'},{v:10**-x[1],kind:'expg'}); for(let k=1;k<n;k++) out.push({v:sg*v/10**k,kind:'dot'}); return out; }
function parseOffset(txt){ // '1e-5', '-1.3e1', '1e-3+2.5e2' printed at the end of an axis
  const s=txt.replace(/[−–—]/g,'-').replace(/\s+/g,'').replace(/^[x×]10\^?/,'1e'); const m=s.match(/^(?:1e([-+]?\d{1,2}))?([-+]\d*\.?\d+(?:e[-+]?\d{1,2})?)?$/); if(!m||(!m[1]&&!m[2])) return null;
  if(!m[1]&&!/e/.test(m[2])) return null; return {mul:m[1]?10**parseInt(m[1]):1, add:m[2]?parseFloat(m[2]):0, text:s}; }
function applyOffset(c,o){ if(!c||c.mode!=='linear') return; c.a0=c.a0-c.a1*o.add/o.mul; c.a1/=o.mul; const f=v=>+(v*o.mul+o.add).toPrecision(9); c.pts.forEach(p=>{ p.v=f(p.v); p.fv=p.v; }); c.ref.forEach(r=>{ r.v=f(r.v); }); }
function readLabelStrip(x0,y0,x1,y1){
  const R=inkRect(x0,y0,x1,y1); if(!R) return [];
  const {comps,lab}=ccRect(R);
  const cs=comps.filter(c=>c.h<=0.45*R.h+2&&c.w<=0.5*R.w&&!(c.n<=1&&c.w<=1&&c.h<=1));
  const toks=[];
  for(const wcs of splitWords(R,cs)){
    const W=wordGlyphs(R,lab,wcs); const G=W.glyphs;
    if(W.H0<4||G.length>14) continue;
    const main=G.filter(g=>g.role==='main').map(glyphChar), sup=G.filter(g=>g.role==='sup').map(glyphChar);
    if(!main.length) continue;
    const vals=wordValues(main,sup); if(!vals.length) continue;
    const bx0=Math.min(...wcs.map(c=>c.x0)), bx1=Math.max(...wcs.map(c=>c.x1)), by0=Math.min(...wcs.map(c=>c.y0)), by1=Math.max(...wcs.map(c=>c.y1));
    const X=v=>v+R.x0, Y=v=>v+R.y0;
    toks.push({x0:X(bx0),x1:X(bx1+1),y0:Y(by0),y1:Y(by1+1),cx:X((bx0+bx1+1)/2),cy:Y((W.top+W.base+1)/2),w:bx1-bx0+1,h:W.H0,
      text:vals[0].text,conf:vals[0].p,cands:dotCands(vals[0].text,vals.map(v=>({v:v.v,kind:v.kind})))});
  }
  // an exponent printed a little apart from its 10
  for(const A of toks.slice()){ if(!/^-?(\d*\.?\d*x)?10$/.test(A.text)) continue; const B=toks.find(q=>q!==A&&/^-?\d{1,2}$/.test(q.text)&&q.x0>A.x1-3&&q.x0<A.x1+0.9*A.h&&q.h<0.95*A.h&&q.cy<A.cy-0.18*A.h&&q.y1>A.y0-0.6*A.h&&q.y1<A.y1-0.12*A.h); if(!B) continue;
    toks.splice(toks.indexOf(B),1); const e=parseInt(B.text); A.x1=B.x1; A.cx=(A.x0+A.x1)/2; A.w=A.x1-A.x0; A.text+='^'+B.text; A.cands=[{v:(A.text[0]==='-'?-1:1)*10**e,kind:'exp'}]; }
  return toks;
}
window.__glyphDump=(rows)=>rows.map(r=>{ // training hook: glyph features of each word in each row rectangle
  const R=inkRect(r.x0,r.y0,r.x1,r.y1); if(!R) return [];
  const {comps,lab}=ccRect(R); const cs=comps.filter(c=>c.h<=0.95*R.h&&!(c.n<=1&&c.w<=1&&c.h<=1));
  return splitWords(R,cs).map(wcs=>wordGlyphs(R,lab,wcs).glyphs.map(g=>({role:g.role,kind:g.kind,b:[g.x0+R.x0,g.y0+R.y0,g.x1+R.x0,g.y1+R.y0],split:!!g.split,f:Array.from(g.feat,v=>Math.round(v*1000)/1000)})));
});
window.__setImageForTest=(img)=>{ S.W=img.naturalWidth; S.H=img.naturalHeight; work.width=S.W; work.height=S.H; wctx.fillStyle='#fff'; wctx.fillRect(0,0,S.W,S.H); wctx.drawImage(img,0,0);
  const d=wctx.getImageData(0,0,S.W,S.H).data; S.lum=new Uint8Array(S.W*S.H); for(let i=0,j=0;i<S.W*S.H;i++,j+=4) S.lum[i]=(0.299*d[j]+0.587*d[j+1]+0.114*d[j+2])|0; };

/* ---------------- axis UI ---------------- */
function fillAxisUI(){
  const bx=S.box;
  for(const ax of ['x','y']){
    let c=S.cal[ax];
    if(!c){ // placeholder refs at plot edges, values unknown
      const p1=ax==='x'?bx.L:bx.B, p2=ax==='x'?bx.R:bx.T;
      $('#'+ax+'p1').value=p1; $('#'+ax+'p2').value=p2; $('#'+ax+'v1').value=''; $('#'+ax+'v2').value='';
      $('#'+ax+'Mode').value='linear'; $('#'+ax+'Info').textContent='Type the axis values at the two reference pixels (use "pick" to click on a tick).';
    } else {
      $('#'+ax+'p1').value=c.ref[0].p; $('#'+ax+'v1').value=c.ref[0].v; $('#'+ax+'p2').value=c.ref[1].p; $('#'+ax+'v2').value=c.ref[1].v; $('#'+ax+'Mode').value=c.mode;
      
    }
  }
  $('#xTitle').value=S.titleX||''; $('#yTitle').value=S.titleY||'';
}
function readAxisUI(){
  for(const ax of ['x','y']){
    const r=[{p:+$('#'+ax+'p1').value,v:parseFloat($('#'+ax+'v1').value)},{p:+$('#'+ax+'p2').value,v:parseFloat($('#'+ax+'v2').value)}];
    const mode=$('#'+ax+'Mode').value; const old=S.cal[ax];
    const c=(isFinite(r[0].v)&&isFinite(r[1].v))?calFromRefs(mode,r):null;
    if(c&&old) c.pts=old.pts;
    S.cal[ax]=c;
  }
}
['xp1','xp2','xv1','xv2','yp1','yp2','yv1','yv2','xMode','yMode'].forEach(id=>$('#'+id).addEventListener('change',()=>{ readAxisUI(); convertAndShow(); showResult(); }));
['xTitle','yTitle'].forEach(id=>$('#'+id).addEventListener('input',()=>showTable()));
document.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>setMode('pick-'+b.dataset.pick));

/* ---------------- text inside the plot (legend labels, annotations) ---------------- */
async function detectInnerText(){
  if(typeof Tesseract==='undefined') return;
  const bx=S.box, m=S.t+2;
  const cr=crop(bx.L+m,bx.T+m,bx.R-m,bx.B-m,2); if(!cr) return;
  const r=await ocrWords(cr,11);
  const words=r.words.filter(w=>w.conf>=45&&w.h>=6&&w.h<=0.12*(bx.B-bx.T));
  // group into text lines
  words.sort((a,b)=>a.x0-b.x0); const lines=[];
  for(const w of words){ const L=lines.find(l=>Math.abs(l.cy-w.cy)<0.5*Math.max(l.h,w.h)&&w.x0-l.x1<3*Math.max(l.h,w.h)&&w.x0>l.x0-2);
    if(L){ L.x1=Math.max(L.x1,w.x1); L.y0=Math.min(L.y0,w.y0); L.y1=Math.max(L.y1,w.y1); L.cy=(L.y0+L.y1)/2; L.h=Math.max(L.h,w.h); L.words.push(w); }
    else lines.push({x0:w.x0,x1:w.x1,y0:w.y0,y1:w.y1,cy:w.cy,h:w.h,words:[w]}); }
  const isText=l=>l.words.some(w=>(w.text.match(/[A-Za-z]/g)||[]).length>=2&&w.conf>=55) || (l.words.length>=2&&l.words.some(w=>/\d[.,]\d|[<>=≤≥]/.test(w.text)&&w.conf>=70)) || l.words.some(w=>/\d/.test(w.text)&&/[<>=≤≥]/.test(w.text)&&w.conf>=75);
  const neutral=l=>{ let ink=0,col=0; for(let y=Math.round(l.y0);y<=l.y1;y++) for(let x=Math.round(l.x0);x<=l.x1;x++){ const i=y*S.W+x; if(S.lum[i]<S.bg-60){ ink++; if(S.chroma[i]>=60) col++; } } return ink>0&&col/ink<0.3; };
  S.ocrLines=lines.filter(isText).map(l=>({x0:l.x0,x1:l.x1,y0:l.y0,y1:l.y1,H:0.8*l.h}));
  const txt=lines.filter(l=>isText(l)&&neutral(l)); if(!txt.length) return;
  const rects=[];
  const colInk=(x,ya,yb)=>{ if(x<bx.L+m||x>bx.R-m) return false; for(let y=Math.max(0,Math.round(ya));y<=yb&&y<bx.B-m;y++) if(S.lum[y*S.W+x]<S.darkT&&S.chroma[y*S.W+x]<60) return true; return false; };
  for(const l of txt){ const edge=0.05*(bx.B-bx.T), row=y=>{ for(let x=Math.round(l.x0);x<=l.x1;x++) if(colInk(x,y,y)) return true; return false; }, c=Math.round(l.cy); // a word box that swallowed the tick marks of the frame ends at its letters
    if(l.y1>bx.B-edge) for(let y=c;y<l.y1;y++) if(!row(y)&&!row(y+1)){ l.y1=y; break; } if(l.y0<bx.T+edge) for(let y=c;y>l.y0;y--) if(!row(y)&&!row(y-1)){ l.y0=y; break; } l.h=l.y1-l.y0+1; l.cy=(l.y0+l.y1)/2; }
  for(const l of txt){ let gap=0; const far=6*l.h, xa=l.x0, xb=l.x1; for(let x=Math.round(l.x1)+1;gap<=1.2*l.h&&x-xb<far;x++){ if(colInk(x,l.y0,l.y1)){ l.x1=x; gap=0; } else gap++; if(x>bx.R) break; }
    gap=0; for(let x=Math.round(l.x0)-1;gap<=1.2*l.h&&xa-x<far;x--){ if(colInk(x,l.y0,l.y1)){ l.x0=x; gap=0; } else gap++; if(x<bx.L) break; } }
  for(const l of txt){ const pad=0.35*l.h; rects.push({x0:Math.round(l.x0-pad),y0:Math.round(l.y0-pad),x1:Math.round(l.x1+pad),y1:Math.round(l.y1+pad)}); }
  // legend: several stacked lines with aligned left edges -> also cover the symbols drawn to their left
  const byX=cluster(txt,'x0',Math.max(8,median(txt.map(l=>l.h))));
  for(const g of byX){ if(g.length<2) continue; g.sort((a,b)=>a.y0-b.y0); const h=median(g.map(l=>l.h));
    let ok=true; for(let i=1;i<g.length;i++) if(g[i].y0-g[i-1].y1>2.5*h) ok=false; if(!ok) continue;
    rects.push({x0:Math.round(Math.max(bx.L,Math.min(...g.map(l=>l.x0))-4.5*h)),y0:Math.round(g[0].y0-0.8*h),x1:Math.round(Math.max(...g.map(l=>l.x1))+0.5*h),y1:Math.round(g[g.length-1].y1+0.8*h)}); }
  S.autoExcl.push(...rects);
  log(`✓ ${txt.length} text line(s) inside the plot excluded (legend/annotations)`,'ok');
}

/* ---------------- legend auto-exclusion ---------------- */
function detectLegend(){
  const {W}=S, bx=S.box, m=S.t+1, x0=bx.L+m,x1=bx.R-m,y0=bx.T+m,y1=bx.B-m, iw=x1-x0, ih=y1-y0; S.autoExcl=[]; if(iw<40||ih<40) return;
  const bg=plotBackground(x0,x1,y0,y1), bgL=0.299*bg[0]+0.587*bg[1]+0.114*bg[2], grid=findGridMask(x0,x1,y0,y1,bg);
  let best=null;
  for(const th of [22,9]){
    const on=(x,y)=>{ const i=y*W+x; return Math.abs(S.lum[i]-bgL)>=th&&!grid[i]; };
    const rows=[]; for(let y=y0;y<=y1;y++) for(const r of segRuns(iw+1,k=>on(x0+k,y),24,3)) if(r[1]-r[0]<=0.9*iw) rows.push({y,a:x0+r[0],b:x0+r[1]});
    const sw=x1-x0+1, sum=new Int32Array(sw*(y1-y0+2)); for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) sum[(y-y0+1)*sw+x-x0]=sum[(y-y0)*sw+x-x0]+(on(x,y)?1:0);
    const side=(x,ya,yb)=>{ let bst=0; for(let q=x-5;q<=x+5;q++){ if(q<x0||q>x1) continue; bst=Math.max(bst,(sum[(yb-y0+1)*sw+q-x0]-sum[(ya-y0)*sw+q-x0])/(yb-ya+1)); } return bst; };
    for(let i=0;i<rows.length;i++) for(let j=i+1;j<rows.length;j++){ const p=rows[i],q=rows[j]; const hh=q.y-p.y; if(hh<14||hh>0.9*ih||Math.abs(p.a-q.a)>5||Math.abs(p.b-q.b)>5) continue;
      const ar=(p.b-p.a)*hh; if(best&&ar<=best.ar) continue; if(ar>0.6*iw*ih) continue;
      const ya=p.y+Math.min(8,hh>>2), yb=q.y-Math.min(8,hh>>2); if(side(Math.min(p.a,q.a)-1,ya,yb)<0.75||side(Math.max(p.b,q.b)+1,ya,yb)<0.75) continue;
      let n=0,c=0; for(let y=p.y+5;y<q.y-5;y+=2) for(let x=p.a+8;x<p.b-8;x+=2){ n++; if(on(x,y)) c++; } if(!n||c/n>0.85) continue;
      const L=(x,y)=>S.lum[Math.max(0,Math.min(S.H-1,y))*W+x]; let rn=0,rc=0; for(const y of [p.y,q.y]) for(let x=p.a+8;x<p.b-8;x++){ rn++; let ok=false; for(let d=-2;d<=2&&!ok;d++) if(L(x,y+d)<=L(x,y+d-4)-4&&L(x,y+d)<=L(x,y+d+4)-4) ok=true; if(ok) rc++; }
      const cy=[p.y,q.y].some(y=>y-y0<7||y1-y<7); if(rc/rn<(cy?0.4:0.6)) continue; // the edge is a thin line, darker than both sides
      best={ar,x0:Math.min(p.a,q.a)-5,y0:p.y-4,x1:Math.max(p.b,q.b)+5,y1:q.y+4}; }
    if(best) break; }
  if(best){ const w=best.x1-best.x0-13,h=best.y1-best.y0-11, b=new Uint8Array(Math.max(1,w*h)); if(w>8&&h>8){ for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+best.y0+6)*W+x+best.x0+7; if(Math.abs(S.lum[i]-bgL)>=60||S.chroma[i]>60) b[y*w+x]=1; }
      const c=localBlobs(b,w,h,4).filter(c=>c.x0>0&&c.y0>0&&c.x1<w-1&&c.y1<h-1&&c.y1-c.y0>=5); if(c.length<2) best=null; } }
  if(best){ S.autoExcl=[{x0:best.x0,y0:best.y0,x1:best.x1,y1:best.y1}]; S.legendBox=S.autoExcl[0]; log('✓ Legend box found and excluded (clear exclusions to undo)','ok'); }
}

/* ---------------- color series extraction ---------------- */
function colDist(a,b){ return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]); }
function tintDist(p,c){ // distance of p to the segment white<-c->black (anti-aliasing tints)
  let best=colDist(p,c);
  for(const [tgt,tmax] of [[[255,255,255],0.75],[[0,0,0],0.5]]){ const d=[tgt[0]-c[0],tgt[1]-c[1],tgt[2]-c[2]]; const L2=d[0]*d[0]+d[1]*d[1]+d[2]*d[2]; if(!L2) continue;
    let t=((p[0]-c[0])*d[0]+(p[1]-c[1])*d[1]+(p[2]-c[2])*d[2])/L2; t=Math.max(0,Math.min(tmax,t));
    best=Math.min(best,colDist(p,[c[0]+t*d[0],c[1]+t*d[1],c[2]+t*d[2]])); }
  return best;
}
function inExcl(x,y){ if(S.autoMask&&S.autoMask[y*S.W+x]) return true; for(const r of S.excl.concat(S.autoExcl)) if(x>=r.x0&&x<=r.x1&&y>=r.y0&&y<=r.y1) return true; return false; }
function colorName(c){
  const [r,g,b]=c, mx=Math.max(r,g,b), mn=Math.min(r,g,b), d=mx-mn;
  if(d<30) return mx<90?'black':'gray';
  let h= mx===r?((g-b)/d)%6 : mx===g?(b-r)/d+2 : (r-g)/d+4; h*=60; if(h<0) h+=360;
  if(h<15||h>=345) return mx<150?'brown':(mn>120?'pink':'red');
  if(h<48) return mx<170?'brown':'orange';
  if(h<70) return mx<160?'olive':'yellow';
  if(h<165) return 'green';
  if(h<200) return mx<150?'teal':'cyan';
  if(h<255) return mx<120?'navy':'blue';
  if(h<312) return 'purple';
  return mn>110?'pink':'magenta';
}
const hex=c=>'#'+c.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');

/* ---------------- extraction engine ----------------
   1. shaded bands  2. coloured and dark inks  3. marker shape learned from the figure and matched
   4. error bars followed out of each marker (own colour, lighter shade or grey)  5. curves by best path */
function plotBackground(x0,x1,y0,y1){
  const {W,rgba}=S, m=new Map(); let best=null;
  for(let y=y0;y<=y1;y+=2) for(let x=x0;x<=x1;x+=2){ const j=4*(y*W+x), k=(rgba[j]>>3)<<10|(rgba[j+1]>>3)<<5|(rgba[j+2]>>3); let v=m.get(k); if(!v) m.set(k,v=[0,0,0,0]); v[0]++; v[1]+=rgba[j]; v[2]+=rgba[j+1]; v[3]+=rgba[j+2]; if(!best||v[0]>best[0]) best=v; }
  const B=[best[1]/best[0],best[2]/best[0],best[3]/best[0]], pg=S.pageRGB; if(!pg||Math.max(...pg.map((v,t)=>Math.abs(v-B[t])))<14||(x1-x0)*(y1-y0)<900) return B;
  let n=0,t=0,wide=0; for(let y=y0;y<=y1;y+=2){ let run=0; for(let x=x0;x<=x1;x++){ t++; if(maxDiff(rgba,4*(y*W+x),pg)<=8){ n++; run++; } else { if(run>=0.08*(x1-x0)) wide+=run; run=0; } } if(run>=0.08*(x1-x0)) wide+=run; }
  return wide>=0.02*t&&Math.max(...B)-Math.min(...B)>60?pg.slice():B; // a coloured fill on the page colour, not a coloured plot area
}
const maxDiff=(rgba,j,c)=>Math.max(Math.abs(rgba[j]-c[0]),Math.abs(rgba[j+1]-c[1]),Math.abs(rgba[j+2]-c[2]));
function findGridMask(x0,x1,y0,y1,bg){ // grid lines, also dotted or dashed ones, sit on the ticks
  const {W,H,lum,chroma}=S, bgL=0.299*bg[0]+0.587*bg[1]+0.114*bg[2], g=new Uint8Array(W*H);
  const isL=i=>chroma[i]<30&&Math.abs(lum[i]-bgL)>=7;
  for(const ax of ['x','y']){ const T=(ax==='x'?S.ticksX:S.ticksY).map(t=>t.p), a0=ax==='x'?x0:y0, a1=ax==='x'?x1:y1, b0=ax==='x'?y0:x0, b1=ax==='x'?y1:x1;
    const at=ax==='x'?(p,q)=>q*W+p:(p,q)=>p*W+q, cov=p=>{ if(p<a0||p>a1) return 0; let n=0,t=0; for(let q=b0;q<=b1;q++){ t++; if(isL(at(p,q))) n++; } return n/t; };
    const wide=p=>{ let k=0; const s=(b1-b0+1)/10; for(let g=0;g<10;g++){ let n=0; for(let q=Math.floor(b0+g*s);q<b0+(g+1)*s-1;q++) if(isL(at(p,q))) n++; if(n>=0.06*s) k++; } return k>=9; }; // a grid line crosses the whole plot, error bars do not
    const L=[]; for(const p of T){ if(p<a0+2||p>a1-2) continue; let c=0,bp=0; for(let d=-2;d<=2;d++){ const v=cov(Math.round(p)+d); if(v>c){c=v;bp=Math.round(p)+d;} } L.push({p:bp,c}); }
    if(!L.length) continue; const good=L.filter(l=>l.c>=0.16&&wide(l.p)); if(good.length<Math.max(L.length>=4?2:1,0.2*L.length)) continue;
    if(good.length===1&&good[0].c<0.5) continue;
    const use=good.length>=0.4*L.length?L.filter(l=>l.c>=0.07&&wide(l.p)):good;
    for(const l of use){ let lo=255; for(let d=-2;d<=2;d++){ const p=l.p+d; if(p<a0||p>a1||(d&&cov(p)<0.45*l.c)) continue; const v=[]; for(let q=b0;q<=b1;q++){ const i=at(p,q); if(isL(i)) v.push(lum[i]); } if(!v.length) continue; v.sort((a,b)=>a-b); lo=Math.min(lo,v[Math.floor(v.length*(l.c<0.75?0.02:0.15))]-(l.c<0.75?8:22)); }
      for(let d=-3;d<=3;d++){ const p=l.p+d; if(p<a0||p>a1||(d&&cov(p)<0.3*l.c)) continue; for(let q=b0;q<=b1;q++){ const i=at(p,q); if(chroma[i]<30&&lum[i]>=lo&&Math.abs(lum[i]-bgL)>=4) g[i]=1; } } } }
  return g;
}
function mixModel(cl,area,bg,x0,x1,y0,y1){ // see-through bands: the colour where they lie over each other follows from their own colours, and every band keeps one strength
  const {W,rgba}=S, dk=c=>bg[0]+bg[1]+bg[2]-c[0]-c[1]-c[2], far=c=>Math.max(...c.map((v,t)=>Math.abs(v-bg[t])));
  const Q=cl.filter(q=>q.n>=Math.max(60,0.0004*area)&&far(q.c)>=14).sort((a,b)=>b.n-a.n).slice(0,24).map(q=>({n:q.n,c:q.c,of:null})).sort((a,b)=>dk(a.c)-dk(b.c)), N=Q.length; if(!N) return [];
  const solve=(o,U,B)=>{ let a=0,b=0; for(let k=0;k<3;k++){ const d=U.c[k]-bg[k]; a+=(o.c[k]-B.c[k])*d; b+=d*d; } if(b<200) return null; const x=a/b; if(x<0.08||x>0.93) return null; let e=0; for(let k=0;k<3;k++) e=Math.max(e,Math.abs(o.c[k]-B.c[k]-x*(U.c[k]-bg[k]))); return {a:1-x,e}; };
  // which colours lie directly above each other
  const T=Array.from({length:N},()=>new Uint16Array(N)); for(let x=x0+1;x<=x1;x+=3){ let l=-1,ly=-99,run=0,c=-1; for(let y=y0;y<=y1;y++){ const j=4*(y*W+x); let b=12,k=-1; for(let q=0;q<N;q++){ const d=maxDiff(rgba,j,Q[q].c); if(d<b){ b=d; k=q; } } if(k>=0&&k===c) run++; else { c=k; run=1; } if(c>=0&&run===3){ if(l>=0&&l!==c&&y-2-ly<=7){ T[l][c]++; T[c][l]++; } l=c; } if(c>=0&&c===l) ly=y; } }
  const vote=Q.map(()=>[]); for(let o=0;o<N;o++) for(let u=0;u<o;u++) for(let b=0;b<o;b++){ if(u===b||dk(Q[o].c)<=Math.max(dk(Q[u].c),dk(Q[b].c))+5||T[o][u]<3) continue; const v=solve(Q[o],Q[u],Q[b]); if(v&&v.e<=5) vote[b].push({a:v.a,o,n:Q[o].n}); }
  const al=vote.map(V=>{ let best=null; for(const v of V){ const m=new Map(); for(const q of V) if(Math.abs(q.a-v.a)<=0.05) m.set(q.o,q); const w=[...m.values()].reduce((t,q)=>t+Math.sqrt(q.n),0); if(!best||w>best.w) best={w,k:m.size,a:median([...m.values()].map(q=>q.a))}; } return best; });
  const ok=(q,used)=>Math.min(...q.c)>=(used?30:q.n>0.02*area?70:105)||q.n>0.012*area&&0.3*q.c[0]+0.59*q.c[1]+0.11*q.c[2]>=140||q.n>0.035*area&&Math.max(...q.c)>=120; /* pale, or bright, or a large area of any colour */
  for(let o=0;o<N;o++){ let best=null; for(let b=0;b<o;b++){ if(Q[b].of) continue; for(let u=0;u<o;u++){ if(u===b||Q[u].of&&Q[u].of.includes(Q[b])||dk(Q[o].c)<=Math.max(dk(Q[u].c),dk(Q[b].c))+5||T[o][u]<3&&T[o][b]<3) continue; const v=solve(Q[o],Q[u],Q[b]); if(!v||v.e>7) continue; const off=al[b]&&al[b].k>=2&&Math.abs(v.a-al[b].a)>0.09; if(off&&v.e>2) continue; const sc=v.e+0.7*(Q[u].of?Q[u].of.length:1)+(off?3:0); if(!best||sc<best.sc) best={sc,s:[...new Set([...(Q[u].of||[Q[u]]),Q[b]])]}; } } if(best) Q[o].of=best.s; }
  for(let o=0;o<N;o++){ if(Q[o].of) continue; let best=null; for(let b=0;b<N;b++){ if(b===o||Q[b].of||dk(Q[o].c)<=dk(Q[b].c)+5) continue; for(let u=0;u<N;u++){ if(u===o||u===b||!Q[u].of||Q[u].of.includes(Q[b])||Q[u].of.includes(Q[o])||T[o][u]<3&&T[o][b]<3) continue; const v=solve(Q[o],Q[u],Q[b]); if(!v||v.e>6||!al[b]||al[b].k<2||Math.abs(v.a-al[b].a)>0.07) continue; if(!best||v.e<best.e) best={e:v.e,s:[...Q[u].of,Q[b]]}; } } if(best){ const q=Q[o]; q.of=best.s; for(const r of Q) if(r.of&&r!==q&&r.of.includes(q)) r.of=[...new Set(r.of.filter(z=>z!==q).concat(best.s))]; } } // a light band over a dark overlap makes it no darker
  const sym=q=>(S.legend||[]).some(e=>e.name&&e.symbol&&!e.line&&!e.patch&&!e.fill&&Math.max(...e.color)-Math.min(...e.color)>=60&&Math.max(...e.color.map((v,t)=>Math.abs(v-q.c[t])))<=12); // the legend shows a symbol in this very colour
  const shown=q=>(S.legend||[]).some(e=>e.fill&&Math.max(...e.color.map((v,t)=>Math.abs(v-q.c[t])))<=9); // the legend says that this colour is a band
  const broad=q=>{ // a large even area of a strong colour: squares of it fit into it along a good part of the width, which no line and no symbol allows
    if(q.n<0.006*area||Math.min(...q.c)>=105) return false; const d=Math.max(10,Math.round(0.0095*(x1-x0))), up=new Uint16Array(x1-x0+2), R=new Uint8Array(x1-x0+2); for(let y=y0;y<=y1;y++){ let run=0; for(let x=x0;x<=x1;x++){ const k=x-x0; if(maxDiff(rgba,4*(y*W+x),q.c)<=11) up[k]++; else up[k]=0; if(up[k]>=d){ if(++run>=d) R[k]=1; } else run=0; } } let n=0; for(const v of R) n+=v; return n>=0.16*(x1-x0); };
  const need=new Set(); for(const q of Q) if(q.of&&q.n>=0.0012*area) for(const b of q.of) need.add(b); const base=Q.filter(q=>!q.of&&!sym(q)&&(q.n>=0.0012*area&&(ok(q,false)||shown(q)||broad(q))||need.has(q)&&ok(q,true)));
  return base.concat(Q.filter(q=>q.of&&q.of.every(b=>base.includes(b)))).sort((a,b)=>b.n-a.n).slice(0,20); }
function findBands(x0,x1,y0,y1,bg,grid){
  const {W,H,rgba}=S, iw=x1-x0, ih=y1-y0, area=iw*ih, bandMask=new Uint8Array(W*H), out=[];
  const px=i=>[rgba[4*i],rgba[4*i+1],rgba[4*i+2]], close=(i,k,t)=>Math.abs(rgba[4*i]-rgba[4*k])<=t&&Math.abs(rgba[4*i+1]-rgba[4*k+1])<=t&&Math.abs(rgba[4*i+2]-rgba[4*k+2])<=t;
  // frequent flat colours other than the background
  const m=new Map(); for(let y=y0+2;y<=y1-2;y++) for(let x=x0+2;x<=x1-2;x++){ const i=y*W+x; if(grid[i]||maxDiff(rgba,4*i,bg)<13||inExcl(x,y)||(S.chroma[i]<16&&rgba[4*i]>bg[0]+4)) continue; if(!close(i,i-2,9)||!close(i,i+2,9)||!close(i,i-W,7)||!close(i,i+W,7)) continue;
    const j=4*i,k=(rgba[j]>>2)<<12|(rgba[j+1]>>2)<<6|(rgba[j+2]>>2); let v=m.get(k); if(!v) m.set(k,v=[0,0,0,0]); v[0]++; v[1]+=rgba[j]; v[2]+=rgba[j+1]; v[3]+=rgba[j+2]; }
  const bins=[...m.values()].map(v=>({n:v[0],c:[v[1]/v[0],v[2]/v[0],v[3]/v[0]]})).sort((a,b)=>b.n-a.n).slice(0,400), cl=[];
  for(const b of bins){ const q=cl.find(q=>Math.max(...q.c.map((v,t)=>Math.abs(v-b.c[t])))<=11); if(q) q.n+=b.n; else cl.push({n:b.n,c:b.c}); }
  const mixErr=(o,a,b)=>{ let m=99; for(let t=0.1;t<=0.7;t+=0.03) for(const [p,q] of [[a,b],[b,a]]){ let v=0; for(let k=0;k<3;k++) v=Math.max(v,Math.abs(o[k]-(q[k]+(1-t)*(p[k]-bg[k])))); if(v<m) m=v; } return m; };
  const C=mixModel(cl,area,bg,x0,x1,y0,y1); if(!C.length) return {bands:[],mask:bandMask};
  if(S.debug) S.bandC=[cl.slice(0,16).map(q=>[q.n,q.c.map(Math.round).join(',')].join('/')),C.map(q=>[q.n,q.c.map(Math.round).join(','),q.of?q.of.map(z=>C.indexOf(z)).join('+'):'base'].join('/')),Math.round(area)];
  const near=(i,c,t)=>maxDiff(rgba,4*i,c)<=t;
  const lab=new Int8Array(W*H).fill(-1), tol=C.map(q=>Math.min(11,0.6*Math.max(...q.c.map((v,t)=>Math.abs(v-bg[t]))))); for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++){ const i=y*W+x; if(S.fillMask&&S.fillMask[i]||S.autoMask&&S.autoMask[i]) continue; let b=99,l=-1; for(let k=0;k<C.length;k++){ const d=maxDiff(rgba,4*i,C[k].c); if(d<=tol[k]&&d<b){ b=d; l=k; } } lab[i]=l; } // the band or bands that every pixel belongs to
  for(const A of C){ if(A.of) continue; const mates=C.filter(o=>o.of&&o.of.includes(A));
    const kA=C.indexOf(A), kM=new Set(mates.map(o=>C.indexOf(o))), own=i=>{ const l=lab[i]; return l===kA||l>=0&&kM.has(l); };
    const cols=[]; let nA=0;
    for(let x=x0;x<=x1;x++){ // solid runs of the band colour; other ink drawn across the band may interrupt them
      const R=[]; let s=-1,last=-1,gapOK=true;
      const push=()=>{ if(s>=0&&last-s+1>=3) R.push([s,last]); s=-1; };
      for(let y=y0;y<=y1;y++){ const i=y*W+x; if(own(i)){ if(s<0) s=y; last=y; gapOK=true; } else if(s>=0){ if(!grid[i]&&near(i,bg,7)) { push(); } else if(y-last>Math.max(30,0.09*ih)) push(); } }
      push(); for(const r of R){ let n=0; for(let y=r[0];y<=r[1];y++) if(own(y*W+x)) n++; r.n=n; } cols.push(R.filter(r=>r.n>=0.3*(r[1]-r[0]+1))); }
    // best left-to-right chain of runs
    let used=null; for(let pass=0;pass<4;pass++){ if(used){ const u=used; cols.forEach((R,x)=>{ const q=u.get(x); if(q) cols[x]=R.filter(r=>r[1]<q.a||r[0]>q.b); }); used=null; } // the same colour can fill more than one band
    const node=[]; cols.forEach((R,x)=>R.forEach(r=>node.push({x,a:r[0],b:r[1],n:r.n,s:r.n,prev:null}))); if(!node.length) break;
    let k0=0; const G=Math.max(12,0.05*iw);
    for(let k=0;k<node.length;k++){ const q=node[k]; while(node[k0].x<q.x-G) k0++; let bs=0,bp=null; for(let t=k0;t<k&&node[t].x<q.x;t++){ const p=node[t], gap=Math.max(0,q.a-p.b,p.a-q.b); if(gap>Math.max(0.04*ih,4+3*(q.x-p.x))) continue; const v=p.s-0.4*(q.x-p.x-1)-(gap>0?gap*2+3:0)-0.15*(Math.abs(q.a-p.a)+Math.abs(q.b-p.b)); if(v>bs){bs=v;bp=p;} } q.s=q.n+bs; q.prev=bp; }
    let e=node.reduce((a,b)=>b.s>a.s?b:a), ch=[]; for(;e;e=e.prev) ch.push(e); ch.reverse();
    for(const end of [0,1]){ const n=ch.length, at=k=>end?ch[n-1-k]:ch[k]; for(let k=1;k<0.15*n;k++){ const p=at(k-1),q=at(k); if(Math.min(p.b,q.b)-Math.max(p.a,q.a)<0){ if(end) ch.splice(n-k,k); else ch.splice(0,k); break; } } }
    const span=ch[ch.length-1].x-ch[0].x+1; if(span<0.12*iw||ch.length<0.5*span) break;
    { let gb=0; for(let k=1;k<ch.length;k++) for(let x=ch[k-1].x+1;x<ch[k].x;x++){ let n=0,t=0; const a=Math.round((ch[k-1].a+ch[k].a)/2),b=Math.round((ch[k-1].b+ch[k].b)/2); for(let y=a;y<=b;y++){ t++; if(near(y*W+x+x0,bg,9)) n++; } if(n>0.5*t) gb++; } if(gb>0.06*span) break; } // background shows through: a row of markers, not a band
    const hs=ch.map(q=>q.b-q.a+1).sort((a,b)=>a-b), hm=hs[hs.length>>1]; const pale=Math.min(...A.c)>=105, told=(S.legend||[]).some(e=>e.fill&&Math.max(...e.color.map((v,t)=>Math.abs(v-A.c[t])))<=9);
    if(hm<(pale?5:told?4:14)) break;
    if(!told){ const th=[]; for(let k=0;k<ch.length;k++){ const a=ch[Math.max(0,k-7)],b=ch[Math.min(ch.length-1,k+7)], m=b.x>a.x?((b.a+b.b)-(a.a+a.b))/2/(b.x-a.x):0; th.push((ch[k].b-ch[k].a+1)/Math.sqrt(1+m*m)); } th.sort((a,b)=>a-b); const t5=th[th.length>>1]; if(t5<=Math.max(9.5,0.0125*iw)&&th[Math.floor(0.85*th.length)]<=1.3*th[Math.floor(0.15*th.length)]+1.2) break; } // one thickness all along: a drawn line
    const tn=ch.reduce((t,q)=>t+q.n,0); if(tn<0.35*ch.reduce((t,q)=>t+q.b-q.a+1,0)) break;
    // rectangles spanning the figure (axvspan, axhspan) are regions, not data bands
    if(ch.filter(q=>q.b-q.a>0.95*ih).length>0.4*ch.length&&hm<0.97*ih) break;
    const flatT=ch.filter(q=>q.a<=y0+2).length/ch.length, flatB=ch.filter(q=>q.b>=y1-2).length/ch.length; const rect=flatT>0.9&&flatB>0.9;
    if(pass&&(span<0.2*iw||rect)) break; out.push({A,c:A.c,ch,mates,rect,n:tn}); used=new Map(ch.map(q=>[q.x,q])); } }
  // where a drawn line covers an edge of the band, the edge lies somewhere under the line: carry it on from the places where it can be seen
  const hiddenEdges=B=>{ const P=B.pts, n=P.length, D=(0.299*(bg[0]-B.c[0])+0.587*(bg[1]-B.c[1])+0.114*(bg[2]-B.c[2])), lum=i=>0.299*(bg[0]-rgba[4*i])+0.587*(bg[1]-rgba[4*i+1])+0.114*(bg[2]-rgba[4*i+2]); if(n<12) return;
    const own=new Set([C.indexOf(B.A),...B.mates.map(o=>C.indexOf(o))]), cap=Math.max(9,0.05*ih), over=C.map((q,k)=>!own.has(k)&&!q.of&&Math.min(...q.c)<105&&Math.max(...q.c)-Math.min(...q.c)>=70), ink=i=>lab[i]<0?!grid[i]&&lum(i)>D+Math.max(22,0.3*D):over[lab[i]];
    for(const [f,s] of [['lo',-1],['hi',1]]){ const st=new Uint8Array(n), A=new Float64Array(n), Z=new Float64Array(n); // st 1: covered by a line that reaches from A to Z, 2: seen
      for(let k=0;k<n;k++){ const x=P[k].px, e=s<0?B.ch[k].a:B.ch[k].b, o=s<0?B.ch[k].b:B.ch[k].a, at=y=>y*W+x, ok=y=>y>=y0&&y<=y1; st[k]=2;
        // going out from the edge: a soft pixel or two, then the line, then the background
        let y=e+s, c=0; while(ok(y)&&c<2&&!ink(at(y))&&!near(at(y),bg,7)){ y+=s; c++; }
        let u=null,v=null; if(ok(y)&&ink(at(y))){ u=y; v=y; while(ok(v+s)&&(ink(at(v+s))||ok(v+2*s)&&ink(at(v+2*s))&&Math.abs(v+s-u)<cap)) v+=s; }
        else { // going in: a rim of the band colour no wider than two pixels, left over outside the line
          let z=e, r=0; while(r<4&&z!==o&&own.has(lab[at(z)])){ z-=s; r++; } if(r<=2){ let g=0; while(g<2&&z!==o&&!ink(at(z))){ z-=s; g++; } if(ink(at(z))){ v=z; u=z; while((u-o)*s>0&&ink(at(u-s))) u-=s; } } }
        if(u===null) continue; const t=Math.abs(v-u)+1; if(t<2||t>cap) { if(t>cap){ st[k]=3; A[k]=Math.min(u,v)-0.5; Z[k]=Math.max(u,v)+0.5; } continue; } // thicker ink (a symbol, text) says nothing about the edge
        if(ok(v+2*s)&&ok(v+3*s)&&!near(at(v+3*s),bg,12)&&!grid[at(v+3*s)]&&!ink(at(v+3*s))&&own.has(lab[at(v+3*s)])) continue;
        st[k]=1; (B.cov=B.cov||new Set()).add(x); A[k]=Math.min(u,v)-0.5; Z[k]=Math.max(u,v)+0.5; }
      const seen=[]; for(let k=0;k<n;){ let j=k; while(j<n&&st[j]===2) j++; if(j-k>=4) for(let t=k;t<j;t++) seen.push(t); k=Math.max(j,k+1); } const vis=new Uint8Array(n); for(const t of seen) vis[t]=1;
      for(let k=0;k<n;k++) if(!vis[k]&&st[k]===2) st[k]=0; let N1=0; for(let k=0;k<n;k++) if(st[k]===1||st[k]===3) N1++; if(N1<3) continue;
      const fit=(k,dir)=>{ const q=[]; for(let t=k;t>=0&&t<n&&q.length<16&&Math.abs(t-k)<24;t+=dir) if(vis[t]) q.push(t); if(q.length>6) q.splice(0,2); if(q.length<4) return null; let mx=0,my=0,xx=0,xy=0; for(const t of q){ mx+=P[t].px/q.length; my+=P[t][f]/q.length; } for(const t of q){ xx+=(P[t].px-mx)**2; xy+=(P[t].px-mx)*(P[t][f]-my); } const m=xx?xy/xx:0; return {m,at:x=>my+m*(x-mx)}; };
      for(let k=0;k<n;){ if(vis[k]){ k++; continue; } let j=k; while(j<n&&!vis[j]) j++; let c=0; for(let t=k;t<j;t++) if(st[t]===1) c++;
        if(c>=3&&c>=0.5*(j-k)){ const T=[]; for(let t=k;t<j;t++) if(st[t]===1) T.push(t); const L=k>0?fit(k-1,-1):null, R=j<n?fit(j,1):null, xa=k>0?P[k-1].px:0, xb=j<n?P[j].px:0;
          // the line itself, from its covered stretch
          let w=median(T.map(t=>Z[t]-A[t])); const mid=T.map(t=>(A[t]+Z[t])/2), cen=x=>{ let q=0; while(q<T.length-1&&P[T[q+1]].px<=x) q++; const a=T[q],b=T[Math.min(T.length-1,q+1)]; return b===a||x<=P[a].px?mid[q]:mid[q]+(mid[Math.min(T.length-1,q+1)]-mid[q])*Math.min(1,(x-P[a].px)/(P[b].px-P[a].px)); };
          const clamp=(y,c0)=>Math.max(c0-w/2,Math.min(c0+w/2,y)), one=(F,x,c0,x1)=>{ const g=Math.abs(x-x1), y=F.at(x)-c0, y1=F.at(x1)-cen(x1); return y1*y<=0?0:Math.abs(y)<Math.abs(y1)?y:y1*Math.max(0,1-g/(4*w+20)); }; // from the last place where the edge is seen towards the middle of the line
          for(let t=k;t<j;t++){ const x=P[t].px, c0=cen(x); let y; if(L&&R){ const f1=(x-xa)/(xb-xa), a=L.at(xa), b=R.at(xb), h=xb-xa, lin=a+f1*(b-a), cub=(2*f1**3-3*f1*f1+1)*a+(f1**3-2*f1*f1+f1)*h*L.m+(-2*f1**3+3*f1*f1)*b+(f1**3-f1*f1)*h*R.m; y=h<=12?lin:clamp(cub,c0); }
            else if(L||R) y=clamp(c0+one(L||R,x,c0,L?xa:xb),c0); else y=c0;
            P[t]={...P[t],[f]:Math.max(y0,Math.min(y1,y))}; } }
        else if(k>0&&j<n){ const T=[]; for(let t=k;t<j;t++) if(st[t]===3||st[t]===1) T.push(t); const L=fit(k-1,-1), R=fit(j,1), xa=P[k-1].px, xb=P[j].px, h=xb-xa; // something wide lies over the edge: join the two sides if that stays under it
          if(T.length>=0.6*(j-k)&&L&&R&&h<0.5*iw){ const a=L.at(xa), b=R.at(xb), cub=x=>{ const f1=(x-xa)/h; return (2*f1**3-3*f1*f1+1)*a+(f1**3-2*f1*f1+f1)*h*L.m+(-2*f1**3+3*f1*f1)*b+(f1**3-f1*f1)*h*R.m; }, lin=x=>a+(x-xa)/h*(b-a), inn=F=>T.filter(t=>F(P[t].px)>=A[t]-3&&F(P[t].px)<=Z[t]+3).length/T.length, F=inn(cub)>=0.9?cub:inn(lin)>=0.8?lin:null; if(F) for(let t=k;t<j;t++) P[t]={...P[t],[f]:Math.max(y0,Math.min(y1,F(P[t].px)))}; } }
        k=j; } }
    for(const p of P) if(p.hi<p.lo){ const m=(p.lo+p.hi)/2; p.lo=m; p.hi=m; } };
  // edges, and the pixels that belong to bands
  for(const B of out){ const md=(k,f)=>{ const v=[]; for(let t=Math.max(0,k-2);t<=Math.min(B.ch.length-1,k+2);t++) v.push(B.ch[t][f]); v.sort((a,b)=>a-b); return v[v.length>>1]; };
    B.pts=B.ch.map((q,k)=>{ const ma=md(k,'a'),mb=md(k,'b'); return {px:q.x+x0,lo:Math.abs(q.a-ma)>4?ma:q.a,hi:Math.abs(q.b-mb)>4?mb:q.b}; });
    try{ hiddenEdges(B); }catch(e){ console.warn(e); }
    { const m=Math.ceil(Math.max(5,0.009*iw)), P=B.pts, n=P.length, bad=new Uint8Array(n), md2=(f,a,b)=>{ const v=[]; for(let k=Math.max(0,a);k<=Math.min(n-1,b);k++) v.push(P[k][f]); return v.length>=3?median(v):null; };
      for(let k=0;k<n;k++){ const l=[md2('lo',k-3*m,k-m),md2('lo',k+m,k+3*m)], h=[md2('hi',k-3*m,k-m),md2('hi',k+m,k+3*m)]; if([...l,...h].some(v=>v===null)) continue; const lo=(l[0]+l[1])/2, hi=(h[0]+h[1])/2, off=Math.max(Math.abs(P[k].lo-lo)-1.6*Math.abs(l[0]-l[1]),Math.abs(P[k].hi-hi)-1.6*Math.abs(h[0]-h[1])); if(off<4) continue;
        let ink=0,t=0; for(let y=Math.max(y0,Math.round(lo));y<=Math.min(y1,hi);y++){ t++; const i=y*W+P[k].px; if(lab[i]<0&&!near(i,bg,16)) ink++; } if(t>3&&ink>=0.2*t) bad[k]=1; }
      // a thin line of the same colour that runs from the band to its name
      { const own=i=>{ const l=lab[i]; return l>=0&&C[l]===B.A; }; for(let k=0;k<n;k++) for(const [f,s] of [['lo',-1],['hi',1]]){ const u=md2(f,k-7*m,k-3*m), v=md2(f,k+3*m,k+7*m); if(u===null||v===null||Math.abs(u-v)>0.06*ih) continue; const d=(P[k][f]-(u+v)/2)*s-0.5*Math.abs(u-v); if(d<4) continue; const y=Math.round(P[k][f]-s*0.35*d), x=P[k].px; let a=x,b=x; while(a>x0&&own(y*W+a-1)&&x-a<12) a--; while(b<x1&&own(y*W+b+1)&&b-x<12) b++; if(b-a+1<=Math.max(6,0.0065*iw)) bad[k]=1; } }
      for(let k=0;k<n;k++){ if(!bad[k]) continue; let a=k-1,b=k; while(b<n&&bad[b]) b++; while(b<n-1&&b-k<2) b++; while(a>0&&k-a<2) a--; if(a<0||b>=n){ k=b; continue; } for(let j=a+1;j<b;j++){ const f=(P[j].px-P[a].px)/(P[b].px-P[a].px); P[j]={...P[j],lo:P[a].lo+f*(P[b].lo-P[a].lo),hi:P[a].hi+f*(P[b].hi-P[a].hi)}; } k=b; } }
    // a row of strong symbols that touch each other has teeth, a band has smooth edges
    if(Math.min(...B.c)<70){ const P=B.pts, tv=f=>{ let t=0,a=1e9,b=-1e9; for(let k=0;k<P.length;k++){ if(k) t+=Math.abs(P[k][f]-P[k-1][f]); a=Math.min(a,P[k][f]); b=Math.max(b,P[k][f]); } return [t,b-a]; }, l=tv('lo'), h=tv('hi'), ht=median(P.map(p=>p.hi-p.lo)); let te=0; for(let k=3;k<P.length-3;k++) if(Math.abs(P[k+3].hi-P[k+3].lo-P[k-3].hi+P[k-3].lo)>=4) te++; te/=Math.max(1,P.length-6); B.rough=(l[0]+h[0])/(l[1]+h[1]+0.5*ht); if(S.debug) (S.rough=S.rough||[]).push([B.c.map(Math.round).join(),+B.rough.toFixed(2),+te.toFixed(2)]); if(B.rough>3.2||te>0.45){ B.drop=true; continue; } }
    // the first and last columns are blended with the background: drop them there and carry the edges on to the true end
    for(const end of [0,1]){ const P=end?B.pts.slice().reverse():B.pts, n=P.length; if(n<24) continue; const fit=(f,s)=>{ let mx=0,my=0,xx=0,xy=0; const q=P.slice(s,s+10); q.forEach(p=>{mx+=p.px/10;my+=p[f]/10;}); q.forEach(p=>{xx+=(p.px-mx)**2;xy+=(p.px-mx)*(p[f]-my);}); const m=xx?xy/xx:0; return x=>my+m*(x-mx); };
      const fl=fit('lo',7), fh=fit('hi',7); let bad=0; for(let k=0;k<7;k++) if(Math.abs(P[k].lo-fl(P[k].px))>2.5||Math.abs(P[k].hi-fh(P[k].px))>2.5) bad=k+1;
      if(!bad||fh(P[0].px)-fl(P[0].px)<2) continue; let sharp=true; for(let k=bad;k<7;k++) if(Math.abs(P[k].lo-fl(P[k].px))>1.5||Math.abs(P[k].hi-fh(P[k].px))>1.5) sharp=false; if(!sharp) continue;
      for(let k=0;k<bad;k++){ P[k].lo=Math.max(y0,fl(P[k].px)); P[k].hi=Math.min(y1,fh(P[k].px)); } }
    const hB=hueDeg(B.c), chB=Math.max(...B.c)-Math.min(...B.c), dk=bg[0]+bg[1]+bg[2]-B.c[0]-B.c[1]-B.c[2];
    let pv=null; const fill=[]; for(const p of B.pts){ if(pv&&p.px-pv.px>1) for(let x=pv.px+1;x<p.px;x++){ const f=(x-pv.px)/(p.px-pv.px); fill.push({px:x,lo:pv.lo+f*(p.lo-pv.lo),hi:pv.hi+f*(p.hi-pv.hi)}); } fill.push(p); pv=p; }
    B.full=fill;
    const dm=Math.max(dk,...B.mates.map(o=>bg[0]+bg[1]+bg[2]-o.c[0]-o.c[1]-o.c[2]));
    for(let e=0;e<2;e++) for(let d=-3;d<=3;d++){ const x=e?fill[fill.length-1].px+d:fill[0].px-d; if(x<x0||x>x1) continue; const q=e?fill[fill.length-1]:fill[0]; for(let y=Math.max(y0,Math.round(q.lo)-2);y<=Math.min(y1,Math.round(q.hi)+2);y++){ const i=y*W+x, d2=bg[0]+bg[1]+bg[2]-rgba[4*i]-rgba[4*i+1]-rgba[4*i+2]; if(d2<(d>0?1.6*dm+20:1.15*dm+20)) bandMask[i]=1; } }
    for(let k=0;k<fill.length;k++){ const p=fill[k]; let lo=p.lo,hi=p.hi; for(let t=Math.max(0,k-2);t<=Math.min(fill.length-1,k+2);t++){ lo=Math.min(lo,fill[t].lo); hi=Math.max(hi,fill[t].hi); }
      for(let y=Math.max(y0,Math.round(lo)-3);y<=Math.min(y1,Math.round(hi)+3);y++){ const i=y*W+p.px, c=px(i), d2=bg[0]+bg[1]+bg[2]-c[0]-c[1]-c[2];
        if(near(i,B.c,13)||B.mates.some(o=>near(i,o.c,13))){ bandMask[i]=1; continue; }
        const edge=y<=p.lo+3||y>=p.hi-3||Math.abs(y-lo)<=3||Math.abs(y-hi)<=3; const ch=Math.max(...c)-Math.min(...c);
        if(edge&&d2<=1.75*dk+15&&(ch<14||chB<14||hueGap(hueDeg(c),hB)<25)) bandMask[i]=1;
        else if(d2<=1.25*dk+30&&(grid[i]||ch<=chB+12)&&(chB<14?ch<14:hueGap(hueDeg(c),hB)<20)) bandMask[i]=1; } } }
  for(let i=out.length-1;i>=0;i--) if(out[i].drop) out.splice(i,1);
  // where two bands cross, every mixed tint belongs to the bands, however small the patch
  for(let a=0;a<out.length;a++) for(let b=a+1;b<out.length;b++){ const A=out[a],B=out[b], mb=new Map(B.full.map(p=>[p.px,p])); const memo=new Map();
    for(const p of A.full){ const q=mb.get(p.px); if(!q) continue; const lo=Math.max(p.lo,q.lo)-3,hi=Math.min(p.hi,q.hi)+3; for(let y=Math.max(y0,Math.ceil(lo));y<=Math.min(y1,hi);y++){ const i=y*W+p.px; if(bandMask[i]) continue; const j=4*i,k=(rgba[j]>>1)<<14|(rgba[j+1]>>1)<<7|(rgba[j+2]>>1); let v=memo.get(k); if(v===undefined){ v=mixErr(px(i),A.c,B.c)<=14; memo.set(k,v); } if(v) bandMask[i]=1; } } }
  if(out.length>1){ const seg=(c,p,q)=>{ let a=0,b=0; for(let k=0;k<3;k++){ a+=(c[k]-p[k])*(q[k]-p[k]); b+=(q[k]-p[k])**2; } const t=b?Math.max(0,Math.min(1,a/b)):0; let e=0; for(let k=0;k<3;k++) e=Math.max(e,Math.abs(c[k]-p[k]-t*(q[k]-p[k]))); return e; }, is=q=>out.some(B=>B.A===q), K=[bg,...C.filter(q=>is(q)||q.of&&q.of.every(is)).map(q=>q.c)], memo=new Map(), I=new Uint8Array(W*H); for(const B of out) for(const p of B.full) for(let y=Math.max(y0,Math.round(p.lo)-2);y<=Math.min(y1,Math.round(p.hi)+2);y++) I[y*W+p.px]=1;
    for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++){ const i=y*W+x; if(!I[i]||bandMask[i]) continue; const j=4*i,k=(rgba[j]>>1)<<14|(rgba[j+1]>>1)<<7|(rgba[j+2]>>1); let v=memo.get(k); if(v===undefined){ const c=px(i); v=false; for(let a=0;a<K.length&&!v;a++) for(let b=a+1;b<K.length;b++) if(seg(c,K[a],K[b])<=9){ v=true; break; } memo.set(k,v); } if(v) bandMask[i]=1; } }
  // the soft rim of other ink on a band: a mixture of the band colour and the darker or stronger pixel beside it
  if(out.some(B=>Math.max(...B.c)-Math.min(...B.c)>=120)){ const is=q=>out.some(B=>B.A===q), K=C.filter(q=>(is(q)||q.of&&q.of.every(is))&&Math.max(...q.c)-Math.min(...q.c)>=120).map(q=>q.c), rim=[], In=new Uint8Array(W*H); for(const B of out) for(const p of B.full) for(let y=Math.max(y0,Math.round(p.lo)-1);y<=Math.min(y1,Math.round(p.hi)+1);y++) In[y*W+p.px]=1;
    for(let y=y0+2;y<=y1-2;y++) for(let x=x0+2;x<=x1-2;x++){ const i=y*W+x; if(!In[i]||bandMask[i]) continue; const c=px(i); let hit=false;
      for(let a=-2;a<=2&&!hit;a++) for(let b=-2;b<=2&&!hit;b++){ if(!a&&!b||a*a+b*b>5) continue; const j=i+a*W+b; if(bandMask[j]||maxDiff(rgba,4*j,c)<28) continue; const d=px(j); for(const B of K){ let u=0,v=0; for(let k=0;k<3;k++){ u+=(c[k]-B[k])*(d[k]-B[k]); v+=(d[k]-B[k])**2; } const t=v>3600?u/v:9; if(t<0.04||t>0.78) continue; let e=0; for(let k=0;k<3;k++) e=Math.max(e,Math.abs(c[k]-B[k]-t*(d[k]-B[k]))); if(e<=9+0.05*Math.sqrt(v)){ hit=true; break; } } }
      if(hit) rim.push(i); }
    for(const i of rim) bandMask[i]=1; }
  return {bands:out.filter(b=>!b.rect),mask:bandMask};
}
function hueDeg(c){ const [r,g,b]=c,mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn; if(!d) return 0; let h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4; h*=60; return h<0?h+360:h; }
function hueGap(a,b){ const d=Math.abs(a-b)%360; return d>180?360-d:d; }

function fillHoles(bits,w,h,maxS){ // close small rings (open markers) and small spots covered by other ink
  const out=bits.slice(), seen=new Uint8Array(w*h), st=[];
  for(let i=0;i<w*h;i++){ if(bits[i]||seen[i]) continue; const px=[]; let X0=1e9,X1=-1,Y0=1e9,Y1=-1; st.push(i); seen[i]=1;
    while(st.length){ const p=st.pop(), y=(p/w)|0, x=p-y*w; if(px.length<=maxS*maxS) px.push(p); if(x<X0)X0=x; if(x>X1)X1=x; if(y<Y0)Y0=y; if(y>Y1)Y1=y;
      if(x>0&&!bits[p-1]&&!seen[p-1]){seen[p-1]=1;st.push(p-1);} if(x<w-1&&!bits[p+1]&&!seen[p+1]){seen[p+1]=1;st.push(p+1);} if(y>0&&!bits[p-w]&&!seen[p-w]){seen[p-w]=1;st.push(p-w);} if(y<h-1&&!bits[p+w]&&!seen[p+w]){seen[p+w]=1;st.push(p+w);} }
    const bw=X1-X0+1,bh=Y1-Y0+1; if(X0>0&&Y0>0&&X1<w-1&&Y1<h-1&&bw<=maxS&&bh<=maxS&&Math.max(bw,bh)<=2.6*Math.min(bw,bh)+2) for(const p of px) out[p]=1; }
  return out;
}
function boundaryOf(bits,w,h){ const e=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=y*w+x; if(bits[i]&&(x===0||y===0||x===w-1||y===h-1||!bits[i-1]||!bits[i+1]||!bits[i-w]||!bits[i+w])) e[i]=1; } return e; }
function voteTemplate(bits,w,h,C,R){ // majority vote of the patches around the candidate centres
  const n=2*R+1, v=new Float32Array(n*n), use=C.length>60?C.filter((_,i)=>i%Math.ceil(C.length/60)===0):C;
  for(const c of use){ const X=Math.round(c.cx),Y=Math.round(c.cy); for(let y=-R;y<=R;y++) for(let x=-R;x<=R;x++){ const a=X+x,b=Y+y; if(a>=0&&b>=0&&a<w&&b<h&&bits[b*w+a]) v[(y+R)*n+x+R]++; } }
  const t=new Uint8Array(n*n); for(let k=0;k<n*n;k++) if(v[k]>=0.55*use.length) t[k]=1; return {t,n,R,use};
}
function templateFrom(bits,w,h,C,size,thin){
  const R=Math.ceil(size*0.5)+4; let {t,n,use}=voteTemplate(bits,w,h,C,R);
  if(!thin){ // cut off error bars and curves: keep what survives an opening
    const r=Math.max(1,Math.round(size*0.13)); const e=erodeLocal(t,n,n,r), o=new Uint8Array(n*n); let any=0;
    for(let y=0;y<n;y++) for(let x=0;x<n;x++) if(e[y*n+x]){ any=1; for(let b=-r;b<=r;b++) for(let a=-r;a<=r;a++){ const X=x+a,Y=y+b; if(X>=0&&Y>=0&&X<n&&Y<n) o[Y*n+X]=1; } }
    if(any){ // regrow tips by one step where the marker itself has them (diamonds, triangles, stars)
      const grow=Math.max(1,Math.round(size*0.05)); for(let g=0;g<grow;g++){ const c=o.slice(); for(let y=1;y<n-1;y++) for(let x=1;x<n-1;x++){ const i=y*n+x; if(!o[i]&&t[i]){ const side=(o[i-1]||o[i+1])&&(o[i-n]||o[i+n]||o[i-n-1]||o[i-n+1]||o[i+n-1]||o[i+n+1]); if(side) c[i]=1; } } o.set(c); } t=o; } }
  const bl=localBlobs(t,n,n,3).sort((a,b)=>b.n-a.n)[0]; if(!bl) return null;
  if(!thin) for(const ax of [0,1]){ const bw=bl.x1-bl.x0+1,bh=bl.y1-bl.y0+1, L=ax?bw:bh, B=ax?bh:bw; if(L<1.4*B||B<7) continue; const o=ax?bl.x0:bl.y0, wd=[]; for(let k=0;k<L;k++){ let u=1e9,v=-1,m=0; for(let q=0;q<B;q++) if(ax?t[(bl.y0+q)*n+o+k]:t[(o+k)*n+bl.x0+q]){ m++; if(q<u)u=q; if(q>v)v=q; } wd.push(m?v-u+1:0); }
    const z=wd.filter(v=>v>0).sort((a,b)=>a-b), st=z[Math.floor(0.15*z.length)]; if(!st||st>0.4*B) continue; const T0=Math.max(st+1.5,1.5*st), G=[]; let s=-1; for(let k=0;k<=L;k++){ const f=k<L&&wd[k]>=T0; if(f&&s<0) s=k; if(!f&&s>=0){ let a=0; for(let q=s;q<k;q++) a+=wd[q]; G.push({s,e:k-1,a}); s=-1; } } if(!G.length) continue; G.sort((a,b)=>b.a-a.a); const g=G[0]; if(g.e-g.s+1<0.45*B) continue;
    const grow=(e,d)=>{ const q=e-3*d; if(q<0||q>=L) return 0; const m=(wd[q]-wd[e])/3; if(m<0.35||wd[e]>0.55*B) return 0; return Math.min(st+2,Math.max(0,Math.round((wd[e]-1)/m))); }; const e0=Math.max(0,g.s-grow(g.s,-1)), e1=Math.min(L-1,g.e+grow(g.e,1)); if(e1-e0+1>1.35*B) continue; if(ax){ bl.x1=o+e1; bl.x0=o+e0; } else { bl.y1=o+e1; bl.y0=o+e0; } }
  const cx=(bl.x0+bl.x1)/2, cy=(bl.y0+bl.y1)/2, P=[],E=[]; const ed=boundaryOf(t,n,n);
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) if(t[y*n+x]&&x>=bl.x0&&x<=bl.x1&&y>=bl.y0&&y<=bl.y1){ P.push([x-R,y-R]); if(ed[y*n+x]) E.push([x-R,y-R]); }
  // agreement of the individual patches with the template (curve fragments do not agree)
  let q=0; for(const c of use){ const X=Math.round(c.cx),Y=Math.round(c.cy); let hit=0,ring=0,rn=0; for(const [x,y] of P){ const a=X+x,b=Y+y; if(a>=0&&b>=0&&a<w&&b<h&&bits[b*w+a]) hit++; }
    for(let y=-R;y<=R;y++) for(let x=-R;x<=R;x++){ if(t[(y+R)*n+x+R]) continue; const far=!(x>-R&&t[(y+R)*n+x+R-1])&&!(x<R&&t[(y+R)*n+x+R+1])&&!(y>-R&&t[(y+R-1)*n+x+R])&&!(y<R&&t[(y+R+1)*n+x+R]); if(!far) continue; rn++; const a=X+x,b=Y+y; if(a>=0&&b>=0&&a<w&&b<h&&bits[b*w+a]) ring++; }
    q+=hit/P.length-0.6*ring/Math.max(1,rn); }
  return {P,E,ox:cx-R,oy:cy-R,bw:bl.x1-bl.x0+1,bh:bl.y1-bl.y0+1,q:q/use.length,thin};
}
function consistentSet(B,minN){ // largest group of blobs of about the same size
  let best=[]; for(const b of B.length>80?B.filter((_,i)=>i%Math.ceil(B.length/80)===0):B){ const g=B.filter(c=>Math.abs(c.bw-b.bw)<=Math.max(2,0.2*b.bw)&&Math.abs(c.bh-b.bh)<=Math.max(2,0.2*b.bh)); if(g.length>best.length) best=g; } return best.length>=minN?best:null; }
function dashLike(B,iw){ // dots and dashes of a broken line: many small pieces, evenly and closely spaced
  if(B.length<9) return false; const s=median(B.map(b=>Math.min(b.bw,b.bh))); if(s>0.02*iw) return false;
  const nn=B.map(b=>{ let d=1e9; for(const c of B) if(c!==b){ const gx=Math.max(0,c.x0-b.x1,b.x0-c.x1), gy=Math.max(0,c.y0-b.y1,b.y0-c.y1); d=Math.min(d,Math.hypot(gx,gy)); } return d; }).sort((a,b)=>a-b);
  const m=nn[nn.length>>1], sp=nn[Math.floor(nn.length*0.75)]-nn[Math.floor(nn.length*0.25)]; return m<=2.4*s+2&&sp<=0.9*s+3; }
function symRef(iw){ return S.grid&&S.grid.img?Math.max(iw,Math.min(2*iw,0.5*S.grid.img.naturalWidth*S.scale)):iw; } // symbols in a figure with many plots are large for the size of one plot
function markerModel(bits,w,h,iw,minSize){
  iw=symRef(iw); const maxS=Math.max(14,0.075*iw), cand=[]; const F=fillHoles(bits,w,h,Math.round(maxS));
  const wrap=b=>({...b,bw:b.x1-b.x0+1,bh:b.y1-b.y0+1});
  const comps=localBlobs(F,w,h,4).map(wrap), tot=comps.reduce((t,c)=>t+c.n,0)||1;
  const small=comps.filter(c=>Math.max(c.bw,c.bh)<=0.05*iw); if(small.length>=9){ const s0=small.map(c=>Math.min(c.bw,c.bh)).sort((a,b)=>a-b), sm=s0[s0.length>>1], D=small.filter(c=>Math.min(c.bw,c.bh)<=1.5*sm);
    if(D.length>=9&&dashLike(D,iw)){ if(comps.length-D.length<3) return null; const S2=new Set(D); for(const c of D) for(let y=c.y0;y<=c.y1;y++) for(let x=c.x0;x<=c.x1;x++) F[y*w+x]=0; for(let k=comps.length-1;k>=0;k--) if(S2.has(comps[k])) comps.splice(k,1); } }
  const iso=comps.filter(c=>Math.max(c.bw,c.bh)<=maxS&&Math.max(c.bw,c.bh)>=Math.max(4,minSize)&&Math.min(c.bw,c.bh)>=0.45*Math.max(c.bw,c.bh));
  const g0=consistentSet(iso,3);
  if(g0&&!dashLike(g0,iw)){ const s=median(g0.map(b=>Math.max(b.bw,b.bh))), dens=median(g0.map(b=>b.n/(b.bw*b.bh))); const deep=inkDepth(F,w,h), dg=median(g0.map(b=>{ let m=0; for(let y=b.y0;y<=b.y1;y++) for(let x=b.x0;x<=b.x1;x++) if(deep[y*w+x]>m) m=deep[y*w+x]; return m/Math.min(b.bw,b.bh); })); const T=templateFrom(F,w,h,g0,s,dens<0.42&&dg<0.26); if(T) cand.push({T,n:g0.length,share:g0.reduce((t,c)=>t+c.n,0)/tot,iso:true}); }
  for(let r=1;r<=8;r++){ const B=localBlobs(erodeLocal(F,w,h,r),w,h,1).map(b=>({...wrap(b),bw:b.x1-b.x0+1+2*r,bh:b.y1-b.y0+1+2*r})); if(!B.length) break; if(B.length<2) continue; /* a line still holds everything together */
    const ok=B.filter(b=>Math.max(b.bw,b.bh)<=maxS&&Math.min(b.bw,b.bh)>=0.5*Math.max(b.bw,b.bh)&&Math.max(b.bw,b.bh)>=Math.max(4,minSize)); const g=consistentSet(ok,3); if(!g) continue;
    if(dashLike(g.map(b=>({...b,x0:b.x0-r,x1:b.x1+r,y0:b.y0-r,y1:b.y1+r})),iw)) continue;
    const s=median(g.map(b=>Math.max(b.bw,b.bh))); if(s<2*r+1.5) continue; const T=templateFrom(F,w,h,g,s,false); if(!T||Math.min(T.bw,T.bh)<0.4*Math.max(T.bw,T.bh)) continue;
    cand.push({T,n:g.length,share:g.length/B.length,r}); }
  for(const c of cand){ c.sc=c.T.q*Math.min(1,0.45+c.n/14)*(0.55+0.45*Math.min(1,c.share))*(c.iso?1.05:1); c.ok=c.T.q>=(c.iso?0.6:0.66)&&c.T.P.length>=9&&c.sc>=0.34; }
  const L=cand.filter(c=>c.ok).sort((a,b)=>b.sc-a.sc).map(c=>({...c,F})); return L.length?L:null;
}
function placeMarkers(M,w,h,ink){
  const {T,F}=M, sub=(a,n)=>a.length<=n?a:a.filter((_,i)=>Math.floor(i*n/a.length)!==Math.floor((i-1)*n/a.length)||i===0), P=sub(T.P,140), E=sub(T.E,70);
  const Fd=T.thin?dilate1(F,w,h):F, eb=dilate1(boundaryOf(F,w,h),w,h), list=[]; const size=Math.max(T.bw,T.bh);
  const lim=T.thin?0.86:1-Math.max(0.12,Math.min(0.26,1.5/Math.min(T.bw,T.bh)));
  for(let y=-2;y<h+2;y++) for(let x=-2;x<w+2;x++){ const i=y*w+x; let miss=0,occ=0; const maxMiss=(1-lim)*P.length;
    // quick look at a few points first
    let bad=0; for(let k=0;k<P.length;k+=17){ const a=x+P[k][0],b=y+P[k][1]; if(!(a>=0&&b>=0&&a<w&&b<h)||(!Fd[b*w+a]&&!ink[b*w+a])) bad++; } if(bad>2) continue;
    for(const p of P){ const a=x+p[0],b=y+p[1]; if(a<0||b<0||a>=w||b>=h){ occ++; continue; } const k=b*w+a; if(!Fd[k]){ if(ink[k]) occ++; else if(++miss>maxMiss) break; } }
    if(miss>maxMiss||occ>0.5*P.length) continue; const cov=1-miss/(P.length-occ); if(cov<lim) continue;
    let e=0,en=0; for(const p of E){ const a=x+p[0],b=y+p[1]; if(a<0||b<0||a>=w||b>=h) continue; const k=b*w+a; if(ink[k]&&!F[k]) continue; en++; if(eb[k]) e++; } if(en<0.3*E.length) continue;
    list.push({x,y,s:cov+0.8*e/en-0.35*occ/P.length,e:e/en}); }
  list.sort((a,b)=>b.s-a.s); const used=new Uint8Array(w*h), pts=[]; const top=list.length?list[Math.min(list.length-1,5)].s:0;
  const near=new Map(), key=(x,y)=>Math.floor(x/size)+','+Math.floor(y/size); let lastS=0;
  for(const c of list){ if(c.s<Math.min(1.35,top-0.32)) break;
    let q=null; for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++) for(const p of near.get((Math.floor(c.x/size)+a)+','+(Math.floor(c.y/size)+b))||[]){ const d=Math.hypot(p.x-c.x,p.y-c.y); if(d<Math.max(1.6,0.16*size)) q=p; }
    if(q){ if(c.s>=q.s-0.03){ q.sx+=c.x; q.sy+=c.y; q.m++; } continue; }
    let un=0,t=0; for(const p of P){ const a=c.x+p[0],b=c.y+p[1]; if(a<0||b<0||a>=w||b>=h) continue; const k=b*w+a; if(!F[k]) continue; t++; if(!used[k]) un++; }
    const over=1-un/Math.max(1,t); if(t<0.4*P.length||un/Math.max(1,t)<(c.e>0.75?0.2:0.36)||(over>0.15&&c.e<0.5)) continue;
    const n={x:c.x,y:c.y,s:c.s,e:c.e,sx:c.x,sy:c.y,m:1}; pts.push(n); const k=key(c.x,c.y); if(!near.has(k)) near.set(k,[]); near.get(k).push(n);
    for(const p of T.P) for(let d=0;d<5;d++){ const a=c.x+p[0]+[0,1,-1,0,0][d],b=c.y+p[1]+[0,0,0,1,-1][d]; if(a>=0&&b>=0&&a<w&&b<h) used[b*w+a]=1; } }
  return {pts:pts.map(p=>({x:p.sx/p.m+T.ox,y:p.sy/p.m+T.oy,ax:p.x,ay:p.y,s:p.s,e:p.e})),used};
}
function textRows(bits,w,h){ // rows of letters: even strokes, lopsided and different shapes, on one line
  const C=localBlobs(bits,w,h,5).map(b=>({...b,bw:b.x1-b.x0+1,bh:b.y1-b.y0+1})), g=C.filter(c=>c.bh>=8&&c.bh<=0.075*h&&c.bw<=0.09*w&&c.bh>=0.3*c.bw); if(g.length<3||g.length>900) return [];
  for(const c of g){ let mis=0; const at=(x,y)=>x>=c.x0&&x<=c.x1&&y>=c.y0&&y<=c.y1&&bits[y*w+x]; let th=0; for(let y=c.y0;y<=c.y1;y++) for(let x=c.x0;x<=c.x1;x++){ if(!at(x,y)) continue; const m=c.x0+c.x1-x; if(!at(m,y)&&!at(m-1,y)&&!at(m+1,y)) mis++; let s=1; while(s<30&&at(x+s,y)&&at(x,y+s)&&at(x+s,y+s)) s++; if(s>th) th=s; } c.asym=mis/c.n; c.th=th; }
  g.sort((a,b)=>a.x0-b.x0); const par=g.map((_,i)=>i), f=i=>par[i]===i?i:(par[i]=f(par[i]));
  for(let i=0;i<g.length;i++) for(let j=i+1;j<g.length;j++){ const a=g[i],b=g[j],H=Math.max(a.bh,b.bh); if(b.x0-a.x1>2.1*H) continue; const ov=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0), s=Math.min(a.bh,b.bh); if(ov>0.5*s&&(H<2.2*s||(H<3.2*s&&ov>=0.9*(s-1)))) par[f(j)]=f(i); }
  const m=new Map(); g.forEach((c,i)=>{ const r=f(i); if(!m.has(r)) m.set(r,[]); m.get(r).push(c); }); const out=[];
  for(const L0 of m.values()){ if(L0.length<3) continue; const top=Math.max(...L0.map(c=>c.bh)), big=L0.filter(c=>c.bh>=0.55*top), L=big.length>=3?big:L0; const H=median(L.map(c=>c.bh)), y0=Math.min(...L.map(c=>c.y0)),y1=Math.max(...L.map(c=>c.y1)),x0=Math.min(...L0.map(c=>c.x0)),x1=Math.max(...L0.map(c=>c.x1)); if(y1-y0>2.3*H||x1-x0<1.8*H) continue;
    const as=L.filter(c=>c.asym>0.22).length; if(as<2||as<0.3*L.length) continue; const th=L.map(c=>c.th).sort((a,b)=>a-b), tm=th[th.length>>1]; if(tm>0.42*H||th[Math.floor(th.length*0.85)]>2.4*tm+1) continue;
    const cv=k=>{ const v=L.map(c=>c[k]),u=v.reduce((s,q)=>s+q,0)/v.length; return Math.sqrt(v.reduce((s,q)=>s+(q-u)**2,0)/v.length)/u; }; if(cv('bw')<0.13&&cv('n')<0.13) continue; const base=median(L.map(c=>c.y1)); if(L.filter(c=>Math.abs(c.y1-base)<=0.28*H).length<0.5*L.length) continue;
    if(L0.some(c=>c.th>=0.62*c.bh&&c.th>2.2*tm&&c.bh>0.4*H&&c.asym<0.15&&c.bw<1.4*c.bh)) continue; // a solid dot in the row: data
    out.push({x0:Math.max(0,Math.round(x0-0.9*H)),x1:Math.min(w-1,Math.round(x1+0.9*H)),y0:Math.max(0,Math.round(y0-0.45*H)),y1:Math.min(h-1,Math.round(y1+0.35*H)),H,L}); }
  return out; }
function bestMarkers(L,w,h,ink){ // try the likeliest shapes; the right one explains the most ink
  const gain=(T,r,F)=>{ let n=0; const s=new Uint8Array(w*h); for(const p of r.pts) for(const q of T.P){ const a=p.ax+q[0],b=p.ay+q[1]; if(a<0||b<0||a>=w||b>=h) continue; const k=b*w+a; if(!s[k]){ s[k]=1; n+=F[k]?1:-1; } } return n; };
  let best=null; const top=L[0].sc, seen=[]; const go=M=>{ const r=placeMarkers(M,w,h,ink); if(!r.pts.length) return null; const g=gain(M.T,r,M.F)*M.T.q*(0.6+0.4*Math.min(1,M.sc/top))*(1-0.9*stacked(M,r)); return {M,r,g}; };
  const stacked=(M,r)=>{ let n=0; for(const p of r.pts) if(r.pts.some(q=>{ const dy=Math.abs(q.y-p.y); if(q===p||Math.abs(q.x-p.x)>2||dy<0.6*M.T.bh||dy>0.35*h) return false; const X=Math.round((p.x+q.x)/2),a=Math.round(Math.min(p.y,q.y)),b=Math.round(Math.max(p.y,q.y)); let k=0; for(let y=a;y<=b;y++) if(M.F[y*w+X]||M.F[y*w+X-1]||M.F[y*w+X+1]) k++; return k>=0.95*(b-a+1); })) n++; return n/r.pts.length; };
  for(const M of L){ if(seen.length>=4||M.sc<0.55*top) break; if(seen.some(q=>Math.abs(q.T.bw-M.T.bw)<=1&&Math.abs(q.T.bh-M.T.bh)<=1)) continue; seen.push(M); const v=go(M); if(v&&(!best||v.g>best.g)) best=v; }
  if(best&&best.r.pts.length>=3){ const {M,r}=best, T=templateFrom(M.F,w,h,r.pts.map(p=>({cx:p.x,cy:p.y})),Math.max(M.T.bw,M.T.bh)+2,M.T.thin); if(T&&T.q>=0.95*M.T.q&&T.P.length>=9){ const v=go({...M,T}); if(v&&v.g>1.02*best.g) best=v; } }
  return best; }
function inkDepth(bits,w,h){ // distance of every ink pixel to the nearest paper pixel (exact in rows and columns)
  const INF=1e6, g=new Float32Array(w*h), d=new Float32Array(w*h); for(let x=0;x<w;x++){ let k=1; for(let y=0;y<h;y++){ k=bits[y*w+x]?k+1:0; g[y*w+x]=k?k-1:0; if(!bits[y*w+x]) k=0; } k=1; for(let y=h-1;y>=0;y--){ if(!bits[y*w+x]){ k=0; g[y*w+x]=0; } else { k++; g[y*w+x]=Math.min(g[y*w+x]||INF,k-1); } } }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=y*w+x; if(!bits[i]) continue; let b=g[i]*g[i]; for(let k=1;k*k<b;k++){ const l=x-k>=0?g[i-k]:0, r=x+k<w?g[i+k]:0; const v=k*k+Math.min(l*l,r*r); if(v<b) b=v; } d[i]=Math.sqrt(b); }
  return d; }
function strokeDepth(bits,w,h){ // straight distance of every ink pixel to the nearest paper pixel, the same for flat, steep and slanted strokes
  const INF=1e4, g=new Float32Array(w*h), d=new Float32Array(w*h); for(let x=0;x<w;x++){ let k=INF; for(let y=0;y<h;y++){ const i=y*w+x; k=bits[i]?k+1:0; g[i]=k; } k=INF; for(let y=h-1;y>=0;y--){ const i=y*w+x; k=bits[i]?k+1:0; if(k<g[i]) g[i]=k; } }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=y*w+x; if(!bits[i]) continue; let b=Math.min(g[i],60)**2; for(let k=1;k*k<b;k++){ const l=x-k>=0?g[i-k]:INF, r=x+k<w?g[i+k]:INF, m=l<r?l:r, v=k*k+m*m; if(v<b) b=v; } d[i]=Math.sqrt(b); }
  return d; }
function fillPinholes(bits,w,h){ // specks of paper inside a printed dot
  const hr=new Uint16Array(w*h), st=new Uint32Array(200); let ink=0; for(let y=0;y<h;y++) for(let x=0;x<w;){ if(!bits[y*w+x]){ x++; continue; } let q=x; while(q<w&&bits[y*w+q]) q++; for(let k=x;k<q;k++) hr[y*w+k]=Math.min(65000,q-x); x=q; } for(let x=0;x<w;x++) for(let y=0;y<h;){ if(!bits[y*w+x]){ y++; continue; } let q=y; while(q<h&&bits[q*w+x]) q++; for(let k=y;k<q;k++){ st[Math.min(199,Math.min(q-y,hr[k*w+x]))]++; ink++; } y=q; }
  let pen=1,c=0; for(let k=1;k<200;k++){ c+=st[k]; if(c>=0.3*ink){ pen=k; break; } } const lim=Math.max(2,Math.round(1.2*pen*pen)), cand=[], out=bits.slice(), seen=new Uint8Array(w*h);
  for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const i0=y*w+x; if(bits[i0]||seen[i0]||!bits[i0-1]||!bits[i0-w]) continue; const q=[i0]; seen[i0]=1; let ok=true; for(let k=0;k<q.length&&ok;k++){ const i=q[k],X=i%w; if(q.length>lim||X<1||X>w-2||i<w||i>=w*(h-1)){ ok=false; break; } for(const j of [i-1,i+1,i-w,i+w]) if(!bits[j]&&!seen[j]){ seen[j]=1; q.push(j); } } if(ok&&q.length<=lim){ cand.push(q); for(const i of q) out[i]=1; } }
  if(cand.length){ const d=inkDepth(out,w,h); for(const q of cand){ let m=0; for(const i of q) for(let b=-4;b<=4;b+=2) for(let a=-4;a<=4;a+=2) m=Math.max(m,d[i+b*w+a]||0); const xs=q.map(i=>i%w), ys=q.map(i=>(i-i%w)/w), bw=Math.max(...xs)-Math.min(...xs)+1, bh=Math.max(...ys)-Math.min(...ys)+1; if(q.length>Math.max(2,0.06*Math.PI*m*m)||(q.length>2&&bw>=2*bh&&q.length>0.045*Math.PI*m*m)) for(const i of q) out[i]=0; } } // the loop of a letter stays open
  return out; }
function dropFalseDots(pts,bits0,w,h){ // pieces of an arrow, a curve or a letter that are nearly as thick as a dot
  if(pts.length<8) return pts; const bits=fillPinholes(bits0,w,h), d=inkDepth(bits,w,h), D=pts.map(p=>{ let m=0; const X=Math.round(p.x),Y=Math.round(p.y); for(let b=-3;b<=3;b++) for(let a=-3;a<=3;a++) if(X+a>=0&&X+a<w&&Y+b>=0&&Y+b<h) m=Math.max(m,d[(Y+b)*w+X+a]); return m; }), md=median(D), sz=2*md;
  const solid=D.filter(v=>v>=0.86*md).length>=0.85*pts.length&&md>=3.5, bad=pts.map((p,i)=>solid&&D[i]<0.78*md); if(solid) pts.forEach((p,i)=>{ if(D[i]<0.86*md) p.faint=true; });
  // rows of writing: pieces side by side, several of them without a dot
  const C=localBlobs(bits,w,h,4).map(c=>({...c,bw:c.x1-c.x0+1,bh:c.y1-c.y0+1})).filter(c=>c.bh>=0.8*sz&&c.bh<=3.4*sz&&c.bw>=0.25*sz&&c.bw<=4*sz).sort((a,b)=>a.x0-b.x0); for(const c of C) c.own=pts.filter(p=>p.x>=c.x0-1&&p.x<=c.x1+1&&p.y>=c.y0-1&&p.y<=c.y1+1).length;
  const par=C.map((_,i)=>i), root=i=>{ while(par[i]!==i) i=par[i]; return i; }; for(let i=0;i<C.length;i++) for(let j=i+1;j<C.length&&C[j].x0<C[i].x1+3*sz;j++){ const a=C[i],b=C[j], o=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0); if(o>=0.6*Math.max(a.bh,b.bh)&&Math.abs(a.bh-b.bh)<=0.3*Math.max(a.bh,b.bh)) par[root(j)]=root(i); }
  const R=new Map(); C.forEach((c,i)=>{ const r=root(i); if(!R.has(r)) R.set(r,[]); R.get(r).push(c); });
  for(const L of R.values()){ const free=L.filter(c=>!c.own).length; if(L.length<3||free<2||free<0.4*L.length) continue; pts.forEach((p,i)=>{ if(L.some(c=>c.own&&p.x>=c.x0-1&&p.x<=c.x1+1&&p.y>=c.y0-1&&p.y<=c.y1+1)) bad[i]=true; }); }
  if(S.debug) S.dfd=pts.map((p,i)=>({p:[p.x|0,p.y|0],d:+D[i].toFixed(1),bad:bad[i]})).filter(q=>q.bad).concat([{md,solid}]); const n=bad.filter(Boolean).length; return n&&n<=0.3*pts.length?pts.filter((_,i)=>!bad[i]):pts; }
let DBG_DOTS=null;
function solidDots(bits0,w,h){ const bits=fillPinholes(bits0,w,h); // look at every small box of the plot: a dot is where a disc of the common dot size fits inside the ink
  const d=inkDepth(bits,w,h), stroke=[]; for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const i=y*w+x; if(d[i]>=1&&((d[i]>=d[i-1]&&d[i]>=d[i+1])||(d[i]>=d[i-w]&&d[i]>=d[i+w]))) stroke.push(d[i]); }
  if(stroke.length<20) return null; const box=Math.max(6,Math.round(0.008*w)), pk=[];
  for(let by=0;by<h;by+=box) for(let bx=0;bx<w;bx+=box){ let m=0,px=0,py=0; for(let y=by;y<Math.min(h,by+box);y++) for(let x=bx;x<Math.min(w,bx+box);x++){ const v=d[y*w+x]; if(v>m){ m=v; px=x; py=y; } } if(m<2.6) continue;
    const r=Math.max(2,Math.ceil(0.9*m)); let top=true; for(let y=Math.max(0,py-r);y<=Math.min(h-1,py+r)&&top;y++) for(let x=Math.max(0,px-r);x<=Math.min(w-1,px+r);x++) if(d[y*w+x]>m||(d[y*w+x]===m&&(y<py||(y===py&&x<px))&&Math.hypot(x-px,y-py)<0.9*m)){ top=false; break; } if(top) pk.push({x:px,y:py,m}); }
  if(pk.length<3) return null; const s=stroke.sort((a,b)=>a-b)[Math.floor(stroke.length*0.35)];
  // pen stroke: the shorter of the two runs through each ink pixel
  const hr=new Uint16Array(w*h), st=new Uint32Array(200); let ink=0; for(let y=0;y<h;y++) for(let x=0;x<w;){ if(!bits[y*w+x]){ x++; continue; } let q=x; while(q<w&&bits[y*w+q]) q++; for(let k=x;k<q;k++) hr[y*w+k]=q-x; x=q; } for(let x=0;x<w;x++) for(let y=0;y<h;){ if(!bits[y*w+x]){ y++; continue; } let q=y; while(q<h&&bits[q*w+x]) q++; for(let k=y;k<q;k++){ st[Math.min(199,Math.min(q-y,hr[k*w+x]))]++; ink++; } y=q; }
  let pen=1; { let c=0; for(let k=1;k<200;k++){ c+=st[k]; if(c>=0.3*ink){ pen=k; break; } } }
  // how much of a circle around the peak is ink: a dot fills it, a bar end or a letter does not
  const fillAt=(p,R)=>{ let n=0,t=0; const r=Math.ceil(R); for(let y=-r;y<=r;y++) for(let x=-r;x<=r;x++){ if(x*x+y*y>R*R) continue; t++; const X=p.x+x,Y=p.y+y; if(X>=0&&Y>=0&&X<w&&Y<h&&bits[Y*w+X]) n++; } return n/t; };
  const mx=Math.max(...pk.map(p=>p.m)); let best=null; const tab=[]; for(let R=Math.max(2.6,0.98*pen);R<=Math.min(mx+1,0.05*w);R+=0.35){ const n=pk.filter(p=>p.m>=0.72*R&&fillAt(p,R)>=0.93).length; tab.push([+R.toFixed(1),n]); if(n>=3&&(!best||n*R**4>best.v)) best={v:n*R**4,n,m:R}; }
  if(DBG_DOTS) DBG_DOTS.push({pen,best,tab}); if(!best) return null; const R=best.m, D=[];
  { // second pass over all boxes: place dots one at a time, each must cover ink of its own (touching dots, dots under their caps)
    const c=[]; for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const v=d[y*w+x]; if(v<0.7*R) continue; const f=fillAt({x,y},0.92*R); if(f>=0.93) c.push({x,y,m:v,f:f+0.12*Math.min(1.1,v/R)}); } c.sort((a,b)=>b.f-a.f||b.m-a.m);
    const own=new Uint8Array(w*h), rr=Math.ceil(R); for(const p of c){ if(D.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<1.12*R)) continue; let t=0,n=0; for(let y=-rr;y<=rr;y++) for(let x=-rr;x<=rr;x++){ if(x*x+y*y>R*R) continue; const X=p.x+x,Y=p.y+y; if(X<0||Y<0||X>=w||Y>=h) continue; t++; if(bits[Y*w+X]&&!own[Y*w+X]) n++; } if(n<0.55*t) continue; D.push(p); for(let y=-rr;y<=rr;y++) for(let x=-rr;x<=rr;x++) if(x*x+y*y<=R*R){ const X=p.x+x,Y=p.y+y; if(X>=0&&Y>=0&&X<w&&Y<h) own[Y*w+X]=1; } if(D.length>4000) break; } }
  if(D.length<3) return null;
  let chain=0; for(const p of D){ let c=0; for(const q of D){ if(p===q) continue; const L=Math.hypot(p.x-q.x,p.y-q.y); if(L>4*R||L<1.2*R) continue; let mn=9e9; for(let t=0;t<=8;t++) mn=Math.min(mn,d[Math.round(p.y+(q.y-p.y)*t/8)*w+Math.round(p.x+(q.x-p.x)*t/8)]); if(mn>=0.86*R) c++; } if(c) chain++; } if(chain>0.35*D.length) return null; // a thick line, not dots
  const pts=D.map(p=>{ let sx=0,sy=0,n=0; const r=Math.ceil(0.6*R); for(let y=Math.max(0,p.y-r);y<=Math.min(h-1,p.y+r);y++) for(let x=Math.max(0,p.x-r);x<=Math.min(w-1,p.x+r);x++){ const v=d[y*w+x]-0.62*p.m; if(v>0){ sx+=v*x; sy+=v*y; n+=v; } } return {x:sx/n,y:sy/n,m:p.m,x0:p.x,y0:p.y}; });
  // dots that touch: share the ink between them and take each one's own middle
  const cl=pts.map((p,i)=>pts.some((q,j)=>j!==i&&Math.hypot(q.x0-p.x0,q.y0-p.y0)<2.4*R)); for(const [i,p] of pts.entries()) if(cl[i]){ p.x=p.x0; p.y=p.y0; }
  for(let it=0;it<14;it++){ const nx=pts.map((p,i)=>{ if(!cl[i]) return null; const near=pts.filter((q,j)=>j!==i&&Math.hypot(q.x-p.x,q.y-p.y)<2.6*R); let sx=0,sy=0,n=0; const r=Math.ceil(1.08*R); for(let y=-r;y<=r;y++) for(let q=-r;q<=r;q++){ const X=Math.round(p.x)+q,Y=Math.round(p.y)+y,D0=Math.hypot(X-p.x,Y-p.y); if(D0>1.08*R||X<0||Y<0||X>=w||Y>=h||!bits[Y*w+X]) continue; if(near.some(o=>Math.hypot(X-o.x,Y-o.y)<D0)) continue; sx+=X; sy+=Y; n++; } if(!n) return null;
      // the part hidden behind the neighbour counts as filled, so the middle is not pushed away
      let gx=0,gy=0,g=0; for(let y=-r;y<=r;y++) for(let q=-r;q<=r;q++){ const X=Math.round(p.x)+q,Y=Math.round(p.y)+y,D0=Math.hypot(X-p.x,Y-p.y); if(D0>1.08*R||near.some(o=>Math.hypot(X-o.x,Y-o.y)<D0)) continue; gx+=X; gy+=Y; g++; } return [p.x+(sx/n-gx/g)*1.6,p.y+(sy/n-gy/g)*1.6]; }); pts.forEach((p,i)=>{ if(nx[i]&&Math.hypot(nx[i][0]-p.x0,nx[i][1]-p.y0)<0.8*R){ p.x=nx[i][0]; p.y=nx[i][1]; } }); }
  // the error bar of a touching dot shows its true x
  for(const [i,p] of pts.entries()) if(cl[i]){ const st=[]; for(const s of [-1,1]) for(let t=1.35*R;t<=2.3*R;t+=1){ const y=Math.round(p.y+s*t); if(y<0||y>=h) continue; let run=-1; const xa=Math.round(p.x-0.95*R),xb=Math.round(p.x+0.95*R); for(let x=Math.max(1,xa-2);x<=Math.min(w-2,xb+3);x++){ const on=bits[y*w+x]; if(on&&run<0) run=x; if(!on&&run>=0){ const m=(run+x-1)/2; if(x-run<=0.95*R&&m>=xa&&m<=xb&&bits[y*w+run-1]===0&&!pts.some((q,j)=>j!==i&&Math.abs(q.x-m)<0.45*R&&Math.abs(q.y-p.y)<6*R)) st.push(m); run=-1; } } }
    if(st.length<4) continue; const m=median(st); if(st.filter(v=>Math.abs(v-m)<=1.2).length<0.7*st.length||Math.abs(m-p.x)<0.12*R) continue; let b=[]; for(let y=Math.round(p.y-0.6*R);y<=p.y+0.6*R;y++) b.push([fillAt({x:Math.round(m),y},0.95*R),y]); const mxf=Math.max(...b.map(q=>q[0])); if(mxf<0.85) continue; b=b.filter(q=>q[0]>=mxf-0.01); p.x=m; p.y=b.reduce((s,q)=>s+q[1],0)/b.length; }
  // error-bar caps that sit on the dot itself fill its corners
  const at=(x,y)=>{ x=Math.round(x); y=Math.round(y); return x>=0&&y>=0&&x<w&&y<h&&bits[y*w+x]; }; for(const p of pts) for(const s of [-1,1]){ let l=0,miss=0; for(let t=0.72*R;t<=1.9*R;t+=1){ if(at(p.x-0.78*R,p.y+s*t)&&at(p.x+0.78*R,p.y+s*t)) { l=t; miss=0; } else if(++miss>2) break; } if(l>=0.78*R) p[s<0?'capU':'capD']=Math.max(l-1,0.6*R); }
  return {R,pts,s}; }
function mergeDots(bm,D,w,h){ // shape matches and dots must agree: drop matches without a dot, add dots without a match
  const R=D.R, T0=bm&&bm.M.T, area=T0?T0.bw*T0.bh:0, filled=T0&&!T0.thin&&T0.P.length>=0.5*area; if(T0&&!filled&&area>(1.7*R)**2) return bm;
  const has=(p,L,k)=>L.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<k*R), old=bm?bm.r.pts:[]; const keep=old.filter(p=>has(p,D.pts,1)), add=D.pts.filter(p=>!has(p,old,1.1)); const wrong=old.length-keep.length+add.length;
  const rnd=!T0||(T0.bw<=2.5*R+1.5)||area<(1.7*R)**2; if(T0&&!rnd&&wrong<Math.max(2,0.05*old.length)) return bm; if(T0&&!rnd&&D.pts.length<0.6*old.length) return bm;
  const T=rnd?(()=>{ const r=Math.max(2,R), P=[]; for(let y=-Math.ceil(r);y<=r;y++) for(let x=-Math.ceil(r);x<=r;x++) if(x*x+y*y<=r*r) P.push([x,y]); return {P,bw:2*r+1,bh:2*r+1,q:1,thin:false}; })():T0;
  const pts=(rnd?D.pts:[...keep,...add]).map(p=>({x:p.x,y:p.y,ax:Math.round(p.x),ay:Math.round(p.y),s:p.s||1.5,e:p.e||0.9,capU:p.capU,capD:p.capD})); const used=new Uint8Array(w*h); for(const p of pts) for(const q of T.P){ const a=p.ax+q[0],b=p.ay+q[1]; if(a>=0&&b>=0&&a<w&&b<h) used[b*w+a]=1; }
  return {M:{...(bm?bm.M:{}),T,sc:bm?bm.M.sc:1},r:{pts,used},dots:rnd,g:1}; }
function tidyMarkers(M,r,w,h,bits){ const T=M.T, P=T.P, area=T.bw*T.bh; { const S1=new Set(P.map(q=>q+'')); let mx=0,my=0; for(const q of P){ if(!S1.has((-q[0])+','+q[1])) mx++; if(!S1.has(q[0]+','+(-q[1]))) my++; } T.tri=my>0.22*P.length; T.triX=mx>0.22*P.length; } if(T.thin||P.length<0.55*area||P.length<20) return;
  const cov=(x,y)=>{ let n=0; for(const q of P){ const a=x+q[0],b=y+q[1]; if(a>=0&&b>=0&&a<w&&b<h&&bits[b*w+a]) n++; } return n/P.length; };
  const c=r.pts.map(p=>cov(p.ax,p.ay)), med=median(c); r.pts=r.pts.filter((p,i)=>!(c[i]<Math.min(0.9,med-0.06)&&r.pts.some((q,j)=>j!==i&&c[j]>c[i]&&Math.abs(q.x-p.x)<1.1*T.bw&&Math.abs(q.y-p.y)<1.1*T.bh)));
  { // centre of each marker from its own edges, away from the bars
    const run=(x,y,dx,dy)=>{ const on=(a,b)=>a>=0&&b>=0&&a<w&&b<h&&bits[b*w+a]; if(!on(x,y)) return null; let a=0,b=0; while(a<60&&on(x-dx*(a+1),y-dy*(a+1))) a++; while(b<60&&on(x+dx*(b+1),y+dy*(b+1))) b++; return [a,b]; };
    const wd=[]; for(const p of r.pts) for(let d=-2;d<=2;d++){ const q=run(Math.round(p.x),Math.round(p.y)+d,1,0); if(q) wd.push(q[0]+q[1]+1); } const wm=median(wd), tol=Math.max(1,0.08*wm); // touching neighbours make a run too wide
    for(const p of r.pts){ const X=Math.round(p.x),Y=Math.round(p.y), mx=[],my=[], rr=Math.min(T.bw,T.bh)/2; for(let d=-Math.floor(0.5*rr);d<=0.5*rr;d++){ const q=run(X,Y+d,1,0); if(q&&q[0]+q[1]+1<=wm+tol&&q[0]+q[1]+1>=0.7*wm) mx.push(X+(q[1]-q[0])/2); }
      for(let d=Math.ceil(0.35*rr);d<=0.7*rr;d++) for(const s of [-1,1]){ const q=run(X+s*d,Y,0,1); if(q&&q[0]+q[1]+1<=1.15*T.bh&&q[0]+q[1]+1>=0.35*T.bh) my.push([s,Y+(q[1]-q[0])/2]); }
      if(mx.length>=3&&!T.triX){ const m=mx.reduce((s,v)=>s+v,0)/mx.length; if(Math.abs(m-p.x)<=2.5) p.x=m; }
      { const st=[]; for(const s of [-1,1]) for(let d=2;d<=6;d++) for(const o of [0,1,-1,2,-2]){ const q=run(X+o,Y+s*(Math.ceil(rr)+d),1,0); if(q){ if(q[0]+q[1]+1<=0.5*wm) st.push(X+o+(q[1]-q[0])/2); break; } } // a marker melted into its neighbour: its own bar shows the centre
        if(st.length>=4&&!T.triX){ const m=median(st); if(st.filter(v=>Math.abs(v-m)<=1).length>=0.8*st.length&&Math.abs(m-p.x)>1.4&&Math.abs(m-p.x)<=0.4*wm) p.x=m; } } const L=my.filter(q=>q[0]<0),Q=my.filter(q=>q[0]>0); if(L.length&&Q.length&&!T.tri){ const f=A=>A.reduce((s,q)=>s+q[1],0)/A.length, m=(f(L)+f(Q))/2; if(Math.abs(f(L)-f(Q))<=2&&Math.abs(m-p.y)<=2) p.y=m; } } }
  if(r.pts.length<4) return; const left=bits.slice(); const wipe=(p,g)=>{ for(let y=Math.max(0,Math.round(p.y-T.bh/2-g));y<=Math.min(h-1,p.y+T.bh/2+g);y++) for(let x=Math.max(0,Math.round(p.x-T.bw/2-g));x<=Math.min(w-1,p.x+T.bw/2+g);x++) left[y*w+x]=0; }; for(const p of r.pts) wipe(p,1);
  // solid lumps of about the marker's size that no shape matched
  const rows=new Map(); for(const q of P) rows.set(q[1],(rows.get(q[1])||0)+1); const core=[...rows.values()].filter(v=>v>0.45*T.bw).length, s=Math.min(T.bw,core);
  for(const b of localBlobs(left,w,h,Math.round(0.6*s*s))){ const bw=b.x1-b.x0+1,bh=b.y1-b.y0+1; if(bw>3.2*s||bh>3.2*s||bw<0.75*s||bh<0.75*s) continue; if(b.n<0.62*bw*bh&&bw<1.5*s&&bh<1.5*s) continue;
    for(let k=0;k<5;k++){ let best=null; const z=Math.round(s); for(let y=b.y0;y<=b.y1-z+1;y++) for(let x=b.x0;x<=b.x1-z+1;x++){ let n=0; for(let a=0;a<z;a++) for(let q=0;q<z;q++) if(left[(y+a)*w+x+q]) n++; if(!best||n>best.n) best={n,x,y}; } if(!best||best.n<0.8*z*z) break;
      let sx=0,sy=0,n=0,ya=1e9,yb=-1; for(let y=Math.max(b.y0,best.y-3);y<=Math.min(b.y1,best.y+z+2);y++){ let row=0; for(let x=Math.max(b.x0,best.x-2);x<=Math.min(b.x1,best.x+z+1);x++) if(left[y*w+x]){ row++; sx+=x; n++; } if(row>=0.6*z){ ya=Math.min(ya,y); yb=Math.max(yb,y); } } if(yb<0) break; const X=sx/n,Y=(ya+yb)/2, p={x:X,y:Y,ax:Math.round(X),ay:Math.round(Y),s:1,e:0.8,lump:(yb-ya+1)/2-1.5,bw:s,bh:s};
      r.pts.push(p); for(let y=ya;y<=yb;y++) for(let x=Math.max(0,best.x-2);x<=Math.min(w-1,best.x+z+1);x++) if(bits[y*w+x]) r.used[y*w+x]=1; for(let y=ya-1;y<=yb+1;y++) for(let x=best.x-1;x<=best.x+z;x++) if(x>=0&&y>=0&&x<w&&y<h) left[y*w+x]=0; } } }
function dilate1(b,w,h){ const o=b.slice(); for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(b[y*w+x]){ if(x>0)o[y*w+x-1]=1; if(x<w-1)o[y*w+x+1]=1; if(y>0)o[y*w+x-w]=1; if(y<h-1)o[y*w+x+w]=1; } return o; }

function followBars(A,src,w,h,ink,bodies){ // error bars of the markers of A drawn in the ink src
  const T=A.T, hh=T.bh/2, hw=T.bw/2, res=[]; const stub=v=>{ if(!T.P||T.P.length<12) return [0,0]; const m=new Map(); for(const q of T.P) m.set(q[v],(m.get(q[v])||0)+1); const k=[...m.keys()].sort((a,b)=>a-b), W=k.map(t=>m.get(t)), mx=Math.max(...W); const run=A=>{ let n=0; while(n<A.length&&A[n]<=0.45*mx&&Math.abs(A[n]-A[0])<=1) n++; return n>=3?n:0; }; return [run(W),run(W.slice().reverse())]; };
  const [sU,sD]=stub(1),[sL,sR]=stub(0);
  const on=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&src[y*w+x];
  const ray=(p,dx,dy)=>{ const X=Math.round(p.x),Y=Math.round(p.y), body=(dx?hw:hh)-(dx<0?sL:dx>0?sR:dy<0?sU:sD), start=Math.max(1,Math.round(body*0.85)); let last=0,gap=0,neu=0,wl=[],tl=[],sl=[],end='bg',n=0;
    for(let t=start;t<Math.max(w,h);t++){ const x=X+dx*t,y=Y+dy*t; if(x<0||y<0||x>=w||y>=h){ end='edge'; break; }
      let hit=false; for(let o=-1;o<=1;o++) if(dx?on(x,y+o):on(x+o,y)) hit=true;
      if(hit){ const mk=bodies[y*w+x]&&t>(dx?hw:hh)+2; let a=0,lft=0; for(let s=-1;s<=1;s+=2){ for(let o=s===1?0:1;o<=30;o++){ if(dx?on(x,y+s*o):on(x+s*o,y)) a++; else if(o>1) break; } if(s<0) lft=a; }
        if(mk){ if(++neu>2.5*Math.max(hh,hw)+4) break; continue; } last=t; gap=0; neu=0; n++; wl.push(a); tl.push(t); sl.push(Math.min(lft,a-lft-1)); }
      else if(ink[y*w+x]||bodies[y*w+x]){ if(++neu>2.5*Math.max(hh,hw)+4) break; }
      else if(++gap>(n?2:5)) break; }
    if(!last||last<body+1.5||n<2) return {len:0,cap:0,w:0}; const all={wl:wl.slice(),tl:tl.slice(),j:-1};
    { const s=wl.slice().sort((a,b)=>a-b), sw=s[Math.floor(s.length*0.3)], mx=Math.max(7,2.5*sw); // the bar stops at its first cap, even if other ink follows closely
      for(let i=0;i<wl.length;i++){ if(wl[i]<sw+4||tl[i]<body+1) continue; let j=i; while(j+1<wl.length&&wl[j+1]>=sw+4&&tl[j+1]-tl[j]<=1) j++; if(j-i+1>mx||Math.max(...sl.slice(i,j+1))<sw/2+1.2){ i=j; continue; } // too thick, or a neighbour's cap touching from one side
        let stem=0; for(let k=j+1;k<wl.length&&k<=j+9&&tl[k]<=tl[j]+9+2*Math.max(hh,hw);k++) if(wl[k]<=sw+2) stem++; const more=wl.length-1-j;
        if(more>0&&stem<Math.min(4,tl[wl.length-1]-tl[j])&&stem<4){ last=tl[j]; wl.length=j+1; all.j=j; break; } i=j; } }
    // a cap is a short wide stretch at the very end
    const m=wl.slice(0,Math.max(1,wl.length-3)).sort((a,b)=>a-b), tw=m[Math.floor(m.length*0.4)]; let ct=0; for(let k=wl.length-1;k>=0&&wl[k]>=tw+3;k--) ct++;
    const cap=ct>0&&ct<=Math.max(7,2.5*tw); return {len:last-(cap?(ct-1)/2:0),raw:last,cap:cap?ct:0,end,wl:cap?null:wl,w:tw,cw:cap?Math.ceil(Math.max(...wl.slice(-ct))/2)+3:0,all}; };
  for(const p of A.pts) res.push([ray(p,0,-1),ray(p,0,1),ray(p,-1,0),ray(p,1,0)]);
  try{ pastCurve(A,res,src,w,h); }catch(e){ console.warn(e); }
  // very short bars are nearly all cap: use the stroke width of the other bars to find the middle of the cap
  for(const [a,b] of [[0,1],[2,3]]){ const W=res.flatMap(r=>[r[a],r[b]]).filter(q=>q.cap).map(q=>q.w); if(W.length<3) continue; const tw=median(W); for(const r of res) for(const q of [r[a],r[b]]) if(!q.cap&&q.wl&&q.len){ let ct=0; for(let k=q.wl.length-1;k>=0&&q.wl[k]>=tw+3;k--) ct++; if(ct>0&&ct<=Math.max(7,2.5*tw)){ q.cap=ct; q.len=q.raw-(ct-1)/2; q.cw=Math.ceil(Math.max(...q.wl.slice(-ct))/2)+3; q.w=tw; } } }
  return res;
}
function bestPath(bits,w,h,opt={}){ // curve that collects the most ink from left to right
  const node=[]; for(let x=0;x<w;x++){ let s=-1; for(let y=0;y<=h;y++){ const on=y<h&&bits[y*w+x]; if(on&&s<0) s=y; if(!on&&s>=0){ node.push({x,a:s,b:y-1}); s=-1; } } }
  if(node.length<8) return null; const G=Math.max(26,0.1*w); let k0=0;
  for(let k=0;k<node.length;k++){ const q=node[k]; while(node[k0].x<q.x-G) k0++; let bs=0,bp=null;
    for(let t=k0;t<k;t++){ const p=node[t]; if(p.x>=q.x) break; const dx=q.x-p.x, gy=Math.max(0,q.a-p.b-1,p.a-q.b-1); const v=p.s-0.12*(dx-1)-0.1*gy-0.5*Math.max(0,gy-2.5*dx)-0.004*Math.abs((q.a+q.b)-(p.a+p.b)); if(v>bs){bs=v;bp=p;} }
    q.s=1+bs; q.prev=bp; }
  let e=node.reduce((a,b)=>b.s>a.s?b:a), ch=[]; for(;e;e=e.prev) ch.push(e); ch.reverse(); if(ch.length<6) return null;
  const span=ch[ch.length-1].x-ch[0].x+1; let jump=0; for(let k=1;k<ch.length;k++) jump+=Math.max(0,Math.max(ch[k].a-ch[k-1].b,ch[k-1].a-ch[k].b)-3*(ch[k].x-ch[k-1].x));
  const th=ch.map(q=>q.b-q.a+1).sort((a,b)=>a-b), t20=th[Math.floor(th.length*0.2)];
  return {ch,span,fill:ch.length/span,jump,ink:ch.reduce((t,q)=>t+q.b-q.a+1,0),th:th[Math.floor(th.length*0.35)],t20,t50:th[th.length>>1]};
}
function pathPoints(P,x0,y0,maxPts,iw){
  // on steep stretches a column covers a long piece of the curve; its middle is still on the curve
  const c=[]; let pv=null; for(const q of P.ch){ const y=(q.a+q.b)/2; if(pv&&q.x-pv.x>4&&q.x-pv.x<=0.08*iw) for(let x=pv.x+2;x<q.x;x+=2) c.push([x,pv.y+(y-pv.y)*(x-pv.x)/(q.x-pv.x)]); c.push([q.x,y]); pv={x:q.x,y}; }
  const step=Math.max(1,Math.ceil(c.length/maxPts)); return c.filter((_,i)=>i%step===0||i===c.length-1).map(p=>({px:p[0]+x0,py:p[1]+y0,eUp:0,eDown:0,eLeft:0,eRight:0}));
}
function crossTicks(bits,w,h){ // thin signs with error bars in both directions: one connected piece per point
  const C=localBlobs(bits,w,h,8).map(b=>({...b,bw:b.x1-b.x0+1,bh:b.y1-b.y0+1})).filter(c=>c.bw<0.12*w&&c.bh<0.6*h&&c.bw>=5&&c.bh>=5); if(C.length<3) return null; const nm=median(C.map(c=>c.n)), bw=median(C.map(c=>c.bw)), ok=C.filter(c=>c.n>=0.4*nm&&c.bw>=0.6*bw&&c.bw<=1.6*bw); if(ok.length<3) return null;
  const pts=[]; let good=0; for(const c of ok){ const col=new Int32Array(c.bw),row=new Int32Array(c.bh); for(let y=c.y0;y<=c.y1;y++) for(let q=c.x0;q<=c.x1;q++) if(bits[y*w+q]){ col[q-c.x0]++; row[y-c.y0]++; }
    const peak=(a,n)=>{ const lo=Math.floor(n*0.2),hi=Math.ceil(n*0.8); let m=0; for(let k=lo;k<hi;k++) m=Math.max(m,a[k]); let s=0,t=0; for(let k=lo;k<hi;k++) if(a[k]>=0.8*m){ s+=k*a[k]; t+=a[k]; } return [s/t,m]; };
    const [cx,mx]=peak(col,c.bw),[cy,my]=peak(row,c.bh); if(mx>=0.75*c.bh&&my>=0.6*c.bw) good++; const ct=n=>n>3?1:0; pts.push({x:c.x0+cx,y:c.y0+cy,eUp:cy-ct(c.bh),eDown:c.bh-1-cy-ct(c.bh),eLeft:cx-ct(c.bw),eRight:c.bw-1-cx-ct(c.bw),bw:4,bh:4,cx0:c.x0,cx1:c.x1,cy0:c.y0,cy1:c.y1}); }
  return good>=0.6*ok.length?{pts}:null;
}
function barTicks(bits,w,h){ // error bars whose marker is itself a thin sign (+, x, dot): one tall piece per point
  const C=localBlobs(bits,w,h,6).map(b=>({...b,bw:b.x1-b.x0+1,bh:b.y1-b.y0+1})), tall=C.filter(c=>c.bh>=1.3*c.bw&&c.bw<=0.06*w); if(tall.length<3) return null;
  const bw=median(tall.map(c=>c.bw)), ok=tall.filter(c=>Math.abs(c.bw-bw)<=Math.max(3,0.35*bw)); if(ok.length<3||ok.length<0.5*C.filter(c=>c.n>=0.3*median(tall.map(t=>t.n))).length) return null;
  const pts=[]; let inner=0;
  for(const c of ok){ const rows=[]; for(let y=c.y0;y<=c.y1;y++){ let a=1e9,b=-1; for(let x=c.x0;x<=c.x1;x++) if(bits[y*w+x]){ a=Math.min(a,x); b=Math.max(b,x); } rows.push(b<0?[0,0,0]:[b-a+1,a,b]); }
    const s=rows.map(r=>r[0]).sort((a,b)=>a-b), tw=s[Math.floor(s.length*0.3)], wide=rows.map(r=>r[0]>=tw+2); let i0=0,i1=rows.length-1; const lim=Math.max(5,2.5*tw);
    let ca=0; while(ca<lim&&wide[ca]) ca++; if(ca>=lim) ca=0; let cb=0; while(cb<lim&&wide[i1-cb]) cb++; if(cb>=lim) cb=0;
    let st=-1,best=null; for(let k=ca+1;k<=i1-cb;k++){ if(wide[k]&&k<i1-cb){ if(st<0) st=k; } else if(st>=0){ if(!best||k-st>best[1]-best[0]) best=[st,k]; st=-1; } }
    const mid=best?(best[0]+best[1]-1)/2:i1/2; if(best) inner++; const thinR=rows.filter((r,k)=>!wide[k]&&r[0]); const cx=thinR.length?thinR.reduce((t,r)=>t+(r[1]+r[2])/2,0)/thinR.length:(c.x0+c.x1)/2;
    pts.push({x:cx,y:c.y0+mid,eUp:mid-(ca>0?(ca-1)/2:0),eDown:i1-mid-(cb>0?(cb-1)/2:0),bw:bw,bh:best?best[1]-best[0]:3}); }
  return {pts,inner:inner/ok.length};
}

/* ---- a printed decimal point: a small spot on the baseline, with nothing above it ---- */
function readDots(toks){ const {W,H}=S; for(const t of toks){ if(t.dotDone||!/^-?\d{1,3}$/.test(t.text)||t.y1-t.y0<8) continue; t.dotDone=true; const h=t.y1-t.y0, a=Math.max(0,Math.round(t.x0-0.75*h)), b=Math.min(W-1,Math.round(t.x1)), y0=Math.max(0,Math.round(t.y0-1)), y1=Math.min(H-1,Math.round(t.y1+0.12*h)), n=b-a+1; if(n<4) continue;
    const top=new Uint8Array(n), low=new Uint8Array(n), cut=Math.round(t.y1-0.36*h); const dk=(x,y)=>S.lum[y*W+x]<S.darkT; for(let x=a;x<=b;x++) for(let y=y0;y<=y1;y++) if(dk(x,y)){ if(y<cut) top[x-a]=1; else low[x-a]++; }
    let blobs=0, found=-1, k=0; while(k<n){ if(!top[k]&&!low[k]){ k++; continue; } let q=k, tp=0, m=0; while(q<n&&(top[q]||low[q])){ tp+=top[q]; m=Math.max(m,low[q]); q++; } const w=q-k; if(!tp&&w>=2&&w<=0.36*h&&m>=2&&m<=0.36*h&&w<=2.6*m&&m<=2.6*w){ if(found<0) found=blobs; } else if(tp) blobs++; k=q; }
    const s=t.text.replace('-',''); if(found<0||blobs<s.length||found>=blobs) continue; const lead=blobs-s.length, at=found-lead; if(at<0||at>=s.length) continue; const txt=(t.text[0]==='-'?'-':'')+s.slice(0,at)+'.'+s.slice(at), v=parseFloat(txt); if(!isFinite(v)) continue; t.text=txt; t.cands=[{v,kind:'num'}]; }
  return toks; }
/* ---- a text box may not swallow data: dots, error bars or rows of equal symbols ---- */
function thickSym(C,at){ // largest square inside each piece, and how far it is from mirror symmetry
  for(const c of C){ let th=0,mis=0; for(let y=c.y0;y<=c.y1;y++) for(let x=c.x0;x<=c.x1;x++){ if(!at(x,y)) continue; const q=c.x0+c.x1-x; if(!at(q,y)&&!at(q-1,y)&&!at(q+1,y)) mis++; let s=1; while(s<40&&at(x+s,y)&&at(x,y+s)&&at(x+s,y+s)) s++; if(s>th) th=s; } c.th=th; c.asym=mis/c.n; } return C; }
function looseSymbols(src){ // dark symmetric pieces of the plot that lie outside the text boxes: with the same size again inside a box, they are data points
  const {W}=S, bx=S.box, m=S.t+2, X0=bx.L+m,Y0=bx.T+m,w=bx.R-m-X0+1,h=bx.B-m-Y0+1; if(w<30||h<30) return []; const b=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+Y0)*W+x+X0; if(S.lum[i]<S.darkT&&S.chroma[i]<60) b[y*w+x]=1; }
  const C=localBlobs(b,w,h,20).map(c=>({...c,bw:c.x1-c.x0+1,bh:c.y1-c.y0+1})).filter(c=>c.bw>=6&&c.bh>=6&&c.bw<0.09*w&&c.bh<0.4*h&&!src.some(r=>c.x1+X0>=r.x0&&c.x0+X0<=r.x1&&c.y1+Y0>=r.y0&&c.y0+Y0<=r.y1)); if(C.length>400) return []; return thickSym(C,(x,y)=>x>=0&&y>=0&&x<w&&y<h&&b[y*w+x]).filter(c=>c.asym<0.22&&c.th>=5&&c.th>=0.3*c.bw); }
function guardBoxes(list){ const {W}=S, bx=S.box, src=list||S.autoExcl; if(!src.length) return src; const m=S.t+2; const keep=[], loose=list?[]:looseSymbols(src);
  for(const r of src){ const x0=Math.max(bx.L+m,Math.round(r.x0)),x1=Math.min(bx.R-m,Math.round(r.x1)),y0=Math.max(bx.T+m,Math.round(r.y0)),y1=Math.min(bx.B-m,Math.round(r.y1)), w=x1-x0+1,h=y1-y0+1; if(w<6||h<6) continue;
    const bits=new Uint8Array(w*h); let col=0,drk=0; for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+y0)*W+x+x0; if(S.chroma[i]>=60) col++; if(S.lum[i]<S.darkT&&S.chroma[i]<60){ bits[y*w+x]=1; drk++; } }
    if(col>0.08*(drk+col)&&col>12){ // coloured samples: a legend, unless a coloured curve only runs through the box
      let out=0; const cc=(x,y)=>S.chroma[(y+y0)*W+x+x0]>=60; let on=false; for(const [n,f] of [[w,k=>cc(k,0)],[w,k=>cc(k,h-1)],[h,k=>cc(0,k)],[h,k=>cc(w-1,k)]]){ on=false; for(let k=0;k<n;k++){ const v=f(k); if(v&&!on) out++; on=v; } } if(!out||list||!loose.length){ keep.push(r); continue; } }
    const C=localBlobs(bits,w,h,6).map(c=>({...c,bw:c.x1-c.x0+1,bh:c.y1-c.y0+1})).filter(c=>c.bh>=5||c.bw>=5), at=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&bits[y*w+x];
    let data=0, letters=0; const sym=[]; thickSym(C,at);
    if(loose.length>=3){ const T=C.filter(c=>c.asym<0.22&&c.th>=5&&loose.filter(q=>Math.abs(q.bw-c.bw)<=1.5&&Math.abs(q.th-c.th)<=1.5).length>=3); if(T.length){ // the box took data points for letters: only the writing stays covered
        const L=C.filter(c=>!T.includes(c)&&c.th<0.75*median(T.map(t=>t.th))&&!T.some(t=>c.x1>=t.x0&&c.x0<=t.x1&&c.bw<0.8*t.bw)); if(S.debug) (S.guard=S.guard||[]).push(['twins',x0,y0,w,h,T.length,L.length]); if(L.length<2) continue; const q={x0:x0+Math.min(...L.map(c=>c.x0))-3,x1:x0+Math.max(...L.map(c=>c.x1))+3,y0:y0+Math.min(...L.map(c=>c.y0))-3,y1:y0+Math.max(...L.map(c=>c.y1))+3}; if(T.some(t=>t.x1+x0>=q.x0&&t.x0+x0<=q.x1&&t.y1+y0>=q.y0&&t.y0+y0<=q.y1)) continue; keep.push(Object.assign(r,q)); continue; } }
    const med=median(C.map(c=>c.th))||1; for(const c of C){ const dot=c.th>=0.5*Math.min(c.bw,c.bh)&&c.th>=5&&c.asym<0.2&&c.th>=1.5*med||(c.th>=0.55*c.bw&&c.th>=0.55*c.bh&&c.th>=4&&c.asym<0.18), bar=c.bh>=14&&c.asym<0.2&&(()=>{ // stem with a wider part: a point with its error bar
        const wd=[]; for(let y=c.y0;y<=c.y1;y++){ let n=0; for(let x=c.x0;x<=c.x1;x++) n+=bits[y*w+x]; wd.push(n); } const s=wd.slice().sort((a,b)=>a-b), thin=s[Math.floor(s.length*0.3)], wide=s[s.length-2]; return thin<=Math.max(5,0.0045*W)&&wide>=2.4*thin&&wide<=0.9*c.bh&&c.th>=1.7*thin; })();
      const solid=c.th>=2*med&&c.th>=6&&C.length>=3; // much thicker than the writing around it, also when two dots touch
      if(dot||bar||solid){ data+=solid?Math.max(1,Math.round(c.n/(1.57*c.th*c.th))):1; c.data=true; } else if(c.asym>=0.2) letters++; else if(c.bw>=6&&c.bh>=6) sym.push(c); }
    let same=0; for(const c of sym) same=Math.max(same,sym.filter(q=>Math.abs(q.bw-c.bw)<=1&&Math.abs(q.bh-c.bh)<=1&&Math.abs(q.n-c.n)<=0.12*c.n).length); if(same>=4&&letters<same) data+=same;
    if(S.debug) (S.guard=S.guard||[]).push([x0,y0,w,h,data,letters,C.length]);
    let cross=0; { const run=(n,f)=>{ let on=false; for(let k=0;k<n;k++){ const v=f(k); if(v&&!on) cross++; on=v; } }; run(w,k=>bits[k]); run(w,k=>bits[(h-1)*w+k]); run(h,k=>bits[k*w]); run(h,k=>bits[k*w+w-1]); } if(cross>=3&&(h>0.05*(bx.B-bx.T)||w>0.6*(bx.R-bx.L)||data)) continue;
    if(data>=2&&letters>=4){ const L=C.filter(c=>!c.data&&c.bh>=0.4*h/2), lx=Math.min(...L.filter(c=>c.asym>=0.2).map(c=>c.x0)), D=C.filter(c=>c.data); if(D.every(c=>c.x1<lx)&&Math.min(...D.map(c=>c.x1))<lx-2){ r.x0=x0+Math.max(...D.map(c=>c.x1))+2; keep.push(r); continue; }
      const rx=Math.max(...L.filter(c=>c.asym>=0.2).map(c=>c.x1)); if(D.every(c=>c.x0>rx)){ r.x1=x0+Math.min(...D.map(c=>c.x0))-2; keep.push(r); continue; } }
    const rows=Math.max(1,Math.round(h/(2.1*(median(C.filter(c=>c.asym>=0.2).map(c=>c.bh))||h)))); if(data>=Math.max(2,1.01*rows)&&data>=0.12*C.length) continue; keep.push(r); }
  if(!list) S.autoExcl=keep; return keep; }
/* ---- symbols of any kind in one colour: open ones have a small white hole, filled ones are a solid blob ---- */
function symbolScan(bits0,w,h,boxes,one){ const bits=fillPinholes(bits0,w,h);
  const inBox=(x,y)=>boxes&&boxes.some(r=>x>=r.x0&&x<=r.x1&&y>=r.y0&&y<=r.y1), at=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&bits[y*w+x];
  const inv=new Uint8Array(w*h), wide=one?dilate1(bits,w,h):null; for(let i=0;i<w*h;i++) inv[i]=bits[i]?0:1;
  // holes: white areas closed on all sides (4-neighbour flood)
  const seen=new Uint8Array(w*h), holes=[], scr=[], st=[]; const lim=Math.max(10,0.03*w);
  for(let pass=0;pass<(one?2:1);pass++){ if(pass){ seen.fill(0); for(let i=0;i<w*h;i++) inv[i]=wide[i]?0:1; } // second look with small gaps in the outlines closed
  for(let i0=0;i0<w*h;i0++){ if(!inv[i0]||seen[i0]) continue; let n=0,X0=1e9,X1=-1,Y0=1e9,Y1=-1,sx=0,sy=0,edge=false; const px=[]; st.push(i0); seen[i0]=1; while(st.length){ const i=st.pop(),x=i%w,y=(i-x)/w; n++; if(n<1200) px.push(i); sx+=x; sy+=y; if(x<X0)X0=x; if(x>X1)X1=x; if(y<Y0)Y0=y; if(y>Y1)Y1=y; if(!x||!y||x===w-1||y===h-1) edge=true; if(x&&inv[i-1]&&!seen[i-1]){seen[i-1]=1;st.push(i-1);} if(x<w-1&&inv[i+1]&&!seen[i+1]){seen[i+1]=1;st.push(i+1);} if(y&&inv[i-w]&&!seen[i-w]){seen[i-w]=1;st.push(i-w);} if(y<h-1&&inv[i+w]&&!seen[i+w]){seen[i+w]=1;st.push(i+w);} }
    const bw=X1-X0+1,bh=Y1-Y0+1; if(one&&!pass&&!edge&&n<1200&&bw<=lim&&bh<=lim) scr.push({n,px,m:Math.max(bw,bh)}); if(edge||bw>lim||bh>lim||bw<2||bh<2||n<5||bw>1.45*bh||bh>1.45*bw) continue; const cx=(X0+X1)/2,cy=(Y0+Y1)/2; if(inBox(cx,cy)) continue; if(pass){ if(bw<5||bh<5||holes.some(q=>cx>=q.X0-3&&cx<=q.X1+3&&cy>=q.Y0-3&&cy<=q.Y1+3)) continue; holes.push({x:cx,y:cy,bw:bw+2,bh:bh+2,n:n+2*(bw+bh),X0:X0-1,X1:X1+1,Y0:Y0-1,Y1:Y1+1,px,late:true}); continue; } holes.push({x:cx,y:cy,bw,bh,n,X0,X1,Y0,Y1,px}); } }
  // the ring around a hole must be a thin outline of its own, not a letter
  const pen=(()=>{ const v=[]; for(const q of holes){ let k=0; while(k<12&&at(q.X1+1+k,Math.round(q.y))) k++; let l=0; while(l<12&&at(q.X0-1-l,Math.round(q.y))) l++; q.pr=k; q.pl=l; v.push(Math.min(k,l)); if(one){ let u=0,b=0; while(u<12&&at(Math.round(q.x+0.25*q.bw),q.Y0-1-u)) u++; while(b<12&&at(Math.round(q.x+0.25*q.bw),q.Y1+1+b)) b++; q.pv=Math.min(u,b)||12; } } return median(v)||2; })();
  const S1=holes.map(q=>Math.max(q.bw,q.bh)).sort((a,b)=>a-b); let best=0,bs=0; for(const s of S1){ const c=S1.filter(v=>v>=s-1&&v<=s+2).length; if(c>best){best=c;bs=s;} }
  if(one&&bs>=8) for(const q of scr) if(q.n<0.22*bs*bs&&q.m<0.8*bs) for(const i of q.px) bits[i]=1; // scratches inside a filled symbol
  const open=holes.filter(q=>(!q.late||(q.bw>=0.85*bs&&q.bh>=0.85*bs))&&q.n>=0.42*q.bw*q.bh&&Math.max(q.bw,q.bh)>=Math.max(3,(one?0.72:0.55)*bs)&&Math.max(q.bw,q.bh)<=Math.max(bs+4,1.75*bs)&&Math.min(q.pl,q.pr,one&&q.bw>=0.85*bs?q.pv:99)<=2.4*pen+1);
  if(S.debug) S.ssd={bs,pen,holes:holes.map(q=>[Math.round(q.x),Math.round(q.y),q.bw,q.bh,q.n,q.pl,q.pr,q.late?1:0])};
  const d=inkDepth(bits,w,h), out=[]; const R0=open.length>=5?(bs+2*pen)/2:0;
  for(const q of open){ // shape from the hole's rows
    const row=[]; for(let y=q.Y0;y<=q.Y1;y++) row.push(q.px.filter(i=>Math.floor(i/w)===y).length); const m=row.length, t=Math.max(1,Math.round(m/3)); const a=row.slice(0,t).reduce((s,v)=>s+v,0)/t, b=row.slice(-t).reduce((s,v)=>s+v,0)/t, f=q.n/(q.bw*q.bh); const kind=a<0.62*b?'triangle':f>=0.86?'square':'circle'; out.push({x:q.x,y:kind==='triangle'?q.y+0.08*q.bh:q.y,open:true,kind,r:Math.max(q.bw,q.bh)/2+pen,fill:f}); }
  for(const p of out) p.r=Math.max(p.r,0.8*R0);
  // filled ones: thick blobs
  const med=pen/2+0.5, minD=Math.max(2.4,1.7*med,R0*0.5), pk=[]; for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const v=d[y*w+x]; if(v<minD||inBox(x,y)) continue; let top=true; const r=Math.ceil(1.3*v); for(let b=-r;b<=r&&top;b++) for(let a=-r;a<=r;a++){ const X=x+a,Y=y+b; if(X<0||Y<0||X>=w||Y>=h) continue; const u=d[Y*w+X]; if(u>v||(u===v&&(b<0||(b===0&&a<0)))){ top=false; break; } } if(top) pk.push({x,y,v}); }
  const far=pk.filter(p=>!out.some(o=>Math.hypot(o.x-p.x,o.y-p.y)<3*o.r)).map(p=>p.v); let bv=0,bc=0; for(const v of far){ const c=far.filter(u=>u>=0.85*v&&u<=1.25*v).length*v; if(c>bc){ bc=c; bv=v; } }
  pk.sort((a,b)=>b.v-a.v); const got=[]; if(S.debug) S.ssd.pk=pk.map(p=>[p.x,p.y,+p.v.toFixed(1)]), S.ssd.bv=bv, S.ssd.minD=minD;
  for(const p of pk){ if(out.some(o=>{ if(!o.open) return false; const q=Math.hypot(o.x-p.x,o.y-p.y); return q<1.5*o.r&&!(one&&((p.v>=0.8*bv&&q>o.r)||(p.v>=0.5*bv&&q>0.95*o.r&&Math.abs(o.x-p.x)>0.6*o.r))); })) continue; if(p.v<(one?0.5:0.75)*bv&&(out.some(o=>o.open&&Math.abs(o.x-p.x)<0.8*o.r&&Math.abs(o.y-p.y)<4*o.r)||got.some(g=>Math.abs(g.x-p.x)<=g.v&&Math.abs(g.y-p.y)<4.5*g.v))) continue; got.push(p); const r=Math.ceil(2.1*p.v); // body = ink reached by discs of 0.55 v
    let X0=1e9,X1=-1,Y0=1e9,Y1=-1; const e=0.6*p.v, rows={}, B1=new Set(); for(let y=p.y-r;y<=p.y+r;y++) for(let x=p.x-r;x<=p.x+r;x++){ if(!at(x,y)) continue; let ok=false; const k=Math.ceil(e); for(let b=-k;b<=k&&!ok;b++) for(let a=-k;a<=k;a++) if(a*a+b*b<=e*e&&x+a>=0&&x+a<w&&y+b>=0&&y+b<h&&d[(y+b)*w+x+a]>=e){ ok=true; break; } if(ok) B1.add(y*w+x); }
    { const q=[p.y*w+p.x]; B1.delete(q[0]); for(let k=0;k<q.length;k++){ const i=q[k],x=i%w,y=(i-x)/w; rows[y]=(rows[y]||0)+1; if(x<X0)X0=x; if(x>X1)X1=x; if(y<Y0)Y0=y; if(y>Y1)Y1=y; for(const j of [i-1,i+1,i-w,i+w]) if(B1.delete(j)) q.push(j); } }
    let bw=X1-X0+1,bh=Y1-Y0+1, touch=false; if(one&&Math.max(bw,bh)>2.75*p.v){ touch=true; const v=Math.round(1.1*p.v); X0=p.x-v; X1=p.x+v; Y0=p.y-v; Y1=p.y+v; bw=bh=2*v+1; } if(bw>2.2*bh||bh>2.2*bw) continue; if(R0&&(Math.max(bw,bh)<1.25*R0||Math.max(bw,bh)>3*R0||Math.min(bw,bh)<0.95*R0)) continue; const row=[]; let n=0; for(let y=Y0;y<=Y1;y++){ row.push(rows[y]||0); n+=rows[y]||0; } const t=Math.max(1,Math.round(bh/3)), a=row.slice(0,t).reduce((s,v)=>s+v,0)/t, b=row.slice(-t).reduce((s,v)=>s+v,0)/t, f=n/(bw*bh);
    const reach=(sx,sy)=>{ let k=0; for(;k<4*p.v;k++) if(!at(Math.round(p.x+sx*k*0.7071),Math.round(p.y+sy*k*0.7071))) break; return k/p.v; }, U=[reach(-1,-1),reach(1,-1)], Lw=[reach(-1,1),reach(1,1)], far=U.concat(Lw).filter(v=>v>=1.31).length, um=Math.min(...U), lm=Math.min(...Lw);
    if(touch&&(Math.min(um,lm)<0.5||f<0.45)) continue; // a brace or a letter
    const kind=touch?(Math.min(um,lm)>=1.31?'square':'circle'):far>=3&&um>=1.12?'square':lm>=1.2&&um<1.15&&a<0.85*b||a<0.6*b?'triangle':'circle'; out.push({dg:[...U,...Lw].map(v=>+v.toFixed(2)),x:(X0+X1)/2,y:(Y0+Y1)/2+(kind==='triangle'?0.08*bh:0),open:false,kind,r:Math.max(bw,bh)/2,fill:f,at:a/b}); }
  // bars: follow the stem up and down; it ends at its cap or at white paper
  const stem=(p,s)=>{ let y=Math.round(p.y+s*(p.r+1)), gap=0, last=0, cap=0, X=Math.round(p.x); for(;y>=0&&y<h;y+=s){ let on=0; for(let a=-1;a<=1;a++) if(at(X+a,y)) on=1; if(!on){ if(++gap>2) break; continue; } gap=0; last=Math.abs(y-p.y); let l=0,r=0; while(l<14&&at(X-1-l,y)) l++; while(r<14&&at(X+1+r,y)) r++; if(l>=3&&r>=3&&l<14&&r<14&&Math.abs(l-r)<=4){ let q=0; for(let k=2;k<=5;k++) for(let a=-1;a<=1;a++) if(at(X+a,y+s*k)) { q++; break; } if(q<=1){ cap=last; break; } } }
    const len=cap||last; return len>=p.r+2.5?{len,cap:!!cap}:{len:0,cap:false}; };
  for(const p of out){ const u=stem(p,-1),v=stem(p,1); p.eUp=u.len; p.eDown=v.len; p.capU=u.cap; p.capD=v.cap; }
  // letters: a symbol without a bar that has pieces of writing right beside it
  const B=localBlobs(bits,w,h,6).map(c=>({...c,bw:c.x1-c.x0+1,bh:c.y1-c.y0+1})), size=2*(R0||6); const own=c=>out.some(p=>p.x>=c.x0-1&&p.x<=c.x1+1&&p.y>=c.y0-1&&p.y<=c.y1+1);
  const wr=B.filter(c=>c.bh>=0.45*size&&c.bh<=2.6*size&&c.bw<=3.2*size&&c.bw>=0.2*size); for(const c of wr) c.own=own(c);
  const dash=c=>{ let mis=0,k=0; for(let x=c.x0;x<=c.x1;x++){ let a=-1,b=-1,n=0; for(let y=c.y0;y<=c.y1;y++) if(bits[y*w+x]){ if(a<0) a=y; b=y; n++; } if(a>=0){ k++; if(b-a+1>n||n>2.2*pen+2) mis++; } } return mis<=0.15*k&&c.bw>1.2*pen; };
  for(const c of wr) if(!c.own&&dash(c)) c.dash=true;
  const txt=p=>{ if(p.capU||p.capD) return false; if(p.eUp||p.eDown) { const c=B.find(c=>p.x>=c.x0&&p.x<=c.x1&&p.y>=c.y0&&p.y<=c.y1); if(!c||c.bh>2.2*size) return false; } let n=0,m=0; for(const s of [-1,1]){ let X=p.x+s*p.r, Y=p.y; for(let k=0;k<4;k++){ const c=wr.filter(c=>!c.dash&&c.y0<=Y+0.5*size&&c.y1>=Y-0.5*size&&(s>0?c.x0>X-1&&c.x0-X<0.75*size:c.x1<X+1&&X-c.x1<0.75*size)).sort((a,b)=>s>0?a.x0-b.x0:b.x1-a.x1)[0]; if(!c) break; n++; if(!c.own) m++; X=s>0?c.x1:c.x0; Y=(c.y0+c.y1)/2; } } return n>=2&&m>=1&&(m>=2||n>=3); };
  const run=new Map(), W1=wr.filter(c=>!c.dash).sort((a,b)=>a.x0-b.x0), par=W1.map((_,i)=>i), root=i=>{ while(par[i]!==i) i=par[i]; return i; };
  for(let i=0;i<W1.length;i++) for(let j=i+1;j<W1.length&&W1[j].x0<W1[i].x1+1.4*size;j++){ const a=W1[i],b=W1[j], o=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0); if(o>=0.3*Math.min(a.bh,b.bh)) par[root(j)]=root(i); }
  W1.forEach((c,i)=>{ const r=root(i); if(!run.has(r)) run.set(r,[]); run.get(r).push(c); });
  const line=p=>{ if(p.capU&&p.capD) return false; for(const L of run.values()) if(L.length>=4&&L.filter(c=>!c.own).length>=2&&L.some(c=>p.x>=c.x0-1&&p.x<=c.x1+1&&p.y>=c.y0-1&&p.y<=c.y1+1)) return true; return false; };
  const cut=[], keep=out.filter(p=>{ const w=txt(p)?'T':line(p)?'W':''; if(w) cut.push({...p,why:w}); return !w; }); return {pts:keep,cut,pen,hole:bs}; }
/* ---- equal decades from all ticks, also when the axis is broken into sections ---- */
function decadeComb(ticks,lo,hi){ const T=[...new Set(ticks.filter(t=>!t.grid).map(t=>t.p))].sort((a,b)=>a-b); if(T.length<14) return null; { const g=T.slice(1).map((v,i)=>v-T[i]), m=g.slice().sort((a,b)=>a-b)[g.length>>1]; if(g.filter(v=>Math.abs(v-m)<=Math.max(1.5,0.08*m)||Math.abs(v-2*m)<=Math.max(1.5,0.08*m)).length>0.6*g.length) return null; } const L=hi-lo, LG=[2,3,4,5,6,7,8,9].map(Math.log10); let best=null;
  for(let D=0.05*L;D<0.5*L;D*=1.003) for(let f=0;f<1;f+=Math.min(0.02,1/D)){ let n=0,maj=0; for(const p of T){ let r=(hi-p)/D-f; r-=Math.floor(r); const tl=Math.max(2,0.017*D); if(r*D<=tl||(1-r)*D<=tl){ n++; maj++; continue; } for(const g of LG) if(Math.abs(r-g)*D<=Math.min(tl,0.02*D+0.5)){ n++; break; } } let want=8.2*L/D; const sc=n/T.length*Math.min(1,n/want)-0.0; if(maj>=3&&(!best||sc>best.sc)) best={sc,D,f,n,maj}; }
  if(S.debug) S.combBest=best; if(!best||best.n<0.72*T.length||best.sc<0.6) return null; const M=[]; for(let k=0;;k++){ const p=hi-(k+best.f)*best.D; if(p<lo-3) break; const t=T.filter(q=>Math.abs(q-p)<=3).sort((a,b)=>Math.abs(a-p)-Math.abs(b-p))[0]; M.push(t!==undefined?t:p); } const odd=T.filter(p=>{ let r=(hi-p)/best.D-best.f; r-=Math.floor(r); return !(r*best.D<=3||(1-r)*best.D<=3||LG.some(g=>Math.abs(r-g)*best.D<=3)); }); return {...best,M,odd}; }

async function combVote(c,ax,toks){ // the ticks give the decades, the labels only vote for the powers; a jump is allowed where the axis is broken
  const {W,H}=S,bx=S.box, P=c.M, reads=[], at=ax==='x'?'cx':'cy', yl=S.axes.left?S.axes.left.c0:bx.L, xb=S.axes.bottom?S.axes.bottom.c1:bx.B, p80=T=>{ const v=T.filter(t=>!t.grid).map(t=>t.out||0).sort((a,b)=>a-b); return v.length?v[Math.floor(0.8*(v.length-1))]:0; }, oY=p80(S.ticksY), oX=p80(S.ticksX);
  const h0=Math.max(9,Math.min(0.024*H,0.2*c.D)), take=(k,s,w)=>{ s=String(s).replace(/[−–—~]/g,'-').replace(/[lI|]/g,'1').replace(/[Oo]/g,'0').replace(/\s+/g,''); let m=s.match(/10\^?(-?)(\d{1,2})$/)||s.match(/^(-?)(\d{1,2})$/); if(m) reads.push({k,neg:m[1]==='-',d:m[2],w}); };
  const G=P.map(p=>ax==='y'?powerAt(p,yl-oY-1,h0):null), good=g=>g&&g.D&&g.D.every(v=>Math.max(...v)>=0.85);
  for(let k=0;k<P.length;k++){ const p=P[k]; if(good(G[k])||(G[k]&&G[k].ten&&!G[k].D)) continue; for(const t of toks||[]) if(Math.abs(t[at]-p)<0.2*c.D&&/^-?10\^-?\d+$/.test(t.text)) take(k,t.text.split('^')[1],1.2);
    const near=ax==='y'?readLabelStrip(Math.max(0,yl-oY-5.5*h0),p-1.7*h0,yl-oY-2,p+1.1*h0):[]; for(const t of near) if(/\^/.test(t.text)) take(k,t.text.split('^')[1],1.2);
    for(const f of [2.2,3.0,4.2]){ const C=ax==='y'?crop(Math.max(0,yl-oY-f*h0),Math.max(0,p-1.7*h0),yl-oY-2,p+0.25*h0,5):crop(p-0.4*h0,xb+oX+1,p+f*h0,Math.min(H-1,xb+oX+2.2*h0),5); if(!C) continue; const r=await ocrWords(C,7,'0123456789-'); take(k,r.text,0.8); } }
  const big=g=>g.D.map(v=>v.indexOf(Math.max(...v))).join(''), Gs=G.filter(good); const neg=Gs.filter(g=>g.neg).length>0.5*Gs.length; let vee=null; if(Gs.length>=3) for(let e0=1-P.length;e0<0;e0++) if(G.every((g,k)=>!good(g)||+big(g)===Math.abs(e0+k))) vee=e0; /* 1 0 1 2 3: the sign changes at 10^0 */ const mn=k=>vee!==null?vee+k<0:neg; G.forEach((g,k)=>{ if(g&&g.D) g.neg=mn(k); }); const dup=vee===null&&!neg&&new Set(Gs.map(big)).size<Gs.length;
  const m=(k,e)=>{ if(Gs.length>=2&&(e<0)!==mn(k)&&e!==0) return -2; let s=0; const t=String(Math.abs(e)), g=G[k]; if(g&&g.D&&g.D.length===t.length&&(e<0)===g.neg){ let q=1; if(false) q=0; for(let z=0;z<t.length;z++) q=Math.min(q,g.D[z][+t[z]]); s+=3*q; } else if(g&&g.D&&e!==1) s-=0.5; if(g&&g.D&&(e<0)!==g.neg) s-=0.6; if(g&&g.ten&&!g.D&&e===1) s+=1.6; for(const r of reads) if(r.k===k){ if((r.d==='10'||r.d==='0'||r.d==='1')&&Math.abs(e)===+r.d) s+=0.1; else if(r.d===t) s+=0.6*r.w*(t.length>1?1.2:1)+((e<0)===r.neg?0.25:-0.1); else if(t.length===2&&r.d.length===1&&(r.d===t[1])) s+=0.3*r.w; else if(r.d==='1'+t||r.d==='0'+t) s+=0.4*r.w; } return s>0&&s<0.5?0:s; };
  const E=40,N=2*E+1,n=P.length; let prev=new Float64Array(N); const back=[]; for(let i=0;i<N;i++) prev[i]=m(0,i-E);
  const ev=k=>{ const a=Math.min(P[k-1],P[k])+3,b=Math.max(P[k-1],P[k])-3; return c.odd.some(o=>o>a&&o<b)||(c.gaps||[]).some(g=>g>a&&g<b); };
  for(let k=1;k<n;k++){ const cost=ax==='y'?(dup?(ev(k)?0.9:2.8):99):99; let bi=0; for(let i=1;i<N;i++) if(prev[i]>prev[bi]) bi=i; const cur=new Float64Array(N), bk=new Int16Array(N); for(let i=0;i<N;i++){ const s=i>0?prev[i-1]:-1e9, j=prev[bi]-cost; if(s>=j){ cur[i]=s; bk[i]=i-1; } else { cur[i]=j; bk[i]=bi; } cur[i]+=m(k,i-E); } prev=cur; back.push(bk); }
  let i=0; for(let q=1;q<N;q++) if(prev[q]>prev[i]) i=q; const tot=prev[i]; let sec=-1e9; const ex=[]; { let q=i; ex[n-1]=q-E; for(let k=n-1;k>0;k--){ q=back[k-1][q]; ex[k-1]=q-E; } } const sg=[]; ex.forEach((e,k)=>{ if(!k||e!==ex[k-1]+1) sg.push({k0:k,k1:k}); else sg[sg.length-1].k1=k; });
  if(S.debug) (S.cv=S.cv||[]).push({ax,ex,tot,G:G.map(g=>g?(g.D?(g.neg?'-':'')+g.D.map(v=>{ const i=v.indexOf(Math.max(...v)); return i+'('+v[i].toFixed(1)+')'; }).join(''):'ten'):'x').join(' '),reads:P.map((_,k)=>reads.filter(r=>r.k===k).map(r=>(r.neg?'-':'')+r.d).join(',')),D:c.D});
  for(const g of sg){ let ok=0,s=0,alt=0; for(let k=g.k0;k<=g.k1;k++){ const v=m(k,ex[k]); s+=v; if(v>=0.7) ok++; } for(let d=-9;d<=9;d++) if(d){ let q=0; for(let k=g.k0;k<=g.k1;k++) q+=m(k,ex[k]+d); alt=Math.max(alt,q); } g.sure=(ok>=2||(ok===1&&s>=1.5))&&s>1.25*alt; }
  if(dup) for(let k=1;k<n-1;k++) if(m(k,ex[k])<0.5){ const a=ex[k-1]===ex[k]-1, b=ex[k+1]===ex[k]+1; if(a&&b) continue; if(!(a!==b&&ev(k)===!a&&ev(k+1)===!b)) return null; }
  if(sg.some(g=>!g.sure)) return null; const e0=ex[0], mk=(n-1)/2, mp=P.reduce((s,v)=>s+v,0)/n; let xy=0,xx=0; P.forEach((v,k)=>{xy+=(k-mk)*(v-mp);xx+=(k-mk)**2;}); const a1=xy/xx, a0=mp-a1*(mk+e0);
  const pts=P.map((p,k)=>({p,snapped:true,v:10**ex[k],fv:e0+k,raw:'10^'+ex[k]})), cal={mode:'log',a0,a1,pts,ref:[{p:round2(a0+a1*e0),v:10**e0},{p:round2(a0+a1*(e0+n-1)),v:10**(e0+n-1)}]};
  if(sg.length>1){ cal.segs=sg.map((g,j)=>{ const lo=j?(c.odd.concat(c.gaps||[]).find(o=>o<P[g.k0-1]-3&&o>P[g.k0]+3)??(P[g.k0-1]+P[g.k0])/2):1e9; return {lo,shift:ex[g.k0]-(e0+g.k0)}; }); } return cal; }
function axisGaps(){ const b=S.box,l=S.axes.left,{W}=S,g=[]; if(!l) return g; for(let y=b.T+5;y<b.B-5;y++){ let on=false; for(let x=l.c0;x<=l.c1;x++) if(S.lum[y*W+x]<S.darkT) on=true; if(!on) g.push(y); } return g; }

function powerAt(p,yl,h0){ // the label printed next to a decade tick: find its 10, then read only the small figures above it
  const R=inkRect(yl-6*h0,p-1.9*h0,yl,p+1.3*h0); if(!R) return null; const {comps,lab}=ccRect(R); let C=comps.filter(c=>c.n>=4&&c.h<=2.2*h0&&c.w<=2.6*h0&&c.y0>0&&c.y1<R.h-1&&!(c.x1>=R.w-2&&c.h<0.5*h0)).sort((a,b)=>b.x1-a.x1); if(C.length<2) return null;
  const L=[C[0]]; let x=C[0].x0; if(R.w-C[0].x1>3.2*h0) return null; for(const c of C.slice(1)){ if(x-c.x1>0.75*h0) break; L.push(c); x=Math.min(x,c.x0); } if(L.length<2) return null;
  // the 10: two tall figures side by side on one baseline
  const T=L.slice().sort((a,b)=>a.x0-b.x0); let best=null; for(let i=0;i<T.length;i++) for(let j=i+1;j<T.length;j++){ const a=T[i],b=T[j]; if(Math.abs(a.y1-b.y1)>0.22*b.h||Math.abs(a.h-b.h)>0.25*b.h||a.w>0.75*a.h||b.x0-a.x1>0.5*b.h||b.x0<a.x0+2||b.w<0.45*b.h) continue; const s=b.h; if(!best||s>best.s) best={a,b,s}; } if(!best) return null;
  S.paX=[R.x0+best.a.x0,R.y0+best.b.y0,R.y0+best.b.y1]; const {b,a}=best, E=T.filter(c=>c!==a&&c!==b&&c.x0>=b.x0+0.45*b.w&&c.y1<b.y1-0.18*b.h&&(c.y0+c.y1)/2<b.y0+0.45*b.h); if(!E.length){ const Z=T.filter(c=>c!==a&&c.x0>a.x1-1&&Math.abs(c.y1-b.y1)<=0.22*b.h&&Math.abs(c.h-b.h)<=0.25*b.h&&c.w>=0.45*b.h); if(Z.length>=2&&Z.length<=6){ const v=new Array(10).fill(0); v[Z.length]=1; return {neg:false,D:[v],ten:true,plain:true}; } return {ten:true}; } mendPieces(R,lab,E,b.h); const W=wordGlyphs(R,lab,[a,b,...E]), sup=W.glyphs.filter(g=>g.role==='sup'); if(!sup.length||sup.length>3) return {ten:true};
  let neg=false; const D=[]; for(const g of sup){ const q=g.w/g.h; if(g.kind==='minus'||(q>1.7&&g.h<0.4*b.h)){ neg=true; continue; } const pr=classifyGlyph(g.feat); if(!pr) continue; const v=new Array(10).fill(0); pr.forEach((t,i)=>{ const c=GLYPH_CLASSES[i]; if(/^\d$/.test(c)) v[+c]+=t; }); const sm=v.reduce((s,q)=>s+q,0); const ref=g.h>=0.45*b.h&&g.h<=1.15*b.h; if(!ref&&sup.length>1) continue; if(sm>0.001&&sm<0.7) for(let z=0;z<10;z++) v[z]*=0.6/sm; D.push(v); } { const mx=D.map(v=>Math.max(...v)); if(D.length>1&&Math.max(...mx)>=0.85) for(let z=D.length-1;z>=0;z--) if(mx[z]<0.3) D.splice(z,1); } if(!D.length||D.length>2) return {ten:true}; return {neg,D,ten:true}; }

/* ---- several data sets stacked in one frame: link the symbols into sets, each on the scale of its own section ---- */
function linkSets(Q,w,h,D){ const near=0.14*w, T=[]; const P=Q.slice().sort((a,b)=>a.x-b.x); const diff=(a,t)=>{ const n=t.pts.length, op=t.pts.filter(p=>p.open).length/n; let c=0; c+=0.85*Math.abs((a.open?1:0)-op); const kd=t.pts.filter(p=>p.kind===a.kind).length/n; c+=0.18*(1-kd); return c; };
  const pred=(t,x)=>{ const u=t.pts.slice(-5); const l=u[u.length-1]; if(u.length<2) return l.y; let mx=0,my=0; for(const p of u){ mx+=p.x; my+=p.y; } mx/=u.length; my/=u.length; let a=0,b=0; for(const p of u){ a+=(p.x-mx)*(p.y-my); b+=(p.x-mx)**2; } let k=b>1?a/b:0; k=Math.max(-0.5*D/(0.1*w),Math.min(1.6*D/(0.1*w),k)); return l.y+0.75*k*(x-l.x)+0.25*(my-l.y); };
  const lost=[]; for(let i=0;i<P.length;){ const G=[P[i]]; let j=i+1; while(j<P.length&&P[j].x-P[i].x<=0.012*w) G.push(P[j++]); i=j; const C=[]; for(const g of G) T.forEach((t,k)=>{ const last=t.pts[t.pts.length-1]; if(g.x-last.x<0.006*w) return; const dy=Math.abs(g.y-pred(t,g.x))/D, c=dy+diff(g,t)+0.05*Math.max(0,(g.x-last.x)/(0.1*w)-1); if(c<1.0) C.push({g,k,c}); }); C.sort((a,b)=>a.c-b.c); const ug=new Set(),uk=new Set(); for(const q of C){ if(ug.has(q.g)||uk.has(q.k)) continue; ug.add(q.g); uk.add(q.k); T[q.k].pts.push(q.g); } for(const g of G) if(!ug.has(g)){ if(g.x<=(P[0].x+near)) T.push({pts:[g]}); else lost.push(g); } }
  // one data set that was picked up in two pieces
  const op=t=>t.pts.filter(p=>p.open).length>t.pts.length/2; for(let again=true;again;){ again=false; for(let i=0;i<T.length&&!again;i++) for(let j=0;j<T.length;j++){ if(i===j||T[i].pts.length<T[j].pts.length||T[i].pts.length<5) continue; if(op(T[i])!==op(T[j])&&T[j].pts.length>5) continue; const L=T[i].pts; let n=0,c=0; for(const p of T[j].pts){ let a=null,b=null; for(const q of L){ if(q.x<=p.x) a=q; else if(!b) b=q; } const y=a&&b?a.y+(b.y-a.y)*(p.x-a.x)/(b.x-a.x):null; if(y===null) continue; n++; if(Math.abs(p.y-y)<0.22*D) c++; } if(n>=0.6*T[j].pts.length&&c>=0.75*n){ T[i].pts=L.concat(T[j].pts).sort((a,b)=>a.x-b.x).filter((p,k,A)=>!A.some((q,m)=>m<k&&Math.abs(q.x-p.x)<0.006*w&&Math.abs(q.y-p.y)<0.08*D)); T.splice(j,1); again=true; break; } } }
  // points left over that sit in a gap of exactly one set of their own kind
  for(const g of lost.slice()){ const c=T.filter(t=>t.pts.length>=5&&op(t)===g.open).map(t=>{ const n=t.pts.reduce((a,b)=>Math.abs(b.x-g.x)<Math.abs(a.x-g.x)?b:a); return {t,n,d:Math.abs(n.y-g.y)/D,dx:Math.abs(n.x-g.x)}; }).filter(q=>q.dx>0.006*w&&q.dx<0.12*w&&q.d<0.55).sort((a,b)=>a.d-b.d); if(c.length&&(c.length===1||c[0].d<0.5*c[1].d)){ c[0].t.pts.push(g); c[0].t.pts.sort((a,b)=>a.x-b.x); lost.splice(lost.indexOf(g),1); } }
  for(const t of T) if(t.pts.length>=6) t.pts=t.pts.filter((p,i,A)=>{ if(p.capU&&p.capD) return true; const n=A.filter(q=>q!==p).sort((a,b)=>Math.abs(a.x-p.x)-Math.abs(b.x-p.x)).slice(0,4); const l=n.filter(q=>q.x<p.x).sort((a,b)=>b.x-a.x)[0], r=n.filter(q=>q.x>=p.x).sort((a,b)=>a.x-b.x)[0]; if(!l||!r) return true; const y=l.y+(r.y-l.y)*(p.x-l.x)/Math.max(1,r.x-l.x); if(Math.abs(p.y-y)<=0.3*D+0.5*Math.abs(l.y-r.y)) return true; lost.push(p); return false; });
  { const big=Math.max(...T.map(t=>t.pts.length)); if(big>=10) for(let i=T.length-1;i>=0;i--) if(T[i].pts.length<5) lost.push(...T.splice(i,1)[0].pts); } // a few odd marks are not a data set
  const kd=t=>{ const c={}; for(const p of t.pts) c[p.kind]=(c[p.kind]||0)+1; return Object.keys(c).sort((a,b)=>c[b]-c[a])[0]; };
  for(const g of lost.slice()){ if(!(g.eUp||g.eDown)) continue; const c=T.filter(t=>t.pts.length>=5&&!t.pts.some(p=>Math.abs(p.x-g.x)<0.006*w)).map(t=>{ let l=null,r=null; for(const p of t.pts){ if(p.x<g.x) l=p; else if(!r) r=p; } const y=l&&r?l.y+(r.y-l.y)*(g.x-l.x)/(r.x-l.x):(l||r).y; return {t,d:Math.abs(g.y-y)/D,o:op(t)===g.open,k:kd(t)===g.kind,in:!!(l&&r)}; }).sort((a,b)=>a.d-b.d);
    const put=q=>{ q.t.pts.push(g); q.t.pts.sort((a,b)=>a.x-b.x); lost.splice(lost.indexOf(g),1); }; if(c.length&&c[0].d<0.2&&c[0].in&&(c.length===1||c[1].d>0.6)){ put(c[0]); continue; } const s=c.filter(q=>q.o&&q.k), u=c.filter(q=>q.o); if(s.length&&s[0].d<1.4&&(s.length===1||s[0].d<0.5*s[1].d)) put(s[0]); else if(u.length&&u[0].d<1.1&&u[0].in&&(u.length===1||u[0].d<0.5*u[1].d)) put(u[0]); }
  return {sets:T.filter(t=>t.pts.length>=3),lost:lost.concat(T.filter(t=>t.pts.length<3).flatMap(t=>t.pts))}; }
function stackedSets(bits,w,h,x0,y0,cal){ const D=Math.abs(cal.a1), ex=S.excl.map(r=>({x0:r.x0-x0,x1:r.x1-x0,y0:r.y0-y0,y1:r.y1-y0})); const m=symbolScan(bits,w,h,ex); let Q=m.pts; const fr=Q.filter(p=>!p.open).map(p=>p.r).sort((a,b)=>a-b);
  if(fr.length>=5){ let best=0,bs=0; for(const v of fr){ const c=fr.filter(u=>u>=0.88*v&&u<=1.25*v).length; const sc=c*Math.sqrt(v); if(sc>best){ best=sc; bs=v; } } Q=Q.filter(p=>p.open||(p.r>=0.72*bs&&p.r<=1.6*bs)); }
  const cut=m.cut; Q=Q.filter(p=>{ const tip=Q.some(q=>{ if(q===p||Math.abs(q.x-p.x)>4+0.2*p.r) return false; const low=q.y+q.eDown-p.y, up=p.y-(q.y-q.eUp); if(q.y<p.y&&p.eDown===0&&q.eDown>0&&low>=-1.6*p.r-2&&low<=1.6*p.r+2) return true; return q.y>p.y&&p.eUp===0&&q.eUp>0&&Math.abs(up)<=0.6*p.r+2&&p.eDown>0&&q.eDown>0&&!p.open&&q.r>=0.9*p.r; }); if(tip) cut.push({...p,why:'A'}); return !tip; }); // a cap or an arrow head at the end of another bar
  const L=linkSets(Q,w,h,D); if(S.debug){ S.dbg.sets=L; S.dbg.cut=cut; } const seg=y=>{ const Y=y+y0; for(const g of cal.segs.slice().reverse()) if(Y<g.lo) return g; return cal.segs[0]; };
  return L.sets.map(t=>{ const f=t.pts.slice(0,Math.min(3,t.pts.length)), sh=f.map(p=>seg(p.y).shift).sort((a,b)=>a-b)[f.length>>1], op=t.pts.filter(p=>p.open).length>t.pts.length/2, c={}; for(const p of t.pts) c[p.kind]=(c[p.kind]||0)+1; const kind=Object.keys(c).sort((a,b)=>c[b]-c[a])[0]; return {pts:t.pts,shift:sh,name:(op?'open ':'filled ')+kind+'s'}; }).sort((a,b)=>a.pts[0].y-b.pts[0].y); }

/* ---- one plot, one colour, several kinds of symbol: every kind is a data set ---- */
function kindSets(bits,w,h){ const ex=S.excl.map(r=>({x0:r.x0-S.inner.x0,x1:r.x1-S.inner.x0,y0:r.y0-S.inner.y0,y1:r.y1-S.inner.y0})), m=symbolScan(bits,w,h,ex,true); let Q=m.pts; const bar=p=>p.eUp||p.eDown;
  Q=Q.filter(p=>!Q.some(q=>q!==p&&Math.abs(q.x-p.x)<=4+0.2*p.r&&q.r>=p.r&&((q.y<p.y&&!p.eDown&&q.eDown&&Math.abs(q.y+q.eDown-p.y)<=1.6*p.r)||(q.y>p.y&&!p.eUp&&q.eUp&&Math.abs(q.y-q.eUp-p.y)<=1.6*p.r))));
  const op=Q.filter(p=>p.open), fi=Q.filter(p=>!p.open); if(op.length<3||op.filter(bar).length<0.6*op.length||Q.length<6||Q.length>200||op.length<0.25*Q.length||(fi.length>=3&&median(op.map(p=>p.r))<0.8*median(fi.map(p=>p.r)))) return null;
  const G=new Map(); for(const p of Q){ const k=(p.open?'open ':'filled ')+p.kind+'s'; if(!G.has(k)) G.set(k,[]); G.get(k).push(p); }
  const fl=v=>median(v.map(p=>p.fill)); for(const [k,v] of [...G]) if(k==='open circles'&&v.length<3&&G.has('open squares')&&fl(v)>=0.72){ G.get('open squares').push(...v); G.delete(k); }
  for(const [k,v] of [...G]) if(v.length<2){ const t=[...G].filter(([q,u])=>q!==k&&q.split(' ')[0]===k.split(' ')[0]&&u.length>=2).sort((a,b)=>b[1].length-a[1].length)[0]; if(t){ t[1].push(...v); G.delete(k); } }
  return [...G].map(([name,pts])=>({name,pts:pts.sort((a,b)=>a.x-b.x)})).sort((a,b)=>b.pts.length-a.pts.length); }

/* ---- a log axis of one to three decades whose ends are the frame, with labels like 1.0, .1, .01 ---- */
async function shortLog(ax,toks){ const bx=S.box, y=ax==='y', lo=y?bx.T:bx.L, hi=y?bx.B:bx.R, L=hi-lo, T=[...new Set((y?S.ticksY:S.ticksX).filter(t=>!t.grid).map(t=>t.p))].filter(p=>p>lo+4&&p<hi-4).sort((a,b)=>a-b); let best=null;
  for(const N of [1,2,3]){ if(T.length<7*N) continue; const D=L/N, tol=Math.max(3,0.012*D); let n=0; const got=new Set(); for(const p of T){ const f=y?(hi-p)/D:(p-lo)/D, k=Math.floor(f+tol/D), r=f-k; let hit=0; for(let m=1;m<10;m++) if(Math.abs(r-Math.log10(m))*D<=tol){ hit=m; break; } if(hit){ n++; got.add(k*10+hit); } } const sc=Math.min(n/T.length,got.size/(9*N-1)); if(!best||sc>best.sc) best={N,D,sc}; }
  if(S.debug) (S.sl=S.sl||[]).push({ax,best,n:T.length,toks:(toks||[]).map(t=>t.text+'@'+Math.round(y?t.cy:t.cx))}); if(!best||best.sc<0.85) return null; const {N,D}=best, P=[]; for(let k=0;k<=N;k++) P.push(y?hi-k*D:lo+k*D);
  const {W,H}=S, h0=Math.max(10,0.03*H), vote=new Map(), add=(k,s,w)=>{ s=String(s).replace(/[lI|]/g,'1').replace(/[Oo]/g,'0').replace(/,/g,'.').replace(/\s+/g,''); let e=null; if(/^0?\.0*1$/.test(s)) e=-(s.split('.')[1].length); else if(/^10*(\.0+)?$/.test(s)) e=s.split('.')[0].length-1; else if(/^0+1$/.test(s)) e=-(s.length-(s[0]==='0'&&s.length>2?0:1)); const m=s.match(/^10\^(-?\d+)$/); if(m) e=+m[1]; if(e===null) return; const o=e-k; vote.set(o,(vote.get(o)||new Map()).set(k,Math.max((vote.get(o)&&vote.get(o).get(k))||0,w))); };
  for(let k=0;k<=N;k++) for(const t of toks||[]) if(Math.abs((y?t.cy:t.cx)-P[k])<0.08*D+4) add(k,t.text,1);
  const xl=S.axes.left?S.axes.left.c0:bx.L, xb=S.axes.bottom?S.axes.bottom.c1:bx.B; for(let k=0;k<=N;k++) for(const f of [2.4,3.4]){ const C=y?crop(Math.max(0,xl-3-f*h0),Math.max(0,P[k]-0.85*h0),xl-3,Math.min(H-1,P[k]+0.85*h0),5):crop(Math.max(0,P[k]-0.5*f*h0),xb+3,Math.min(W-1,P[k]+0.5*f*h0),Math.min(H-1,xb+2*h0),5); if(!C) continue; const g=powerGlyphs(C.getContext?C:C.canvas||C.c||C.cv); if(g!==null) add(k,g,0.95); if(S.debug) S.sl[S.sl.length-1]['g'+k+'_'+f]=g; const r=await ocrWords(C,7,'0123456789.'); add(k,r.text,0.9); if(S.debug) S.sl[S.sl.length-1]['r'+k+'_'+f]=r.text; }
  const R=[...vote].map(([o,m])=>({o,n:m.size,s:[...m.values()].reduce((a,b)=>a+b,0)})).sort((a,b)=>b.s-a.s); if(!R.length||R[0].n<2||(R[1]&&R[1].s>0.6*R[0].s)) return null; const e0=R[0].o, a1=y?-D:D, a0=P[0]-a1*e0, pts=P.map((p,k)=>({p,snapped:true,v:+(10**(e0+k)).toPrecision(6),fv:e0+k,raw:'10^'+(e0+k)}));
  return {mode:'log',a0,a1,pts,ref:[{p:round2(P[0]),v:pts[0].v},{p:round2(P[N]),v:pts[N].v}]}; }

/* reads 1.0, .1, .01, 0.1, 10 ... from the shapes alone: a dot, a thin 1, a 0 with a hole */
function powerGlyphs(C){ const w=C.width,h=C.height,d=C.getContext('2d').getImageData(0,0,w,h).data, ink=new Uint8Array(w*h), seen=new Uint8Array(w*h), out=[]; for(let i=0;i<w*h;i++) ink[i]=d[4*i]+d[4*i+1]+d[4*i+2]<384?1:0;
  const flood=(i0,v)=>{ const st=[i0]; seen[i0]=1; let n=0,x0=w,x1=0,y0=h,y1=0; while(st.length){ const i=st.pop(),x=i%w,y=(i/w)|0; n++; if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; for(const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]){ const X=x+a,Y=y+b,j=Y*w+X; if(X>=0&&Y>=0&&X<w&&Y<h&&!seen[j]&&ink[j]===v){ seen[j]=1; st.push(j); } } } return {n,x0,x1,y0,y1,w:x1-x0+1,h:y1-y0+1}; };
  const holes=[]; for(let i=0;i<w*h;i++) if(!seen[i]){ const c=flood(i,ink[i]); const e=c.x0===0||c.y0===0||c.x1===w-1||c.y1===h-1; if(ink[i]){ if(!e) out.push(c); } else if(!e) holes.push(c); }
  const tall=out.filter(c=>c.h>=0.25*h).sort((a,b)=>b.x1-a.x1); if(!tall.length) return null; const H=tall[0].h, run=[tall[0]]; for(const c of tall.slice(1)){ const l=run[run.length-1]; if(c.x1<l.x0-1.1*H) break; if(Math.abs(c.y1-tall[0].y1)<0.25*H) run.push(c); } // the word next to the axis, not the title beside it
  const big=run.filter(c=>c.h>=0.75*H&&c.h<=1.3*H).sort((a,b)=>a.x0-b.x0); if(!big.length||big.length>5) return null; const base=median(big.map(c=>c.y1));
  let t=''; const all=big.concat(out.filter(c=>c.h<0.4*H&&c.w<0.4*H&&c.h>=0.08*H&&c.w>=0.08*H&&Math.abs(c.y1-base)<0.2*H&&c.x0>=big[0].x0-0.8*H)).sort((a,b)=>a.x0-b.x0);
  for(const c of all){ if(c.h<0.4*H){ t+='.'; continue; } const hole=holes.some(q=>q.x0>c.x0&&q.x1<c.x1&&q.y0>c.y0&&q.y1<c.y1&&q.h>0.4*c.h); const hq=hole&&holes.find(q=>q.x0>c.x0&&q.x1<c.x1&&q.y0>c.y0&&q.y1<c.y1&&q.h>0.4*c.h); if(hole&&c.w>0.98*c.h){ if(c.w>1.6*c.h) return null; t+=(hq.x0+hq.x1)/2<(c.x0+c.x1)/2?'01':'10'; } else if(hole&&c.w>0.45*c.h) t+='0'; else if(!hole&&c.w<0.6*c.h) t+='1'; else return null; } return (t.match(/[.]/g)||[]).length<=1&&/1/.test(t)?t:null; }

/* ---- several nearly straight lines that cross each other (solid, dashed, dash-dot): each is found on its own ---- */
function fanLines(bits0,w,h,pts,boxes){ const bits=Uint8Array.from(bits0), mask=new Uint8Array(w*h), rect=(x0,x1,y0,y1)=>{ for(let y=Math.max(0,Math.floor(y0));y<=Math.min(h-1,y1);y++) for(let x=Math.max(0,Math.floor(x0));x<=Math.min(w-1,x1);x++){ bits[y*w+x]=0; mask[y*w+x]=1; } };
  const m=0.025*Math.min(w,h); rect(0,w,0,m); rect(0,w,h-m,h); rect(0,m,0,h); rect(w-m,w,0,h); for(const b of boxes) rect(b.x0,b.x1,b.y0,b.y1);
  for(const p of pts){ const r=0.6*Math.max(p.bw||8,p.bh||8)+2; rect(p.x-r,p.x+r,p.y-r,p.y+r); if(p.eUp||p.eDown){ rect(p.x-3,p.x+3,p.y-p.eUp-3,p.y+p.eDown+3); for(const y of [p.y-p.eUp,p.y+p.eDown]) rect(p.x-r,p.x+r,y-3,y+3); } }
  const per=[]; for(let x=0;x<w;x++){ let n=0,on=0; for(let y=0;y<h;y++){ const b=bits[y*w+x]; if(b&&!on) n++; on=b; } per.push(n); } let lo=0,hi=w-1; const near=x=>{ let k=0; for(let i=Math.max(0,x-12);i<=Math.min(w-1,x+12);i++) if(per[i]>=2) k++; return k>=13; }; while(lo<hi&&!near(lo)) lo++; while(hi>lo&&!near(hi)) hi--; const span=hi-lo; if(span<0.35*w) return [];
  const A=Math.round(lo+0.07*span), B=Math.round(hi-0.1*span), N=90, X=[...Array(N)].map((_,i)=>Math.round(A+(B-A)*i/(N-1))), f=X.map(x=>(x-A)/(B-A)), fat=dilateV(bits,w,h,1), used=new Uint8Array(w*h), Y0=Math.ceil(m), Y1=Math.floor(h-m), out=[], C=[-4,-2,0,2,4,6,8].map(c=>c*0.004*h);
  function dilateV(b,w,h,r){ const o=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(b[y*w+x]) for(let k=-r;k<=r;k++) if(y+k>=0&&y+k<h) o[(y+k)*w+x]=1; return o; }
  const test=(a,b,c,full)=>{ let hit=0,all=0,nh=0,na=0,gap=0,mg=0; for(let i=0;i<N;i++){ const y=Math.round(a+(b-a)*f[i]+4*c*f[i]*(1-f[i])); if(y<0||y>=h) return null; const j=y*w+X[i]; if(mask[j]) continue; all++; const v=fat[j]; if(v){ hit++; gap=0; } else if(++gap>mg) mg=gap; if(!used[j]){ na++; if(v) nh++; } if(!full&&i===30&&hit<8) return null; } return {hit:hit/Math.max(1,all),nh:nh/Math.max(1,na),na,all,mg}; };
  const st=Math.max(1,Math.round(h/500)), L=[]; for(let a=Y0;a<Y1;a+=st) for(let b=Y0;b<Y1;b+=st) for(const c of C){ const t=test(a,b,c); if(t&&t.all>0.6*N&&t.hit>=0.5&&t.mg<=0.14*N) L.push({a,b,c,...t}); } if(S.debug) S.fan={lo,hi,A,B,n:L.length};
  const yy=(q,x)=>{ const g=(x-A)/(B-A); return q.a+(q.b-q.a)*g+4*q.c*g*(1-g); }, tk=Math.max(3,Math.round(0.006*h)), paint=list=>{ used.fill(0); for(const q of list) for(const x of X){ const y=Math.round(yy(q,x)); for(let k=-tk;k<=tk;k++) if(y+k>=0&&y+k<h) used[(y+k)*w+x]=1; } };
  const polish=best=>{ best.s=-1; for(let d=2;d>=0.24;d/=2) for(let k=0;k<3;k++) for(const [i,j,l] of [[0,0,0],[d,0,0],[-d,0,0],[0,d,0],[0,-d,0],[0,0,d],[0,0,-d]]){ const q={a:best.a+i,b:best.b+j,c:best.c+l}; let s=0; for(const x of X){ const z=Math.round(yy(q,x)); if(z<2||z>h-3) continue; const J=z*w+x; if(mask[J]) continue; s+=((bits[J]?1:0)+(bits[J-w]?0.5:0)+(bits[J+w]?0.5:0))*(used[J]?0.4:1); } if(s>best.s) best={...best,...q,s}; } return best; };
  const pick=()=>{ let best=null; for(const q of L){ const t=test(q.a,q.b,q.c,true); if(!t||t.na<0.25*N||t.nh<0.5) continue; const v=t.nh*Math.sqrt(t.na/N)+0.5*t.hit; if(!best||v>best.v) best={...q,...t,v}; } return best&&polish(best); };
  const own=(q,rest)=>{ paint(rest); const t=test(q.a,q.b,q.c,true); return t?t.nh*t.na/N:0; };
  // in a fan the highest line on the left is the lowest on the right: best chain of lines that all cross each other
  used.fill(0); const sep=0.011*h, near2=q=>{ let n=0,m=0; for(const x of X){ const z=Math.round(yy(q,x)); if(z<1||z>h-2||mask[z*w+x]) continue; m++; if(bits[z*w+x]) n++; } return m?n/m:0; }; for(const q of L) q.w=0.5*q.hit+0.5*near2(q)-0.46-0.0012*Math.abs(q.c)*1000/h;
  let K=L.filter(q=>q.w>0).sort((p,q)=>q.w-p.w).slice(0,3000).sort((p,q)=>q.a-p.a||p.b-q.b); let top=null; for(let i=0;i<K.length;i++){ const q=K[i]; q.t=q.w; q.from=null; for(let j=0;j<i;j++){ const p=K[j]; if(p.a-q.a>=sep&&q.b-p.b>=sep&&p.t+q.w>q.t){ q.t=p.t+q.w; q.from=p; } } if(!top||q.t>top.t) top=q; }
  let Q=[]; for(let q=top;q;q=q.from) Q.push({a:q.a,b:q.b,c:q.c}); if(Q.length>8) return []; for(let r=0;r<2;r++) for(let i=0;i<Q.length;i++){ paint(Q.filter((_,j)=>j!==i)); Q[i]=polish(Q[i]); }
  for(;Q.length;){ const o=Q.map((q,i)=>own(q,Q.filter((_,j)=>j!==i))), k=o.indexOf(Math.min(...o)); if(o[k]<0.15) Q.splice(k,1); else break; }
  if(S.debug) S.fan.own=Q.map((q,i)=>+own(q,Q.filter((_,j)=>j!==i)).toFixed(2));
  for(const q of Q){ const t=test(q.a,q.b,q.c,true)||{hit:0}, solid=t.hit>=0.95, at=x=>yy(q,x), ink=x=>{ const y=Math.round(at(x)); return y>1&&y<h-2&&(mask[y*w+x]||fat[y*w+x]); }, ext=(x,d)=>{ let last=x,g=0; for(let q=x+d;q>1&&q<w-1&&g<(solid?0.006:0.035)*w;q+=d){ if(q<lo-0.02*w||q>hi) break; if(ink(q)){ last=q; g=0; } else g++; } return last; }; out.push({at,solid,x0:ext(A,-1),x1:ext(B,1),hit:+t.hit.toFixed(2),a:q.a,b:q.b,c:q.c}); }
  const sol=out.filter(q=>q.solid); if(sol.length>=1){ const e0=Math.min(...sol.map(q=>q.x0)), e1=Math.max(...sol.map(q=>q.x1)); for(const q of out){ if(q.x1>e1&&q.x1-e1<0.12*w) q.x1=e1; if(q.x0<e0&&e0-q.x0<0.12*w) q.x0=e0; } } // labels at the line ends
  if(S.debug) S.fan.out=out; const cross=out.filter(p=>out.some(q=>q!==p&&(p.a-q.a)*(p.b-q.b)<0)); return cross.length>=3&&cross.length===out.length?out.sort((p,q)=>p.b-q.b):[]; }

/* ---- the small powers of 10 next to every decade tick, digit and minus sign together, in steps of one ---- */
function powerVote(M,ax='y',st=1){ if(ax==='x') return powerVoteX(M,st); const {H}=S, bx=S.box, L=S.axes.left, yl0=L?L.c0:bx.L, v=S.ticksY.filter(t=>!t.grid).map(t=>t.out||0).sort((a,b)=>a-b), yo=v.length?v[Math.floor(0.8*(v.length-1))]:0, P=M.M.slice().sort((a,b)=>b-a), D=M.D; { const n=P.length-1; if(Math.abs(P[0]+D-bx.B)<=0.045*D) P.unshift(bx.B); if(Math.abs(P[P.length-1]-D-bx.T)<=0.045*D) P.push(bx.T); }
  const G=P.map(p=>{ const o=[]; for(const f of [0.015,0.02,0.026,0.033]) for(const x of yo>1?[yl0,yl0-yo-1]:[yl0]){ let g=null; try{ g=powerAt(p,x,Math.max(6,Math.min(f*H,0.24*D))); }catch(e){} if(g&&g.D&&!g.plain&&g.D.every(q=>Math.max(...q)>=0.5)) o.push(g); } return o; });
  return powerFit(P,G,D,st); }
function powerFit(P,G,D,st=1){
  const one=(g,e)=>{ const t=String(Math.abs(e)); if(g.D.length!==t.length||(e<0)!==g.neg) return 0; let q=1; for(let z=0;z<t.length;z++) q=Math.min(q,g.D[z][+t[z]]); return q; }, R=[];
  const sg=G.map(o=>{ if(!o.length) return 0; const m=o.filter(g=>g.neg).length/o.length; return m>=0.8?-1:m<=0.2?1:0; }), z0=sg.indexOf(1), turn=z0>0&&sg[z0-1]===-1&&sg.every((v,k)=>k<z0?v<=0:v>=0)?z0:-1; // the minus sign goes away at 10^0
  for(let e0=-45;e0<=45;e0++){ let s=0,n=0; if(turn>=0&&e0+turn*st===0){ s+=0.8; n++; } G.forEach((o,k)=>{ if(!o.length) return; const q=o.reduce((a,g)=>a+one(g,e0+k*st),0)/o.length; s+=q; if(q>=0.45) n++; const wrong=o.filter(g=>e0+k*st!==0&&(e0+k*st<0)!==g.neg).length/o.length; s-=0.5*wrong; }); R.push({e0,s,n}); } R.sort((a,b)=>b.s-a.s); const [a,b]=R;
  if(S.debug) S.pl={P:P.map(Math.round),a,b,G:G.map(o=>o.map(g=>(g.neg?'-':'')+g.D.map(q=>q.indexOf(Math.max(...q))).join('')).join(','))}; if(a.n<2||a.s<0.9||a.s<1.5*Math.max(0,b.s)) return null;
  const n=P.length, mk=(n-1)/2, mp=P.reduce((x,y)=>x+y,0)/n; let xy=0,xx=0; P.forEach((q,k)=>{ xy+=(k-mk)*(q-mp); xx+=(k-mk)**2; }); const a1=xy/xx/st, a0=mp-a1*(mk*st+a.e0), pts=P.map((q,k)=>({p:q,snapped:true,v:+(10**(a.e0+k*st)).toPrecision(6),fv:a.e0+k*st,raw:'10^'+(a.e0+k*st)})); return {mode:'log',a0,a1,pts,ref:[{p:round2(P[0]),v:pts[0].v},{p:round2(P[n-1]),v:pts[n-1].v}]}; }

/* ---- a dashed, dotted-dashed or partly covered curve is one curve: pieces that all run along the same path ---- */
function dashCurve(bits,w,h){ const seen=new Uint8Array(w*h), d=inkDepth(bits,w,h), C=[]; const no=q=>{ if(S.debug) (S.dcw=S.dcw||[]).push(q); return null; };
  for(let i0=0;i0<w*h;i0++) if(bits[i0]&&!seen[i0]){ const st=[i0], px=[]; seen[i0]=1; while(st.length){ const i=st.pop(), x=i%w, y=(i/w)|0; px.push(i); for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const X=x+a,Y=y+b,j=Y*w+X; if(X>=0&&Y>=0&&X<w&&Y<h&&bits[j]&&!seen[j]){ seen[j]=1; st.push(j); } } }
    if(px.length<6) continue; let sx=0,sy=0; for(const i of px){ sx+=i%w; sy+=(i/w)|0; } const n=px.length; sx/=n; sy/=n; let a=0,b=0,c=0,dm=0; for(const i of px){ const X=i%w-sx,Y=((i/w)|0)-sy; a+=X*X; b+=X*Y; c+=Y*Y; dm=Math.max(dm,d[i]); } a/=n;b/=n;c/=n; const t=Math.sqrt((a-c)**2/4+b*b), l1=(a+c)/2+t, l2=Math.max(0.08,(a+c)/2-t); C.push({px,n,x:sx,y:sy,L:Math.sqrt(12*l1),W:Math.sqrt(12*l2),th:0.5*Math.atan2(2*b,a-c),dm}); }
  if(C.length>=5){ const q=C.slice().sort((a,b)=>b.n-a.n); let t=0,ref=1; const T=q.reduce((u,c)=>u+c.n,0); for(const c of q){ t+=c.n; if(t>=T/2){ ref=c.dm; break; } } for(let i=C.length-1;i>=0;i--) if(C[i].dm<0.36*ref) C.splice(i,1); } // colour fringes
  if(C.length<5) return no(1); const tot=C.reduce((s,c)=>s+c.n,0), long=C.filter(c=>c.L>=1.9*c.W&&c.L>=8); if(long.length<4) return no(2); const wm=(()=>{ const q=long.slice().sort((a,b)=>a.dm-b.dm); let k=0,s=0; const T=long.reduce((u,c)=>u+c.n,0); for(const c of q){ s+=c.n; if(s>=T/2) return c.dm; } return q[k].dm; })();
  if(S.debug) (S.dcw=S.dcw||[]).push([+wm.toFixed(1),long.length,C.map(c=>[Math.round(c.x),Math.round(c.y),+c.L.toFixed(0),+c.W.toFixed(1),+c.dm.toFixed(1),c.n].join('/')).join(' ')]); const Wm=median(long.map(c=>c.W)); if(C.some(c=>c.dm>2.2*wm+0.8||(c.L<1.9*c.W&&c.W>1.45*Wm+1&&c.n>30))) return no(3); // real symbols are thicker than the line
  if(long.reduce((s,c)=>s+c.n,0)<0.4*tot) return no(4);
  // one height per column and per piece
  const P=[]; for(const c of C){ const steep=c.L>=1.9*c.W&&Math.abs(Math.sin(c.th))>0.75, M=new Map(); for(const i of c.px){ const k=steep?(i/w)|0:i%w, v=steep?i%w:(i/w)|0; let e=M.get(k); if(!e) M.set(k,e=[0,0]); e[0]+=v; e[1]++; } const keys=[...M.keys()].sort((a,b)=>a-b), z=c.L>=1.9*c.W?Math.min(Math.round(0.5*c.W),Math.floor(keys.length/2)-1):-1; if(z>=0) for(const k of keys.slice(z,keys.length-z)){ const e=M.get(k), v=e[0]/e[1]; P.push(steep?{x:v,y:k,c}:{x:k,y:v,c}); } else P.push({x:c.x,y:c.y,c,dot:true}); }
  if(P.length<20) return no(5); P.sort((a,b)=>a.x-b.x); const X0=P[0].x,X1=P[P.length-1].x; if(X1-X0<0.15*w) return no(6);
  const fit=(x,hw)=>{ let R=P.filter(p=>Math.abs(p.x-x)<=hw); if(R.length<6) return null; let u=null; for(let it=0;it<3;it++){ let s0=0,s1=0,s2=0,t0=0,t1=0; for(const p of R){ const q=(p.x-x)/hw, k=(1-Math.min(1,Math.abs(q))**3)**3*(u?1/(1+((p.y-u.y-u.k*(p.x-x))/(2*wm+1))**2):1)+1e-4, X=p.x-x; s0+=k; s1+=k*X; s2+=k*X*X; t0+=k*p.y; t1+=k*X*p.y; } const D=s0*s2-s1*s1; if(D<1e-6) return null; u={y:(s2*t0-s1*t1)/D,k:(s0*t1-s1*t0)/D}; } return u; };
  const gaps=[]; for(let i=1;i<P.length;i++) gaps.push(P[i].x-P[i-1].x); const gm=Math.max(...gaps); if(gm>0.12*w) return no(7); const at=x=>{ for(let hw=Math.max(5,0.012*w);hw<0.12*w;hw*=1.35){ const R=P.filter(p=>Math.abs(p.x-x)<=hw); if(R.length>=6&&(R.some(p=>p.x<=x)&&R.some(p=>p.x>=x))){ const u=fit(x,hw); if(u) return u; } } return null; };
  let bad=0,ok=0,dir=0,dt=0; for(let i=0;i<P.length;i+=Math.max(1,Math.floor(P.length/150))){ const p=P[i], u=at(p.x); if(!u) continue; const e=Math.abs(p.y-u.y)/Math.sqrt(1+u.k*u.k); e>1.2*wm+1.5?bad++:ok++; } if(bad>0.08*(ok+bad)) return no(8);
  for(const c of long){ const u=at(c.x); if(!u) continue; dt+=c.n; let q=Math.abs(Math.atan(u.k)-c.th)%Math.PI; q=Math.min(q,Math.PI-q); if(q<0.35) dir+=c.n; } if(dir<0.8*dt) return no(9);
  const out=[]; let last=null; const step=Math.max(1,(X1-X0)/400); for(let x=X0;x<=X1+0.01;x+=step){ const u=at(x); if(!u) continue; const p={x,y:u.y}; if(!last||Math.hypot(p.x-last.x,p.y-last.y)>=0.006*w||x+step>X1){ out.push(p); last=p; } } return out.length>=15?out:null; }

/* ---- last look at an axis: labels against the scale, axes that run backwards, labels like -2x10^-6 ---- */
function tokVal(t){ const s=String(t.text).replace(/[\u2212\u2013]/g,'-'); let m=s.match(/^10\^(-?\d+)$/); if(m) return {v:10**+m[1],l:+m[1],pw:true}; if(/^-?\d*\.?\d+$/.test(s)) return {v:+s,l:+s>0?Math.log10(+s):null}; return null; }
function lsq(P){ const n=P.length, mx=P.reduce((s,q)=>s+q[0],0)/n, my=P.reduce((s,q)=>s+q[1],0)/n; let a=0,b=0; for(const [x,y] of P){ a+=(x-mx)*(y-my); b+=(x-mx)**2; } const k=b?a/b:0; return {k,c:my-k*mx,res:Math.max(...P.map(([x,y])=>Math.abs(y-my-k*(x-mx))))}; }
function axisReview(q,ax,ticks){ const bx=S.box, at=ax==='x'?'cx':'cy', len=ax==='x'?bx.R-bx.L:bx.B-bx.T, T=(q.toks||[]).map(t=>({t,p:t[at],q:tokVal(t)})).filter(t=>t.q), tk=ticks.filter(t=>!t.grid).map(t=>t.p), c=q.cal;
  if(c&&c.mode==='log'&&!c.segs){ const P=T.filter(t=>t.q.pw); if(P.length<3) return; const f=lsq(P.map(t=>[t.q.l,t.p])), D=Math.abs(f.k); if(f.res>0.12*D||Math.abs(Math.abs(c.a1)/D-1)>0.06) return; const off=median(P.map(t=>t.p-(c.a0+c.a1*t.q.l))); if(Math.abs(off)<0.17*D) return;
    let best=null; for(let s=-0.16*D;s<=0.16*D;s+=0.5){ const a0=c.a0+off+s; let n=0; for(const p of tk){ const e=(p-a0)/c.a1, r=e-Math.floor(e); if([0,.30103,.47712,.60206,.69897,.77815,.8451,.90309,.95424,1].some(v=>Math.abs(v-r)*D<=2)) n++; } const v=n-Math.abs(s)/D; if(!best||v>best.v) best={v,a0,n}; } if(!best||(tk.length>=5&&best.n<0.7*tk.length)) return;
    const d=best.a0-c.a0; c.a0=best.a0; for(const t of c.pts) t.p+=d; if(c.ref) for(const r of c.ref) r.p=round2(r.p+d); if(S.debug) S.phase=[ax,Math.round(d)]; return; }
  if(!c&&T.length>=3&&!T.some(t=>t.q.pw)){ const V=T.slice().sort((a,b)=>a.p-b.p), dir=ax==='x'?1:-1; if(!V.slice(1).every((t,i)=>(t.q.v-V[i].q.v)*dir<0)) return; const f=lsq(V.map(t=>[t.q.v,t.p])); if(f.res>0.012*len) return; const sn=V.map(t=>{ const n=tk.length?tk.reduce((a,b)=>Math.abs(b-t.p)<Math.abs(a-t.p)?b:a):t.p; return Math.abs(n-t.p)<=0.02*len?n:null; }); if(sn.some(v=>v===null)) return; const g=lsq(V.map((t,i)=>[t.q.v,sn[i]])); if(g.res>0.008*len) return;
    q.cal={mode:'linear',a0:g.c,a1:g.k,pts:V.map((t,i)=>({p:sn[i],v:t.q.v,snapped:true,raw:t.t.text})),ref:[{p:round2(sn[0]),v:V[0].q.v},{p:round2(sn[sn.length-1]),v:V[V.length-1].q.v}]}; } }
async function sciLabels(){ // mantissa x 10^n next to the major ticks of a linear y axis
  const {W,H}=S,bx=S.box,L=S.axes.left,yl=L?L.c0:bx.L, tk=S.ticksY.filter(t=>!t.grid); if(tk.length<3) return null; const yo=Math.max(0,...tk.map(t=>t.out||0)); const N=[]; const seen=[];
  for(const t of tk){ let g=null; for(const f of [0.018,0.024,0.032]) for(const x of yo>1?[yl,yl-yo-1]:[yl]){ S.paX=null; const q=powerAt(t.p,x,Math.max(6,f*H)); if(q&&q.D&&!q.plain&&q.D.every(v=>Math.max(...v)>=0.6)&&S.paX&&Math.abs((S.paX[1]+S.paX[2])/2-t.p)<0.45*(S.paX[2]-S.paX[1])){ g={neg:q.neg,e:q.D.map(v=>v.indexOf(Math.max(...v))).join(''),a:S.paX}; break; } if(g) break; } if(!g) continue; const h=g.a[2]-g.a[1]; if(seen.some(y=>Math.abs(y-g.a[1])<0.5*h)) continue; seen.push(g.a[1]);
    const C=crop(Math.max(0,g.a[0]-5.5*h),g.a[1]-0.35*h,g.a[0]-0.12*h,g.a[2]+0.35*h,Math.max(2,Math.min(6,Math.round(40/h)))); if(!C) continue; const r=await ocrWords(C,7,'0123456789.-x'); const s=(r.text||'').replace(/[\s]/g,''); const m=s.match(/^(-?)(\d+(?:\.\d*)?|\.\d+)(x|\.x|\.|)$/); N.push({p:t.p,s,e:(g.neg?-1:1)*+g.e,m:m?(m[1]?-1:1)*parseFloat(m[2]):null}); }
  if(S.debug) S.sci=N; if(N.length<2) return null; const P=N.filter(n=>n.m!==null&&Math.abs(n.m)<=1000); if(P.length<3) return null; const val=n=>n.m*10**n.e; let best=null; for(let i=0;i<P.length;i++) for(let j=i+1;j<P.length;j++){ const k=(P[j].p-P[i].p)/(val(P[j])-val(P[i])); if(!isFinite(k)||k>=0) continue; const c=P[i].p-k*val(P[i]), I=P.filter(n=>Math.abs(c+k*val(n)-n.p)<=0.012*(bx.B-bx.T)); if(!best||I.length>best.length) best=I; } if(!best||best.length<3||best.length<0.6*P.length) return null; const g=lsq(best.map(n=>[val(n),n.p]));
  return {mode:'linear',a0:g.c,a1:g.k,pts:best.map(n=>({p:n.p,v:val(n),snapped:true,raw:n.m+'e'+n.e})),ref:[{p:round2(best[0].p),v:val(best[0])},{p:round2(best[best.length-1].p),v:val(best[best.length-1])}]}; }

function ownColumn(bx,xr){ // numbers right beside this frame: do not look further left, that may be another plot
  const {W,H}=S, xl=Math.round(xr-0.07*W); if(xl<0.2*W) return 0; const R=inkRect(xl,bx.T-4,xr,bx.B+4); if(!R) return 0; const {comps}=ccRect(R), C=comps.filter(c=>c.h>=0.008*H&&c.h<=0.05*H&&c.w<=1.4*c.h&&c.n>=5&&c.x0>1).sort((a,b)=>a.y0-b.y0), rows=[]; for(const c of C){ const y=(c.y0+c.y1)/2, r=rows.find(q=>Math.abs(q.y-y)<0.5*c.h); if(r) r.x1=Math.max(r.x1,c.x1); else rows.push({y,x1:c.x1,h:c.h}); }
  if(rows.length<3) return 0; const m=Math.max(...rows.map(r=>r.x1)), G=rows.filter(r=>m-r.x1<1.2*r.h); if(G.length<3||m<0.5*(xr-xl)) return 0; const y=G.map(r=>r.y); if(Math.max(...y)-Math.min(...y)<0.4*(bx.B-bx.T)) return 0;
  // is anything else further left, after a clear gap?
  let gap=0; for(let x=Math.round(xr-0.05*W);x>0;x--){ let on=false; for(let yy=bx.T;yy<=bx.B&&!on;yy++) if(S.lum[yy*W+x]<S.pageLum-60) on=true; if(on) gap=0; else if(++gap>=0.025*W) return x; } return 0; }

function powerVoteX(M,st=1){ const {W,H}=S, bx=S.box, B=S.axes.bottom, yb=(B?B.c1:bx.B)+2, D=M.D, P=M.M.slice().sort((a,b)=>a-b); if(Math.abs(P[0]-D-bx.L)<=0.045*D) P.unshift(bx.L); if(Math.abs(P[P.length-1]+D-bx.R)<=0.045*D) P.push(bx.R);
  const xo=Math.max(0,...S.ticksX.filter(t=>!t.grid).map(t=>t.out||0)), R=inkRect(bx.L-0.06*W,yb+xo,Math.min(W-1,bx.R+0.07*W),Math.min(H-1,yb+xo+0.1*H)); if(!R) return null; const {comps}=ccRect(R), C=comps.filter(c=>c.n>=4&&c.h<=0.06*H&&c.w<=0.06*W).map(c=>({x0:c.x0+R.x0,x1:c.x1+R.x0,y0:c.y0+R.y0,y1:c.y1+R.y0,h:c.h})); if(C.length<4) return null;
  // the first row of tall figures below the axis
  const tall=C.filter(c=>c.h>=0.011*H).sort((a,b)=>a.y0-b.y0); if(!tall.length) return null; const ref=median(tall.slice(0,Math.max(3,P.length)).map(c=>c.h)), top=Math.min(...tall.map(c=>c.y0)), row=C.filter(c=>c.y0>=top-0.9*ref&&c.y1<=top+2.1*ref);
  const G=P.map(p=>{ const L=row.filter(c=>c.x0>p-0.5*D&&c.x1<p+0.5*D&&Math.abs((c.x0+c.x1)/2-p)<3.2*ref), o=[]; if(L.length<2) return o; const x1=Math.max(...L.map(c=>c.x1)), big=L.filter(c=>c.h>=0.8*Math.max(...L.map(q=>q.h))), cy=median(big.map(c=>(c.y0+c.y1)/2)); for(const f of [1.05,1.25,1.5]){ let g=null; try{ g=powerAt(cy,x1+4,f*ref); }catch(e){} if(g&&g.D&&!g.plain&&g.D.every(q=>Math.max(...q)>=0.5)) o.push(g); } return o; });
  return powerFit(P,G,D,st); }

/* ---- letters and arrows that were taken for data points, judged from the piece of ink they sit in ---- */
function dropLetters(pts,bits,w,h){ if(pts.length<12) return pts; const bar=p=>p.eUp>0||p.eDown>0, nb=pts.filter(bar).length/pts.length; if(nb<0.8) return pts;
  const id=new Int32Array(w*h), st=[], C=[null]; const comp=(X,Y)=>{ let i0=-1; for(let r=0;r<=3&&i0<0;r++) for(let a=-r;a<=r&&i0<0;a++) for(let b=-r;b<=r;b++){ const x=X+a,y=Y+b; if(x>=0&&y>=0&&x<w&&y<h&&bits[y*w+x]){ i0=y*w+x; break; } } if(i0<0) return null; if(id[i0]) return C[id[i0]]; const c={k:C.length,x0:w,x1:0,y0:h,y1:0,n:0,p:[]}; C.push(c); id[i0]=c.k; st.push(i0); while(st.length){ const i=st.pop(),x=i%w,y=(i/w)|0; c.n++; if(x<c.x0)c.x0=x; if(x>c.x1)c.x1=x; if(y<c.y0)c.y0=y; if(y>c.y1)c.y1=y; for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const p=x+a,q=y+b,j=q*w+p; if(p>=0&&q>=0&&p<w&&q<h&&bits[j]&&!id[j]){ id[j]=c.k; st.push(j); } } } c.w=c.x1-c.x0+1; c.h=c.y1-c.y0+1; return c; };
  const own=pts.map(p=>{ const c=comp(Math.round(p.x),Math.round(p.y)); if(c) c.p.push(p); return c; }), W1=own.filter((c,i)=>c&&c.p.length===1&&bar(pts[i])).map(c=>c.w).sort((a,b)=>a-b); if(W1.length<6) return pts; const mw=median(W1), out=new Set();
  pts.forEach((p,i)=>{ const c=own[i]; if(!c||c.w>0.2*w) return;
    if(!bar(p)&&nb>=0.9&&(c.w>1.6*mw||c.w>1.9*c.h)&&c.p.length===1) out.add(p); // an arrow
    else if(c.p.length<=2&&c.w<=3*mw&&c.h<=3.2*mw){ // a letter: strokes at both sides, all of one height, empty between them
      const top=x=>{ for(let y=c.y0;y<=c.y1;y++) if(id[y*w+x]===c.k) return y; return c.y1; }, bot=x=>{ for(let y=c.y1;y>=c.y0;y--) if(id[y*w+x]===c.k) return y; return c.y0; }, col=x=>{ let n=0; for(let y=c.y0;y<=c.y1;y++) if(id[y*w+x]===c.k) n++; return n/c.h; }; const q=Math.max(1,Math.round(0.22*c.w)); let L=0,Rr=0; for(let k=0;k<q;k++){ L=Math.max(L,col(c.x0+k)); Rr=Math.max(Rr,col(c.x1-k)); } let mid=0; const m0=Math.round(c.x0+0.42*c.w), m1=Math.round(c.x0+0.58*c.w); for(let x=m0;x<=m1;x++) mid=Math.max(mid,col(x)); if(c.w>=0.55*c.h&&L>=0.8&&Rr>=0.8&&mid<0.8) for(const v of c.p) out.add(v); } });
  if(S.debug) S.dl=[...out].map(p=>[Math.round(p.x),Math.round(p.y)]); return out.size&&out.size<=0.15*pts.length?pts.filter(p=>!out.has(p)):pts; }

/* ---- a curve drawn over the left or bottom line cuts it in two: the complete top and right lines still tell the frame ---- */
function wholeFrame(P,pred){ if(!P.length) return P; const p=P[0]; if(p.axes.top&&p.axes.right) return P; const {W,H}=S, hs=[], vs=[];
  for(let y=0;y<p.B-0.15*H;y++) for(const r of segRuns(W,x=>pred(y*W+x),0.05*W)) hs.push({c:y,a0:r[0],a1:r[1]}); for(let x=Math.max(0,Math.round(p.L+0.2*W));x<W;x++) for(const r of segRuns(H,y=>pred(y*W+x),0.05*H)) vs.push({c:x,a0:r[0],a1:r[1]});
  const hg=joinLines(groupSegs(hs),0.06*W).filter(g=>g.c1-g.c0<12&&Math.abs(g.a0-p.L)<=9&&g.a1>=p.R-9&&g.c0<=p.T+6).sort((a,b)=>b.c0-a.c0), vg=joinLines(groupSegs(vs),0.06*H).filter(g=>g.c1-g.c0<12);
  for(const t of hg){ const r=vg.find(v=>Math.abs(v.c1-t.a1)<=9&&Math.abs(v.a0-t.c0)<=9&&v.a1>=p.B-0.12*(p.B-t.c0)&&v.a1<=p.B+14); if(!r) continue;
    // both cut lines must go on behind the curve
    let n=0,k=0; for(let y=t.c1+1;y<p.B;y++){ n++; for(let x=p.L-5;x<=p.L+2;x++) if(x>=0&&pred(y*W+x)){ k++; break; } } if(k<0.75*n) continue; n=k=0; for(let x=p.L+1;x<r.c0;x++){ n++; for(let y=p.B-2;y<=p.B+5;y++) if(y<H&&pred(y*W+x)){ k++; break; } } if(k<0.75*n) continue;
    p.T=t.c1; p.R=r.c0; p.axes={left:{...p.axes.left,a0:t.c0},bottom:{...p.axes.bottom,a1:r.c1},top:t,right:r,ok:true}; return P.filter(q=>q===p||!(q.L>=p.L-6&&q.R<=p.R+6&&q.T>=p.T-6&&q.B<=p.B+6&&Math.abs(q.B-p.B)<9)); }
  return P; }

/* ---- plots that belong together without being equal: a main plot with a ratio plot below, or plots of unequal width side by side ---- */
function mates(keep,pred){ const {W,H}=S, near=(a,b,t)=>Math.abs(a-b)<=t, A=[]; const full=detectPanels0(pred,0.07,0.035).filter(p=>p.axes.top&&p.axes.right&&p.R-p.L>0.07*W&&p.B-p.T>0.035*H);
  for(const p of full){ const c=splitFrame(p,pred); if(c.length>1) for(const q of c) q.cut=p; for(const q of c) if(!A.some(a=>Math.min(a.R,q.R)-Math.max(a.L,q.L)>4&&Math.min(a.B,q.B)-Math.max(a.T,q.T)>4)) A.push(q); }
  const apart=(p,q)=>(p.cut&&p.cut===q.cut)||Math.max(p.T,q.T)-Math.min(p.B,q.B)>6||Math.max(p.L,q.L)-Math.min(p.R,q.R)>6; // cells of a grid touch each other
  const ht=p=>p.B-p.T, wd=p=>p.R-p.L, col=(p,q)=>near(p.L,q.L,5)&&near(p.R,q.R,5)&&Math.max(p.T,q.T)-Math.min(p.B,q.B)>-4&&Math.max(p.T,q.T)-Math.min(p.B,q.B)<0.22*Math.max(ht(p),ht(q)), row=(p,q)=>near(p.T,q.T,5)&&near(p.B,q.B,5)&&Math.max(p.L,q.L)-Math.min(p.R,q.R)>-4&&Math.max(p.L,q.L)-Math.min(p.R,q.R)<0.6*Math.max(wd(p),wd(q));
  const big=Math.max(0,...A.map(p=>ht(p)*wd(p))), M=A.filter(p=>keep.some(k=>near(k.L,p.L,5)&&near(k.B,p.B,5)&&near(k.T,p.T,5))||A.some(q=>q!==p&&apart(p,q)&&(col(p,q)||row(p,q)&&Math.min(wd(p),wd(q))>0.3*Math.max(wd(p),wd(q))))); if(M.length<2||M.length<=keep.length||!M.some(p=>wd(p)*ht(p)>0.5*big)) return null;
  if(M.some(p=>wd(p)<0.12*W&&M.length<4)) return null; return M; }
function splitFrame(p,pred){ // two plots glued together: a line across, with the same tick marks standing on it as on the bottom axis
  const {W}=S, x0=p.L+4, x1=p.R-4, w=x1-x0+1, h=p.B-p.T; if(h<60||w<60) return [p]; const comb=y=>{ const v=new Uint8Array(w); for(let i=0;i<w;i++){ let n=0; for(let d=2;d<=5;d++) if(pred((y-d)*W+x0+i)) n++; v[i]=n>=3?1:0; } return v; };
  const runs=v=>{ const o=[]; let s=-1; for(let i=0;i<=v.length;i++){ if(i<v.length&&v[i]){ if(s<0) s=i; } else if(s>=0){ o.push([(s+i-1)/2,i-s]); s=-1; } } return o.filter(r=>r[1]<=7).map(r=>r[0]); }; const thru=x=>{ let n=0,t=0; for(let y=p.T+4;y<p.B-3;y+=2){ t++; if(pred(y*W+x)||pred(y*W+x-1)||pred(y*W+x+1)) n++; } return n>0.6*t; }, base=runs(comb(p.B)).filter(b=>!thru(x0+Math.round(b))); if(base.length<4||base.length>120) return [p];
  const cuts=[]; for(let y=Math.round(p.T+0.12*h);y<p.B-0.1*h;y++){ let n=0; for(let x=x0;x<=x1;x+=2) if(pred(y*W+x)) n++; if(n<0.96*w/2) continue; let y2=y; for(;y2<y+10;y2++){ let m=0; for(let x=x0;x<=x1;x+=2) if(pred((y2+1)*W+x)) m++; if(m<0.96*w/2) break; } if(y2-y>=9){ y=y2; continue; }
    const t=runs(comb(y)), hit=base.filter(b=>t.some(a=>Math.abs(a-b)<=1.6)).length; if(hit>=0.75*base.length&&t.length<=1.6*base.length+2&&!(cuts.length&&y-cuts[cuts.length-1][1]<0.1*h)) cuts.push([y,y2]); y=y2; }
  if(!cuts.length||cuts.length>6) return [p]; const o=[]; let top=p.T, tl=p.axes.top; for(const [a,b] of cuts.concat([[p.B,p.B]])){ o.push({L:p.L,R:p.R,T:top,B:a,axes:{left:{...p.axes.left,a0:top,a1:a},right:p.axes.right,top:tl,bottom:{c0:a,c1:b,a0:p.L,a1:p.R},ok:true}}); top=b; tl={c0:a,c1:b,a0:p.L,a1:p.R}; } return o; }

/* ---- symbols partly covered by a curve, by another symbol or by the frame: covered pixels say nothing, the visible ones must fit ---- */
function underLine(a,w,h){ // symbols that sit on the curve of their own colour: the curve was taken off first and cut them
  const T=a.T, L=a.mixed&&a.mixed.L; if(!T||T.thin||!L||!a.all||a.pts.length<3||!T.P||T.P.length<25||a.pts.some(p=>p.ax===undefined)) return; const lw=Math.max(...L.map(C=>C.lw)); if(Math.min(T.bw,T.bh)<1.35*lw+2) return;
  const B=a.all, at=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&B[y*w+x], N=T.P.length, inT=new Set(T.P.map(([x,y])=>x*4096+y)), rg=[]; { const X=T.P.map(q=>q[0]),Y=T.P.map(q=>q[1]); for(let y=Math.min(...Y)-3;y<=Math.max(...Y)+3;y++) for(let x=Math.min(...X)-3;x<=Math.max(...X)+3;x++){ let d=9; for(let b=-2;b<=2;b++) for(let c=-2;c<=2;c++) if(inT.has((x+c)*4096+y+b)) d=Math.min(d,Math.max(Math.abs(b),Math.abs(c))); if(d===2||d===9) rg.push([x,y]); } }
  const full=(X,Y,min)=>{ let m=0; const mx=N*(1-min); for(const [x,y] of T.P) if(!at(X+x,Y+y)&&++m>mx) return 0; return 1-m/N; }, ring=(X,Y)=>{ let n=0; for(const [x,y] of rg) if(at(X+x,Y+y)) n++; return n/rg.length; };
  const f0=median(a.pts.map(p=>full(p.ax,p.ay,0))), r0=a.pts.map(p=>ring(p.ax,p.ay)).sort((p,q)=>p-q)[Math.floor(0.8*(a.pts.length-1))], min=Math.max(0.88,f0-0.05), ox=median(a.pts.map(p=>p.x-p.ax)), oy=median(a.pts.map(p=>p.y-p.ay)), C=[]; if(f0<0.88) return;
  for(const l of L) for(const q of l.ch){ const r=Math.round(0.6*T.bh); for(let Y=Math.round(q.y-oy)-r;Y<=q.y-oy+r;Y++){ const X=Math.round(q.x-ox), f=full(X,Y,min); if(f) C.push({X,Y,f}); } } C.sort((p,q)=>q.f-p.f); const add=[];
  for(const c of C){ if(a.pts.concat(add).some(p=>Math.abs(p.ax-c.X)<0.75*T.bw&&Math.abs(p.ay-c.Y)<0.75*T.bh)) continue; const Z=C.filter(q=>Math.abs(q.X-c.X)<=4&&Math.abs(q.Y-c.Y)<=4&&q.f>=c.f-0.012), X=Math.round(Z.reduce((s,q)=>s+q.X,0)/Z.length), Y=Math.round(Z.reduce((s,q)=>s+q.Y,0)/Z.length); if(ring(X,Y)>r0+0.16) continue; add.push({...a.pts[0],x:X+ox,y:Y+oy,ax:X,ay:Y}); }
  if(S.debug) (S.ci=S.ci||[]).push(['under',a.meta.name,a.pts.length,add.length,+f0.toFixed(2),+r0.toFixed(2)]); if(!add.length||add.length>a.pts.length+2) return;
  for(const p of add) for(const [x,y] of T.P){ const X=p.ax+x,Y=p.ay+y; if(at(X,Y)){ const i=Y*w+X; a.body[i]=1; if(!a.bits[i]){ a.bits[i]=1; a.n++; } } } a.pts=a.pts.concat(add); }
function hiddenMarkers(a,inkAny,w,h){ const P0=a.pts.filter(p=>!p.faint); if(P0.length<6||!a.T||a.T.thin) return []; const bw=Math.round(median(P0.map(p=>p.bw||a.T.bw))), bh=Math.round(median(P0.map(p=>p.bh||a.T.bh))); if(bw<5||bh<5||bw>0.06*w||bh>1.8*bw||bw>1.8*bh) return [];
  const own=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&a.bits[y*w+x], rx=Math.ceil(bw/2)+3, ry=Math.ceil(bh/2)+3, N=(2*rx+1)*(2*ry+1), F=new Float32Array(N);
  for(const p of P0){ const X=Math.round(p.x),Y=Math.round(p.y); let k=0; for(let d=-ry;d<=ry;d++) for(let c=-rx;c<=rx;c++) F[k++]+=own(X+c,Y+d)?1:0; }
  const core=[], out=[]; { let k=0; for(let d=-ry;d<=ry;d++) for(let c=-rx;c<=rx;c++,k++){ const f=F[k]/P0.length; if(f>=0.72) core.push([c,d]); else if(f<=0.12) out.push([c,d]); } } if(core.length<0.5*bw*bh||core.length<16) return [];
  const taken=a.body?dilate1(a.body,w,h):new Uint8Array(w*h), I=new Int32Array((w+1)*(h+1)); for(let y=0;y<h;y++){ let r=0; for(let x=0;x<w;x++){ r+=a.bits[y*w+x]&&!taken[y*w+x]?1:0; I[(y+1)*(w+1)+x+1]=I[y*(w+1)+x+1]+r; } }
  const box=(x0,y0,x1,y1)=>{ x0=Math.max(0,x0);y0=Math.max(0,y0);x1=Math.min(w,x1+1);y1=Math.min(h,y1+1); return x1>x0&&y1>y0?I[y1*(w+1)+x1]-I[y0*(w+1)+x1]-I[y1*(w+1)+x0]+I[y0*(w+1)+x0]:0; };
  const hx=bw>>1, hy=bh>>1, C=[], n0=core.length; for(let y=0;y<h;y++) for(let x=0;x<w;x++){ if(box(x-hx,y-hy,x+hx,y+hy)<0.3*n0) continue; let o=0,b=0,u=0; for(const [c,d] of core){ const X=x+c,Y=y+d; if(X<0||Y<0||X>=w||Y>=h){ u++; continue; } const i=Y*w+X; if(a.bits[i]) o++; else if(inkAny[i]) u++; else b++; if(b>0.1*n0) break; }
    if(b>0.1*n0||o<0.34*n0) continue; let r=0; for(const [c,d] of out){ const X=x+c,Y=y+d; if(X>=0&&Y>=0&&X<w&&Y<h&&a.bits[Y*w+X]&&!taken[Y*w+X]) r++; } C.push({x,y,o,b,u,s:o+0.3*u-1.5*b-1.2*r}); }
  C.sort((p,q)=>q.s-p.s); const add=[]; for(const c of C){ if(c.s<0.4*n0) break; if(a.pts.some(p=>Math.abs(p.x-c.x)<0.75*bw&&Math.abs(p.y-c.y)<0.75*bh)||add.some(p=>Math.abs(p.x-c.x)<0.8*bw&&Math.abs(p.y-c.y)<0.8*bh)) continue;
    const T=C.filter(q=>Math.abs(q.x-c.x)<=2&&Math.abs(q.y-c.y)<=2&&q.s>=c.s-0.02*n0), m=T.reduce((t,q)=>[t[0]+q.x,t[1]+q.y],[0,0]).map(v=>v/T.length); let X=m[0]; const Y=m[1];
    if(a.pts.some(p=>{ if(Math.abs(p.x-c.x)>0.35*bw) return false; const y0=Math.round(Math.min(p.y,c.y)),y1=Math.round(Math.max(p.y,c.y)); if(y1-y0>0.25*h) return false; let n=0; for(let y=y0;y<=y1;y++){ let on=false; for(let q=Math.round(p.x)-2;q<=Math.round(p.x)+2;q++) if(q>=0&&q<w&&inkAny[y*w+q]) on=true; if(on) n++; } return n>=0.93*(y1-y0+1); })) continue; // a curve crossing the error bar of a point that is known already
    // its own error bar gives the exact middle
    const V=[]; for(const s of [-1,1]) for(let d=hy+2;d<=hy+2+bh;d++){ const y=Math.round(Y+s*d); if(y<0||y>=h) continue; let l=0,t=0; for(let q=Math.round(X)-3;q<=Math.round(X)+3;q++) if(own(q,y)){ l+=q; t++; } if(t>=1&&t<=5) V.push(l/t); } if(V.length>=4){ const v=median(V); if(Math.abs(v-X)<=2.5) X=v; }
    add.push({x:X,y:Y,bw,bh,e:0,hid:true}); }
  if(S.debug) (S.hm=S.hm||[]).push([a.meta.name,bw,bh,n0,add.map(p=>[Math.round(p.x),Math.round(p.y)])]);
  if(add.length>1.2*a.pts.length) return []; if(a.body) for(const p of add) for(const [c,d] of core){ const X=Math.round(p.x)+c,Y=Math.round(p.y)+d; if(own(X,Y)) a.body[Y*w+X]=1; }
  return add; }

/* ---- error bars that run behind another symbol: go on to their own end cap; when nothing of it can be seen, use the visible side and say so ---- */
function behindBars(a,inkAny,w,h){ const R=a.bar.R, B=a.bar.b.bits, caps=[]; R.forEach(r=>{ for(const q of [r[0],r[1]]) if(q&&q.cap&&q.cw) caps.push(q.cw-3); }); if(caps.length<4) return; const cw=Math.max(3,median(caps)), on=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&B[y*w+x], any=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&inkAny[y*w+x];
  const len=[]; a.pts.forEach((p,k)=>{ const r=R[k]; if(!r) return; [0,1].forEach(d=>{ if(r[d].cap&&r[d].len) len.push(r[d].len); }); }); const top=2.2*Math.max(...len), hh=a.T.bh/2;
  a.pts.forEach((p,k)=>{ const r=R[k]; if(!r) return; const X=Math.round(p.x), Y=Math.round(p.y); const res=[0,1].map(d=>{ const s=d?1:-1, key=d?'eDown':'eUp', cur=p[key]||0; if(r[d].cap&&cur) return {ok:true,len:cur};
      // follow the column of ink; remember the rows where the cap of this series sticks out on both sides
      let gap=0, best=null, run=null, other=0; for(let t=Math.ceil(hh)+1;t<=top;t++){ const y=Y+s*t; if(y<0||y>=h) break; let c=false; for(let q=X-1;q<=X+1;q++) if(any(q,y)) c=true; if(!c){ if(++gap>2) break; continue; } gap=0; if(!on(X,y)&&!on(X-1,y)&&!on(X+1,y)) other++;
        let l=0,g=0; for(let q=3;q<=cw;q++){ if(on(X-q,y)) l++; if(on(X+q,y)) g++; } const n=Math.max(1,cw-2), wide=on(X-cw-4,y)&&on(X-cw-5,y)||on(X+cw+4,y)&&on(X+cw+5,y); if(l>=0.5*n&&g>=0.5*n&&!wide){ if(run&&t-run[1]<=1) run[1]=t; else run=[t,t]; if(run[1]-run[0]+1<=8) best=[run[0],run[1]]; else best=null; } }
      if(best&&(best[0]+best[1])/2>=cur-1) return {ok:true,len:(best[0]+best[1])/2,found:true};
      const e=Y+s*Math.round((cur||hh)+3); let cov=other>2; for(let q=X-1;q<=X+1;q++) for(let v=0;v<3;v++) if(any(q,e+s*v)&&!on(q,e+s*v)) cov=true; if(!cur&&Y+s*(hh+3)>=h-1) cov=true; return {ok:!cov,len:cur,cov}; });
    [0,1].forEach(d=>{ const key=d?'eDown':'eUp', q=res[d], o=res[1-d]; if(q.found) p[key]=q.len; else if(q.cov&&o.ok&&o.len>q.len+1.5){ p[key]=o.len; p.sym=true; } }); });
  if(S.debug) (S.bb=S.bb||[]).push([a.meta.name,cw,a.pts.filter(p=>p.sym).length]); }

/* ---- colours that exist only where two inks melt together (blur) or as a pale rim around strong ink (jpeg): not data ---- */
function blends(A,w,h){ // a colour that is only found where two other inks meet is a mixture of the two
  const {rgba,W}=S, {x0,y0}=S.inner, r=Math.max(3,Math.ceil(2.6*S.scale)+1), near=b=>{ let o=b; for(let k=0;k<r;k++) o=dilate1(o,w,h); return o; }, col=(x,y)=>{ const j=4*((y+y0)*W+x+x0); return [rgba[j],rgba[j+1],rgba[j+2]]; }, N=new Map();
  const mean=a=>{ const P=[]; for(let i=0;i<w*h;i+=3) if(a.bits[i]) P.push(col(i%w,(i/w)|0)); P.sort((p,q)=>p[0]+p[1]+p[2]-q[0]-q[1]-q[2]); const Q=P.slice(0,Math.max(1,Math.round(0.35*P.length))); return [0,1,2].map(k=>Q.reduce((t,c)=>t+c[k],0)/Math.max(1,Q.length)); }, M=new Map(A.map(a=>[a,a.sd.dark?mean(a):a.sd.color]));
  for(const a of A.slice().sort((p,q)=>p.n-q.n)){ if(a.sd.dark||!a.n) continue; let best=null; const B=A.filter(b=>b!==a&&b.n>a.n); for(const b of B) for(const c of B){ if(b===c||b.sd.dark&&!c.sd.dark) continue; const p=M.get(b), q=M.get(c), d=q.map((v,k)=>v-p[k]), L=d.reduce((t,v)=>t+v*v,0); if(L<3600) continue; const u=M.get(a), t=u.reduce((s,v,k)=>s+(v-p[k])*d[k],0)/L; if(t<0.1||t>(c.sd.dark?0.95:0.9)) continue;
        const e=Math.hypot(...u.map((v,k)=>v-p[k]-t*d[k])); if(e>40||best&&e>=best.e) continue; for(const z of [b,c]) if(!N.has(z)) N.set(z,near(z.bits)); const P=N.get(b),Q=N.get(c); let k=0; for(let i=0;i<w*h;i++) if(a.bits[i]&&P[i]&&Q[i]) k++; if(S.debug) (S.ci=S.ci||[]).push(['blend',a.sd.id,a.n,b.sd.id,c.sd.id,+t.toFixed(2),+e.toFixed(0),+(k/a.n).toFixed(2)]); if(k>=(e<14?0.5:0.7)*a.n) best={e,b,c,p,d,L}; }
    if(!best) continue; const {b,c,p,d,L}=best; for(let i=0;i<w*h;i++) if(a.bits[i]){ const v=col(i%w,(i/w)|0), t=v.reduce((s,q,k)=>s+(q-p[k])*d[k],0)/L, z=t<0.5?b:c; z.bits[i]=1; z.n++; } N.delete(b); N.delete(c); A.splice(A.indexOf(a),1); }
}
function dropRims(A,bd,w,h,bg){ const near=(b,r)=>{ let o=b; for(let k=0;k<r;k++) o=dilate1(o,w,h); return o; }, max=Math.max(1,...A.filter(a=>!a.sd.dark).map(a=>a.n)), sat=c=>Math.max(...c)-Math.min(...c), out=new Set();
  for(const a of A){ if(a.sd.dark||a.n>0.2*max) continue; const O=new Uint8Array(w*h); let any=false; for(const b of A) if(b!==a&&b.n>a.n){ any=true; for(let i=0;i<w*h;i++) if(b.bits[i]) O[i]=1; } if(!any) continue; const N=near(O,4); let k=0; for(let i=0;i<w*h;i++) if(a.bits[i]&&N[i]) k++; const f=k/Math.max(1,a.n); if(S.debug) (S.rim=S.rim||[]).push([a.meta.name,a.n,+f.toFixed(2)]); if(f>=0.9||(f>=0.8&&A.some(b=>out.has(b)))||(f>=0.6&&sat(a.sd.color)<48&&a.n<0.06*max)) out.add(a); }
  if(bd.bands.length){ const O=new Uint8Array(w*h); for(const b of A) if(!out.has(b)) for(let i=0;i<w*h;i++) if(b.bits[i]) O[i]=1; const N=near(O,6), {x0,y0}=S.inner; bd.bands=bd.bands.filter(b=>{ if(Math.max(...b.c.map((v,k)=>Math.abs(v-bg[k])))>22) return true; let n=0,k=0; for(const p of b.full) for(let y=Math.ceil(p.lo);y<=p.hi;y++){ const X=Math.round(p.px)-x0,Y=y-y0; if(X<0||Y<0||X>=w||Y>=h) continue; n++; if(N[Y*w+X]) k++; } return !(n&&k>=0.6*n); }); }
  return out; }

/* ---- badly blurred axis numbers: each number is cut out, sharpened at several strengths and read alone ---- */
async function sharpLabels(ax,rect,fit){ const {W,H}=S, bx=S.box, R=inkRect(...rect.map(Math.round)); if(!R) return null; const {comps}=ccRect(R); let C=comps.filter(c=>c.n>=4&&c.h<=0.07*H).map(c=>({x0:c.x0+R.x0,x1:c.x1+R.x0,y0:c.y0+R.y0,y1:c.y1+R.y0,h:c.h})); if(C.length<2) return null; const G=[];
  if(ax==='x'){ const tall=C.filter(c=>c.h>=0.012*H&&c.h<=0.06*H).sort((a,b)=>a.y0-b.y0); if(tall.length<2) return null; const top=tall[0], h=median(tall.filter(c=>c.y0<top.y1).map(c=>c.h)), row=C.filter(c=>c.y0>=top.y0-0.5*h&&c.y1<=top.y0+1.6*h).sort((a,b)=>a.x0-b.x0); for(const c of row){ const g=G[G.length-1]; if(g&&c.x0-g.x1<0.55*h) { g.x1=Math.max(g.x1,c.x1); g.y0=Math.min(g.y0,c.y0); g.y1=Math.max(g.y1,c.y1); } else G.push({...c}); } }
  else { const xr=rect[2], tall=C.filter(c=>c.h>=0.012*H&&c.h<=0.06*H); if(tall.length<2) return null; const h=median(tall.map(c=>c.h)); C=C.filter(c=>c.x1>xr-0.17*W).sort((a,b)=>b.x1-a.x1); const T=C.filter(c=>c.h>=0.6*h&&c.h<1.7*h); for(const c of T){ const g=G.find(g=>Math.min(g.y1,c.y1)-Math.max(g.y0,c.y0)>0.5*Math.min(g.y1-g.y0,c.h)&&g.x0-c.x1<0.75*h); if(g){ g.x0=Math.min(g.x0,c.x0); g.x1=Math.max(g.x1,c.x1); g.y0=Math.min(g.y0,c.y0); g.y1=Math.max(g.y1,c.y1); } else G.push({...c}); } }
  const L=G.filter(g=>g.y1-g.y0>=0.012*H&&g.x1-g.x0<0.16*W).slice(0,16); if(L.length<2) return null; let best=null; const all=[];
  for(const m of [0.62,0.5,0.75,0.4]){ const T=[]; for(const g of L){ const h=g.y1-g.y0+1, pad=0.45*h, s=Math.max(2,Math.min(7,46/h)), cr=crop(g.x0-pad,g.y0-pad,g.x1+pad,g.y1+pad,s); if(!cr) continue; const cv=cr.c, c=cv.getContext('2d'), id=c.getImageData(0,0,cv.width,cv.height), d=id.data; let lo=255,hi=0; for(let i=0;i<d.length;i+=4){ const v=0.3*d[i]+0.59*d[i+1]+0.11*d[i+2]; if(v<lo) lo=v; if(v>hi) hi=v; } const mid=lo+m*(hi-lo), k=255/Math.max(20,0.3*(hi-lo)); for(let i=0;i<d.length;i+=4){ const v=0.3*d[i]+0.59*d[i+1]+0.11*d[i+2], q=Math.max(0,Math.min(255,128+(v-mid)*k)); d[i]=d[i+1]=d[i+2]=q; } c.putImageData(id,0,0);
      const o=await ocrWords(cr,7), t=(o.text||'').replace(/\s+/g,'').replace(/[oO]/g,'0').replace(/[lI|]/g,'1').replace(/[—–−]/g,'-').replace(/,/g,'.'); if(!/^-?\d+(\.\d+)?$/.test(t)) continue; const w={text:t,conf:80,x0:g.x0,x1:g.x1,y0:g.y0,y1:g.y1,cx:(g.x0+g.x1)/2,cy:(g.y0+g.y1)/2,w:g.x1-g.x0+1,h}; w.cands=dotCands(t,numCands(t)); if(w.cands.length) T.push(w); }
    const f=T.length>=2?fit(T):null; all.push(T.map(t=>t.text)); if(f&&f.cal&&(!best||f.cal.pts.length>best.cal.pts.length)) best=f; if(best&&best.cal.pts.length>=Math.min(L.length,4)) break; }
  if(S.debug) (S.shl=S.shl||[]).push([ax,L.length,all]); return best; }

/* ends of the frame's own tick marks read as a column (or row) of black points */
function dropTicks(pts,w,h){ if(pts.length<3) return pts; const bx=S.box, m=S.t+1, out=new Set(), at=(T,v)=>T.some(t=>Math.abs(t.p-v)<=2);
  for(const [k,o,len,T,off] of [['x','y',w,S.ticksY,bx.T+m],['y','x',h,S.ticksX,bx.L+m]]) for(const side of [0,1]){ const P=pts.filter(p=>(side?len-p[k]:p[k])<0.025*len&&at(T||[],p[o]+off)&&!(p.eUp>3||p.eDown>3)); if(P.length<3) continue; const c=median(P.map(p=>p[k])), Q=P.filter(p=>Math.abs(p[k]-c)<=2); if(Q.length>=3&&Q.length>=0.8*pts.filter(p=>Math.abs(p[k]-c)<=3).length) Q.forEach(p=>out.add(p)); }
  return out.size?pts.filter(p=>!out.has(p)):pts; }

/* a curve that crosses an error bar just before its end looks like a cap: go on to the real one */
function pastCurve(A,res,src,w,h){ const wd=q=>{ const n=q.wl?0:q.cap; if(!n||!q.all) return 0; const e=q.all.j>=0?q.all.j:q.all.wl.length-1; return Math.max(...q.all.wl.slice(Math.max(0,e-n+1),e+1)); }, C=res.flatMap(r=>[r[0],r[1]]).filter(q=>q.cap&&q.all&&q.all.j<0).map(wd).filter(v=>v>0); if(C.length<4) return; const cw=median(C);
  const on=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&src[y*w+x], free=(X,y0,y1)=>{ for(let y=Math.min(y0,y1);y<=Math.max(y0,y1);y++) if(on(X,y)) return false; return true; };
  A.pts.forEach((p,i)=>{ const X=Math.round(p.x),Y=Math.round(p.y); for(const [k,dy] of [[0,-1],[1,1]]){ const q=res[i][k]; if(!q.all||q.all.j<0) continue; const {wl,tl,j}=q.all, o=Math.round(cw/2)+3, yc=Y+dy*tl[j]; let both=0; for(const s of [-1,1]) { let hit=0; for(let d=0;d<=5;d++) if(!free(X+s*(o+d),yc-7-d,yc+7+d)) hit++; if(hit>=5) both++; } if(both<2) continue; // not a curve
      for(let m=j+1;m<wl.length;m++){ if(tl[m]-tl[j]>0.06*h) break; if(wl[m]<0.6*cw) continue; let e=m; while(e+1<wl.length&&wl[e+1]>=0.6*cw&&tl[e+1]-tl[e]<=1) e++; const mx=Math.max(...wl.slice(m,e+1)); if(mx>1.6*cw||wl.slice(e+1).filter(v=>v>0).length>2) { m=e; continue; } const ya=Y+dy*tl[m], yb=Y+dy*tl[e]; if(!free(X-o,ya,yb)||!free(X+o,ya,yb)) { m=e; continue; }
        q.raw=tl[e]; q.cap=e-m+1; q.len=tl[e]-(e-m)/2; q.cw=Math.ceil(mx/2)+3; q.wl=null; q.past=true; break; } } }); }
/* the curve behind a symbol or a bar is carried on from its clean stretches on both sides */
function behindSymbols(L,A,x0,y0,w){ if(L.length<25) return L; const Z=[]; for(const a of A){ if(!a.T||!a.pts||!a.pts.length||a.pts.length>80) continue; for(const p of a.pts) Z.push({X:p.x+x0,Y:p.y+y0,rx:0.5*(p.bw||a.T.bw)+4,ry:0.5*(p.bh||a.T.bh)+5,u:p.eUp||0,d:p.eDown||0}); } if(!Z.length) return L;
  const hit=q=>Z.some(z=>Math.abs(q.px-z.X)<=z.rx&&(Math.abs(q.py-z.Y)<=z.ry||q.py>=z.Y-z.u-6&&q.py<=z.Y+z.d+6)), B=L.map(hit); if(!B.some(Boolean)||B.filter(Boolean).length>0.6*L.length) return L; const out=L.map(q=>q);
  for(let i=0;i<L.length;){ if(!B[i]){ i++; continue; } let j=i; while(j+1<L.length&&B[j+1]) j++; const r=Math.max(22,0.045*w), l=[], g=[]; for(let k=i-1;k>=0&&L[i].px-L[k].px<=r;k--) if(!B[k]) l.push(L[k]); for(let k=j+1;k<L.length&&L[k].px-L[j].px<=r;k++) if(!B[k]) g.push(L[k]);
    if(l.length>=4&&g.length>=4){ const Q=l.concat(g), X=(L[i].px+L[j].px)/2, f=bend(Q,X); if(f&&median(Q.map(q=>Math.abs(q.py-f(q.px))))<=0.8) for(let k=i;k<=j;k++){ const y=f(L[k].px); if(Math.abs(y-L[k].py)<=9) out[k]={...L[k],py:y}; } } i=j+1; }
  return out; }

/* several dashed curves in one colour: join the dashes of each curve end to end, then read every curve alone */
function dashSplit(bits,w,h){ const seen=new Uint8Array(w*h), C=[];
  for(let i0=0;i0<w*h;i0++) if(bits[i0]&&!seen[i0]){ const st=[i0], px=[]; seen[i0]=1; while(st.length){ const i=st.pop(), x=i%w, y=(i/w)|0; px.push(i); for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const X=x+a,Y=y+b,j=Y*w+X; if(X>=0&&Y>=0&&X<w&&Y<h&&bits[j]&&!seen[j]){ seen[j]=1; st.push(j); } } } if(px.length<4) continue;
    let sx=0,sy=0; for(const i of px){ sx+=i%w; sy+=(i/w)|0; } const n=px.length; sx/=n; sy/=n; let a=0,b=0,c=0; for(const i of px){ const X=i%w-sx,Y=((i/w)|0)-sy; a+=X*X; b+=X*Y; c+=Y*Y; } a/=n;b/=n;c/=n; const t=Math.sqrt((a-c)**2/4+b*b), l1=(a+c)/2+t, l2=Math.max(0.08,(a+c)/2-t), L=Math.sqrt(12*l1), W=Math.sqrt(12*l2), th=0.5*Math.atan2(2*b,a-c), dx=Math.cos(th)*L/2, dy=Math.sin(th)*L/2, s=dx<0?-1:1; C.push({px,n,x:sx,y:sy,L,W,th,long:L>=1.9*W&&L>=6,l:[sx-s*dx,sy-s*dy],r:[sx+s*dx,sy+s*dy]}); }
  if(C.length<10||C.length>900) return null; const tot=C.reduce((s,c)=>s+c.n,0); if(C.filter(c=>c.long).reduce((s,c)=>s+c.n,0)<0.35*tot) return null;
  const turn=(a,b)=>{ let q=Math.abs(a-b)%Math.PI; return Math.min(q,Math.PI-q); }, E=[], G=0.075*w; C.forEach((a,i)=>C.forEach((b,j)=>{ if(i===j||b.x<=a.x) return; const dx=b.l[0]-a.r[0], dy=b.l[1]-a.r[1], g=Math.hypot(dx,dy); if(g>G||dx<-2) return; const th=Math.atan2(b.y-a.y,b.x-a.x), ta=a.long?turn(th,a.th):0.12, tb=b.long?turn(th,b.th):0.12, near=g<4; if((a.long&&ta>(near?0.5:0.3))||(b.long&&tb>(near?0.5:0.3))) return; E.push({i,j,c:(g+2)*(1+5*ta+5*tb)}); })); E.sort((p,q)=>p.c-q.c);
  const nx=new Int32Array(C.length).fill(-1), pv=new Int32Array(C.length).fill(-1); for(const e of E) if(nx[e.i]<0&&pv[e.j]<0){ nx[e.i]=e.j; pv[e.j]=e.i; }
  let S1=[]; C.forEach((_,i)=>{ if(pv[i]>=0) return; const q=[]; for(let k=i;k>=0;k=nx[k]) q.push(C[k]); S1.push(q); });
  const out=[]; let got=0; for(const q of S1){ const n=q.reduce((s,c)=>s+c.n,0), m=new Uint8Array(w*h); if(q.length<5||q[q.length-1].r[0]-q[0].l[0]<0.12*w) continue; for(const c of q) for(const i of c.px) m[i]=1; let L=dashCurve(m,w,h); if(!L) L=evenDots(q,w); if(!L) continue; got+=n; out.push(L); }
  if(S.debug) (S.dsw=S.dsw||[]).push([C.length,S1.filter(q=>q.length>2).map(q=>q.length),out.length,+(got/tot).toFixed(2)]); return out.length&&got>=0.85*tot?out:null; }
/* a path that ends one curve and hops onto another: keep the longer piece, the rest is read on its own */
function cutHop(q,bits,w,h){ const c=q.ch; if(c.length<30) return q; const mid=n=>(n.a+n.b)/2, slope=(i,s)=>{ const P=[]; for(let k=i;k>=0&&k<c.length&&P.length<14;k+=s) P.push(c[k]); if(P.length<12||Math.abs(P[P.length-1].x-P[0].x)>0.08*w) return null; const mx=P.reduce((t,p)=>t+p.x,0)/P.length,my=P.reduce((t,p)=>t+mid(p),0)/P.length; let a=0,b=0; for(const p of P){ a+=(p.x-mx)*(mid(p)-my); b+=(p.x-mx)**2; } if(!b) return null; const s1=a/b; return P.every(p=>Math.abs(mid(p)-my-s1*(p.x-mx))<=2.5)?s1:null; }, cuts=[];
  for(let k=6;k<c.length-6;k++){ const a=c[k-1],b=c[k], dx=b.x-a.x, dy=mid(b)-mid(a), gy=Math.max(0,b.a-a.b,a.a-b.b); if(gy<Math.max(8,0.022*h)||dx<2) continue; const l=slope(k-1,-1), r=slope(k,1); if(l===null||r===null||Math.abs(l)>2.5||Math.abs(r)>2.5) continue; const e=(l+r)/2*dx; if(Math.abs(dy-e)<0.75*Math.abs(dy)) continue;
    // the ink beyond the hop must go on where the path left it, or have come from further back
    const seen=(n,s,m)=>{ let hit=0,t=0; for(let d=3;d<=0.1*w;d+=2){ const X=n.x+s*d, Y=mid(n)+m*s*d; if(X<0||X>=w||Y<0||Y>=h) break; t++; let on=false; for(let z=-4;z<=4&&!on;z++){ const y=Math.round(Y)+z; if(y>=0&&y<h&&bits[y*w+Math.round(X)]) on=true; } if(on) hit++; } return t>5&&hit>=0.35*t; }; if(seen(b,-1,r)||seen(a,1,l)) cuts.push(k); }
  if(!cuts.length||cuts.length>2) return q; const P=[]; let s=0; for(const k of cuts.concat([c.length])){ P.push(c.slice(s,k)); s=k; } P.sort((a,b)=>b.length-a.length); const ch=P[0]; if(ch.length<12) return q; const span=ch[ch.length-1].x-ch[0].x+1; return {...q,ch,span,fill:ch.length/span,jump:0,ink:ch.reduce((t,z)=>t+z.b-z.a+1,0)}; }

function evenDots(q,w){ // small dots or dashes at even distances along a smooth line
  if(q.length<12) return null; const W=median(q.map(c=>c.W)), P=q.flatMap(c=>c.long?[{x:c.l[0],y:c.l[1]},{x:c.x,y:c.y},{x:c.r[0],y:c.r[1]}]:[{x:c.x,y:c.y}]), g=[]; if(W>0.014*w) return null; for(let i=1;i<q.length;i++) g.push(Math.hypot(q[i].x-q[i-1].x,q[i].y-q[i-1].y)); const m=median(g); if(m>0.035*w||Math.max(...g)>3.2*m) return null;
  let bad=0; for(let i=2;i<q.length-2;i++){ const a=q[i-2],b=q[i+2], L=Math.hypot(b.x-a.x,b.y-a.y)||1, d=Math.abs((b.x-a.x)*(q[i].y-a.y)-(b.y-a.y)*(q[i].x-a.x))/L; if(d>Math.max(1.6,0.6*W)) bad++; } return bad<=0.06*q.length?P:null; }
/* straight upright dotted or dashed guide lines are not data points, even when several of them share a series */
function dropGuides(pts,h){ if(pts.length<6) return pts; const out=new Set(), P=pts.slice().sort((a,b)=>a.px-b.px); for(let i=0;i<P.length;){ let j=i; while(j+1<P.length&&P[j+1].px-P[i].px<=2.5) j++; const Q=P.slice(i,j+1); if(Q.length>=6){ const y=Q.map(p=>p.py).sort((a,b)=>a-b), d=y.slice(1).map((v,k)=>v-y[k]), m=median(d); if(y[y.length-1]-y[0]>0.3*h&&m<0.1*h&&d.filter(v=>{ const k=Math.max(1,Math.round(v/m)); return Math.abs(v-k*m)<0.3*m+1&&k<=6; }).length>=0.75*d.length&&d.filter(v=>Math.abs(v-m)<0.3*m+1).length>=0.5*d.length) Q.forEach(p=>out.add(p)); } i=j+1; } return out.size?pts.filter(p=>!out.has(p)):pts; }

function mendPieces(R,lab,E,H){ // thin strokes break at low contrast: a 2 into its head and its foot, a 0 into two halves
  for(let go=true;go;){ go=false; for(let i=0;i<E.length&&!go;i++) for(let j=0;j<E.length&&!go;j++){ if(i===j) continue; const a=E[i],b=E[j], x0=Math.min(a.x0,b.x0),x1=Math.max(a.x1,b.x1),y0=Math.min(a.y0,b.y0),y1=Math.max(a.y1,b.y1), w=x1-x0+1,h=y1-y0+1; if(h>1.05*H) continue;
      const over=Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)+1, gy=b.y0-a.y1-1, stack=over>=0.7*Math.min(a.w,b.w)&&gy>=-1&&gy<=2+0.1*H&&w<=0.95*h&&h>=0.4*H&&Math.max(a.w,b.w)<=1.35*Math.min(a.w,b.w), gx=b.x0-a.x1-1, halves=gx>=0&&gx<=0.42*h&&Math.abs(a.h-b.h)<=0.14*h&&Math.min(a.h,b.h)>=0.8*h&&Math.max(a.w,b.w)<=0.45*h&&w>=0.45*h&&w<=0.82*h&&h>=0.4*H&&bent(R,lab,a,-1)&&bent(R,lab,b,1);
      if(!stack&&!halves) continue; for(let y=b.y0;y<=b.y1;y++) for(let x=b.x0;x<=b.x1;x++) if(lab[y*R.w+x]===b.id) lab[y*R.w+x]=a.id; Object.assign(a,{x0,x1,y0,y1,w,h,n:a.n+b.n}); E.splice(j,1); go=true; } } }
function bent(R,lab,c,s){ // does this stroke bulge to the side s, like a bracket?
  const at=(f0,f1)=>{ let t=0,n=0; for(let y=Math.round(c.y0+f0*(c.h-1));y<=Math.round(c.y0+f1*(c.h-1));y++) for(let x=c.x0;x<=c.x1;x++) if(lab[y*R.w+x]===c.id){ t+=x; n++; } return n?t/n:NaN; }; const m=at(0.35,0.65), e=(at(0,0.15)+at(0.85,1))/2; return s*(m-e)>=0.06*c.h; }

function stripOfLine(P){ // thickness of a template that is just a straight strip, else 0
  if(!P||P.length<12) return 0; let mx=0,my=0; for(const p of P){ mx+=p[0]; my+=p[1]; } mx/=P.length; my/=P.length; let a=0,b=0,c=0; for(const p of P){ const x=p[0]-mx,y=p[1]-my; a+=x*x; b+=x*y; c+=y*y; } a/=P.length; b/=P.length; c/=P.length; const t=Math.sqrt((a-c)**2/4+b*b), L=Math.sqrt(12*((a+c)/2+t)), W=Math.sqrt(12*Math.max(0.05,(a+c)/2-t)); return L>=2.6*W&&P.length>=0.75*L*W?Math.max(1,W):0; }

/* a curve that other symbols cover in places falls into pieces: even thickness, one path, gaps only under other ink */
function coveredCurve(bits,other,w,h){ const q=bestPath(bits,w,h); if(!q||q.span<0.3*w||q.fill<0.5||q.t20>0.03*h) return false; let n=0; for(let i=0;i<w*h;i++) n+=bits[i]; const on=new Uint8Array(w*h); let c=0; for(const p of q.ch) for(let y=Math.max(0,p.a-1);y<=Math.min(h-1,p.b+1);y++) if(bits[y*w+p.x]){ on[y*w+p.x]=1; c++; } if(c<0.9*n) return false;
  const d=inkDepth(bits,w,h), D=[]; for(const p of q.ch){ let m=0; for(let y=p.a;y<=p.b;y++) m=Math.max(m,d[y*w+p.x]); D.push(m); } D.sort((a,b)=>a-b); const md=D[D.length>>1], top=D[Math.floor(0.97*(D.length-1))]; if(top>1.35*md+0.75) return false;
  let gaps=0, hid=0; for(let k=1;k<q.ch.length;k++){ const a=q.ch[k-1],b=q.ch[k]; if(b.x-a.x<4) continue; gaps++; const ya=(a.a+a.b)/2,yb=(b.a+b.b)/2; let s=0,t=0; for(let x=a.x+1;x<b.x;x++){ const y=Math.round(ya+(yb-ya)*(x-a.x)/(b.x-a.x)); t++; let hit=-1; for(let z=-2;z<=2&&hit<0;z++) if(y+z>=0&&y+z<h&&other[(y+z)*w+x]) hit=y+z; if(hit<0) continue; let u=hit,v=hit; while(u>0&&other[(u-1)*w+x]) u--; while(v<h-1&&other[(v+1)*w+x]) v++; if(v-u+1>=0.75*q.t20-0.5) s++; } if(s>=0.6*t) hid++; } // a line can only hide behind something as thick as itself
  return gaps>=2&&hid>=0.75*gaps; }

/* ---- words and legend samples inside the frame: only their own pixels are taken out, a curve behind them stays ---- */
function certain(r){ const u=(r.t||'').replace(/[^A-Za-z0-9]/g,''); return u.length===r.n&&(r.cf>=85||(r.cf>=70&&r.n>=4&&u.length===r.t.length&&new Set(u.toLowerCase()).size>=3)); } // every piece was read as one letter
async function findText(){
  const {W,H,rgba}=S, bx=S.box, m=S.t+2, x0=bx.L+m,x1=bx.R-m,y0=bx.T+m,y1=bx.B-m, w=x1-x0+1,h=y1-y0+1; S.autoMask=null; S.textRows=[]; if(w<60||h<60) return;
  const bg=plotBackground(x0,x1,y0,y1), ink=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+y0)*W+x+x0; if(maxDiff(rgba,4*i,bg)>=72) ink[y*w+x]=1; }
  const lab=new Int32Array(w*h), C=[null], st=[]; for(let i0=0;i0<w*h;i0++) if(ink[i0]&&!lab[i0]){ const id=C.length, c={id,x0:w,x1:0,y0:h,y1:0,n:0}; lab[i0]=id; st.push(i0); while(st.length){ const i=st.pop(), x=i%w, y=(i/w)|0; c.n++; if(x<c.x0)c.x0=x; if(x>c.x1)c.x1=x; if(y<c.y0)c.y0=y; if(y>c.y1)c.y1=y; for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const X=x+a,Y=y+b; if(X<0||Y<0||X>=w||Y>=h) continue; const j=Y*w+X; if(ink[j]&&!lab[j]){ lab[j]=id; st.push(j); } } } c.w=c.x1-c.x0+1; c.h=c.y1-c.y0+1; C.push(c); }
  const all=C.slice(1).filter(c=>c.n>=3&&c.w<0.5*w&&c.h<0.5*h); if(all.length>4000) return;
  const gone=new Set(), found=[]; let budget=26, lines=0; const hue=L=>{ let q=0,n=0; const ids=new Set(L.map(g=>g.c.id)); for(const g of L) for(let y=g.c.y0;y<=g.c.y1;y++) for(let x=g.c.x0;x<=g.c.x1;x++) if(ids.has(lab[y*w+x])){ q+=S.chroma[(y+y0)*W+x+x0]; n++; } return n?q/n:0; };
  const col=c=>{ if(c.col!==undefined) return c.col; let q=0,n=0; for(let y=c.y0;y<=c.y1;y++) for(let x=c.x0;x<=c.x1;x++) if(lab[y*w+x]===c.id){ q+=S.chroma[(y+y0)*W+x+x0]; n++; } return c.col=n?q/n:0; };
  const alike=(c,d)=>{ let best=0; for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ let i=0,u=0; for(let y=-1;y<=Math.max(c.h,d.h);y++) for(let x=-1;x<=Math.max(c.w,d.w);x++){ const X=c.x0+x,Y=c.y0+y,p=d.x0+x+a,q=d.y0+y+b, A=X>=0&&Y>=0&&X<w&&Y<h&&lab[Y*w+X]===c.id, B=p>=0&&q>=0&&p<w&&q<h&&lab[q*w+p]===d.id; if(A&&B) i++; if(A||B) u++; } best=Math.max(best,i/Math.max(1,u)); } return best>=0.62; };
  const twins=(c,row,shape)=>{ let k=0; for(const d of all) if(d!==c&&!row.has(d.id)&&Math.abs(d.w-c.w)<=1+0.13*c.w&&Math.abs(d.h-c.h)<=1+0.13*c.h&&Math.abs(d.n-c.n)<=2+0.18*c.n&&Math.abs(col(d)-col(c))<30&&Math.hypot(d.x0-c.x0,d.y0-c.y0)>1.5*c.h&&(!shape||alike(c,d))) k++; return k; };
  for(const vert of [false,true]){
    let V=all.map(c=>vert?{c,x0:h-1-c.y1,x1:h-1-c.y0,y0:c.x0,y1:c.x1,w:c.h,h:c.w,n:c.n}:{c,x0:c.x0,x1:c.x1,y0:c.y0,y1:c.y1,w:c.w,h:c.h,n:c.n}).filter(g=>!gone.has(g.c.id)), hm=0.11*(vert?w:h), hs=Math.max(7,0.009*H);
    // an equals sign between two letters: the whole formula along its line is text, whatever its size or direction
    { const F=V.filter(g=>g.w>=3.2*g.h&&g.w>=0.009*W&&g.w<=0.06*W&&g.n>=0.6*g.w*g.h), used=new Set(); for(let i=0;i<F.length;i++) for(let j=0;j<F.length;j++){ const a=F[i],b=F[j]; if(i===j||b.y0<=a.y1||used.has(a)||used.has(b)) continue; const L=(a.w+b.w)/2, d=(b.y0+b.y1-a.y0-a.y1)/2; if(Math.abs(a.w-b.w)>1+0.1*L||Math.abs(a.x0-b.x0)>1+0.1*L||d<0.15*L||d>0.62*L||Math.max(a.h,b.h)>0.7*d) continue;
        const cy=(a.y0+b.y1)/2, E={L:[a,b],x0:Math.min(a.x0,b.x0),x1:Math.max(a.x1,b.x1),y0:a.y0,y1:b.y1}, eq=col(a.c), fits=g=>!gone.has(g.c.id)&&!E.L.includes(g)&&g.h<=2.4*L&&g.w<=2.6*L&&Math.abs(col(g.c)-eq)<45, side=[0,0];
        for(const s of [-1,1]) for(let go=true;go;){ go=false; for(const g of V){ if(!fits(g)) continue; const gap=s>0?g.x0-E.x1:E.x0-g.x1, c=(g.y0+g.y1)/2; if(gap<-0.6*g.w||gap>(side[s>0?1:0]?0.8:1.2)*L||(s>0?g.x1<=E.x1:g.x0>=E.x0)||Math.abs(c-cy)>1.25*L) continue; if(!side[s>0?1:0]&&(g.h<0.3*L||Math.abs(c-cy)>0.8*L)) continue; if(twins(g.c,new Set(E.L.map(q=>q.c.id)),g.h>=0.3*L)>=5) continue; E.L.push(g); E.x0=Math.min(E.x0,g.x0); E.x1=Math.max(E.x1,g.x1); E.y0=Math.min(E.y0,g.y0); E.y1=Math.max(E.y1,g.y1); side[s>0?1:0]++; go=true; if(E.x1-E.x0>22*L) go=false; } }
        if(!side[0]||!side[1]) continue; for(const g of V) if(!gone.has(g.c.id)&&g.x0>=E.x0&&g.x1<=E.x1&&g.y0>=E.y0&&g.y1<=E.y1&&g.h<L) E.L.push(g); used.add(a); used.add(b); for(const g of E.L) gone.add(g.c.id); found.push({x0:E.x0,x1:E.x1,y0:E.y0,y1:E.y1,vert}); }
      if(used.size) V=V.filter(g=>!gone.has(g.c.id)); }
    const G=V.filter(g=>g.h>=hs&&g.h<=hm&&g.w<=1.9*g.h&&g.n>=8).sort((a,b)=>a.x0-b.x0), par=G.map((_,i)=>i), f=i=>par[i]===i?i:(par[i]=f(par[i]));
    for(let i=0;i<G.length;i++) for(let j=i+1;j<G.length;j++){ const a=G[i],b=G[j], M=Math.max(a.h,b.h), mn=Math.min(a.h,b.h); if(b.x0-a.x0>6*M+a.w&&b.x0-a.x1>6*hm) break; if(b.x0-a.x1>0.75*M||M>2.3*mn) continue; const ov=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0); if(ov>=0.5*mn) par[f(j)]=f(i); }
    const R=new Map(); G.forEach((g,i)=>{ const r=f(i); if(!R.has(r)) R.set(r,[]); R.get(r).push(g); }); const rows=[];
    const solo=[]; for(const L of R.values()){ const hh=L.map(g=>g.h).sort((a,b)=>a-b), Hh=hh[Math.floor(0.7*(hh.length-1))], r={L,H:Hh,x0:Math.min(...L.map(g=>g.x0)),x1:Math.max(...L.map(g=>g.x1)),y0:Math.min(...L.map(g=>g.y0)),y1:Math.max(...L.map(g=>g.y1))}; if(r.y1-r.y0>2.4*Hh) continue; if(L.length<2){ r.cy=(r.y0+r.y1)/2; r.n=1; r.solo=true; solo.push(r); continue; }
      const ws=L.map(g=>g.w/Hh), mw=ws.reduce((a,b)=>a+b,0)/ws.length, sw=Math.sqrt(ws.reduce((s,v)=>s+(v-mw)**2,0)/ws.length), fl=L.map(g=>g.n/(g.w*g.h)), mf=fl.reduce((a,b)=>a+b,0)/fl.length, sf=Math.sqrt(fl.reduce((s,v)=>s+(v-mf)**2,0)/fl.length), base=median(L.map(g=>g.y1)), nb=L.filter(g=>Math.abs(g.y1-base)<=Math.max(1.5,0.13*Hh)).length/L.length;
      r.same=sw<0.09&&sf<0.06; r.cy=(r.y0+r.y1)/2; if(r.same&&(L.length<3||L.length>8)){ if(L.length>8) continue; } r.even=!r.same&&L.length>=4&&nb>=0.6&&sw>0.13; r.n=L.length; rows.push(r); }
    // blurred print: a whole word melted into one dark piece
    if(!vert) for(const g of V.filter(g=>g.h>=1.15*hs&&g.h<=0.065*h&&g.w>1.9*g.h&&g.w<12*g.h&&g.n>0.3*g.w*g.h&&g.n<0.96*g.w*g.h&&col(g.c)<45).sort((a,b)=>b.n-a.n).slice(0,10)){ const p=0.35*g.h, s=Math.max(2,Math.min(6,Math.round(38/g.h))), cr=crop(x0+g.x0-p,y0+g.y0-p,x0+g.x1+p,y0+g.y1+p,s); if(!cr) continue; const o=await ocrWords(cr,7), tx=(o.text||'').replace(/\s+/g,''), k=(tx.match(/[A-Za-z0-9]/g)||[]).length, cf=o.words.length?o.words.reduce((q,v)=>q+v.conf,0)/o.words.length:0; if(S.debug) (S.ftm=S.ftm||[]).push([g.x0,g.y0,g.w,g.h,tx,Math.round(cf)]);
      if(k>=3&&k>=0.8*tx.length&&cf>=65&&g.w>0.38*k*g.h&&g.w<1.35*k*g.h) rows.push({L:[g],H:g.h,x0:g.x0,x1:g.x1,y0:g.y0,y1:g.y1,cy:(g.y0+g.y1)/2,n:k,melt:true,t:tx,cf:Math.round(cf)}); }
    if(!vert){ const P=rows.concat(solo).sort((a,b)=>a.x0-b.x0), Ln=[]; for(const r of P){ const l=Ln.find(l=>Math.abs(l.cy-r.cy)<=0.45*Math.max(l.H,r.H)&&r.x0-l.x1<=3.5*Math.max(l.H,r.H)&&Math.max(l.H,r.H)<2.2*Math.min(l.H,r.H)); if(l){ l.fr.push(r); l.x1=Math.max(l.x1,r.x1); l.y0=Math.min(l.y0,r.y0); l.y1=Math.max(l.y1,r.y1); l.H=Math.max(l.H,r.H); } else Ln.push({fr:[r],x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1,cy:r.cy,H:r.H}); }
      const gl=l=>l.fr.flatMap(r=>r.L), spread=l=>{ const ws=gl(l).map(q=>q.w/l.H), m=ws.reduce((a,b)=>a+b,0)/ws.length; return Math.sqrt(ws.reduce((t,v)=>t+(v-m)**2,0)/ws.length); };
      const good=Ln.filter(l=>gl(l).length>=3&&l.x1-l.x0>=2.5*l.H&&spread(l)>0.12&&!(l.fr.length===1&&l.fr[0].same)).sort((a,b)=>a.cy-b.cy);
      const edge=[l=>l.x0,l=>l.x1,l=>(l.x0+l.x1)/2], step=(al,of,a,p,dn)=>of.filter(b=>(b.cy-a.cy)*dn>0&&Math.abs(edge[al](b)-edge[al](a))<=(al?0.5:0.8)*Math.max(a.H,b.H)&&Math.abs(b.cy-a.cy)>=1.05*Math.max(a.H,b.H)&&Math.abs(b.cy-a.cy)<=3.6*Math.max(a.H,b.H)&&Math.max(a.H,b.H)<2*Math.min(a.H,b.H)&&(!p||Math.abs(Math.abs(b.cy-a.cy)-p)<=0.2*p)).sort((x,y)=>(x.cy-y.cy)*dn)[0];
      const taken=new Set(); for(const al of [0,1,2]) for(const a of good){ if(taken.has(a)) continue; const c=[a], free=good.filter(q=>!taken.has(q)); let p=0; for(let q=step(al,free,a,0,1);q;q=step(al,free,q,p,1)){ if(!p) p=q.cy-a.cy; c.push(q); } if(c.length<3) continue;
        const ids=new Set(c.flatMap(l=>gl(l).map(z=>z.c.id))), odd=l=>{ const g=gl(l); return g.filter(q=>twins(q.c,ids,true)>=5).length>=0.5*g.length; }; if(c.filter(odd).length>0.34*c.length) continue;
        for(const dn of [1,-1]) for(let q=step(al,Ln,dn>0?c[c.length-1]:c[0],p,dn);q&&!c.includes(q);q=step(al,Ln,q,p,dn)){ if(gl(q).length<2||odd(q)) break; if(dn>0) c.push(q); else c.unshift(q); }
        const xl=Math.min(...c.map(l=>l.x0)), xr=Math.max(...c.map(l=>l.x1)), beside=(l,q)=>!c.includes(q)&&Math.abs(q.cy-l.cy)<=0.5*Math.max(l.H,q.H)&&Math.max(l.H,q.H)<2.2*Math.min(l.H,q.H);
        for(const l of c.slice()){ let e=l.x1; if(al!==1) for(const q of Ln.filter(q=>q.x0>l.x0&&beside(l,q)).sort((x,y)=>x.x0-y.x0)){ if(q.x0-e>(gl(q).length>1?16:9)*l.H||q.x1>xr+3*l.H||odd(q)) break; c.push(q); q.of=l; e=q.x1; }
          e=l.x0; if(al!==0) for(const q of Ln.filter(q=>q.x1<l.x1&&beside(l,q)).sort((x,y)=>y.x1-x.x1)){ if(e-q.x1>(gl(q).length>1?16:9)*l.H||q.x0<xl-3*l.H||odd(q)) break; c.push(q); q.of=l; e=q.x0; } }
        for(const l of c){ taken.add(l); const id=(l.of||l).id||((l.of||l).id=++lines); for(const r of l.fr){ r.block=true; r.bl=id; if(r.solo){ r.ok=true; if(!rows.includes(r)) rows.push(r); } } } } }
    rows.sort((a,b)=>b.n-a.n); for(const r of rows){ if(r.block){ r.ok=r.peer=true; continue; } let ok=r.melt||(r.even&&r.n>=6); if(!ok){ if(budget--<=0) continue; const p=0.3*r.H, s=Math.max(2,Math.min(6,Math.round(38/r.H))); let cr; if(vert) cr=crop(x0+r.y0-p,y0+(h-1-r.x1)-p,x0+r.y1+p,y0+(h-1-r.x0)+p,s,true); else cr=crop(x0+r.x0-p,y0+r.y0-p,x0+r.x1+p,y0+r.y1+p,s); if(!cr) continue; const o=await ocrWords(cr,7), t=(o.text||'').replace(/\s+/g,''), al=(t.match(/[A-Za-z0-9]/g)||[]), cf=o.words.length?o.words.reduce((q,v)=>q+v.conf,0)/o.words.length:0; r.t=t; r.cf=Math.round(cf); const kinds=new Set(al.map(c=>c.toLowerCase().replace('0','o'))).size;
          ok=al.length>=2&&kinds>=2&&al.length>=0.45*r.n&&al.length<=2.5*r.n+1&&cf>=(r.even?25:r.n>=3?45:62)||(/^[(\[][a-z0-9][)\]]$/i.test(t)&&cf>=40&&r.n===3); }
      if(ok&&!r.even&&r.t!==undefined&&r.cf<75&&median(r.L.map(g=>col(g.c)))>55) ok=false; // coloured symbols in a row
      if(!r.melt&&!vert&&r.t&&r.n<=3){ const k=(r.t.match(/[A-Za-z0-9]/g)||[]).length, q=(r.x1-r.x0)/Math.max(1,k*r.H); if(k>r.n&&k===r.t.length&&(k>=4&&r.cf>=65||k===3&&r.cf>=85)&&q>0.38&&q<1.35&&r.H<0.065*h&&median(r.L.map(g=>col(g.c)))<45) ok=r.melt=true; } // letters melted in pairs
      if(ok&&!r.melt&&r.n<=4&&r.t!==undefined){ const nl=r.t.replace(/[^A-Za-z0-9]/g,'').length, big=rows.filter(q=>q.ok&&q.n>=5).map(q=>q.H); if(r.n===2&&(nl!==2||r.t.length!==2||(r.cf<72&&!r.even))||r.n===3&&r.cf<(r.t.length===3?45:60)||(big.length&&r.H>1.5*Math.max(...big))||r.H>0.075*(vert?w:h)) ok=false; }
      if(ok&&!r.melt&&r.n<=4){ const ids=new Set(r.L.map(g=>g.c.id)), sure=certain(r); if(sure&&r.cf>=88&&/^\d+\.\d+$/.test(r.t)) for(const q of rows) if(q!==r&&Math.abs(q.x0-r.x0)<0.35*r.H&&Math.abs(q.H-r.H)<0.15*r.H&&Math.abs(q.n-r.n)<=1) for(const g of q.L) ids.add(g.c.id); /* numbers below each other share their digits */ const tw=r.L.filter(g=>twins(g.c,ids,sure)>=4).length; if(tw>=Math.ceil(r.n/2)||(vert&&r.n<4)) ok=false;
        if(ok&&median(r.L.map(g=>col(g.c)))>55){ const cc=c=>{ let q=[0,0,0],n=0; for(let y=c.y0;y<=c.y1;y++) for(let x=c.x0;x<=c.x1;x++) if(lab[y*w+x]===c.id){ const i=4*((y+y0)*W+x+x0); q[0]+=rgba[i]; q[1]+=rgba[i+1]; q[2]+=rgba[i+2]; n++; } return q.map(v=>v/n); }, A=cc(r.L[0].c); let k=0; for(const d of all) if(!ids.has(d.id)&&Math.max(d.w,d.h)>=0.5*r.H&&Math.max(d.w,d.h)<=2*r.H&&hueGap(hueDeg(cc(d)),hueDeg(A))<16&&!r.L.some(g=>Math.abs((g.c.y0+g.c.y1)/2-(d.y0+d.y1)/2)<0.5*r.H&&Math.abs(g.c.x0-d.x0)<4*r.H)) k++; if(k>=4) ok=false; } }
      if(r.same&&r.n>=3&&!certain(r)) ok=false; r.ok=ok; }
    for(const r of rows){ const t=r.t||''; if(r.ok||r.same||vert||!/^[A-Za-z][A-Za-z+\-\/]*[A-Za-z]$/.test(t)||new Set(t.toLowerCase()).size<2||r.cf<30) continue; if(rows.some(q=>q!==r&&!q.same&&q.t&&Math.abs(q.H-r.H)<=0.2*r.H&&(q.t===t||q.ok&&q.t.includes(t)))) r.ok=true; } // the same word again, in another colour
    if(S.debug) (S.ftd=S.ftd||[]).push(...rows.concat(vert?[]:solo.filter(r=>!rows.includes(r))).map(r=>[S.cellNo||0,r.block?'B':'-',vert?'v':'h',Math.round(r.x0),Math.round(r.y0),r.n,r.H,r.even?1:0,r.t||'',r.cf||0,r.ok?1:0]));
    const T=rows.filter(r=>r.ok), rest=rows.filter(r=>!r.ok&&!r.same).concat(solo);
    if(!vert){ // a flat sample with something short written right after it is a legend entry, readable or not
      const E=[]; for(const r of rest.concat(T)){ const hr=r.solo?Math.max(r.H,hs):r.H, Z=V.filter(g=>g.h<=Math.max(5,1.15*hr)&&g.x0>2&&g.x1<r.x0-0.1*hr&&g.x0>=r.x0-7.5*hr&&(g.y0+g.y1)/2>r.y0-0.1*hr&&(g.y0+g.y1)/2<r.y1+0.1*hr); if(S.debug&&r.x0<900) (S.ftz=S.ftz||[]).push([r.x0,r.y0,r.x1,r.y1,hr,Z.length,V.filter(g=>g.x1<r.x0&&g.x0>r.x0-8*hr&&Math.abs((g.y0+g.y1)/2-r.cy)<hr).map(g=>[g.x0,g.y0,g.w,g.h].join('/')).join(' ')]); if(!Z.length) continue; const z0=Math.min(...Z.map(g=>g.x0)),z1=Math.max(...Z.map(g=>g.x1)),ys=Z.map(g=>(g.y0+g.y1)/2); if(z1-z0<(Z.every(g=>g.h<=Math.max(5,0.42*hr))?1.1:2.2)*hr||!Z.some(g=>g.w>=1.5*g.h||g.h<=Math.max(5,0.42*hr))||r.x0-z1>2.6*hr||Math.max(...ys)-Math.min(...ys)>Math.max(1.5,0.1*hr)) continue; if(Z.some(g=>V.some(v=>v!==g&&!Z.includes(v)&&!r.L.includes(v)&&v.x1>z0-0.8*hr&&v.x0<z1+0.1*hr&&Math.abs((v.y0+v.y1)/2-ys[0])<0.9*hr&&v.h>0.3*hr))) continue; E.push({r,Z,z0,z1,hr,hz:hue(Z),hg:hue(r.L)}); }
      for(const e of E){ const pal=E.some(q=>q!==e&&Math.abs(q.z0-e.z0)<0.5*e.hr&&Math.abs(q.z1-e.z1)<0.5*e.hr&&Math.abs(q.r.cy-e.r.cy)<4.5*e.hr&&Math.abs(q.r.cy-e.r.cy)>0.8*e.hr); if(e.r.ok||pal||(e.hz>70&&e.hg<30)){ for(const g of e.Z) gone.add(g.c.id); e.r.sx=e.z0; if(!e.r.ok){ e.r.ok=true; T.push(e.r); } } } }
    if(!vert) for(const r of rest) if(!r.ok&&!r.solo&&r.n>=2&&T.filter(t=>!t.peer&&Math.abs(t.x0-r.x0)<0.45*t.H&&r.H>0.6*t.H&&r.H<1.5*t.H).length>=2&&T.some(t=>!t.peer&&Math.abs(t.x0-r.x0)<0.45*t.H&&Math.abs(t.cy-r.cy)<2.4*t.H&&Math.abs(t.cy-r.cy)>0.8*t.H)){ r.ok=r.peer=true; T.push(r); } // one more line of a legend
    // lines of one block: next to a line that was read for certain, in the same column and of the same size
    if(!vert){ const B=S.autoExcl.map(e=>({x0:e.x0-x0,x1:e.x1-x0,y0:e.y0-y0,y1:e.y1-y0})).filter(e=>e.y1-e.y0<=4*hs+0.05*h&&e.x1-e.x0>1.5*(e.y1-e.y0)).map(e=>({...e,H:0.62*(e.y1-e.y0),cy:(e.y0+e.y1)/2,box:true}));
      for(let more=true;more;){ more=false; for(const r of rest){ const inky=median(r.L.map(g=>col(g.c)))>=45; if(r.ok||r.solo||r.n<2||(r.same&&r.n!==3&&r.n!==4)||inky&&!(r.n>=5&&!r.same)||r.H>0.07*h) continue; const ids=new Set(r.L.map(g=>g.c.id));
        const next=T.filter(q=>!q.vert).concat(B).filter(q=>{ const H=Math.max(r.H,q.H), d=Math.abs(q.cy-r.cy); if(d<0.8*H||d>2.6*H||r.H<(q.box?0.4:0.6)*q.H||r.H>(q.box?1.9:1.6)*q.H) return false; const left=Math.abs(r.x0-q.x0)<1.3*H, in1=Math.min(r.x1,q.x1)-Math.max(r.x0,q.x0)>0.75*(r.x1-r.x0); return left&&(!inky||Math.abs(r.x0-q.x0)<0.9*H)||(!inky&&r.n>=3&&in1); });
        const gl=r.L.slice().sort((a,b)=>a.x0-b.x0), gp=gl.slice(1).map((g,i)=>g.x0-gl[i].x1); if(gp.filter(v=>v>0.6*r.H).length>Math.max(0,Math.floor(gp.length/4))) continue; // letters of a word stand close together, data points do not
        if(!next.length||(r.n<3&&!next.some(q=>Math.abs(q.x0-r.x0)<0.7*r.H))) continue; if(r.L.filter(g=>twins(g.c,ids,true)>=5).length>=Math.ceil(r.n/2)) continue; r.ok=r.peer=true; T.push(r); more=true; } } }
    if(!vert){ const free=rest.filter(r=>!r.ok&&median(r.L.map(g=>col(g.c)))<45).sort((p,q)=>p.x0-q.x0); for(const t of T.filter(t=>!t.peer&&t.n>=3&&median(t.L.map(g=>col(g.c)))<45)) for(const f of free){ if(f.ok||Math.abs(f.x0-t.x0)>0.9*t.H||f.H<0.45*t.H||f.H>1.7*t.H) continue; const d=Math.abs(f.cy-t.cy); if(d<0.9*t.H||d>2.8*t.H) continue; const c=[f]; let e=f.x1; for(const q of free){ if(q===f||q.ok||q.x0<=f.x0||Math.abs(q.cy-f.cy)>0.7*t.H||q.H>1.8*t.H) continue; if(q.x0-e>2.6*t.H) break; c.push(q); e=Math.max(e,q.x1); }
        const g=c.flatMap(q=>q.L); if(g.length<5||e-f.x0<3*t.H) continue; const ws=g.map(q=>q.w/t.H), mw=ws.reduce((p,q)=>p+q,0)/ws.length, sw=Math.sqrt(ws.reduce((p,q)=>p+(q-mw)**2,0)/ws.length); if(sw<0.15) continue; for(const q of c){ q.ok=q.peer=true; T.push(q); } } } // a title in pieces, in line with the writing below it
    for(let again=true;again;){ again=false; for(const r of rest) if(!r.ok&&T.some(t=>Math.abs(t.cy-r.cy)<0.5*t.H&&r.H<1.5*t.H&&r.H>0.4*t.H&&(r.x0>t.x0&&r.x0-t.x1<(r.solo?2.3:1.8)*t.H||r.x0<t.x0&&t.x0-r.x1<(r.solo?2.3:1.8)*t.H))&&hue(r.L)<=40+Math.min(...T.map(t=>hue(t.L)))){ r.ok=true; T.push(r); again=true; } }
    for(let i=0;i<T.length;i++) for(let j=T.length-1;j>i;j--){ const a=T[i],b=T[j]; if(a.bl&&a.bl===b.bl||Math.abs(a.cy-b.cy)<0.5*Math.max(a.H,b.H)&&Math.max(a.x0,b.x0)-Math.min(a.x1,b.x1)<2.4*Math.max(a.H,b.H)&&a.sx===undefined&&b.sx===undefined||(b.sx!==undefined&&a.sx===undefined&&a.x0>b.x0&&a.x0-b.x1<2.4*b.H&&Math.abs(a.cy-b.cy)<0.5*b.H)||(a.sx!==undefined&&b.sx===undefined&&b.x0>a.x0&&b.x0-a.x1<2.4*a.H&&Math.abs(a.cy-b.cy)<0.5*a.H)){ a.L=a.L.concat(b.L); a.sx=a.sx??b.sx; a.H=Math.max(a.H,b.H); for(const k of ['x0','y0']) a[k]=Math.min(a[k],b[k]); for(const k of ['x1','y1']) a[k]=Math.max(a[k],b[k]); a.cy=(a.y0+a.y1)/2; T.splice(j,1); } }
    for(const r of T){ for(const g of r.L) gone.add(g.c.id); const hr=r.H; r.col=median(r.L.map(g=>col(g.c))); for(let pass=0;pass<2;pass++) for(const g of V){ if(gone.has(g.c.id)) continue; const inside=g.x0>=r.x0-0.2*hr&&g.x1<=r.x1+0.2*hr, near=g.x0>=r.x0-0.75*hr&&g.x1<=r.x1+1.5*hr&&g.w<=1.1*hr; if(!(inside||near)||g.h>1.5*hr||g.w>2.6*hr) continue; const cy=(g.y0+g.y1)/2; if(cy<r.y0-0.55*hr||cy>r.y1+0.45*hr) continue; if(!inside&&g.w>1.6*g.h&&g.w>0.75*hr) continue; if(Math.abs(col(g.c)-r.col)>45||(!r.L.includes(g)&&g.h>=0.3*hr&&twins(g.c,new Set())>=6)) continue; gone.add(g.c.id); if(g.x1>r.x1) r.x1=g.x1; if(g.x0<r.x0) r.x0=g.x0; } r.vert=vert; found.push(r); }
    if(vert) continue;
    // the line or symbol drawn in front of a legend entry
    for(const r of T){ const hr=r.H; let Z=V.filter(g=>!gone.has(g.c.id)&&g.x1<r.x0&&g.x0>=r.x0-7.5*hr&&Math.abs((g.y0+g.y1)/2-r.cy)<=0.6*hr&&g.h<=(T.some(q=>q!==r&&Math.abs(q.x0-r.x0)<0.45*hr&&Math.abs(q.cy-r.cy)<4*hr)?3.2:2)*hr&&g.w<=6.5*hr&&!(g.x0<0.012*w&&g.h<=0.45*hr&&g.w<hr)); if(!Z.length) continue; Z.sort((p,q)=>q.x1-p.x1); { let e=Z[0].x0, k=1; while(k<Z.length&&e-Z[k].x1<=1.4*hr){ e=Math.min(e,Z[k].x0); k++; } Z=Z.slice(0,k); } /* what stands further left is data */ const z0=Math.min(...Z.map(g=>g.x0)), z1=Math.max(...Z.map(g=>g.x1)); if(r.x0-z1>3.2*hr) continue; const flat=Z.filter(g=>g.h<=0.45*hr); r.S={Z,cx:(z0+z1)/2,w:z1-z0,line:(flat.length&&z1-z0>=1.1*hr&&Z.every(g=>g.h<=0.55*hr||flat.length)&&Math.max(...flat.map(g=>(g.y0+g.y1)/2))-Math.min(...flat.map(g=>(g.y0+g.y1)/2))<=0.2*hr)}; }
    for(const r of T) if(r.S){ const pal=T.some(q=>q!==r&&q.S&&Math.abs(q.S.cx-r.S.cx)<0.6*r.H&&Math.abs(q.cy-r.cy)<4*r.H); if(r.S.line||pal){ for(const g of r.S.Z) gone.add(g.c.id); r.sx=Math.min(...r.S.Z.map(g=>g.x0)); } }
    // a symbol that has melted into a tick mark or the axis: its place is known from the row above or below
    for(const r of T) if(r.sx===undefined){ const q=T.find(q=>q!==r&&q.S&&q.sx!==undefined&&Math.abs(q.x0-r.x0)<0.45*r.H&&Math.abs(q.cy-r.cy)<4*r.H); if(!q) continue; const hh=Math.max(0.9*r.H,q.S.line?0:Math.max(...q.S.Z.map(g=>g.h))/2)+2, hw=Math.max(0.6*r.H,q.S.line?0:q.S.w/2)+2; const e={x0:Math.round(x0+q.S.cx-hw),x1:Math.round(x0+q.S.cx+hw),y0:Math.round(y0+r.cy-hh),y1:Math.round(y0+r.cy+hh)}; let ink=0; for(let y=Math.round(y0+r.cy-0.5*r.H);y<=y0+r.cy+0.5*r.H;y++) for(let x=e.x0;x<=e.x1;x++) if(S.lum[y*S.W+x]<S.pageLum-40||S.chroma[y*S.W+x]>50) ink++; if(ink>0.12*(e.x1-e.x0)*r.H) S.autoExcl.push(e); }
  }
  if(!found.length) return; const M=new Uint8Array(W*H); for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(gone.has(lab[y*w+x])) for(let a=-2;a<=2;a++) for(let b=-2;b<=2;b++){ const X=x+a,Y=y+b; if(X<0||Y<0||X>=w||Y>=h) continue; const l=lab[Y*w+X]; if(!l||gone.has(l)||C[l].n<3) M[(Y+y0)*W+X+x0]=1; }
  for(const r of found) if(r.bl) for(let y=Math.max(0,r.y0-2);y<=Math.min(h-1,r.y1+2);y++) for(let x=Math.max(0,r.x0-1);x<=Math.min(w-1,r.x1+1);x++){ const l=lab[y*w+x]; if(!l||gone.has(l)) M[(y+y0)*W+x+x0]=1; } // pale letters in the middle of a line of text
  S.textOnly=found.filter(r=>!r.vert&&r.H).map(r=>({x0:x0+r.x0,x1:x0+r.x1,y0:y0+r.y0,y1:y0+r.y1,H:r.H}));
  S.autoMask=M; S.textRows=found.map(r=>r.vert?{x0:x0+r.y0,x1:x0+r.y1,y0:y0+h-1-r.x1,y1:y0+h-1-r.x0}:{x0:x0+Math.min(r.x0,r.sx??r.x0),x1:x0+r.x1,y0:y0+r.y0,y1:y0+r.y1});
  // a text box must not reach past its words, a data point may stand right beside them
  for(const e of S.autoExcl){ const In=S.textRows.concat(S.ocrLines||[]).filter(r=>r.x0>=e.x0-2&&r.x1<=e.x1+2&&r.y0>=e.y0-3&&r.y1<=e.y1+3), U=In.length>1?[{x0:Math.min(...In.map(r=>r.x0)),x1:Math.max(...In.map(r=>r.x1)),y0:Math.min(...In.map(r=>r.y0)),y1:Math.max(...In.map(r=>r.y1))}]:[]; for(const r of S.textRows.concat(U)){ const bw=e.x1-e.x0, H1=r.y1-r.y0; if(r.x1-r.x0<0.75*bw||r.x0<e.x0-2||r.x1>e.x1+2||r.y0<e.y0-3||r.y1>e.y1+3||e.y1-e.y0>2.6*H1) continue; if(r.x0-e.x0>0.7*H1) e.x0=r.x0-3; if(e.x1-r.x1>0.7*H1) e.x1=r.x1+3; } } }
function shadeDist(p,c,bg){ const d=[bg[0]-c[0],bg[1]-c[1],bg[2]-c[2]], L=d[0]*d[0]+d[1]*d[1]+d[2]*d[2]; if(!L) return colDist(p,c); const t=Math.max(0,Math.min(0.9,((p[0]-c[0])*d[0]+(p[1]-c[1])*d[1]+(p[2]-c[2])*d[2])/L)); return colDist(p,[c[0]+t*d[0],c[1]+t*d[1],c[2]+t*d[2]]); } // distance to the mixtures of an ink with the paper
function flatInks(M,bg,x0,x1){ // the different inks inside one hue: colours that fill the middle of a stroke, or the darkest line of a thin one
  const {W,rgba}=S, same=(i,k)=>Math.abs(rgba[4*i]-rgba[4*k])<=10&&Math.abs(rgba[4*i+1]-rgba[4*k+1])<=10&&Math.abs(rgba[4*i+2]-rgba[4*k+2])<=10, dk=i=>maxDiff(rgba,4*i,bg), nb=[-1,1,-W,W,-W-1,-W+1,W-1,W+1];
  const make=I=>{ const G=new Map(); for(const i of I){ const j=4*i,q=(rgba[j]>>3)<<10|(rgba[j+1]>>3)<<5|(rgba[j+2]>>3); let v=G.get(q); if(!v) G.set(q,v={n:0,c:[0,0,0],X:new Set()}); v.n++; for(let z=0;z<3;z++) v.c[z]+=rgba[j+z]; v.X.add((i%W/8)|0); }
    const C=[]; for(const b of [...G.values()].map(v=>({n:v.n,X:v.X,c:v.c.map(t=>t/v.n)})).sort((a,b)=>b.n-a.n)){ const q=C.find(q=>colDist(q.c,b.c)<=34); if(q){ q.n+=b.n; b.X.forEach(x=>q.X.add(x)); } else C.push(b); } return C; };
  const F=[],R=[]; for(const i of M){ let k=0; for(let z=0;z<4;z++) if(same(i,i+nb[z])) k++; if(k>=3) F.push(i); else { const d=dk(i); let top=d>=60; for(const z of nb) if(top&&dk(i+z)>d+2) top=false; if(top) R.push(i); } }
  const L=(S.legend||[]).map(e=>e.color), out=[], wide=q=>q.X.size*8>=0.08*(x1-x0); if(F.length>=40) for(const q of make(F)) if((q.n>=0.12*F.length||(q.n>=0.03*F.length&&L.some(c=>colDist(c,q.c)<=30)))&&wide(q)&&!out.some(c=>colDist(c,q.c)<=48||colDist(c,q.c)<=105&&(shadeDist(q.c,c,bg)<=22||shadeDist(c,q.c,bg)<=22)&&!(L.some(e=>colDist(e,c)<=25)&&L.some(e=>colDist(e,q.c)<=25)))) out.push(q.c);
  if(R.length>=60) for(const q of make(R)) if(q.n>=0.15*R.length&&q.n>=40&&wide(q)&&!out.some(c=>colDist(c,q.c)<=(hueGap(hueDeg(c),hueDeg(q.c))<14?90:55)||shadeDist(q.c,c,bg)<=22||shadeDist(c,q.c,bg)<=22)) out.push(q.c);
  return out.slice(0,4); }
function inkClasses(x0,x1,y0,y1,bg,skip,chromaT,mergeT){ // coloured inks grouped by hue, then by shade
  const {W,H,rgba}=S, inkT=chromaT*1.7, NB=72, lab=new Int16Array(W*H).fill(-1), dkOf=i=>255-Math.min(rgba[4*i],rgba[4*i+1],rgba[4*i+2]);
  const hist=new Float64Array(NB), idx=[], hue=[], weak=[]; const gray=Math.max(...bg)-Math.min(...bg)<12, low=Math.min(...bg);
  for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++){ const i=y*W+x; if(S.chroma[i]<chromaT*0.4||skip[i]||inExcl(x,y)) continue;
    if(S.chroma[i]>=chromaT&&dkOf(i)>=inkT){ const h=hueDeg([rgba[4*i],rgba[4*i+1],rgba[4*i+2]]); idx.push(i); hue.push(h); hist[Math.floor(h/5)%NB]+=S.chroma[i]*S.chroma[i]; } else if(maxDiff(rgba,4*i,bg)>=20) weak.push(i); }
  const peaksOf=(hist,minF)=>{ const sm=new Float64Array(NB), kern=[1,2,1]; for(let k=0;k<NB;k++) for(let d=-1;d<=1;d++) sm[k]+=hist[(k+d+NB)%NB]*kern[d+1]; const mx=Math.max(...sm), pk=[];
    for(let k=0;k<NB;k++) if(sm[k]>=sm[(k+NB-1)%NB]&&sm[k]>sm[(k+1)%NB]&&sm[k]>=minF*mx&&sm[k]>0) pk.push({k,h:k*5+2.5,v:sm[k]}); return pk.sort((a,b)=>b.v-a.v); };
  const valley=(a,b)=>{ let d=(b-a+NB)%NB, dir=1; if(d>NB/2){ d=NB-d; dir=-1; } let m=Infinity; for(let t=1;t<d;t++) m=Math.min(m,hist[(a+dir*t+NB)%NB]*4); return d<=1?Infinity:m; };
  const groups=[]; for(const p of peaksOf(hist,0.004)) if(!groups.some(g=>hueGap(g.h,p.h)<mergeT||valley(g.k,p.k)>0.5*p.v)) groups.push(p);
  const mem=groups.map(()=>[]), reach=Math.max(35,mergeT+15);
  const put=(i,h,lim)=>{ let bk=-1,bd=lim; groups.forEach((g,k)=>{ const d=hueGap(h,g.h); if(d<bd){bd=d;bk=k;} }); return bk; };
  for(let n=0;n<idx.length;n++){ const k=put(idx[n],hue[n],reach); if(k>=0) mem[k].push(idx[n]); }
  const mean=a=>{ const m=[0,0,0]; for(const i of a){ m[0]+=rgba[4*i]; m[1]+=rgba[4*i+1]; m[2]+=rgba[4*i+2]; } return m.map(v=>v/Math.max(1,a.length)); }, rgb=i=>[rgba[4*i],rgba[4*i+1],rgba[4*i+2]];
  const cen=[];
  for(const M of mem){ if(M.length<20) continue; const chs=M.map(i=>S.chroma[i]).sort((a,b)=>a-b), cT=0.6*chs[Math.floor(chs.length*0.95)], core=M.filter(i=>S.chroma[i]>=cT); let cs=[mean(core)];
    if(core.length>=40){ const L=core.slice().sort((a,b)=>S.lum[a]-S.lum[b]); let A=rgb(L[Math.floor(L.length*0.1)]),B=rgb(L[Math.floor(L.length*0.9)]),ga=[],gb=[];
      for(let t=0;t<8;t++){ ga=[];gb=[]; for(const i of core){ const p=rgb(i); (colDist(p,A)<=colDist(p,B)?ga:gb).push(i); } A=mean(ga); B=mean(gb); }
      if(colDist(A,B)>75&&tintDist(A,B)>40&&tintDist(B,A)>40&&ga.length>0.15*core.length&&gb.length>0.15*core.length) cs=[A,B]; }
    const fl=flatInks(M,bg,x0,x1), own=fl.length>1; if(own) cs=fl;
    const bk=cs.map(()=>[]); if(own){ const nb=[-1,1,-W,W,-W-1,-W+1,W-1,W+1], got=new Map(); let rest=[]; for(const i of M){ const p=rgb(i); let k=-1; cs.forEach((c,q)=>{ if(colDist(p,c)<=22) k=q; }); if(k>=0) got.set(i,k); else rest.push(i); } // the soft rim of a line goes with the ink beside it
      for(let pass=0;pass<4&&rest.length;pass++){ const add=[], left=[]; for(const i of rest){ const p=rgb(i); let k=-1,bd=1e9; for(const d of nb){ const q=got.get(i+d); if(q===undefined) continue; const e=shadeDist(p,cs[q],bg); if(e<bd){bd=e;k=q;} } if(k>=0&&bd<(pass<2?60:90)) add.push([i,k]); else left.push(i); } for(const [i,k] of add) got.set(i,k); rest=left; if(!add.length) break; }
      for(const i of rest){ const p=rgb(i); let k=0,bd=1e9; cs.forEach((c,q)=>{ const d=shadeDist(p,c,bg); if(d<bd){bd=d;k=q;} }); got.set(i,k); } for(const [i,k] of got) bk[k].push(i); }
    else for(const i of M){ const p=rgb(i); let k=0,bd=1e9; cs.forEach((c,q)=>{ const d=tintDist(p,c); if(d<bd){bd=d;k=q;} }); bk[k].push(i); }
    cs.forEach((c,k)=>{ if(bk[k].length>=20) cen.push({c,px:bk[k]}); }); }
  cen.forEach((c,k)=>{ for(const i of c.px) lab[i]=k; });
  // pale pixels: join the neighbouring ink of the same hue, otherwise they may be a faint curve or light error bars
  let left=weak.map(i=>[i,hueDeg(rgb(i))]);
  for(let pass=0;pass<3&&left.length;pass++){ const add=[], rest=[]; for(const q of left){ const i=q[0]; let k=-1; for(const d of [-1,1,-W,W,-W-1,-W+1,W-1,W+1]){ const v=lab[i+d]; if(v>=0&&v<cen.length&&tintDist(rgb(i),cen[v].c)<42){ k=v; break; } } if(k>=0) add.push([i,k]); else rest.push(q); } for(const [i,k] of add) lab[i]=k; left=rest; if(!add.length) break; }
  const h2=new Float64Array(NB); for(const [i,h] of left) h2[Math.floor(h/5)%NB]+=S.chroma[i];
  const faint=[]; for(const p of peaksOf(h2,0.12)) if(!faint.some(g=>hueGap(g.h,p.h)<25)) faint.push(p);
  for(const f of faint){ const M=left.filter(q=>hueGap(q[1],f.h)<=25).map(q=>q[0]); if(M.length<60) continue; const sub=new Uint8Array(W*H); for(const i of M) sub[i]=1;
    const seen=new Uint8Array(W*H), st=[], keep=[]; for(const i of M){ if(seen[i]) continue; const c=[]; st.push(i); seen[i]=1; while(st.length){ const p=st.pop(); c.push(p); for(const d of [-1,1,-W,W,-W-1,-W+1,W-1,W+1]) if(sub[p+d]&&!seen[p+d]){ seen[p+d]=1; st.push(p+d); } } if(c.length>=4) keep.push(...c); }
    if(keep.length<60) continue; const srt=keep.slice().sort((a,b)=>S.chroma[b]-S.chroma[a]), c=mean(srt.slice(0,Math.max(10,srt.length>>2)));
    const same=cen.findIndex(q=>hueGap(hueDeg(q.c),hueDeg(c))<18); if(same>=0){ for(const i of keep) lab[i]=same; continue; }
    const xs=keep.map(i=>i%W); if(Math.max(...xs.slice(0,60000))-Math.min(...xs.slice(0,60000))<0.15*(x1-x0)) continue;
    for(const i of keep) lab[i]=cen.length; cen.push({c,px:keep,faint:true}); }
  return {lab,cen};
}
function leftover(q,a,A,w){ // dark specks beside the symbols, their bars and the coloured curves: not a curve of its own
  const cv=[]; for(const b of A) if(b!==a) for(const C of b.traced||(b.mixed&&b.mixed.L)||[]){ const m=new Map(); for(const c of C.ch) m.set(c.x,[c.a,c.b]); let l=null; const F=new Array(w).fill(null); for(let x=0;x<w;x++){ if(m.has(x)){ if(l&&x-l.x>1){ const r=m.get(x); for(let z=l.x+1;z<x;z++){ const f=(z-l.x)/(x-l.x); F[z]=[l.r[0]+f*(r[0]-l.r[0]),l.r[1]+f*(r[1]-l.r[1])]; } } F[x]=m.get(x); l={x,r:F[x]}; } } cv.push(F); }
  let n=0; for(const c of q.ch){ const y=(c.a+c.b)/2, e=4; if(a.pts.some(p=>{ const dx=Math.abs(c.x-p.x), W2=(p.bw||a.T.bw)/2+4, H2=(p.bh||a.T.bh)/2+5; return dx<=W2&&(Math.abs(y-p.y)<=H2||p.eUp&&Math.abs(y-p.y+p.eUp)<=5||p.eDown&&Math.abs(y-p.y-p.eDown)<=5); })||cv.some(F=>F[c.x]&&y>=F[c.x][0]-e&&y<=F[c.x][1]+e)) n++; }
  if(S.debug) (S.ci=S.ci||[]).push(['left',a.meta.name,+(n/q.ch.length).toFixed(2)]); return n>=0.62*q.ch.length; }
function ragged(q,a,w){ const P=q.ch.map(c=>({px:c.x,py:(c.a+c.b)/2})), R=[]; let near=0, col=0; for(const p of P) if(a.pts.some(t=>Math.abs(t.x-p.px)<=1.6*a.T.bw)) col++; for(const p of P) if(a.pts.some(t=>Math.abs(t.x-p.px)<=1.1*a.T.bw&&p.py>=t.y-(t.eUp||0)-4&&p.py<=t.y+(t.eDown||0)+4)) near++; let n=0,bad=0; const s=Math.max(1,Math.floor(P.length/60)), r=0.045*w; for(let i=0;i<P.length;i+=s){ const Q=P.filter(t=>Math.abs(t.px-P[i].px)<=r); if(Q.length<8) continue; n++; if(!bend(Q,P[i].px)) bad++; } return {col:+(col/P.length).toFixed(2),near:+(near/P.length).toFixed(2),bad:+(n?bad/n:1).toFixed(2),n,fill:+q.fill.toFixed(2)}; }
function bend(Q,X){ if(Q.length<8) return null; // parabola through the clean curve on both sides, null when it does not fit
  const s=[0,0,0,0,0],t=[0,0,0], u=30; for(const q of Q){ const z=(q.px-X)/u; let k=1; for(let i=0;i<5;i++){ s[i]+=k; if(i<3) t[i]+=k*q.py; k*=z; } }
  const D=(a,b,c,d,e,f,g,h,i)=>a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g), d=D(s[0],s[1],s[2],s[1],s[2],s[3],s[2],s[3],s[4]); if(Math.abs(d)<1e-9) return null;
  const a=D(t[0],s[1],s[2],t[1],s[2],s[3],t[2],s[3],s[4])/d, b=D(s[0],t[0],s[2],s[1],t[1],s[3],s[2],t[2],s[4])/d, c=D(s[0],s[1],t[0],s[1],s[2],t[1],s[2],s[3],t[2])/d, f=x=>{ const z=(x-X)/u; return a+b*z+c*z*z; }; return median(Q.map(q=>Math.abs(q.py-f(q.px))))<=1.2?f:null; }
function tidyCurve(P,A,x0,y0,w){ // error-bar caps and frame ticks that touch the curve are not part of it
  if(P.length<25) return P; let L=P.slice().sort((a,b)=>a.px-b.px);
  for(const a of A){ if(!a.bar||!a.bar.okY||!a.T) continue; const r=Math.max(8,1.7*a.T.bw); for(const p of a.pts){ const X=p.x+x0; const l=L.filter(q=>q.px<X-r&&q.px>X-3*r), g=L.filter(q=>q.px>X+r&&q.px<X+3*r); if(l.length<3||g.length<3) continue;
      const m=v=>[v.reduce((s,q)=>s+q.px,0)/v.length,v.reduce((s,q)=>s+q.py,0)/v.length], [ax,ay]=m(l.slice(-3)),[bx,by]=m(g.slice(0,3)); if(Math.abs(by-ay)>1.5*r) continue; const cv=bend(l.concat(g),X), off=q=>Math.min(Math.abs(q.py-(ay+(by-ay)*(q.px-ax)/(bx-ax))),cv?Math.abs(q.py-cv(q.px)):1e9), I=L.filter(q=>Math.abs(q.px-X)<=r), bad=I.filter(q=>off(q)>3); const caps=[p.y-(p.eUp||0),p.y+(p.eDown||0)]; if(!bad.length||!bad.some(q=>caps.some(c=>Math.abs(c+y0-q.py)<8))) continue; const B=new Set(bad); L=L.filter(q=>!B.has(q)); } }
  for(const s of [1,-1]){ const V=s>0?L:L.slice().reverse(), edge=s>0?x0+w:x0; let k=V.findIndex(q=>Math.abs(q.px-edge)<0.035*w); if(k<12) continue; for(;k<V.length;k++){ const u=V.slice(k-9,k-1), n=u.length, mx=u.reduce((t,q)=>t+q.px,0)/n,my=u.reduce((t,q)=>t+q.py,0)/n; let c=0,d=0; for(const q of u){ c+=(q.px-mx)*(q.py-my); d+=(q.px-mx)**2; } const cv=bend(u.concat(V.slice(Math.max(0,k-16),k-9)),V[k].px); if(Math.abs(V[k].px-V[k-1].px)>0.03*w) continue; if(d&&Math.min(Math.abs(V[k].py-my-c/d*(V[k].px-mx)),cv?Math.abs(V[k].py-cv(V[k].px)):1e9)>3.5){ const cut=new Set(V.slice(k)); L=L.filter(q=>!cut.has(q)); break; } } }
  return L; }
function dropText(bits,w,h){ // rows of letter-like pieces (formulas, handwritten notes) are not curves
  const C=localBlobs(bits,w,h,6).map(b=>({...b,bw:b.x1-b.x0+1,bh:b.y1-b.y0+1})), g=C.filter(c=>c.bh>=9&&c.bh<=0.12*h&&c.bw<=0.14*w&&c.bh>=0.35*c.bw&&c.n<0.75*c.bw*c.bh); if(g.length<3) return 0; g.sort((a,b)=>a.x0-b.x0);
  const par=g.map((_,i)=>i), f=i=>par[i]===i?i:(par[i]=f(par[i]));
  for(let i=0;i<g.length;i++) for(let j=i+1;j<g.length;j++){ const a=g[i],b=g[j],H=Math.max(a.bh,b.bh); if(b.x0-a.x1>1.3*H) continue; const ov=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0); if(ov>0.35*Math.min(a.bh,b.bh)&&H<2.6*Math.min(a.bh,b.bh)) par[f(j)]=f(i); }
  const m=new Map(); g.forEach((c,i)=>{ const r=f(i); if(!m.has(r)) m.set(r,[]); m.get(r).push(c); }); let gone=0;
  for(const L of m.values()){ if(L.length<3) continue; const x0=Math.min(...L.map(c=>c.x0)),x1=Math.max(...L.map(c=>c.x1)),y0=Math.min(...L.map(c=>c.y0)),y1=Math.max(...L.map(c=>c.y1)),H=median(L.map(c=>c.bh)); if(y1-y0>2.6*H||x1-x0<1.6*H) continue;
    // a noisy broken curve is wide for its height; letters fill a steady row
    if(L.filter(c=>c.bh>=0.55*H).length<3) continue;
    for(let y=Math.max(0,y0-Math.round(0.5*H));y<=Math.min(h-1,y1+Math.round(0.4*H));y++) for(let q=Math.max(0,x0-Math.round(0.8*H));q<=Math.min(w-1,x1+Math.round(0.8*H));q++) if(bits[y*w+q]){ bits[y*w+q]=0; gone++; } }
  return gone; }
/* ---------------- legend: the sample drawn beside each entry, its colour and dash pattern, and the name ---------------- */
function textFrames(){ // the frame drawn around a piece of writing is not data
  const {W,rgba}=S, bx=S.box, m=S.t+2, x0=bx.L+m,x1=bx.R-m,y0=bx.T+m,y1=bx.B-m, bg=plotBackground(x0,x1,y0,y1), on=(x,y)=>x>=x0&&x<=x1&&y>=y0&&y<=y1&&maxDiff(rgba,4*(y*W+x),bg)>=40, row=(y,a,b)=>{ let n=0; for(let x=a;x<=b;x++) if(on(x,y)||on(x,y+1)) n++; return n/(b-a+1); }, colm=(x,a,b)=>{ let n=0; for(let y=a;y<=b;y++) if(on(x,y)||on(x+1,y)) n++; return n/(b-a+1); }, add=[];
  for(const r of S.textRows){ const a=Math.round(r.x0),b=Math.round(r.x1),u=Math.round(r.y0),v=Math.round(r.y1),H=v-u+1; if(b-a<1.5*H||add.some(q=>a>=q.x0&&b<=q.x1&&u>=q.y0&&v<=q.y1)) continue;
    const find=(from,dir,far,f)=>{ for(let k=2;k<=far;k++) if(f(from+dir*k)) return from+dir*k; return null; }, L=find(a,-1,3.5*H,x=>colm(x,u,v)>=0.95), R=find(b,1,3.5*H,x=>colm(x,u,v)>=0.95); if(L===null||R===null) continue; const T=find(u,-1,7*H,y=>row(y,a,b)>=0.95), B=find(v,1,7*H,y=>row(y,a,b)>=0.95); if(T===null||B===null) continue;
    const g=Math.round(0.8*H); if(row(T,L+g,R-g)<0.9||row(B,L+g,R-g)<0.9||colm(L,T+g,Math.max(T+g,B-g))<0.9||colm(R,T+g,Math.max(T+g,B-g))<0.9) continue; const w=Math.round(0.6*H)+4, past=[[L-w,T,1],[R+w,T,1],[L-w,B,1],[R+w,B,1],[L,T-w,0],[L,B+w,0],[R,T-w,0],[R,B+w,0]].filter(([x,y,h])=>{ for(let d=-1;d<=1;d++) if(h?on(x,y+d):on(x+d,y)) return true; return false; }).length; if(past>2) continue; // lines that go on are grid lines
    const z=S.legendBox; if(z&&Math.min(z.x1,R)-Math.max(z.x0,L)>0.5*(R-L)&&Math.min(z.y1,B)-Math.max(z.y0,T)>0.5*(B-T)) continue; // the legend has its own treatment
    let ink=0, n=0; const rim=Math.round(0.35*H)+4, R2=S.textRows.map(q=>[q.x0-0.35*H,q.x1+0.35*H,q.y0-0.35*H,q.y1+0.35*H]); for(let y=T+rim;y<=B-rim;y++) for(let x=L+rim;x<=R-rim;x++){ n++; if(maxDiff(rgba,4*(y*W+x),bg)>=14&&!R2.some(q=>x>=q[0]&&x<=q[1]&&y>=q[2]&&y<=q[3])) ink++; } if(ink>0.004*n+12) continue; // curves behind a see-through box, or the samples of a legend
    add.push({x0:L-4,x1:R+5,y0:T-4,y1:B+5}); }
  for(const q of add) if(!S.autoExcl.some(e=>e.x0<=q.x0+4&&e.x1>=q.x1-4&&e.y0<=q.y0+4&&e.y1>=q.y1-4)) S.autoExcl.push(q); }
function legendKeys(){
  S.legend=[]; if(!S.box) return; const {W,H,rgba}=S, bx=S.box, m=S.t+2, x0=bx.L+m,x1=bx.R-m,y0=bx.T+m,y1=bx.B-m; if(x1-x0<60||y1-y0<60) return;
  const bg=plotBackground(x0,x1,y0,y1), dif=(x,y)=>x<x0||x>x1||y<y0||y>y1?0:maxDiff(rgba,4*(y*W+x),bg), on=(x,y)=>dif(x,y)>=55;
  // whole lines of text: pieces found by shape, joined with the lines the text reader saw
  const T=(S.textOnly||[]).filter(r=>r.H>=5).map(r=>({...r})); for(const l of S.ocrLines||[]) if(l.H>=5) T.push({...l,ocr:true});
  for(let go=true;go;){ go=false; for(let i=0;i<T.length&&!go;i++) for(let j=0;j<T.length;j++){ if(i===j) continue; const a=T[i],b=T[j], h=Math.min(a.y1-a.y0,b.y1-b.y0), ov=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0), gx=Math.max(a.x0,b.x0)-Math.min(a.x1,b.x1), Hh=a.ocr&&!b.ocr?b.H:b.ocr&&!a.ocr?a.H:Math.max(a.H,b.H); if(ov<0.55*h||gx>0.75*Hh||Math.max(a.y1,b.y1)-Math.min(a.y0,b.y0)>2.6*Hh) continue; T[i]={x0:Math.min(a.x0,b.x0),x1:Math.max(a.x1,b.x1),y0:Math.min(a.y0,b.y0),y1:Math.max(a.y1,b.y1),H:Hh,ocr:a.ocr&&b.ocr}; T.splice(j,1); go=true; break; } }
  const rowText=(y,b,d,Hk)=>{ // the ink written right of a sample: letters stand close together, and a blank line parts it from the next row
    const ya=Math.max(y0,Math.round(y-0.28*d)), yb=Math.min(y1,Math.round(y+0.28*d)), hit=x=>{ for(let q=ya;q<=yb;q++) if(on(x,q)) return true; return false; }; let x=Math.round(b)+2, a=null; for(;x<=Math.min(x1,b+1.6*d);x++) if(hit(x)){ a=x; break; } if(a===null) return null;
    let e=a, gap=0; for(;x<=x1;x++){ if(hit(x)){ e=x; gap=0; } else if(++gap>0.5*d) break; } if(e-a<0.45*d) return null; const row=q=>{ let n=0; for(let x=a;x<=e;x++) if(on(x,q)) n++; return n; };
    let u=Math.round(y), v=u; while(u>Math.max(y0,y-0.56*d)&&(row(u-1)||u>y-0.2*d)) u--; while(v<Math.min(y1,y+0.56*d)&&(row(v+1)||v<y+0.2*d)) v++; while(u<y&&!row(u)) u++; while(v>y&&!row(v)) v--; return {x0:a,x1:e,y0:u,y1:v,H:Hk||0.52*d,ink:true}; };
  const addRow=r=>{ const cy=(r.y0+r.y1)/2; for(let i=T.length-1;i>=0;i--){ const q=T[i], c=(q.y0+q.y1)/2; if(Math.abs(c-cy)<0.75*r.H&&q.x1>=r.x0-0.5*r.H&&q.x0<=r.x1+0.5*r.H){ if(!q.ocr&&q.H<=1.5*r.H) r.H=q.H; if(q.y1-q.y0<1.7*r.H&&q.x0>r.x0-0.5*r.H) r.x1=Math.max(r.x1,q.x1); T.splice(i,1); } } T.push(r); };
  for(const g of flatSamples(on,x0,x1,y0,y1)){ const near=T.filter(q=>!q.ocr&&q.x0>g[0].b&&q.x0<g[0].b+1.6*g.d&&q.y1>g[0].y-g.d&&q.y0<g[g.length-1].y+g.d), Hk=near.length?median(near.map(q=>q.H)):0, L=g.map(k=>rowText(k.y,Math.max(...g.map(q=>q.b)),g.d,Hk)).filter(r=>r); if(L.length>=2||L.length&&near.length) L.forEach(addRow); }
  if(!T.length) return; const x0T=r=>{ // letters that were missed on the left: a tall piece close by belongs to the word, a flat one does not
    let end=r.x0, x=Math.round(r.x0)-1, run=null, gap=0; const ya=Math.round((r.y0+r.y1)/2-0.75*r.H), yb=Math.round((r.y0+r.y1)/2+0.75*r.H); for(;x>r.x0-9*r.H&&x>x0;x--){ let u=1e9,v=-1; for(let y=ya;y<=yb;y++) if(on(x,y)){ if(y<u)u=y; if(y>v)v=y; } if(v>=0){ if(!run) run={u,v,x1:x}; run.u=Math.min(run.u,u); run.v=Math.max(run.v,v); run.x0=x; { let k=0,o=false; for(let y=u;y<=v;y++){ const z=on(x,y); if(z&&!o) k++; o=z; } run.n=(run.n||0)+1; if(k===2) run.two=(run.two||0)+1; } gap=0; } else { if(run){ if(run.v-run.u+1>=0.5*r.H&&run.x1-run.x0<=1.7*r.H||run.two>=0.7*run.n&&run.x1-run.x0<=1.1*r.H&&run.v-run.u+1>=0.2*r.H) end=run.x0; else if(run.x1-run.x0>0.8*r.H) break; run=null; } gap++; if(end-x>0.95*r.H||gap>0.6*r.H) break; } } r.x0=end; }; T.forEach(x0T);
  { // names of one legend start at the same place: a sample that was read as a letter is taken off
    const real=T.filter(r=>!r.ocr), Hr=median(real.map(r=>r.H)); for(const r of T) if(r.ocr&&real.length>=2&&r.H>1.35*Hr) r.H=Hr; const fix=[];
    for(const r of T){ let best=null; const cy=(r.y0+r.y1)/2; for(const q of T){ if(q===r||Math.abs(q.H-r.H)>0.5*Math.max(q.H,r.H)||!(r.x0<q.x0-0.6*r.H&&r.x1>q.x0+0.8*r.H)||Math.abs((q.y0+q.y1)/2-cy)>14*r.H) continue; const v=T.filter(z=>z!==r&&Math.abs(z.x0-q.x0)<=0.3*q.H).length; if(best&&v<=best.v) continue; let n=0; for(let x=Math.round(q.x0)-2;x>r.x0;x--){ let o=false; for(let y=Math.round(cy-0.45*r.H);y<=cy+0.45*r.H&&!o;y++) o=on(x,y); if(o) break; n++; } if(n>=0.2*r.H) best={v,x:q.x0}; } if(best) fix.push([r,best.x]); } for(const [r,x] of fix) r.x0=x; }
  const inText=(x,y,r)=>T.some(t=>t!==r&&x>=t.x0-1&&x<=t.x1+1&&y>=t.y0-1&&y<=t.y1+1);
  const height=(x,y)=>{ let a=y,b=y; while(a>y0&&on(x,a-1)) a--; while(b<y1&&on(x,b+1)) b++; return [a,b]; };
  // a flat line, broken or not, that starts and ends beside the text
  const probe=r=>{ r.cy=(r.y0+r.y1)/2; r.k={}; for(const side of [-1,1]){ const xa=Math.round(side<0?r.x0-10*r.H:r.x1+0.12*r.H), xb=Math.round(side<0?r.x0-0.12*r.H:r.x1+10*r.H); let best=null;
      for(let y=Math.round(r.cy-0.62*r.H);y<=r.cy+0.62*r.H;y++){ const R=[]; let s=-1; for(let x=xa;x<=xb+1;x++){ const o=x<=xb&&on(x,y)&&!inText(x,y,r); if(o&&s<0) s=x; if(!o&&s>=0){ R.push([s,x-1]); s=-1; } } if(!R.length) continue;
        const Q=side<0?R.slice().reverse():R, C=[Q[0]]; for(let k=1;k<Q.length;k++){ const p=C[C.length-1], g=side<0?p[0]-Q[k][1]:Q[k][0]-p[1]; if(g>1.25*r.H) break; C.push(Q[k]); } C.sort((a,b)=>a[0]-b[0]); const a=C[0][0], b=C[C.length-1][1], gapT=side<0?r.x0-b:a-r.x1; if(b-a<0.9*r.H||b-a>9.2*r.H||gapT>3.4*r.H||(side<0?a<=xa+1&&a>x0+1:b>=xb-1&&b<x1-1)) continue;
        const hs=[]; let n=0; for(const c of C) for(let x=c[0];x<=c[1];x++){ const [u,v]=height(x,y); hs.push(v-u+1); n++; } const t=hs.slice().sort((p,q)=>p-q)[Math.floor(0.35*(hs.length-1))]; if(t>(b-a>=2.6*t?0.85:0.5)*r.H) continue;
        const up=y-Math.round(0.9*t+1.5), dn=y+Math.round(0.9*t+1.5); let flat=0, sym=0; for(const c of C){ const L=c[1]-c[0]+1, e=Math.ceil(t); let m=0, side2=0; for(let x=c[0]-e;x<=c[1]+e;x++) if(on(x,up)||on(x,dn)){ m++; if(x<c[0]+0.2*L||x>c[1]-0.2*L) side2++; } if(m<=0.12*L) flat+=L; else if(L>=1.3*r.H&&side2<=0.08*L){ flat+=L; sym+=m; } } // a slanted line that only crosses this row has ink above and below
        if(flat<0.6*n) continue; const v=flat; if(!best||v>best.v+0.5||(Math.abs(v-best.v)<=0.5&&Math.abs(y-r.cy)<Math.abs(best.y-r.cy))) best={v,y,a,b,C,t,hs,side,gapT,sym}; }
      if(best){ const same=[]; for(let y=best.y-Math.ceil(best.t);y<=best.y+Math.ceil(best.t);y++){ let n=0; for(const c of best.C) for(let x=c[0];x<=c[1];x++) if(on(x,y)) n++; if(n>=0.6*best.v) same.push(y); } if(same.length) best.y=same[same.length>>1]; r.k[side]=best; } } }; T.forEach(probe);
  for(const r of T) if(r.k[1]&&T.some(q=>q!==r&&q.k[-1]&&Math.abs(q.k[-1].a-r.k[1].a)<4&&Math.abs(q.k[-1].b-r.k[1].b)<4&&Math.abs(q.k[-1].y-r.k[1].y)<4)) r.k[1]=null;
  // samples of one legend stand below each other
  const used=new Set(), G=[], sets=[]; for(const side of [-1,1]){ const K=T.filter(r=>r.k[side]); for(const r of K){ const o=r.k[side], g=K.filter(q=>Math.abs(q.k[side].a-o.a)<=0.45*r.H+2&&Math.abs(q.k[side].b-o.b)<=1.3*r.H&&Math.abs(q.H-r.H)<=0.6*Math.max(q.H,r.H)&&(q===r||Math.abs(q.cy-r.cy)>0.7*r.H)); if(g.length>=2) sets.push({side,g}); } }
  sets.sort((a,b)=>b.g.length-a.g.length||a.side-b.side); for(const {side,g} of sets){ const f=g.filter(q=>!used.has(q)); if(f.length<2) continue; f.forEach(q=>{ used.add(q); q.key=q.k[side]; }); f.sort((a,b)=>a.cy-b.cy); G.push(f); }
  const thin=r=>{ const k=r.key; return k.b-k.a>=1.2*r.H&&k.b-k.a<=8*r.H&&k.gapT<=2.4*r.H; }; const alone=(r,k)=>{ // nothing goes on beyond the ends of a single sample
    for(const [x,s] of [[k.a,-1],[k.b,1]]) for(let d=2;d<=Math.max(4,0.5*r.H);d++) for(let z=-Math.ceil(0.35*d)-1;z<=Math.ceil(0.35*d)+1;z++) if(on(x+s*d,k.y+z)&&!inText(x+s*d,k.y+z,null)) return false; return true; };
  for(const r of T) if(!used.has(r)) for(const side of [-1,1]){ r.key=r.k[side]; if(r.key&&thin(r)&&alone(r,r.key)&&!T.some(q=>q!==r&&Math.abs(q.cy-r.cy)<0.5*r.H)){ G.push([r]); used.add(r); break; } r.key=null; }
  for(const g of G){ const k0=g[0].key; if(!k0||k0.side>0) continue; const A=median(g.map(r=>r.key.a)), B=Math.max(...g.map(r=>r.key.b)), Hm=median(g.map(r=>r.H)), L=B-A, t=k0.t, tx=median(g.map(r=>r.x0)); for(let more=true;more;){ more=false; const ys=g.map(r=>r.key.y).sort((a,b)=>a-b), ds=ys.slice(1).map((v,i)=>v-ys[i]), step=ds.length?Math.max(1.5*Hm,Math.min(...ds)):2.1*Hm;
      const good=y=>{ if(y<y0||y>y1||ys.some(v=>Math.abs(v-y)<1.35*Hm)) return 0; let n=0,f=null,l=0,o=0; const e=Math.round(t+2); for(let x=Math.round(A);x<=B;x++){ if(on(x,y)){ n++; if(f===null) f=x; l=x; } if(on(x,y-e)||on(x,y+e)) o++; } return n>=0.3*L&&f<=A+0.12*L+2&&l>=B-0.4*L&&o<=0.3*L&&!on(Math.round(A)-3,y)&&!on(Math.round(A)-5,y)?n:0; };
      let best=null; for(let y=Math.round(ys[0]-2.3*step);y<=ys[ys.length-1]+2.3*step;y++){ const n=good(y); if(!n) continue; let e=y; while(good(e+1)) e++; if(e-y+1<=2*t+3){ const c=(y+e)/2, r=rowText(c,B,2*Hm,Hm); if(r&&Math.abs(r.x0-tx)<=0.9*Hm){ const v=Math.min(...ys.map(q=>Math.abs(q-c))); if(!best||v<best.v) best={v,r,c}; } } y=e; }
      if(best){ const r=best.r, old=[]; for(let i=T.length-1;i>=0;i--){ const q=T[i]; if(!used.has(q)&&q.x0>=A-3&&q.x1<=B+3&&Math.abs((q.y0+q.y1)/2-best.c)<0.8*Hm) T.splice(i,1); } for(const q of T) if(!used.has(q)&&Math.abs((q.y0+q.y1)/2-best.c)<0.75*Hm&&q.x1>=r.x0-0.5*Hm&&q.x0<=r.x1+0.5*Hm){ if(q.x0>=r.x0-2) r.x1=Math.max(r.x1,q.x1); old.push(q); } r.cy=(r.y0+r.y1)/2; r.k={}; T.push(r); probe(r); const k=r.k[-1]; if(k&&Math.abs(k.a-A)<=0.15*L+2){ used.add(r); r.key=k; g.push(r); more=true; old.forEach(q=>{ used.add(q); q.gone=true; }); } else T.splice(T.indexOf(r),1); } }
    g.sort((a,b)=>a.cy-b.cy); if(g.length>=2||L>=1.6*Hm) for(let more=true,n=0;more&&n<8;n++){ more=false; const S1=T.filter(r=>!r.gone&&Math.abs(r.x0-tx)<=0.8*Hm&&r.cy>g[0].cy-9*Hm&&r.cy<g[g.length-1].cy+9*Hm).concat(g.filter(r=>!T.includes(r))).map(r=>r.cy).sort((a,b)=>a-b), ds=S1.slice(1).map((v,i)=>v-S1[i]).filter(v=>v>1.1*Hm), step=ds.length?Math.min(...ds):0; if(!step||step>4*Hm) break;
      const want=[S1[0]-step,S1[S1.length-1]+step]; S1.slice(1).forEach((v,i)=>{ const k=Math.round((v-S1[i])/step); for(let j=1;j<k;j++) want.push(S1[i]+(v-S1[i])*j/k); });
      for(const c of want){ if(c<y0+0.4*Hm||c>y1-0.4*Hm) continue; const r=rowText(c,B,2*Hm,Hm); if(!r||Math.abs(r.x0-tx)>0.5*Hm||r.x1-r.x0<1.2*Hm||Math.abs((r.y0+r.y1)/2-c)>0.45*Hm||r.y1-r.y0>1.9*Hm) continue; let n=0,cut=false; for(let y=Math.round(c-0.75*Hm);y<=c+0.75*Hm;y++){ for(let x=Math.round(A);x<=B;x++) if(on(x,y)) n++; if(on(Math.round(A)-3,y)||on(Math.round(B)+3,y)) cut=true; } if(cut||n<0.12*Hm*Hm) continue;
        for(let i=T.length-1;i>=0;i--){ const q=T[i]; if(!used.has(q)&&Math.abs((q.y0+q.y1)/2-c)<0.75*Hm&&q.x1>=A&&q.x0<=r.x1+0.5*Hm){ if(q.x0>=r.x0-2) r.x1=Math.max(r.x1,q.x1); T.splice(i,1); } } r.cy=(r.y0+r.y1)/2; r.k={}; r.key=null; T.push(r); more=true; break; } } } for(let i=T.length-1;i>=0;i--) if(T[i].gone) T.splice(i,1);
  { const symAt=(r)=>{ const cy=(r.y0+r.y1)/2, H1=r.H, xa=Math.max(x0,Math.round(r.x0-5.6*H1)), xb=Math.round(r.x0-0.2*H1), ya=Math.max(y0,Math.round(cy-1.9*H1)), yb=Math.min(y1,Math.round(cy+1.9*H1)), w=xb-xa+1,h=yb-ya+1; if(w<5||h<5) return null; const b=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(on(x+xa,y+ya)) b[y*w+x]=1;
      const C=localBlobs(b,w,h,6).map(c=>({x0:c.x0+xa,x1:c.x1+xa,y0:c.y0+ya,y1:c.y1+ya})).filter(c=>Math.abs((c.y0+c.y1)/2-cy)<=0.4*H1); C.sort((a,b)=>b.x1-a.x1); const c=C[0]; if(!c||c.x0<=xa+1&&xa>x0+1||c.y0<=ya||c.y1>=yb) return null; const bw=c.x1-c.x0+1,bh=c.y1-c.y0+1; if(bw<0.28*H1||bw>2.6*H1||bh<0.28*H1||bh>3.6*H1||bw>3*bh) return null; if(C.length>1&&C[1].x1>c.x0-0.5*H1) return null; return {...c,cx:(c.x0+c.x1)/2,dy:Math.abs((c.y0+c.y1)/2-cy),gap:r.x0-c.x1}; };
    const Z=T.filter(r=>!used.has(r)&&r.x1-r.x0>=1.2*r.H).map(r=>({r,s:symAt(r)})).filter(q=>q.s), near=(a,b)=>Math.abs(a.r.x0-b.r.x0)<=0.35*a.r.H&&Math.abs(a.s.cx-b.s.cx)<=0.35*a.r.H&&Math.abs(a.r.H-b.r.H)<=0.5*Math.max(a.r.H,b.r.H)&&Math.abs(a.r.cy-b.r.cy)<=9*a.r.H;
    for(const q of Z){ if(used.has(q.r)) continue; const g=Z.filter(p=>!used.has(p.r)&&(p===q||near(q,p))); if(g.length<2&&!(q.s.dy<=0.24*q.r.H&&q.s.gap>=0.3*q.r.H&&q.s.gap<=3.7*q.r.H&&!T.some(p=>p!==q.r&&Math.abs(p.cy-q.r.cy)<0.5*p.H&&Math.abs(p.x0-q.r.x1)<3*p.H))) continue; const f=g.map(p=>p.r).sort((a,b)=>a.cy-b.cy); f.A=Math.min(...g.map(p=>p.s.x0)); f.B=Math.max(...g.map(p=>p.s.x1)); f.forEach(r=>{ used.add(r); r.key=null; }); G.push(f); } }
  if(S.debug) S.lk=T.map(r=>[Math.round(r.x0),Math.round(r.x1),Math.round(r.y0),Math.round(r.y1),r.H,r.ocr?1:0,...[-1,1].map(q=>r.k[q]&&[r.k[q].a,r.k[q].b,r.k[q].y,r.k[q].t])]);
  const fills=[]; S.fillMask=null; { // legend samples that are plain filled boxes, one below the other, with a name on the right
    const w=x1-x0+1,h=y1-y0+1, seen=new Uint8Array(w*h), B=[]; for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const k=y*w+x; if(seen[k]) continue; const i=(y+y0)*W+x+x0; if(dif(x+x0,y+y0)<14||maxDiff(rgba,4*(i+1),[rgba[4*i],rgba[4*i+1],rgba[4*i+2]])>6) continue;
      const c=[rgba[4*i],rgba[4*i+1],rgba[4*i+2]], q=[k]; seen[k]=1; let a=x,b=x,u=y,v=y; for(let t=0;t<q.length;t++){ const X=q[t]%w,Y=(q[t]/w)|0; if(X<a)a=X; if(X>b)b=X; if(Y<u)u=Y; if(Y>v)v=Y; for(const [e,f] of [[1,0],[-1,0],[0,1],[0,-1]]){ const X2=X+e,Y2=Y+f; if(X2<0||Y2<0||X2>=w||Y2>=h) continue; const j=Y2*w+X2; if(seen[j]||maxDiff(rgba,4*((Y2+y0)*W+X2+x0),c)>10) continue; seen[j]=1; q.push(j); } }
      const bw=b-a+1,bh=v-u+1; if(bh<7||bw<1.25*bh||bw>7*bh||bw>0.16*w||bh>0.09*h||q.length<0.96*bw*bh) continue; let n=0,t=0; for(let X=a-5;X<=b+5;X++) for(const Y of [u-5,v+5]){ t++; if(dif(X+x0,Y+y0)<14) n++; } for(let Y=u-5;Y<=v+5;Y++) for(const X of [a-5,b+5]){ t++; if(dif(X+x0,Y+y0)<14) n++; } if(n<0.8*t) continue; B.push({a:a+x0,b:b+x0,u:u+y0,v:v+y0,y:(u+v)/2+y0,h:bh,c}); }
    B.sort((p,q)=>p.y-q.y); const done=new Set(); for(const k of B){ if(done.has(k)) continue; const g=B.filter(q=>!done.has(q)&&Math.abs(q.a-k.a)<=3&&Math.abs(q.b-k.b)<=3&&Math.abs(q.h-k.h)<=4); const d=g.length>1?Math.min(...g.slice(1).map((q,i)=>q.y-g[i].y)):1.5*k.h; if(d<1.05*k.h) continue;
      const R=g.map(q=>{ const t=T.find(t=>t.x0>=q.b-2&&t.x0<=q.b+2.5*q.h+6&&Math.abs((t.y0+t.y1)/2-q.y)<=0.5*Math.max(q.h,t.H)); return t?{x0:t.x0,x1:t.x1,y0:t.y0,y1:t.y1,H:t.H}:g.length>1?rowText(q.y,q.b,Math.min(d,2.2*q.h),0):null; }); if(R.filter(q=>q).length<(g.length>1?2:1)) continue;
      g.forEach((q,i)=>{ done.add(q); if(R[i]) fills.push({x0:R[i].x0,x1:R[i].x1,y0:R[i].y0,y1:R[i].y1,H:R[i].H,a:q.a,b:q.b,y:q.y,u:q.u,v:q.v,color:q.c,line:false,symbol:false,fill:true,style:null}); else fills.push({a:q.a,b:q.b,y:q.y,u:q.u,v:q.v,skip:true}); }); }
    if(fills.length){ const F=S.fillMask=new Uint8Array(W*H), M=S.autoMask||(S.autoMask=new Uint8Array(W*H)); for(const q of fills){ const t=3; for(let y=q.u-t;y<=q.v+t;y++) for(let x=q.a-t;x<=q.b+t;x++) if(x>=0&&y>=0&&x<W&&y<H) M[y*W+x]=F[y*W+x]=1; if(!q.skip) S.autoExcl.push({x0:q.x0-2,x1:q.x1+2,y0:q.y0-2,y1:q.y1+2,fillText:true}); } } }
  const filled=fills.filter(q=>!q.skip), isFill=r=>filled.some(q=>Math.abs((r.y0+r.y1)/2-q.y)<0.6*q.H&&r.x0<q.x1&&r.x1>q.x0); for(let i=G.length-1;i>=0;i--){ const g=G[i]; if(g.every(isFill)) G.splice(i,1); }
  if(!G.length) { S.legend=filled; if(filled.length) log(`✓ Legend with ${filled.length} filled ${filled.length===1?'sample':'samples'} read and taken out of the data`,'ok'); return; }
  const M=S.autoMask||(S.autoMask=new Uint8Array(W*H)), out=filled.slice(); const lab=new Uint8Array(W*H);
  const wipe=(A,B,ya,yb,strip,more)=>{ // pieces that lie completely inside the sample's place; of a longer piece only the flat strip
    ya=Math.max(y0,Math.round(ya)); yb=Math.min(y1,Math.round(yb)); A=Math.max(x0,Math.round(A)); B=Math.min(x1,Math.round(B)); const px=[]; for(let y=ya;y<=yb;y++) for(let x=A;x<=B;x++){ const i=y*W+x; if(lab[i]||dif(x,y)<22) continue; const q=[i]; lab[i]=1; let ok=true; for(let k=0;k<q.length;k++){ const X=q[k]%W,Y=(q[k]/W)|0; for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const u=X+a,v=Y+b,j=v*W+u; if(lab[j]||dif(u,v)<22) continue; if(u<A||u>B||v<ya-more||v>yb+more){ if(dif(u,v)>=55) ok=false; continue; } lab[j]=1; q.push(j); } } px.push({q,ok}); }
    for(const p of px) for(const i of p.q){ if(p.ok) M[i]=1; else if(strip){ const x=i%W,y=(i/W)|0; if(x>=strip.a-1&&x<=strip.b+1&&Math.abs(y-strip.y)<=strip.t/2+1.5) M[i]=1; } lab[i]=0; } };
  for(const g of G){ if(g.A===undefined) continue; const cx=(g.A+g.B)/2, Hm=median(g.map(r=>r.H)), tx=median(g.map(r=>r.x0)); for(let more=true;more;){ more=false; const ys=g.map(r=>r.cy).sort((a,b)=>a-b), ds=ys.slice(1).map((v,i)=>v-ys[i]), step=ds.length?Math.max(1.3*Hm,Math.min(...ds)):2.1*Hm, xa=Math.max(x0,Math.round(cx-2.2*Hm)), xb=Math.min(x1,Math.round(cx+2.2*Hm)), ya=Math.max(y0,Math.round(ys[0]-2.4*step)), yb=Math.min(y1,Math.round(ys[ys.length-1]+2.4*step)), w=xb-xa+1,h=yb-ya+1; if(w<5||h<5) break; const b=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(on(x+xa,y+ya)) b[y*w+x]=1;
      let best=null; for(const c of localBlobs(b,w,h,6)){ const X=(c.x0+c.x1)/2+xa,Y=(c.y0+c.y1)/2+ya,bw=c.x1-c.x0+1,bh=c.y1-c.y0+1; if(Math.abs(X-cx)>0.2*Hm+1||c.x0<1||c.x1>w-2||bw<0.28*Hm||bw>2.6*Hm||bh<0.28*Hm||bh>3.6*Hm||ys.some(v=>Math.abs(v-Y)<1.1*Hm)) continue; const r=rowText(Y,X+bw/2,2*Hm,Hm); if(!r||Math.abs(r.x0-tx)>0.7*Hm||Math.abs((r.y0+r.y1)/2-Y)>0.6*Hm) continue; const v=Math.min(...ys.map(q=>Math.abs(q-Y))); if(!best||v<best.v) best={v,r,a:X-bw/2,b:X+bw/2}; }
      if(best){ const r=best.r; r.cy=(r.y0+r.y1)/2; r.k={}; r.key=null; for(let i=T.length-1;i>=0;i--){ const q=T[i]; if(!used.has(q)&&Math.abs((q.y0+q.y1)/2-r.cy)<0.75*Hm&&q.x1>=best.a&&q.x0<=r.x1+0.5*Hm){ if(q.x0>=r.x0-2) r.x1=Math.max(r.x1,q.x1); T.splice(i,1); } } T.push(r); used.add(r); g.push(r); g.A=Math.min(g.A,best.a); g.B=Math.max(g.B,best.b); more=true; } } g.sort((a,b)=>a.cy-b.cy); }
  for(const g of G){ if(g.A===undefined) continue; const cx=(g.A+g.B)/2, Hm=median(g.map(r=>r.H)), tx=median(g.map(r=>r.x0)); for(let more=true;more;){ more=false; const lo=Math.min(...g.map(r=>r.cy)),hi=Math.max(...g.map(r=>r.cy));
      for(const r of T){ if(used.has(r)&&!(g.includes(r)&&!r.key)||r.key||r.cy<lo-4*Hm||r.cy>hi+4*Hm||Math.abs(r.x0-tx)>0.6*Hm) continue; let best=null; for(let y=Math.round(r.cy-0.45*Hm);y<=r.cy+0.45*Hm;y++){ if(!on(Math.round(cx),y)&&!on(Math.round(cx)+3,y)&&!on(Math.round(cx)-3,y)) continue; let b=Math.round(cx),gap=0,n=0; for(let x=b;x<r.x0-0.12*Hm&&gap<=0.9*Hm;x++){ if(on(x,y)){ b=x; gap=0; n++; } else gap++; } const D=b-cx; if(D<0.85*Hm||D>4.8*Hm||r.x0-b<0.15*Hm||n<0.45*D) continue;
          const hs=[]; for(let x=Math.round(cx);x<=b;x++) if(on(x,y)){ const [u,v]=height(x,y); hs.push(v-u+1); } const t=hs.slice().sort((p,q)=>p-q)[Math.floor(0.3*(hs.length-1))]; if(t>0.6*Hm||hs.filter(v=>Math.abs(v-t)<=1.6).length<0.45*hs.length||hs.slice(-5).filter(v=>v<=t+2).length<Math.min(3,hs.length)) continue; let m=0; for(let x=Math.round(cx-D);x<cx;x++) if(on(x,y)) m++; if(m<0.45*D) continue; if(!best||n>best.n) best={n,a:Math.round(cx-D),b,y,t,hs}; }
        if(!best) continue; const C=[]; let s=-1; for(let x=best.a;x<=best.b+1;x++){ const o=x<=best.b&&on(x,best.y); if(o&&s<0) s=x; if(!o&&s>=0){ C.push([s,x-1]); s=-1; } } r.key={a:best.a,b:best.b,y:best.y,C,t:best.t,hs:best.hs,side:-1,gapT:r.x0-best.b,sym:0}; used.add(r); if(!g.includes(r)) g.push(r); g.wide=[Math.min(best.a,g.wide?g.wide[0]:1e9),Math.max(best.b,g.wide?g.wide[1]:0)]; more=true; } } if(g.wide){ g.A=Math.min(g.A,g.wide[0]); g.B=Math.max(g.B,g.wide[1]); } g.sort((a,b)=>a.cy-b.cy); }
  // samples with and without symbols in one column are one legend
  for(let i=0;i<G.length;i++) for(let j=G.length-1;j>i;j--){ const g=G[i],q=G[j], sd=f=>f.A===undefined?f[0].key.side:-1; if(sd(g)>0||sd(q)>0) continue; const tx=f=>median(f.map(r=>r.x0)), ys=g.concat(q).map(r=>r.cy).sort((a,b)=>a-b), Hm=median(g.concat(q).map(r=>r.H)); if(Math.abs(tx(g)-tx(q))>0.8*Hm||ys.slice(1).some((v,k)=>v-ys[k]>4.5*Hm)) continue; const lo=f=>f.A??Math.min(...f.map(r=>r.key.a)), hi=f=>f.B??Math.max(...f.map(r=>r.key.b)); const A=Math.min(lo(g),lo(q)), B=Math.max(hi(g),hi(q)); g.push(...q.filter(r=>!g.includes(r))); g.sort((a,b)=>a.cy-b.cy); g.A=A; g.B=B; G.splice(j,1); }
  const late=(r,K,A,B,Hm)=>{ // the sample of this row is crossed by a curve: what is left of its flat pieces still shows the line
    const t=median(K.map(q=>q.t)); let best=null; for(let y=Math.round(r.cy-0.5*Hm);y<=r.cy+0.5*Hm;y++){ const R=[]; let s=-1; for(let x=Math.round(A)-1;x<=B+2;x++){ const o=x<=B+1&&on(x,y)&&!inText(x,y,null); if(o&&s<0) s=x; if(!o&&s>=0){ R.push([s,x-1]); s=-1; } } const hs=[], C=R.filter(c=>{ const q=[]; for(let x=c[0];x<=c[1];x++){ const [u,v]=height(x,y); q.push(v-u+1); } const ok=Math.abs(median(q)-t)<=1.7; if(ok) hs.push(...q); return ok; }), n=C.reduce((a,c)=>a+c[1]-c[0]+1,0); if(C.length<2||C.length<3&&n<0.4*(B-A)||C[0][0]>A+0.3*(B-A)||C[C.length-1][1]<B-0.4*(B-A)) continue; if(!best||n>best.n) best={n,a:A,b:B,y,C,t,hs,side:-1,gapT:r.x0-B,sym:0}; } return best; };
  for(const g of G){ const side=g.A===undefined?g[0].key.side:-1, A=Math.floor(g.A??Math.min(...g.map(r=>r.key.a))), B=Math.ceil(g.B??Math.max(...g.map(r=>r.key.b))), Hm=median(g.map(r=>r.H)), tx=median(g.map(r=>side<0?r.x0:r.x1)), ys=g.map(r=>r.cy).sort((a,b)=>a-b), d=ys.slice(1).map((v,i)=>v-ys[i]).filter(v=>v>0.8*Hm), step=d.length?Math.min(...d):2.4*Hm;
    const rows=g.slice(), tol=g.length>=2?0.8:0.35; for(let more=true;more;){ more=false; const lo=Math.min(...rows.map(r=>r.cy)),hi=Math.max(...rows.map(r=>r.cy)); for(const r of T) if(!rows.includes(r)&&Math.abs((side<0?r.x0:r.x1)-tx)<=tol*Hm&&r.cy>lo-1.7*step&&r.cy<hi+1.7*step&&Math.abs(r.H-Hm)<=0.6*Math.max(r.H,Hm)){ rows.push(r); more=true; } }
    const inkAt=r=>{ let n=0; const hh=Math.min(0.75*Hm+2,0.5*step); for(let y=Math.round(r.cy-hh);y<=r.cy+hh;y++) for(let x=A-1;x<=B+1;x++) if(on(x,y)) n++; return n; }, Q0=rows.filter(r=>!(g.includes(r)&&r.key)&&r.y1-r.y0<=1.9*Hm); // data below a legend are no further entry
    for(let i=rows.length-1;i>=0;i--){ const r=rows[i], own=g.includes(r)&&r.key; if(!own&&r.y1-r.y0>1.9*Hm&&Q0.length>=2&&inkAt(r)>2.2*Math.max(...Q0.map(inkAt))||rows.some((q,j)=>j!==i&&Math.abs(q.cy-r.cy)<0.6*Hm&&(g.includes(q)&&q.key?!own||j<i:!own&&j<i))) rows.splice(i,1); }
    rows.sort((a,b)=>a.cy-b.cy); for(const r of rows){ const hh=Math.min(0.75*Hm+2,0.5*step), K0=g.filter(q=>q.key).map(q=>q.key), k=g.includes(r)&&r.key?r.key:side<0&&K0.length>=2?late(r,K0,A,B,Hm):null, yc=k?k.y:r.cy; // colour, dash pattern and symbol of the sample
      const P=[]; for(let y=Math.round(yc-hh);y<=yc+hh;y++) for(let x=A-1;x<=B+1;x++){ const e=dif(x,y); if(e>=55&&!inText(x,y,null)) P.push([e,x,y]); } if(P.length<4) continue; P.sort((a,b)=>b[0]-a[0]); const c=[0,0,0], n=Math.max(3,Math.floor(0.4*P.length)); for(let i=0;i<n;i++){ const j=4*(P[i][2]*W+P[i][1]); for(let z=0;z<3;z++) c[z]+=rgba[j+z]/n; }
      const e={x0:r.x0,x1:r.x1,y0:r.y0,y1:r.y1,H:r.H,a:A,b:B,y:yc,color:c,line:!!k,symbol:false,style:null};
      if(k){ const L=k.C.map(q=>q[1]-q[0]+1), gp=k.C.slice(1).map((q,i)=>q[0]-k.C[i][1]-1), t=k.t; e.t=t; const tall=k.hs.filter(v=>v>=1.8*t+1.5&&v>=0.3*Hm).length; e.symbol=k.sym>0&&tall>=Math.max(3,0.05*(B-A)); if(k.b-k.a<1.1*Hm&&L.length===1) { e.line=false; e.symbol=true; }
        const G2=gp.filter(v=>v>=2), body=L.slice(1,-1); e.style=!G2.length||e.symbol&&G2.length<3?'solid':Math.max(...L)<=1.9*t+1.5?'dotted':Math.min(...(body.length?body:L))<=1.9*t+1.5&&Math.max(...L)>=2*Math.min(...(body.length?body:L))?'dashdot':'dashed'; }
      else { e.symbol=true; const q=P.filter(p=>p[0]>=0.8*P[0][0]), a=Math.min(...q.map(p=>p[1])), b=Math.max(...q.map(p=>p[1])), u=Math.min(...q.map(p=>p[2])), v=Math.max(...q.map(p=>p[2])); e.patch=b-a+1>=1.3*(v-u+1)&&q.length>=0.9*(b-a+1)*(v-u+1); }
      wipe(A-3,B+3,yc-hh,yc+hh,k?{a:k.a,b:k.b,y:k.y,t:k.t}:null,Math.min(0.45*step,1.2*Hm)); out.push(e); } }
  S.legend=out; if(out.length) log(`✓ Legend with ${out.length} ${out.length===1?'entry':'entries'} read and taken out of the data`,'ok'); }
function flatSamples(on,x0,x1,y0,y1){ // short level strokes, broken or not, one below the other in one column: samples of a legend
  const w=x1-x0+1,h=y1-y0+1,b=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(on(x+x0,y+y0)) b[y*w+x]=1; const all=localBlobs(b,w,h,3); if(all.length>5000) return [];
  const C=all.map(c=>({a:c.x0+x0,b:c.x1+x0,u:c.y0+y0,v:c.y1+y0,w:c.x1-c.x0+1,h:c.y1-c.y0+1,n:c.n})).sort((p,q)=>p.a-q.a), F=C.filter(c=>c.h<=0.026*w+2&&c.n>=0.68*c.w*c.h&&c.w>=0.6*c.h&&c.w<=0.2*w), used=new Set(), K=[];
  F.forEach((c,i)=>{ if(used.has(c)) return; const g=[c]; let e=c; for(;;){ let q=null; for(let j=F.indexOf(e)+1;j<F.length&&F[j].a-e.b<=5*c.h+3;j++){ const z=F[j]; if(!used.has(z)&&z.a>e.b&&Math.abs(z.u+z.v-c.u-c.v)<=1.6&&Math.abs(z.h-c.h)<=1.5){ q=z; break; } } if(!q) break; g.push(q); e=q; } if(g.length===1?c.w<2.4*c.h:e.b-c.a<5*c.h) return; g.forEach(q=>used.add(q)); K.push({a:c.a,b:e.b,y:(c.u+c.v)/2,t:c.h,g}); });
  const free=k=>{ const L=k.b-k.a; for(const c of C) if(!k.g.includes(c)&&c.b>=k.a-0.2*L&&c.a<k.a&&c.u<k.y+0.1*L&&c.v>k.y-0.1*L&&c.a>x0+2) return false; for(const c of C) if(!k.g.includes(c)&&c.a<=k.b&&c.b>=k.a&&c.u<=k.y+k.t+2&&c.v>=k.y-k.t-2) return false; return true; };
  if(S.debug) S.fs=K.map(k=>[k.a,k.b,k.y,k.t,k.g.length,free(k)?1:0].join('/')); const Z=K.filter(k=>k.b-k.a>=0.016*w&&k.b-k.a<=0.19*w&&free(k)), out=[], done=new Set(); for(const k of Z){ if(done.has(k)) continue; const L=k.b-k.a, g=Z.filter(q=>!done.has(q)&&Math.abs(q.a-k.a)<=2.5+0.02*L&&Math.abs(q.b-k.b)<=0.4*L).sort((p,q)=>p.y-q.y); if(g.length<2) continue; let run=[g[0]]; const put=()=>{ if(run.length>=2){ const d=Math.min(...run.slice(1).map((q,i)=>q.y-run[i].y)), B=Math.max(...run.map(q=>q.b)), blank=run.slice(1).every((q,i)=>{ for(let y=Math.ceil(run[i].y+0.2*d);y<=q.y-0.2*d;y++){ let o=false; for(let x=Math.round(B)+2;x<=B+1.6*d&&!o;x++) o=on(x,y); if(!o) return true; } return false; }); /* the two bars of an equals sign have figures beside them, not lines of text */ if(d>=0.2*L&&d>=6&&blank){ run.d=d; run.forEach(q=>done.add(q)); out.push(run); } } }; for(let i=1;i<g.length;i++){ if(g[i].y-run[run.length-1].y<=3*L) run.push(g[i]); else { put(); run=[g[i]]; } } put(); }
  return out; }
function unfade(){ // a see-through legend box pales the curves behind it: bring their ink back and leave out only the legend's own ink
  const L=(S.autoExcl||[])[0]; if(!L||!S.legendBox) return; const {W,H,rgba}=S, bx=S.box, m=S.t+1, x0=Math.max(bx.L+m,L.x0),x1=Math.min(bx.R-m,L.x1),y0=Math.max(bx.T+m,L.y0),y1=Math.min(bx.B-m,L.y1), w=x1-x0+1,h=y1-y0+1; if(w<20||h<14) return;
  const bg=plotBackground(bx.L+m,bx.R-m,bx.T+m,bx.B-m), d=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++) d[y*w+x]=Math.min(255,maxDiff(rgba,4*((y+y0)*W+x+x0),bg));
  const strong=new Uint8Array(w*h); for(let i=0;i<w*h;i++) if(d[i]>=88) strong[i]=1; let own=dilate1(dilate1(strong,w,h),w,h); if(S.scale>1.25) own=dilate1(own,w,h);
  // the outline of the box
  const E=[L.x0+5-x0,L.x1-5-x0],F=[L.y0+4-y0,L.y1-4-y0]; for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const edge=Math.min(x+x0-bx.L,bx.R-x-x0,y+y0-bx.T,bx.B-y-y0)<=TL()+4; if(edge||x<=E[0]+3&&x>=E[0]-6||x>=E[1]-3&&x<=E[1]+6||y<=F[0]+3&&y>=F[0]-5||y>=F[1]-3&&y<=F[1]+5){ const j=4*((y+y0)*W+x+x0); if(Math.max(rgba[j],rgba[j+1],rgba[j+2])-Math.min(rgba[j],rgba[j+1],rgba[j+2])<9) own[y*w+x]=1; } }
  const f=[]; for(let i=0;i<w*h;i++) if(!own[i]&&d[i]>=14) f.push(d[i]); if(f.length<40) return; f.sort((a,b)=>a-b); const DF=f[Math.floor(0.93*f.length)]; if(DF<25||DF>87) return; /* paler than that is only the noise of the picture file */
  const g=[]; for(let y=bx.T+m;y<=bx.B-m;y+=2) for(let x=bx.L+m;x<=bx.R-m;x+=2){ if(x>=x0&&x<=x1&&y>=y0&&y<=y1) continue; const v=maxDiff(rgba,4*(y*W+x),bg); if(v>=70) g.push(v); } if(g.length<20) return; g.sort((a,b)=>a-b); let k=Math.max(1.3,Math.min(9,g[Math.floor(0.85*g.length)]/DF));
  { const inks=(S.legend||[]).map(e=>e.color), bins=new Map(); for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const i=y*w+x; if(own[i]||d[i]<0.45*DF) continue; const j=4*((y+y0)*W+x+x0); let ok=true; for(const q of [-4,4,-4*W,4*W]) if(Math.max(Math.abs(rgba[j]-rgba[j+q]),Math.abs(rgba[j+1]-rgba[j+q+1]),Math.abs(rgba[j+2]-rgba[j+q+2]))>4){ ok=false; break; } if(!ok) continue; const key=(rgba[j]>>2)<<12|(rgba[j+1]>>2)<<6|(rgba[j+2]>>2); let v=bins.get(key); if(!v) bins.set(key,v=[0,0,0,0]); v[0]++; for(let z=0;z<3;z++) v[z+1]+=rgba[j+z]; }
    const F=[...bins.values()].map(v=>({n:v[0],c:[v[1]/v[0],v[2]/v[0],v[3]/v[0]]})).filter(v=>v.n>=4); if(inks.length&&F.length){ const cost=k=>{ let s=0,n=0; for(const f of F){ const c=f.c.map((v,z)=>Math.max(0,Math.min(255,bg[z]-k*(bg[z]-v)))); s+=f.n*Math.min(70,...inks.map(q=>colDist(q,c))); n+=f.n; } return s/n; }; let b=[1e9,k]; for(let t=1.4;t<=10;t+=0.2){ const v=cost(t)-(Math.abs(t-5)<0.11?3:0); if(v<b[0]) b=[v,t]; } if(b[0]<40) k=b[1]; } }
  const ink=new Uint8Array(w*h); for(let i=0;i<w*h;i++) if(!own[i]&&d[i]>=0.3*DF) ink[i]=1; const seen=new Uint8Array(w*h), keep=new Uint8Array(w*h), cs=[]; let big=0; for(let i0=0;i0<w*h;i0++) if(ink[i0]&&!seen[i0]){ const q=[i0]; seen[i0]=1; let X0=1e9,X1=-1,Y0=1e9,Y1=-1,mx=0; for(let t=0;t<q.length;t++){ const i=q[t],x=i%w,y=(i/w)|0; if(x<X0)X0=x; if(x>X1)X1=x; if(y<Y0)Y0=y; if(y>Y1)Y1=y; if(d[i]>mx) mx=d[i]; for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const u=x+a,v=y+b,j=v*w+u; if(u>=0&&v>=0&&u<w&&v<h&&ink[j]&&!seen[j]){ seen[j]=1; q.push(j); } } } if(X1-X0<=2&&(X1<=7||X0>=w-8)||Y1-Y0<=2&&(Y1<=7||Y0>=h-8)){ for(const i of q) own[i]=1; continue; } if(q.length>=5&&mx>=0.6*DF){ for(const i of q) keep[i]=1; if(Math.max(X1-X0,Y1-Y0)>=8){ big+=q.length; if(S.debug) cs.push([X0,X1,Y0,Y1,q.length,mx]); } } }
  if(S.debug) S.unf={w,h,DF,k:+k.toFixed(2),big,c:cs}; if(big<40) return; const M=S.autoMask||(S.autoMask=new Uint8Array(W*H)); S.faded=[];
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=y*w+x, n=(y+y0)*W+x+x0, j=4*n; if(own[i]){ M[n]=1; continue; } S.faded.push([n,rgba[j],rgba[j+1],rgba[j+2]]); for(let z=0;z<3;z++) rgba[j+z]=keep[i]?Math.max(0,Math.min(255,Math.round(bg[z]-k*(bg[z]-rgba[j+z])))):Math.round(bg[z]); const r=rgba[j],q=rgba[j+1],b=rgba[j+2]; S.lum[n]=(0.299*r+0.587*q+0.114*b)|0; S.chroma[n]=Math.max(r,q,b)-Math.min(r,q,b); }
  S.autoExcl.splice(S.autoExcl.indexOf(L),1); S.legendBox=null; log('✓ Curves behind the see-through legend are read as well','ok'); }
function refade(){ if(!S.faded||!S.rgba) return; for(const [n,r,g,b] of S.faded){ const j=4*n; S.rgba[j]=r; S.rgba[j+1]=g; S.rgba[j+2]=b; S.lum[n]=(0.299*r+0.587*g+0.114*b)|0; S.chroma[n]=Math.max(r,g,b)-Math.min(r,g,b); } S.faded=null; }
const flatSym=ws=>ws.flatMap(v=>v.symbols&&v.symbols.length?v.symbols.map(q=>({t:q.text,c:q.confidence??v.confidence})):[{t:v.text,c:v.confidence}]);
async function legendNames(){ // the printed name of each entry; raised figures go to the number reader, the rest to the text reader
  if(!(S.legend||[]).length||typeof Tesseract==='undefined') return; const wk=await getWorker(); await wk.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:''});
  for(const e of S.legend.slice(0,14)){ const p=0.3*e.H, s=Math.max(2,Math.min(6,Math.round(40/e.H))), cr=crop(e.x0-p,e.y0-p,e.x1+p,e.y1+p,s); if(!cr) continue; const up=[];
    const R=inkRect(e.x0-2,e.y0-3,e.x1+2,e.y1+3); if(R){ const {comps,lab}=ccRect(R), mx=Math.max(0,...comps.map(c=>c.h)), tall=comps.filter(c=>c.h>=0.62*mx&&c.w<=2.2*c.h); if(tall.length>=2){ const base=median(tall.map(c=>c.y1)), H0=median(tall.filter(c=>c.y1>=base-0.2*mx).map(c=>c.h))||mx, x1st=Math.min(...tall.map(c=>c.x0));
        const C=comps.filter(c=>c.y1<base-0.28*H0&&c.y0<base-0.62*H0&&c.h>=0.36*H0&&c.h<=0.9*H0&&c.w<=0.8*H0&&c.x0>x1st); const sh=median(C.map(c=>c.h)), sb=median(C.map(c=>c.y1));
        for(const c of C){ const q=classifyGlyph(glyphFeat(R,lab,c,sh,sb-sh+1,sb)); if(!q) break; let k=0; q.forEach((v,i)=>{ if(v>q[k]) k=i; }); if(!/\d/.test(GLYPH_CLASSES[k])||q[k]<0.55) continue; let t=GLYPH_CLASSES[k]; const m=comps.find(d=>d.h<=0.4*sh&&d.w>=1.25*d.h&&d.w<=1.2*sh&&d.y0>c.y0&&d.y1<c.y1&&c.x0-d.x1>=0&&c.x0-d.x1<0.6*sh); const z=[c]; if(m){ t='-'+t; z.push(m); } up.push({t,x0:Math.min(...z.map(d=>d.x0))+R.x0,x1:c.x1+R.x0}); const g=cr.c.getContext('2d'); g.fillStyle='#fff'; for(const d of z) g.fillRect(cr.pad+(d.x0+R.x0-cr.x0-0.7)*s,cr.pad+(d.y0+R.y0-cr.y0-0.7)*s,(d.w+1.4)*s,(d.h+1.4)*s); } } }
    up.sort((a,b)=>a.x0-b.x0); const r=await wk.recognize(cr.c,{},{blocks:true,text:true}), ws=flatWords(r.data); if(!ws.length) continue; const n=ws.reduce((t,v)=>t+v.text.length,0); let cf=ws.reduce((t,v)=>t+v.confidence*v.text.length,0)/Math.max(1,n); const X=v=>cr.x0+(v-cr.pad)/s; let t='', raised=false; const flush=x=>{ while(up.length&&up[0].x0<x){ t=t.trimEnd()+(raised?'':'^')+up.shift().t; raised=true; } };
    for(const v of ws){ const Y=v.symbols&&v.symbols.length?v.symbols:[{text:v.text,bbox:v.bbox}]; const big=Y.map(q=>q.bbox.y1-q.bbox.y0).sort((a,b)=>b-a)[0], base=median(Y.filter(q=>q.bbox.y1-q.bbox.y0>=0.7*big).map(q=>q.bbox.y1)); let low=false; Y.forEach((q,i)=>{ const had=up.length; flush(X((q.bbox.x0+q.bbox.x1)/2)); if(i===0&&t) { if(!(had!==up.length&&/^[=<>,.)\]]/.test(q.text))) t+=' '; } const dn=i>0&&/[0-9A-Za-z]/.test(q.text)&&!/[gjpqyQ]/.test(q.text)&&q.bbox.y1-q.bbox.y0<=0.85*big&&q.bbox.y1>base+0.13*big; if(dn&&!low) t+='_'; low=dn; t+=q.text; raised=false; }); } flush(1e9);
    { const f0=flatSym(ws); if(f0.length>=3&&/^[uUpyj1l\[|{fµμHM]$/.test(f0[0].t)&&/^[=—–-]$/.test(f0[1].t)&&R){ const {comps}=ccRect(R), Z=comps.filter(c=>c.h>=0.4*Math.max(...comps.map(d=>d.h))).sort((a,b)=>a.x0-b.x0), base=median(Z.slice(1).map(c=>c.y1)), Hm=median(Z.slice(1).map(c=>c.h)); if(Z.length>=3&&Z[0].y1>base+0.14*Hm&&Z[0].y0>base-0.92*Hm){ t='μ'+t.trim().slice(f0[0].t.length).replace(/^\s*[—–-]/,'='); const q=f0.slice(1), m=q.reduce((v,z)=>v+z.t.length,0); cf=Math.max(cf,q.reduce((v,z)=>v+z.c*z.t.length,0)/Math.max(1,m)); } } }
    t=t.replace(/^[Q0O][%°*?]\s*\^?2?\s*(?=[=—–-])/,'Q^2').replace(/^[0O]\^2/,'Q^2').replace(/^Q\^2\s*[—–-]\s*(?=\d)/,'Q^2=');
    t=t.replace(/[|~`“”‘’"]/g,'').replace(/\s+/g,' ').replace(/\s*([=<>])\s*/g,'$1').replace(/^[\s\-–—_.:^]+|[\s_\-–—:^/\\,]+$/g,'').replace(/([A-Z])[Il](?=\d)/g,'$11').replace(/ [+*]$/,'').replace(/^([xkqyz]) (?=0\.\d)/,'$1=').trim(); e.raw=t; if(/^[A-Za-zμ]\w?(\^2)?=\d+(\.\d+)?( ?(GeV|MeV|TeV|fm|nb|pb|cm|mm|K|T|V)(\^\d)?)?$/.test(t)) cf+=22; e.cf=Math.round(cf); if(cf>=62&&(t.match(/[A-Za-z0-9]/g)||[]).length>=2&&t.length<=48&&!/[?%*]/.test(t)) e.name=t; }
  { // plain words read with a lower confidence (bold serif "u-quark", 40) are taken when the other names of the legend are sure
    const L=S.legend.slice(0,14); if(L.filter(e=>e.name&&e.cf>=80).length>=2) for(const e of L){ const t=e.raw||'', lt=t.replace(/[^A-Za-z]/g,''); if(e.name||!(e.cf>=35)||!/^[A-Za-z]+(?:[- ][A-Za-z]+)*$/.test(t)) continue; if(lt.length>=4&&/[aeiouy]/i.test(lt)&&!/(.)\1\1/.test(lt)) e.name=t; } } }
function keyDist(e,c,dark){ const ch=Math.max(...e.color)-Math.min(...e.color); if(dark) return ch<45&&Math.max(...e.color)<175?0.2*Math.max(...e.color):999; if(ch<25) return 999; const g=hueGap(hueDeg(e.color),hueDeg(c)); return g>24?999:Math.min(colDist(e.color,c),tintDist(e.color,c)+12)+g; }
function nameSeries(out){ // give each series the name printed next to its sample
  const L=S.legend||[]; if(!L.length) return; const kind=s=>s.kind==='line'?'line':s.kind==='band'?'band':'sym', used=new Set();
  const tl=median(L.filter(e=>e.line&&!e.symbol&&e.t).map(e=>e.t)); // an error-bar sample (bar and dot) is taken for a dotted line, but it is much thicker than the lines
  const cand=[]; for(const s of out) if(s.sample){ const j=L.indexOf(s.sample); if(j>=0){ used.add(j); if(!s.meta.user) s.meta.name=s.sample.name; } } out.forEach((s,i)=>L.forEach((e,j)=>{ if(!e.name||s.sample||used.has(j)) return; const d=keyDist(e,s.color,s.dark); if(d>95) return; const k=kind(s); let v=d; if(k==='line'){ if(!e.line&&!e.fill) return; if(e.symbol) v+=30; if(s.style&&e.style&&s.style!==e.style) v+=s.style==='solid'||e.style==='solid'?60:25; } else if(k==='sym'){ if(e.fill) return; if(!e.symbol){ if(!(e.line&&e.style&&e.style!=='solid'&&tl&&e.t>=1.6*tl)) return; v+=25; } if(e.line&&s.kind!=='line+markers') v+=20; } else if(e.symbol&&!e.line&&k==='band') v+=5; if(e.fill&&k!=='band') v+=40; cand.push({i,j,v}); })); cand.sort((a,b)=>a.v-b.v);
  const got=new Set(); for(const c of cand){ if(got.has(c.i)||used.has(c.j)) continue; got.add(c.i); used.add(c.j); const s=out[c.i]; if(!s.meta.user) s.meta.name=L[c.j].name; } }

/* ---------------- curves: solid, dashed, dotted or dash-dotted, one colour may hold several ---------------- */
function penWidth(bits,w,h){ // the shorter of the two runs through each ink pixel
  const hr=new Uint16Array(w*h), st=new Uint32Array(64); let ink=0;
  for(let y=0;y<h;y++) for(let x=0;x<w;){ if(!bits[y*w+x]){ x++; continue; } let q=x; while(q<w&&bits[y*w+q]) q++; for(let k=x;k<q;k++) hr[y*w+k]=q-x; x=q; }
  for(let x=0;x<w;x++) for(let y=0;y<h;){ if(!bits[y*w+x]){ y++; continue; } let q=y; while(q<h&&bits[q*w+x]) q++; for(let k=y;k<q;k++){ st[Math.min(63,q-y,hr[k*w+x])]++; ink++; } y=q; }
  let c=0; for(let k=1;k<64;k++){ c+=st[k]; if(c>=0.4*ink) return k; } return 63; }
function tracePath(bits,cover,w,h,pen){ // follows one curve from left to right: keeps its direction through gaps, crossings and places covered by other ink
  const cols=Array.from({length:w},()=>[]); let N=0;
  for(let x=0;x<w;x++){ let s=-1; for(let y=0;y<=h;y++){ const on=y<h&&bits[y*w+x]; if(on&&s<0) s=y; if(!on&&s>=0){ cols[x].push({x,a:s,b:y-1,n:y-s,T:null}); N++; s=-1; } } }
  if(N<8||N>40000) return null;
  const Lr=Math.max(9,2.5*pen), G1=Math.max(24,0.05*w,6*pen), G2=Math.max(G1,0.32*w), K=3;
  const cov=(x0,y0,x1,y1)=>{ const L=Math.max(Math.abs(x1-x0),Math.abs(y1-y0)), n=Math.min(40,Math.ceil(L)); let c=0,t=0; for(let k=1;k<n;k++){ const x=Math.round(x0+(x1-x0)*k/n), y=Math.round(y0+(y1-y0)*k/n); t++; for(let z=-1;z<=1;z++){ const Y=y+z; if(Y<0||Y>=h||cover[Y*w+x]){ c++; break; } } } return t?c/t:0; };
  let best=null;
  for(let x=0;x<w;x++) for(const q of cols[x]){ const mid=(q.a+q.b)/2; let T=[{v:1,y:mid,m:null,p:null,x}], joined=false; const low=()=>T.length<K?-1e9:T[T.length-1].v;
    const put=c=>{ // the best few ways to arrive here, with different directions
      for(let i=0;i<T.length;i++){ const o=T[i]; const same=c.m!==null&&o.m!==null?Math.abs(Math.atan(o.m)-Math.atan(c.m))<0.12&&Math.abs(o.y-c.y)<0.5*pen+1:o.m===c.m; if(same){ if(c.v>o.v){ T.splice(i,1); break; } return; } }
      let i=T.length; while(i>0&&T[i-1].v<c.v) i--; T.splice(i,0,c); if(T.length>K) T.length=K; };
    for(let d=1;d<=G2&&x-d>=0;d++){ if(d>G1&&joined) break;
      for(const p of cols[x-d]) for(const t of p.T){ const m=t.m===null?0:t.m, E=pen*Math.sqrt(1+m*m)+Math.abs(m), yp=t.y+m*d; if(t.v+1+0.35*12<low()) continue;
        let y=mid; if(q.n>1.3*E+1.5){ const hp=E/2-0.5; y=Math.max(q.a+hp,Math.min(q.b-hp,yp)); }
        const ov=Math.min(p.b,q.b)-Math.max(p.a,q.a); let v, bend=false;
        if(d===1&&ov>=-1){ v=t.v+1+0.35*Math.min(Math.abs(y-t.y),12)-0.12*Math.min(Math.abs(y-yp),14)-0.35*Math.min(8,Math.max(0,Math.abs(y-yp)-1.3-0.6*Math.abs(m))); joined=true; }
        else { const gy=Math.max(0,q.a-p.b-1,p.a-q.b-1), g=Math.hypot(d-1,gy); if(g>G2) continue; let turn=0; const far=Math.hypot(d,y-t.y);
          if(t.m===null){ if(Math.abs(y-t.y)>3*d+2) continue; } else { turn=Math.max(0,Math.abs(Math.atan2(y-t.y,d)-Math.atan(m))-Math.atan2(1.4+0.3*pen,far)); if(turn>(g<=5*pen?0.85:g<=G1?0.5:0.4)) continue; }
          if(t.v+1-0.06*g-6*turn<low()) continue; const f=g>3?cov(t.x,t.y,x,y):0; if((1-f)*g>G1) continue; v=t.v+1-g*(0.3*(1-f)+0.06*f)-6*turn; bend=turn>0.12; }
        if(v<=low()) continue; let A=t.A||t, M=t.M||t; if(Math.abs(x-M.x)+Math.abs(y-M.y)>=Lr){ A=M; M=null; }
        const c={v,y,x,p:t,q,A,M}; if(!M) c.M=c; if(bend){ c.A=c.M=c; c.m=t.m; } else { const dx=x-A.x; c.m=dx>=3?(y-A.y)/dx:t.m; } put(c); } } // a jump aside does not set a new direction
    for(const t of T) t.q=q; q.T=T; if(!best||T[0].v>best.v) best=T[0]; }
  if(!best) return null; const ch=[]; for(let t=best;t;t=t.p) ch.push({x:t.x,y:t.y,a:t.q.a,b:t.q.b,n:t.q.n}); ch.reverse(); return ch.length<6?null:{ch,v:best.v}; }
function refineCurve(P,cover,w,h,maxPts,dep){ // centre line, thickness and dash pattern of a followed path
  const c=P.ch, N=c.length, on=(x,y)=>y<0||y>=h||cover[y*w+x]; let u=0; c.forEach((q,i)=>{ if(i) u+=Math.hypot(q.x-c[i-1].x,q.y-c[i-1].y); q.u=u; }); const U=u; if(U<8) return null;
  const slope=()=>c.forEach((q,i)=>{ let i0=i,i1=i; while(i0>0&&q.u-c[i0].u<9) i0--; while(i1<N-1&&c[i1].u-q.u<9) i1++; const dx=c[i1].x-c[i0].x; q.m=dx?(c[i1].y-c[i0].y)/dx:0; }); slope();
  for(const q of c){ let d=0; const r=Math.max(3,q.n>40?20:q.n); for(let y=Math.max(q.a,Math.round(q.y-r));y<=Math.min(q.b,Math.round(q.y+r));y++) if(dep[y*w+q.x]>d) d=dep[y*w+q.x]; q.d=d; } c.forEach((q,i)=>{ let d=q.d; for(let k=i-1;k>=0&&c[k+1].x-c[k].x===1&&q.u-c[k].u<=5&&i-k<6;k--) d=Math.max(d,c[k].d); for(let k=i+1;k<N&&c[k].x-c[k-1].x===1&&c[k].u-q.u<=5&&k-i<6;k++) d=Math.max(d,c[k].d); q.t=Math.max(1,2*d-0.8); });
  const free=c.filter(q=>!on(q.x,q.a-1)&&!on(q.x,q.b+1)), th=(free.length>=8?free:c).map(q=>q.t).sort((a,b)=>a-b), t4=th[Math.floor(0.25*(th.length-1))], sl0=th.filter(v=>v<=1.5*t4+1.2), wideF=1-sl0.length/th.length, t85=sl0[Math.floor(0.85*(sl0.length-1))]; let lw=sl0[sl0.length>>1];
  // pieces and gaps along the path
  const seg=[], gap=[]; let s=0, hid=0, ink=0; for(let i=1;i<=N;i++){ const a=c[i-1],b=c[i], brk=i===N||b.x-a.x>1||Math.min(a.b,b.b)-Math.max(a.a,b.a)<-1; if(!brk) continue; const by=(x,y,d)=>{ const z=k=>x+d*k>=0&&x+d*k<w&&on(x+d*k,y); return (z(1)||z(2))&&(z(4)||z(5)); }, e0=by(c[s].x,Math.round(c[s].y),-1), e1=by(a.x,Math.round(a.y),1); /* other ink at the end of a piece, more than its own pale rim */  const L=a.u-c[s].u+Math.sqrt(1+a.m*a.m); ink+=L; seg.push({L,cut:e0||e1||s===0||i===N,x0:c[s].x,x1:a.x,u0:c[s].u,u1:a.u,i0:s,i1:i-1});
    if(i<N){ const n=Math.max(2,Math.ceil(b.u-a.u)); let k=0,t=0; for(let j=1;j<n;j++){ const X=Math.round(a.x+(b.x-a.x)*j/n),Y=Math.round(a.y+(b.y-a.y)*j/n); t++; if(on(X,Y)||on(X,Y-1)||on(X,Y+1)) k++; } const g=Math.max(0,b.u-a.u-Math.sqrt(1+a.m*a.m)), f=t?k/t:0; hid+=f*g; gap.push({g,f,x0:a.x,x1:b.x}); } s=i; }
  let dots=null; { const D=seg.filter(q=>!q.cut); if(D.length>=7&&median(D.map(q=>q.L))<=2.1*t85+1.5&&gap.length>=6){ const d=[],dx=[]; for(let i=1;i<seg.length;i++) if(!seg[i].cut&&!seg[i-1].cut&&gap[i-1]&&gap[i-1].f<0.4){ d.push((seg[i].u0+seg[i].u1-seg[i-1].u0-seg[i-1].u1)/2); dx.push((seg[i].x0+seg[i].x1-seg[i-1].x0-seg[i-1].x1)/2); }
      if(d.length>=5){ const p=median(d), q=median(dx), off=d.map(v=>Math.abs(v-p)/p).sort((a,b)=>a-b), ox=dx.map(v=>Math.abs(v-q)/Math.max(1,q)).sort((a,b)=>a-b), at=v=>Math.floor(0.7*(v.length-1)); dots={n:d.length+1,p,cv:off[at(off)],cx:ox[at(ox)],size:t85}; if(median(D.map(q=>q.L))<=1.9*t85+1.5) lw=t85; } } }
  for(const q of c){ const E=lw*Math.sqrt(1+q.m*q.m)+0.9*Math.abs(q.m), t=on(q.x,q.a-1)||on(q.x,q.a-2), b=on(q.x,q.b+1)||on(q.x,q.b+2); q.w=1; q.z=q.y;
    if(q.n>1.35*E+1.5) q.w=wideF<0.5?0.02:0.2; else if(q.n<0.82*E-0.4){ if(t&&!b){ q.z=q.b-(E-1)/2; q.w=0.6; } else if(b&&!t){ q.z=q.a+(E-1)/2; q.w=0.6; } else if(t&&b) q.w=0.03; else q.w=0.35; } else if((t||b)&&q.n<0.95*E) q.w=0.6; }
  // a dot counts with its middle, tilted along the curve; the slanted ends of a dash hardly count
  const dashed=dashStyle(seg,gap,lw).style!=='solid', broken=gap.filter(q=>q.f<0.5&&q.g>1.5).length>=4&&dashed;
  { const D=seg.map(g=>{ let n=0,X=0,Y=0,mx=0,ok=!g.cut||g.i0===0||g.i1===N-1; for(let i=g.i0;i<=g.i1;i++){ const q=c[i]; n+=q.n; X+=q.n*q.x; Y+=q.n*(q.a+q.b)/2; if(q.n>mx) mx=q.n; if(q.w<0.1) ok=false; } return {g,x:X/n,y:Y/n,n,mx,dot:g.L<=2.2*lw+1.5&&g.i1-g.i0+1<=2.2*lw+1.5,ok:ok&&mx<=1.7*lw+1.5&&n>=0.45*lw*lw}; });
    if(dots&&D.filter(d=>d.dot).length>=0.8*D.length) D.forEach((d,k)=>{ if(d.dot&&!d.ok&&d.mx<=1.7*lw+1.5&&d.n>=0.62*median(D.slice(Math.max(0,k-6),k+7).map(q=>q.n))) d.ok=true; }); // a dot as big as the ones around it is whole, even with other ink beside it
    D.forEach((d,k)=>{ const {g}=d; if(d.dot&&d.ok){ let a=k,b=k; const far=8*lw+6, by=(j,t)=>D[j].ok&&D[j].dot&&(t<0?g.u0-D[j].g.u1:D[j].g.u0-g.u1)<(Math.abs(j-k)>1?1.6:1)*far; for(let j=k-1;j>=0&&j>=k-3;j--) if(by(j,-1)){ a=j; if(k-j>1) break; } for(let j=k+1;j<D.length&&j<=k+3;j++) if(by(j,1)){ b=j; if(j-k>1) break; } if(a===b||D[b].x-D[a].x<2) return; const m=(D[b].y-D[a].y)/(D[b].x-D[a].x); for(let i=g.i0;i<=g.i1;i++){ const q=c[i]; q.z=d.y+m*(q.x-d.x); q.w=1; } }
      else if(!d.dot){ let full=0; for(let i=g.i0;i<=g.i1;i++) if(c[i].w>=0.9) full++; if(full>=4){ for(let i=g.i0;i<=g.i1;i++) if(c[i].w===0.35) c[i].w=0.06; }
        else if(broken&&g.L<=7*lw+2&&d.n>=0.5*g.L*lw&&d.mx<=1.45*lw*Math.hypot(1,c[(g.i0+g.i1)>>1].m)+3){ // a short dash on a steep part: its middle is on the curve, its columns are not
          const nb=j=>{ const q=D[j]; return q&&q.n>=0.45*lw*lw&&(j<k?g.u0-q.g.u1:q.g.u0-g.u1)<8*lw+6?q:null; }, p=nb(k-1), q=nb(k+1); let m; if(p&&q&&q.x-p.x>=2) m=(q.y-p.y)/(q.x-p.x); else { let xx=0,xy=0,yy=0; for(let i=g.i0;i<=g.i1;i++){ const t=c[i],a=t.x-d.x,b=(t.a+t.b)/2-d.y; xx+=t.n*(a*a+1/12); xy+=t.n*a*b; yy+=t.n*(b*b+t.n*t.n/12); } m=Math.tan(0.5*Math.atan2(2*xy,xx-yy)); }
          if(isFinite(m)&&Math.abs(m)<30) for(let i=g.i0;i<=g.i1;i++){ const t=c[i]; t.z=d.y+m*(t.x-d.x); t.w=0.5; } } } }); }
  // local parabola through the clean columns, in steps along the curve
  const per=median(gap.filter(q=>q.f<0.5&&q.g>1.5).map(q=>q.g))||0, sl=median(seg.filter(q=>!q.cut).map(q=>q.L))||0, H0=Math.max(7,2.2*lw,per>1.5?Math.min(0.035*w+8,(dashed?1.5:0.9)*(per+Math.min(sl,6*lw))):0,dots&&sl<=2.2*lw+1.5?Math.min(0.045*w+8,2.3*(per+sl)):0); let i0=0;
  const at=(v,hw)=>{ while(i0>0&&c[i0].u>v-hw) i0--; while(i0<N-1&&c[i0].u<v-hw) i0++; const Q=[]; for(let i=i0;i<N&&c[i].u<=v+hw;i++) Q.push(c[i]); if(Q.length<6) return null; const L=Q.some(q=>q.u<=v+0.01&&q.w>0.1),R=Q.some(q=>q.u>=v-0.01&&q.w>0.1); if(!(L&&R)&&v>c[0].u+1&&v<U-1) return null;
    let r=null; for(let it=0;it<4;it++){ const S0=new Float64Array(5),X=[0,0,0],Y=[0,0,0]; let tw=0; for(const q of Q){ const z=(q.u-v)/hw; let k=q.w*(1-Math.min(1,Math.abs(z)*0.98)**3)**3; if(r){ const e=Math.abs(q.z-r.y-r.y1*z-r.y2*z*z)/Math.sqrt(1+q.m*q.m); k/=1+(e/0.9)**2; } tw+=k; let p=k; for(let j=0;j<5;j++){ S0[j]+=p; if(j<3){ X[j]+=p*q.x; Y[j]+=p*q.z; } p*=z; } }
      if(tw<0.6) return null; const [a,b,d,e,f]=S0, D=a*(d*f-e*e)-b*(b*f-e*d)+d*(b*e-d*d); if(Math.abs(D)<1e-7*tw**3){ const D2=a*d-b*b; if(Math.abs(D2)<1e-9) return null; r={x:(d*X[0]-b*X[1])/D2,y:(d*Y[0]-b*Y[1])/D2,y1:(a*Y[1]-b*Y[0])/D2,y2:0}; continue; }
      const sv=V=>[(V[0]*(d*f-e*e)-b*(V[1]*f-e*V[2])+d*(V[1]*e-d*V[2]))/D,(a*(V[1]*f-V[2]*e)-V[0]*(b*f-e*d)+d*(b*V[2]-V[1]*d))/D,(a*(d*V[2]-e*V[1])-b*(b*V[2]-V[1]*d)+V[0]*(b*e-d*d))/D]; const x=sv(X),y=sv(Y); r={x:x[0],y:y[0],y1:y[1],y2:y[2]}; }
    { let lo=1e9,hi=-1e9; for(const q of Q){ if(q.z<lo) lo=q.z; if(q.z>hi) hi=q.z; } if(r.y<lo-0.6*lw-1||r.y>hi+0.6*lw+1||r.x<Q[0].x-1||r.x>Q[Q.length-1].x+1) return null; }
    let e=0,t=0; for(const q of Q){ const z=(q.u-v)/hw, k=q.w*(1-Math.abs(z)*0.98); e+=k*Math.abs(q.z-r.y-r.y1*z-r.y2*z*z)/Math.sqrt(1+q.m*q.m); t+=k; } r.e=e/t; return r; };
  const n=Math.max(12,Math.min(maxPts,Math.round(U/2))), pts=[], holes=gap.filter(q=>q.x1-q.x0>0.2*w); for(let k=0;k<=n;k++){ const v=U*k/n; let r=null; for(let hw=H0;hw<0.5*w&&!r;hw*=1.5) r=at(v,hw); if(!r) continue; if(r.e>1.1) for(let hw=0.55*H0;hw>=3;hw*=0.55){ const z=at(v,hw); if(!z) break; if(z.e<0.7*r.e) r=z; } if(holes.some(q=>r.x>q.x0+2&&r.x<q.x1-2)) continue; const l=pts[pts.length-1]; if(l&&r.x<=l.x+0.02) continue; pts.push({x:r.x,y:r.y}); }
  if(pts.length>=6) for(const last of [0,1]){ const q=last?c[N-1]:c[0], e=last?pts[pts.length-1]:pts[0], f=last?pts[pts.length-5]:pts[4], up=e.y<f.y, t=up?q.a+(lw-1)/2:q.b-(lw-1)/2, far=Math.abs(t-e.y); if(far>1.6*lw+2&&(up?t<e.y:t>e.y)&&Math.abs(f.y-e.y)>1.2*Math.abs(f.x-e.x)){ const n=Math.min(12,Math.ceil(far/6)); for(let i=1;i<=n;i++){ const p={x:e.x+(q.x-e.x)*i/n,y:e.y+(t-e.y)*i/n}; last?pts.push(p):pts.unshift(p); } } }
  if(pts.length<6) return null; const bare=gap.reduce((t,q)=>t+q.g*(1-q.f),0);
  return {ch:c,pts,lw,t85,wideF,even:dots,U,ink,span:c[N-1].x-c[0].x+1,fill:ink/Math.max(1,ink+bare),seg,gap,...dashStyle(seg,gap,lw)}; }
function dashStyle(seg,gap,lw){ const G=gap.filter(q=>q.f<0.4&&q.g>1.2), S1=seg.filter(q=>!q.cut); if(G.length<4||S1.length<3||G.reduce((t,q)=>t+q.g,0)<0.04*seg.reduce((t,q)=>t+q.L,0)) return {style:'solid'};
  const L=S1.map(q=>q.L).sort((a,b)=>a-b), short=L.filter(v=>v<=1.9*lw+1.5).length/L.length; return {style:short>=0.8?'dotted':short>=0.22&&L[Math.floor(0.85*(L.length-1))]>=2*L[Math.floor(0.12*(L.length-1))]?'dashdot':'dashed',gm:median(G.map(q=>q.g)),dots:S1.length}; }
function joinsPoints(a,L,w){ // a thin line drawn from point to point belongs to the points
  if(!a.pts.length||L.length!==1) return false; const s=a.T?Math.min(a.T.bh,a.T.bw)/2:4, Q=L[0].pts, X=a.pts.map(p=>p.x), at=x=>{ for(let i=1;i<Q.length;i++) if(Q[i].x>=x) return Q[i-1].x>x?null:Q[i-1].y+(Q[i].y-Q[i-1].y)*(x-Q[i-1].x)/Math.max(1e-6,Q[i].x-Q[i-1].x); return null; }; let on=0; for(const p of a.pts){ const y=at(p.x); if(y!==null&&Math.abs(y-p.y)<=0.5*s+1.5) on++; }
  const o1=Math.min(...X)-Q[0].x, o2=Q[Q.length-1].x-Math.max(...X), say=(S.legend||[]).filter(e=>keyDist(e,a.sd.color,a.sd.dark)<45); if(say.some(e=>e.line&&!e.symbol)&&say.some(e=>e.symbol&&!e.line)) return false; return on>=0.9*(a.pts.length-2)&&on>=0.7*a.pts.length&&Math.max(o1,o2)<=1.2*s+4; }
function stripCurve(bits,C,w,h,all){ // takes a drawn curve out of the ink; where a symbol or a bar sits on it, the ink stays
  const P=C.pts, r=C.lw/2+(C.style==='solid'?1.1:1.6), D=[], on=(x,y)=>{ x=Math.round(x); y=Math.round(y); return x>=0&&y>=0&&x<w&&y<h&&bits[y*w+x]; }; for(let i=1;i<P.length;i++){ const a=P[i-1],b=P[i],L=Math.hypot(b.x-a.x,b.y-a.y); if(!L||L>0.2*w) continue; const nx=-(b.y-a.y)/L,ny=(b.x-a.x)/L,n=Math.max(1,Math.ceil(L/0.6)); for(let k=0;k<n;k++) D.push([a.x+(b.x-a.x)*k/n,a.y+(b.y-a.y)*k/n,nx,ny]); }
  const keep=D.map(([x,y,nx,ny])=>{ let k=0; for(const s of [-1,1]) if(!all&&on(x+s*nx*(r+1),y+s*ny*(r+1))&&on(x+s*nx*(r+2),y+s*ny*(r+2))) k++; return k; }), del=new Uint8Array(w*h), hold=new Uint8Array(w*h);
  D.forEach(([x,y,nx,ny],i)=>{ for(let t=-r;t<=r;t+=0.5){ const X=Math.round(x+nx*t),Y=Math.round(y+ny*t); if(X<0||Y<0||X>=w||Y>=h) continue; (keep[i]?hold:del)[Y*w+X]=1; } }); for(let i=0;i<w*h;i++) if(del[i]&&!hold[i]) bits[i]=0;
  for(const e of [P[0],P[P.length-1]]) for(let y=Math.floor(e.y-r-1);y<=e.y+r+1;y++) for(let x=Math.floor(e.x-r-1);x<=e.x+r+1;x++) if(x>=0&&y>=0&&x<w&&y<h&&Math.hypot(x-e.x,y-e.y)<=r+0.8&&!hold[y*w+x]) bits[y*w+x]=0; }
const interp=P=>x=>{ let a=0,b=P.length-1; if(x<P[0].x||x>P[b].x) return null; while(b-a>1){ const m=(a+b)>>1; if(P[m].x<=x) a=m; else b=m; } return P[a].y+(P[b].y-P[a].y)*(x-P[a].x)/Math.max(1e-6,P[b].x-P[a].x); };
function uncross(L,w){ // where two curves of one colour meet, each goes on in its own direction and with its own dashes
  const inkOf=(C,xa,xb)=>{ let n=0; const u=interp(C.pts); if(u(xa)===null&&u(xb)===null) return null; let len=0,py=null; for(let x=xa;x<=xb;x+=2){ const y=u(x); if(y===null) continue; if(py!==null) len+=Math.hypot(2,y-py); py=y; } if(len<0.03*w) return null; for(const g of C.seg||[]){ const a=Math.max(xa,g.x0),b=Math.min(xb,g.x1); if(b>=a) n+=g.L*(b-a+1)/(g.x1-g.x0+1); } return Math.min(1,n/len); };
  const dir=(C,x,d)=>{ const u=interp(C.pts), r=Math.max(10,0.022*w), P=[]; for(let k=1;k<=6;k++){ const X=x+d*(0.35*r+k*r/6), y=u(X); if(y!==null) P.push([X,y]); } if(P.length<4) return null; let mx=0,my=0,a=0,b=0; for(const p of P){ mx+=p[0]/P.length; my+=p[1]/P.length; } for(const p of P){ a+=(p[0]-mx)*(p[1]-my); b+=(p[0]-mx)**2; } return Math.atan(a/b); };
  for(let round=0;round<6;round++){ let best=null; for(let i=0;i<L.length;i++) for(let j=i+1;j<L.length;j++){ const A=L[i],B=L[j], a=interp(A.pts), b=interp(B.pts), x0=Math.max(A.pts[0].x,B.pts[0].x)+0.02*w, x1=Math.min(A.pts[A.pts.length-1].x,B.pts[B.pts.length-1].x)-0.02*w, near=1.2*Math.max(A.lw,B.lw)+3, wide=3*Math.max(A.lw,B.lw)+4; if(x1<=x0) continue;
      let s=null; const Z=[]; for(let x=x0;x<=x1+2;x+=2){ const d=x<=x1?Math.abs(a(x)-b(x)):1e9; if(d<=wide){ if(!s) s={d,x,a:x}; else if(d<s.d){ s.d=d; s.x=x; } s.b=x; } else if(s){ Z.push(s); s=null; } }
      for(const z of Z) for(const c of z.d<=near&&z.b-z.a>0.05*w?[z.a+4,(z.a+z.b)/2,z.b-4]:[z.x]){ const p=dir(A,c,-1),q=dir(A,c,1),u=dir(B,c,-1),v=dir(B,c,1); if(p===null||q===null||u===null||v===null) continue; const keep=Math.abs(p-q)+Math.abs(u-v), swap=Math.abs(p-v)+Math.abs(u-q); let g=keep-swap; const R=0.16*w, al=inkOf(A,c-R,c),ar=inkOf(A,c,c+R),bl=inkOf(B,c-R,c),br=inkOf(B,c,c+R); let f=0; if(al!==null&&ar!==null&&bl!==null&&br!==null) f=Math.abs(al-ar)+Math.abs(bl-br)-Math.abs(al-br)-Math.abs(bl-ar);
        const gain=g+1.3*f; if((z.d<=near?gain>0.32&&g>-0.3:g>1.1&&Math.abs(p-q)>0.45&&Math.abs(u-v)>0.45&&swap<0.35*keep)&&(!best||gain>best.gain)) best={gain,i,j,c,cut:z.d>near?0.6*z.d+0.5*Math.max(A.lw,B.lw):0}; } }
    if(!best) break; const {i,j,c}=best, A=L[i],B=L[j]; if(best.cut) for(const C of [A,B]){ C.pts=C.pts.filter(p=>Math.abs(p.x-c)>best.cut); } const cut=C=>({l:C.pts.filter(p=>p.x<=c),r:C.pts.filter(p=>p.x>c),sl:(C.seg||[]).filter(g=>g.x1<=c),sr:(C.seg||[]).filter(g=>g.x1>c),gl:(C.gap||[]).filter(g=>g.x1<=c),gr:(C.gap||[]).filter(g=>g.x1>c),cl:C.ch.filter(q=>q.x<=c),cr:C.ch.filter(q=>q.x>c)}), a=cut(A), b=cut(B);
    const put=(C,u,v)=>{ C.pts=u.l.concat(v.r); C.seg=u.sl.concat(v.sr); C.gap=u.gl.concat(v.gr); C.ch=u.cl.concat(v.cr); C.ink=C.seg.reduce((t,g)=>t+g.L,0); C.span=C.pts[C.pts.length-1].x-C.pts[0].x+1; const st=dashStyle(C.seg,C.gap,C.lw); C.style=st.style; C.gm=st.gm; C.dots=st.dots; const bare=C.gap.reduce((t,q)=>t+q.g*(1-q.f),0); C.fill=C.ink/Math.max(1,C.ink+bare); }; if(a.l.length+b.r.length<6||b.l.length+a.r.length<6) break; put(A,a,b); put(B,b,a); } }
function joinCurves(L,cover,w,h,one){ // two halves of one curve, parted by a text, a symbol or another curve
  const end=(C,last)=>{ const P=last?C.pts.slice(-10):C.pts.slice(0,10); let mx=0,my=0,a=0,b=0; for(const p of P){ mx+=p.x/P.length; my+=p.y/P.length; } for(const p of P){ a+=(p.x-mx)*(p.y-my); b+=(p.x-mx)**2; } const e=last?C.pts[C.pts.length-1]:C.pts[0]; return {x:e.x,y:e.y,m:b?a/b:0}; };
  for(let go=true;go;){ go=false; let best=null; for(const A of L) for(const B of L){ if(A===B) continue; const a=end(A,true), b=end(B,false), d=b.x-a.x; if(d<-4&&d>-0.5*Math.min(A.span,B.span)&&B.pts[B.pts.length-1].x>a.x+0.05*w){ // they share a stretch
        const yA=interp(A.pts), yB=interp(B.pts); let k=0,n=0; for(let i=0;i<=12;i++){ const X=b.x+(a.x-b.x)*i/12; const u=yA(X),v=yB(X); if(u===null||v===null) continue; n++; if(Math.abs(u-v)<=0.8*A.lw+2.5+0.12*Math.abs(a.m+b.m)*A.lw) k++; } if(n>=8&&k>=0.8*n&&(!best||0<best.v)) best={v:0,A,B,y:()=>0,D:1,a,d}; continue; }
      if(d<-4||d>(one&&L.length===2?0.6:0.36)*w) continue; if(Math.max(A.lw,B.lw)>1.45*Math.min(A.lw,B.lw)+0.8) continue; if(A.style!==B.style&&Math.min(A.span,B.span)>0.12*w&&!(A.style!=='solid'&&B.style!=='solid')) continue;
      const D=Math.max(1,d), c=(b.y-a.y)/D, t1=Math.atan(a.m)-Math.atan(c), t2=Math.atan(c)-Math.atan(b.m); if(d<=3&&Math.abs(b.y-a.y)>2.5*A.lw+3) continue;
      const y=t=>{ const u=t*t*t,v=t*t; return (2*u-3*v+1)*a.y+(u-2*v+t)*D*a.m+(3*v-2*u)*b.y+(u-v)*D*b.m; }; let k=0,n=0; for(let i=1;i<24;i++){ const X=Math.round(a.x+D*i/24),Y=Math.round(y(i/24)); n++; for(let z=-1;z<=1;z++) if(Y+z<0||Y+z>=h||cover[(Y+z)*w+X]){ k++; break; } } const f=k/n;
      const near=d<=Math.max(0.05*w,3*A.lw)&&Math.abs(t1)<0.45&&Math.abs(t2)<0.45, hid=f>=0.55&&Math.abs(t1)<1.15&&Math.abs(t2)<1.15&&(t1*t2>=0||Math.abs(t1)+Math.abs(t2)<0.35), same=d<=0.3*w&&A.style===B.style&&Math.abs(t1)<0.16&&Math.abs(t2)<0.16&&Math.min(A.span,B.span)>0.6*d, only=one&&L.length===2&&f>=0.3&&Math.abs(t1)<0.6&&Math.abs(t2)<0.6; if(!near&&!hid&&!same&&!only) continue; const v=D+60*(Math.abs(t1)+Math.abs(t2)); if(!best||v<best.v) best={v,A,B,y,D,a,d}; }
    if(best){ const {A,B,y,D,a,d}=best, mid=[]; if(d>4&&d<=0.22*w){ const n=Math.max(2,Math.round(D/6)); for(let i=1;i<n;i++) mid.push({x:a.x+D*i/n,y:y(i/n)}); } const P=A.pts.concat(mid,B.pts.filter(p=>p.x>a.x+0.02)); A.pts=P; A.ink+=B.ink; A.seg=(A.seg||[]).concat(B.seg||[]).sort((u,v)=>u.x0-v.x0); A.gap=(A.gap||[]).concat(B.gap||[]).sort((u,v)=>u.x0-v.x0); A.span=P[P.length-1].x-P[0].x+1; A.gone+=B.gone; A.ch=A.ch.concat(B.ch); L.splice(L.indexOf(B),1); go=true; } } }
function penRef(w,dark){ return S.grid&&S.grid.img?Math.max(w,Math.min(2.4*w,(dark?0.55:0.75)*S.grid.img.naturalWidth*S.scale)):w; } // in a figure with many plots the lines are thick for the size of one plot
function isStroke(C,w,sure,dark,like){ // a drawn line has one thickness; a row of symbols has not, or its symbols stand far apart
  if(C.lw>Math.max(9.5,0.0135*penRef(w,dark))||C.t85>1.5*C.lw+1.2||C.wideF>(like&&Math.abs(C.lw-like.lw)<=0.2*like.lw+0.6?0.78:0.62)||C.fill<0.25) return false; if(C.style==='dotted'){ const e=C.even; if(e&&e.n>=12&&e.p<=4.2*C.lw+2&&(e.cv<=0.09||e.cv<=0.16&&e.cv<0.7*e.cx)&&(sure||e.n>=20||e.cv<0.7*e.cx||C.lw<=0.006*w)) return true; return C.dots>=7&&C.gm<=3.4*C.lw+1.5&&(sure||C.lw<=Math.max(4.5,0.0055*penRef(w,dark))); } if(C.style!=='solid') return C.gm<=9*C.lw+4; return true; }
function rings(C,bits,w,h){ // open symbols on a line: the path runs along their rims, beside white middles of one size
  const mx=Math.round(Math.max(14,0.075*symRef(w))), F=fillHoles(bits,w,h,mx), D=new Uint8Array(w*h); for(let i=0;i<w*h;i++) if(F[i]&&!bits[i]) D[i]=1; const B=localBlobs(D,w,h,9).map(b=>({...b,bw:b.x1-b.x0+1,bh:b.y1-b.y0+1})).filter(b=>Math.min(b.bw,b.bh)>=0.6*Math.max(b.bw,b.bh)&&b.n>=0.4*b.bw*b.bh), g=consistentSet(B,3); if(!g) return 0;
  const n=g.filter(b=>C.ch.some(q=>q.x>=b.x0-2&&q.x<=b.x1+2&&q.y>=b.y0-C.lw-3&&q.y<=b.y1+C.lw+3)).length; if(S.debug) (S.ci=S.ci||[]).push(['rings',n,g.length,g[0].bw,g[0].bh]); return n; }
function slits(C,cover,w,h){ // where other ink lies over a line it must be as wide as the line; squares strung on a thinner curve fail here
  let thin=0,full=0; for(let k=1;k<C.ch.length;k++){ const a=C.ch[k-1],b=C.ch[k]; if(b.x-a.x<2) continue; const m=(b.y-a.y)/(b.x-a.x), E=C.lw*Math.sqrt(1+m*m); for(let x=a.x+1;x<b.x;x++){ const y=Math.round(a.y+m*(x-a.x)); let y1=-1; for(const d of [0,-1,1,-2,2]) if(y+d>=0&&y+d<h&&cover[(y+d)*w+x]){ y1=y+d; break; } if(y1<0) continue; let u=y1,v=y1; while(u>0&&cover[(u-1)*w+x]) u--; while(v<h-1&&cover[(v+1)*w+x]) v++; if(v-u+1<0.82*E-0.5) thin++; else full++; } }
  if(S.debug) (S.ci=S.ci||[]).push(['slits',thin,full,C.span,C.style,+C.lw.toFixed(1)]); return thin>0.12*C.span&&thin>1.5*full; }
function curvesIn(bits0,cover0,w,h,maxPts,o={}){ // every curve drawn in one colour, or null when the colour holds something else
  const bits=bits0.slice(), cover=cover0.slice(); let n0=0; for(let i=0;i<w*h;i++) n0+=bits[i]; if(n0<40) return null; const pen=penWidth(bits,w,h); if(pen>Math.max(11,0.016*penRef(w,o.dark))) return null;
  const dep=strokeDepth(bits,w,h); { // specks and thin colour fringes left beside other lines
    const seen=new Uint8Array(w*h), C=[]; for(let i0=0;i0<w*h;i0++) if(bits[i0]&&!seen[i0]){ const q=[i0]; let m=0; seen[i0]=1; for(let k=0;k<q.length;k++){ const i=q[k],x=i%w,y=(i/w)|0; if(dep[i]>m) m=dep[i]; for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const X=x+a,Y=y+b,j=Y*w+X; if(X>=0&&Y>=0&&X<w&&Y<h&&bits[j]&&!seen[j]){ seen[j]=1; q.push(j); } } } C.push({q,m}); }
    const Z=C.slice().sort((a,b)=>a.m-b.m); let t=0,md=1; for(const c of Z){ t+=c.q.length; if(t>=0.5*n0){ md=c.m; break; } } const thn=C.filter(c=>c.m>=2.2&&c.m<=0.45*md&&c.q.length>=12), dm=thn.length?median(thn.map(c=>c.m)):0, like=thn.filter(c=>Math.abs(c.m-dm)<=0.3*dm+0.5).length; /* many pieces of one thickness are the dashes of a line, not specks */  for(const c of C) if(c.q.length<4||c.m<=0.45*md&&!(like>=6&&c.m>=2.2&&Math.abs(c.m-dm)<=0.3*dm+0.5)){ for(const i of c.q) bits[i]=0; n0-=c.q.length; } if(n0<40) return null; }
  const out=[], rest=bits.slice(); let left=n0; for(let k=0;k<(o.max||9);k++){ const P=tracePath(bits,cover,w,h,pen); if(!P) break; const C=refineCurve(P,cover,w,h,maxPts,dep); if(!C||C.ink<Math.max(18,0.035*w)||C.span<0.03*w) break; if(k&&C.lw<1&&pen>=3){ for(const q of C.ch) for(let y=Math.max(0,q.a);y<=Math.min(h-1,q.b);y++) if(bits[y*w+q.x]){ bits[y*w+q.x]=0; n0--; left--; } continue; } // the soft rim of another line
    if(!isStroke(C,w,o.sure,o.dark,out[0])||k&&!o.sure&&!smooth(C,w)&&symbolsIn(rest,w,h,Math.max(pen,out[0].lw)).length>=3){ if(S.debug) (S.ci=S.ci||[]).push(['no stroke',+C.lw.toFixed(1),+C.t85.toFixed(1),+C.fill.toFixed(2),+C.wideF.toFixed(2),C.style,C.gm,C.dots,C.span,C.even&&[C.even.n,+C.even.p.toFixed(1),+C.even.cv.toFixed(2),+C.even.cx.toFixed(2)]]); break; }
    let gone=0; for(const q of C.ch){ const E=C.lw*Math.sqrt(1+q.m*q.m)+0.9*Math.abs(q.m), r=E/2+1.6, slim=q.n<=1.35*E+1.5; for(let y=Math.max(0,q.a);y<=Math.min(h-1,q.b);y++) if((slim||Math.abs(y-q.y)<=r)&&bits[y*w+q.x]){ bits[y*w+q.x]=0; cover[y*w+q.x]=1; gone++; } }
    { const b0=bits.slice(); stripCurve(bits,C,w,h,true); for(let i=0;i<w*h;i++) if(b0[i]&&!bits[i]){ cover[i]=1; gone++; } } stripCurve(rest,C,w,h);
    left-=gone; C.gone=gone; out.push(C); if(left<0.03*n0) break; }
  if(!out.length) return null; { const C=out.reduce((p,q)=>q.span>p.span?q:p); smooth(C,w); if(C.bad>0.3) return null; if(!o.sure&&C.bad>0.06&&rings(C,bits0,w,h)>=3) return null; if(!o.sure&&slits(C,cover0,w,h)) return null; } // symbols strung together
  if(S.debug) (S.cj=S.cj||[]).push(out.map(C=>[C.style,+C.lw.toFixed(1),C.pts[0].x|0,C.pts[C.pts.length-1].x|0,+C.fill.toFixed(2)].join('/'))); const part=1-left/n0, wide=out.filter(C=>C.span>=0.12*w); if(S.debug) smooth(out[0],w),(S.ci=S.ci||[]).push([+part.toFixed(2),pen,'bad '+(out[0].bad||0).toFixed(2),out.map(C=>[C.style,+C.lw.toFixed(1),C.span,+C.fill.toFixed(2),C.gone].join('/')).join(' ')]);
  const sym=o.sym?symbolsIn(rest,w,h,out[0].lw,1.2):symbolsIn(rest,w,h,Math.max(pen,out[0].lw)*(o.sure?1.6:1)); if(sym.length<(o.sure?5:3)) sym.length=0; if(!wide.length) return null; if(sym.length){ if(!(out[0].span>=0.3*w&&out[0].fill>=0.45&&smooth(out[0],w))) return null; } else if(part<(o.sure?0.55:0.86)) return null;
  const cp=L=>L.map(C=>C.pts.filter((p,i)=>i%2===0||i===C.pts.length-1).map(p=>[+p.x.toFixed(1),+p.y.toFixed(1)])); if(S.debug) (S.cp=S.cp||[]).push(cp(out)); uncross(out,w); { const cv=cover0.slice(); if(sym.length) for(let i=0;i<w*h;i++) if(rest[i]) cv[i]=1; joinCurves(out,cv,w,h,o.one); } uncross(out,w); if(S.debug) S.cp.push(cp(out)); { const lng=out.reduce((p,q)=>q.span>p.span?q:p); for(let i=out.length-1;i>=0;i--){ const C=out[i], Y=C.pts.map(p=>p.y); if(C===lng||C.span>0.2*w||C.span>0.45*lng.span||Math.max(...Y)-Math.min(...Y)>Math.max(1.3,0.012*C.span)) continue; const a=C.pts[0],b=C.pts[C.pts.length-1]; if(out.some(D=>D!==C&&[D.pts[0],D.pts[D.pts.length-1]].some(e=>[a,b].some(f=>Math.abs(e.x-f.x)<0.06*w&&Math.abs(e.y-f.y)<0.03*w)))) continue; out.splice(i,1); } }
  const big=Math.max(...out.map(C=>C.ink)); return {L:out.filter(C=>C.span>=0.1*w||C.ink>=0.12*big).filter(C=>C.ink>=0.05*big&&(!sym.length||C===out[0]||(C.span>=0.3*w&&smooth(C,w)))),rest,part,sym:sym.length}; }
function symbolsIn(rest,w,h,pen,k=1.45){ // pieces clearly thicker than the line, or upright bars: data points on or beside the curve
  const d=strokeDepth(rest,w,h), B=localBlobs(rest,w,h,Math.max(6,Math.round(pen*pen))); return B.filter(b=>{ const bw=b.x1-b.x0+1,bh=b.y1-b.y0+1; if(bw>0.09*symRef(w)||bh>0.5*h||bw<1.3*pen||bh<1.5*pen+1) return false; let m=0; for(let y=b.y0;y<=b.y1;y++) for(let x=b.x0;x<=b.x1;x++) if(d[y*w+x]>m) m=d[y*w+x]; return m>=0.5*pen*k+0.4||(bh>=4*pen&&bh>=1.5*bw); }); }
function smooth(C,w){ // the direction changes slowly along a drawn curve
  const P=C.pts; if(P.length<12) return false; const step=Math.max(6,0.02*w); let bad=0,n=0,a=0,b=0; for(let i=0;i<P.length;i++){ while(a<i&&P[i].x-P[a].x>step) a++; b=Math.max(b,i); while(b<P.length-1&&P[b].x-P[i].x<step) b++; if(i-a<1||b-i<1) continue; const u=Math.atan2(P[i].y-P[a].y,P[i].x-P[a].x), v=Math.atan2(P[b].y-P[i].y,P[b].x-P[i].x); n++; if(Math.abs(u-v)>0.42) bad++; } C.bad=n?bad/n:1; return bad<=0.08*n+1; }

function bySample(out,bg,x0,x1,y0,y1){ // crowded points whose error bars and caps run together: the filled symbol shown in the legend is looked for itself
  const {W,H,rgba}=S, L=(S.legend||[]).filter(e=>e.color), sat=c=>Math.max(...c)-Math.min(...c); for(const e of L){ if(!e.name||!e.symbol||e.line||sat(e.color)<80) continue;
    const near=(q,s)=>keyDist(q,s.color,s.dark), mine=out.filter(s=>s.k>=0&&!s.limit&&s.kind!=='band'&&near(e,s)<62&&!L.some(q=>q!==e&&near(q,s)<near(e,s))); if(!mine.length||L.some(q=>q!==e&&q.line&&mine.some(s=>near(q,s)<62))) continue;
    const top=Math.max(...e.color.map((v,z)=>Math.abs(v-bg[z]))), hue=hueDeg(e.color), kind=i=>{ const j=4*i, d=maxDiff(rgba,j,bg); if(d<0.5*top) return 0; const c=[rgba[j],rgba[j+1],rgba[j+2]]; return sat(c)>=0.45*sat(e.color)&&hueGap(hueDeg(c),hue)<=16?1:2; };
    const sx0=Math.round(e.a)-3, sx1=Math.round(e.b)+3, sy0=Math.round(e.y-0.8*e.H), sy1=Math.round(e.y+0.8*e.H), sw=sx1-sx0+1, sh=sy1-sy0+1, sb=new Uint8Array(sw*sh); for(let y=0;y<sh;y++) for(let x=0;x<sw;x++) if(kind((y+sy0)*W+x+sx0)===1) sb[y*sw+x]=1; const B=localBlobs(sb,sw,sh,20).sort((p,q)=>q.n-p.n)[0]; if(!B) continue;
    const bw=B.x1-B.x0+1, bh=B.y1-B.y0+1, cx=(B.x0+B.x1)/2, cy=(B.y0+B.y1)/2; if(bw<7||bh<7||bw>2*bh||bh>2*bw||B.n<0.45*bw*bh||!sb[Math.round(cy)*sw+Math.round(cx)]) continue;
    const T=[], F=[]; for(let y=-Math.ceil(bh/2);y<=bh/2;y++) for(let x=-Math.ceil(bw/2);x<=bw/2;x++){ const on=f=>{ const X=Math.round(cx+x*f),Y=Math.round(cy+y*f); return X>=0&&Y>=0&&X<sw&&Y<sh&&sb[Y*sw+X]; }; if(on(1.18)) T.push([x,y]); if(on(1)) F.push([x,y]); } if(T.length<16) continue;
    const w=x1-x0+1,h=y1-y0+1,m=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+y0)*W+x+x0; m[y*w+x]=S.autoMask&&S.autoMask[i]||inExcl(x+x0,y+y0)?0:kind(i); } const at=(x,y)=>x<0||y<0||x>=w||y>=h?0:m[y*w+x];
    const C=[]; for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++){ if(!m[y*w+x]) continue; let o=0,b=0; const lim=0.07*T.length; for(const [u,v] of T){ const k=at(x+u,y+v); if(k===1) o++; else if(!k&&++b>lim) break; } if(b>lim||o<0.45*T.length) continue; let f=0; for(const [u,v] of F){ const k=at(x+u,y+v); f+=k===1?1:k?0.5:-1.5; } C.push([f/F.length,x,y]); }
    C.sort((p,q)=>q[0]-p[0]); const P=[], r0=0.7*Math.min(bw,bh); for(const c of C) if(!P.some(q=>Math.hypot(q.x-c[1],q.y-c[2])<r0)){ const n=C.filter(q=>q[0]>=c[0]-0.03&&Math.hypot(q[1]-c[1],q[2]-c[2])<0.3*Math.min(bw,bh)); P.push({f:c[0],x:n.reduce((t,q)=>t+q[1],0)/n.length,y:n.reduce((t,q)=>t+q[2],0)/n.length}); }
    for(let i=P.length-1;i>0;i--) if(P.some((q,j)=>{ if(j>=i||Math.abs(q.x-P[i].x)>0.35*bw) return false; const X=Math.round((q.x+P[i].x)/2); for(let y=Math.round(Math.min(q.y,P[i].y));y<=Math.max(q.y,P[i].y);y++) if(!at(X,y)&&!at(X-1,y)&&!at(X+1,y)) return false; return true; })) P.splice(i,1); // one error bar carries one symbol: caps that run together only look like one
    if(P.length<4) continue; const M=mine.filter(s=>s.kind!=='line').flatMap(s=>s.points), off=M.filter(p=>!P.some(q=>Math.hypot(q.x+x0-p.px,q.y+y0-p.py)<0.5*Math.max(bw,bh))).length; if(S.debug) (S.bs=S.bs||[]).push(P.map(p=>[Math.round(p.x),Math.round(p.y),+p.f.toFixed(2)].join("/")).join(" "),[e.name,bw,bh,P.length,M.length,off,mine.map(s=>s.kind)]); if(!(mine.some(s=>s.kind==='line')||off>0.25*M.length)) continue;
    const used=new Uint8Array(w*h); for(const p of P){ const X=Math.round(p.x), Y=Math.round(p.y); for(const d of [-1,1]){ let last=Y, gap=0; for(let y=Y;y>=0&&y<h&&gap<=2;y+=d){ const k=[-1,0,1].map(u=>at(X+u,y)); if(k.includes(1)){ last=y; gap=0; } else if(!k.includes(2)) gap++; }
        let len=Math.abs(last-Y), t=0; const wide=y=>{ let n=0; for(let x=X;at(x,y)===1&&n<3*bw;x++) n++; for(let x=X-1;at(x,y)===1&&n<3*bw;x--) n++; return n; }; const mid=wide(Math.round((last+Y+d*bh/2)/2)); if(len>bh/2+3){ while(t<0.6*bh&&wide(last-d*t)>=1.8*mid) t++; if(t<0.6*bh&&t>1) len-=(t-1)/2; } else len=0; p[d<0?'eUp':'eDown']=len; }
      for(let y=Math.max(0,Math.floor(p.y-Math.max(p.eUp,bh/2)-3));y<=Math.min(h-1,p.y+Math.max(p.eDown,bh/2)+3);y++) for(let x=Math.max(0,Math.floor(p.x-bw));x<=Math.min(w-1,p.x+bw);x++) used[y*w+x]=1; }
    let all=0, hit=0; for(let i=0;i<w*h;i++) if(m[i]===1){ all++; if(used[i]) hit++; } if(S.debug) S.bs.push(+(hit/all).toFixed(2)); if(hit<0.8*all) continue;
    const s0=mine.find(s=>s.kind==='markers')||mine[0], i0=out.indexOf(mine[0]); for(let i=out.length-1;i>=0;i--) if(mine.includes(out[i])) out.splice(i,1); out.splice(i0,0,{...s0,kind:'markers',points:P.map(p=>({px:p.x+x0,py:p.y+y0,eUp:p.eUp,eDown:p.eDown,eLeft:0,eRight:0,bw,bh})).sort((p,q)=>p.px-q.px)}); } }

/* open symbols with a thin outline fall into pieces, and the pieces were taken for points: the open symbol shown in the legend is looked for itself */
function openSample(out,bg,x0,x1,y0,y1){
  const {W,rgba}=S, sat=c=>Math.max(...c)-Math.min(...c), L=(S.legend||[]).filter(e=>e.color);
  for(const e of L){ if(!e.name||!e.symbol||e.line) continue;
    const near=(q,s)=>keyDist(q,s.color,s.dark), mine=out.filter(s=>s.k>=0&&!s.limit&&s.kind!=='band'&&near(e,s)<62&&!L.some(q=>q!==e&&near(q,s)<near(e,s)));
    if(!mine.length||L.some(q=>q!==e&&!(q.line&&!q.symbol)&&mine.some(s=>near(q,s)<62)&&Math.abs(near(q,mine[0])-near(e,mine[0]))<12)) continue;
    const lines=mine.filter(s=>s.kind==='line'&&s.points.length>=20&&s.points[s.points.length-1].px-s.points[0].px>=0.35*(x1-x0)); // a long curve of the same colour stays what it is
    const top=Math.max(...e.color.map((v,z)=>Math.abs(v-bg[z]))), grey=sat(e.color)<60, hue=hueDeg(e.color); if(grey&&Math.max(...e.color)>140) continue;
    const kind=i=>{ const j=4*i, d=maxDiff(rgba,j,bg); if(d<0.3*top) return 0; const c=[rgba[j],rgba[j+1],rgba[j+2]]; return grey?(sat(c)<45?1:2):sat(c)>=0.25*sat(e.color)&&hueGap(hueDeg(c),hue)<=18?1:2; };
    // the sample: its white middle first, then the outline around it without the error bar
    const sx0=Math.round(e.a)-3, sx1=Math.round(e.b)+3, sy0=Math.round(e.y-0.8*e.H), sy1=Math.round(e.y+0.8*e.H), sw=sx1-sx0+1, sh=sy1-sy0+1; if(sw<8||sh<8) continue;
    const sb=new Uint8Array(sw*sh), no=new Uint8Array(sw*sh); for(let y=0;y<sh;y++) for(let x=0;x<sw;x++) if(kind((y+sy0)*W+x+sx0)===1) sb[y*sw+x]=1; else no[y*sw+x]=1;
    const seen=new Uint8Array(sw*sh), st=[]; let hole=null;
    for(let i0=0;i0<sw*sh;i0++){ if(!no[i0]||seen[i0]) continue; const px=[]; let edge=false; st.push(i0); seen[i0]=1; while(st.length){ const i=st.pop(),x=i%sw,y=(i-x)/sw; px.push([x,y]); if(!x||!y||x===sw-1||y===sh-1) edge=true; for(const [u,v] of [[1,0],[-1,0],[0,1],[0,-1]]){ const X=x+u,Y=y+v,n=Y*sw+X; if(X>=0&&Y>=0&&X<sw&&Y<sh&&no[n]&&!seen[n]){ seen[n]=1; st.push(n); } } } if(!edge&&(!hole||px.length>hole.length)) hole=px; }
    if(!hole||hole.length<9) continue;
    const hx0=Math.min(...hole.map(q=>q[0])), hx1=Math.max(...hole.map(q=>q[0])), hy0=Math.min(...hole.map(q=>q[1])), hy1=Math.max(...hole.map(q=>q[1])), hw=hx1-hx0+1, hh=hy1-hy0+1; if(hw<3||hh<3||hw>2*hh||hh>2*hw||hole.length<0.35*hw*hh) continue;
    const pen=(()=>{ const v=[]; for(let y=hy0;y<=hy1;y++){ const X=hole.filter(q=>q[1]===y).map(q=>q[0]); if(!X.length) continue; let a=0,b=0; while(sb[y*sw+Math.min(...X)-1-a]) a++; while(sb[y*sw+Math.max(...X)+1+b]) b++; v.push(a,b); } return median(v)||1; })();
    if(pen>0.6*Math.max(hw,hh)) continue; // a filled symbol with a scratch
    const ring=[], far=pen+0.6; for(let y=0;y<sh;y++) for(let x=0;x<sw;x++) if(sb[y*sw+x]&&hole.some(q=>Math.hypot(q[0]-x,q[1]-y)<=far)) ring.push([x,y]); if(ring.length<12) continue;
    const X0=Math.min(...ring.map(q=>q[0])), X1=Math.max(...ring.map(q=>q[0])), Y0=Math.min(...ring.map(q=>q[1])), Y1=Math.max(...ring.map(q=>q[1])), bw=X1-X0+1, bh=Y1-Y0+1, cx=Math.round((X0+X1)/2), cy=Math.round((Y0+Y1)/2);
    const R=ring.map(q=>[q[0]-cx,q[1]-cy]), I=hole.map(q=>[q[0]-cx,q[1]-cy]).filter(([u,v])=>!R.some(q=>Math.abs(q[0]-u)<=1&&Math.abs(q[1]-v)<=1)); if(I.length<3) I.push(...hole.map(q=>[q[0]-cx,q[1]-cy]));
    const w=x1-x0+1,h=y1-y0+1,m=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+y0)*W+x+x0; m[y*w+x]=S.autoMask&&S.autoMask[i]||inExcl(x+x0,y+y0)?0:kind(i); }
    const at=(x,y)=>x<0||y<0||x>=w||y>=h?0:m[y*w+x], wide=(x,y)=>at(x,y)===1||at(x-1,y)===1||at(x+1,y)===1||at(x,y-1)===1||at(x,y+1)===1;
    const C=[], miss=0.14*R.length; for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++){ let b=0,o=0,own=0,f=0; for(const [u,v] of R){ const k=at(x+u,y+v); if(k===1){ o++; f++; } else if(wide(x+u,y+v)){ o++; f+=0.6; } else if(k===2) f+=0.4; else if(++b>miss) break; } if(b>miss||o<0.5*R.length) continue; for(const [u,v] of I) if(at(x+u,y+v)===1) own++; if(own>0.34*I.length) continue; C.push([f/R.length-0.5*own/I.length,x,y]); }
    C.sort((p,q)=>q[0]-p[0]); const P=[], r0=0.45*Math.min(bw,bh); const own=new Uint8Array(w*h); for(const c of C) if(!P.some(q=>Math.hypot(q.x-c[1],q.y-c[2])<r0)){
      let fresh=0; for(const [u,v] of R) if(wide(c[1]+u,c[2]+v)&&!own[(c[2]+v)*w+c[1]+u]) fresh++; if(fresh<0.45*R.length) continue; // its outline is mostly that of a symbol already found
      for(const [u,v] of R) for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const X=c[1]+u+a,Y=c[2]+v+b; if(X>=0&&Y>=0&&X<w&&Y<h) own[Y*w+X]=1; }
      const n=C.filter(q=>q[0]>=c[0]-0.03&&Math.hypot(q[1]-c[1],q[2]-c[2])<=2); P.push({f:c[0],x:n.reduce((t,q)=>t+q[1],0)/n.length,y:n.reduce((t,q)=>t+q[2],0)/n.length}); }
    const M=mine.filter(s=>s.kind!=='line').flatMap(s=>s.points), off=M.filter(p=>!P.some(q=>Math.hypot(q.x+x0-p.px,q.y+y0-p.py)<0.3*Math.max(bw,bh))).length, un=P.filter(q=>!M.some(p=>Math.hypot(q.x+x0-p.px,q.y+y0-p.py)<0.3*Math.max(bw,bh))).length;
    if(S.debug) (S.os=S.os||[]).push([e.name,bw,bh,pen,R.length,I.length,P.length,M.length,off,un,mine.map(s=>s.kind).join()]);
    if(P.length<4||!(mine.some(s=>s.kind==='line'&&!lines.includes(s))||off+un>0.12*M.length||lines.length&&!M.length)) continue;
    const used=new Uint8Array(w*h); for(const p of P){ const X=Math.round(p.x), Y=Math.round(p.y); for(const d of [-1,1]){ let last=Y+d*Math.floor(bh/2), gap=0; for(let y=last;y>=0&&y<h&&gap<=2;y+=d){ const k=[-1,0,1].map(u=>at(X+u,y)); if(k.includes(1)){ last=y; gap=0; } else if(!k.includes(2)) gap++; } let len=Math.abs(last-Y); p[d<0?'eUp':'eDown']=len>bh/2+2.5?len:0; }
      for(let y=Math.max(0,Math.floor(p.y-Math.max(p.eUp,bh/2)-3));y<=Math.min(h-1,p.y+Math.max(p.eDown,bh/2)+3);y++) for(let x=Math.max(0,Math.floor(p.x-bw));x<=Math.min(w-1,p.x+bw);x++) used[y*w+x]=1; }
    for(const s of lines){ const u=interp(s.points.map(p=>({x:p.px,y:p.py}))), t=Math.max(3,1.2*pen)+2; for(let x=0;x<w;x++){ const y=u(x+x0), y2=u(Math.min(x+1,w-1)+x0); if(y===null) continue; const g=t+(y2===null?0:Math.abs(y2-y)); for(let v=Math.max(0,Math.floor(y-y0-g));v<=Math.min(h-1,y-y0+g);v++) if(!used[v*w+x]) m[v*w+x]=2; } }
    let all=0, hit=0; for(let i=0;i<w*h;i++) if(m[i]===1){ all++; if(used[i]) hit++; } if(S.debug) S.os.push(+(hit/all).toFixed(2)); if(hit<(lines.length?0.7:0.8)*all) continue;
    // a bar that ends inside the next symbol of the same column belongs to one of the two only
    let s0=mine.find(s=>s.kind==='markers')||mine[0]; const i0=out.indexOf(mine[0]); if(lines.includes(s0)){ const key=s0.id+'-open'; s0={...s0,id:key,style:undefined,sample:e,meta:S.seriesMeta[key]||(S.seriesMeta[key]={name:e.name,enabled:true,type:'auto',child:true})}; } for(let i=out.length-1;i>=0;i--) if(mine.includes(out[i])&&!lines.includes(out[i])) out.splice(i,1);
    out.splice(i0,0,{...s0,kind:'markers',points:P.map(p=>({px:p.x+x0,py:p.y+y0,eUp:p.eUp,eDown:p.eDown,eLeft:0,eRight:0,bw,bh})).sort((p,q)=>p.px-q.px)}); } }

/* a legend with many symbols in different colours: crowded points are parted by looking for every filled symbol in its own colour and shape */
function manySamples(out,bg,x0,x1,y0,y1){
  const {W,rgba}=S, sat=c=>Math.max(...c)-Math.min(...c), L=(S.legend||[]).filter(e=>e.color&&e.symbol&&!e.fill&&!e.patch), w=x1-x0+1,h=y1-y0+1; if(L.filter(e=>e.name).length<4) return;
  let id=0; for(const e of L){ id++; if(!e.name) continue; const grey=sat(e.color)<40; if(!grey&&sat(e.color)<60||L.some(q=>q!==e&&colDist(q.color,e.color)<32)) continue;
    const top=Math.max(...e.color.map((v,z)=>Math.abs(v-bg[z]))), hue=hueDeg(e.color), lumOf=c=>0.299*c[0]+0.587*c[1]+0.114*c[2], eL=lumOf(e.color); if(grey&&eL<60) continue;
    const rival=(S.legend||[]).filter(q=>q!==e&&q.color), kind=i=>{ const j=4*i, d=maxDiff(rgba,j,bg); if(d<0.45*top) return 0; const c=[rgba[j],rgba[j+1],rgba[j+2]]; if(grey) return sat(c)<26&&Math.abs(lumOf(c)-eL)<=22?1:2; if(!(sat(c)>=0.5*sat(e.color)&&hueGap(hueDeg(c),hue)<=16)) return 2; const g=colDist(c,e.color); return rival.some(q=>colDist(c,q.color)<0.8*g)?2:1; };
    // the sample, without the piece of error bar that may stand on it
    const sx0=Math.round(e.a)-3, sx1=Math.round(e.b)+3, sy0=Math.round(e.y-0.9*e.H), sy1=Math.round(e.y+0.9*e.H), sw=sx1-sx0+1, sh=sy1-sy0+1, sb=new Uint8Array(sw*sh); for(let y=0;y<sh;y++) for(let x=0;x<sw;x++) if(kind((y+sy0)*W+x+sx0)===1) sb[y*sw+x]=1;
    const B=localBlobs(sb,sw,sh,20).sort((p,q)=>q.n-p.n)[0]; if(!B) continue; const row=[]; for(let y=0;y<sh;y++){ let n=0; for(let x=B.x0;x<=B.x1;x++) if(sb[y*sw+x]) n++; row.push(n); }
    const cxB=Math.round((B.x0+B.x1)/2); let core=[], run=[]; for(let y=B.y0;y<=B.y1+1;y++){ if(y<=B.y1&&row[y]>=Math.max(4,0.42*(B.x1-B.x0+1))) run.push(y); else { if(run.length>core.length) core=run; run=[]; } } if(core.length<5) continue; const pen=(()=>{ const v=[]; for(let y=B.y0;y<=B.y1;y++) if(y<core[0]-1||y>core[core.length-1]+1) v.push(row[y]); return v.length?Math.min(...v):0; })();
    let Y0=core[0],Y1=core[core.length-1]; while(Y0>B.y0&&row[Y0-1]>pen+1&&row[Y0-1]<=row[Y0]) Y0--; while(Y1<B.y1&&row[Y1+1]>pen+1&&row[Y1+1]<=row[Y1]) Y1++;
    let X0=sw,X1=0; for(let y=Y0;y<=Y1;y++) for(let x=B.x0;x<=B.x1;x++) if(sb[y*sw+x]){ if(x<X0)X0=x; if(x>X1)X1=x; } const bw=X1-X0+1,bh=Y1-Y0+1, cx=(X0+X1)/2, cy=(Y0+Y1)/2, on=(x,y)=>{ const X=Math.round(x),Y=Math.round(y); return X>=X0&&Y>=Y0&&X<=X1&&Y<=Y1&&sb[Y*sw+X]; }; if(bw<6||bh<6||bw>2.2*bh||bh>2.2*bw||!on(cx,cy)) continue;
    const ox=cx-Math.round(cx), oy=cy-Math.round(cy), T=[], F=[], O=[]; for(let y=-Math.ceil(bh/2)-3;y<=bh/2+3;y++) for(let x=-Math.ceil(bw/2)-3;x<=bw/2+3;x++){ if(on(cx+x*1.16,cy+y*1.16)) T.push([x,y]); if(on(cx+x,cy+y)) F.push([x,y]); else if(!on(cx+x-1,cy+y)&&!on(cx+x+1,cy+y)&&!on(cx+x,cy+y-1)&&!on(cx+x,cy+y+1)&&(on(cx+x-2,cy+y)||on(cx+x+2,cy+y)||on(cx+x,cy+y-2)||on(cx+x,cy+y+2)||on(cx+x-3,cy+y)||on(cx+x+3,cy+y))) O.push([x,y]); } if(T.length<14) continue;
    const m=new Uint8Array(w*h); let all=0; for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+y0)*W+x+x0; const k=S.autoMask&&S.autoMask[i]||inExcl(x+x0,y+y0)?0:kind(i); m[y*w+x]=k; if(k===1) all++; } const at=(x,y)=>x<0||y<0||x>=w||y>=h?0:m[y*w+x]; if(all<0.5*F.length) continue;
    const C=[], lim=0.08*T.length; for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ if(!m[y*w+x]) continue; let o=0,b=0; for(const [u,v] of T){ const k=at(x+u,y+v); if(k===1) o++; else if(!k&&++b>lim) break; } if(b>lim||o<0.4*T.length) continue; let f=0,g=0; for(const [u,v] of F){ const k=at(x+u,y+v); f+=k===1?1:k?0.45:-1.2; } for(const [u,v] of O) if(at(x+u,y+v)===1) g++; C.push([f/F.length-0.8*g/O.length,x,y]); }
    C.sort((p,q)=>q[0]-p[0]); const taken=new Uint8Array(w*h), P=[]; for(const c of C){ if(P.length>=400) break; if(c[0]<0.2) break; if(P.some(q=>Math.hypot(q.X-c[1],q.Y-c[2])<0.3*Math.min(bw,bh))) continue; let fr=0,o=0; for(const [u,v] of F) if(at(c[1]+u,c[2]+v)===1){ o++; if(!taken[(c[2]+v)*w+c[1]+u]) fr++; } if(fr<0.3*F.length||fr<0.5*o&&fr<0.45*F.length) continue;
      const n=C.filter(q=>q[0]>=c[0]-0.04&&Math.hypot(q[1]-c[1],q[2]-c[2])<=0.22*Math.min(bw,bh)+1); P.push({f:c[0],X:c[1],Y:c[2],x:n.reduce((t,q)=>t+q[1],0)/n.length,y:n.reduce((t,q)=>t+q[2],0)/n.length}); for(const [u,v] of F) for(let a=-1;a<=1;a++) for(let b=-1;b<=1;b++){ const X=c[1]+u+a,Y=c[2]+v+b; if(X>=0&&Y>=0&&X<w&&Y<h) taken[Y*w+X]=1; } }
    if(!P.length) continue;
    for(const p of P){ const X=Math.round(p.x), Y=Math.round(p.y); for(const d of [-1,1]){ let last=Y, gap=0; for(let y=Y;y>=0&&y<h&&gap<=2;y+=d){ const k=[-1,0,1].map(u=>at(X+u,y)); if(k.includes(1)){ last=y; gap=0; } else if(!k.includes(2)) gap++; }
        let len=Math.abs(last-Y), t=0; const wide=y=>{ let n=0; for(let x=X;at(x,y)===1&&n<3*bw;x++) n++; for(let x=X-1;at(x,y)===1&&n<3*bw;x--) n++; return n; }; const mid=wide(Math.round((last+Y+d*bh/2)/2)); if(len>bh/2+3){ while(t<0.6*bh&&wide(last-d*t)>=1.8*mid) t++; if(t<0.6*bh&&t>1) len-=(t-1)/2; } else len=0; p[d<0?'eUp':'eDown']=len; } }
    const cover=Q=>{ const u=new Uint8Array(w*h); let n=0; for(const p of Q) for(let y=Math.max(0,Math.floor(p.y-Math.max(p.eUp||0,bh/2)-3));y<=Math.min(h-1,p.y+Math.max(p.eDown||0,bh/2)+3);y++) for(let x=Math.max(0,Math.floor(p.x-0.6*bw));x<=Math.min(w-1,p.x+0.6*bw);x++) if(!u[y*w+x]){ u[y*w+x]=1; if(m[y*w+x]===1) n++; } return n/all; };
    const near=(q,s)=>keyDist(q,s.color,s.dark), mine=out.filter(s=>s.k>=0&&!s.limit&&s.kind!=='band'&&!s.dark&&(grey?colDist(e.color,s.color)<40:near(e,s)<62&&!L.some(q=>q!==e&&near(q,s)<near(e,s)))), old=mine.filter(s=>s.kind!=='line').flatMap(s=>s.points.map(p=>({...p,x:p.px-x0,y:p.py-y0}))), cN=cover(P), cO=cover(old);
    if(S.debug) (S.ms=S.ms||[]).push([e.name,bw,bh,all,P.length,+cN.toFixed(2),old.length,+cO.toFixed(2),mine.map(s=>s.kind+s.points.length).join()]);
    const many=old.length>2+all/(0.4*F.length); // more points than there is ink for
    if(cN<0.3||cN<0.45&&!many&&mine.length||cN<cO-0.02&&!many||!many&&mine.length&&cN<cO+0.03&&P.length<=old.length&&!mine.some(s=>s.kind==='line')) continue;
    const key='sample-'+id, s0=mine.find(s=>s.kind!=='line')||mine[0]||{id:key,color:e.color,k:200+id,meta:S.seriesMeta[key]||(S.seriesMeta[key]={name:e.name,enabled:true,type:'auto'})}; for(let i=out.length-1;i>=0;i--) if(mine.includes(out[i])) out.splice(i,1);
    out.push({...s0,color:e.color,kind:'markers',sample:e,points:P.map(p=>({px:p.x+x0,py:p.y+y0,eUp:p.eUp,eDown:p.eDown,eLeft:0,eRight:0,bw,bh})).sort((p,q)=>p.px-q.px)}); } }

function extract(){
  if(!S.rgba) return;
  const {W,H,rgba}=S, bx=S.box, m=S.t+1;
  const x0=Math.max(0,bx.L+m), x1=Math.min(W-1,bx.R-m), y0=Math.max(0,bx.T+m), y1=Math.min(H-1,bx.B-m), w=x1-x0+1, h=y1-y0+1, iw=x1-x0;
  if(w<20||h<20) return;
  S.inner={x0,x1,y0,y1};
  const chromaT=+$('#chromaT').value, mergeT=+$('#mergeT').value, minSize=+$('#minArea').value||4, maxPts=Math.max(5,+$('#maxPts').value||200);
  $('#chromaV').textContent=chromaT; $('#mergeV').textContent=mergeT;
  const bg=plotBackground(x0,x1,y0,y1), bgL=0.299*bg[0]+0.587*bg[1]+0.114*bg[2];
  const grid=findGridMask(x0,x1,y0,y1,bg), bd=findBands(x0,x1,y0,y1,bg,grid), skip=bd.mask;
  const {lab,cen}=inkClasses(x0,x1,y0,y1,bg,skip,chromaT,mergeT);
  const defs=cen.map((c,k)=>({id:hex(c.c.map(v=>Math.round(v/24)*24)),color:c.c,k}));
  if($('#dark').checked){ // black and grey ink, without the grid and the tick marks
    const nb=[]; for(let d=1;d<=Math.max(2,Math.min(4,Math.ceil(S.scale)+1));d++) nb.push(-d,d,-d*W,d*W); const K=cen.length, lim=Math.min(bgL-48,205); let n=0; const tick=new Uint8Array(W*H);
    const clear=(cx,cy,rx,ry)=>{ for(let y=Math.max(y0,cy-ry);y<=Math.min(y1,cy+ry);y++) for(let x=Math.max(x0,cx-rx);x<=Math.min(x1,cx+rx);x++) tick[y*W+x]=1; };
    const lenIn=t=>{ return Math.min(TL(),(t.len||0)+2); }, wd=Math.max(2,S.t);
    const thick=(px,py,dx,dy)=>{ const g=wd+3, on=(x,y)=>{ const i=y*W+x; return x>=x0&&x<=x1&&y>=y0&&y<=y1&&S.lum[i]<lim+25&&S.chroma[i]<60; }; return on(px+dx*g,py+dy*g)&&on(px-dx*g,py-dy*g); }; // where a tick runs into a data point, leave the point alone
    for(const t of S.ticksX) if(!t.grid&&t.len-(t.out||0)>=-1){ const p=Math.round(t.p); for(const top of [0,1]){ let L=0; for(;L<TL();L++){ const y=top?y0+L:y1-L, i=y*W+p; if(!(S.lum[i]<lim+25&&S.chroma[i]<60)||(L>3&&thick(p,y,1,0))) break; } if(L&&L<=lenIn(t)+3) clear(p,top?y0:y1,wd,L+1); } }
    for(const t of S.ticksY) if(!t.grid){ const p=Math.round(t.p); for(const rt of [0,1]){ let L=0; for(;L<TL();L++){ const x=rt?x1-L:x0+L, i=p*W+x; if(!(S.lum[i]<lim+25&&S.chroma[i]<60)||(L>3&&thick(x,p,0,1))) break; } if(L&&L<=lenIn(t)+3) clear(rt?x1:x0,p,L+1,wd); } }
    for(let y=y0+3;y<y1-2;y++) for(let x=x0+3;x<x1-2;x++){ const i=y*W+x; if(lab[i]>=0||S.chroma[i]>=chromaT*0.75||S.lum[i]>=lim||grid[i]||skip[i]||tick[i]||inExcl(x,y)) continue;
      if(S.lum[i]>70){ let e=false; for(const d of nb) if(lab[i+d]>=0&&lab[i+d]<K){ e=true; break; } if(e) continue; }
      lab[i]=K; n++; }
    // minor ticks that were not listed: short dark strokes standing on the frame
    if(n>=25) defs.push({id:'dark',color:[40,40,40],k:K,dark:true});
  }
  { const d=defs.find(q=>q.dark); if(d){ let way=null; const b=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let q=0;q<w;q++) if(lab[(y+y0)*W+q+x0]===d.k) b[y*w+q]=1;
      for(const r of S.cal.y&&S.cal.y.segs?[]:textRows(b,w,h).filter(r=>{ const q={x0:r.x0+x0,x1:r.x1+x0,y0:r.y0+y0,y1:r.y1+y0}, k=guardBoxes([q]); if(k.length) { r.x0=q.x0-x0; r.x1=q.x1-x0; } if(k.length&&(way=way||(tracePath(b,new Uint8Array(w*h),w,h,penWidth(b,w,h))||{ch:[]})).ch.length){ const c=way.ch, inn=c.filter(t=>t.x>=r.x0+0.7*r.H&&t.x<=r.x1-0.7*r.H&&t.y>=r.y0&&t.y<=r.y1).length, wd=r.x1-r.x0-1.4*r.H; if(inn>=0.5*wd&&c.length-inn>=1.2*wd&&c.length>=0.3*w) return false; } return k.length; })){ // the letters, and the small signs between and around them
        const C=localBlobs(b,w,h,1).filter(c=>c.x0>=r.x0&&c.x1<=r.x1&&c.y0>=r.y0&&c.y1<=r.y1&&c.y1-c.y0<1.9*r.H); for(const c of C) for(let y=c.y0;y<=c.y1;y++) for(let q=c.x0;q<=c.x1;q++) if(b[y*w+q]) lab[(y+y0)*W+q+x0]=-1;
        const e={x0:Math.min(...C.map(c=>c.x0))+x0-3,x1:Math.max(...C.map(c=>c.x1))+x0+3,y0:Math.min(...C.map(c=>c.y0))+y0-3,y1:Math.max(...C.map(c=>c.y1))+y0+3}; if(!S.autoExcl.some(a=>a.x0===e.x0&&a.y0===e.y0&&a.x1===e.x1)) S.autoExcl.push(e); } } }
  const inkAny=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=(y+y0)*W+x+x0; if(lab[i]>=0||(!skip[i]&&!grid[i]&&maxDiff(rgba,4*i,bg)>45)) inkAny[y*w+x]=1; }
  S.inkMap={bits:inkAny,x0,y0,w,h};
  const A=defs.map(sd=>{ const bits=new Uint8Array(w*h); let n=0; for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(lab[(y+y0)*W+x+x0]===sd.k){ bits[y*w+x]=1; n++; }
    const meta=S.seriesMeta[sd.id]||(S.seriesMeta[sd.id]={name:sd.dark?'black':colorName(sd.color),enabled:true,type:'auto'}); return {sd,meta,bits,n,pts:[],ex:new Uint8Array(w*h)}; });
  try{ for(const a of dropRims(A,bd,w,h,bg)){ A.splice(A.indexOf(a),1); } }catch(e){ console.warn(e); }
  try{ blends(A,w,h); }catch(e){ console.warn(e); }
  if(S.debug) S.dbg={A,w,h,grid,bd,lab,inkAny};
  // colours that hold only curves
  const cover0=new Uint8Array(w*h); for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(inExcl(x+x0,y+y0)) cover0[y*w+x]=1;
  if(!(S.cal.y&&S.cal.y.segs)) for(const a of A) if(a.meta.type!=='markers') try{ const cv=cover0.slice(); for(const b of A) if(b!==a) for(let i=0;i<w*h;i++) if(b.bits[i]) cv[i]=1; for(let i=0;i<w*h;i++) if(inkAny[i]&&!a.bits[i]) cv[i]=1;
    const say=(S.legend||[]).filter(e=>keyDist(e,a.sd.color,a.sd.dark)<45); const only=say.length>0&&say.every(e=>e.symbol&&!e.line)&&a.meta.type==='auto';
    const r=curvesIn(a.bits,cv,w,h,maxPts,{sure:a.meta.type==='line'||(say.length>0&&say.every(e=>e.line&&!e.symbol)),sym:say.some(e=>e.symbol&&!e.line),one:say.filter(e=>e.line).length===1,dark:!!a.sd.dark}); const nl=say.filter(e=>e.line).length; if(r&&r.sym&&nl&&say.some(e=>e.symbol)&&r.L.length>nl) r.L=r.L.slice().sort((p,q)=>q.ink-p.ink).slice(0,nl); if(!r||only&&!(r.L[0].style==='solid'&&r.L[0].fill>0.8||r.part>=0.95&&r.L[0].span>=0.4*w&&!r.sym)) continue; if(!r.sym||a.meta.type==='line'){ a.traced=r.L; a.curve=true; continue; } a.mixed=r; a.all=a.bits; a.allN=a.n; a.bits=r.rest; a.n=r.rest.reduce((t,v)=>t+v,0); }catch(e){ console.warn(e); }
  { const L=A.flatMap(a=>(a.traced||(a.mixed&&a.mixed.L)||[]).map(C=>({a,C}))); for(const a of A) if(!a.traced) for(const {a:o,C} of L){ if(o===a) continue; const add=[], at=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&a.bits[y*w+x]; for(const q of C.ch){ const E=1.5*(C.lw*Math.sqrt(1+(q.m||0)**2)+Math.abs(q.m||0))+3; if(q.n>E+2) continue; let u=q.a-1,v=q.b+1; while(u>q.a-4&&!at(q.x,u)) u--; while(v<q.b+4&&!at(q.x,v)) v++; if(at(q.x,u)&&at(q.x,v)) for(let y=u+1;y<v;y++) add.push(y*w+q.x); else if(Math.abs(q.m||0)>=0.6) for(let y=q.a;y<=q.b;y++){ let l=q.x-1,r=q.x+1; const g=C.lw*1.5+4; while(l>q.x-g&&!at(l,y)) l--; while(r<q.x+g&&!at(r,y)) r++; if(at(l,y)&&at(r,y)&&r-l<=g+2) for(let x=l+1;x<r;x++) add.push(y*w+x); } } for(const i of add) a.bits[i]=1; } }
  // markers
  for(const a of A) if(a.meta.type==='auto'&&!a.sd.dark&&!a.traced&&A.length>1) try{ const o=new Uint8Array(w*h); for(const b of A) if(b!==a) for(let i=0;i<w*h;i++) if(b.bits[i]) o[i]=1; if(coveredCurve(a.bits,o,w,h)){ a.curve=true; if(S.debug) (S.ci=S.ci||[]).push(['covered',a.meta.name]); } }catch(e){ console.warn(e); }
  const findMarks=a=>{ if(a.meta.type==='line'||a.curve) return; const L=markerModel(a.bits,w,h,iw,minSize), dots=a.sd.dark||L?solidDots(a.bits,w,h):null; if(!L&&!dots) return;
    const ink=new Uint8Array(w*h); for(let i=0;i<w*h;i++) if(inkAny[i]&&!a.bits[i]) ink[i]=1; let bm=L?bestMarkers(L,w,h,ink):null; if(dots) bm=mergeDots(bm,dots,w,h); if(S.debug) (S.ci=S.ci||[]).push(['marks',a.meta.name,L?1:0,bm?bm.r.pts.length:0,bm?[bm.M.T.bw,bm.M.T.bh]:0]); if(!bm||bm.r.pts.length<2) return; const {M,r}=bm;
    { const rest=a.bits.slice(); for(let i=0;i<w*h;i++) if(r.used[i]) rest[i]=0; const q=bestPath(rest,w,h); let m=0; for(let i=0;i<w*h;i++) m+=rest[i]; // 'markers' no thicker than the curve they sit on are the curve
      if(!a.mixed&&q&&q.span>=0.25*w&&q.ink>=0.5*m&&q.th>=0.62*Math.min(M.T.bh,M.T.bw)) return; }
    { const q=bestPath(a.bits,w,h), s=Math.min(M.T.bw,M.T.bh), e=median(r.pts.map(p=>p.e)); // a continuous curve of about the marker's own thickness has no markers
      if(!a.mixed&&q&&!M.T.thin&&q.span>=0.2*w&&q.fill>=0.75&&q.ink>=0.5*a.n&&((s<1.75*q.t20&&e<0.8)||(s<1.35*q.t50&&q.t50<1.5*q.t20&&e<0.9))) return; }
    if(!a.mixed&&!M.T.thin&&stripOfLine(M.T.P)){ const q=bestPath(a.bits,w,h); if(q&&q.span>=0.2*w&&q.fill>=0.75&&stripOfLine(M.T.P)<=1.5*q.t50) return; } // the 'symbol' is a straight piece of the curve
    if(Math.max(M.T.bw,M.T.bh)<=Math.max(6,0.011*w)&&r.pts.length>140) return; // a dotted curve
    if(!bm.dots&&(a.sd.dark||r.pts.length>=8)) tidyMarkers(M,r,w,h,a.bits); a.T=M.T; a.pts=r.pts; a.body=r.used; a.sc=M.sc;
    if(a.sd.dark){ const nt=(T,v,o)=>T.some(t=>Math.abs(t.p-o-v)<=3.5); a.pts=a.pts.filter(p=>!((p.y<9||p.y>h-10)&&nt(S.ticksX,p.x,x0))&&!((p.x<9||p.x>w-10)&&nt(S.ticksY,p.y,y0))); if(dots) a.pts=dropFalseDots(a.pts,a.bits,w,h); } };
  for(const a of A){ findMarks(a); if(a.mixed&&a.pts.length<3){ const r=a.mixed; a.pts=[]; a.T=a.body=null; a.mixed=null; a.bits=a.all; a.n=a.allN; if(r.part>=0.86){ a.traced=r.L; a.curve=true; } else findMarks(a); } try{ underLine(a,w,h); }catch(e){ console.warn(e); } }
  for(const a of A){ if(a.sd.dark||a.pts.length||a.curve||a.meta.type==='line'||!A.some(b=>b.sd.dark)) continue; const c=crossTicks(a.bits,w,h); if(!c||c.pts.length<4) continue;
    const bw=median(c.pts.map(p=>p.cx1-p.cx0+1)),bh=median(c.pts.map(p=>p.cy1-p.cy0+1)); if(Math.max(bw,bh)>0.05*w||bh>1.6*bw||bw>1.6*bh) continue; a.T={bw,bh,thin:true,P:[],q:1}; a.pts=c.pts.map(p=>({...p,bw,bh})); a.early=true; a.body=new Uint8Array(w*h); for(const p of a.pts) for(let y=p.cy0;y<=p.cy1;y++) for(let x=p.cx0;x<=p.cx1;x++) if(a.bits[y*w+x]) a.body[y*w+x]=1; }
  const onBar=p=>A.some(b=>!b.sd.dark&&b.pts.some(q=>{ if(Math.abs(q.x-p.x)>3||Math.abs(q.y-p.y)<2) return false; const s=p.y<q.y?1:-1,n=Math.abs(q.y-p.y); let k=0; for(let t=0;t<n;t++){ const y=Math.round(p.y+s*t); for(let d=-1;d<=1;d++) if(inkAny[y*w+Math.min(w-1,Math.max(0,Math.round(q.x)+d))]){ k++; break; } } return k>=0.88*n; }));
  // dark outlines around coloured markers are not a series of their own
  for(const a of A) for(const b of A){ if(a===b||!a.pts.length||!b.pts.length||a.gone||b.gone) continue; if(!(a.sd.dark||a.n<b.n*0.8)||(b.sd.dark)) continue; const s=0.3*Math.max(a.T.bw,a.T.bh)+1; const same=a.pts.filter(p=>b.pts.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<s)).length;
    if(same>=0.7*a.pts.length){ if(a.pts.length>b.pts.length+1&&a.sd.dark){ b.pts=a.pts; b.T=a.T; b.body=a.body; } a.gone=true; a.pts=[]; for(let i=0;i<w*h;i++) if(b.body[i]) a.ex[i]=1; } }
  for(const a of A) if(!a.sd.dark&&!a.gone&&!a.early&&a.pts.length>=6) try{ const D=0.5*Math.max(a.T.bw,a.T.bh), seen=a.pts.slice(); a.pts=seen.concat(hiddenMarkers(a,inkAny,w,h).filter(p=>!seen.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<D))); }catch(e){ console.warn(e); }
  // error bars
  const bodies=new Uint8Array(w*h);
  for(const a of A.slice().sort((p,q)=>(p.sd.dark?1:0)-(q.sd.dark?1:0))){ if(!a.pts.length) continue;
    { let n=0; const keep=a.pts.filter(p=>{ let u=0,t=0; for(let d=-2;d<=2;d++) for(let c=-2;c<=2;c++){ const i=(Math.round(p.y)+d)*w+Math.round(p.x)+c; if(a.bits[i]){ t++; if(a.ex[i]) u++; } } return !(t&&u>=0.5*t); }); if(keep.length<0.6*a.pts.length||keep.length<2){ a.pts=[]; a.wasBars=true; continue; } a.pts=keep; }
    if(a.sd.dark){ // dark 'markers' standing on a line of ink that runs through a coloured marker are pieces of its error bar
      const free=a.pts.filter(p=>!onBar(p)); if(free.length<=0.5*a.pts.length){ a.pts=[]; a.wasBars=true; continue; } }
    bodies.fill(0); for(let i=0;i<w*h;i++) if(a.body[i]) bodies[i]=1;
    const ink=new Uint8Array(w*h); let best=null;
    for(const b of A){ for(let i=0;i<w*h;i++) ink[i]=inkAny[i]&&!b.bits[i]?1:0; const R=followBars(a,b.bits,w,h,ink,bodies), hh=a.T.bh/2, hw=a.T.bw/2;
      const long=(r,s)=>r.len>=s+Math.max(2,0.2*s); let ny=0,nx=0,cp=0; const rx=[]; R.forEach(r=>{ if(long(r[0],hh)||long(r[1],hh)) ny++; if(long(r[2],hw)&&long(r[3],hw)){ nx++; rx.push(r[2].len,r[3].len); } if(r[2].cap&&r[3].cap) cp++; });
      const N=a.pts.length, tw=median(R.flatMap(r=>r.filter(q=>q.w).map(q=>q.w)))||1; let okY=ny>=Math.max(2,0.35*N)&&tw<=Math.max(5,0.6*a.T.bw); rx.sort((p,q)=>p-q); const mx=rx.length?rx[rx.length>>1]:0;
      const okX=nx>=Math.max(2,0.5*N)&&(cp>=0.3*N||rx.filter(v=>Math.abs(v-mx)<=0.3*mx+2).length>=0.7*rx.length);
      const ln=R.map(r=>Math.max(r[0].len,r[1].len)).sort((p,q)=>p-q)[N>>1]||0; const sc=(okY?ny:0)+(okX?nx:0)+(a===b?0.15*N:0)+(okY?0.5*N*Math.min(1,Math.max(0,ln/hh-1)/2):0); if((okY||okX)&&(!best||sc>best.sc)) best={sc,b,R,okY,okX,tw}; }
    if(!best) continue; a.bar=best; const {b,R,okY,okX,tw}=best, hh=a.T.bh/2, hw=a.T.bw/2;
    a.pts.forEach((p,k)=>{ const r=R[k], X=Math.round(p.x),Y=Math.round(p.y); const mark=(xa,xb,ya,yb)=>{ for(let y=Math.max(0,ya);y<=Math.min(h-1,yb);y++) for(let x=Math.max(0,xa);x<=Math.min(w-1,xb);x++) b.ex[y*w+x]=1; }; const g=Math.ceil(tw/2)+1;
      let c=0; if(okY){ if(r[0].len){ p.eUp=r[0].len; mark(X-g,X+g,Y-Math.ceil(r[0].raw)-1,Y); if(r[0].cap) mark(X-r[0].cw,X+r[0].cw,Y-r[0].raw-2,Y-r[0].raw+r[0].cap); } if(r[1].len){ p.eDown=r[1].len; mark(X-g,X+g,Y,Y+Math.ceil(r[1].raw)+1); if(r[1].cap) mark(X-r[1].cw,X+r[1].cw,Y+r[1].raw-r[1].cap,Y+r[1].raw+2); } }
      if(okX){ if(r[2].len){ p.eLeft=r[2].len; mark(X-r[2].raw-1,X,Y-g,Y+g); if(r[2].cap) mark(X-r[2].raw-1,X-r[2].raw+r[2].cap,Y-r[2].cw,Y+r[2].cw); } if(r[3].len){ p.eRight=r[3].len; mark(X,X+r[3].raw+1,Y-g,Y+g); if(r[3].cap) mark(X+r[3].raw-r[3].cap,X+r[3].raw+1,Y-r[3].cw,Y+r[3].cw); } } }); }
  for(const a of A) if(a.bar&&a.bar.okY&&a.pts.filter(p=>p.capU&&p.capD).length<0.4*a.pts.length) for(const p of a.pts){ if(!p.eUp&&p.capU) p.eUp=p.capU; if(!p.eDown&&p.capD) p.eDown=p.capD; }
  const endPoints=()=>{ for(const a of A) if(a.bar&&a.bar.okY&&a.pts.length>=4) a.pts=a.pts.filter(p=>!((p.eUp||0)<=5||(p.eDown||0)<=5)||!a.pts.some(q=>q!==p&&Math.abs(q.x-p.x)<=2.5&&(q.eUp||0)>5&&(q.eDown||0)>5&&(p.y>q.y?(p.eUp||0)>=p.y-q.y+0.6*q.eUp&&p.y<=q.y+q.eDown+4:(p.eDown||0)>=q.y-p.y+0.6*q.eDown&&p.y>=q.y-q.eUp-4))); }; endPoints();
  for(const a of A) if(a.bar&&a.bar.okY&&!a.sd.dark&&a.pts.length>=6&&A.some(b=>b!==a&&!b.sd.dark&&b.pts.length)) try{ behindBars(a,inkAny,w,h); }catch(e){ console.warn(e); }
  endPoints();
  for(const a of A) if(a.bar&&a.bar.okY){ for(const p of a.pts) if(p.lump>2){ p.eUp=p.eUp||p.lump; p.eDown=p.eDown||p.lump; } }
  for(const a of A) if(a.bar&&!a.bar.okX&&!a.T.thin){ // only some of the points may carry a horizontal bar (bin width)
    const hw=a.T.bw/2, q=[]; a.pts.forEach((p,k)=>{ const r=a.bar.R[k]; if(r&&r[2].end==='bg'&&r[3].end==='bg'&&r[2].len>=hw+1.5&&r[3].len>=hw+1.5&&!a.pts.some(o=>o!==p&&Math.abs(o.x-p.x)<1.7*a.T.bw&&Math.abs(o.y-p.y)<0.6*a.T.bh)&&r[2].len<0.06*w&&r[3].len<0.06*w){ const m=Math.min(r[2].len,r[3].len); if(a.pts.some(o=>o!==p&&Math.abs(o.x-p.x)<a.T.bw+m&&(Math.abs(o.y-(o.eUp||0)-p.y)<4||Math.abs(o.y+(o.eDown||0)-p.y)<4))) return; if(Math.max(r[2].len,r[3].len)<=1.35*m+2) q.push([p,r,r[2].len,r[3].len]); else q.push([p,r,m,m]); } }); // two bars that touch: the free side gives the length
    if(S.debug) a.xb=q.length;
    if(q.length>=Math.max(4,0.1*a.pts.length)) for(const [p,r,l1,l2] of q){ p.eLeft=l1; p.eRight=l2; const X=Math.round(p.x),Y=Math.round(p.y); for(let y=Math.max(0,Y-3);y<=Math.min(h-1,Y+3);y++) for(let c=Math.max(0,Math.round(X-l1-2));c<=Math.min(w-1,X+l2+2);c++) a.bar.b.ex[y*w+c]=1; } }
  for(const a of A){ if(!(a.T&&a.T.thin&&a.pts.length)||a.early) continue; let n=0; const bd2=dilate1(a.body,w,h); for(let i=0;i<w*h;i++) if(a.bits[i]&&!a.ex[i]&&!bd2[i]) n++; const c=crossTicks(a.bits,w,h)||barTicks(a.bits,w,h); if(c&&c.pts.length>a.pts.length&&n>0.2*a.n){ a.pts=c.pts; a.cross=true; } }
  for(const a of A) if(a.pts.some(p=>p.faint)&&a.pts.filter(p=>p.eUp||p.eDown).length>=0.8*a.pts.length) a.pts=a.pts.filter(p=>!(p.faint&&!p.eUp&&!p.eDown)); // thin and without a bar, where the others have one
  for(const a of A) if(a.sd.dark&&a.pts.length) try{ a.pts=dropTicks(dropLetters(a.pts,a.bits,w,h),w,h); }catch(e){ console.warn(e); }
  for(const a of A) if(a.T&&!a.T.thin&&a.pts.length>=5&&!a.gone&&a.bar&&a.bar.okY){ // two symbols on one error bar: the one nearer to its middle stays
    const D=[], Q=[]; a.pts.forEach((p,i)=>{ for(let j=i+1;j<a.pts.length;j++){ const q=a.pts[j]; if(Math.abs(p.x-q.x)>Math.max(3,0.2*a.T.bw)||Math.abs(p.y-q.y)>0.95*a.T.bh) continue; const t1=p.y-(p.eUp||0),t2=q.y-(q.eUp||0),b1=p.y+(p.eDown||0),b2=q.y+(q.eDown||0); if(Math.abs(t1-t2)>3.5&&Math.abs(b1-b2)>3.5) continue; const t=Math.min(t1,t2), b=Math.max(b1,b2), f=z=>Math.abs(z.y-t-(b-z.y)), k=f(p)<=f(q)?p:q; D.push(k===p?q:p); Q.push([k,t,b]); } });
    if(D.length&&D.length<=Math.max(1,0.2*a.pts.length)){ for(const [k,t,b] of Q){ k.eUp=k.y-t; k.eDown=b-k.y; } a.pts=a.pts.filter(p=>!D.includes(p)); } }
  for(const a of A) if(a.T&&!a.T.thin&&a.pts.length>=5&&!a.gone){ // one symbol read twice: the reading with the longer bar, or the better fit, stays
    const d=0.62*Math.min(a.T.bw,a.T.bh), bar=p=>(p.eUp||0)+(p.eDown||0), D=[], on=a.all||a.bits; a.pts.forEach((p,i)=>{ for(let j=i+1;j<a.pts.length;j++){ const q=a.pts[j], e=Math.hypot(p.x-q.x,p.y-q.y); if(e>=d) continue; const o=bar(p)>bar(q)+2?q:bar(q)>bar(p)+2?p:(p.e||0)<=(q.e||0)?q:p, k=o===q?p:q;
        let n=0,m=0; for(const v of a.T.P){ const X=Math.round(o.x-k.x)+v[0], Y=Math.round(o.y-k.y)+v[1]; if(a.T.P.some(z=>z[0]===X&&z[1]===Y)) continue; const x=(k.ax??Math.round(k.x))+X, y=(k.ay??Math.round(k.y))+Y; m++; if(x>=0&&y>=0&&x<w&&y<h&&on[y*w+x]) n++; }
        if(S.debug) (S.ci=S.ci||[]).push(['twice',a.meta.name,+e.toFixed(1),+d.toFixed(1),m,n,a.T.P.length,Math.round(p.x),Math.round(p.y),Math.round(q.x),Math.round(q.y)]); if(e<0.3*d||!(m>=0.12*a.T.P.length&&n>=0.93*m)) D.push(o); } }); if(D.length&&D.length<=Math.max(1,0.2*a.pts.length)) a.pts=a.pts.filter(p=>!D.includes(p)); }
  // what the markers and bars do not explain: bar-only series, curves
  const out=[];
  const P=(p)=>({px:p.x+x0,py:p.y+y0,eUp:p.eUp||0,eDown:p.eDown||0,eLeft:p.eLeft||0,eRight:p.eRight||0,bw:p.bw,bh:p.bh,sym:p.sym});
  for(const a of A) if(a.T) for(const p of a.pts){ p.bw=p.bw||a.T.bw; p.bh=p.bh||a.T.bh; }
  const lineSets=(a,from)=>a.lineSet.forEach((C,k)=>{ const z=k+from, id=z?a.sd.id+'-line'+(z+1):a.sd.id, mt=z?(S.seriesMeta[id]||(S.seriesMeta[id]={name:a.meta.name+' line'+(from&&!k?'':' '+(k+1)),enabled:true,type:'auto',child:true})):a.meta; out.push({...a.sd,id,meta:mt,kind:'line',style:C.style,lw:C.lw,ink:C.ink*C.lw,points:C.pts.map(p=>({px:p.x+x0,py:p.y+y0,eUp:0,eDown:0,eLeft:0,eRight:0}))}); });
  for(const a of A){ const {sd,meta}=a, rest=a.bits.slice(); let nr=0; const near=a.body?dilate1(dilate1(a.body,w,h),w,h):null; for(let i=0;i<w*h;i++){ if(rest[i]&&(a.ex[i]||(near&&near[i]))) rest[i]=0; if(rest[i]) nr++; }
    if(a.cross) for(const c of a.pts) for(let y=Math.max(0,Math.floor(c.y-c.eUp-4));y<=Math.min(h-1,c.y+c.eDown+4);y++) for(let x=Math.max(0,Math.floor(c.cx0??c.x-c.bw/2-1));x<=Math.min(w-1,c.cx1??c.x+c.bw/2+1);x++) if(rest[y*w+x]){ rest[y*w+x]=0; nr--; }
    const base={...sd,meta}; const lines=[];
    if(a.traced){ a.lineSet=a.traced; lineSets(a,0); continue; }
    if(a.mixed){ const bars=a.pts.some(p=>p.eUp||p.eDown||p.eLeft||p.eRight), L=a.mixed.L, one=joinsPoints(a,L,w);
      if(a.pts.length&&!a.gone) out.push({...base,kind:one&&!bars?'line+markers':'markers',points:a.pts.map(P).sort((p,q)=>p.px-q.px)}); if(!one){ a.lineSet=L; lineSets(a,out.some(q=>q.k===sd.k)?1:0); } continue; }
    if(!a.pts.length&&!a.gone&&!a.curve&&meta.type!=='line'&&nr>=0.5*a.n){ const t=barTicks(rest,w,h)||crossTicks(rest,w,h); if(t&&!(sd.dark&&t.pts.filter(onBar).length>0.5*t.pts.length)){ a.pts=t.pts; for(const c of t.pts) for(let y=Math.max(0,Math.floor(c.y-c.eUp-4));y<=Math.min(h-1,c.y+c.eDown+4);y++) for(let x=Math.max(0,Math.floor(c.x-c.bw/2-1));x<=Math.min(w-1,c.x+c.bw/2+1);x++) if(rest[y*w+x]){ rest[y*w+x]=0; nr--; } } }
    if(sd.dark&&meta.type!=='markers') nr-=dropText(rest,w,h);
    let limits=null; if(sd.dark&&a.bar&&a.bar.okY&&a.pts.length>=4){ // a capped bar without a dot: only a limit was drawn
      const cw=2*a.T.bw, L=[]; if(S.debug) S.dbg.lb=localBlobs(rest,w,h,20).map(c=>[c.x0+x0,c.x1+x0,c.y0+y0,c.y1+y0,c.n]); for(const c of localBlobs(rest,w,h,20)){ const bw=c.x1-c.x0+1,bh=c.y1-c.y0+1; if(bh<0.06*h||bw>1.6*cw||bw<5) continue; const wid=[],mid=[]; for(let y=c.y0;y<=c.y1;y++){ let n=0,s=0; for(let q=c.x0;q<=c.x1;q++) if(rest[y*w+q]){ n++; s+=q; } wid.push(n); mid.push(n?s/n:0); }
        const sw=wid.slice().sort((p,q)=>p-q)[wid.length>>1]; if(sw>0.4*a.T.bw+3||wid.filter(n=>n>sw+3).length>0.25*bh+6) continue; const cap=v=>{ let n=0; while(n<v.length&&n<4*sw&&v[n]>=sw+4) n++; return n; }; let top=cap(wid); if(!top) for(let s=1;s<=3&&!top;s++){ const n=cap(wid.slice(s)); if(n&&n<=2.5*sw) top=2*s+n; } const bot=cap(wid.slice().reverse()); if(!top&&!bot) continue; if(a.pts.some(p=>p.x>c.x0-1&&p.x<c.x1+1&&Math.abs(p.x-(c.x0+c.x1)/2)<4||Math.abs(p.x-(c.x0+c.x1)/2)<0.75*a.T.bw+2&&p.y>c.y0-0.6*a.T.bh&&p.y<c.y1+0.6*a.T.bh)) continue;
        const m=median(mid.filter((_,k)=>wid[k]<=sw+1&&wid[k]>0)); L.push({x:m,y:c.y0+(top?(top-1)/2:0),eDown:bh-1-(top?(top-1)/2:0)-(bot?(bot-1)/2:0),bw:3,bh:3}); for(let y=c.y0;y<=c.y1;y++) for(let q=c.x0;q<=c.x1;q++) if(rest[y*w+q]){ rest[y*w+q]=0; nr--; } }
      if(L.length&&L.length<=0.6*a.pts.length) limits=L; }
    if(a.pts.length>=3&&!a.gone&&!limits&&meta.type!=='markers'&&nr>=Math.max(24,0.02*a.n)&&!(S.cal.y&&S.cal.y.segs)){ let r=null; try{ const cv=cover0.slice(); for(let i=0;i<w*h;i++) if((inkAny[i]&&!rest[i])||(near&&near[i])||a.ex[i]) cv[i]=1; r=curvesIn(rest,cv,w,h,maxPts,{sure:true,after:true,dark:!!sd.dark}); }catch(e){ console.warn(e); }
      if(r){ const L=r.L.filter(C=>C.span>=0.25*w&&C.fill>=0.3&&smooth(C,w)); if(L.length&&L.reduce((t,C)=>t+C.ink*C.lw,0)>=0.35*nr){ const bars=a.pts.some(p=>p.eUp||p.eDown||p.eLeft||p.eRight), one=joinsPoints(a,L,w); out.push({...base,kind:one&&!bars?'line+markers':'markers',points:a.pts.map(P).sort((p,q)=>p.px-q.px)}); if(!one){ a.lineSet=L; lineSets(a,1); } a.mixed=a.mixed||{L}; continue; } } }
    const had=a.pts.length; let joined=false;
    if(meta.type!=='markers') for(let k=0;k<(had?1:4);k++){ if(nr<Math.max(24,0.02*a.n)) break; let q=bestPath(rest,w,h); if(!q) break; try{ q=cutHop(q,rest,w,h); }catch(e){ console.warn(e); }
      const solid=q.span>=(had||k||sd.dark?0.25:0.1)*w&&q.fill>=(k||had?0.4:0.28)&&q.jump<=0.25*q.span+6&&q.ink>=(k?0.3:0.35)*nr;
      const arc=q.ch.reduce((t,c,i)=>i?t+Math.hypot(c.x-q.ch[i-1].x,(c.a+c.b-q.ch[i-1].a-q.ch[i-1].b)/2):0,0), steep=k>0&&!had&&!sd.dark&&arc>=0.3*w&&q.span>=0.06*w&&q.fill>=0.7&&q.ink>=0.6*nr&&q.jump<=0.25*q.span+6; // the other branch of a curve that turns back
      if(!solid&&!steep&&!(meta.type==='line'&&k===0)) break;
      if(had){ let on=0,t=0; const s=a.T?a.T.bh/2:4; for(const p of a.pts){ let l=null,r=null; for(const c of q.ch){ if(c.x<=p.x) l=c; else { r=c; break; } } if(!l||!r) continue; t++; const f=(p.x-l.x)/Math.max(1,r.x-l.x), y=(l.a+l.b)/2+f*((r.a+r.b)/2-(l.a+l.b)/2); if(Math.abs(y-p.y)<=0.8*s+2) on++; } if(t>=0.5*had&&on>=0.7*t){ const X=a.pts.map(p=>p.x), over=Math.max(Math.min(...X)-q.ch[0].x,0)+Math.max(q.ch[q.ch.length-1].x-Math.max(...X),0); if(!(a.bar&&a.bar.okY&&q.fill>=0.6&&over>=0.05*w)){ joined=true; break; } } } // a curve that goes on beyond the first and last point is a curve of its own
      if(had&&a.bar&&a.bar.okY&&!sd.dark){ const r=ragged(q,a,w); if(S.debug) (S.rg=S.rg||[]).push([meta.name,r]); if(r.n>=8&&r.bad>=0.6&&(r.col>=0.75||r.fill<0.55)) break; } // left-over pieces of error bars, not a curve
      if(had&&sd.dark&&!a.gone&&leftover(q,a,A,w)) break;
      lines.push(q); for(const c of q.ch) for(let y=Math.max(0,c.a-2);y<=Math.min(h-1,c.b+2);y++) for(let x=Math.max(0,c.x-1);x<=Math.min(w-1,c.x+1);x++) if(rest[y*w+x]){ rest[y*w+x]=0; nr--; } }
    if(a.pts.length&&!a.gone){ const bars=a.pts.some(p=>p.eUp||p.eDown||p.eLeft||p.eRight); out.push({...base,kind:joined&&!bars?'line+markers':'markers',points:a.pts.map(P).sort((p,q)=>p.px-q.px)}); }
    if(limits){ const id=sd.id+'-limits', mt=S.seriesMeta[id]||(S.seriesMeta[id]={name:meta.name+' limits',enabled:true,type:'auto',child:true}); out.push({...sd,id,meta:mt,kind:'markers',limit:true,points:limits.map(P).sort((p,q)=>p.px-q.px)}); }
    lines.forEach((q,k)=>{ const first=!out.some(s=>s.k===sd.k), id=first?sd.id:sd.id+'-line'+(k||''); const mt=first?meta:(S.seriesMeta[id]||(S.seriesMeta[id]={name:meta.name+' line'+(k?' '+(k+1):''),enabled:true,type:'auto',child:true})); out.push({...sd,id,meta:mt,kind:'line',points:behindSymbols(tidyCurve(pathPoints(q,x0,y0,maxPts,iw),A,x0,y0,w),A,x0,y0,w)}); }); }
  for(const b of bd.bands){ const id='band-'+hex(b.c.map(v=>Math.round(v/16)*16)); const meta=S.seriesMeta[id]||(S.seriesMeta[id]={name:colorName(b.c.map((v,k)=>Math.max(0,bg[k]-2.6*(bg[k]-v))))+' band',enabled:true,type:'auto',child:true});
    const step=Math.max(1,Math.ceil(b.full.length/maxPts)), q=b.full.filter((_,i)=>i%step===0||i===b.full.length-1);
    out.push({id,color:b.c,k:-9,kind:'band',meta,cov:b.cov,band:q.map(p=>({px:p.px,lo:p.lo-0.5,hi:p.hi+0.5})),points:q.map(p=>({px:p.px,py:(p.lo+p.hi)/2,eUp:(p.hi-p.lo+1)/2,eDown:(p.hi-p.lo+1)/2,eLeft:0,eRight:0}))}); }
  { const a=A.find(q=>q.sd.dark), c=S.cal.y; if(a&&c&&c.segs){ const T=stackedSets(a.bits,w,h,x0,y0,c); if(T.length>=2){ for(let i=out.length-1;i>=0;i--) if(out[i].dark) out.splice(i,1);
      T.forEach((t,j)=>{ const id='set'+(j+1), mt=S.seriesMeta[id]||(S.seriesMeta[id]={name:(j+1)+' '+t.name,enabled:true,type:'auto',child:true}); if(!mt.enabled) return; out.push({...a.sd,id,meta:mt,kind:'markers',shift:t.shift,limit:true,plain:true,points:t.pts.map(q=>({px:q.x+x0,py:q.y+y0,eUp:q.eUp,eDown:q.eDown,eLeft:0,eRight:0,bw:2*q.r,bh:2*q.r}))}); }); } } }
  { const a=A.find(q=>q.sd.dark), c=S.cal.y; if(a&&!a.traced&&!(c&&c.segs)&&a.meta.type==='auto'&&!A.some(q=>!q.sd.dark&&q.pts.length)){ const T=kindSets(a.bits,w,h); if(T&&T.length>=2){ for(let i=out.length-1;i>=0;i--) if(out[i].dark&&out[i].kind!=='line') out.splice(i,1);
      T.forEach(t=>{ const id='kind-'+t.name, mt=S.seriesMeta[id]||(S.seriesMeta[id]={name:t.name,enabled:true,type:'auto',child:true}); out.push({...a.sd,id,meta:mt,kind:'markers',limit:true,plain:true,points:t.pts.map(q=>({px:q.x+x0,py:q.y+y0,eUp:q.eUp,eDown:q.eDown,eLeft:0,eRight:0,bw:2*q.r,bh:2*q.r}))}); }); } } }
  if(!(S.cal.y&&S.cal.y.segs)) for(const a of A){ const mine=out.filter(s=>s.k===a.sd.k&&!String(s.id).startsWith('kind-')); if(a.traced||a.mixed||a.meta.type!=='auto'||!mine.length||a.T&&a.pts.length>=4&&a.T.q>=0.85&&Math.min(a.T.bw,a.T.bh)>=0.014*w||(a.sd.dark&&!(mine.some(s=>s.kind==='markers')&&A.filter(q=>!q.sd.dark&&out.some(s=>s.k===q.sd.k)).length>=2))||mine.some(s=>s.kind==='band')) continue; { const B=mine.filter(s=>s.kind==='markers').flatMap(s=>s.points), sz=median(B.map(p=>p.bh||p.bw||8)); if(B.length&&(B.filter(p=>(p.eUp||0)+(p.eDown||0)>1.8*sz).length>0.3*B.length||B.length>=4&&B.filter(p=>p.eUp>0.6*sz&&p.eDown>0.6*sz).length>=0.6*B.length)) continue; } let L=null, LL=null; try{ L=dashCurve(a.bits,w,h); if(!L) { LL=dashSplit(a.bits,w,h); if(LL) L=LL[0]; } }catch(e){ console.warn(e); } if(S.debug) (S.dc=S.dc||[]).push([a.meta.name,L&&L.length]); if(!L) continue;
    const i=out.indexOf(mine[0]); for(let j=out.length-1;j>=0;j--) if(mine.includes(out[j])) out.splice(j,1); (LL||[L]).slice().reverse().forEach((L,r,all)=>{ const z=all.length-1-r, id=z?a.sd.id+'-line'+(z+1):a.sd.id, mt=z?(S.seriesMeta[id]||(S.seriesMeta[id]={name:a.meta.name+' line '+(z+1),enabled:true,type:'auto',child:true})):a.meta; out.splice(Math.min(i,out.length),0,{...a.sd,id,meta:mt,kind:'line',points:L.map(p=>({px:p.x+x0,py:p.y+y0,eUp:0,eDown:0,eLeft:0,eRight:0}))}); }); }
  { const a=A.find(q=>q.sd.dark), M=a&&out.find(s=>s.dark&&s.kind==='markers'&&!s.limit); if(a&&M&&!(S.cal.y&&S.cal.y.segs)&&a.meta.type==='auto'&&M.points.length>=4&&M.points.length<=60){ let F=[]; try{ F=fanLines(a.bits,w,h,out.filter(s=>s.dark&&s.kind==='markers'&&!/-limits$/.test(s.id)).flatMap(s=>s.points.map(p=>({...p,x:p.px-x0,y:p.py-y0}))),S.excl.map(r=>({x0:r.x0-x0,x1:r.x1-x0,y0:r.y0-y0,y1:r.y1-y0}))); }catch(e){ console.warn(e); }
    if(F.length){ const end=Math.max(...F.map(q=>q.x1))+x0; for(let i=out.length-1;i>=0;i--) if(out[i].dark&&out[i].kind==='line') out.splice(i,1); else if(/-limits$/.test(out[i].id||'')){ out[i].points=out[i].points.filter(p=>p.px<=end); if(!out[i].points.length) out.splice(i,1); }
      F.forEach((q,k)=>{ const id=a.sd.id+'-fan'+(k+1), mt=S.seriesMeta[id]||(S.seriesMeta[id]={name:a.meta.name+' line '+(k+1),enabled:true,type:'auto',child:true}), P=[]; for(let i=0;i<=80;i++){ const X=q.x0+(q.x1-q.x0)*i/80; P.push({px:X+x0,py:q.at(X)+y0,eUp:0,eDown:0,eLeft:0,eRight:0}); } out.push({...a.sd,id,meta:mt,kind:'line',points:P}); }); } } }
  for(let i=out.length-1;i>=0;i--){ const s=out[i]; if(s.kind!=='line'||!s.lw) continue; const f=out.some(t=>{ if(t===s||t.kind!=='line'||t.k===s.k||!t.lw||t.lw<1.25*s.lw&&t.ink<2.5*s.ink) return false; const y=interp(t.points.map(p=>({x:p.px,y:p.py}))); let n=0; for(const p of s.points){ const v=y(p.px); if(v!==null&&Math.abs(v-p.py)<=0.5*(t.lw+s.lw)+1.5) n++; } return n>=0.8*s.points.length; }); if(f) out.splice(i,1); } // the soft rim of a thicker curve in another colour
  { // where bands overlap, their edges and slivers look like lines: a line on the edge of a band, or inside one with a colour that the legend does not know, is none
    const Bd=out.filter(s=>s.kind==='band'&&s.points.length>5).map(s=>({cov:s.cov,lo:interp(s.points.map(p=>({x:p.px,y:p.py+p.eDown}))),hi:interp(s.points.map(p=>({x:p.px,y:p.py-p.eUp})))})), Lg=(S.legend||[]).filter(e=>e.color); if(Bd.length) for(let i=out.length-1;i>=0;i--){ const s=out[i]; if(s.kind!=='line'||s.points.length<5) continue; const known=Lg.some(e=>e.line&&keyDist(e,s.color,s.dark)<62); let edge=0,inn=0; for(const p of s.points){ let a=false,b=false; for(const q of Bd){ const l=q.lo(p.px),u=q.hi(p.px); if(l===null||u===null) continue; if((Math.abs(p.py-l)<=3.2||Math.abs(p.py-u)<=3.2)&&!(q.cov&&q.cov.has(Math.round(p.px)))) a=true; if(p.py<=l+3&&p.py>=u-3) b=true; } if(a) edge++; if(b) inn++; }
      if(!known&&(edge>=0.6*s.points.length||Lg.length>=2&&inn>=0.6*s.points.length)) out.splice(i,1); } }
  // a dashed guide line that stands straight up or lies flat is not a row of data points
  for(let i=out.length-1;i>=0;i--){ const s=out[i]; if(s.kind!=='markers'||s.limit) continue; const q=dropGuides(s.points,h); if(q.length<s.points.length){ if(q.length<3) out.splice(i,1); else s.points=q; } }
  for(let i=out.length-1;i>=0;i--){ const s=out[i]; if(s.kind!=='markers'||s.limit||s.points.length<6) continue; const X=s.points.map(p=>p.px), Y=s.points.map(p=>p.py), sx=Math.max(...X)-Math.min(...X), sy=Math.max(...Y)-Math.min(...Y); if(sx<=2.5&&sy>0.3*h){ const y=Y.slice().sort((a,b)=>a-b), d=y.slice(1).map((v,k)=>v-y[k]), m=median(d); if(d.filter(v=>Math.abs(v-m)<0.3*m+1).length>=0.7*d.length) out.splice(i,1); } }
  // where a curve crosses an error bar, the crossing can be taken for a marker; a real marker holds much more of its own colour
  for(const s of out){ if(s.kind!=='markers'||s.limit||s.points.length<5||!s.color||!S.rgba) continue; const bh=median(s.points.map(p=>p.bh||0)), r=Math.max(3,0.55*(bh||8)), r2=r*r;
    const own=s.points.map(p=>{ let n=0; for(let y=Math.max(0,Math.round(p.py-r));y<=Math.min(S.H-1,Math.round(p.py+r));y++) for(let x=Math.max(0,Math.round(p.px-r));x<=Math.min(S.W-1,Math.round(p.px+r));x++){ if((x-p.px)**2+(y-p.py)**2>r2) continue; const j=4*(y*S.W+x); if(colDist([S.rgba[j],S.rgba[j+1],S.rgba[j+2]],s.color)<80) n++; } return n; }), m=median(own);
    if(m<8) continue; const keep=s.points.filter((p,k)=>own[k]>=0.45*m); if(keep.length<s.points.length&&keep.length>=0.6*s.points.length) s.points=keep; }
  try{ bySample(out,bg,x0,x1,y0,y1); }catch(e){ console.warn(e); }
  try{ openSample(out,bg,x0,x1,y0,y1); }catch(e){ console.warn(e); }
  try{ manySamples(out,bg,x0,x1,y0,y1); }catch(e){ console.warn(e); }
  try{ nameSeries(out); }catch(e){ console.warn(e); }
  { const Lg=(S.legend||[]).filter(e=>e.b-e.a>6); if(Lg.length>=2){ const A=Math.min(...Lg.map(e=>e.a)), B=Math.max(...Lg.map(e=>e.b)), ys=Lg.map(e=>e.y).sort((a,b)=>a-b), st=Math.min(...ys.slice(1).map((v,i)=>v-ys[i])), D=B-A; for(let i=out.length-1;i>=0;i--){ const s=out[i]; if(s.kind!=='line'||s.points.length<4) continue; const X=s.points.map(p=>p.px),Y=s.points.map(p=>p.py), a=Math.min(...X),b=Math.max(...X),c=median(Y); if(b-a<=1.35*D+4&&b-a>=0.35*D&&a>=A-0.3*D-4&&b<=B+0.3*D+4&&Math.max(...Y)-Math.min(...Y)<=3.5&&c>ys[0]-2.4*st&&c<ys[ys.length-1]+2.4*st) out.splice(i,1); } } }
  { const bg=plotBackground(x0,x0+w-1,y0,y0+h-1), Bd=out.filter(s=>s.kind==='band'&&s.points.length>5&&s.color).map(s=>({c:s.color,lo:interp(s.points.map(p=>({x:p.px,y:p.py+p.eDown}))),hi:interp(s.points.map(p=>({x:p.px,y:p.py-p.eUp})))}));
    for(let i=out.length-1;i>=0;i--){ const s=out[i]; if(s.kind!=='markers'||s.limit||!s.color||!s.points.length) continue; const z=median(s.points.map(p=>Math.max(p.bw||9,p.bh||9)));
      if(s.points.length>=3&&s.points.length<=6&&Bd.length>=2){ const X=s.points.map(p=>p.px),Y=s.points.map(p=>p.py); if(Math.max(...X)-Math.min(...X)<3*z&&Math.max(...Y)-Math.min(...Y)<3*z){ out.splice(i,1); continue; } }
      if(z<=6&&Math.max(...s.color.map((v,k)=>Math.abs(v-bg[k])))<48){ out.splice(i,1); continue; } // the noise that a picture file leaves beside strong colours
      if(s.points.length<=4&&Bd.some(b=>colDist(b.c,s.color)<45&&s.points.filter(p=>{ const l=b.lo(p.px),u=b.hi(p.px); return l!==null&&u!==null&&p.py<=l+0.6*(l-u)+6&&p.py>=u-0.6*(l-u)-6; }).length>=0.6*s.points.length)) out.splice(i,1); } }
  S.series=out.filter(s=>s.limit||s.sample||s.points.length>(s.dark?2:1)&&!(s.dark&&s.kind==='markers'&&w>=400&&s.points.length<=5&&s.points.every(p=>Math.max(p.bw||9,p.bh||9)<=5&&!p.eUp)));
  if(S.model&&S.model.list.length) try{ const M=seriesOfModel(S.model,S.series); if(M.length) S.series=M; }catch(e){ console.warn(e); }
  else if(S.model&&S.series.length) try{ if(smoothMap(pixelOf(S),S.box)>0.2) S.series=[]; }catch(e){ console.warn(e); } // a coloured map without curves
  if(S.byModel&&typeof rowsAsAxis==='function') try{ for(const ax of ['x','y']) if(!S.cal[ax]){ const c=rowsAsAxis(ax); if(c){ S.cal[ax]=c; log(`✓ ${ax.toUpperCase()} axis has names, not numbers: its ${c.n} places are numbered 1 to ${c.n}`,'ok'); fillAxisUI(); } } }catch(e){ console.warn(e); }
  if(!S.series.length) log('! No data series found — try raising color sensitivity or check the plot area','warn');
  else log(`✓ ${S.series.length} series: `+S.series.map(s=>`${s.meta.name} (${s.kind}, ${s.points.length} pts)`).join('; '),'ok');
  buildSeriesUI();
  convertAndShow(); if(!S.busy) showResult();
}

function components(mask,x0,x1,y0,y1){
  const {W}=S; const seen=new Uint8Array(W*(y1+2)); const comps=[]; const st=[];
  for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++){ const i=y*W+x; if(!mask[i]||seen[i]) continue;
    const px=[]; let cx0=x,cx1=x,cy0=y,cy1=y; st.push(i); seen[i]=1;
    while(st.length){ const p=st.pop(); px.push(p); const py=(p/W)|0, pxx=p-py*W;
      if(pxx<cx0)cx0=pxx; if(pxx>cx1)cx1=pxx; if(py<cy0)cy0=py; if(py>cy1)cy1=py;
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ const X=pxx+dx,Y=py+dy; if(X<x0||X>x1||Y<y0||Y>y1) continue; const q=Y*W+X; if(mask[q]&&!seen[q]){seen[q]=1;st.push(q);} } }
    comps.push({px,x0:cx0,x1:cx1,y0:cy0,y1:cy1,n:px.length}); }
  return comps;
}
function erodeLocal(bits,w,h,r){ // square erosion via prefix sums
  const hb=new Uint8Array(w*h), out=new Uint8Array(w*h), k=2*r+1;
  for(let y=0;y<h;y++){ let run=0; const row=y*w; const cnt=new Int32Array(w+1); for(let x=0;x<w;x++) cnt[x+1]=cnt[x]+bits[row+x];
    for(let x=0;x<w;x++){ const a=x-r,b=x+r; if(a<0||b>=w) continue; if(cnt[b+1]-cnt[a]===k) hb[row+x]=1; } }
  for(let x=0;x<w;x++){ const cnt=new Int32Array(h+1); for(let y=0;y<h;y++) cnt[y+1]=cnt[y]+hb[y*w+x];
    for(let y=0;y<h;y++){ const a=y-r,b=y+r; if(a<0||b>=h) continue; if(cnt[b+1]-cnt[a]===k) out[y*w+x]=1; } }
  return out;
}
function localBlobs(bits,w,h,minN=1){ const seen=new Uint8Array(w*h), out=[]; const st=[];
  for(let i=0;i<w*h;i++){ if(!bits[i]||seen[i]) continue; let n=0,X0=1e9,X1=-1,Y0=1e9,Y1=-1; st.push(i); seen[i]=1;
    while(st.length){ const p=st.pop(); n++; const y=(p/w)|0,x=p-y*w; X0=Math.min(X0,x);X1=Math.max(X1,x);Y0=Math.min(Y0,y);Y1=Math.max(Y1,y);
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){ const xx=x+dx,yy=y+dy; if(xx<0||yy<0||xx>=w||yy>=h) continue; const q=yy*w+xx; if(bits[q]&&!seen[q]){seen[q]=1;st.push(q);} } }
    if(n>=minN) out.push({n,x0:X0,x1:X1,y0:Y0,y1:Y1,cx:(X0+X1)/2,cy:(Y0+Y1)/2}); }
  return out; }

/* ---------------- conversion / output ---------------- */
function fmt(v){ if(!isFinite(v)) return ''; if(v===0) return '0'; const a=Math.abs(v); return (a>=1e5||a<1e-3)? v.toExponential(4) : (+v.toPrecision(6)).toString(); }
function convertAndShow(){
  const cx=S.cal.x, cy=S.cal.y;
  for(const s of S.series){ const cy=S.cal.y&&s.shift?{...S.cal.y,a0:S.cal.y.a0-S.cal.y.a1*s.shift}:S.cal.y; s.data=s.points.map(p=>{
    if(!cx||!cy) return null;
    const x=pxToVal(cx,p.px), y=pxToVal(cy,p.py);
    return {x,y, sym:p.sym, yErrPlus:p.eUp?pxToVal(cy,p.py-p.eUp)-y:0, yErrMinus:p.eDown?y-pxToVal(cy,p.py+p.eDown):0,
      xErrMinus:p.eLeft?x-pxToVal(cx,p.px-p.eLeft):0, xErrPlus:p.eRight?pxToVal(cx,p.px+p.eRight)-x:0};
  }).filter(Boolean); }
  render(); showTable(); drawCompare();
  $('#seriesCard').style.display=S.series.length?'block':'none';
}
function buildSeriesUI(){
  const box=$('#seriesList'); box.innerHTML='';
  for(const s of S.series){ const d=document.createElement('div'); d.className='series';
    d.innerHTML=`<input type="checkbox" ${s.meta.enabled?'checked':''}><span class="sw" style="background:${hex(s.color)}"></span><input type="text" value="${s.meta.name}"><select><option value="auto">auto (${s.kind})</option><option value="markers">markers</option><option value="line">line</option></select><span class="count">${s.points.length} pts</span>`;
    const [cb,,nm,sel]=d.children; sel.value=s.meta.type;
    cb.onchange=()=>{s.meta.enabled=cb.checked; render(); showTable(); drawCompare(); showResult();};
    nm.oninput=()=>{s.meta.name=nm.value; s.meta.user=true; showTable();};
    sel.onchange=()=>{s.meta.type=sel.value; extract();};
    box.appendChild(d); }
}
const csvCell=v=>/[",\n]/.test(v)?`"${String(v).replace(/"/g,'""')}"`:v;
function download(name,text){ const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'})); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},500); }
window.getCSV=()=>{ const {head,rows}=rowsForExport(); return [head,...rows].map(r=>r.map(csvCell).join(',')).join('\n'); };
/* ---------------- Python file with the data and a plot ---------------- */
function pyStr(s){ return JSON.stringify(String(s??'')).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')); }
function pyArr(v){ const t=v.map(q=>{ const s=fmt(q); return s===''?'np.nan':s; }); const L=[]; for(let i=0;i<t.length;i+=8) L.push('        '+t.slice(i,i+8).join(', ')+','); return 'np.array([\n'+L.join('\n')+'\n    ])'; }
window.getPython=()=>{
  const g=S.grid; if(g) savePanel();
  const P=g?g.cells.map((c,i)=>({n:i+1,st:c.st,row:c.row,col:c.col})).filter(p=>p.st):[{n:1,st:{...S,titleX:$('#xTitle').value,titleY:$('#yTitle').value},row:1,col:1}];
  const lim=(st,ax)=>{ const c=st.cal[ax],b=st.box; if(!c||!b) return 'None'; const h=(st.t||0)/2, v=(ax==='x'?[b.L-h,b.R+h]:[b.B+h,b.T-h]).map(p=>pxToVal(c,p)); return '('+v.map(fmt).join(', ')+')'; };
  const mk=s=>s.kind==='line'?'line':s.kind==='band'?'band':s.kind==='line+markers'?'line+markers':'markers';
  const out=[]; let total=0;
  for(const p of P){ const ss=(p.st.series||[]).filter(s=>s.meta.enabled&&s.data&&s.data.length); const L=[];
    for(const s of ss){ const d=s.data, col=hex(s.color.map(Math.round)); total+=d.length; const f=[`"name": ${pyStr(s.meta.name)}`,`"kind": "${mk(s)}"`,`"color": "${col}"`,`"x": ${pyArr(d.map(q=>q.x))}`];
      if(s.kind==='band') f.push(`"low": ${pyArr(d.map(q=>q.y-q.yErrMinus))}`,`"high": ${pyArr(d.map(q=>q.y+q.yErrPlus))}`);
      else { f.push(`"y": ${pyArr(d.map(q=>q.y))}`); if(d.some(q=>q.yErrMinus||q.yErrPlus)) f.push(`"yerr_minus": ${pyArr(d.map(q=>q.yErrMinus))}`,`"yerr_plus": ${pyArr(d.map(q=>q.yErrPlus))}`); if(d.some(q=>q.xErrMinus||q.xErrPlus)) f.push(`"xerr_minus": ${pyArr(d.map(q=>q.xErrMinus))}`,`"xerr_plus": ${pyArr(d.map(q=>q.xErrPlus))}`); }
      L.push('    {\n    '+f.join(',\n    ')+',\n    },'); }
    out.push(`    {"row": ${p.row}, "col": ${p.col}, "xlabel": ${pyStr(p.st.titleX)}, "ylabel": ${pyStr(p.st.titleY)},\n     "xscale": "${p.st.cal.x?p.st.cal.x.mode:'linear'}", "yscale": "${p.st.cal.y?p.st.cal.y.mode:'linear'}", "xlim": ${lim(p.st,'x')}, "ylim": ${lim(p.st,'y')},\n     "series": [\n${L.join('\n')}\n     ]},`); }
  if(!total) return '';
  return `"""Data read from the figure ${pyStr(S.fileName||'plot').slice(1,-1)} with Auto Plot Digitizer.

Run this file to redraw the plot, or use the numbers in your own script:
    from this_file import panels
    s = panels[0]["series"][0];  s["x"], s["y"]
Values were read from an image, so check them before you publish them.
Bands are stored as "low" and "high"; error bars as distances from y (or x).
"""
import numpy as np

panels = [
${out.join('\n')}
]


def plot(panels):
    import matplotlib.pyplot as plt

    rows = max(p["row"] for p in panels)
    cols = max(p["col"] for p in panels)
    fig, axes = plt.subplots(rows, cols, squeeze=False,
                             figsize=(6.4, 4.8) if rows * cols == 1 else (3.6 * cols, 2.9 * rows))
    for a in axes.flat:
        a.set_visible(False)
    for p in panels:
        ax = axes[p["row"] - 1][p["col"] - 1]
        ax.set_visible(True)
        for s in p["series"]:
            style = dict(color=s["color"], label=s["name"])
            if s["kind"] == "band":
                ax.fill_between(s["x"], s["low"], s["high"], lw=0, **style)
            elif s["kind"] == "line":
                ax.plot(s["x"], s["y"], lw=1.5, zorder=2, **style)
            else:
                yerr = [s["yerr_minus"], s["yerr_plus"]] if "yerr_minus" in s else None
                xerr = [s["xerr_minus"], s["xerr_plus"]] if "xerr_minus" in s else None
                ax.errorbar(s["x"], s["y"], yerr=yerr, xerr=xerr, ms=4, capsize=2, zorder=3,
                            fmt="o-" if s["kind"] == "line+markers" else "o", **style)
        ax.set(xscale=p["xscale"], yscale=p["yscale"], xlabel=p["xlabel"], ylabel=p["ylabel"])
        if p["xlim"]:
            ax.set_xlim(p["xlim"])
        if p["ylim"]:
            ax.set_ylim(p["ylim"])
        ax.legend(fontsize=8)
    fig.tight_layout()
    return fig


if __name__ == "__main__":
    import matplotlib.pyplot as plt

    plot(panels)
    plt.show()
`; };
$('#bPy').onclick=()=>{ const t=getPython(); if(t) download((S.fileName||'plot').replace(/\W+/g,'_')+'_data.py',t); else log('! No data to export yet','warn'); };
$('#bCsv').onclick=()=>download((S.fileName||'plot')+'_data.csv',getCSV());

/* ---------------- plain-text data blocks: "# x y_mid y_max y_min", ready to copy ---------------- */
function dataSets(){ const g=S.grid; if(g) savePanel(); return (g?g.cells.map((c,i)=>({n:i+1,series:c.st?c.st.series:[]})):[{n:0,series:S.series}]).map(q=>({...q,series:q.series.filter(s=>s.meta.enabled&&s.data&&s.data.length)})); }
function num5(v){ if(v===undefined||v===null||!isFinite(v)) return 'nan'; if(v===0) return '0'; const a=Math.abs(v); return a>=1e5||a<1e-3?v.toExponential(4):String(+v.toPrecision(6)); }
function limitsOf(s){ if(s.limit&&!s.plain) return {head:['x','y_max','y_min'],y:true,x:false,limit:true,rows:s.data.map(q=>[q.x,q.y,q.y-(q.yErrMinus||0)])};
  const d=s.data, y=d.some(q=>q.yErrMinus||q.yErrPlus), x=d.some(q=>q.xErrMinus||q.xErrPlus);
  return {head:['x',...(y?['y_mid','y_max','y_min']:['y']),...(x?['x_max','x_min']:[])], y, x, rows:d.map(q=>[q.x,q.y,...(y?[q.y+(q.yErrPlus||0),q.y-(q.yErrMinus||0)]:[]),...(x?[q.x+(q.xErrPlus||0),q.x-(q.xErrMinus||0)]:[])])}; }
function blockOf(s,n){ const L=limitsOf(s), R=L.rows.map(r=>r.map(num5)), H=L.head.slice(), w=H.map((h,k)=>Math.max(h.length+(k?0:2),...R.map(r=>r[k].length))); const line=(r,h)=>r.map((c,k)=>k===r.length-1?c:c.padEnd(w[k])).join('  ');
  return `# ${n?`plot ${n}, `:''}${s.meta.name}${s.limit&&!s.plain?' (bar without a dot)':''}\n`+line(['# '+H[0],...H.slice(1)])+'\n'+R.map(r=>line(r)).join('\n')+'\n'+(s.data.some(q=>q.sym)?`# one end of the error bar is hidden behind another symbol, taken equal to the visible end, at x = ${s.data.filter(q=>q.sym).map(q=>num5(q.x)).join(', ')}\n`:''); }
window.getText=()=>dataSets().flatMap(q=>q.series.map(s=>blockOf(s,q.n))).join('\n');
function rowsForExport(){ // CSV: one table, the same columns
  const sets=dataSets(), g=!!S.grid, active=sets.flatMap(q=>q.series), all=active.map(limitsOf), hasY=all.some(q=>q.y), hasX=all.some(q=>q.x);
  const head=[...(g?['plot']:[]),'series','x',...(hasY?['y_mid','y_max','y_min']:['y']),...(hasX?['x_max','x_min']:[])], rows=[];
  for(const q of sets) for(const s of q.series){ const L=limitsOf(s); for(const r0 of L.rows){ const r=L.limit?[r0[0],NaN,r0[1],r0[2]]:r0; const o=[...(g?[String(q.n)]:[]),s.meta.name,num5(r[0]),num5(r[1])]; if(hasY) o.push(...(L.y?[num5(r[2]),num5(r[3])]:['',''])); if(hasX) o.push(...(L.x?r.slice(-2).map(num5):['',''])); rows.push(o); } }
  return {head,rows,active,hasX,hasY}; }
async function copyText(t,b){ let ok=false; try{ await navigator.clipboard.writeText(t); ok=true; }catch(e){ const a=document.createElement('textarea'); a.value=t; a.style.position='fixed'; a.style.opacity='0'; document.body.appendChild(a); a.select(); try{ ok=document.execCommand('copy'); }catch(_){} a.remove(); }
  const o=b.dataset.t||(b.dataset.t=b.textContent); b.textContent=ok?'Copied':'Select the text and press Ctrl+C'; clearTimeout(b._t); b._t=setTimeout(()=>b.textContent=o,1600); }
function showTable(){
  const W=$('#tableWrap'), sets=dataSets(), n=sets.reduce((t,q)=>t+q.series.length,0); W.innerHTML=''; $('#bCopy2').style.display=n?'':'none';
  if(!n){ $('#dataCard').style.display=S.series.length?'block':'none'; W.innerHTML='<div class="hint">'+((!S.cal.x||!S.cal.y)?'Type two values for each axis to get the data.':'No series is selected.')+'</div>'; return; }
  $('#dataCard').style.display='block';
  for(const q of sets) for(const s of q.series){ const t=blockOf(s,q.n), d=document.createElement('div'); d.className='blk'; const p=document.createElement('pre'); p.textContent=t.trimEnd(); d.appendChild(p); if(n>1){ const b=document.createElement('button'); b.className='small'; b.textContent='Copy'; b.onclick=()=>copyText(t,b); d.appendChild(b); } W.appendChild(d); }
}
$('#bCopy').onclick=e=>copyText(getText(),e.currentTarget); $('#bCopy2').onclick=e=>copyText(getText(),e.currentTarget);
$('#bCsvSep').onclick=()=>{ const safe=t=>String(t).replace(/\W+/g,'_'), base=S.fileName||'plot', F=[]; for(const q of dataSets()) for(const s of q.series){ const L=limitsOf(s); F.push([`${base}${q.n?'_plot'+q.n:''}_${safe(s.meta.name)}.csv`,[L.head,...L.rows.map(r=>r.map(num5))].map(r=>r.map(csvCell).join(',')).join('\n')]); } F.forEach((f,i)=>setTimeout(()=>download(...f),i*300)); };

['chromaT','mergeT','dark','maxPts','minArea'].forEach(id=>$('#'+id).addEventListener('change',()=>extract()));

/* ---------------- rendering ---------------- */
function render(){
  if(!S.W) return; vctx.clearRect(0,0,S.W,S.H); vctx.drawImage(work,0,0);
  const u=Math.max(1,S.W/900);
  if(S.box){ const b=S.box; vctx.setLineDash([6*u,4*u]); vctx.lineWidth=1.5*u; vctx.strokeStyle='rgba(37,99,235,.9)'; vctx.strokeRect(b.L,b.T,b.R-b.L,b.B-b.T); vctx.setLineDash([]); }
  for(const r of S.autoExcl){ vctx.fillStyle='rgba(234,179,8,.18)'; vctx.fillRect(r.x0,r.y0,r.x1-r.x0,r.y1-r.y0); vctx.strokeStyle='rgba(202,138,4,.9)'; vctx.lineWidth=u; vctx.strokeRect(r.x0,r.y0,r.x1-r.x0,r.y1-r.y0); }
  for(const r of S.textRows||[]){ vctx.fillStyle='rgba(234,179,8,.16)'; vctx.fillRect(r.x0-2,r.y0-2,r.x1-r.x0+4,r.y1-r.y0+4); }
  for(const r of S.excl){ vctx.fillStyle='rgba(220,38,38,.18)'; vctx.fillRect(r.x0,r.y0,r.x1-r.x0,r.y1-r.y0); vctx.strokeStyle='rgba(220,38,38,.9)'; vctx.lineWidth=u; vctx.strokeRect(r.x0,r.y0,r.x1-r.x0,r.y1-r.y0); }
  // calibration refs
  vctx.font=`${11*u}px system-ui`; vctx.lineWidth=2*u;
  for(const ax of ['x','y']){ const c=S.cal[ax]; if(!c||!S.box) continue;
    for(const r of c.ref){ vctx.strokeStyle='#16a34a'; vctx.beginPath();
      if(ax==='x'){ vctx.moveTo(r.p,S.box.B-8*u); vctx.lineTo(r.p,S.box.B+8*u); } else { vctx.moveTo(S.box.L-8*u,r.p); vctx.lineTo(S.box.L+8*u,r.p); }
      vctx.stroke(); vctx.fillStyle='#16a34a'; vctx.fillText(String(+r.v.toPrecision(4)), ax==='x'?r.p+3*u:S.box.L+10*u, ax==='x'?S.box.B-10*u:r.p-3*u); } }
  if(S.overlay) for(const s of S.series){ if(!s.meta.enabled) continue;
    if(s.kind==='band'&&s.band){ const B=s.band; vctx.beginPath(); B.forEach((p,i)=>i?vctx.lineTo(p.px,p.lo):vctx.moveTo(p.px,p.lo)); vctx.strokeStyle='#ff00aa'; vctx.lineWidth=1.8*u; vctx.stroke(); vctx.beginPath(); B.forEach((p,i)=>i?vctx.lineTo(p.px,p.hi):vctx.moveTo(p.px,p.hi)); vctx.stroke(); continue; }
    if(s.kind==='line'){ for(const [c,l] of [['rgba(255,255,255,.95)',3.2],['#000',1.3]]){ vctx.beginPath(); s.points.forEach((p,i)=>{ const q=s.points[i-1]; if(!q||p.px-q.px>0.12*S.W) vctx.moveTo(p.px,p.py); else vctx.lineTo(p.px,p.py); }); vctx.strokeStyle=c; vctx.lineWidth=l*u; vctx.lineJoin='round'; vctx.stroke(); } continue; }
    for(const p of s.points){
      vctx.strokeStyle='#ff00aa'; vctx.lineWidth=1.2*u;
      if(p.eUp||p.eDown){ vctx.beginPath(); vctx.moveTo(p.px-4*u,p.py-p.eUp); vctx.lineTo(p.px+4*u,p.py-p.eUp); vctx.moveTo(p.px,p.py-p.eUp); vctx.lineTo(p.px,p.py+p.eDown); vctx.moveTo(p.px-4*u,p.py+p.eDown); vctx.lineTo(p.px+4*u,p.py+p.eDown); vctx.stroke(); }
      if(p.eLeft||p.eRight){ vctx.beginPath(); vctx.moveTo(p.px-p.eLeft,p.py); vctx.lineTo(p.px+p.eRight,p.py); vctx.stroke(); }
      const rr=3.2*u; vctx.beginPath(); vctx.arc(p.px,p.py,rr,0,7); vctx.fillStyle='#fff'; vctx.fill(); vctx.lineWidth=1.3*u; vctx.strokeStyle='#000'; vctx.stroke();
    } }
  if(S.drag&&S.drag.cur){ const d=S.drag; vctx.strokeStyle=S.mode==='box'?'#2563eb':'#dc2626'; vctx.lineWidth=1.5*u; vctx.strokeRect(d.x,d.y,d.cur.x-d.x,d.cur.y-d.y); }
}
$('#bOverlay').onclick=()=>{ S.overlay=!S.overlay; $('#bOverlay').classList.toggle('on',S.overlay); render(); };

/* ---------------- interaction ---------------- */
function setMode(m){ S.mode=S.mode===m?null:m;
  $('#bExcl').classList.toggle('on',S.mode==='exclude'); $('#bBox').classList.toggle('on',S.mode==='box');
  const hints={exclude:'Drag over regions to ignore (legend, labels…)',box:'Drag from the plot’s top-left to bottom-right corner','pick-x1':'Click on X reference tick 1','pick-x2':'Click on X reference tick 2','pick-y1':'Click on Y reference tick 1','pick-y2':'Click on Y reference tick 2'};
  $('#modeHint').textContent=hints[S.mode]||''; view.classList.toggle('pick',!!S.mode); }
$('#bExcl').onclick=()=>setMode('exclude');
$('#bForce').onclick=async()=>{ if(S.busy) return; S.busy=true; S.force=true; clearLog(); detectAxes(); buildPanelUI(); log('Continuing as a plot. Set the plot area and two reference values on each axis.'); try{ await analysePanel(); }catch(e){ log('Error: '+e.message,'err'); } S.busy=false; showResult(); };
$('#bOther').onclick=()=>$('#bNew').click();
$('#overview').onclick=e=>{ if(!S.grid||S.busy) return; const r=e.target.getBoundingClientRect(), k=S.grid.img.naturalWidth/r.width, x=(e.clientX-r.left)*k, y=(e.clientY-r.top)*k; const i=S.grid.cells.findIndex(c=>x>=c.L&&x<=c.R&&y>=c.T&&y<=c.B); if(i>=0) showPanel(i); };
$('#panelSel').onchange=async()=>{ if(S.busy) return; if(S.grid){ showPanel(+$('#panelSel').value); return; } S.busy=true; clearLog(); S.panelIdx=+$('#panelSel').value; detectAxes(); log(`Analysing panel ${S.panelIdx+1}…`); try{ await analysePanel(); }catch(e){ log('Error: '+e.message,'err'); } S.busy=false; showResult(); };
$('#bBox').onclick=()=>setMode('box');
$('#bClearExcl').onclick=()=>{ S.excl=[]; S.autoExcl=[]; S.autoMask=null; S.textRows=[]; extract(); };
function evPos(e){ const r=view.getBoundingClientRect(); return {x:(e.clientX-r.left)*S.W/r.width, y:(e.clientY-r.top)*S.H/r.height, cx:e.clientX-r.left, cy:e.clientY-r.top}; }
view.addEventListener('pointerdown',e=>{ if(!S.mode) return; const p=evPos(e);
  if(S.mode.startsWith('pick-')){ const ax=S.mode[5], k=S.mode[6]; $('#'+ax+'p'+k).value=round2(ax==='x'?p.x:p.y); readAxisUI(); convertAndShow(); setMode(null); $('#'+ax+'v'+k).focus(); return; }
  S.drag={x:p.x,y:p.y}; view.setPointerCapture(e.pointerId); });
view.addEventListener('pointermove',e=>{ const p=evPos(e);
  const lp=$('#loupe'); if(S.mode){ lp.style.display='block'; lp.style.left=(p.cx+18)+'px'; lp.style.top=(p.cy+18)+'px'; const l=lp.getContext('2d'); l.imageSmoothingEnabled=false; l.fillStyle='#fff'; l.fillRect(0,0,130,130); l.drawImage(work,p.x-16,p.y-16,32,32,0,0,130,130); l.strokeStyle='#e11d48'; l.beginPath(); l.moveTo(65,0); l.lineTo(65,130); l.moveTo(0,65); l.lineTo(130,65); l.stroke(); } else lp.style.display='none';
  if(S.drag){ S.drag.cur=p; render(); } });
view.addEventListener('pointerleave',()=>{$('#loupe').style.display='none';});
view.addEventListener('pointerup',e=>{ if(!S.drag) return; const d=S.drag, p=evPos(e); S.drag=null;
  const r={x0:Math.round(Math.min(d.x,p.x)),y0:Math.round(Math.min(d.y,p.y)),x1:Math.round(Math.max(d.x,p.x)),y1:Math.round(Math.max(d.y,p.y))};
  if(r.x1-r.x0<4||r.y1-r.y0<4){ render(); return; }
  if(S.mode==='exclude'){ S.excl.push(r); extract(); }
  else if(S.mode==='box'){ S.box={L:r.x0,T:r.y0,R:r.x1,B:r.y1}; S.t=1; setMode(null); extract(); }
});

/* ---------------- comparison: the plot drawn again from the extracted numbers ---------------- */
const CMP={mode:'redraw'};
function niceTicks(cal,p0,p1){ const a=pxToVal(cal,p0),b=pxToVal(cal,p1),sp=cal.mode==='log'?0:0.004*Math.abs(b-a),lo=Math.min(a,b)-sp,hi=Math.max(a,b)+sp,out=[];
  if(cal.mode==='log'){ const e0=Math.ceil(Math.log10(lo)-1e-9),e1=Math.floor(Math.log10(hi)+1e-9); if(e1-e0>=1){ const st=Math.max(1,Math.ceil((e1-e0)/7)); for(let e=e0;e<=e1;e+=st) out.push([10**e,null,e]); return out; } for(let e=e0-1;e<=e1+1;e++) for(const m of [1,2,3,5,7]){ const v=m*10**e; if(v>=lo&&v<=hi) out.push([v,String(+v.toPrecision(3))]); } return out; }
  const raw=(hi-lo)/6; if(!(raw>0)) return out; const k=10**Math.floor(Math.log10(raw)), st=[1,2,2.5,5,10].map(m=>m*k).find(s=>s>=raw)||10*k, dg=Math.max(0,Math.min(9,-Math.floor(Math.log10(st))+(Math.abs(st/k-2.5)<1e-9?1:0))); const sci=Math.max(Math.abs(lo),Math.abs(hi))>=1e5||Math.max(Math.abs(lo),Math.abs(hi))<1e-3;
  for(let v=Math.ceil(lo/st-1e-9)*st;v<=hi+st*1e-6;v+=st){ const z=Math.abs(v)<st*1e-6?0:v; out.push([z,sci?String(+z.toPrecision(4)):z.toFixed(dg)]); } return out; }
function drawSeries(c,u,mask){ // positions come from the data values, not from the pixels they were read at
  const X=v=>valToPx(S.cal.x,v); let sh=0; const Y=v=>valToPx(S.cal.y,v)-S.cal.y.a1*sh; // sh: set on its own section of a broken axis
  for(const s of S.series){ if(!s.meta.enabled||!s.data||!s.data.length) continue; sh=s.shift||0; const col=mask?'#000':hex(s.color); c.strokeStyle=col; c.fillStyle=col; c.lineJoin='round';
    if(s.kind==='band'){ c.globalAlpha=mask?1:0.85; c.beginPath(); s.data.forEach((d,i)=>{ const x=X(d.x),y=Y(d.y+(d.yErrPlus||0)); i?c.lineTo(x,y):c.moveTo(x,y); }); for(let i=s.data.length-1;i>=0;i--){ const d=s.data[i]; c.lineTo(X(d.x),Y(d.y-(d.yErrMinus||0))); } c.closePath(); c.fill(); if(mask){ c.lineWidth=6*u; c.stroke(); } c.globalAlpha=1; continue; }
    const pts=s.data.map((d,i)=>({d,p:s.points[i]||{}}));
    if(s.kind!=='markers'){ c.lineWidth=(mask?7:2.4)*u; c.beginPath(); pts.forEach(({d},i)=>{ i?c.lineTo(X(d.x),Y(d.y)):c.moveTo(X(d.x),Y(d.y)); }); c.stroke(); if(s.kind==='line') continue; }
    for(const {d,p} of pts){ const x=X(d.x),y=Y(d.y), r=Math.max(2.4*u,Math.min(14*u,Math.min(p.bw||9*u,p.bh||9*u)/2)); c.lineWidth=(mask?6:1.7)*u; const cap=mask?0:4.5*u;
      c.beginPath(); const seg=(a,b,e,f)=>{ c.moveTo(a,b); c.lineTo(e,f); }; let ya=y,yb=y,xa=x,xb=x; if(d.yErrPlus) ya=Y(d.y+d.yErrPlus); if(d.yErrMinus) yb=Y(d.y-d.yErrMinus); if(d.xErrMinus) xa=X(d.x-d.xErrMinus); if(d.xErrPlus) xb=X(d.x+d.xErrPlus);
      if(isFinite(ya)&&ya!==y){ seg(x,y,x,ya); seg(x-cap,ya,x+cap,ya); } if(isFinite(yb)&&yb!==y){ seg(x,y,x,yb); seg(x-cap,yb,x+cap,yb); } if(isFinite(xa)&&xa!==x){ seg(x,y,xa,y); seg(xa,y-cap,xa,y+cap); } if(isFinite(xb)&&xb!==x){ seg(x,y,xb,y); seg(xb,y-cap,xb,y+cap); } c.stroke();
      if(mask){ const cw=Math.max(9*u,(p.bw||0)*0.7); for(const q of [ya,yb]) if(q!==y&&isFinite(q)) c.fillRect(x-cw,q-4*u,2*cw,8*u); for(const q of [xa,xb]) if(q!==x&&isFinite(q)) c.fillRect(q-4*u,y-cw,8*u,2*cw); c.fillRect(x-(p.bw||9*u)/2-3*u,y-(p.bh||9*u)/2-3*u,(p.bw||9*u)+6*u,(p.bh||9*u)+6*u); }
      else if(!s.limit||s.plain){ c.beginPath(); c.arc(x,y,r,0,7); c.fill(); } else { c.beginPath(); c.moveTo(x-6*u,y); c.lineTo(x+6*u,y); c.stroke(); } } } }
function missedInk(u){ const I=S.inkMap; if(!I) return null; const m=document.createElement('canvas'); m.width=S.W; m.height=S.H; const c=m.getContext('2d',{willReadFrequently:true}); drawSeries(c,u,true); const d=c.getImageData(I.x0,I.y0,I.w,I.h).data, left=new Uint8Array(I.w*I.h); let total=0;
  for(let y=0;y<I.h;y++) for(let x=0;x<I.w;x++){ const i=y*I.w+x; if(!I.bits[i]||x<4||y<4||x>=I.w-4||y>=I.h-4||inExcl(x+I.x0,y+I.y0)) continue; total++; if(d[4*i+3]<60) left[i]=1; }
  const B=localBlobs(left,I.w,I.h,Math.round(14*u*u)), keep=new Uint8Array(I.w*I.h); let miss=0; const seen=new Uint8Array(I.w*I.h);
  for(const b of B){ const e=6*u, tk=Math.max(b.x1-b.x0,b.y1-b.y0)<=30*u&&(b.x0<e||b.y0<e||b.x1>I.w-e||b.y1>I.h-e); if(tk) continue; // tick marks
    for(let y=b.y0;y<=b.y1;y++) for(let x=b.x0;x<=b.x1;x++){ const i=y*I.w+x; if(left[i]&&!seen[i]){ seen[i]=1; keep[i]=1; } } }
  const rest=keep.slice(); dropText(rest,I.w,I.h); let text=0; for(let i=0;i<keep.length;i++) if(keep[i]){ if(rest[i]) miss++; else { keep[i]=2; text++; } }
  return {keep,miss,total:Math.max(1,total-text),text}; }
function drawCompare(){
  const card=$('#cmpCard'), ok=S.box&&S.cal&&S.cal.x&&S.cal.y&&S.series.some(s=>s.meta.enabled&&s.data&&s.data.length); card.style.display=ok?'block':'none'; if(!ok) return;
  const cv=$('#cmp'), c=cv.getContext('2d'), b=S.box, u=Math.max(1,S.W/900), M=CMP.mode; cv.width=S.W; cv.height=S.H; c.fillStyle='#fff'; c.fillRect(0,0,S.W,S.H);
  document.querySelectorAll('[data-cmp]').forEach(q=>q.classList.toggle('on',q.dataset.cmp===M));
  const hint={redraw:'Drawn only from the extracted numbers, with new axes. It should look like your figure above.',over:'Your figure is faded and the extracted data is drawn on top of it.',miss:''}[M];
  if(M!=='redraw'){ c.globalAlpha=M==='over'?0.38:0.22; c.drawImage(work,0,0); c.globalAlpha=1; }
  if(M==='miss'){ const R=missedInk(u); if(R){ const I=S.inkMap, id=c.getImageData(I.x0,I.y0,I.w,I.h); for(let i=0;i<I.w*I.h;i++) if(R.keep[i]){ const q=R.keep[i]===2; id.data[4*i]=q?190:222; id.data[4*i+1]=q?150:20; id.data[4*i+2]=q?70:20; id.data[4*i+3]=255; } else if(I.bits[i]){ id.data[4*i]=120; id.data[4*i+1]=160; id.data[4*i+2]=140; id.data[4*i+3]=255; } c.putImageData(id,I.x0,I.y0);
      const f=R.total?100*(1-R.miss/R.total):100; $('#cmpHint').textContent=`${f>=99.95?'100':f.toFixed(1)}% of the drawing inside the axes is covered by the extracted data. ${R.miss?'Red was not extracted. Check whether it is data.':'Nothing was left out.'}${R.text?' Brown looks like text and was ignored.':''}`; } }
  else { $('#cmpHint').textContent=hint; c.save(); c.beginPath(); c.rect(b.L-6*u,b.T-6*u,b.R-b.L+12*u,b.B-b.T+12*u); c.clip(); drawSeries(c,u,false); c.restore(); }
  if(M==='redraw'){ const ink='#14213a', fs=Math.max(11*u,Math.min(17*u,(b.R-b.L)/34)); c.strokeStyle=c.fillStyle=ink; c.lineWidth=1.5*u; c.strokeRect(b.L,b.T,b.R-b.L,b.B-b.T); const F=s=>`${s}px "Segoe UI",system-ui,sans-serif`;
    const lab=(t,x,y,al)=>{ c.textAlign=al; if(t[2]===undefined){ c.font=F(fs); c.fillText(t[1],x,y); } else { c.font=F(fs); const w=c.measureText('10').width; c.font=F(fs*0.72); const w2=c.measureText(String(t[2])).width, x0=al==='right'?x-w-w2:x-(w+w2)/2; c.textAlign='left'; c.fillText(String(t[2]),x0+w,y-fs*0.4); c.font=F(fs); c.fillText('10',x0,y); } };
    c.textBaseline='middle'; for(const t of niceTicks(S.cal.x,b.L,b.R)){ const x=valToPx(S.cal.x,t[0]); c.beginPath(); c.moveTo(x,b.B); c.lineTo(x,b.B-7*u); c.stroke(); lab(t,x,b.B+fs*1.05,'center'); }
    const yt=S.cal.y.segs?S.cal.y.pts.map(p=>[p.v,null,Math.round(Math.log10(p.v)),p.p]):niceTicks(S.cal.y,b.B,b.T); for(const t of yt){ const y=t[3]===undefined?valToPx(S.cal.y,t[0]):t[3]; c.beginPath(); c.moveTo(b.L,y); c.lineTo(b.L+7*u,y); c.stroke(); lab(t,b.L-7*u,y,'right'); }
    c.font=F(fs); const tx=$('#xTitle').value,ty=$('#yTitle').value; c.textAlign='center'; if(tx&&b.B+fs*3<S.H) c.fillText(tx,(b.L+b.R)/2,b.B+fs*2.4); if(ty&&b.L>fs*5.2){ c.save(); c.translate(b.L-fs*4.6,(b.T+b.B)/2); c.rotate(-Math.PI/2); c.fillText(ty,0,0); c.restore(); } } }
document.querySelectorAll('[data-cmp]').forEach(q=>q.onclick=()=>{ CMP.mode=q.dataset.cmp; drawCompare(); });
/* ---------------- page: start screen, result line, examples ---------------- */
const isBusy=b=>{ $('#resCard').classList.toggle('busy',b); if(b){ $('#resT').textContent='Reading the plot'; $('#resP').textContent=typeof NET!=='undefined'&&NET.ready&&!NET.series&&!NET.bad?'The first time, the reader is loaded (about 60 MB).':'This takes a few seconds.'; $('#attn').textContent=''; $('#exports').style.display='none'; } };
function showResult(){
  isBusy(false); const refused=$('#notPlot').style.display==='block'; const cells=S.grid?S.grid.cells.map(c=>c.st).filter(Boolean):[S];
  const all=cells.flatMap(c=>(c.series||[]).filter(s=>s.meta.enabled)), c={markers:0,line:0,band:0}; let pts=0,bars=0;
  for(const s of all){ if(s.limit&&!s.plain) continue; const k=s.kind==='line'?'line':s.kind==='band'?'band':'markers'; c[k]++; if(k==='markers'){ pts+=s.points.length; if(s.points.some(p=>p.eUp||p.eDown||p.eLeft||p.eRight)) bars++; } }
  const n=(v,a,b)=>v+' '+(v===1?a:b), L=[]; if(c.markers) L.push(n(pts,'point','points')+(bars?' with error bars':'')); if(c.line) L.push(n(c.line,'curve','curves')); if(c.band) L.push(n(c.band,'band','bands'));
  $('#resT').textContent=refused?'Nothing was read':L.length?'Done':'No data found';
  $('#resP').textContent=refused?'':(S.grid?n(S.grid.cells.length,'plot','plots')+': ':'')+L.join(', ');
  const W=[]; if(!refused){ if(S.grid){ const bad=S.grid.cells.map((q,i)=>q.st&&(!q.st.cal.x||!q.st.cal.y)?i+1:0).filter(Boolean); if(bad.length) W.push(`Plot ${bad.join(', ')}: the axis numbers could not be read. Open it and type two values per axis.`); }
    else for(const [ax,nm] of [['x','x axis'],['y','y axis']]){ const k=S.cal[ax]; if(!k) W.push(`The numbers on the ${nm} could not be read. Type two values under “Axes and settings”.`); else if(k.pts&&k.pts.length===2&&k.mode==='linear') W.push(`Only two numbers on the ${nm} could be read. Please check it under “Axes and settings”.`); }
    if(!L.length) W.push('Try “Set plot area”, or change the detection settings.'); }
  $('#attn').innerHTML=''; W.forEach(t=>{ const d=document.createElement('div'); d.textContent=t; $('#attn').appendChild(d); });
  if(!refused&&(!cells[0].cal||cells.some(q=>!q.cal.x||!q.cal.y))) $('#axD').open=true;
  $('#exports').style.display=L.length&&!refused?'grid':'none';
}
$('#bChoose').onclick=e=>{ e.stopPropagation(); $('#file').click(); };
drop.onkeydown=e=>{ if(e.target===drop&&(e.key==='Enter'||e.key===' ')){ e.preventDefault(); $('#file').click(); } };
$('#bPaste').onclick=async e=>{ e.stopPropagation(); const say=t=>{ $('#drop .hint').textContent=t; }; try{ for(const it of await navigator.clipboard.read()){ const ty=it.types.find(t=>t.startsWith('image/')); if(ty){ loadFile(await it.getType(ty)); return; } } say('There is no image on the clipboard. Copy a figure first.'); }catch(err){ say('Your browser blocked this button. Press Ctrl+V instead.'); } };
function drawExample(kind,c,full){ // small figures drawn here, so the examples also work offline
  const W=c.width,H=c.height,x=c.getContext('2d'),k=W/900; x.fillStyle='#fff'; x.fillRect(0,0,W,H); const L=110*k,R=W-28*k,T=24*k,B=H-86*k; const old=kind==='old',ink=old?'#2b241d':'#111'; x.lineWidth=2*k; x.strokeStyle=ink; x.fillStyle=ink; x.font=`${26*k}px ${old?'Times New Roman, serif':'Arial, sans-serif'}`;
  const X=v=>L+(v/10*0.94+0.03)*(R-L), log=kind==='points', Y=v=>log?B-(Math.log10(v)+1)/4*(B-T):B-(v+0.2)/3.4*(B-T);
  const tick=(px,py,dx,dy)=>{ x.beginPath(); x.moveTo(px,py); x.lineTo(px+dx,py+dy); x.stroke(); };
  if(kind==='bands') for(const [col,f,d] of [['31,90,190',v=>1+0.8*Math.sin(v*0.62),v=>0.22+0.02*v],['226,88,34',v=>2.5-0.17*v,v=>0.18+0.012*v],['24,140,92',v=>0.35+0.022*v*v,v=>0.12+0.012*v]]){ x.beginPath(); for(let v=0;v<=10;v+=.05) x.lineTo(X(v),Y(f(v)+d(v))); for(let v=10;v>=0;v-=.05) x.lineTo(X(v),Y(f(v)-d(v))); x.fillStyle=`rgba(${col},.3)`; x.fill(); x.beginPath(); for(let v=0;v<=10;v+=.05) x.lineTo(X(v),Y(f(v))); x.strokeStyle=`rgb(${col})`; x.lineWidth=3*k; x.stroke(); }
  const pts=log?[[ '#1f5abe',v=>300*Math.exp(-0.55*v),0],['#d2491e',v=>12*Math.exp(-0.32*v),1]]:old?[['#2b241d',v=>0.5+2.1*Math.exp(-((v-5)**2)/7),0]]:[];
  for(const [col,f,o] of pts){ x.strokeStyle=x.fillStyle=col; x.lineWidth=2.4*k; for(let i=0;i<11;i++){ const v=0.4+i*0.9, y=f(v)*(1+0.09*Math.sin(i*5.1+o)), e=log?[y*0.72,y*1.3]:[y-0.24,y+0.24]; tick(X(v),Y(e[0]),0,Y(e[1])-Y(e[0])); tick(X(v)-8*k,Y(e[0]),16*k,0); tick(X(v)-8*k,Y(e[1]),16*k,0); x.beginPath(); if(o) x.rect(X(v)-8*k,Y(y)-8*k,16*k,16*k); else x.arc(X(v),Y(y),9*k,0,7); x.fill(); } }
  x.strokeStyle=x.fillStyle=ink; x.lineWidth=2*k; x.strokeRect(L,T,R-L,B-T); x.textAlign='center'; x.textBaseline='top'; for(let v=0;v<=10;v+=2){ tick(X(v),B,0,-12*k); x.fillText(String(v),X(v),B+10*k); } x.fillText(old?'Angle (deg)':'Energy (GeV)',(L+R)/2,B+46*k);
  x.textAlign='right'; x.textBaseline='middle'; if(log) for(let e=0;e<=2;e++){ tick(L,Y(10**e),14*k,0); x.fillText(String(10**e),L-12*k,Y(10**e)); } else for(let v=0;v<=3;v++){ tick(L,Y(v),14*k,0); x.fillText(v.toFixed(1),L-12*k,Y(v)); } if(log) for(let e=-1;e<3;e++) for(let m=2;m<10;m++) tick(L,Y(m*10**e),7*k,0);
  x.save(); x.translate(26*k,(T+B)/2); x.rotate(-Math.PI/2); x.textAlign='center'; x.fillText('Counts',0,0); x.restore();
  if(old){ const id=x.getImageData(0,0,W,H),d=id.data; let r=7; const rnd=()=>(r=(r*16807)%2147483647)/2147483647-0.5; for(let i=0;i<d.length;i+=4){ const px=(i/4)%W,py=(i/4/W)|0,q=1-0.16*((px/W-.3)**2+(py/H-.4)**2),g=rnd()*14; d[i]=d[i]/255*236*q+g; d[i+1]=d[i+1]/255*218*q+g; d[i+2]=d[i+2]/255*178*q+g; } x.putImageData(id,0,0); if(full){ const t=document.createElement('canvas'); t.width=W; t.height=H; const y=t.getContext('2d'); y.fillStyle='#e6d4ad'; y.fillRect(0,0,W,H); y.translate(W/2,H/2); y.rotate(0.011); y.drawImage(c,-W/2,-H/2); return t; } }
  return c; }
document.querySelectorAll('[data-ex]').forEach(b=>{ drawExample(b.dataset.ex,b.querySelector('canvas')); b.onclick=()=>{ const c=document.createElement('canvas'); c.width=1200; c.height=840; loadFromURL(drawExample(b.dataset.ex,c,true).toDataURL('image/png'),'example_'+b.dataset.ex); }; });
/* ---------------- PDF: choose a page, drag around the plot, read it from a sharp image ---------------- */
const PDF={doc:null,n:1,sel:null,name:'plot',vp:null,job:0};
const PDF_LIB=new URL('vendor/pdfjs/',location.href).href, isPdf=f=>f&&(f.type==='application/pdf'||/\.pdf$/i.test(f.name||''));
function pdfLib(){ return PDF.lib||(PDF.lib=new Promise((ok,no)=>{ const s=document.createElement('script'); s.src=PDF_LIB+'pdf.min.js'; s.onload=()=>{ pdfjsLib.GlobalWorkerOptions.workerSrc=PDF_LIB+'pdf.worker.min.js'; ok(pdfjsLib); }; s.onerror=()=>{ PDF.lib=null; no(new Error('offline')); }; document.head.appendChild(s); })); }
const pdfSay=t=>{ $('#pdfHint').textContent=t; };
async function openPdf(file){
  document.body.classList.remove('work'); document.body.classList.add('pdf','pdfopen'); pdfSay('Opening the PDF.'); let lib;
  try{ lib=await pdfLib(); }catch(e){ pdfSay('The PDF reader could not be loaded. Check your internet connection, or use a screenshot.'); return; }
  try{ const doc=await lib.getDocument({data:await file.arrayBuffer()}).promise; if(PDF.doc) PDF.doc.destroy(); PDF.doc=doc; PDF.name=(file.name||'plot').replace(/\.pdf$/i,''); $('#pdfN').max=doc.numPages; $('#pdfOf').textContent='of '+doc.numPages; await showPdf(1); }
  catch(e){ console.warn(e); pdfSay(e&&e.name==='PasswordException'?'This PDF needs a password, so it cannot be opened here.':'This PDF could not be opened.'); } }
async function showPdf(n){ if(!PDF.doc) return; n=Math.max(1,Math.min(PDF.doc.numPages,Math.round(n)||1)); PDF.n=n; PDF.sel=null; $('#pdfN').value=n; $('#pdfPrev').disabled=n<=1; $('#pdfNext').disabled=n>=PDF.doc.numPages; const job=++PDF.job; $('#pdfRead').disabled=true;
  const pg=await PDF.doc.getPage(n), v1=pg.getViewport({scale:1}), vp=pg.getViewport({scale:1100/v1.width}), c=document.createElement('canvas'); c.width=Math.round(vp.width); c.height=Math.round(vp.height); await pg.render({canvasContext:c.getContext('2d'),viewport:vp}).promise; if(job!==PDF.job) return;
  PDF.img=c; PDF.vp=vp; drawPdf(); $('#pdfRead').disabled=false; pdfSay('Drag a box around one plot. Include its axis numbers, leave out the caption.'); }
function drawPdf(){ const cv=$('#pdfPage'), c=cv.getContext('2d'), s=PDF.sel; cv.width=PDF.img.width; cv.height=PDF.img.height; c.drawImage(PDF.img,0,0); $('#pdfRead').textContent=s?'Read this plot':'Read the whole page'; if(!s) return;
  c.fillStyle='rgba(20,33,58,.35)'; c.fillRect(0,0,cv.width,s.y); c.fillRect(0,s.y+s.h,cv.width,cv.height); c.fillRect(0,s.y,s.x,s.h); c.fillRect(s.x+s.w,s.y,cv.width,s.h); c.strokeStyle='#ff6b3d'; c.lineWidth=3; c.strokeRect(s.x,s.y,s.w,s.h); }
{ const cv=$('#pdfPage'); let a=null; const at=e=>{ const r=cv.getBoundingClientRect(); return {x:Math.max(0,Math.min(cv.width,(e.clientX-r.left)*cv.width/r.width)),y:Math.max(0,Math.min(cv.height,(e.clientY-r.top)*cv.height/r.height))}; };
  cv.onpointerdown=e=>{ if(!PDF.img) return; a=at(e); cv.setPointerCapture(e.pointerId); e.preventDefault(); };
  cv.onpointermove=e=>{ if(!a) return; const b=at(e); PDF.sel={x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)}; drawPdf(); };
  cv.onpointerup=cv.onpointercancel=()=>{ if(!a) return; a=null; if(PDF.sel&&(PDF.sel.w<40||PDF.sel.h<40)) PDF.sel=null; drawPdf(); }; }
async function pdfCrop(){ // the box again, drawn sharp from the PDF itself
  const pg=await PDF.doc.getPage(PDF.n), s=PDF.sel||{x:0,y:0,w:PDF.img.width,h:PDF.img.height}, pts=s.w/PDF.vp.scale, dpi=Math.min(450,Math.max(230,72*1200/pts)), k=dpi/72, r=k/PDF.vp.scale, vp=pg.getViewport({scale:k}), c=document.createElement('canvas'); c.width=Math.round(s.w*r); c.height=Math.round(s.h*r); const g=c.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,c.width,c.height);
  await pg.render({canvasContext:g,viewport:vp,transform:[1,0,0,1,-s.x*r,-s.y*r]}).promise; return c; }
$('#pdfRead').onclick=async()=>{ if(!PDF.img||S.busy) return; $('#pdfRead').disabled=true; try{ const c=await pdfCrop(); document.body.classList.remove('pdfopen'); window.scrollTo(0,0); await loadFromURL(c.toDataURL('image/png'),PDF.name+'_page'+PDF.n); }catch(e){ console.warn(e); pdfSay('This page could not be read.'); } $('#pdfRead').disabled=false; };
$('#pdfPrev').onclick=()=>showPdf(PDF.n-1); $('#pdfNext').onclick=()=>showPdf(PDF.n+1); $('#pdfN').onchange=e=>showPdf(+e.target.value);
$('#pdfToggle').onclick=()=>document.body.classList.toggle('pdfopen');

/* a link such as ?example=points opens a built-in example, ?example=curves a figure of the examples page */
{ const e=new URLSearchParams(location.search).get('example'), F={sitepoints:'points.png',sitebands:'bands.png',siteold:'old.jpg',curves:'curves.png',panels:'panels.png'};
  const b=e&&/^[a-z]+$/.test(e)&&document.querySelector('[data-ex="'+e+'"]'); if(b) b.click(); else if(e&&Object.hasOwn(F,e)) loadFromURL('assets/examples/'+F[e],e.replace('site','')); }
