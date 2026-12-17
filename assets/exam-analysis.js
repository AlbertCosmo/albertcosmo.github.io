/*
 * Exam analysis for the teacher page: item statistics from the marks and answers, and how students worked, from the
 * activity record of the exam page (final/activity.js, which documents the record).
 *
 * window.ExamAnalysis.mount(element, review, meta) draws the analysis of one exam: filters (class, version, student,
 * passage or recording, question type, question), charts and tables for the choice, and the downloads (all the data, as
 * a ZIP of CSV files with the raw data and a codebook). review: the server's "review" answer with act=1; meta: the
 * questions of the paper (paperMeta(E), E from Papers.openExam), for the question types, texts and correct answers.
 * compute(attempts, meta) gives the numbers: { items, parts, sections, students, rows, events, paras, segs }.
 *
 * Items are keyed by version and question number: the versions of an exam can have different passages.
 * Measures (each for one student and one question, then summarised over the students who submitted):
 *   difficulty p: mean mark as a share of the marks (1 = everyone right);
 *   discrimination r: correlation of the question's mark with the rest of the version's total (corrected item-total);
 *   time to answer: seconds from the previous answer in the same part (or from the part opening) to the first answer;
 *   seconds on screen: while the exam ran and the page was in front, at least half the question in view;
 *   rapid: time to answer under 10% of the question's mean time to answer, and at most 10 s (normative threshold NT10,
 *     Wise & Ma, 2012), a common sign of a guess without effort;
 *   reliability: Cronbach's alpha of each section of each version (KR-20 when every question has one mark);
 *   recordings: the seconds heard of each 5-second segment, as "times heard" (1 = heard once), and the share of
 *     students who heard it again (more than 1.25 times); and for each question, where the recording was at the answer;
 *   answer changes by direction (choice questions): each answer the question had, in order, judged as the server marks
 *     it: wrong to right, right to wrong, wrong to another wrong (the "first instinct" question: Kruger, Wirtz & Miller,
 *     2005); and, for each question, the students whose first answer was wrong and the final one right, or the reverse;
 *   listening preview: seconds from the part opening to the first play of its recording, and answers given before it
 *     (question preview: Sherman, 1997);
 *   reading: the paragraph at the top of the screen when a question was first answered (from the scroll path).
 * These come from the record as it is: they need no change to the exam page, and apply to exams already taken.
 * From 18 December 2026 the record also has (blank for records made before):
 *   typing in the gap questions: keys and deletions, the seconds from the first key to the last, and the spellings
 *     tried (the box's text at each pause of 2 s or more) (keystroke logging: Leijten & Van Waes, 2013; Révész,
 *     Michel & Lee, 2019);
 *   the pointer over the options of the choice questions (mouse or pen): stays of 0.2 s or more on an option, the
 *     options so visited, and the seconds on the option chosen and on the correct one (hesitation between options:
 *     Freeman & Ambady, 2010). Blank when the record has no pointer data at all (a touch screen, for example).
 */
