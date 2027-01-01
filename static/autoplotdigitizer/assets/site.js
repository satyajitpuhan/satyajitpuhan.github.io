(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var all = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  all('[data-copy]').forEach(function (b) { b.addEventListener('click', function () {
    var t = b.textContent, el = $(b.getAttribute('data-copy')), say = function (m) { b.textContent = m; setTimeout(function () { b.textContent = t; }, 1800); };
    if (el && navigator.clipboard) navigator.clipboard.writeText(el.textContent.trim()).then(function () { say('Copied'); }, function () { say('Select the text and copy it'); });
  }); });

  /* examples: original, what was read, drawn from the data */
  all('[data-views]').forEach(function (box) { var img = $('.pic img', box), bs = all('button[data-src]', box); bs.forEach(function (b) { b.addEventListener('click', function () {
    img.src = b.getAttribute('data-src'); img.alt = b.getAttribute('data-alt'); bs.forEach(function (o) { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
  }); }); });

  /* home page: the red cross goes from point to point over the scan; positions and values are those the digitizer returned */
  var cv = $('#scan'), D = window.SCAN; if (!cv || !D) return;
  var c = cv.getContext('2d'), img = new Image(), rows = $('#scan-rows'), RED = '#cf1f3a'; cv.width = D.W; cv.height = D.H;
  var f = function (v) { return Number(v).toFixed(2); }, still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var bar = function (q, k) { c.strokeStyle = RED; c.lineWidth = 2; c.beginPath(); c.moveTo(q[2], q[3]); c.lineTo(q[4], q[5]); c.moveTo(q[2] - 6, q[3]); c.lineTo(q[2] + 6, q[3]); c.moveTo(q[4] - 6, q[5]); c.lineTo(q[4] + 6, q[5]); c.stroke(); c.beginPath(); c.arc(q[0], q[1], k ? 9 : 7, 0, 7); c.stroke(); };
  var draw = function (n, x, y, cross) {
    c.drawImage(img, 0, 0, D.W, D.H); var i;
    if (cross === false) { c.strokeStyle = RED; c.lineWidth = 2; c.beginPath(); D.l.forEach(function (p, k) { if (k) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); c.stroke(); }
    for (i = 0; i < n; i++) bar(D.p[i]);
    if (cross) { c.strokeStyle = RED; c.lineWidth = 1.2; c.beginPath(); c.moveTo(0, y); c.lineTo(D.W, y); c.moveTo(x, 0); c.lineTo(x, D.H); c.stroke(); }
  };
  var fill = function (n) { rows.innerHTML = D.v.map(function (v, i) { return '<tr' + (i === n - 1 ? ' class="now"' : '') + '>' + v.map(function (q) { return '<td>' + (i < n ? f(q) : '&nbsp;') + '</td>'; }).join('') + '</tr>'; }).join(''); };
  var run = function () { var t0 = null, N = D.p.length, step = 620, shown = -1; var tick = function (t) {
    if (t0 === null) t0 = t; var s = (t - t0) / step, k = Math.floor(s); if (k >= N) { fill(N); draw(N, 0, 0, false); return; }
    var a = k ? D.p[k - 1] : [40, 40], b = D.p[k], u = Math.min(1, (s - k) / 0.6); u = u * u * (3 - 2 * u); var got = s - k > 0.6 ? k + 1 : k; if (got !== shown) { fill(got); shown = got; } draw(got, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, true); requestAnimationFrame(tick); }; requestAnimationFrame(tick); };
  img.onload = function () { fill(D.p.length); draw(D.p.length, 0, 0, false); if (still || !window.IntersectionObserver) return; var o = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { o.disconnect(); run(); } }, { threshold: 0.5 }); o.observe(cv); };
  img.src = 'assets/examples/old.jpg';
})();
