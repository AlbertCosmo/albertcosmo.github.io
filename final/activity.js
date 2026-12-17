/*
 * The activity record of the final exam: what a student does during the exam, for the teacher to study later
 * (which questions and passages are hard or easy, and how students use the highlighter, the passages and the
 * recordings). The student is told about it, and ticks a box, before the exam starts.
 *
 * exam.js calls window.ExamActivity.start(...) when the exam opens, and the methods of the object it returns as
 * things happen. Every call there is guarded, and every function here catches its own errors: a problem here can
 * never stop the student answering, saving or submitting. The record is kept on this computer (localStorage) and
 * sent with the answers about every 45 seconds and with the submission; the server keeps one record per computer.
 *
 * The record (times t are whole seconds after t0, the first moment on this computer; to be compact, rows are arrays):
 *   v 1, dev: this computer, t0: epoch ms, agreed: epoch ms when the student ticked the box (0 if not on this computer),
 *   env: { ua, scr, vp, dpr, touch, lang }: browser, screen and window sizes,
 *   parts: { uid: title }: uid is "<tab>-<part>" (in the 19203 exam, one tab for each passage and each recording),
 *   pf: { uid: t }: when the part was first shown,
 *   sec: { tab: seconds }: time on each tab while the exam was running and the page in front,
 *   q: { question: [uid, first answer t, last change t, changes, seconds on screen, order of first answer, answer now] }:
 *     a change is an answer that takes away or replaces an earlier choice (a second letter added in "choose TWO" is not),
 *   para: { uid: [seconds on screen of each paragraph] },
 *   path: { uid: [[t, first paragraph on screen], ...] }: the scroll path, a row each time it changes,
 *   aud: { uid: [plays, pauses, back 5 s, seeks, seconds heard, ended] },
 *   seg: { uid: [seconds heard of each 5-second segment of the recording] }: more than 5 = that segment was heard again,
 *   alen: { uid: length of the recording in seconds },
 *   run: seconds running, idle: seconds without any input (periods of 60 s or more), n: questions answered,
 *   ev: events, [t, kind, ...]:
 *     a answer [t,'a',question,value,seconds left,recording position,playing]: the last two (seconds, 1 or 0) only
 *       for a question with a recording, and null otherwise
 *     h highlight [t,'h',uid,paragraph,words,last question]
 *     u highlight removed [t,'u',uid,paragraph,words] c highlights cleared [t,'c',uid,how many]
 *     n tab shown [t,'n',tab]                         r page opened [t,'r',window size]
 *     p play / x pause / e ended [t,kind,uid,position]  b back 5 s [t,'b',uid,position]
 *     k seek [t,'k',uid,from,to]                       v volume [t,'v',uid,volume]
 *     i idle [t,'i',seconds] (t: when it began)
 *   ty: { gap question: [first key t, last key t, keys, deletions, [spellings tried]] }: typing in an answer box;
 *     keys counts letters, spaces and deletions (Backspace, Delete; a word from an input method counts its letters);
 *     a spelling is the box's text at each pause of 2 s or more and when the student leaves the box (at most 6:
 *     the first 5 and the last),
 *   mo: { choice question: [visits, { option: tenths of a second }] }: the pointer (a mouse or pen, never a finger)
 *     over the options; a visit is one stay on an option of 0.2 s or more, counted at most 10 s (a pointer left
 *     resting on an option is not reading it),
 *   cut: 1 if the record grew too long and the scroll paths (then the oldest events) were left out;
 *   cutmo: 1 if, before that, the pointer data (mo) were left out (and no more were recorded).
 */
