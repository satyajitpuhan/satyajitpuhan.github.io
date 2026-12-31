/* =============================================================================
   site.js — all front-end behaviour for satyajitpuhan.github.io
   Vanilla, dependency-free, ~1 file. Loaded with `defer`.
   Every feature is independently guarded: a missing element never breaks
   the rest of the page.
   ========================================================================== */
(function () {
  'use strict';

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $  = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var on = function (el, ev, fn, o) { if (el) el.addEventListener(ev, fn, o); };

  /* ---- shared scroll bus: one listener, one rAF ------------------------- */
  var subs = [], ticking = false;
  function frame() {
    ticking = false;
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    for (var i = 0; i < subs.length; i++) { try { subs[i](y); } catch (e) {} }
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  function bus(fn) { subs.push(fn); fn(window.scrollY || 0); }

  /* ---- 1. theme -------------------------------------------------------- */
  (function theme() {
    var root = document.documentElement;
    function apply(t) {
      // Always stamp the attribute: `:root:not([data-theme="dark"])` inside the
      // prefers-color-scheme media query would otherwise override an explicit
      // "dark" choice made on a machine whose OS is set to light.
      root.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
      $$('[data-theme-toggle]').forEach(function (b) {
        b.setAttribute('aria-label', t === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
        var s = b.querySelector('[data-theme-icon]');
        if (s) s.textContent = t === 'light' ? '🌙' : '☀️';
      });
    }
    var current = root.getAttribute('data-theme') === 'light' ? 'light'
                : root.getAttribute('data-theme') === 'dark' ? 'dark'
                : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    apply(current);
    $$('[data-theme-toggle]').forEach(function (b) {
      on(b, 'click', function () {
        current = current === 'light' ? 'dark' : 'light';
        apply(current);
        try { localStorage.setItem('sp-theme', current); } catch (e) {}
      });
    });
  })();

  /* ---- 2. nav: sticky, burger, scroll-spy ------------------------------ */
  (function nav() {
    var bar = $('.nav');
    if (bar) bus(function (y) { bar.classList.toggle('is-stuck', y > 24); });

    var burger = $('[data-nav-toggle]'), links = $('#nav-links');
    if (burger && links) {
      on(burger, 'click', function () {
        var open = links.classList.toggle('is-open');
        burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      $$('a', links).forEach(function (a) {
        on(a, 'click', function () {
          links.classList.remove('is-open');
          burger.setAttribute('aria-expanded', 'false');
        });
      });
      on(document, 'keydown', function (e) {
        if (e.key === 'Escape') { links.classList.remove('is-open'); burger.setAttribute('aria-expanded', 'false'); }
      });
    }

    var spy = $$('.nav__link[href*="#"]').filter(function (a) {
      var h = a.getAttribute('href') || '';
      return h.indexOf('#') > -1 && h.split('#')[1];
    });
    var targets = spy.map(function (a) { return document.getElementById(a.getAttribute('href').split('#')[1]); });
    if (targets.some(Boolean)) {
      bus(function (y) {
        var best = -1, bestTop = -Infinity, probe = y + (window.innerHeight * 0.28);
        targets.forEach(function (t, i) {
          if (!t) return;
          var top = t.offsetTop;
          if (top <= probe && top > bestTop) { bestTop = top; best = i; }
        });
        spy.forEach(function (a, i) { a.classList.toggle('is-active', i === best); });
      });
    }
  })();

  /* ---- 3. reading progress + to-top ------------------------------------ */
  (function progress() {
    var bar = $('#progress'), top = $('.to-top');
    bus(function (y) {
      if (bar) {
        var h = document.documentElement.scrollHeight - window.innerHeight;
        var pct = h > 0 ? Math.min(100, Math.max(0, y / h * 100)) : 0;
        bar.style.width = pct + '%';
        bar.setAttribute('aria-valuenow', Math.round(pct));
      }
      if (top) top.classList.toggle('is-on', y > 600);
    });
    on(top, 'click', function () { window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' }); });
  })();

  /* ---- 4. reveal on scroll --------------------------------------------- */
  (function reveal() {
    var items = $$('.reveal');
    if (!items.length) return;
    if (reduced || !('IntersectionObserver' in window)) {
      items.forEach(function (i) { i.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    items.forEach(function (i) { io.observe(i); });
  })();

  /* ---- 5. count-up numbers + skill bars -------------------------------- */
  function countUp(el, end) {
    end = Number(end) || 0;
    if (reduced) { el.textContent = end; return; }
    var start = 0, t0 = null, dur = 1200;
    function step(ts) {
      if (t0 === null) t0 = ts;
      var p = Math.min((ts - t0) / dur, 1);
      el.textContent = Math.floor((p * (2 - p)) * (end - start) + start);
      if (p < 1) requestAnimationFrame(step); else el.textContent = end;
    }
    requestAnimationFrame(step);
  }
  (function counters() {
    var nums = $$('[data-count]'), bars = $$('.skill__fill');
    var seen = new WeakSet();
    function run(el) {
      if (seen.has(el)) return; seen.add(el);
      if (el.hasAttribute('data-count')) countUp(el, el.getAttribute('data-count'));
      else el.style.width = (el.getAttribute('data-pct') || 0) + '%';
    }
    var all = nums.concat(bars);
    if (!all.length) return;
    if (!('IntersectionObserver' in window)) { all.forEach(run); return; }
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { run(e.target); io.unobserve(e.target); } });
    }, { threshold: 0.3 });
    all.forEach(function (e) { io.observe(e); });
  })();

  /* ---- 6. tabs (resume) ------------------------------------------------ */
  $$('[data-tabs]').forEach(function (group) {
    var tabs = $$('[role="tab"]', group);
    tabs.forEach(function (tab) {
      on(tab, 'click', function () {
        tabs.forEach(function (t) {
          var sel = t === tab;
          t.setAttribute('aria-selected', sel ? 'true' : 'false');
          var panel = document.getElementById(t.getAttribute('aria-controls'));
          if (panel) panel.hidden = !sel;
        });
      });
    });
  });

  /* ---- 7. publication filter + search ---------------------------------- */
  (function publications() {
    var list = $('#pub-list');
    if (!list) return;
    var cards = $$('[data-pub]', list);
    var input = $('#pub-search-input');
    var empty = $('#pub-empty');
    var countEl = $('#pub-count');
    var active = 'all', yearSel = $('#pub-year'), sortSel = $('#pub-sort');

    function sort() {
      var mode = sortSel ? sortSel.value : 'new';
      var key = function (c) { return mode === 'cited' ? -(+c.getAttribute('data-cites') || 0) : c.getAttribute('data-date') || ''; };
      var sorted = cards.slice().sort(function (a, b) {
        var ka = key(a), kb = key(b);
        if (mode === 'cited') return ka - kb || (b.getAttribute('data-date') > a.getAttribute('data-date') ? 1 : -1);
        return mode === 'old' ? (ka > kb ? 1 : -1) : (ka < kb ? 1 : -1);
      });
      sorted.forEach(function (c) { list.appendChild(c); });
    }
    function apply() {
      var q = (input && input.value || '').trim().toLowerCase();
      var yr = yearSel ? yearSel.value : 'all';
      var shown = 0;
      cards.forEach(function (c) {
        var kind = c.getAttribute('data-kind') || '';
        var hay = (c.getAttribute('data-pub') || '').toLowerCase();
        var ok = (active === 'all' || kind === active) && (!q || hay.indexOf(q) > -1) && (yr === 'all' || c.getAttribute('data-year') === yr);
        c.hidden = !ok;
        if (ok) shown++;
      });
      if (empty) empty.hidden = shown !== 0;
      if (countEl) countEl.textContent = shown;
    }
    $$('[data-filter]').forEach(function (b) {
      on(b, 'click', function () {
        active = b.getAttribute('data-filter');
        $$('[data-filter]').forEach(function (o) { o.setAttribute('aria-pressed', o === b ? 'true' : 'false'); });
        apply();
      });
    });
    on(input, 'input', apply);
    on(yearSel, 'change', apply);
    on(sortSel, 'change', function () { sort(); apply(); });
    apply();
  })();

  /* ---- 7b. one-click BibTeX from INSPIRE-HEP --------------------------- */
  (function bibtex() {
    var btns = $$('[data-bibtex]');
    if (!btns.length) return;
    var toast = document.createElement('div');
    toast.className = 'toast'; toast.setAttribute('role', 'status'); toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
    function say(msg) { toast.textContent = msg; toast.classList.add('is-on'); clearTimeout(toast._t); toast._t = setTimeout(function () { toast.classList.remove('is-on'); }, 2600); }
    var or = document.documentElement.lang === 'or';
    btns.forEach(function (b) {
      on(b, 'click', function (e) {
        if (!window.fetch || !navigator.clipboard) return;   // plain link fallback: opens the BibTeX
        e.preventDefault();
        b.classList.add('is-busy');
        fetch('https://inspirehep.net/api/literature/' + b.getAttribute('data-bibtex') + '?format=bibtex')
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
          .then(function (t) { return navigator.clipboard.writeText(t.trim()); })
          .then(function () { say(or ? 'BibTeX କପି ହେଲା' : 'BibTeX copied to clipboard'); })
          .catch(function () { window.open(b.href, '_blank', 'noopener'); })
          .then(function () { b.classList.remove('is-busy'); });
      });
    });
  })();

  /* ---- 8. gallery lightbox --------------------------------------------- */
  (function lightbox() {
    var items = $$('[data-lightbox]');
    if (!items.length) return;
    var box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML =
      '<button class="lightbox__close" aria-label="Close">&times;</button>' +
      '<button class="lightbox__nav lightbox__nav--prev" aria-label="Previous">&#8249;</button>' +
      '<button class="lightbox__nav lightbox__nav--next" aria-label="Next">&#8250;</button>' +
      '<div><img alt=""><p class="lightbox__cap"></p></div>';
    document.body.appendChild(box);
    var img = $('img', box), cap = $('.lightbox__cap', box), idx = 0, opener = null;

    function show(i) {
      idx = (i + items.length) % items.length;
      var el = items[idx];
      img.src = el.getAttribute('data-lightbox');
      img.alt = el.getAttribute('data-caption') || '';
      cap.textContent = el.getAttribute('data-caption') || '';
    }
    function open(i, from) { opener = from; show(i); box.classList.add('is-open'); document.body.style.overflow = 'hidden'; $('.lightbox__close', box).focus(); }
    function close() { box.classList.remove('is-open'); document.body.style.overflow = ''; if (opener) opener.focus(); }

    items.forEach(function (el, i) {
      on(el, 'click', function (e) { e.preventDefault(); open(i, el); });
      on(el, 'keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(i, el); } });
    });
    on($('.lightbox__close', box), 'click', close);
    on($('.lightbox__nav--prev', box), 'click', function () { show(idx - 1); });
    on($('.lightbox__nav--next', box), 'click', function () { show(idx + 1); });
    on(box, 'click', function (e) { if (e.target === box) close(); });
    on(document, 'keydown', function (e) {
      if (!box.classList.contains('is-open')) return;
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowLeft') show(idx - 1);
      if (e.key === 'ArrowRight') show(idx + 1);
    });
  })();

  /* ---- 9. command palette (Ctrl/Cmd-K) --------------------------------- */
  (function palette() {
    var data = window.SITE_SEARCH_INDEX;
    var box = $('#palette');
    if (!box || !data || !data.length) return;
    var input = $('#palette-input'), results = $('#palette-results'), cursor = 0, view = [];

    function render(items) {
      view = items.slice(0, 12);
      cursor = 0;
      results.innerHTML = view.length
        ? view.map(function (r, i) {
            return '<a class="palette__item' + (i === 0 ? ' is-active' : '') + '" href="' + r.url + '">' +
                   '<b></b><span></span></a>';
          }).join('')
        : '<p class="palette__item dim">No matches.</p>';
      $$('.palette__item', results).forEach(function (node, i) {
        if (!view[i]) return;
        var b = node.querySelector('b'), s = node.querySelector('span');
        if (b) b.textContent = view[i].title;
        if (s) s.textContent = view[i].kind + (view[i].meta ? ' · ' + view[i].meta : '');
      });
    }
    function search(q) {
      q = q.trim().toLowerCase();
      if (!q) return render(data.slice(0, 12));
      var out = data.filter(function (r) { return (r.title + ' ' + (r.meta || '') + ' ' + (r.body || '')).toLowerCase().indexOf(q) > -1; });
      render(out);
    }
    function open() { box.classList.add('is-open'); input.value = ''; search(''); input.focus(); document.body.style.overflow = 'hidden'; }
    function close() { box.classList.remove('is-open'); document.body.style.overflow = ''; }

    $$('[data-palette-open]').forEach(function (b) { on(b, 'click', open); });
    on(box, 'click', function (e) { if (e.target === box) close(); });
    on(input, 'input', function () { search(input.value); });
    on(document, 'keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.classList.contains('is-open') ? close() : open(); return; }
      if (e.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); open(); return; }
      if (!box.classList.contains('is-open')) return;
      if (e.key === 'Escape') close();
      var nodes = $$('.palette__item', results);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        cursor = Math.max(0, Math.min(nodes.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)));
        nodes.forEach(function (n, i) { n.classList.toggle('is-active', i === cursor); });
        if (nodes[cursor]) nodes[cursor].scrollIntoView({ block: 'nearest' });
      }
      if (e.key === 'Enter' && nodes[cursor] && nodes[cursor].href) { window.location.href = nodes[cursor].href; }
    });
  })();

  /* ---- 10. INSPIRE live statistics ------------------------------------- */
  (function stats() {
    var slots = {
      papers:    $$('[data-stat="papers"]'),
      citations: $$('[data-stat="citations"]'),
      hindex:    $$('[data-stat="hindex"]')
    };
    if (!slots.papers.length && !slots.citations.length && !slots.hindex.length) return;

    var seed = window.INSPIRE_STATS || {};

    function paint(s) {
      Object.keys(slots).forEach(function (k) {
        if (s[k] == null) return;
        slots[k].forEach(function (el) {
          el.setAttribute('data-count', s[k]);
          if (el.textContent.trim() !== '0' && el.textContent.trim() !== '') countUp(el, s[k]);
        });
      });
    }
    paint(seed);

    if (!window.fetch) return;
    var url = 'https://inspirehep.net/api/literature?q=a%20Satyajit.Puhan.1&size=250&fields=citation_count,control_number';
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 7000);
    fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { clearTimeout(timer); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        var excluded = (window.INSPIRE_EXCLUDE || []).map(Number);
        var hits = ((d.hits && d.hits.hits) || []).filter(function (h) {
          return h.metadata && excluded.indexOf(h.metadata.control_number) === -1;
        });
        if (!hits.length) throw new Error('empty');
        var counts = hits.map(function (h) { return h.metadata.citation_count || 0; }).sort(function (a, b) { return b - a; });
        var h = 0;
        for (var i = 0; i < counts.length; i++) { if (counts[i] >= i + 1) h = i + 1; else break; }
        var live = { papers: hits.length, citations: counts.reduce(function (a, b) { return a + b; }, 0), hindex: h };
        // never regress below the figures committed by the daily sync
        if (seed.papers    && live.papers    < seed.papers)    live.papers = seed.papers;
        if (seed.citations && live.citations < seed.citations) live.citations = seed.citations;
        if (seed.hindex    && live.hindex    < seed.hindex)    live.hindex = seed.hindex;
        paint(live);
      })
      .catch(function () { /* keep the synced figures */ });
  })();

  /* ---- 11. assistant --------------------------------------------------- */
  (function assistant() {
    var fab = $('#assistant-fab'), panel = $('#assistant');
    if (!fab || !panel) return;
    var log = $('#assistant-log'), form = $('#assistant-form'), input = $('#assistant-input');
    var kb = window.ASSISTANT_KB || { quick: [], entries: [] };
    var greeted = false;

    function bubble(html, who) {
      var d = document.createElement('div');
      d.className = 'bubble bubble--' + who;
      d.innerHTML = html;
      log.appendChild(d);
      log.scrollTop = log.scrollHeight;
    }
    function answer(q) {
      var s = q.toLowerCase(), best = null, score = 0;
      kb.entries.forEach(function (e) {
        var n = 0;
        e.k.forEach(function (kw) { if (s.indexOf(kw) > -1) n += kw.length; });
        if (n > score) { score = n; best = e; }
      });
      return best ? best.a : "I don't have that one yet — try <b>publications</b>, <b>research</b>, <b>education</b>, <b>contact</b>, or press <kbd>Ctrl</kbd>+<kbd>K</kbd> to search the whole site.";
    }
    function ask(q) {
      bubble(q.replace(/[<>]/g, ''), 'me');
      setTimeout(function () { bubble(answer(q), 'bot'); }, 220);
    }
    function open() {
      panel.classList.add('is-open');
      if (!greeted) {
        greeted = true;
        bubble(kb.greeting || 'Hi! Ask me anything about Satyajit’s research.', 'bot');
      }
      if (input) input.focus();
    }
    on(fab, 'click', function () { panel.classList.contains('is-open') ? panel.classList.remove('is-open') : open(); });
    on($('#assistant-close'), 'click', function () { panel.classList.remove('is-open'); });
    on(form, 'submit', function (e) {
      e.preventDefault();
      var v = (input.value || '').trim();
      if (!v) return;
      input.value = '';
      ask(v);
    });
    $$('#assistant-quick button').forEach(function (b) {
      on(b, 'click', function () { ask(b.getAttribute('data-q') || b.textContent); });
    });
    on(document, 'keydown', function (e) { if (e.key === 'Escape') panel.classList.remove('is-open'); });
  })();

  /* ---- 11a. the running year in Taiwan (footer, citation chart): changes by itself at
         midnight of 31 December, also between two builds --------------------------- */
  function yearNow() { return String(new Date(Date.now() + 8 * 3600e3).getUTCFullYear()); }
  $$('[data-year-now]').forEach(function (el) { el.textContent = yearNow(); });

  /* ---- 11b. citations-per-year chart: refresh live from INSPIRE-HEP's own
         citations-by-year facet (the same numbers as the author profile), so the
         bars agree with the live total above them between daily syncs ---------- */
  (function citeChart() {
    var charts = $$('[data-cite-chart]');
    if (!charts.length || !window.fetch) return;
    var url = 'https://inspirehep.net/api/literature/facets?q=a%20Satyajit.Puhan.1&facet_name=citations-by-year';
    fetch(url)
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        var v = d && d.aggregations && d.aggregations.citations_by_year && d.aggregations.citations_by_year.value;
        if (!v) throw new Error('no facet');
        if (!Object.keys(v).length) throw new Error('empty');
        // the running year in Taiwan, whatever the day of the last build; 0 until its first citation
        var now = yearNow();
        if (!(now in v)) v[now] = 0;
        var years = Object.keys(v).sort();
        var max = Math.max.apply(null, years.map(function (y) { return v[y]; })) || 1;
        charts.forEach(function (ch) {
          var ol = $('.cite-chart__bars', ch), soFar = ch.getAttribute('data-so-far') || 'so far';
          ol.innerHTML = years.map(function (y) {
            var n = v[y], part = y === now;
            return '<li class="cite-chart__bar' + (part ? ' cite-chart__bar--partial' : '') + '" style="--p:' + Math.round(n * 100 / max) + '" data-year="' + y + '">' +
              '<span class="cite-chart__n">' + n + '</span><span class="cite-chart__col" aria-hidden="true"></span>' +
              '<span class="cite-chart__y">' + y + (part ? '<small>' + soFar + '</small>' : '') + '</span></li>';
          }).join('');
          var live = $('[data-cite-live]', ch); if (live) live.hidden = false;
        });
      })
      .catch(function () { /* keep the synced histogram */ });
  })();

  /* ---- 13. hero: a hadron — three valence quarks bound by gluon flux tubes,
         with short-lived quark–antiquark pairs popping out of the field ----- */
  (function hadron() {
    var cv = $('[data-hadron]');
    if (!cv || !cv.getContext) return;
    var ctx = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
    var W = 0, H = 0, running = false, visible = true, t0 = performance.now(), pairs = [], raf = 0, cols = [];
    function css(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#e8a444'; }
    function colours() { cols = [css('--q-red'), css('--q-green'), css('--q-blue')]; }  // the three colour charges
    function size() {
      var r = cv.getBoundingClientRect(); W = r.width; H = r.height;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function quarks(t) {
      var cx = W / 2, cy = H / 2, rx = W * 0.46, ry = H * 0.45, out = [];
      for (var i = 0; i < 3; i++) {
        var a = t * 0.00016 + i * 2.0944 + 0.35 * Math.sin(t * 0.0007 + i * 1.7);
        var wob = 1 + 0.06 * Math.sin(t * 0.0011 + i * 2.3);
        out.push({ x: cx + Math.cos(a) * rx * wob, y: cy + Math.sin(a) * ry * wob, c: cols[i] });
      }
      return out;
    }
    function tube(a, j, t, k) {
      // a slightly wavy flux tube from the junction to the quark
      var mx = (a.x + j.x) / 2, my = (a.y + j.y) / 2, dx = a.x - j.x, dy = a.y - j.y, L = Math.hypot(dx, dy) || 1;
      var off = 14 * Math.sin(t * 0.0013 + k * 1.9);
      var qx = mx - dy / L * off, qy = my + dx / L * off;
      var g = ctx.createLinearGradient(j.x, j.y, a.x, a.y);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, a.c);
      for (var w = 0; w < 3; w++) {
        ctx.beginPath(); ctx.moveTo(j.x, j.y); ctx.quadraticCurveTo(qx, qy, a.x, a.y);
        ctx.strokeStyle = g; ctx.globalAlpha = [0.10, 0.22, 0.55][w]; ctx.lineWidth = [16, 7, 1.6][w]; ctx.stroke();
      }
      ctx.globalAlpha = 1;
      return { qx: qx, qy: qy };
    }
    function draw(t) {
      ctx.clearRect(0, 0, W, H);
      var q = quarks(t), j = { x: (q[0].x + q[1].x + q[2].x) / 3, y: (q[0].y + q[1].y + q[2].y) / 3 };
      var ctl = q.map(function (a, k) { return tube(a, j, t, k); });
      // sea pairs: born on a tube, drift apart, fade
      if (!reduced && Math.random() < 0.035 && pairs.length < 6) {
        var k = (Math.random() * 3) | 0, s = 0.3 + Math.random() * 0.5, a = q[k], c = ctl[k];
        var px = (1 - s) * (1 - s) * j.x + 2 * (1 - s) * s * c.qx + s * s * a.x;
        var py = (1 - s) * (1 - s) * j.y + 2 * (1 - s) * s * c.qy + s * s * a.y;
        var ang = Math.random() * 6.283;
        pairs.push({ x: px, y: py, vx: Math.cos(ang) * 0.35, vy: Math.sin(ang) * 0.35, born: t, c: a.c });
      }
      pairs = pairs.filter(function (p) { return t - p.born < 1800 && t >= p.born; });
      pairs.forEach(function (p) {
        var age = (t - p.born) / 1800, d = age * 26;
        ctx.globalAlpha = Math.sin(age * Math.PI) * 0.8; ctx.fillStyle = p.c; ctx.strokeStyle = p.c; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(p.x + p.vx * d * 3, p.y + p.vy * d * 3, 2.4, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.arc(p.x - p.vx * d * 3, p.y - p.vy * d * 3, 2.4, 0, 6.283); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      q.forEach(function (a) {
        var g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, 20);
        g.addColorStop(0, a.c); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(a.x, a.y, 20, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(a.x, a.y, 3.2, 0, 6.283); ctx.fill();
      });
    }
    function loop(now) { if (!running) return; draw(now - t0); raf = requestAnimationFrame(loop); }
    function start() { if (running || reduced || !visible || document.hidden) return; running = true; raf = requestAnimationFrame(loop); }
    function stop() { running = false; cancelAnimationFrame(raf); }
    colours(); size(); draw(1200);
    on(window, 'resize', function () { size(); draw(performance.now() - t0); });
    new MutationObserver(function () { colours(); if (!running) draw(performance.now() - t0); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) start(); else stop(); }).observe(cv);
    }
    on(document, 'visibilitychange', function () { if (document.hidden) stop(); else start(); });
    start();
  })();

  /* ---- 13b. a soft light follows the pointer across cards (CSS reads --mx/--my) */
  (function spotlight() {
    if (reduced || !(window.matchMedia && window.matchMedia('(hover: hover)').matches)) return;
    var sel = '.card, .news-item, .person, .plan', cur = null, x = 0, y = 0, raf = 0;
    function paint() {
      raf = 0;
      if (!cur) return;
      var r = cur.getBoundingClientRect();
      cur.style.setProperty('--mx', (x - r.left) + 'px');
      cur.style.setProperty('--my', (y - r.top) + 'px');
    }
    on(document, 'pointermove', function (e) {
      cur = e.target && e.target.closest ? e.target.closest(sel) : null;
      x = e.clientX; y = e.clientY;
      if (cur && !raf) raf = requestAnimationFrame(paint);
    }, { passive: true });
  })();

  /* ---- 14. CV download: the resume page has a print stylesheet --------- */
  $$('[data-print]').forEach(function (b) {
    on(b, 'click', function () {
      $$('.reveal').forEach(function (el) { el.classList.add('is-in'); });
      window.print();
    });
  });

  /* ---- 15. visualizations: live preview on hover, in-page full-screen viewer.
         A preview iframe exists only while its card is hovered or focused, so at
         most one simulation runs in the background at a time. ------------------ */
  (function vizLab() {
    var cards = $$('[data-viz]');
    if (!cards.length) return;
    var canHover = window.matchMedia && window.matchMedia('(hover: hover)').matches;
    cards.forEach(function (card) {
      var screen = $('.viz-card__screen', card), timer = 0;
      function show() {
        if (!canHover || reduced || $('iframe', screen)) return;
        timer = setTimeout(function () {
          var f = document.createElement('iframe');
          f.src = card.getAttribute('data-viz'); f.tabIndex = -1; f.setAttribute('aria-hidden', 'true'); f.title = '';
          f.onload = function () { screen.classList.add('is-live'); };
          screen.appendChild(f);
        }, 180);
      }
      function hide() {
        clearTimeout(timer); screen.classList.remove('is-live');
        var f = $('iframe', screen); if (f) setTimeout(function () { if (!screen.classList.contains('is-live')) f.remove(); }, 450);
      }
      on(card, 'mouseenter', show); on(card, 'focus', show);
      on(card, 'mouseleave', hide); on(card, 'blur', hide);
    });

    var box = $('#viz-viewer');
    if (!box) return;
    var frame = $('iframe', box), title = $('#viz-viewer-title', box), ext = $('#viz-viewer-open', box), opener = null;
    function close() {
      box.classList.remove('is-open'); box.hidden = true; frame.src = 'about:blank';
      document.body.style.overflow = ''; if (opener) opener.focus();
    }
    cards.forEach(function (card) {
      on(card, 'click', function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;   // let new-tab gestures through
        e.preventDefault(); opener = card;
        var src = card.getAttribute('data-viz');
        title.textContent = card.getAttribute('data-viz-title') || ''; frame.title = title.textContent;
        ext.href = src; frame.src = src;
        box.hidden = false; box.classList.add('is-open'); document.body.style.overflow = 'hidden';
        $('#viz-viewer-close', box).focus();
      });
    });
    on($('#viz-viewer-close', box), 'click', close);
    on(document, 'keydown', function (e) { if (e.key === 'Escape' && box.classList.contains('is-open')) close(); });
  })();

  /* ---- 16. Companion scenes are loaded on demand and run behind the page.
         The photo and image-based scenes also work without WebGL. ---- */
  (function companion() {
    var box = $('[data-companion]');
    if (!box || !window.Promise) return;
    var btn = $('[data-companion-toggle]', box), menu = $('.companion__menu', box), picks = $$('[data-companion-pick]', box);
    var gl = null, soft = false;
    try { var c = document.createElement('canvas'); gl = c.getContext('webgl2') || c.getContext('webgl'); } catch (e) {}
    if (!gl) picks.forEach(function (b) {
      if (b.hasAttribute('data-src') && !b.hasAttribute('data-companion-photo')
          && !b.hasAttribute('data-companion-art')) b.hidden = true;
    });
    if (gl) try {                                          // software rendering (no GPU): don't start one uninvited
      var dbg = gl.getExtension('WEBGL_debug_renderer_info');
      soft = /swiftshader|llvmpipe|software|basic render/i.test(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      var lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    } catch (e) {}
    var load;                                              // import() is a syntax error on very old browsers,
    try { load = new Function('u', 'return import(u)'); } catch (e) { return; }   // so keep it out of this file's parse
    function pick(name) { return $('[data-companion-pick="' + name + '"]', box); }
    var saved = null;
    try {
      saved = localStorage.getItem('sp-companion');
      if (!saved && localStorage.getItem('sp-dragon')) saved = localStorage.getItem('sp-dragon') === 'on' ? 'dragon' : 'off';   // older setting
    } catch (e) {}
    var saveData = navigator.connection && navigator.connection.saveData;
    var savedPick = saved && pick(saved);
    var want = savedPick && !savedPick.hidden ? saved : (reduced || saveData || !gl || soft ? 'off' : 'dragon');
    var inst = null, canvas = null, current = null, token = 0, root = document.documentElement;
    function theme() { return root.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; }
    function show() {
      picks.forEach(function (b) { b.setAttribute('aria-checked', b.getAttribute('data-companion-pick') === want ? 'true' : 'false'); });
      var b = pick(want), icon = $('[data-companion-icon]', box);
      if (b && b.getAttribute('data-icon')) icon.textContent = b.getAttribute('data-icon');
      box.classList.toggle('is-off', want === 'off');
    }
    function run() {
      if (want === 'off' || current === want) return;
      halt();
      var name = want, mine = ++token, cv = document.createElement('canvas');
      current = name; canvas = cv;
      var choice = pick(name), photo = choice.getAttribute('data-companion-photo');
      var art = choice.getAttribute('data-companion-art');
      var sprite = choice.getAttribute('data-companion-sprite');
      cv.className = 'companion-canvas';
      if (photo) cv.classList.add('companion-canvas--photo');
      if (art) cv.classList.add('companion-canvas--art');
      cv.setAttribute('aria-hidden', 'true');
      document.body.insertBefore(cv, document.body.firstChild);
      load(choice.getAttribute('data-src')).then(function (m) {
        if (mine !== token) { cv.remove(); return; }       // switched again while it was loading
        inst = m.start(cv, { theme: theme(), photo: photo, art: art, sprite: sprite,
          onReady: function () { if (mine === token) cv.classList.add('is-on'); },
          onSlow: function () { if (mine === token) { halt(); want = 'off'; show(); } } });   // not saved: a faster moment may cope
      }).catch(function () {
        if (mine !== token) return;
        cv.remove(); canvas = null; current = null;
        pick(name).hidden = true; want = 'off'; show();
      });
    }
    function halt() {
      token++;
      var i = inst, cv = canvas; inst = null; canvas = null; current = null;
      if (!cv) return;
      cv.classList.remove('is-on');
      setTimeout(function () { if (i) i.stop(); cv.remove(); }, 1300);   // let it fade out first
    }
    function openMenu(open) {
      menu.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) ($('[aria-checked="true"]', menu) || picks[0]).focus();
    }
    on(btn, 'click', function () { openMenu(menu.hidden); });
    picks.forEach(function (b) {
      on(b, 'click', function () {
        want = b.getAttribute('data-companion-pick'); show(); openMenu(false); btn.focus();
        try { localStorage.setItem('sp-companion', want); } catch (e) {}
        if (want === 'off') halt(); else run();
      });
    });
    on(document, 'click', function (e) { if (!menu.hidden && !box.contains(e.target)) openMenu(false); });
    on(menu, 'keydown', function (e) {
      var vis = picks.filter(function (b) { return !b.hidden; }), i = vis.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); vis[(i + (e.key === 'ArrowDown' ? 1 : vis.length - 1)) % vis.length].focus(); }
      else if (e.key === 'Escape') { openMenu(false); btn.focus(); }
      else if (e.key === 'Tab') openMenu(false);
    });
    box.hidden = false; show();
    new MutationObserver(function () { if (inst) inst.setTheme(theme()); })
      .observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    if (want === 'off') return;
    function idle() { (window.requestIdleCallback || function (f) { setTimeout(f, 600); })(run, { timeout: 2500 }); }
    if (document.readyState === 'complete') idle(); else on(window, 'load', idle);
  })();

  /* ---- 16b. background only: the page steps aside so the companion behind it is seen
         whole. The 👁️ button sits after the language switch; the "Show the page" pill
         or Esc brings the page back. Shown only where companions can run. ---- */
  (function backgroundOnly() {
    var btn = $('[data-bg-only]'), box = $('[data-companion]');
    if (!btn || !box || box.hidden) return;
    var root = document.documentElement, or = (root.getAttribute('lang') || '').indexOf('or') === 0;
    var exit = document.createElement('button');
    exit.type = 'button'; exit.className = 'bg-only-exit'; exit.hidden = true;
    document.body.appendChild(exit);
    var compare = document.createElement('button');
    compare.type = 'button'; compare.className = 'bg-only-exit bg-only-compare'; compare.hidden = true;
    document.body.appendChild(compare);
    var comparisonTarget;
    function syncComparison() {
      comparisonTarget = null;
      if (root.classList.contains('bg-only')) {
        var selected = $('[data-companion-pick][aria-checked="true"]', box);
        var pair = selected && selected.getAttribute('data-companion-compare');
        var other = pair && $('[data-companion-pick="' + pair + '"]', box);
        if (other && !other.hidden) comparisonTarget = other;
      }
      compare.hidden = !comparisonTarget;
      if (comparisonTarget) {
        compare.textContent = (or ? 'ଦେଖନ୍ତୁ ' : 'Show ') + comparisonTarget.lastChild.textContent.trim();
      } else if (document.activeElement === compare) {
        exit.focus();
      }
    }
    on(compare, 'click', function () {
      if (!comparisonTarget) return;
      comparisonTarget.click();
      syncComparison();
      if (!compare.hidden) compare.focus();
    });
    new MutationObserver(syncComparison).observe(box, {
      subtree: true, attributes: true, attributeFilter: ['aria-checked', 'hidden'],
    });
    function set(onOff) {
      root.classList.toggle('bg-only', onOff);
      btn.setAttribute('aria-pressed', onOff ? 'true' : 'false');
      exit.hidden = !onOff;
      syncComparison();
      if (onOff) {
        var none = !$('.companion-canvas');            // nothing running: say how to get one
        exit.textContent = (none ? (or ? 'କୌଣସି ପୃଷ୍ଠଭୂମି ଚାଲୁ ନାହିଁ · ' : 'No background is on · ') : '')
          + (or ? 'ପୃଷ୍ଠା ଦେଖାନ୍ତୁ' : 'Show the page');
        exit.focus();
      } else btn.focus();
    }
    on(btn, 'click', function () { set(true); });
    on(exit, 'click', function () { set(false); });
    on(document, 'keydown', function (e) { if (e.key === 'Escape' && root.classList.contains('bg-only')) set(false); });
    btn.hidden = false;
  })();

  /* ---- 17. contact form: send through FormSubmit's AJAX endpoint, so the visitor
         stays on the page (no reCAPTCHA hop that many give up on) and sees whether
         it worked. If it fails, offer the same message as a ready-made email. ---- */
  $$('form[data-contact-form]').forEach(function (form) {
    if (!window.fetch || !window.FormData) return;           // plain form post still works
    var status = $('.form-status', form), btn = $('button[type="submit"], button:not([type])', form);
    var to = (form.getAttribute('action').match(/[^\/]+@[^\/?#]+$/) || [''])[0];
    function say(msg, kind, mailto) {
      status.hidden = false;
      status.className = 'form-status' + (kind ? ' form-status--' + kind : '');
      status.textContent = msg;
      if (mailto) {
        var a = document.createElement('a');
        a.href = mailto; a.textContent = form.getAttribute('data-mail-link') || 'Send it by email instead';
        status.appendChild(document.createTextNode(' ')); status.appendChild(a);
      }
    }
    // "Write anonymously": the name and email fields are hidden and disabled, so FormData leaves them out
    var anon = $('[data-anon]', form), note = $('[data-anon-note]', form), who = $$('[data-identity]', form);
    function identity() {
      var off = !!(anon && anon.checked);
      who.forEach(function (f) { f.hidden = off; $$('input', f).forEach(function (i) { i.disabled = off; if (off) i.value = ''; }); });
      if (note) note.hidden = !off;
    }
    if (anon) {
      $('[data-anon-row]', form).hidden = false;
      on(anon, 'change', identity); on(form, 'reset', function () { setTimeout(identity, 0); });
      identity();                                              // the browser may restore a ticked box
    }
    on(form, 'submit', function (e) {
      e.preventDefault();
      var secret = !!(anon && anon.checked);
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var data = new FormData(form);
      var honey = data.get('_honey');
      if (honey) { form.reset(); say(form.getAttribute('data-sent'), 'ok'); return; }   // a bot filled the trap
      data.delete('_honey'); data.delete('_captcha');
      data.append('_url', secret ? location.origin + location.pathname : location.href);
      if (secret) data.set('_subject', 'Website contact — anonymous message');
      var name = String(data.get('Name') || ''), mail = String(data.get('email') || ''), text = String(data.get('Message') || '');
      var mailto = 'mailto:' + to + '?subject=' + encodeURIComponent('Website contact from ' + name) +
                   '&body=' + encodeURIComponent(text + '\n\n— ' + name + ' <' + mail + '>');
      if (secret) mailto = '';                                 // an email would show the sender's address
      btn.disabled = true; say(form.getAttribute('data-sending'));
      fetch(form.getAttribute('action').replace('formsubmit.co/', 'formsubmit.co/ajax/'), {
        method: 'POST', body: data, headers: { Accept: 'application/json' }
      })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok || String(res.j.success) !== 'true') throw new Error(res.j.message || 'failed');
          form.reset(); say(form.getAttribute(secret ? 'data-sent-anon' : 'data-sent'), 'ok');
        })
        .catch(function () { say(form.getAttribute('data-failed'), 'err', mailto); })
        .then(function () { btn.disabled = false; });
    });
  });

  /* ---- 11b. maths: $…$ and $$…$$ in page text, typeset by KaTeX --------
     KaTeX is only loaded on pages that contain maths (see base.html). */
  if (window.renderMathInElement) {
    $$('.prose').forEach(function (el) {
      try {
        window.renderMathInElement(el, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false },
            { left: '\\[', right: '\\]', display: true }
          ],
          throwOnError: false
        });
      } catch (e) {}
    });
  }

  /* ---- 12. external links get rel + target ----------------------------- */
  $$('a[href^="http"]').forEach(function (a) {
    if (a.hostname && a.hostname !== window.location.hostname) {
      a.setAttribute('rel', 'noopener noreferrer');
      if (!a.hasAttribute('target')) a.setAttribute('target', '_blank');
    }
  });
})();
