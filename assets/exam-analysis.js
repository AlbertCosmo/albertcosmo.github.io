/*
 * Exam analysis for the teacher page: item statistics from the marks and answers, and how students worked, from the
 * activity record of the exam page (final/activity.js, which documents the record).
 *
 * window.ExamAnalysis.compute(attempts) takes the attempts of one exam, as the server's "review" request gives them
 * with act=1, and returns { items, parts, sections, students, rows, events, paras, segs }; render(model, version) draws it
 * as HTML; csv(rows) makes a CSV file (UTF-8 with a BOM, for Excel, R and SPSS).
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
 *     students who heard it again (more than 1.25 times); and for each question, where the recording was at the answer.
 */
(function () {
  'use strict';

  var MIN_N = 5, SEG_S = 5;                       // reliability and discrimination need at least this many students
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

  // The records of the student's computers as one: times become epoch ms.
  function merge(act) {
    var M = { devs: [], env: [], q: {}, parts: {}, pf: {}, sec: {}, para: {}, path: {}, aud: {}, seg: {}, alen: {}, ev: [], run: 0, idle: 0, agreed: 0, cut: 0 };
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

  function compute(attempts) {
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

      var keys = Object.keys(res).length ? Object.keys(res) : Object.keys(M.q).concat(Object.keys(ans)).filter(function (k, i, all) { return all.indexOf(k) === i; });
      keys.sort(natural);
      var total = 0;
      keys.forEach(function (k) { if (res[k]) total += res[k].got; });
      keys.forEach(function (k) {
        var q = M.q[k] || {}, u = q.uid || '', r = res[k], title = M.parts[u] || '';
        var row = {
          exam: a.exam || '', id: a.id, name: a.name, cls: a.cls, ver: a.ver, status: a.reset ? 'reset' : a.status,
          score: a.score, outOf: a.outOf, item: k, part: u, part_title: title, section: sectionOf(title),
          mark: r ? r.got : null, marks: r ? r.m : null, answer: valText(ans[k]),
          first_s: since(q.first), last_s: since(q.last), changes: q.first != null ? q.changes : null,
          order: order[k] || null, order_in_part: inPart[k] || null, on_screen_s: q.vis != null ? q.vis : null,
          time_to_answer_s: gap[k] != null ? gap[k] : null,
          from_part_open_s: q.first != null && M.pf[u] != null ? round((q.first - M.pf[u]) / 1000, 0) : null,
          part_s: u ? M.sec[tabOf(u)] || 0 : null, part_highlights: u ? hl[u] || 0 : null,
          recording_at_answer_s: apos[k] != null ? apos[k] : null, answered_while_playing: aplay[k] != null ? aplay[k] : null, rapid: null
        };
        rows.push(row);
        if (!done || a.reset) return;
        var key = a.ver + '|' + k, it = byItem[key] || (byItem[key] = { ver: a.ver, item: k, part: u, rows: [], totals: [] });
        if (!it.part && u) it.part = u;
        it.rows.push(row); it.totals.push(total);
      });

      // Parts: time, highlights, scroll path, paragraphs, recordings.
      if (M.devs.length && done && !a.reset) Object.keys(M.parts).forEach(function (u) {
        var P = byPart[a.ver + '|' + u] || (byPart[a.ver + '|' + u] = { ver: a.ver, part: u, n: 0, secs: [], hl: [], un: [], users: 0, back: [],
          cover: [], para: [], phl: [], words: {}, aud: [], scores: [], seg: [], alen: 0 });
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
        devices: M.devs.length, run: M.run, idle: M.idle, agreed: M.agreed, cut: M.cut,
        hl: M.ev.filter(function (e) { return e.kind === 'h'; }).length, screen: M.env.length ? M.env[0].vp || '' : '', touch: M.env.some(function (e) { return e.touch > 0; })
      });
    });

    // Questions.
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
      return {
        ver: it.ver, item: it.item, part: it.part, title: titles[it.ver + '|' + it.part] || '', section: sectionOf(titles[it.ver + '|' + it.part]),
        n: R.length, marks: m, p: round(mean(sc) / m, 2), r: R.length >= MIN_N ? round(pearson(sc, rest), 2) : null,
        blank: round(R.filter(function (r) { return r.answer === ''; }).length / R.length, 2),
        dist: Object.keys(dist).sort(function (x, y) { return dist[y] - dist[x]; }).map(function (v) { return { v: v, n: dist[v], ok: !!right[v] }; }),
        nAct: withAct.length,
        tta: median(gaps), screen: median(R.map(function (r) { return r.on_screen_s; })),
        changes: round(mean(R.map(function (r) { return r.changes; })), 2),
        apos: median(R.map(function (r) { return r.recording_at_answer_s; })),
        aplay: round(mean(R.map(function (r) { return r.answered_while_playing; })), 2),
        first: withAct.length ? round(withAct.filter(function (r) { return r.order_in_part === 1; }).length / withAct.length, 2) : null,
        rapid: round(mean(R.map(function (r) { return r.rapid; })), 2)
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
        alen: P.alen,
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

  // ---------------------------------------------------------------- drawing
  function clock(s) { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function fmtS(s) { if (s == null) return '–'; s = Math.round(s); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + ('0' + s % 60).slice(-2) + ' s'; }
  function pct(x) { return x == null ? '–' : Math.round(x * 100) + '%'; }
  function num(x) { return x == null ? '–' : String(x); }
  function render(model, ver) {
    var pick = function (a) { return ver ? a.filter(function (x) { return x.ver === ver; }) : a; };
    var items = pick(model.items), parts = pick(model.parts), secs = pick(model.sections), studs = pick(model.students);
    var withAct = studs.filter(function (s) { return s.devices; }).length;
    var h = '<p class="fine">' + studs.length + ' students' + (ver ? ' with version ' + esc(ver) : '') + '; ' + withAct + ' with an activity record. ' +
      'Statistics use submitted exams only (not reset ones); reliability and discrimination need ' + MIN_N + ' or more students. Hover over a column heading for what it means.</p>';

    h += '<h2>Reliability</h2><table class="an"><thead><tr><th>Version</th><th>Section</th><th title="Questions">Qs</th><th title="Students">n</th>' +
      '<th title="Cronbach\'s alpha (KR-20 when each question has one mark). 0.7 or more is usually wanted for a class test.">Alpha</th><th>Mean score</th></tr></thead><tbody>' +
      secs.map(function (s) { return '<tr><td>' + esc(s.ver) + '</td><td>' + esc(s.section) + '</td><td>' + s.items + '</td><td>' + s.n + '</td><td class="' + (s.alpha != null && s.alpha < 0.6 ? 'lo' : '') + '">' + num(s.alpha) + '</td><td>' + num(s.mean) + '</td></tr>'; }).join('') +
      '</tbody></table>';

    h += '<h2>Questions</h2><table class="an"><thead><tr><th>Ver.</th><th>Q</th><th>Part</th><th title="Students who submitted">n</th>' +
      '<th title="Difficulty: share of the marks gained (1 = everyone right). Red under 0.3 (hard), green over 0.85 (easy).">p</th>' +
      '<th title="Discrimination: correlation of the question with the rest of the test. Under 0.2 (red): the question may not measure the same thing, or its key may be wrong.">r</th>' +
      '<th title="Share of students who left it blank">Blank</th>' +
      '<th title="Median seconds from the previous answer in the same part (or from the part opening) to the first answer">Time to answer</th>' +
      '<th title="Median seconds with the question on screen, while the exam ran">On screen</th>' +
      '<th title="Mean number of changes after the first answer">Changes</th>' +
      '<th title="Share of students who answered this question first in its part">First in part</th>' +
      '<th title="Share of very fast answers: under 10% of the mean time to answer, at most 10 s (possible guesses)">Rapid</th>' +
      '<th title="Questions with a recording: median position of the recording when the question was first answered, and the share of students whose recording was playing then">Recording at answer</th>' +
      '<th title="Answers given, most common first; the correct answer is marked">Answers</th></tr></thead><tbody>' +
      items.map(function (it) {
        var cls = it.p == null ? '' : it.p < 0.3 ? 'lo' : it.p > 0.85 ? 'hi' : '';
        return '<tr><td>' + esc(it.ver) + '</td><td><b>' + esc(it.item) + '</b></td><td class="pt">' + esc(it.title || it.part) + '</td><td>' + it.n + '</td>' +
          '<td class="' + cls + '">' + num(it.p) + '</td><td class="' + (it.r != null && it.r < 0.2 ? 'lo' : '') + '">' + num(it.r) + '</td><td>' + pct(it.blank) + '</td>' +
          '<td>' + fmtS(it.tta) + '</td><td>' + fmtS(it.screen) + '</td><td>' + num(it.changes) + '</td><td>' + pct(it.first) + '</td><td>' + pct(it.rapid) + '</td>' +
          '<td>' + (it.apos != null ? clock(it.apos) + ' (playing ' + pct(it.aplay) + ')' : '–') + '</td>' +
          '<td class="dist">' + it.dist.slice(0, 6).map(function (d) { return '<span class="' + (d.ok ? 'ok' : '') + '">' + esc(d.v) + (d.ok ? ' \u2713' : '') + ' <b>' + d.n + '</b></span>'; }).join(' ') + '</td></tr>';
      }).join('') + '</tbody></table>';

    h += '<h2>Passages and recordings</h2><table class="an"><thead><tr><th>Ver.</th><th>Part</th><th title="Students who submitted, with an activity record">n</th>' +
      '<th title="Mean share of the marks in this part">Score</th><th title="Median time on this part while the exam ran">Time</th>' +
      '<th title="Share of students who highlighted in this part">Highlighters</th><th title="Mean highlights per student (removed or cleared in brackets)">Highlights</th>' +
      '<th title="Median times a student scrolled back up to an earlier paragraph">Scrolled back</th><th title="Mean share of the paragraphs on screen for 3 s or more">Read</th>' +
      '<th title="Recordings: median plays, mean uses of Back 5 seconds and of the slider, median seconds heard, share who heard it to the end">Recording</th></tr></thead><tbody>' +
      parts.map(function (p) {
        var rec = p.kind === 'listening' ? 'plays ' + num(p.plays) + ', back ' + num(p.backs) + ', slider ' + num(p.seeks) + ', heard ' + fmtS(p.heard) + ', to the end ' + pct(p.ended) : '–';
        var detail = p.para.length ? '<details><summary>Paragraphs and highlighted words</summary><div class="paras">' +
          p.para.map(function (x) { var w = Math.min(100, x.s / Math.max.apply(null, p.para.map(function (y) { return y.s || 1; })) * 100); return '<div><span>\u00b6' + x.i + '</span><i style="width:' + w + '%"></i><span>' + fmtS(x.s) + (x.hl ? ' \u00b7 ' + x.hl + ' highlights' : '') + '</span></div>'; }).join('') +
          '</div>' + (p.words.length ? '<p class="fine">Most highlighted: ' + p.words.map(function (w) { return '\u201c' + esc(w.w) + '\u201d (' + w.n + ')'; }).join(', ') + '</p>' : '') + '</details>' : '';
        if (p.segs.length) {
          var top = Math.max.apply(null, p.segs.map(function (x) { return x.times || 0; }).concat([1]));
          var most = p.segs.slice().sort(function (x, y) { return (y.again || 0) - (x.again || 0); }).filter(function (x) { return x.again > 0; }).slice(0, 3);
          detail = '<details><summary>The recording, 5 seconds at a time: times heard, replays, and where questions were answered</summary>' +
            (most.length ? '<p class="fine">Most replayed: ' + most.map(function (x) { return clock(x.from) + '\u2013' + clock(x.from + SEG_S) + ' (' + pct(x.again) + ' of students)'; }).join(', ') + '</p>' : '') +
            '<div class="paras segs">' + p.segs.map(function (x) {
              return '<div><span>' + clock(x.from) + '</span><i style="width:' + Math.min(100, (x.times || 0) / top * 100) + '%"></i><span>\u00d7' + num(x.times) +
                (x.again ? ' \u00b7 again ' + pct(x.again) : '') + (x.qs.length ? ' \u00b7 <b>Q' + x.qs.map(esc).join(', Q') + '</b>' : '') + '</span></div>';
            }).join('') + '</div></details>';
        }
        return '<tr><td>' + esc(p.ver) + '</td><td class="pt">' + esc(p.title) + detail + '</td><td>' + p.n + '</td><td>' + pct(p.score) + '</td><td>' + fmtS(p.secs) + '</td>' +
          '<td>' + (p.kind === 'reading' ? pct(p.users) : '–') + '</td><td>' + (p.kind === 'reading' ? num(p.hl) + ' (' + num(p.removed) + ')' : '–') + '</td>' +
          '<td>' + (p.kind === 'reading' ? num(p.back) : '–') + '</td><td>' + (p.kind === 'reading' ? pct(p.cover) : '–') + '</td><td class="pt">' + rec + '</td></tr>';
      }).join('') + '</tbody></table>';

    h += '<h2>Students</h2><table class="an"><thead><tr><th>Student</th><th>Ver.</th><th>Status</th><th>Score</th><th title="Minutes used, as the server counts">Used</th>' +
      '<th title="Time the exam page was in front while the exam ran">Active</th><th title="Periods of 60 s or more without any input">Idle</th>' +
      '<th>Highlights</th><th title="Computers with an activity record">Computers</th><th title="Window size of the first computer">Window</th><th title="When the student ticked the box about the data">Agreed</th></tr></thead><tbody>' +
      studs.map(function (s) {
        return '<tr><td><b>' + esc(s.name) + '</b> ' + esc(s.id) + '</td><td>' + esc(s.ver) + '</td><td>' + esc(s.status) + '</td><td>' + (s.outOf ? num(s.score) + ' / ' + s.outOf : '–') + '</td>' +
          '<td>' + (s.used != null ? s.used + ' min' : '–') + '</td><td>' + (s.devices ? fmtS(s.run) : '–') + '</td><td>' + (s.devices ? fmtS(s.idle) : '–') + '</td>' +
          '<td>' + (s.devices ? s.hl : '–') + '</td><td>' + (s.devices || 'no record') + (s.cut ? ' (shortened)' : '') + '</td><td>' + esc(s.screen) + (s.touch ? ' touch' : '') + '</td>' +
          '<td>' + (s.agreed ? new Date(s.agreed).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Taipei' }) : '–') + '</td></tr>';
      }).join('') + '</tbody></table>';
    return h;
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

  window.ExamAnalysis = { compute: compute, render: render, csv: csv, merge: merge, marks: marks };
})();