(function () {
  'use strict';
  var LIMIT = 24000, IDLE_S = 60, PATH_MAX = 150, EV_MAX = 2000, SEG_S = 5;
  var TYPE_PAUSE = 2000, SPELL_MAX = 6, SPELL_LEN = 30, HOVER_MIN = 200, HOVER_MAX = 10000;
  var BLOCKS = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,dd,dt,tr,figcaption,pre';

  function load(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } }
  function keep(key, d) { try { localStorage.setItem(key, JSON.stringify(d)); } catch (e) {} }
  function drop(key) { try { localStorage.removeItem(key); } catch (e) {} }
  function clip(s, n) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }
  function elOf(n) { return n && n.nodeType !== 1 ? n.parentNode : n; }
  function partOf(n) { n = elOf(n); return n && n.closest ? n.closest('.part') : null; }
  function uidOf(n) { var p = partOf(n); return p ? p.dataset.uid || '' : ''; }
  function env() {
    var o = {};
    try {
      o.ua = clip(navigator.userAgent, 200); o.scr = screen.width + 'x' + screen.height; o.vp = innerWidth + 'x' + innerHeight;
      o.dpr = Math.round((window.devicePixelRatio || 1) * 100) / 100; o.touch = navigator.maxTouchPoints || 0; o.lang = navigator.language || '';
    } catch (e) {}
    return o;
  }

  function start(o) {
    var D = load(o.key);
    if (!D || D.v !== 1 || D.dev !== o.dev) {
      D = { v: 1, dev: o.dev, t0: Date.now(), agreed: 0, env: env(), parts: {}, pf: {}, sec: {}, q: {}, para: {}, path: {}, aud: {},
            run: 0, idle: 0, n: 0, ev: [] };
    }
    if (!D.seg) D.seg = {};
    if (!D.alen) D.alen = {};
    if (!D.ty) D.ty = {};
    if (!D.mo) D.mo = {};
    if (o.agreed && !D.agreed) D.agreed = o.agreed;
    var root = o.root, alive = true, cur = -1, lastQ = '', lastInput = Date.now(), idleFrom = null, ticks = 0, volAt = 0;
    var VIS = {}, nextId = 1, io = null;
    function T(ms) { return Math.round(((ms || Date.now()) - D.t0) / 1000); }
    function push(row) { if (D.ev.length < EV_MAX) D.ev.push(row); }
    function size() { return JSON.stringify(D).length; }
    function shrink() {
      if (size() <= LIMIT) return;
      // Too long: first the pointer data, then the scroll paths, then the oldest events are left out.
      if (!D.cutmo) { D.mo = {}; D.cutmo = 1; hov = null; if (size() <= LIMIT) return; }
      D.path = {}; D.cut = 1;
      for (var g = 0; g < 60 && D.ev.length > 20 && size() > LIMIT; g++) D.ev.splice(0, Math.ceil(D.ev.length / 10));
    }
    function save() { try { shrink(); keep(o.key, D); } catch (e) {} }
    function running() { try { return alive && o.running() && document.visibilityState !== 'hidden' && document.hasFocus(); } catch (e) { return false; } }

    // Parts, paragraphs and questions, as exam.js drew them.
    [].forEach.call(root.querySelectorAll('.part'), function (p) {
      var uid = p.dataset.uid, sec = p.closest('.xsec'), h1 = sec && sec.querySelector('.sechead h1'), h2 = p.querySelector('.parthead h2');
      if (!uid) return;
      D.parts[uid] = clip((h1 ? h1.textContent : '') + (h2 ? ': ' + h2.textContent : ''), 100);
      [].forEach.call(p.querySelectorAll('article.text'), function (art) {
        var list = [].filter.call(art.querySelectorAll(BLOCKS), function (b) { return !b.querySelector(BLOCKS) && b.textContent.trim(); });
        if (!list.length) list = [art];
        if (!D.para[uid] || D.para[uid].length !== list.length) D.para[uid] = list.map(function () { return 0; });
        list.forEach(function (b, i) { b.__uid = uid; b.__pi = i; watch(b); });
      });
      if (p.querySelector('audio') && !D.aud[uid]) D.aud[uid] = [0, 0, 0, 0, 0, 0];
    });
    [].forEach.call(root.querySelectorAll('.q'), function (q) {
      if (!q.qd) return;
      q.__k = q.qd.k;
      if (!D.q[q.__k]) D.q[q.__k] = [uidOf(q), null, null, 0, 0, 0];
      watch(q);
    });

    // On screen: at least half of it, or (for a long one) at least 40% of the window's height.
    function watch(e) {
      if (!window.IntersectionObserver) return;
      if (!io) io = new IntersectionObserver(function (list) {
        try {
          list.forEach(function (en) {
            var h = en.rootBounds ? en.rootBounds.height : innerHeight;
            var on = en.isIntersecting && (en.intersectionRatio >= 0.5 || en.intersectionRect.height >= h * 0.4);
            if (on) VIS[en.target.__aid] = en.target; else delete VIS[en.target.__aid];
          });
        } catch (err) {}
      }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
      e.__aid = nextId++;
      io.observe(e);
    }

    // Each second: count the time of what is on screen, follow the scroll path, notice a long time without input.
    function tick() {
      try {
        var now = Date.now();
        if (!running()) { closeIdle(now); hoverEnd(now); lastInput = now; return; }
        D.run++;
        if (cur >= 0) D.sec[cur] = (D.sec[cur] || 0) + 1;
        var top = {};
        for (var id in VIS) {
          var e = VIS[id];
          if (e.__k != null) { var qq = D.q[e.__k]; if (qq) qq[4]++; }
          else if (e.__uid != null) {
            var a = D.para[e.__uid];
            if (a && e.__pi < a.length) a[e.__pi]++;
            if (top[e.__uid] == null || e.__pi < top[e.__uid]) top[e.__uid] = e.__pi;
          }
        }
        for (var u in top) {
          var p = D.path[u] || (D.path[u] = []);
          if ((p.length ? p[p.length - 1][1] : -1) !== top[u] && p.length < PATH_MAX) p.push([T(now), top[u]]);
        }
        if (idleFrom === null && now - lastInput >= IDLE_S * 1000) idleFrom = lastInput;
        if (++ticks % 5 === 0) save();
      } catch (err) {}
    }
    function closeIdle(now) {
      if (idleFrom === null) return;
      var s = Math.round((now - idleFrom) / 1000);
      if (s >= IDLE_S) { push([T(idleFrom), 'i', s]); D.idle += s; }
      idleFrom = null;
    }
    var moved = 0;
    function input(e) {
      try {
        var now = Date.now();
        if (e && e.type === 'pointermove') { if (now - moved < 2000) return; moved = now; }
        closeIdle(now); lastInput = now;
      } catch (err) {}
    }
    ['pointerdown', 'keydown', 'wheel', 'touchstart', 'pointermove'].forEach(function (t) { document.addEventListener(t, input, { capture: true, passive: true }); });
    document.addEventListener('scroll', input, { capture: true, passive: true });

    // The recordings: play, pause, seek, the end, the volume; and the seconds heard.
    function aud(e) {
      try {
        var a = e.target;
        if (!alive || !a || a.tagName !== 'AUDIO') return;
        var uid = uidOf(a), s = D.aud[uid] || (D.aud[uid] = [0, 0, 0, 0, 0, 0]), pos = Math.round(a.currentTime || 0), t = T();
        if (e.type === 'timeupdate') {
          var d = (a.currentTime || 0) - (a.__pos || 0);
          // During a seek the browser reports the new position before "seeked": not heard.
          if (!a.paused && !a.__sk && d > 0 && d < 2) {
            s[4] = Math.round((s[4] + d) * 100) / 100;
            // The segment of the recording heard: which parts were heard again.
            var g = D.seg[uid] || (D.seg[uid] = []), b = Math.floor((a.__pos || 0) / SEG_S);
            while (g.length <= b) g.push(0);
            g[b] = Math.round((g[b] + d) * 100) / 100;
          }
          a.__pos = a.currentTime || 0;
        } else if (e.type === 'durationchange' || e.type === 'loadedmetadata') {
          if (isFinite(a.duration) && a.duration > 0) D.alen[uid] = Math.round(a.duration);
        } else if (e.type === 'play') { s[0]++; push([t, 'p', uid, pos]); }
        else if (e.type === 'pause') { if (!a.ended) { s[1]++; push([t, 'x', uid, pos]); } }
        else if (e.type === 'ended') { s[5]++; push([t, 'e', uid, pos]); }
        else if (e.type === 'seeking') {
          // Where the seek started: the last position before it (the browser already shows the new one).
          if (!a.__sk) { a.__sk = true; a.__from = a.__pos || 0; }
        } else if (e.type === 'seeked') {
          var from = Math.round(a.__sk ? a.__from : (a.__pos || 0)), last = D.ev[D.ev.length - 1];
          a.__sk = false;
          if (a.__back) a.__back = false;
          // Dragging the slider makes several seeks in a row, with nothing heard between them:
          // one event, from the first position to the last.
          else if (last && last[1] === 'k' && last[2] === uid && last[4] === from && t - last[0] <= 2) { last[0] = t; last[4] = pos; }
          else { s[3]++; push([t, 'k', uid, from, pos]); }
          a.__pos = a.currentTime || 0;
        } else if (e.type === 'volumechange') {
          var now = Date.now();
          if (now - volAt > 3000) { volAt = now; push([t, 'v', uid, Math.round((a.muted ? 0 : a.volume) * 100) / 100]); }
        }
      } catch (err) {}
    }
    var AUD_EV = ['play', 'pause', 'ended', 'seeking', 'seeked', 'timeupdate', 'volumechange', 'durationchange', 'loadedmetadata'];
    AUD_EV.forEach(function (t) { root.addEventListener(t, aud, true); });

    // Typing in the answer box of a gap question: the keys, the deletions, and the spellings tried.
    function gapOf(e) {
      var t = e && e.target;
      if (!t || t.tagName !== 'INPUT' || !t.closest) return null;
      var q = t.closest('.q');
      return q && q.qd && q.qd.t === 'gap' ? q : null;
    }
    function tyOf(k) { return D.ty[k] || (D.ty[k] = [null, null, 0, 0, []]); }
    function spell(q) {
      try {
        clearTimeout(q.__st); q.__st = null;
        var inp = q.querySelector('input');
        if (!inp) return;
        var v = clip(inp.value, SPELL_LEN), y = v ? tyOf(q.qd.k) : null, s = y ? y[4] : null;
        if (!v || s[s.length - 1] === v) return;
        if (s.length < SPELL_MAX) s.push(v); else s[SPELL_MAX - 1] = v;
      } catch (err) {}
    }
    function keyed(q, n, del) {
      var y = tyOf(q.qd.k), t = T();
      if (y[0] == null) y[0] = t;
      y[1] = t; y[2] += n; if (del) y[3] += n;
    }
    function typing(e) {
      try {
        var q = gapOf(e);
        if (!q || !running()) return;
        if (e.type === 'keydown') {
          // While an input method is composing a word, its keys are not the letters: the word counts when it ends.
          if (e.isComposing || e.keyCode === 229) return;
          var k = e.key || '', del = k === 'Backspace' || k === 'Delete';
          if (!del && (k.length !== 1 || e.ctrlKey || e.metaKey || e.altKey)) return;
          keyed(q, 1, del);
        } else if (e.type === 'compositionend') {
          if (e.data) keyed(q, String(e.data).length, false);
        } else if (e.type === 'input') {
          clearTimeout(q.__st);
          q.__st = setTimeout(function () { spell(q); }, TYPE_PAUSE);
        } else if (e.type === 'focusout') {
          if (q.__st) spell(q);
        }
      } catch (err) {}
    }
    var TYPE_EV = ['keydown', 'compositionend', 'input', 'focusout'];
    TYPE_EV.forEach(function (t) { root.addEventListener(t, typing, true); });

    // The pointer over the options of a choice question (a mouse or a pen: a finger only taps).
    var hov = null;
    function optOf(n) {
      n = elOf(n);
      var b = n && n.closest ? n.closest('.opt') : null, q = b && b.closest('.q');
      return b && q && q.qd && b.dataset.k ? { b: b, k: q.qd.k, o: b.dataset.k } : null;
    }
    function hoverEnd(now) {
      try {
        var h = hov, ms = h ? now - h.at : 0;
        hov = null;
        if (!h || D.cutmo || ms < HOVER_MIN) return;
        var m = D.mo[h.k] || (D.mo[h.k] = [0, {}]);
        m[0]++;
        m[1][h.o] = (m[1][h.o] || 0) + Math.round(Math.min(ms, HOVER_MAX) / 100);
      } catch (err) {}
    }
    function pointer(e) {
      try {
        var now = Date.now();
        if (e.type === 'pointerover') {
          if (e.pointerType === 'touch' || D.cutmo || !running()) return;
          var x = optOf(e.target);
          if (!x || (hov && hov.b === x.b)) return;
          hoverEnd(now);
          hov = { b: x.b, k: x.k, o: x.o, at: now };
        } else if (hov && !(e.relatedTarget && hov.b.contains(e.relatedTarget))) hoverEnd(now);
      } catch (err) {}
    }
    root.addEventListener('pointerover', pointer, true);
    root.addEventListener('pointerout', pointer, true);

    var timer = setInterval(tick, 1000);
    push([T(), 'r', (function () { try { return innerWidth + 'x' + innerHeight; } catch (e) { return ''; } })()]);
    save();

    function blockOf(n) {
      n = elOf(n);
      while (n && n !== root) { if (n.__pi != null) return n; n = n.parentNode; }
      return null;
    }
    return {
      answer: function (k, v, qel, typed) {
        if (!alive) return;
        var t = T(), q = D.q[k] || (D.q[k] = [uidOf(qel), null, null, 0, 0, 0]);
        var val = v == null ? '' : clip([].concat(v).join(','), 40), last = D.ev[D.ev.length - 1];
        var now = v == null ? [] : [].concat(v).map(function (x) { return clip(x, 40); }), prev = q[6] || [];
        // For a question with a recording: where the recording was, and whether it was playing.
        var part = partOf(qel), au = part && part.querySelector('audio'), apos = null, aplay = null;
        if (au && au.src) { apos = Math.round(au.currentTime || 0); aplay = au.paused ? 0 : 1; }
        lastQ = k;
        // Typing: one event for a word, not one for each letter.
        if (typed && last && last[1] === 'a' && last[2] === k && t - last[0] <= 8) { last[0] = t; last[3] = val; last[4] = o.left(); last[5] = apos; last[6] = aplay; q[2] = t; q[6] = now; return; }
        if (q[1] == null) { if (now.length) { q[1] = t; q[5] = ++D.n; } }
        else if (prev.length && !prev.every(function (x) { return now.indexOf(x) > -1; })) q[3]++;
        q[2] = t; q[6] = now;
        push([t, 'a', k, val, o.left(), apos, aplay]);
      },
      mark: function (r) {
        if (!alive) return;
        var b = blockOf(r.startContainer);
        push([T(), 'h', b ? b.__uid : uidOf(r.startContainer), b ? b.__pi : -1, clip(r.toString(), 160), lastQ]);
      },
      unmark: function (m) {
        if (!alive) return;
        var b = blockOf(m);
        push([T(), 'u', b ? b.__uid : uidOf(m), b ? b.__pi : -1, clip(m.textContent, 160)]);
      },
      clear: function (part) {
        if (!alive || !part) return;
        var n = part.querySelectorAll('mark.hl').length;
        if (n) push([T(), 'c', part.dataset.uid || '', n]);
      },
      back: function (a) {
        if (!alive || !a) return;
        var uid = uidOf(a), s = D.aud[uid] || (D.aud[uid] = [0, 0, 0, 0, 0, 0]);
        s[2]++; a.__back = true;
        push([T(), 'b', uid, Math.round(a.currentTime || 0)]);
      },
      section: function (i) {
        if (!alive || i === cur) return;
        cur = i; hoverEnd(Date.now());
        var t = T(), sec = root.querySelectorAll('.xsec')[i];
        push([t, 'n', i]);
        if (sec) [].forEach.call(sec.querySelectorAll('.part'), function (p) { var u = p.dataset.uid; if (u && D.pf[u] == null) D.pf[u] = t; });
      },
      data: function () { if (!alive) return null; closeIdle(Date.now()); shrink(); return D; },
      save: save,
      done: function () { if (!alive) return; this.stop(); drop(o.key); },   // sent with the submission: not kept here
      stop: function () {
        if (!alive) return;
        hoverEnd(Date.now());
        save();
        alive = false;
        clearInterval(timer);
        if (io) io.disconnect();
        VIS = {};
        ['pointerdown', 'keydown', 'wheel', 'touchstart', 'pointermove', 'scroll'].forEach(function (t) { document.removeEventListener(t, input, { capture: true }); });
        AUD_EV.forEach(function (t) { root.removeEventListener(t, aud, true); });
        TYPE_EV.forEach(function (t) { root.removeEventListener(t, typing, true); });
        root.removeEventListener('pointerover', pointer, true);
        root.removeEventListener('pointerout', pointer, true);
      }
    };
  }

  window.ExamActivity = { start: start };
})();
