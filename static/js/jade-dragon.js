/* Bend the painted dragon along a travelling wave, keeping the head steady. */

export function start(canvas, { art, onReady, onSlow }) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !art) throw new Error('The jade dragon needs a 2D canvas and its artwork.');

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const image = new Image();
  const pointer = { x: 0, y: 0, time: -Infinity };
  const position = { x: 0, y: 0 };
  const TAU = Math.PI * 2;
  let width, height, scale, frame = 0, last = 0, elapsed = 0, ready = false;

  function draw(time, dt) {
    const moving = !motion.matches;
    elapsed += moving ? dt : 0;
    const seconds = elapsed / 1000;
    const nearby = moving && time - pointer.time < 2600;
    const follow = 1 - Math.exp(-dt / 580);
    position.x += ((nearby ? pointer.x : 0) - position.x) * follow;
    position.y += ((nearby ? pointer.y : 0) - position.y) * follow;
    if (!moving) position.x = position.y = 0;

    const size = Math.min(width * (width < 650 ? 0.90 : 0.72), height * 1.25, 1280);
    const depth = moving ? Math.sin(seconds * 0.42) : 0;
    const w = size * (1 + depth * 0.055);
    const h = w * image.naturalHeight / image.naturalWidth;
    const lift = moving ? Math.sin(seconds * 0.67) : 0;
    const driftX = (width - w) * (0.5 + depth * 0.28) + position.x * width * 0.10;
    const x = Math.max(4, Math.min(width - w - 4, driftX));
    const y = (height - h) * 0.47 + lift * height * 0.09 + position.y * height * 0.14;

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!moving) {
      ctx.drawImage(image, x, y, w, h);
      return;
    }

    const strips = 64;
    const slice = image.naturalWidth / strips;
    const piece = w / strips;
    const bend = u => Math.sin(TAU * (1.5 * u - seconds / 4.1)) * ((1 - u) ** 0.8) * w * 0.032;
    let left = bend(0);
    for (let i = 0; i < strips; i++) {
      const right = bend((i + 1) / strips);
      ctx.save();
      ctx.transform(1, (right - left) / piece, 0, 1, x + i * piece, y + left);
      ctx.drawImage(image, i * slice, 0, slice, image.naturalHeight, 0, 0, piece, h);
      ctx.restore();
      left = right;
    }
  }

  function tick(time) {
    if (time - last >= 28) {
      draw(time, Math.min(time - last, 70));
      last = time;
    }
    frame = requestAnimationFrame(tick);
  }

  function resize() {
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2300000 / (width * height)));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    if (ready) draw(performance.now(), 0);
  }

  function updateMotion() {
    cancelAnimationFrame(frame);
    if (!ready) return;
    last = performance.now();
    draw(last, 0);
    if (!motion.matches) frame = requestAnimationFrame(tick);
  }

  function move(event) {
    pointer.x = event.clientX / width * 2 - 1;
    pointer.y = event.clientY / height * 2 - 1;
    pointer.time = performance.now();
  }

  image.onload = () => {
    resize();
    ready = true;
    updateMotion();
    onReady();
  };
  image.onerror = onSlow;
  image.src = art;
  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', move, { passive: true });
  motion.addEventListener('change', updateMotion);

  return {
    setTheme() {},
    stop() {
      cancelAnimationFrame(frame);
      image.onload = image.onerror = null;
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', move);
      motion.removeEventListener('change', updateMotion);
    },
  };
}