(function () {
  'use strict';

  var MIN_N = 5, SEG_S = 5;                       // reliability and discrimination need at least this many students
  var PATH_MAX = 150;                             // the most rows of a scroll path (final/activity.js)
  function nk(n) { return String(n == null ? '' : n).trim().replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ''); }
  function natural(a, b) { return String(a).localeCompare(String(b), 'en', { numeric: true }); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nums(a) { return a.filter(function (x) { return typeof x === 'number' && isFinite(x); }); }
  function mean(a) { a = nums(a); return a.length ? a.reduce(function (s, x) { return s + x; }, 0) / a.length : null; }
  function median(a) {
    a = nums(a).sort(function (x, y) { return x - y; });
    if (!a.length) return null;
    var m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function variance(a) { var m = mean(a); return a.length > 1 ? a.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / (a.length - 1) : null; }
  function pearson(x, y) {
    if (x.length < 3) return null;
    var mx = mean(x), my = mean(y), sxy = 0, sxx = 0, syy = 0;
    for (var i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); syy += (y[i] - my) * (y[i] - my); }
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  }
  function round(x, d) { if (x == null || !isFinite(x)) return null; var f = Math.pow(10, d || 0); return Math.round(x * f) / f; }

  // "1 ✓, 2 ✗, 6-7 1/2" -> { '1': {got:1,m:1}, '2': {got:0,m:1}, '6-7': {got:1,m:2} }
  function marks(s) {
    var r = {};
    String(s || '').split(/\s*,\s*/).forEach(function (x) {
      var m = /^(\S+)\s+(.+)$/.exec(x.trim());
      if (!m) return;
      var v = m[2].trim(), p = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(v);
      r[nk(m[1])] = p ? { got: +p[1], m: +p[2] } : { got: v === '\u2713' ? 1 : 0, m: 1 };
    });
    return r;
  }
  function sectionOf(title) { return String(title || '').split(':')[0].replace(/\s*\d+$/, '').trim(); }
  function tabOf(uid) { return String(uid || '').split('-')[0]; }
  function valText(v) { return v == null ? '' : [].concat(v).join(','); }
  function vals(v) {
    return [].concat(v == null ? [] : v).reduce(function (a, x) { return a.concat(String(x).split(',')); }, [])
      .map(function (x) { return x.trim(); }).filter(String);
  }
  var NO_OPTS = { gap: 1, box: 1, sel: 1 };       // the question types without option buttons (final/exam.js, buildQ)
  // Is an answer right, as the exam server marks it (final-exam.gs, grade)? For choice questions only: a typed answer is
  // recorded a word at a time (activity.js), so its earlier states are not whole answers. null when the paper is not open.
  function setOf(v) { return [].concat(v).map(function (x) { return String(x).trim(); }).filter(String).sort().join(','); }
  function choiceRight(mq, v) {
    if (!mq || !mq.t || mq.t === 'gap' || mq.ans == null || v == null || v === '') return null;
    if (mq.t === 'multi') return setOf(String(v).split(',')) === setOf(mq.ans);
    return String(v).trim() === String(mq.ans).trim();
  }

  // The records of the student's computers as one: times become epoch ms.
  function merge(act) {
    var M = { devs: [], env: [], q: {}, parts: {}, pf: {}, sec: {}, para: {}, path: {}, aud: {}, seg: {}, alen: {}, ev: [], run: 0, idle: 0, agreed: 0, cut: 0,
              ty: {}, mo: {}, hasTy: false, hasMo: false, cutmo: 0 };
    Object.keys(act || {}).forEach(function (dev) {
      var D = act[dev];
      if (!D || typeof D !== 'object' || !D.t0) return;
      var abs = function (t) { return D.t0 + (+t || 0) * 1000; };
      M.devs.push(dev); M.env.push(D.env || {});
      M.run += +D.run || 0; M.idle += +D.idle || 0; if (D.cut) M.cut = 1;
      if (D.agreed && (!M.agreed || D.agreed < M.agreed)) M.agreed = D.agreed;
      Object.keys(D.parts || {}).forEach(function (u) { M.parts[u] = D.parts[u]; });
      Object.keys(D.pf || {}).forEach(function (u) { var t = abs(D.pf[u]); if (M.pf[u] == null || t < M.pf[u]) M.pf[u] = t; });
      Object.keys(D.sec || {}).forEach(function (i) { M.sec[i] = (M.sec[i] || 0) + (+D.sec[i] || 0); });
      Object.keys(D.q || {}).forEach(function (k) {
        var x = D.q[k], o = M.q[nk(k)] || (M.q[nk(k)] = { uid: x[0], first: null, last: null, changes: 0, vis: 0 });
        if (x[1] != null && (o.first == null || abs(x[1]) < o.first)) o.first = abs(x[1]);
        if (x[2] != null && (o.last == null || abs(x[2]) > o.last)) o.last = abs(x[2]);
        o.changes += +x[3] || 0; o.vis += +x[4] || 0; if (!o.uid) o.uid = x[0];
      });
      Object.keys(D.para || {}).forEach(function (u) {
        var a = M.para[u] || (M.para[u] = []);
        (D.para[u] || []).forEach(function (s, i) { a[i] = (a[i] || 0) + (+s || 0); });
      });
      Object.keys(D.path || {}).forEach(function (u) {
        var a = M.path[u] || (M.path[u] = []);
        (D.path[u] || []).forEach(function (p) { a.push([abs(p[0]), p[1]]); });
      });
      Object.keys(D.seg || {}).forEach(function (u) {
        var a = M.seg[u] || (M.seg[u] = []);
        (D.seg[u] || []).forEach(function (s, i) { a[i] = round((a[i] || 0) + (+s || 0), 2); });
      });
      Object.keys(D.alen || {}).forEach(function (u) { M.alen[u] = Math.max(M.alen[u] || 0, +D.alen[u] || 0); });
      // Typing (ty) and the pointer over the options (mo): only in records made from 18 December 2026.
      if (D.ty && typeof D.ty === 'object') {
        M.hasTy = true;
        Object.keys(D.ty).forEach(function (k) {
          var x = D.ty[k];
          if (!Array.isArray(x)) return;
          var o = M.ty[nk(k)] || (M.ty[nk(k)] = { first: null, last: null, keys: 0, dels: 0, sp: [] });
          if (x[0] != null && (o.first == null || abs(x[0]) < o.first)) o.first = abs(x[0]);
          if (x[1] != null && (o.last == null || abs(x[1]) > o.last)) o.last = abs(x[1]);
          o.keys += +x[2] || 0; o.dels += +x[3] || 0;
          (Array.isArray(x[4]) ? x[4] : []).forEach(function (w) { w = String(w); if (o.sp[o.sp.length - 1] !== w) o.sp.push(w); });
        });
      }
      if (D.cutmo) M.cutmo = 1;
      if (D.mo && typeof D.mo === 'object') {
        M.hasMo = true;
        Object.keys(D.mo).forEach(function (k) {
          var x = D.mo[k];
          if (!Array.isArray(x)) return;
          var o = M.mo[nk(k)] || (M.mo[nk(k)] = { visits: 0, ds: {} });
          o.visits += +x[0] || 0;
          Object.keys(x[1] || {}).forEach(function (op) { o.ds[op] = (o.ds[op] || 0) + (+x[1][op] || 0); });
        });
      }
      Object.keys(D.aud || {}).forEach(function (u) {
        var a = M.aud[u] || (M.aud[u] = [0, 0, 0, 0, 0, 0]);
        (D.aud[u] || []).forEach(function (s, i) { a[i] = round(a[i] + (+s || 0), 1); });
      });
      (D.ev || []).forEach(function (e) { if (Array.isArray(e)) M.ev.push({ at: abs(e[0]), kind: e[1], e: e, dev: dev }); });
    });
    M.ev.sort(function (a, b) { return a.at - b.at; });
    Object.keys(M.path).forEach(function (u) { M.path[u].sort(function (a, b) { return a[0] - b[0]; }); });
    return M;
  }

  var TYPES = { tf: 'True / False', tfng: 'True / False / Not given', yng: 'Yes / No / Not given', mc: 'Multiple choice (one)',
    mcq: 'Multiple choice (one)', multi: 'Multiple choice (several)', gap: 'Gap fill (typed)', box: 'Word box', sel: 'Matching (list)' };
  function typeLabel(t) { return TYPES[t] || (t ? t : 'Unknown'); }
  // meta: { version: { question: { t: type, text, ans: correct answer } } }, from the exam paper (see paperMeta).
  function compute(attempts, meta) {
    meta = meta || {};
    var rows = [], events = [], paras = [], segs = [], students = [];
    var byItem = {}, byPart = {}, titles = {};
    (attempts || []).forEach(function (a) {
      var M = merge(a.act), res = marks(a.results), ans = {}, done = a.status === 'submitted';
      Object.keys(a.answers || {}).forEach(function (k) { ans[nk(k)] = a.answers[k]; });
      Object.keys(M.parts).forEach(function (u) { titles[a.ver + '|' + u] = M.parts[u]; });
      var start = a.started || (M.devs.length ? Math.min.apply(null, M.ev.map(function (e) { return e.at; }).concat([Date.now()])) : null);
      var since = function (t) { return t == null || start == null ? null : round((t - start) / 1000, 0); };

      // Time to answer: from the previous answer in the same part, or from the part opening.
      var gap = {}, lastAt = {}, seen = {}, apos = {}, aplay = {};
      M.ev.forEach(function (e) {
        if (e.kind !== 'a') return;
        var k = nk(e.e[2]), q = M.q[k], u = q ? q.uid : '';
        var from = lastAt[u] != null ? lastAt[u] : M.pf[u];
        if (!seen[k] && e.e[3] !== '') {
          seen[k] = 1;
          if (from != null) gap[k] = round(Math.max(0, e.at - from) / 1000, 0);
          if (e.e[5] != null) { apos[k] = e.e[5]; aplay[k] = e.e[6]; }
        }
        lastAt[u] = e.at;
      });
      // The order of first answers: in the exam, and in each part.
      var order = {}, inPart = {}, firstOf = {};
      Object.keys(M.q).filter(function (k) { return M.q[k].first != null; })
        .sort(function (x, y) { return M.q[x].first - M.q[y].first; })
        .forEach(function (k, i) {
          var u = M.q[k].uid;
          order[k] = i + 1; inPart[k] = (firstOf[u] = (firstOf[u] || 0) + 1);
        });
      var hl = {};
      M.ev.forEach(function (e) { if (e.kind === 'h') hl[e.e[2]] = (hl[e.e[2]] || 0) + 1; });
      // The answers each question had, in order (a blank in between is left out), and the first play of each recording.
      var vpath = {}, firstPlay = {};
      M.ev.forEach(function (e) {
        if (e.kind === 'p' && firstPlay[e.e[2]] == null) firstPlay[e.e[2]] = e.at;
        if (e.kind !== 'a' || e.e[3] == null || e.e[3] === '') return;
        var pv = vpath[nk(e.e[2])] || (vpath[nk(e.e[2])] = []), v = String(e.e[3]);
        if (pv[pv.length - 1] !== v) pv.push(v);
      });
      // The paragraph at the top of the screen at a moment (the scroll path), counted from 1. The path has its first row a
      // second after the passage is shown, and stops at PATH_MAX rows (activity.js): before the first row, or after the
      // last row of a full path, it is not known.
      var inView = function (u, t) {
        var p = M.path[u], hit = null;
        if (!p || !p.length || t == null || (p.length >= PATH_MAX && t > p[p.length - 1][0])) return null;
        for (var i = 0; i < p.length && p[i][0] <= t; i++) hit = p[i][1];
        return hit == null ? null : hit + 1;
      };
      // A record shortened on the computer lost its oldest events (and the scroll paths): no first answers then.
      var whole = M.devs.length > 0 && !M.cut, dirs = [0, 0, 0], anyDir = false;
      // Pointer data: none at all (a touch screen, or a record from before 18 December 2026) or left out of a long record:
      // not known, rather than zero.
      var moOk = M.hasMo && !M.cutmo && Object.keys(M.mo).length > 0, tyN = null, moN = null;
      var hoverOn = function (o, v) { return round(vals(v).reduce(function (s2, x) { return s2 + (o.ds[x] || 0); }, 0) / 10, 1); };

      var keys = Object.keys(res).length ? Object.keys(res) : Object.keys(M.q).concat(Object.keys(ans)).filter(function (k, i, all) { return all.indexOf(k) === i; });
      keys.sort(natural);
      var total = 0;
      keys.forEach(function (k) { if (res[k]) total += res[k].got; });
      keys.forEach(function (k) {
        var q = M.q[k] || {}, u = q.uid || '', r = res[k], title = M.parts[u] || '', mq = (meta[a.ver] || {})[k] || {};
        var row = {
          exam: a.exam || '', id: a.id, name: a.name, cls: a.cls, ver: a.ver, status: a.reset ? 'reset' : a.status,
          score: a.score, outOf: a.outOf, item: k, type: mq.t || '', type_label: mq.t ? typeLabel(mq.t) : '', question: mq.text || '',
          correct_answer: mq.ans == null ? '' : valText(mq.ans), part: u, part_title: title, section: sectionOf(title),
          mark: r ? r.got : null, marks: r ? r.m : null, answer: valText(ans[k]),
          first_s: since(q.first), last_s: since(q.last), changes: q.first != null ? q.changes : null,
          order: order[k] || null, order_in_part: inPart[k] || null, on_screen_s: q.vis != null ? q.vis : null,
          time_to_answer_s: gap[k] != null ? gap[k] : null,
          from_part_open_s: q.first != null && M.pf[u] != null ? round((q.first - M.pf[u]) / 1000, 0) : null,
          part_s: u ? M.sec[tabOf(u)] || 0 : null, part_highlights: u ? hl[u] || 0 : null,
          recording_at_answer_s: apos[k] != null ? apos[k] : null, answered_while_playing: aplay[k] != null ? aplay[k] : null, rapid: null
        };
        // Answer changes by direction (wrong to right, right to wrong, wrong to another wrong), from the first answer on.
        var pv = whole ? vpath[k] || [] : [], ok = pv.map(function (v) { return choiceRight(mq, v); }), dir = null;
        if (pv.length && ok[0] != null) {
          dir = [0, 0, 0];
          for (var i = 1; i < ok.length; i++) dir[ok[i - 1] ? 1 : ok[i] ? 0 : 2]++;
          anyDir = true; dirs[0] += dir[0]; dirs[1] += dir[1]; dirs[2] += dir[2];
        }
        var listen = !!(u && M.aud[u]), fp = listen && whole ? firstPlay[u] : null;
        row.first_answer = pv.length ? pv[0] : '';
        row.first_answer_right = dir ? (ok[0] ? 1 : 0) : null;
        row.answer_path = pv.slice(0, 8).join(' > ') + (pv.length > 8 ? ' > \u2026' : '');
        row.wrong_to_right = dir ? dir[0] : null;
        row.right_to_wrong = dir ? dir[1] : null;
        row.wrong_to_wrong = dir ? dir[2] : null;
        // Listening: seconds from the part opening to the first play (time to read the questions first), and an answer
        // given before the recording was first played.
        row.recording_preview_s = listen && fp != null && M.pf[u] != null ? round(Math.max(0, fp - M.pf[u]) / 1000, 0) : null;
        row.answered_before_first_play = listen && whole && q.first != null ? (fp == null || q.first < fp ? 1 : 0) : null;
        // Reading: the paragraph at the top of the screen when the question was first answered.
        row.paragraph_in_view_at_answer = !listen && whole ? inView(u, q.first) : null;
        // Typing in a gap question, and the pointer over the options of a choice question (records from 18 December 2026).
        var isGap = mq.t ? mq.t === 'gap' : !!M.ty[k], hasOpts = mq.t ? !NO_OPTS[mq.t] : !!M.mo[k];
        var ty = isGap && M.hasTy ? M.ty[k] || { first: null, last: null, keys: 0, dels: 0, sp: [] } : null;
        row.keys = ty ? ty.keys : null;
        row.deletions = ty ? ty.dels : null;
        row.typing_s = ty && ty.first != null && ty.last != null ? round((ty.last - ty.first) / 1000, 0) : null;
        row.spellings_n = ty ? ty.sp.length : null;
        row.spellings_tried = ty ? ty.sp.join(' > ') : '';
        var mo = hasOpts && moOk ? M.mo[k] || { visits: 0, ds: {} } : null, mtot = 0;
        if (mo) Object.keys(mo.ds).forEach(function (op) { mtot += mo.ds[op]; });
        row.hover_visits = mo ? mo.visits : null;
        row.options_hovered = mo ? Object.keys(mo.ds).filter(function (op) { return mo.ds[op] > 0; }).length : null;
        row.hover_s = mo ? round(mtot / 10, 1) : null;
        row.hover_on_answer_s = mo ? hoverOn(mo, ans[k]) : null;
        row.hover_on_correct_s = mo && mq.ans != null ? hoverOn(mo, mq.ans) : null;
        row.hover_by_option = mo ? Object.keys(mo.ds).sort(natural).map(function (op) { return op + ' ' + round(mo.ds[op] / 10, 1); }).join('; ') : '';
        if (ty) { tyN = tyN || [0, 0]; tyN[0] += ty.keys; tyN[1] += ty.dels; }
        if (mo) moN = (moN || 0) + mo.visits;
        rows.push(row);
        if (!done || a.reset) return;
        var key = a.ver + '|' + k, it = byItem[key] || (byItem[key] = { ver: a.ver, item: k, part: u, rows: [], totals: [] });
        if (!it.part && u) it.part = u;
        it.rows.push(row); it.totals.push(total);
      });

      // Parts: time, highlights, scroll path, paragraphs, recordings.
      if (M.devs.length && done && !a.reset) Object.keys(M.parts).forEach(function (u) {
        var P = byPart[a.ver + '|' + u] || (byPart[a.ver + '|' + u] = { ver: a.ver, part: u, n: 0, secs: [], hl: [], un: [], users: 0, back: [],
          cover: [], para: [], phl: [], words: {}, aud: [], scores: [], seg: [], alen: 0, prev: [] });
        P.n++;
        P.secs.push(M.sec[tabOf(u)] || 0);
        var h = M.ev.filter(function (e) { return e.kind === 'h' && e.e[2] === u; });
        P.hl.push(h.length); if (h.length) P.users++;
        P.un.push(M.ev.filter(function (e) { return (e.kind === 'u' || e.kind === 'c') && e.e[2] === u; }).length);
        h.forEach(function (e) {
          var w = String(e.e[4] || '').toLowerCase().replace(/[^\w' -]+/g, ' ').replace(/\s+/g, ' ').trim();
          if (w) P.words[w] = (P.words[w] || 0) + 1;
          if (e.e[3] >= 0) P.phl[e.e[3]] = (P.phl[e.e[3]] || 0) + 1;
        });
        var path = M.path[u] || [], backs = 0;
        for (var i = 1; i < path.length; i++) if (path[i][1] < path[i - 1][1]) backs++;
        P.back.push(path.length ? backs : null);
        var pa = M.para[u] || [];
        if (pa.length) {
          P.cover.push(pa.filter(function (s) { return s >= 3; }).length / pa.length);
          pa.forEach(function (s, i) { (P.para[i] = P.para[i] || []).push(s); });
          pa.forEach(function (s, i) {
            paras.push({ exam: a.exam || '', id: a.id, name: a.name, ver: a.ver, part: u, part_title: M.parts[u], paragraph: i + 1, seconds: s,
                         highlights: h.filter(function (e) { return e.e[3] === i; }).length });
          });
        }
        if (M.aud[u]) P.aud.push(M.aud[u]);
        if (M.aud[u] && whole) P.prev.push(firstPlay[u] != null && M.pf[u] != null ? round(Math.max(0, firstPlay[u] - M.pf[u]) / 1000, 0) : null);
        // The recording, segment by segment: every student with a record counts, 0 for a segment not heard.
        if (M.aud[u]) {
          var len = M.alen[u] || 0, sg = M.seg[u] || [], nseg = Math.max(sg.length, Math.ceil(len / SEG_S));
          P.alen = Math.max(P.alen, len);
          for (var j = 0; j < nseg; j++) {
            var full = len ? Math.max(1, Math.min(SEG_S, len - j * SEG_S)) : SEG_S, heard = sg[j] || 0;
            (P.seg[j] = P.seg[j] || []).push(heard / full);
            segs.push({ exam: a.exam || '', id: a.id, name: a.name, ver: a.ver, part: u, part_title: M.parts[u], segment: j + 1,
                        from_s: j * SEG_S, to_s: j * SEG_S + full, seconds_heard: heard, times_heard: round(heard / full, 2) });
          }
        }
        var got = 0, of = 0;
        Object.keys(M.q).forEach(function (k) { if (M.q[k].uid === u && res[k]) { got += res[k].got; of += res[k].m; } });
        if (of) P.scores.push(got / of);
      });

      M.ev.forEach(function (e) {
        var x = e.e, k = x[1], d = { a: 'answer', h: 'highlight', u: 'highlight removed', c: 'highlights cleared', n: 'tab shown',
          r: 'page opened', p: 'play', x: 'pause', e: 'recording ended', b: 'back 5 seconds', k: 'seek', v: 'volume', i: 'idle' }[k] || k;
        var part = k === 'h' || k === 'u' || k === 'c' || 'pxebkv'.indexOf(k) > -1 ? x[2] : k === 'a' ? (M.q[nk(x[2])] || {}).uid || '' : '';
        events.push({
          exam: a.exam || '', id: a.id, name: a.name, ver: a.ver, device: e.dev, time: new Date(e.at).toISOString(), t_s: since(e.at), event: d,
          part: part, part_title: M.parts[part] || '', paragraph: (k === 'h' || k === 'u') && x[3] >= 0 ? x[3] + 1 : '',
          question: k === 'a' ? x[2] : k === 'h' ? x[5] || '' : '',
          value: k === 'a' ? x[3] : k === 'h' || k === 'u' ? x[4] : k === 'c' ? x[3] : k === 'n' ? +x[2] + 1 : k === 'r' ? x[2] : k === 'v' ? x[3] : k === 'i' ? x[2] : '',
          audio_s: 'pxeb'.indexOf(k) > -1 && k ? x[3] : k === 'k' ? x[3] + ' > ' + x[4] : '',
          seconds_left: k === 'a' ? x[4] : ''
        });
      });

      students.push({
        id: a.id, name: a.name, cls: a.cls, ver: a.ver, status: a.reset ? 'reset' : a.status, score: a.score, outOf: a.outOf, used: a.used,
        pct: a.outOf ? round(a.score / a.outOf, 3) : null, start: start, ev: M.ev, seg: M.seg, alen: M.alen, para: M.para, sec: M.sec, parts: M.parts,
        devices: M.devs.length, run: M.run, idle: M.idle, agreed: M.agreed, cut: M.cut,
        hl: M.ev.filter(function (e) { return e.kind === 'h'; }).length, screen: M.env.length ? M.env[0].vp || '' : '', touch: M.env.some(function (e) { return e.touch > 0; }),
        dirs: anyDir ? dirs : null, typing: tyN, hovers: moN
      });
    });

    // Questions. dirN: students whose first answer was wrong and the final one right (0), or the reverse (1).
    var dirN = function (R, w) {
      var k = R.filter(function (r) { return r.first_answer_right != null && r.marks; });
      return k.length ? k.filter(function (r) { return w ? r.first_answer_right === 1 && r.mark < r.marks : r.first_answer_right === 0 && r.mark >= r.marks; }).length : null;
    };
    var items = Object.keys(byItem).map(function (key) {
      var it = byItem[key], R = it.rows, m = Math.max.apply(null, R.map(function (r) { return r.marks || 1; }));
      var sc = R.map(function (r) { return r.mark || 0; });
      var rest = R.map(function (r, i) { return it.totals[i] - (r.mark || 0); });
      var gaps = R.map(function (r) { return r.time_to_answer_s; }), mg = mean(gaps);
      var thr = mg == null ? null : Math.min(10, mg * 0.1);
      R.forEach(function (r) { r.rapid = thr == null || r.time_to_answer_s == null ? null : r.time_to_answer_s < thr ? 1 : 0; });
      var dist = {}, right = {};
      R.forEach(function (r) {
        var v = r.answer === '' ? '(blank)' : r.answer;
        dist[v] = (dist[v] || 0) + 1;
        if (r.marks && r.mark >= r.marks) right[v] = 1;
      });
      var withAct = R.filter(function (r) { return r.part; });
      var mq = (meta[it.ver] || {})[it.item] || {};
      return {
        ver: it.ver, item: it.item, part: it.part, title: titles[it.ver + '|' + it.part] || '', section: sectionOf(titles[it.ver + '|' + it.part]),
        type: mq.t || '', text: mq.text || '', ans: mq.ans == null ? '' : valText(mq.ans),
        n: R.length, marks: m, p: round(mean(sc) / m, 2), r: R.length >= MIN_N ? round(pearson(sc, rest), 2) : null,
        blank: round(R.filter(function (r) { return r.answer === ''; }).length / R.length, 2),
        dist: Object.keys(dist).sort(function (x, y) { return dist[y] - dist[x]; }).map(function (v) { return { v: v, n: dist[v], ok: !!right[v] }; }),
        nAct: withAct.length,
        tta: median(gaps), screen: median(R.map(function (r) { return r.on_screen_s; })),
        changes: round(mean(R.map(function (r) { return r.changes; })), 2),
        apos: median(R.map(function (r) { return r.recording_at_answer_s; })),
        aplay: round(mean(R.map(function (r) { return r.answered_while_playing; })), 2),
        first: withAct.length ? round(withAct.filter(function (r) { return r.order_in_part === 1; }).length / withAct.length, 2) : null,
        rapid: round(mean(R.map(function (r) { return r.rapid; })), 2),
        firstRight: round(mean(R.map(function (r) { return r.first_answer_right; })), 2),
        w2r: dirN(R, 0), r2w: dirN(R, 1),
        keys: round(mean(R.map(function (r) { return r.keys; })), 1), dels: round(mean(R.map(function (r) { return r.deletions; })), 1),
        spells: round(mean(R.map(function (r) { return r.spellings_n; })), 1),
        hovers: round(mean(R.map(function (r) { return r.hover_visits; })), 1), hovered: round(mean(R.map(function (r) { return r.options_hovered; })), 1),
        hoverRight: round(mean(R.map(function (r) { return r.hover_s && r.hover_on_correct_s != null ? r.hover_on_correct_s / r.hover_s : null; })), 2)
      };
    }).sort(function (x, y) { return natural(x.ver, y.ver) || natural(x.item, y.item); });

    // Parts.
    var parts = Object.keys(byPart).map(function (key) {
      var P = byPart[key], top = Object.keys(P.words).sort(function (x, y) { return P.words[y] - P.words[x]; }).slice(0, 8);
      return {
        ver: P.ver, part: P.part, title: titles[P.ver + '|' + P.part] || P.part, n: P.n, kind: P.aud.length ? 'listening' : 'reading',
        secs: median(P.secs), users: round(P.users / P.n, 2), hl: round(mean(P.hl), 1), removed: round(mean(P.un), 1),
        back: median(P.back), cover: round(mean(P.cover), 2), score: round(mean(P.scores), 2),
        para: P.para.map(function (a, i) { return { i: i + 1, s: round(mean(a), 0), hl: P.phl[i] || 0 }; }),
        words: top.map(function (w) { return { w: w, n: P.words[w] }; }),
        plays: median(P.aud.map(function (a) { return a[0]; })), backs: round(mean(P.aud.map(function (a) { return a[2]; })), 1),
        seeks: round(mean(P.aud.map(function (a) { return a[3]; })), 1), heard: median(P.aud.map(function (a) { return a[4]; })),
        ended: P.aud.length ? round(P.aud.filter(function (a) { return a[5] > 0; }).length / P.aud.length, 2) : null,
        alen: P.alen, preview: median(P.prev),
        segs: P.seg.map(function (a, j) {
          return { i: j, from: j * SEG_S, times: round(mean(a), 2), again: round(a.filter(function (x) { return x > 1.25; }).length / a.length, 2),
                   qs: items.filter(function (it) { return it.ver === P.ver && it.part === P.part && it.apos != null && Math.floor(it.apos / SEG_S) === j; })
                     .map(function (it) { return it.item; }) };
        })
      };
    }).sort(function (x, y) { return natural(x.ver, y.ver) || natural(x.part, y.part); });

    // Reliability: each section of each version, and each version as a whole.
    var sections = [];
    var vers = {};
    items.forEach(function (it) { (vers[it.ver] = vers[it.ver] || []).push(it); });
    Object.keys(vers).sort(natural).forEach(function (v) {
      var groups = { '': vers[v] };
      vers[v].forEach(function (it) { if (it.section) (groups[it.section] = groups[it.section] || []).push(it); });
      Object.keys(groups).forEach(function (s) {
        var its = groups[s], ids = {};
        its.forEach(function (it) { byItem[v + '|' + it.item].rows.forEach(function (r) { ids[r.id] = 1; }); });
        var people = Object.keys(ids);
        var M = people.map(function (id) {
          return its.map(function (it) { var r = byItem[v + '|' + it.item].rows.filter(function (x) { return x.id === id; })[0]; return r ? r.mark || 0 : 0; });
        });
        var k = its.length, tot = M.map(function (r) { return r.reduce(function (s2, x) { return s2 + x; }, 0); });
        var vt = variance(tot), sv = 0;
        for (var j = 0; j < k; j++) sv += variance(M.map(function (r) { return r[j]; })) || 0;
        var al = k > 1 && vt && people.length >= MIN_N ? (k / (k - 1)) * (1 - sv / vt) : null;
        sections.push({ ver: v, section: s || 'All questions', items: k, n: people.length, alpha: round(al, 2), mean: round(mean(tot), 1) });
      });
    });
    return { items: items, parts: parts, sections: sections, students: students, rows: rows, events: events, paras: paras, segs: segs };
  }

  // ---------------------------------------------------------------- the questions of the paper
  // From the exam opened with its key (assets/papers.js, openExam): the type, the text and the correct answer of each question.
  function paperMeta(E) {
    var meta = {};
    function strip(h) { return String(h == null ? '' : h).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(); }
    try {
      (E.versions || []).forEach(function (v) {
        var m = meta[v] = {}, src = E.source && E.source.versions && E.source.versions[v], ans = {};
        if (src) src.sections.forEach(function (s) { s.parts.forEach(function (p) { p.groups.forEach(function (g) { g.qs.forEach(function (q) {
          ans[nk(q.n)] = q.a != null ? q.a : q.acc ? [].concat(q.acc).join(' / ') : undefined;     // typed answers: every accepted answer
        }); }); }); });
        (E.papers[v].sections || []).forEach(function (s) { s.parts.forEach(function (p) { p.groups.forEach(function (g) { g.qs.forEach(function (q) {
          var t = !q.t ? 'mc' : q.t === 'mcq' ? 'mc' : q.t;
          var text = strip(q.q || '') || strip((q.pre || '') + ' ___ ' + (q.post || ''));
          m[nk(q.n)] = { t: t, text: text.length > 140 ? text.slice(0, 139) + '\u2026' : text, ans: ans[nk(q.n)] };
        }); }); }); });
      });
    } catch (e) {}
    return meta;
  }

  // ---------------------------------------------------------------- drawing
  // Charts are plain HTML and SVG, one measure each (no second axis), single-hue bars; right and wrong are shown with
  // a mark (✓ circle, ✗ cross) as well as a colour. Every mark has a tooltip (data-tip); every chart has a table below.
  function clock(s) { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function fmtS(s) { if (s == null) return '–'; s = Math.round(s); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + ('0' + s % 60).slice(-2) + ' s'; }
  function pct(x) { return x == null ? '–' : Math.round(x * 100) + '%'; }
  function num(x) { return x == null ? '–' : String(x); }
  function attr(t) { return esc(t).replace(/\n/g, '&#10;'); }

  // Horizontal bars, for a few categories with long names. d: [{ label, value, text, tip, ref, cls }]; ref: a tick (e.g. the group's mean).
  function hbars(title, d, o) {
    o = o || {};
    var max = o.max || Math.max.apply(null, d.map(function (x) { return Math.max(x.value || 0, x.ref || 0); }).concat([1e-9]));
    return '<figure class="ch"><figcaption>' + title + '</figcaption>' + (o.legend || '') + '<div class="hb">' + d.map(function (x) {
      var w = x.value == null ? 0 : Math.max(0, Math.min(100, x.value / max * 100));
      return '<div class="hr" data-tip="' + attr(x.tip || (x.label + ': ' + x.text)) + '"><span class="hl">' + esc(x.label) + '</span>' +
        '<span class="ht"><i class="' + (x.cls || '') + '" style="width:' + w + '%"></i>' +
        (x.ref != null ? '<b class="ref" style="left:' + Math.min(100, x.ref / max * 100) + '%"></b>' : '') + '</span>' +
        '<span class="hv">' + esc(x.text) + '</span></div>';
    }).join('') + '</div></figure>';
  }
  // Columns, for many categories (questions, segments). d: [{ label, value, tip, cls }].
  function cols(title, d, o) {
    o = o || {};
    var H = o.h || 170, L = 44, B = 24, T = 8, bw = Math.max(8, Math.min(28, 1150 / Math.max(1, d.length))), W = L + d.length * bw + 8;
    var max = o.max || Math.max.apply(null, d.map(function (x) { return x.value || 0; }).concat([o.int ? 1 : 1e-9]));
    if (o.int) max = Math.max(1, Math.ceil(max));
    var every = Math.max(1, Math.ceil(30 / bw)), fr = o.int && max < 4 ? [0, 1] : [0, 0.5, 1];
    var y = function (v) { return T + (H - T - B) * (1 - Math.min(1, Math.max(0, v / max))); };
    var g = '';
    fr.forEach(function (f) {
      var yy = y(max * f);
      g += '<line class="grid" x1="' + L + '" x2="' + W + '" y1="' + yy + '" y2="' + yy + '"/><text class="ax" x="' + (L - 5) + '" y="' + (yy + 4) + '" text-anchor="end">' + esc(o.fmt ? o.fmt(max * f) : round(max * f, 1)) + '</text>';
    });
    d.forEach(function (x, i) {
      var x0 = L + i * bw + 1, w = Math.max(2, bw - 2), v = x.value == null ? 0 : x.value, yy = y(v), h = Math.max(0, H - B - yy);
      g += '<g class="mk" data-tip="' + attr(x.tip || '') + '"><rect class="hit" x="' + (L + i * bw) + '" y="' + T + '" width="' + bw + '" height="' + (H - T - B) + '"/>' +
        (x.value == null ? '' : '<path class="bar ' + (x.cls || '') + '" d="' + roundTop(x0, yy, w, h) + '"/>') + '</g>';
      if (i % every === 0) g += '<text class="ax" x="' + (x0 + w / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(x.label) + '</text>';
    });
    return '<figure class="ch"><figcaption>' + title + '</figcaption>' + (o.legend || '') +
      '<div class="sv"><svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + attr(title) + '">' + g + '</svg></div></figure>';
  }
  function roundTop(x, y, w, h) {
    var r = Math.min(4, w / 2, h);
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
  }
  // One student's answers in time: x = minutes after the start, y = question (in order); ✓ circle or ✗ cross.
  function timeline(title, pts, qs, o) {
    var W = 900, H = Math.max(200, Math.min(520, qs.length * 9 + 60)), L = 44, B = 28, T = 10;
    var maxX = Math.max.apply(null, pts.map(function (p) { return p.x; }).concat([1]));
    var X = function (v) { return L + (W - L - 12) * v / maxX; }, Y = function (i) { return T + (H - T - B) * (qs.length > 1 ? i / (qs.length - 1) : 0.5); };
    var g = '', step = maxX > 40 ? 10 : maxX > 15 ? 5 : maxX > 6 ? 2 : 1;
    for (var m = 0; m <= maxX; m += step) g += '<line class="grid" x1="' + X(m) + '" x2="' + X(m) + '" y1="' + T + '" y2="' + (H - B) + '"/><text class="ax" x="' + X(m) + '" y="' + (H - 10) + '" text-anchor="middle">' + m + ' min</text>';
    var ev = Math.max(1, Math.ceil(qs.length / 20));
    qs.forEach(function (q, i) { if (i % ev === 0) g += '<text class="ax" x="' + (L - 6) + '" y="' + (Y(i) + 4) + '" text-anchor="end">' + esc(q) + '</text>'; });
    pts.forEach(function (p) {
      var cx = X(p.x), cy = Y(p.i);
      g += '<g class="mk" data-tip="' + attr(p.tip) + '"><circle class="hit" cx="' + cx + '" cy="' + cy + '" r="9"/>' +
        (p.ok ? '<circle class="ok" cx="' + cx + '" cy="' + cy + '" r="4.5"/>' : p.ok === false ? '<path class="no" d="M' + (cx - 4) + ',' + (cy - 4) + 'L' + (cx + 4) + ',' + (cy + 4) + 'M' + (cx - 4) + ',' + (cy + 4) + 'L' + (cx + 4) + ',' + (cy - 4) + '"/>' :
          '<circle class="na" cx="' + cx + '" cy="' + cy + '" r="3.5"/>') + '</g>';
    });
    return '<figure class="ch"><figcaption>' + title + '</figcaption>' + (o && o.legend || '') + '<div class="sv"><svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + attr(title) + '">' + g + '</svg></div></figure>';
  }
  function tiles(list) { return '<div class="tiles">' + list.map(function (t) { return '<div class="tile"><b>' + esc(t[1]) + '</b><span>' + esc(t[0]) + '</span></div>'; }).join('') + '</div>'; }
  function table(head, rows, cls) {
    return '<div class="tw"><table class="an ' + (cls || '') + '"><thead><tr>' + head.map(function (h) { return '<th' + (h[1] ? ' title="' + attr(h[1]) + '"' : '') + '>' + esc(h[0]) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  var LEG_OK = '<p class="leg"><span><svg width="12" height="12"><circle class="ok" cx="6" cy="6" r="4.5"/></svg> right</span><span><svg width="12" height="12"><path class="no" d="M2,2L10,10M2,10L10,2"/></svg> wrong</span><span><svg width="12" height="12"><circle class="na" cx="6" cy="6" r="3.5"/></svg> not marked yet</span></p>';
  var LEG_REF = '<p class="leg"><span><i class="sw"></i> this student</span><span><b class="sw ref"></b> all students shown (mean)</span></p>';

  // ---------------------------------------------------------------- the page
  // mount(el, review, meta): the filters (class, version, student, passage or recording, question type, question),
  // the charts and tables for the choice, and the downloads. review: the server's "review" answer with act=1.
  function mount(el, review, meta) {
    var all = (review.attempts || []).map(function (a) { a.exam = review.exam; return a; });
    var S = { cls: '', ver: '', sid: '', part: '', type: '', item: '', anon: false };
    var uniq = function (a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }).sort(natural); };
    el.innerHTML = '<div class="panel row noprint afil">' +
      '<label>Class <select data-f="cls"></select></label><label>Version <select data-f="ver"></select></label>' +
      '<label>Student <select data-f="sid"></select></label><label>Passage or recording <select data-f="part"></select></label>' +
      '<label>Question type <select data-f="type"></select></label><label>Question <select data-f="item"></select></label>' +
      '<span style="flex-basis:100%"></span>' +
      '<button type="button" data-dl="zip">Download all data (ZIP)</button>' +
      '<button type="button" class="alt" data-dl="responses">Answers and times (CSV)</button>' +
      '<label class="fine tick"><input type="checkbox" data-f="anon"> Downloads without names (S001, S002&hellip;)</label></div>' +
      '<div class="aview"></div><div class="atip" hidden></div>';
    var out = el.querySelector('.aview'), tip = el.querySelector('.atip');
    var M = null;

    function filtered() {
      return all.filter(function (a) { return (!S.cls || a.cls === S.cls) && (!S.ver || a.ver === S.ver); });
    }
    function opts(f, list, first) {
      var s = el.querySelector('[data-f="' + f + '"]'), had = S[f];
      s.innerHTML = '<option value="">' + first + '</option>' + list.map(function (o) { return '<option value="' + attr(o[0]) + '">' + esc(o[1]) + '</option>'; }).join('');
      S[f] = list.some(function (o) { return o[0] === had; }) ? had : '';
      s.value = S[f];
    }
    function refresh() {
      opts('cls', uniq(all.map(function (a) { return a.cls; })).map(function (c) { return [c, c]; }), 'All classes');
      opts('ver', uniq(all.map(function (a) { return a.ver; })).map(function (v) { return [v, v]; }), 'All versions');
      M = compute(filtered(), meta);
      opts('sid', M.students.slice().sort(function (x, y) { return natural(x.name, y.name); })
        .map(function (s) { return [s.id, s.name + ' (' + s.id + ')' + (S.ver ? '' : ' \u00b7 ' + s.ver) + (s.status === 'reset' ? ' \u00b7 reset' : '')]; }), 'All students');
      var parts = {};
      M.rows.forEach(function (r) { if (r.part && !parts[r.part]) parts[r.part] = S.ver ? r.part_title : sectionOf(r.part_title) + ' ' + ((r.part_title.match(/^\D*(\d+)/) || [])[1] || ''); });
      opts('part', Object.keys(parts).sort(natural).map(function (u) { return [u, parts[u].trim() || u]; }), 'All passages and recordings');
      opts('type', uniq(M.rows.map(function (r) { return r.type; })).map(function (t) { return [t, typeLabel(t)]; }), 'All question types');
      var its = M.items.filter(function (it) { return (!S.part || it.part === S.part) && (!S.type || it.type === S.type); });
      opts('item', its.map(function (it) { return [it.ver + '|' + it.item, (S.ver ? '' : it.ver + ' \u00b7 ') + 'Q' + it.item + (it.text ? ': ' + it.text.slice(0, 60) : '')]; }), 'All questions');
      draw();
    }
    [].forEach.call(el.querySelectorAll('select[data-f]'), function (s) {
      s.addEventListener('change', function () { S[s.dataset.f] = s.value; if (s.dataset.f === 'part' || s.dataset.f === 'type') S.item = ''; refresh(); });
    });
    el.querySelector('[data-f="anon"]').addEventListener('change', function (e) { S.anon = e.target.checked; });
    el.querySelector('[data-dl="zip"]').addEventListener('click', function () { download(review.exam + '-all-data.zip', zip(files())); });
    el.querySelector('[data-dl="responses"]').addEventListener('click', function () { download(review.exam + '-answers-and-times.csv', new Blob([csv(anonRows(compute(all, meta).rows))], { type: 'text/csv;charset=utf-8' })); });
    // Tooltips
    el.addEventListener('mousemove', function (e) {
      var t = e.target.closest && e.target.closest('[data-tip]');
      if (!t || !t.dataset.tip) { tip.hidden = true; return; }
      tip.textContent = t.dataset.tip; tip.hidden = false;
      var x = e.clientX + 14, y = e.clientY + 14;
      if (x + tip.offsetWidth > innerWidth - 8) x = e.clientX - tip.offsetWidth - 14;
      if (y + tip.offsetHeight > innerHeight - 8) y = e.clientY - tip.offsetHeight - 14;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    });
    el.addEventListener('mouseleave', function () { tip.hidden = true; });

    function pickRows() {
      var iv = S.item ? S.item.split('|') : null;
      return M.rows.filter(function (r) {
        return r.status === 'submitted' && (!S.part || r.part === S.part) && (!S.type || r.type === S.type) && (!iv || (r.ver === iv[0] && r.item === iv[1]));
      });
    }
    function share(rs) { var m = rs.filter(function (r) { return r.marks; }); return m.length ? m.reduce(function (s, r) { return s + r.mark / r.marks; }, 0) / m.length : null; }
    function byKey(rs, key) { var o = {}; rs.forEach(function (r) { (o[key(r)] = o[key(r)] || []).push(r); }); return o; }
    function partName(u) { var r = M.rows.filter(function (x) { return x.part === u; })[0]; return r ? r.part_title : u; }

    function draw() {
      var R = pickRows(), h = '';
      tip.hidden = true;
      if (!M.rows.length) { out.innerHTML = '<p class="pempty">No answers yet for this choice.</p>'; return; }
      h += S.sid ? student(R) : group(R);
      out.innerHTML = h;
    }

    // ---------- all the students shown
    function group(R) {
      var studs = M.students.filter(function (s) { return s.status === 'submitted'; }), h = '';
      var withAct = M.students.filter(function (s) { return s.ev && s.ev.length; }).length;
      h += tiles([['students who submitted', studs.length], ['with an activity record', withAct],
        ['mean score', pct(mean(studs.map(function (s) { return s.pct; })))], ['median time used', studs.length ? round(median(studs.map(function (s) { return s.used; })), 1) + ' min' : '–'],
        ['questions shown', uniq(R.map(function (r) { return r.ver + '|' + r.item; })).length], ['share right (questions shown)', pct(share(R))]]);
      h += '<div class="grid2">';
      // Score distribution, 10% bins
      var bins = []; for (var i = 0; i < 10; i++) bins.push({ label: (i * 10) + '', value: 0 });
      studs.forEach(function (s) { if (s.pct != null) bins[Math.min(9, Math.floor(s.pct * 10))].value++; });
      bins.forEach(function (b, i) { b.tip = 'Score ' + (i * 10) + '\u2013' + (i === 9 ? 100 : i * 10 + 9) + '%: ' + b.value + ' students'; });
      h += cols('How many students got each score (%)', bins, { int: 1, fmt: function (v) { return Math.round(v); } });
      // Share right by question type
      var bt = byKey(R.filter(function (r) { return r.type; }), function (r) { return r.type; });
      h += hbars('Share right, by question type', Object.keys(bt).sort().map(function (t) {
        var v = share(bt[t]); return { label: typeLabel(t), value: v, text: pct(v), tip: typeLabel(t) + ': ' + pct(v) + ' right, ' + uniq(bt[t].map(function (r) { return r.ver + '|' + r.item; })).length + ' questions' };
      }), { max: 1 });
      h += '</div><div class="grid2">';
      // Parts: share right and time
      var bp = byKey(R.filter(function (r) { return r.part; }), function (r) { return r.part; }), pk = Object.keys(bp).sort(natural);
      h += hbars('Share right, by passage and recording', pk.map(function (u) { var v = share(bp[u]); return { label: partName(u), value: v, text: pct(v) }; }), { max: 1 });
      h += hbars('Median time on each passage and recording (exam running)', pk.map(function (u) {
        var t = median(studs.map(function (s) { return s.sec ? s.sec[tabOf(u)] : null; }));
        return { label: partName(u), value: t, text: fmtS(t) };
      }));
      h += '</div>';
      // Questions
      var its = M.items.filter(function (it) {
        var iv = S.item ? S.item.split('|') : null;
        return (!S.part || it.part === S.part) && (!S.type || it.type === S.type) && (!iv || (it.ver === iv[0] && it.item === iv[1]));
      });
      if (S.item && its.length === 1) h += oneQuestion(its[0], R);
      else if (its.length) {
        var lab = function (it) { return (S.ver || !its.some(function (x) { return x.ver !== it.ver; }) ? '' : it.ver) + it.item; };
        var qtip = function (it) { return (it.ver ? 'Version ' + it.ver + ', ' : '') + 'question ' + it.item + (it.text ? ': ' + it.text : '') + '\n' + typeLabel(it.type) + ' \u00b7 ' + (it.title || '') +
          '\nRight: ' + pct(it.p) + ' \u00b7 discrimination r: ' + num(it.r) + ' \u00b7 blank: ' + pct(it.blank) + '\nTime to answer (median): ' + fmtS(it.tta) + ' \u00b7 changes (mean): ' + num(it.changes); };
        h += cols('Share right, each question (low = hard)', its.map(function (it) { return { label: lab(it), value: it.p, tip: qtip(it) }; }), { max: 1, fmt: function (v) { return Math.round(v * 100) + '%'; } });
        h += cols('Median time to answer, each question (seconds)', its.map(function (it) { return { label: lab(it), value: it.tta, tip: qtip(it) }; }), { fmt: function (v) { return Math.round(v); } });
        h += questionsTable(its);
      }
      if (S.part) h += onePart(S.part, studs);
      h += reliability();
      h += studentsTable();
      return h;
    }
    function questionsTable(its) {
      return '<h2>Questions</h2>' + table([['Ver.'], ['Q'], ['Type'], ['Question'], ['Part'], ['n', 'Students who submitted'], ['Right', 'Difficulty p: share of the marks (red under 30%: hard; green over 85%: easy)'],
        ['r', 'Discrimination: correlation with the rest of the test (red under 0.2). Needs 5 or more students.'], ['Blank'], ['Time to answer', 'Median seconds from the previous answer in the same part (or the part opening) to the first answer'],
        ['On screen', 'Median seconds with the question on screen'], ['Changes', 'Mean changes after the first answer'], ['First in part', 'Share who answered it first in its part'],
        ['Rapid', 'Share of very fast answers: under 10% of the mean time to answer, at most 10 s'], ['Recording at answer', 'Median position of the recording at the first answer (share playing)'],
        ['Answers', 'Answers given, most common first; the correct one marked \u2713']], its.map(function (it) {
        var c = it.p == null ? '' : it.p < 0.3 ? 'lo' : it.p > 0.85 ? 'hi' : '';
        return '<tr><td>' + esc(it.ver) + '</td><td><b>' + esc(it.item) + '</b></td><td>' + esc(typeLabel(it.type)) + '</td><td class="pt">' + esc(it.text) + '</td><td class="pt">' + esc(it.title || it.part) + '</td><td>' + it.n + '</td>' +
          '<td class="' + c + '">' + pct(it.p) + '</td><td class="' + (it.r != null && it.r < 0.2 ? 'lo' : '') + '">' + num(it.r) + '</td><td>' + pct(it.blank) + '</td><td>' + fmtS(it.tta) + '</td><td>' + fmtS(it.screen) + '</td>' +
          '<td>' + num(it.changes) + '</td><td>' + pct(it.first) + '</td><td>' + pct(it.rapid) + '</td><td>' + (it.apos != null ? clock(it.apos) + ' (' + pct(it.aplay) + ')' : '–') + '</td>' +
          '<td class="dist">' + it.dist.slice(0, 6).map(function (d) { return '<span class="' + (d.ok ? 'ok' : '') + '">' + esc(d.v) + (d.ok ? ' \u2713' : '') + ' <b>' + d.n + '</b></span>'; }).join(' ') + '</td></tr>';
      }));
    }
    function oneQuestion(it, R) {
      var h = '<h2>Question ' + esc(it.item) + (S.ver || !it.ver ? '' : ' (version ' + esc(it.ver) + ')') + '</h2>' +
        '<p class="qtext">' + esc(it.text || '') + '</p><p class="fine">' + esc(typeLabel(it.type)) + ' \u00b7 ' + esc(it.title || '') + (it.ans ? ' \u00b7 correct answer: <b>' + esc(it.ans) + '</b>' : '') + '</p>';
      h += tiles([['right', pct(it.p)], ['discrimination r', num(it.r)], ['blank', pct(it.blank)], ['median time to answer', fmtS(it.tta)], ['mean changes', num(it.changes)], ['rapid answers', pct(it.rapid)]].concat(it.firstRight != null ?
        [['first answer right', pct(it.firstRight)], ['wrong \u2192 right (first to final)', num(it.w2r)], ['right \u2192 wrong (first to final)', num(it.r2w)]] : [])
        .concat(it.keys != null ? [['mean keys', num(it.keys)], ['mean deletions', num(it.dels)], ['mean spellings tried', num(it.spells)]] : [])
        .concat(it.hovers != null ? [['mean pointer stays', num(it.hovers)], ['mean options visited', num(it.hovered)], ['pointer time on the correct option', pct(it.hoverRight)]] : []));
      h += '<div class="grid2">' + hbars('Answers given', it.dist.map(function (d) { return { label: d.v + (d.ok ? ' \u2713' : ''), value: d.n, text: d.n + ' (' + pct(d.n / it.n) + ')', cls: d.ok ? 'good' : '' }; }));
      var t = R.map(function (r) { return r.time_to_answer_s; }).filter(function (x) { return x != null; }), b = [];
      var top = Math.max.apply(null, t.concat([10])), w = Math.max(5, Math.ceil(top / 10 / 5) * 5);
      for (var x = 0; x <= top; x += w) b.push({ label: x + '', value: t.filter(function (v) { return v >= x && v < x + w; }).length, tip: x + '\u2013' + (x + w) + ' s: ' + t.filter(function (v) { return v >= x && v < x + w; }).length + ' students' });
      h += cols('Time to answer (seconds): how many students', b, { int: 1, fmt: function (v) { return Math.round(v); } }) + '</div>';
      h += questionsTable([it]);
      return h;
    }
    function onePart(u, studs) {
      var p = M.parts.filter(function (x) { return x.part === u && (!S.ver || x.ver === S.ver); }), h = '';
      p.forEach(function (x) {
        h += '<h2>' + esc(x.title) + (S.ver ? '' : ' (version ' + esc(x.ver) + ')') + '</h2>';
        if (x.kind === 'reading') {
          h += tiles([['students', x.n], ['share right', pct(x.score)], ['median time', fmtS(x.secs)], ['highlighted', pct(x.users)], ['highlights each (mean)', num(x.hl)], ['scrolled back up (median)', num(x.back)], ['paragraphs read (mean)', pct(x.cover)]]);
          h += '<div class="grid2">' + hbars('Mean seconds on each paragraph', x.para.map(function (q) { return { label: '\u00b6 ' + q.i, value: q.s, text: fmtS(q.s) }; })) +
            hbars('Highlights in each paragraph (all students)', x.para.map(function (q) { return { label: '\u00b6 ' + q.i, value: q.hl, text: String(q.hl) }; })) + '</div>';
          if (x.words.length) h += hbars('Words highlighted most', x.words.map(function (w) { return { label: '\u201c' + w.w + '\u201d', value: w.n, text: String(w.n) }; }));
        } else {
          h += tiles([['students', x.n], ['share right', pct(x.score)], ['median time', fmtS(x.secs)], ['plays (median)', num(x.plays)], ['Back 5 seconds (mean)', num(x.backs)], ['slider moves (mean)', num(x.seeks)], ['seconds heard (median)', fmtS(x.heard)], ['heard to the end', pct(x.ended)]]);
          if (x.segs.length) h += cols('Times each 5 seconds of the recording was heard (mean; over 1 = heard again). Q = questions answered there (median).',
            x.segs.map(function (g) { return { label: clock(g.from), value: g.times, tip: clock(g.from) + '\u2013' + clock(g.from + SEG_S) + ': heard ' + num(g.times) + ' times on average; heard again by ' + pct(g.again) + (g.qs.length ? '\nQuestions answered here: ' + g.qs.join(', ') : '') }; }),
            { fmt: function (v) { return '\u00d7' + round(v, 1); } }) +
            '<p class="fine">Questions by where they were answered: ' + (x.segs.filter(function (g) { return g.qs.length; }).map(function (g) { return clock(g.from) + ' Q' + g.qs.join(', Q'); }).join(' \u00b7 ') || '–') + '</p>';
        }
      });
      return h;
    }
    function reliability() {
      var sec = M.sections.filter(function (s) { return !S.ver || s.ver === S.ver; });
      return '<h2>Reliability</h2>' + table([['Version'], ['Section'], ['Questions'], ['Students'], ['Alpha', "Cronbach's alpha (KR-20 when each question has one mark); 0.7 or more is usually wanted. Needs 5 or more students."], ['Mean score']],
        sec.map(function (s) { return '<tr><td>' + esc(s.ver) + '</td><td>' + esc(s.section) + '</td><td>' + s.items + '</td><td>' + s.n + '</td><td class="' + (s.alpha != null && s.alpha < 0.6 ? 'lo' : '') + '">' + num(s.alpha) + '</td><td>' + num(s.mean) + '</td></tr>'; }));
    }
    function studentsTable() {
      return '<h2>Students</h2><p class="fine">Choose a student above for their own charts.</p>' + table([['Student'], ['Class'], ['Ver.'], ['Status'], ['Score'], ['Used', 'Minutes used'], ['Active', 'Exam page in front while the exam ran'], ['Idle', 'Periods of 60 s or more without input'], ['Highlights'], ['Computers'], ['Window'], ['Agreed']],
        M.students.map(function (s) {
          return '<tr><td><b>' + esc(s.name) + '</b> ' + esc(s.id) + '</td><td>' + esc(s.cls) + '</td><td>' + esc(s.ver) + '</td><td>' + esc(s.status) + '</td><td>' + (s.outOf ? num(s.score) + ' / ' + s.outOf : '–') + '</td>' +
            '<td>' + (s.used != null ? s.used + ' min' : '–') + '</td><td>' + (s.devices ? fmtS(s.run) : '–') + '</td><td>' + (s.devices ? fmtS(s.idle) : '–') + '</td><td>' + (s.devices ? s.hl : '–') + '</td>' +
            '<td>' + (s.devices || 'no record') + (s.cut ? ' (shortened)' : '') + '</td><td>' + esc(s.screen) + (s.touch ? ' touch' : '') + '</td>' +
            '<td>' + (s.agreed ? new Date(s.agreed).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Taipei' }) : '–') + '</td></tr>';
        }));
    }

    // ---------- one student
    function student(R) {
      var s = M.students.filter(function (x) { return x.id === S.sid; })[0];
      if (!s) return '<p class="pempty">Choose a student.</p>';
      var mine = R.filter(function (r) { return r.id === s.id; }), others = R.filter(function (r) { return r.ver === s.ver; });
      var mineAll = M.rows.filter(function (r) { return r.id === s.id && (!S.part || r.part === S.part) && (!S.type || r.type === S.type); });
      var h = '<h2>' + esc(s.name) + ' (' + esc(s.id) + ')</h2><p class="fine">Class ' + esc(s.cls) + ' \u00b7 version ' + esc(s.ver) + ' \u00b7 ' + esc(s.status) + '. The comparison is with all students shown who had the same version and submitted.</p>';
      h += tiles([['score', s.outOf ? s.score + ' / ' + s.outOf + ' (' + pct(s.pct) + ')' : '–'], ['time used', s.used != null ? s.used + ' min' : '–'], ['active', s.devices ? fmtS(s.run) : '–'],
        ['idle', s.devices ? fmtS(s.idle) : '–'], ['highlights', s.devices ? s.hl : '–'], ['computers', s.devices || 'no record'], ['agreed to the data notice', s.agreed ? 'yes' : '–']]);
      var bp = byKey(mineAll.filter(function (r) { return r.part; }), function (r) { return r.part; }), op = byKey(others.filter(function (r) { return r.part; }), function (r) { return r.part; });
      var pk = Object.keys(bp).sort(natural);
      var peers = M.students.filter(function (x) { return x.ver === s.ver && x.status === 'submitted'; });
      h += '<div class="grid2">' + hbars('Share right, by passage and recording', pk.map(function (u) { var v = share(bp[u]), g = share(op[u] || []); return { label: partName(u), value: v, ref: g, text: pct(v), tip: partName(u) + ': ' + pct(v) + ' (all shown: ' + pct(g) + ')' }; }), { max: 1, legend: LEG_REF }) +
        hbars('Time on each passage and recording', pk.map(function (u) { var v = s.sec ? s.sec[tabOf(u)] || 0 : null, g = median(peers.map(function (x) { return x.sec ? x.sec[tabOf(u)] : null; })); return { label: partName(u), value: v, ref: g, text: fmtS(v), tip: partName(u) + ': ' + fmtS(v) + ' (median of all shown: ' + fmtS(g) + ')' }; }), { legend: LEG_REF.replace('(mean)', '(median)') }) + '</div>';
      // Timeline of first answers
      var qs = mineAll.map(function (r) { return r.item; }).sort(natural);
      var pts = mineAll.filter(function (r) { return r.first_s != null; }).map(function (r) {
        return { x: r.first_s / 60, i: qs.indexOf(r.item), ok: r.marks ? r.mark >= r.marks : null, tip: 'Question ' + r.item + (r.question ? ': ' + r.question : '') + '\nFirst answered at ' + clock(r.first_s) + ' \u00b7 answer: ' + r.answer + (r.marks ? (r.mark >= r.marks ? ' \u2713' : ' \u2717') : '') + (r.changes ? ' \u00b7 changed ' + r.changes + ' times' : '') + (r.time_to_answer_s != null ? '\nTime to answer: ' + fmtS(r.time_to_answer_s) : '') };
      });
      if (pts.length) h += timeline('When each question was first answered (minutes after the start)', pts, qs, { legend: LEG_OK });
      // Recording of the chosen part, or highlights
      if (S.part && s.seg && s.seg[S.part]) {
        var len = (s.alen || {})[S.part] || 0, sg = s.seg[S.part].slice();
        while (sg.length < Math.ceil(len / SEG_S)) sg.push(0);              // the whole recording, heard or not
        h += cols('Seconds heard of each 5 seconds of ' + esc(partName(S.part)) + ' (over 5 = heard again)', sg.map(function (v, j) { return { label: clock(j * SEG_S), value: v, tip: clock(j * SEG_S) + ': heard ' + round(v, 1) + ' s' }; }), { fmt: function (v) { return Math.round(v) + ' s'; } });
      }
      if (S.part && s.para && s.para[S.part]) h += hbars('Seconds on each paragraph of ' + esc(partName(S.part)), s.para[S.part].map(function (v, j) { return { label: '\u00b6 ' + (j + 1), value: v, text: fmtS(v) }; }));
      var hl = (s.ev || []).filter(function (e) { return (e.kind === 'h' || e.kind === 'u') && (!S.part || e.e[2] === S.part); });
      if (hl.length) h += '<h2>Highlights</h2>' + table([['Time'], ['Passage'], ['Paragraph'], ['Words'], ['Last question answered']], hl.map(function (e) {
        return '<tr><td>' + clock((e.at - s.start) / 1000) + '</td><td>' + esc(partName(e.e[2])) + '</td><td>' + (e.e[3] + 1) + '</td><td>' + (e.kind === 'u' ? '<s>' + esc(e.e[4]) + '</s> (removed)' : '\u201c' + esc(e.e[4]) + '\u201d') + '</td><td>' + esc(e.e[5] || '') + '</td></tr>';
      }));
      h += '<h2>Answers</h2>' + table([['Q'], ['Type'], ['Answer'], ['Correct'], ['Mark'], ['First answered'], ['Time to answer'], ['On screen'], ['Changes'], ['Order']], mineAll.map(function (r) {
        return '<tr><td><b>' + esc(r.item) + '</b></td><td>' + esc(typeLabel(r.type)) + '</td><td>' + esc(r.answer) + '</td><td>' + esc(r.correct_answer) + '</td><td class="' + (r.marks ? (r.mark >= r.marks ? 'hi' : 'lo') : '') + '">' + (r.marks ? r.mark + ' / ' + r.marks : '–') + '</td>' +
          '<td>' + (r.first_s != null ? clock(r.first_s) : '–') + '</td><td>' + fmtS(r.time_to_answer_s) + '</td><td>' + fmtS(r.on_screen_s) + '</td><td>' + num(r.changes) + '</td><td>' + num(r.order) + '</td></tr>';
      }));
      return h;
    }

    // ---------- downloads: everything collected, for the whole exam (not only what is shown)
    function anonMap() {
      var codes = {}, n = 0;
      all.slice().sort(function (x, y) { return natural(x.id, y.id); }).forEach(function (a) { if (!codes[a.id]) codes[a.id] = 'S' + ('00' + (++n)).slice(-3); });
      return codes;
    }
    function anonRows(rows) {
      if (!S.anon) return rows;
      var c = anonMap();
      return rows.map(function (r) { var o = {}; Object.keys(r).forEach(function (k) { o[k] = k === 'name' ? '' : k === 'id' ? c[r.id] || '' : r[k]; }); return o; });
    }
    function files() {
      var F = compute(all, meta), c = S.anon ? anonMap() : null;
      var stud = F.students.map(function (s) {
        return { exam: review.exam, id: s.id, name: s.name, cls: s.cls, ver: s.ver, status: s.status, score: s.score, outOf: s.outOf, pct: s.pct, used_min: s.used,
                 active_s: s.run, idle_s: s.idle, highlights: s.hl, computers: s.devices, window: s.screen, touch: s.touch ? 1 : 0,
                 agreed: s.agreed ? new Date(s.agreed).toISOString() : '', record_shortened: s.cut ? 1 : 0,
                 wrong_to_right: s.dirs ? s.dirs[0] : null, right_to_wrong: s.dirs ? s.dirs[1] : null, wrong_to_wrong: s.dirs ? s.dirs[2] : null,
                 keys: s.typing ? s.typing[0] : null, deletions: s.typing ? s.typing[1] : null, hover_visits: s.hovers };
      });
      var items = F.items.map(function (it) {
        return { exam: review.exam, ver: it.ver, item: it.item, type: it.type, type_label: typeLabel(it.type), question: it.text, correct_answer: it.ans, part: it.part, part_title: it.title,
                 section: it.section, n: it.n, marks: it.marks, p: it.p, r: it.r, blank: it.blank, time_to_answer_median_s: it.tta, on_screen_median_s: it.screen, changes_mean: it.changes,
                 answered_first_in_part: it.first, rapid: it.rapid, recording_at_answer_median_s: it.apos, answered_while_playing: it.aplay,
                 answers: it.dist.map(function (d) { return d.v + (d.ok ? ' (correct)' : '') + ': ' + d.n; }).join('; '),
                 first_answer_right: it.firstRight, first_wrong_final_right: it.w2r, first_right_final_wrong: it.r2w,
                 keys_mean: it.keys, deletions_mean: it.dels, spellings_mean: it.spells,
                 hover_visits_mean: it.hovers, options_hovered_mean: it.hovered, hover_on_correct_share: it.hoverRight };
      });
      var parts = F.parts.map(function (p) {
        return { exam: review.exam, ver: p.ver, part: p.part, part_title: p.title, kind: p.kind, n: p.n, score: p.score, time_median_s: p.secs, highlighters: p.users, highlights_mean: p.hl,
                 removed_mean: p.removed, scrolled_back_median: p.back, paragraphs_read: p.cover, plays_median: p.plays, back5_mean: p.backs, slider_mean: p.seeks, heard_median_s: p.heard,
                 heard_to_end: p.ended, recording_s: p.alen || '', preview_median_s: p.kind === 'listening' ? p.preview : null, most_highlighted: p.words.map(function (w) { return w.w + ': ' + w.n; }).join('; ') };
      });
      var rel = F.sections.map(function (s) { return { exam: review.exam, ver: s.ver, section: s.section, questions: s.items, students: s.n, alpha: s.alpha, mean_score: s.mean }; });
      var raw = JSON.parse(JSON.stringify(review));
      if (c) (raw.attempts || []).forEach(function (a) { a.id = c[a.id] || ''; a.name = ''; });
      delete raw.key;                                             // the Exam key is never put in a download
      var A = function (rows) { if (!c) return rows; return rows.map(function (r) { var o = {}; Object.keys(r).forEach(function (k) { o[k] = k === 'name' ? '' : k === 'id' ? c[r.id] || '' : r[k]; }); return o; }); };
      return [
        { name: 'README.txt', text: CODEBOOK.replace('{exam}', review.exam).replace('{when}', new Date().toISOString()) },
        { name: 'students.csv', text: csv(A(stud)) },
        { name: 'answers-and-times.csv', text: csv(A(F.rows)) },
        { name: 'questions.csv', text: csv(items) },
        { name: 'passages-and-recordings.csv', text: csv(parts) },
        { name: 'reliability.csv', text: csv(rel) },
        { name: 'events.csv', text: csv(A(F.events)) },
        { name: 'paragraphs.csv', text: csv(A(F.paras)) },
        { name: 'recordings.csv', text: csv(A(F.segs)) },
        { name: 'raw-data.json', text: JSON.stringify(raw, null, 1) }
      ];
    }
    refresh();
  }
  function download(name, blob) {
    var u = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = u; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(u); a.remove(); }, 1500);
  }
  var CODEBOOK = [
    'Exam {exam}: all the data collected, downloaded {when} from the teacher page (Exam analysis).',
    '',
    'students.csv                one row per student: class, version, score, time used, active and idle seconds, highlights, computers, window size, when they agreed to the data notice;',
    '                            wrong_to_right, right_to_wrong, wrong_to_wrong: answer changes by direction, over the choice questions (see below);',
    '                            keys, deletions (typing in the gap questions) and hover_visits (the pointer over the options), totals (see below).',
    'answers-and-times.csv       one row per student and question: type, question, correct answer, the answer, the mark; first_s and last_s (seconds after the start),',
    '                            changes, order (of first answers; order_in_part), on_screen_s, time_to_answer_s (from the previous answer in the part, or the part opening),',
    '                            from_part_open_s, part_s (time on the part), part_highlights, recording_at_answer_s and answered_while_playing (listening), rapid (1 = under the NT10 threshold);',
    '                            first_answer, answer_path (each answer the question had, in order: "B > C"; typed answers are recorded a word at a time),',
    '                            first_answer_right, and wrong_to_right, right_to_wrong, wrong_to_wrong (each change by direction; choice questions only, blank',
    '                            when the record was shortened on the computer, record_shortened in students.csv);',
    '                            listening: recording_preview_s (seconds from the part opening to the first play) and answered_before_first_play (1 = yes),',
    '                            also blank for a shortened record;',
    '                            reading: paragraph_in_view_at_answer (the paragraph at the top of the screen at the first answer, from the scroll path;',
    '                            blank for an answer in the first second of the passage, or after the path was full at 150 rows);',
    '                            gap questions: keys (letters, spaces and deletions), deletions (Backspace, Delete), typing_s (first key to last key),',
    '                            spellings_n and spellings_tried (the text in the box at each pause of 2 s or more, and on leaving the box: at most 6,',
    '                            the first 5 and the last);',
    '                            choice questions with option buttons: hover_visits (stays of the mouse or pen pointer of 0.2 s or more on an option,',
    '                            each counted at most 10 s), options_hovered, hover_s, hover_on_answer_s (on the option or options chosen),',
    '                            hover_on_correct_s, hover_by_option ("A 1.2; B 4.0", seconds); blank when the record has no pointer data at all',
    '                            (a touch screen) or it was left out of a long record. These are blank for records made before 18 December 2026.',
    'questions.csv               one row per question and version: difficulty p, discrimination r (corrected item-total), blanks, medians of the times, answers given;',
    '                            first_answer_right (share), first_wrong_final_right and first_right_final_wrong (students; choice questions);',
    '                            keys_mean, deletions_mean, spellings_mean (gap questions); hover_visits_mean, options_hovered_mean, and',
    '                            hover_on_correct_share (mean share of the pointer time that was on the correct option; choice questions).',
    'passages-and-recordings.csv one row per passage or recording and version: score, time, highlights, scrolling back, paragraphs read, plays, Back 5 seconds, slider, seconds heard,',
    '                            preview_median_s (recordings: seconds from the part opening to the first play).',
    "reliability.csv             Cronbach's alpha (KR-20) of each section and version.",
    'events.csv                  every recorded event with its time: answers, highlights (words, paragraph), tabs, plays, pauses, seeks, volume, idle periods, page opened.',
    'paragraphs.csv              seconds on screen of each paragraph, for each student.',
    'recordings.csv              seconds heard of each 5 seconds of each recording, for each student (times_heard over 1 = heard again).',
    'raw-data.json               everything the exam server keeps for this exam: answers, marks, events, departures, and the activity records of each computer',
    '                            (the record is described at the top of final/activity.js on the website).',
    '',
    'Times count only while the exam ran and the exam page was in front. Statistics use submitted exams only (not reset ones).',
    'Versions can have different passages: questions are counted by version and number.',
    ''].join('\r\n');

  // ---------------------------------------------------------------- ZIP (stored, no compression), for "Download all data"
  var CRC = null;
  function crc32(b) {
    if (!CRC) { CRC = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
    var x = 0xFFFFFFFF;
    for (var i = 0; i < b.length; i++) x = CRC[(x ^ b[i]) & 0xFF] ^ (x >>> 8);
    return (x ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) {
    var enc = new TextEncoder(), parts = [], central = [], off = 0, d = new Date();
    var time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    files.forEach(function (f) {
      var data = enc.encode(f.text), name = enc.encode(f.name), crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(h, name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(c, name);
      off += 30 + name.length + data.length;
    });
    var size = central.reduce(function (s, x) { return s + (x.byteLength || x.length); }, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [e]), { type: 'application/zip' });
  }

  // ---------------------------------------------------------------- CSV
  function csv(rows) {
    if (!rows.length) return '\ufeff';
    var cols = Object.keys(rows[0]);
    var q = function (v) {
      v = v == null ? '' : String(v);
      if (/^[=+\-@]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v)) v = "'" + v;   // not run as a formula by a spreadsheet
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    return '\ufeff' + [cols.join(',')].concat(rows.map(function (r) { return cols.map(function (c) { return q(r[c]); }).join(','); })).join('\r\n') + '\r\n';
  }

  window.ExamAnalysis = { compute: compute, mount: mount, paperMeta: paperMeta, csv: csv, zip: zip, merge: merge, marks: marks };
})();
