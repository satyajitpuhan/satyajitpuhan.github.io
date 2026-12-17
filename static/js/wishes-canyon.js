/* A photographic Wishes scene, with a gentle camera drift and foreground petals. */

export function start(canvas, { photo, onReady, onSlow }) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || !photo) throw new Error('The Wishes photo scene needs a 2D canvas and an image.');

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const image = new Image();
  const petals = Array.from({ length: 9 }, () => ({
    x: Math.random(), y: Math.random(), phase: Math.random() * 2 * Math.PI,
    speed: 0.018 + Math.random() * 0.026, size: 1.5 + Math.random() * 3.3,
  }));
  let width, height, scale, frameId = 0, lastFrame = 0, ready = false;

  function draw(time) {
    const seconds = time / 1000;
    const drift = motion.matches ? 0 : Math.sin(seconds / 8);
    const cover = Math.max(width / image.naturalWidth, height / image.naturalHeight) * 1.04;
    const w = image.naturalWidth * cover;
    const h = image.naturalHeight * cover;
    const crop = width < height ? 0.41 : 0.5;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.drawImage(image, (width - w) * crop + drift * width * 0.009,
      (height - h) * 0.5 + drift * height * 0.006, w, h);

    if (motion.matches) return;
    for (const petal of petals) {
      const y = (petal.y + seconds * petal.speed) % 1;
      const x = (petal.x + seconds * petal.speed * 0.32) % 1;
      const flutter = Math.sin(seconds * 1.35 + petal.phase);
      ctx.save();
      ctx.translate(x * width + flutter * 18, (0.42 + 0.59 * y) * height);
      ctx.rotate(petal.phase + seconds * 0.85);
      ctx.globalAlpha = (0.28 + 0.34 * Math.sin(y * Math.PI));
      ctx.fillStyle = '#f1ae9f';
      ctx.beginPath();
      ctx.ellipse(0, 0, petal.size, petal.size * (0.32 + 0.24 * Math.abs(flutter)), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function tick(time) {
    if (time - lastFrame >= 32) {
      draw(time);
      lastFrame = time;
    }
    frameId = requestAnimationFrame(tick);
  }

  function resize() {
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2500000 / (width * height)));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    if (ready) draw(performance.now());
  }

  function updateMotion() {
    cancelAnimationFrame(frameId);
    if (!ready) return;
    draw(performance.now());
    if (!motion.matches) frameId = requestAnimationFrame(tick);
  }

  image.onload = () => {
    ready = true;
    resize();
    updateMotion();
    onReady();
  };
  image.onerror = onSlow;
  image.src = photo;
  window.addEventListener('resize', resize);
  motion.addEventListener('change', updateMotion);

  return {
    setTheme() {}, // The site changes the scene's opacity with its theme.
    stop() {
      cancelAnimationFrame(frameId);
      image.onload = image.onerror = null;
      window.removeEventListener('resize', resize);
      motion.removeEventListener('change', updateMotion);
    },
  };
}
