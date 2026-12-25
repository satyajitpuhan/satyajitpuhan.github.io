import {makePion, quarks, halfWidth, halfHeight} from './pion-model.js';

const figure = document.querySelector('[data-pion]');
const canvas = figure.querySelector('canvas');
const pause = figure.querySelector('[data-motion]');
const home = figure.querySelector('[data-reset]');
const lines = figure.querySelectorAll('polyline');
const vectors = figure.querySelector('.spin-vectors');
const lab = figure.closest('.spin-lab');
if (lab) {
  const update = () => { lab.dataset.spin = lab.querySelector('input:checked').value; };
  lab.addEventListener('change',update);
  window.addEventListener('pageshow',update);
  update();
}
const info = figure.querySelector('details');
if (info) {
  document.addEventListener('click', e => {
    if (info.open && !info.contains(e.target)) info.open = false;
  });
  info.addEventListener('keydown', e => {
    if (e.key === 'Escape') info.open = false;
  });
}
const reduce = matchMedia('(prefers-reduced-motion: reduce)');

function renderer(gl) {
  const program = gl.createProgram();
  function attach(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, `#version 300 es
    layout(location=0) in vec3 pos;
    layout(location=1) in vec3 flux;
    layout(location=2) in float diameter;
    uniform vec4 rotation;
    uniform vec3 view;
    out vec3 emitted;
    out float falloff;
    void main() {
      vec3 p = pos;
      p.xz = mat2(rotation.x,-rotation.y,rotation.y,rotation.x) * p.xz;
      p.yz = mat2(rotation.z,rotation.w,-rotation.w,rotation.z) * p.yz;
      float perspective = 4.0 / (4.0-p.z);
      gl_Position = vec4(p.xy * view.xy * perspective, 0., 1.);
      gl_PointSize = max(1.44, diameter * view.z * perspective);
      emitted = flux * (.8 + .26*p.z);
      falloff = gl_PointSize > 12. ? 4. : 2.;
    }`);
  attach(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float;
    in vec3 emitted;
    in float falloff;
    out vec4 fragColor;
    void main() {
      vec2 p = 2. * gl_PointCoord - 1.;
      float glow = pow(max(0., 1.-dot(p,p)),falloff);
      fragColor = vec4(emitted * glow,1.);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const rotation = gl.getUniformLocation(program, 'rotation');
  const view = gl.getUniformLocation(program, 'view');
  const cloud = makePion();
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, cloud, gl.STATIC_DRAW);
  for (const [i, length, offset] of [[0,3,0], [1,3,12], [2,1,24]]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, length, gl.FLOAT, false, 28, offset);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  return (ca,sa,cb,sb) => {
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.uniform4f(rotation,ca,sa,cb,sb);
    gl.uniform3f(view,1/halfWidth,1/halfHeight,canvas.width/(720*halfWidth));
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS,0,cloud.length/7);
  };
}

let yaw = 0, pitch = 0, phase = 0, frame = 0, last = 0;
let visible = false, dragging = null, draw;
let playing = !reduce.matches && !navigator.connection?.saveData;
function paint() {
  const a = yaw + .47*Math.sin(phase), b = pitch + .32*Math.sin(phase*1.43);
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  if (draw) draw(ca,sa,cb,sb);
  // The two leaders use the identical perspective transform to the shader.
  quarks.forEach(([x,y,z],i) => {
    const depth = ca*z-sa*x, scale = 400/(4-y*sb-depth*cb);
    const px = 136+(ca*x+sa*z)*scale, py = 116-(cb*y-sb*depth)*scale;
    if (i === 0 && vectors) vectors.setAttribute('transform','translate('+px+' '+py+')');
    lines[i].setAttribute('points',(i ? '235,47 212,47 ' : '37,185 60,185 ')+px+','+py);
  });
}
function tick(now) {
  if (now-last >= 1000/30 - 1) {
    phase += Math.min(70,now-last)*.00033;
    paint();
    last = now;
  }
  frame = requestAnimationFrame(tick);
}
function sync() {
  cancelAnimationFrame(frame);
  if (pause) {
    pause.setAttribute('aria-label',playing ? pause.dataset.pause : pause.dataset.play);
    pause.title = pause.getAttribute('aria-label');
    pause.classList.toggle('paused',!playing);
  }
  if (draw && playing && visible && !document.hidden && dragging === null) {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
}
function size() {
  // Keep fine strands legible at 1x without oversampling large displays.
  const width = Math.round(Math.min(1760,Math.max(940,canvas.clientWidth*Math.max(1.55,devicePixelRatio))));
  if (canvas.width !== width) {
    canvas.width = width;
    canvas.height = Math.round(width*halfHeight/halfWidth);
  }
  paint();
}
function reset() { yaw = pitch = phase = 0; paint(); }
function toggle() { playing = !playing; sync(); }
function mount() {
  const gl = canvas.getContext('webgl2',{alpha:false,depth:false,antialias:false});
  if (!gl) return;
  try {
    draw = renderer(gl);
  } catch (error) {
    console.warn('Using the static pion illustration.',error);
    return;
  }
  size();
  figure.classList.add('ready');
  canvas.tabIndex = 0;
  sync();
}
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  draw = null;
  figure.classList.remove('ready');
  canvas.tabIndex = -1;
  reset(); sync();
});
canvas.addEventListener('webglcontextrestored',mount);
pause?.addEventListener('click',toggle);
home?.addEventListener('click',reset);
canvas.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') yaw -= .16;
  else if (e.key === 'ArrowRight') yaw += .16;
  else if (e.key === 'ArrowUp') pitch += .16;
  else if (e.key === 'ArrowDown') pitch -= .16;
  else if (e.key === 'Home') reset();
  else if (e.key === ' ') toggle();
  else return;
  e.preventDefault(); paint();
});
let start;
canvas.addEventListener('pointerdown', e => {
  if (dragging !== null || !e.isPrimary || e.button !== 0 || !draw) return;
  dragging = e.pointerId;
  start = {x:e.clientX,y:e.clientY,yaw,pitch};
  canvas.setPointerCapture(dragging);
  sync();
});
canvas.addEventListener('pointermove', e => {
  if (dragging !== e.pointerId) return;
  const speed = 5/canvas.clientWidth;
  yaw = start.yaw + (e.clientX-start.x)*speed;
  pitch = start.pitch + (e.clientY-start.y)*speed;
  paint();
});
canvas.addEventListener('lostpointercapture', e => {
  if (dragging === e.pointerId) { dragging = null; sync(); }
});
reduce.addEventListener('change',() => { playing = !reduce.matches; sync(); });
document.addEventListener('visibilitychange',sync);
if (window.ResizeObserver) new ResizeObserver(size).observe(canvas);
else window.addEventListener('resize',size);
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(figure);
mount();
