// A small kinetic print. Cross sections follow the normal plane of each
// torus curve. The gallery is mathematical artwork, separate from the pion lab.
(() => {
  const figure = document.querySelector('[data-forms]');
  if (!figure) return;
  const canvas = figure.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const {sin, cos, hypot, PI} = Math;
  const views = [[.60, .28], [.41, -.35], [.68, .43]];
  let current = 0, pitch, yaw, rings, drag, frame;
  const names = figure.querySelectorAll('figcaption [data-name]');

  function mesh(index) {
    const p = index === 2 ? 1 : 2, q = index === 1 ? 5 : 3;
    const a = [.51, .37, .71][index], b = [.42, .26, .31][index];
    const count = [815, 850, 590][index];
    function center(t) {
      const theta = p*t + [.55, .16, .22][index];
      const r = 1.42 + [.67, .39, .38][index]*cos(q*t);
      return [r*cos(theta),r*sin(theta),[.93,.82,.85][index]*sin(q*t)];
    }
    return Array.from({length:count}, (_, i) => {
      const t = i*2*PI/count;
      const c = center(t);
      const [u,v,w] = center(t+.001).map((d,j) => d-c[j]);
      const h = hypot(u,v), m = hypot(u,v,w);
      const normal = [v/h,-u/h,0], binormal = [w*u/(m*h),w*v/(m*h),-h/m];
      const points = new Float32Array(64*3);
      for (let k=0; k<64; k++) {
        const angle = k*PI/32;
        const x = a*cos(angle), y = b*sin(angle);
        const r = x*cos(2*t)+y*sin(2*t), s = -x*sin(2*t)+y*cos(2*t);
        for (let j=0; j<3; j++) points[3*k+j] = c[j]+normal[j]*r+binormal[j]*s;
      }
      return {points, center:c, xy:new Float32Array(64*2), depth:0};
    });
  }

  function render() {
    frame = 0;
    const cp = cos(pitch), sp = sin(pitch), cy = cos(yaw), sy = sin(yaw);
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    const stride = drag ? 2 : 1;
    const layers = drag ? rings.filter((_,i) => i%2 === 0) : rings.slice();
    for (const ring of layers) {
      const {points, center, xy} = ring;
      ring.depth = cy*(sp*center[1]+cp*center[2])-sy*center[0];
      for (let j=0; j<64; j+=stride) {
        const x = points[3*j], y = points[3*j+1], z = points[3*j+2];
        const w = sp*y+cp*z;
        const f = 10/(10+sy*x-cy*w);
        const px = (cy*x+sy*w)*f, py = (cp*y-sp*z)*f;
        xy[2*j] = px;
        xy[2*j+1] = py;
        left = Math.min(left,px); right = Math.max(right,px);
        top = Math.min(top,py); bottom = Math.max(bottom,py);
      }
    }
    const scale = Math.min(648/(right-left),522/(bottom-top));
    const pixel = canvas.width/680;
    const dark = document.documentElement.dataset.theme === 'dark';
    ctx.setTransform(pixel,0,0,pixel,0,0);
    ctx.clearRect(0,0,680,560);
    ctx.translate(340,280);
    ctx.scale(scale,scale);
    ctx.translate(-(left+right)/2,-(top+bottom)/2);
    ctx.lineWidth = (drag ? 1.32 : .92)/scale;
    ctx.fillStyle = dark ? '#162656' : '#f4f6ff';
    ctx.strokeStyle = dark ? '#87a8ff' : '#1232ee';
    layers.sort((a,b) => a.depth-b.depth);
    for (const {xy} of layers) {
      ctx.beginPath();
      for (let j=0; j<128; j+=stride*2) ctx.lineTo(xy[j],xy[j+1]);
      ctx.closePath();
      ctx.globalAlpha = drag ? .062 : .034;
      ctx.fill();
      ctx.globalAlpha = .87;
      ctx.stroke();
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  function show(i) {
    current = (i+names.length)%names.length;
    [pitch,yaw] = views[current];
    rings = mesh(current);
    names.forEach((name,n) => name.hidden = n !== current);
    render();
  }
  figure.querySelector('[data-back]').onclick = () => show(current-1);
  figure.querySelector('[data-next]').onclick = () => show(current+1);
  canvas.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') yaw -= .14;
    else if (e.key === 'ArrowRight') yaw += .14;
    else if (e.key === 'ArrowUp') pitch -= .14;
    else if (e.key === 'ArrowDown') pitch += .14;
    else if (e.key === 'Home') [pitch,yaw] = views[current];
    else return;
    e.preventDefault();
    schedule();
  });
  canvas.addEventListener('pointerdown', e => {
    if (e.button || !e.isPrimary || drag) return;
    canvas.setPointerCapture(e.pointerId);
    drag = {x:e.clientX,y:e.clientY,id:e.pointerId,pitch,yaw};
  });
  canvas.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    yaw = drag.yaw + 4*(e.clientX-drag.x)/canvas.clientWidth;
    pitch = drag.pitch - 4*(e.clientY-drag.y)/canvas.clientWidth;
    schedule();
  });
  canvas.addEventListener('lostpointercapture', () => { drag = null; schedule(); });
  new MutationObserver(schedule).observe(document.documentElement,{attributeFilter:['data-theme']});
  show(0);
  canvas.tabIndex = 0;
  figure.classList.add('mounted');
})();
