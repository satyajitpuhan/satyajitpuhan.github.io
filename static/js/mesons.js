// A diagram in three dimensions. The layers are visual keys, not samples
// from a wave function. The poster and live scene share the same geometry.
(() => {
  const {cos, sin, sqrt, PI} = Math;
  const tau = 2*PI;
  const up = [-.51,-.21,.075], anti = [.51,.21,-.075];
  const pair = [[-.34,.415,.16],[.03,.56,.135]];
  const glue = [0,-.52,.10];
  const anchors = [up,anti,...pair,glue];
  const width = 3.2, height = 2.5;

  function cloud(kaon) {
    let seed = kaon ? 350 : 111;
    const rand = () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0)/4294967296;
    const scatter = () => rand()+rand()+rand()-1.5;
    const points = new Float32Array(160000*9);
    let index = 0;
    function dot(x,y,z,c,light,size,layer=0,phase=0) {
      points[index++] = x; points[index++] = y; points[index++] = z;
      for (let i=0; i<3; i++) points[index++] = light*c[i];
      points[index++] = size; points[index++] = layer; points[index++] = phase;
    }
    const warm = [1,.32,.052], cold = kaon ? [.49,.19,1] : [.06,.45,1];
    const teal = [.04,.94,.7], rose = [1,.16,.5], blue = [.12,.39,.82];
    // Diffuse outer veil. Modulate both radius and density to avoid a solid wall.
    for (let i=0; i<25000; i++) {
      const t = tau*rand(), u = rand()*2-1;
      const r = .93+.07*sin(3*t+5*u)*cos(4*u)+.095*scatter();
      const d = r*sqrt(1-u*u), x = d*cos(t), y = d*sin(t);
      dot(x,y,r*u, x>.2 ? cold : blue, .12+.54*rand()**3, 1.8+rand()*1.6);
    }
    // Thin turbulent sheets concentrated near the rim.
    for (let j=0; j<9; j++) {
      const tilt = [.43,-.52,.73,-.88,.28,1.04,.61,-1.1,.45][j];
      const rot = [.35,.76,-.72,.21,1.31,-.1,.4,.48,-.34][j];
      const color = [cold,blue,blue,teal,cold,warm,blue,cold,teal][j];
      for (let k=0; k<10; k++) {
        const a = scatter(), f = k===0 ? 0 : rand()*.04;
        for (let i=0; i<500; i++) {
          const t = (i+rand())*tau/500;
          const w = .5+.5*sin(3*t+j*4);
          const r = .86+.11*cos(j)+.08*w+a*(.02+.08*w)+scatter()*f;
          const x = r*cos(t), y = r*sin(t), z = .15*sin(2*t+j)+.06*a;
          const h = y*cos(tilt)-z*sin(tilt);
          dot(x*cos(rot)-h*sin(rot),x*sin(rot)+h*cos(rot),y*sin(tilt)+z*cos(tilt),
              color, (.09+.62*w*w)*(k===0 ? 3 : .85), 3.15);
        }
      }
    }
    for (let i=0; i<3200; i++) {
      const r = .88+scatter()*.72, a = rand()*tau, v = rand()**6;
      const x = r*cos(a), y = r*sin(a), z = scatter();
      dot(x,y,z,i%5 ? blue : warm,.15+.77*v,1.5+2*v);
      if (v>.64) dot(x,y,z,blue,.15,15+rand()*13);
    }
    // Coils along curved baselines represent gluon interactions. The pulsing
    // highlights indicate the selected layer, not particles moving on paths.
    function coil(from,to,bend,loops,radius) {
      for (let j=0; j<10; j++) {
        const offset = scatter()*.29;
        for (let i=0; i<1200; i++) {
          const t = (i+rand())/1200, t1 = 1-t, bulge = sin(t*PI);
          const a = t*tau*loops+offset;
          const r = radius*bulge**.45*(1+.18*sin(9*t)+.19*scatter());
          const x = from[0]*t1+to[0]*t+bend[0]*bulge;
          const y = from[1]*t1+to[1]*t+bend[1]*bulge;
          const z = from[2]*t1+to[2]*t+bend[2]*bulge;
          const v = r*cos(a);
          dot(x-v*(.4+bend[1]*cos(PI*t)*2),y+v,z+r*sin(a),
              teal, j===0 ? .8 : .135, 2.45,2,t*tau);
          if (j===0 && i%8===0) dot(x,y,z,teal,.029,115,2,t*tau);
        }
      }
    }
    coil(up,anti,[0,0,0],10,.087);
    coil(up,anti,glue,14,.056);
    // A faint spray groups the two sea labels without a third gluon coil.
    for (let i=0;i<2600;i++) {
      const t=rand(), r=.07*scatter(), a=t*tau;
      dot(-.34+t*.37,.415+.145*t+r*cos(a),.16+r*sin(a),rose,.14,2.5,3);
    }
    function core([x,y,z],radius,color,layer) {
      for (let i=0; i<(layer===1 ? 14100 : 4200); i++) {
        const u = rand()*2-1, t = rand()*tau;
        const r = radius*(i%2 ? 1+scatter()*.084 : 1.9*rand()**1.55);
        const d = r*sqrt(1-u*u);
        dot(x+d*cos(t),y+d*sin(t),z+r*u,color,.2+.58*rand()**2,1.5+2*rand(),layer);
      }
      for (const [scale,power] of [[3600,.19],[2000,.35],[1000,.47],[420,.72]]) {
        dot(x,y,z,color,power,radius*scale,layer);
      }
    }
    core(up,.154,warm,1); core(anti,.154,cold,1);
    pair.forEach(center=>core(center,.07,rose,3));
    if (index>points.length) throw Error('Meson buffer exceeded');
    return points.subarray(0,index);
  }

  function renderer(canvas,kaon) {
    const gl = canvas.getContext('webgl2',{alpha:false,depth:false,antialias:false});
    if (!gl) return null;
    const program = gl.createProgram();
    function add(type,code) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader,code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    add(gl.VERTEX_SHADER,`#version 300 es
      layout(location=0) in vec3 position;
      layout(location=1) in vec3 light;
      layout(location=2) in vec3 marker;
      uniform vec4 rotation;
      uniform vec3 view;
      uniform float focusLayer;
      uniform float time;
      out vec3 intensity;
      out float falloff;
      void main(){
        vec3 p=position;
        p.xz=mat2(rotation.x,-rotation.y,rotation.y,rotation.x)*p.xz;
        p.yz=mat2(rotation.z,rotation.w,-rotation.w,rotation.z)*p.yz;
        float scale=4./(4.-p.z);
        gl_Position=vec4(p.xy*view.xy*scale,0.,1.);
        gl_PointSize=max(1.45,marker.x*view.z*scale);
        float power=.82+.28*p.z;
        if (marker.y==2.) power*=.8+.77*pow(.5+.5*sin(marker.z*2.-time),5.);
        if (focusLayer!=0.) power*=marker.y==focusLayer ? 1.25 : (marker.y==0. ? .34 : .11);
        intensity=power*light;
        falloff=marker.x>12. ? 4. : 2.;
      }`);
    add(gl.FRAGMENT_SHADER,`#version 300 es
      precision highp float;
      in vec3 intensity;
      in float falloff;
      out vec4 color;
      void main(){
        vec2 p=2.*gl_PointCoord-1.;
        color=vec4(intensity*pow(max(0.,1.-dot(p,p)),falloff),1.);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const data = cloud(kaon), count = data.length/9;
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    for (let i=0;i<3;i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,3,gl.FLOAT,false,36,12*i);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE);
    const loc = name => gl.getUniformLocation(program,name);
    const rotation=loc('rotation'), view=loc('view'), focus=loc('focusLayer'), time=loc('time');
    return (a,b,c,d,layer,clock) => {
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.uniform4f(rotation,a,b,c,d);
      gl.uniform3f(view,2/width,2/height,canvas.width/(360*width));
      gl.uniform1f(focus,layer);
      gl.uniform1f(time,clock);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS,0,count);
    };
  }

  const root = document.querySelector('[data-mesons]');
  if (!root) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const pause = root.querySelector('[data-pause]');
  const playback = root.querySelector('[data-playback]');
  const scenes = [...root.querySelectorAll('figure')].map(figure => ({
    figure, canvas:figure.querySelector('canvas'), leaders:figure.querySelectorAll('line')
  }));
  let yaw=0, pitch=0, phase=0, last=0, frame=0, layer=0, drag=null;
  let running=!motion.matches && !navigator.connection?.saveData;
  let visible=false, started=false;

  // Same projection for the WebGL points and the five SVG leaders.
  function paint() {
    const y = yaw+.41*sin(phase*.32), x = pitch+.23*sin(phase*.48);
    for (const scene of scenes) {
      const a=scene.draw ? cos(y) : 1, b=scene.draw ? sin(y) : 0;
      const c=scene.draw ? cos(x) : 1, d=scene.draw ? sin(x) : 0;
      if (scene.draw) scene.draw(a,b,c,d,layer,phase*2);
      anchors.forEach(([px,py,pz],i)=>{
        const z=a*pz-b*px, scale=800/(4-d*py-c*z);
        const line=scene.leaders[i];
        line.setAttribute('x2',320+(a*px+b*pz)*scale);
        line.setAttribute('y2',250-(c*py-d*z)*scale);
      });
    }
  }
  function tick(now) {
    if (now-last>=32) {
      phase+=Math.min(80,now-last)*.001;
      last=now;
      paint();
    }
    frame=requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    playback.hidden=!scenes.some(s=>s.draw);
    root.querySelector('.mesons__gesture').hidden=playback.hidden;
    pause.textContent=running ? pause.dataset.pause : pause.dataset.resume;
    if (!playback.hidden && running && !drag && visible && !document.hidden) {
      last=performance.now();
      frame=requestAnimationFrame(tick);
    }
  }
  function resize() {
    for (const {canvas} of scenes) {
      const pixels=Math.round(Math.min(1260,Math.max(720,canvas.clientWidth*Math.max(devicePixelRatio,1.6))));
      if (pixels!==canvas.width) {
        canvas.width=pixels;
        canvas.height=Math.round(pixels*height/width);
      }
    }
    paint();
  }
  function mount(scene) {
    try { scene.draw=renderer(scene.canvas,scene.figure.dataset.kind==='kaon'); }
    catch (err) { console.warn('Using the meson poster',err); }
    scene.figure.classList.toggle('live',!!scene.draw);
    scene.canvas.tabIndex=scene.draw ? 0 : -1;
  }
  function reset() { yaw=pitch=phase=0; paint(); }
  function toggle() { running=!running; sync(); }
  for (const scene of scenes) {
    const {canvas}=scene;
    canvas.addEventListener('webglcontextlost',e=>{
      e.preventDefault();
      scene.draw=null;
      scene.figure.classList.remove('live');
      canvas.tabIndex=-1;
      drag=null; paint(); sync();
    });
    canvas.addEventListener('webglcontextrestored',()=>{mount(scene);resize();sync();});
    canvas.addEventListener('keydown',e=>{
      if (e.key==='ArrowLeft') yaw-=.14;
      else if (e.key==='ArrowRight') yaw+=.14;
      else if (e.key==='ArrowUp') pitch-=.14;
      else if (e.key==='ArrowDown') pitch+=.14;
      else if (e.key==='Home') reset();
      else if (e.key===' ') toggle();
      else return;
      e.preventDefault(); paint();
    });
    canvas.addEventListener('pointerdown',e=>{
      if (drag || !e.isPrimary || e.button!==0 || !scene.draw) return;
      canvas.setPointerCapture(e.pointerId);
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch};
      sync();
    });
    canvas.addEventListener('pointermove',e=>{
      if (drag?.id!==e.pointerId) return;
      yaw=drag.yaw+5*(e.clientX-drag.x)/canvas.clientWidth;
      pitch=drag.pitch+5*(e.clientY-drag.y)/canvas.clientWidth;
      paint();
    });
    canvas.addEventListener('pointerup',e=>{
      if (drag?.id!==e.pointerId || Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>6) return;
      const bounds=canvas.getBoundingClientRect();
      const px=(e.clientX-bounds.left)*640/bounds.width, py=(e.clientY-bounds.top)*500/bounds.height;
      const xy=Array.from(scene.leaders,l=>[Number(l.getAttribute('x2')),Number(l.getAttribute('y2'))]);
      let distance=49, target=0;
      function hit(x,y,kind) {
        const delta=Math.hypot(px-x,py-y);
        if (delta<distance) { distance=delta; target=kind; }
      }
      // Sample the central and bowed gluon strands between the two cores.
      for (let j=1;j<16;j++) {
        const t=j/16, s=sin(t*PI);
        const [u,v]=xy[0].map((c,i)=>c*(1-t)+xy[1][i]*t);
        hit(u,v,2);
        hit(u+s*(xy[4][0]-320),v+s*(xy[4][1]-250),2);
      }
      // Give the two valence cores priority over the ends of the coils.
      for (let i=0;i<4;i++) {
        const d=Math.hypot(px-xy[i][0],py-xy[i][1]);
        if (d<(i<2 ? 34 : 25)) { target=i<2 ? 1 : 3; break; }
      }
      if (target) select(picks[target===layer ? 0 : target]);
    });
    canvas.addEventListener('lostpointercapture',e=>{
      if (drag?.id===e.pointerId) { drag=null; sync(); }
    });
  }
  const picks=root.querySelectorAll('[data-layer]');
  const notes=root.querySelectorAll('[data-note]');
  function select(button) {
    layer=Number(button.dataset.layer);
    root.dataset.focus=String(layer);
    picks.forEach(el=>el.setAttribute('aria-pressed',String(el===button)));
    notes.forEach(el=>el.hidden=Number(el.dataset.note)!==layer);
    paint();
  }
  picks.forEach(el=>el.addEventListener('click',()=>select(el)));
  const flavors=root.querySelectorAll('[data-flavor]');
  flavors.forEach(button=>button.addEventListener('click',()=>{
    const q=button.dataset.flavor;
    flavors.forEach(el=>el.setAttribute('aria-pressed',String(el===button)));
    root.querySelectorAll('[data-sea]').forEach(node=>node.textContent=q);
    root.querySelector('[data-balance]').textContent=q==='u' ? '+⅔ − ⅔ = 0' : '−⅓ + ⅓ = 0';
    select(picks[3]);
  }));
  root.querySelector('[data-reset-view]').addEventListener('click',reset);
  root.querySelector('[data-labels]').addEventListener('click',e=>{
    const off=root.classList.toggle('without-labels');
    e.currentTarget.setAttribute('aria-pressed',String(!off));
  });
  pause.addEventListener('click',toggle);
  root.querySelector('[data-controls]').hidden=false;
  root.querySelector('.mesons__flavors').hidden=false;
  motion.addEventListener('change',()=>{running=!motion.matches;sync();});
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('resize',resize);
  function enter(active) {
    visible=active;
    if (active && !started) {
      started=true;
      scenes.forEach(mount);
      resize();
    }
    sync();
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries=>enter(entries[0].isIntersecting)).observe(root);
  } else enter(true);
})();
