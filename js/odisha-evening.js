/* A coastal sunset with a walking dog layered over a photographic hillside. */

const DOG_TIMER = 32;
const DOG_FRAMES = 6;

function imageFrom(url) {
  const image = new Image();
  const loaded = new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = reject;
  });
  image.src = url;
  return loaded;
}

export function start(canvas, { photo, sprite, onReady, onSlow }) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || !photo || !sprite) throw new Error('The Odisha scene requires a backdrop and a dog sprite.');

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let scene, dog, width, height, scale, frame = 0, elapsed = 0, last = 0;
  let stopped = false, paused = false;

  function drawSunset(left, top, w, h, time) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const sunX = left + w * 0.048;
    const sunY = top + h * 0.409;
    const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, h * 0.095);
    glow.addColorStop(0, 'rgba(255, 142, 67,' + (0.075 + Math.sin(time * 0.72) * 0.023) + ')');
    glow.addColorStop(1, 'rgba(255, 142, 67, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sunX - h * 0.095, sunY - h * 0.095, h * 0.19, h * 0.19);
    for (let i = 0; i < 15; i++) {
      const depth = i / 15;
      const phase = Math.sin(time * (0.8 + depth) + i * 2.4);
      const x = left + w * (0.047 + Math.sin(i * 17.3) * (0.004 + depth * 0.013));
      const y = top + h * (0.478 + 0.075 * depth);
      ctx.fillStyle = 'rgba(255, 172, 98,' + (0.018 + 0.035 * (1 + phase) * depth) + ')';
      ctx.fillRect(x, y, w * (0.003 + 0.009 * depth), Math.max(0.5, h * depth * 0.0018));
    }
    ctx.restore();
  }

  function drawDog(left, top, w, h, time) {
    const phase = (time + 3.2) % DOG_TIMER;
    const walkingRight = phase < 9;
    const walkingLeft = phase >= 16 && phase < 26;
    const stride = walkingRight ? phase / 9 : walkingLeft ? 1 - (phase - 16) / 10 : phase < 16 ? 1 : 0;
    const direction = phase < 12 || phase >= 30 ? 1 : -1;
    const min = Math.max(0.52, (8 - left) / w + 0.07);
    const max = Math.max(min, Math.min(0.87, (width - 8 - left) / w - 0.07));
    const x = left + w * (min + (max - min) * stride);
    const ground = top + h * (0.925 + 0.018 * Math.sin(Math.PI * stride));
    const index = walkingRight || walkingLeft ? Math.floor(time * 8.5) % DOG_FRAMES : 3;
    const cellW = dog.naturalWidth / 3;
    const cellH = dog.naturalHeight / 2;
    const dogW = w * (0.114 + 0.009 * Math.sin(Math.PI * stride));
    const dogH = dogW * cellH / cellW;

    ctx.save();
    ctx.translate(x, ground);
    ctx.scale(direction, 1);
    const shadow = ctx.createRadialGradient(0, -dogH * 0.01, 0, 0, 0, dogW * 0.47);
    shadow.addColorStop(0, 'rgba(29,20,14,0.38)');
    shadow.addColorStop(1, 'rgba(29,20,14,0)');
    ctx.save();
    ctx.scale(1, 0.16);
    ctx.fillStyle = shadow;
    ctx.fillRect(-dogW * 0.47, -dogW * 0.47, dogW * 0.94, dogW * 0.94);
    ctx.restore();
    ctx.filter = 'brightness(0.89) saturate(0.9)';
    ctx.drawImage(dog, (index % 3) * cellW, Math.floor(index / 3) * cellH, cellW, cellH,
      -dogW * 0.5, -dogH * 0.98, dogW, dogH);
    ctx.restore();
  }

  function draw() {
    const time = elapsed / 1000;
    const fit = Math.min(width / scene.naturalWidth, height / scene.naturalHeight);
    const w = scene.naturalWidth * fit;
    const h = scene.naturalHeight * fit;
    const left = (width - w) * 0.5;
    const top = (height - h) * 0.5;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (width - w > 1 || height - h > 1) {
      const dusk = ctx.createLinearGradient(0, 0, 0, height);
      dusk.addColorStop(0, '#412e29');
      dusk.addColorStop(0.45, '#221c1a');
      dusk.addColorStop(1, '#181710');
      ctx.fillStyle = dusk;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(scene, left, top, w, h);
    drawSunset(left, top, w, h, time);
    drawDog(left, top, w, h, time);
  }

  function tick(time) {
    const dt = time - last;
    if (dt >= 32) {
      elapsed += Math.min(dt, 85);
      last = time;
      draw();
    }
    frame = requestAnimationFrame(tick);
  }

  function resize() {
    width = canvas.clientWidth || window.innerWidth;
    height = canvas.clientHeight || window.innerHeight;
    scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2500000 / (width * height)));
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    if (scene) draw();
  }

  function updateMotion() {
    cancelAnimationFrame(frame);
    if (!scene || stopped) return;
    last = performance.now();
    draw();
    if (!paused && !motion.matches) frame = requestAnimationFrame(tick);
  }

  Promise.all([imageFrom(photo), imageFrom(sprite)]).then(([backdrop, dogSheet]) => {
    if (stopped) return;
    scene = backdrop;
    dog = dogSheet;
    resize();
    updateMotion();
    onReady();
  }).catch(() => { if (!stopped) onSlow(); });

  window.addEventListener('resize', resize);
  motion.addEventListener('change', updateMotion);

  return {
    setTheme() {},
    setPaused(value) {
      paused = value;
      updateMotion();
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      motion.removeEventListener('change', updateMotion);
    },
  };
}
