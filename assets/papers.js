/* The answer-key viewer shared by the teacher pages (teacher.html and preview.html at the site root).
 *
 *   Papers.readQuiz(url)        reads a weekly quiz page (its DATA or QS) -> { title, passages: [...] }
 *   Papers.quizBody(sec, info, opt)   adds the passages, recordings, questions, answers and explanations to `sec`
 *   Papers.openExam(exam, key)  opens an encrypted exam of final/exams/ with its Exam key -> { exam, kj, source, papers, versions }
 *   Papers.examPaper(E, ver, att)     one version of an exam with the answers (and, with `att`, a student's answers)
 *
 * Styles: assets/papers.css. Uses the colour variables of the page (--ok, --bad, --rule...).
 */
(function () {
  'use strict';
  // The site root (this file is in assets/), so that exams open from any page.
  var ROOT = new URL('../', (document.currentScript && document.currentScript.src) || location.href).href;

  var CHOICES = { tf: ['TRUE', 'FALSE'], tfng: ['TRUE', 'FALSE', 'NOT GIVEN'], yng: ['YES', 'NO', 'NOT GIVEN'] };
  var LETTERS = 'ABCDEFGHIJ';

  // ---------------------------------------------------------------- helpers
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function nk(n) { return String(n == null ? '' : n).trim().replace(/[–—]/g, '-').replace(/\s+/g, ''); }
  function natural(a, b) { return String(a).localeCompare(String(b), 'en', { numeric: true }); }

  // "1 ✓, 2 ✗, 39-40 1/2" -> { '1': {ok:true}, '2': {ok:false}, '39-40': {ok:false, part:'1/2'} }
  function parseResults(s) {
    var r = Object.create(null);
    String(s || '').split(/\s*,\s*/).forEach(function (x) {
      var m = /^(\S+)\s+(.+)$/.exec(x.trim()); if (!m) return;
      var v = m[2].trim(), part = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(v);
      r[nk(m[1])] = part ? { ok: +part[1] >= +part[2], part: v } : { ok: v === '✓' };
    });
    return r;
  }
  function keyed(o) { var r = Object.create(null); Object.keys(o || {}).forEach(function (k) { r[nk(k)] = o[k]; }); return r; }

  // ---------------------------------------------------------------- one question
  // opt: { res: mark or null, mine: the student's answer, who: 'key' (paper only) | 'ans' (answers saved) | 'lost' (not saved) }
  function keysOf(qd) { return CHOICES[qd.t] || (qd.o || []).map(function (_, j) { return LETTERS[j]; }); }
  function mark(res) {
    if (!res) return '';
    if (res.part) return '<span class="mk ' + (res.ok ? 'ok' : 'bad') + '">' + esc(res.part.replace('/', ' / ')) + ' marks</span>';
    return res.ok ? '<span class="mk ok">&#10003; Correct</span>' : '<span class="mk bad">&#10007; Incorrect</span>';
  }
  function question(qd, g, opt) {
    var d = el('div', 'q'), who = opt.who, res = opt.res, mine = opt.mine;
    var right = [].concat(qd.a == null ? [] : qd.a).map(String);
    var none = function () { return who === 'lost' ? '<span class="na">not saved for this attempt</span>' : '<span class="na">no answer</span>'; };
    var own = function (html) { return '<span class="' + (res && res.ok ? 'ok' : 'bad') + '">' + html + '</span>'; };
    var marks = qd.m > 1 && qd.t !== 'multi' ? ' <span class="fine">(' + qd.m + ' marks)</span>' : '';
    if (qd.t === 'gap') {
      var acc = [].concat(qd.acc != null ? qd.acc : qd.a != null ? qd.a : []).map(String);
      var post = qd.post || '', sep = /^(\s|[.,;:!?)’”"]|&rdquo;|&rsquo;)/.test(post) ? '' : ' ';
      d.appendChild(el('p', 'qt', '<span class="qn">' + esc(qd.n) + '</span>' + (qd.q ? qd.q + ' ' : '') + (qd.pre || '') + ' ______' + sep + post + marks + mark(res)));
      if (who !== 'key') d.appendChild(el('p', 'line', '<span class="lb">Student&rsquo;s answer:</span> ' + (mine ? own(esc(mine)) : none())));
      d.appendChild(el('p', 'line', '<span class="lb">Correct answer:</span> <span class="ok">' + esc(acc[0] || '') + '</span>' +
        (acc.length > 1 ? ' (also accepted: ' + acc.slice(1).map(esc).join(', ') + ')' : '') +
        (qd.lim ? ' &middot; no more than ' + qd.lim + ' word' + (qd.lim > 1 ? 's' : '') : '')));
    } else if (qd.t === 'sel' || qd.t === 'box') {
      var list = qd.t === 'sel' ? (qd.list || (g && g.list) || []) : (qd.words || (g && g.words) || []).map(function (w) { return [w, '']; });
      var name = function (k) {
        var it = list.filter(function (x) { return String(x[0]) === String(k); })[0];
        return esc(k) + (it && it[1] ? ' ' + it[1] : '');
      };
      var stem = qd.t === 'box' ? (qd.q ? qd.q + ' ' : '') + (qd.pre || '') + ' ______ ' + (qd.post || '') : (qd.q || '');
      d.appendChild(el('p', 'qt', '<span class="qn">' + esc(qd.n) + '</span>' + stem + marks + mark(res)));
      if (who !== 'key') d.appendChild(el('p', 'line', '<span class="lb">Student&rsquo;s answer:</span> ' + (mine ? own(name(mine)) : none())));
      d.appendChild(el('p', 'line', '<span class="lb">Correct answer:</span> <span class="ok">' + name(right[0]) + '</span>'));
    } else {
      d.appendChild(el('p', 'qt', '<span class="qn">' + esc(qd.n) + '</span>' + (qd.q || '') + marks + mark(res)));
      var picked = who === 'ans' ? [].concat(mine == null ? [] : mine).map(String) : [];
      var ul = el('ul', 'opts');
      keysOf(qd).forEach(function (k, j) {
        var isRight = right.indexOf(k) > -1, isMine = picked.indexOf(k) > -1;
        var c = (isRight ? 'ok' : isMine ? 'bad' : '') + (isMine ? ' mine' : '');
        var tag = who === 'key' ? (isRight ? 'Correct' : '') : isRight && isMine ? 'Student &#10003;' : isRight ? 'Correct' : isMine ? 'Student &#10007;' : '';
        ul.appendChild(el('li', c.trim() || null, '<span class="k">' + k + '</span><span class="t">' + (CHOICES[qd.t] ? '' : (qd.o || [])[j] || '') + '</span>' +
          (tag ? '<span class="tag">' + tag + '</span>' : '')));
      });
      d.appendChild(ul);
      if (who !== 'key' && !picked.length) d.appendChild(el('p', 'line', '<span class="lb">Student&rsquo;s answer:</span> ' + none()));
      if (qd.t === 'multi') d.appendChild(el('p', 'line', '<span class="lb">' + (qd.pick ? 'Choose ' + qd.pick + '; correct' : 'Correct answers') + ':</span> <span class="ok">' + right.join(', ') + '</span>'));
    }
    if (qd.h) d.appendChild(el('p', 'hint', 'Hint shown to students: ' + qd.h));
    if (qd.ex) d.appendChild(el('p', 'ex', qd.ex));
    return d;
  }
  function groupHead(g) {
    var gr = el('div', 'grp');
    if (g.h) gr.appendChild(el('h4', null, g.h));
    if (g.ins) gr.appendChild(el('p', 'ins', g.ins));
    if (g.list && g.list.length) gr.appendChild(el('p', 'lst', g.list.map(function (it) { return '<b>' + esc(it[0]) + '</b> ' + it[1]; }).join('<br>')));
    if (g.words && g.words.length) gr.appendChild(el('p', 'lst', '<b>Word box:</b> ' + g.words.map(esc).join(' &middot; ')));
    return gr;
  }
  function more(summary, html, cls) {
    var dt = el('details', 'more'); dt.appendChild(el('summary', null, summary));
    var dv = el('div', cls || null); dv.innerHTML = html; dt.appendChild(dv);
    return dt;
  }

  // ---------- reading a quiz page
  // `var NAME = {...}` or `[...]` from the page's scripts; other constants it uses (HEADINGS, TFNG_GUIDE...) are read the same way.
  function literal(src, name) {
    var m = new RegExp('(?:var|const|let)\\s+' + name + '\\s*=\\s*([\\[{])').exec(src);
    if (!m) return null;
    var open = m[1], close = open === '{' ? '}' : ']', i = m.index + m[0].length - 1, d = 0, q = null;
    for (var k = i; k < src.length; k++) {
      var c = src[k];
      if (q) { if (c === '\\') k++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; continue; }
      if (c === open) d++;
      else if (c === close && --d === 0) return src.slice(i, k + 1);
    }
    return null;
  }
  function grab(src, name, seen) {
    var text = literal(src, name);
    if (text === null) return null;
    seen = seen || {}; seen[name] = 1;
    var scope = new Proxy({}, {
      has: function (t, p) { return typeof p === 'string' && /^[A-Z][A-Z0-9_]*$/.test(p) && new RegExp('(?:var|const|let)\\s+' + p + '\\s*=').test(src); },
      get: function (t, p) {
        if (typeof p !== 'string' || seen[p]) return '';
        var s2 = {}; Object.keys(seen).forEach(function (k) { s2[k] = 1; });
        var v = grab(src, p, s2); return v === null ? '' : v;
      }
    });
    return new Function('scope', 'with (scope) { return (' + text + '); }')(scope);
  }
  function passageOf(doc, base, n, groups, vocab) {
    var box = doc.getElementById('passage-' + n) || (String(n) === '1' ? doc.querySelector('.psg') : null);
    var h2 = box && box.querySelector('h2'), pn = box && box.querySelector('.pn'), text = box && box.querySelector('.text');
    var au = box && box.querySelector('audio[src], audio source[src]');
    if (text) $$('img[src]', text).forEach(function (im) { im.setAttribute('src', new URL(im.getAttribute('src'), base).href); });
    return { n: String(n), label: pn ? pn.textContent.trim() : 'Passage ' + n, title: h2 ? h2.textContent.trim() : '',
             html: text ? text.innerHTML : '', audio: au ? new URL(au.getAttribute('src'), base).href : '', groups: groups, vocab: vocab || null };
  }

  // A quiz page, read once: { title, passages: [{ n, label, title, html, audio, groups, vocab }] }.
  // On failure the error carries the page's title (when the page was read) as `title`.
  var quizzes = {};
  function readQuiz(url) {
    var abs = new URL(url, location.href), id = abs.origin + abs.pathname;
    if (!quizzes[id]) quizzes[id] = fetch(id, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (html) {
      var doc = new DOMParser().parseFromString(html, 'text/html'), base = new URL(id);
      var src = $$('script:not([src])', doc).map(function (s) { return s.textContent; }).join('\n');
      var info = { title: (doc.title || '').trim(), passages: [] };
      try {
        var data = grab(src, 'DATA'), qs = data ? null : grab(src, 'QS');
        if (data) {
          var ps = data.groups ? { 1: data } : data;
          Object.keys(ps).sort(natural).forEach(function (k) {
            var groups = ps[k].groups.map(function (g) { return { h: g.h, ins: g.ins, list: g.list, qs: g.qs.map(function (x) { var y = Object.assign({}, x); if (y.t === 'mc') y.t = 'mcq'; return y; }) }; });
            info.passages.push(passageOf(doc, base, k, groups, ps[k].vocab));
          });
        } else if (qs) {
          var G = grab(src, 'GROUPS') || [], starts = grab(src, 'starts') || [], groups = [], cur = null, last = null;
          qs.forEach(function (x, i) {
            var t = !x.t || x.t === 'mc' ? 'mcq' : x.t;
            var start = starts.length ? starts.indexOf(i) > -1 : t !== last;
            if (!cur || start) { var g = G[groups.length] || []; cur = { h: g[0] || '', ins: g[1] || '', qs: [] }; groups.push(cur); }
            last = t;
            cur.qs.push(Object.assign({}, x, { n: i + 1, t: t }));
          });
          info.passages.push(passageOf(doc, base, 1, groups, null));
        } else throw new Error('no questions found in the page');
      } catch (e) { e.title = info.title; throw e; }
      return info;
    });
    quizzes[id].catch(function () {});
    return quizzes[id];
  }

  // The passages of a quiz, in `sec`. opt: { who: 'key' | 'ans' | 'lost', res: marks by question, ans: answers by question,
  // only: passage numbers to show (all when empty) }.
  function quizBody(sec, info, opt) {
    var who = opt.who || 'key', res = opt.res || {}, ans = opt.ans || {}, only = opt.only && opt.only.length ? opt.only.map(String) : null;
    info.passages.forEach(function (p) {
      if (only && only.indexOf(p.n) < 0) return;
      if (info.passages.length > 1 || p.title) sec.appendChild(el('h3', 'parth', '<span class="pn">' + esc(p.label) + '</span>' + esc(p.title)));
      if (p.audio) { var a = el('div', 'aud'); var au = document.createElement('audio'); au.controls = true; au.preload = 'none'; au.src = p.audio; a.appendChild(au); sec.appendChild(a); }
      if (p.html) sec.appendChild(more('Show the passage', p.html, 'text'));
      p.groups.forEach(function (g) {
        sec.appendChild(groupHead(g));
        g.qs.forEach(function (qd) { var k = nk(qd.n); sec.appendChild(question(qd, g, { who: who, res: res[k] || null, mine: ans[k] })); });
      });
      if (p.vocab && p.vocab.length) sec.appendChild(more('Key vocabulary', '<ul class="vocab">' + p.vocab.map(function (v) {
        return '<li><b>' + v[0] + '</b> <i>(' + v[1] + ')</i>: ' + v[2] + (v[3] ? ' &ldquo;' + v[3] + '&rdquo;' : '') + '</li>'; }).join('') + '</ul>'));
    });
    return sec;
  }

  // ---------- opening an exam's files with its key (the same keys as final/tools/build.mjs and final-exam.gs)
  var enc = new TextEncoder();
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function hexBytes(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  function hmacHex(key, msg) {
    return crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      .then(function (k) { return crypto.subtle.sign('HMAC', k, enc.encode(msg)); }).then(hex);
  }
  function decrypt(buf, keyHex) {
    return crypto.subtle.importKey('raw', hexBytes(keyHex), { name: 'AES-GCM' }, false, ['decrypt']).then(function (k) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(buf, 0, 12) }, k, new Uint8Array(buf, 12));
    });
  }
  function getBin(url) { return fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }); }
  function json(buf) { return JSON.parse(new TextDecoder().decode(buf)); }

  // Opens an exam: { exam, base, kj, source, papers, versions }. Rejects with 'no-exam' or 'wrong-key'.
  function openExam(exam, key) {
    var base = ROOT + 'final/exams/' + encodeURIComponent(exam) + '/';
    return fetch(base + 'key.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('no-exam');
      return r.json();
    }).then(function (kj) {
      return hmacHex(key, 'check|' + exam).then(function (c) {
        if (c.slice(0, 16) !== kj.check) throw new Error('wrong-key');
        var vers = Object.keys(kj.versions).sort();
        return Promise.all([hmacHex(key, 'source|' + exam).then(function (k) { return getBin(base + 'source.bin?b=' + kj.build).then(function (b) { return decrypt(b, k); }); })]
          .concat(vers.map(function (v) {
            return hmacHex(key, 'paper|' + exam + '|' + v).then(function (k) { return getBin(base + encodeURIComponent(v) + '.bin?b=' + kj.build).then(function (b) { return decrypt(b, k); }); });
          }))).then(function (bufs) {
          var papers = {};
          vers.forEach(function (v, i) { papers[v] = json(bufs[i + 1]); });
          return { exam: exam, base: base, kj: kj, source: json(bufs[0]).source, papers: papers, versions: vers };
        });
      });
    });
  }
  var OPEN_ERR = { 'no-exam': 'There is no exam with that name on the site.', 'wrong-key': 'That Exam key does not belong to this exam.' };

  // The answers of one version, by question key: { k: { a, acc, ex } } (from the source, which has them).
  function answerKey(E, ver) {
    var out = {}, v = E.source.versions[ver];
    if (v) v.sections.forEach(function (s) { s.parts.forEach(function (p) { p.groups.forEach(function (g) { g.qs.forEach(function (q) {
      out[nk(q.n)] = { a: q.a, acc: q.acc, ex: q.ex };
    }); }); }); });
    return out;
  }
  // Marking on this page (as final-exam.gs does), for attempts that are not submitted yet.
  function normText(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[‘’ʼ`]/g, "'").replace(/[‐-―]/g, '-')
      .replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').trim().replace(/^(the|a|an) /, '');
  }
  function markHere(q, v) {
    var m = q.t === 'multi' && q.pick ? q.pick : q.m || 1, got = 0, right = [].concat(q.a == null ? [] : q.a).map(String);
    if (q.t === 'multi') {
      var picks = [].concat(v == null ? [] : v).map(function (x) { return String(x).trim(); }).filter(function (x, i, all) { return x && all.indexOf(x) === i; });
      if (q.pick) got = Math.min(m, picks.slice(0, q.pick).filter(function (x) { return right.indexOf(x) > -1; }).length);
      else got = picks.length && picks.slice().sort().join(',') === right.slice().sort().join(',') ? m : 0;
    } else if (q.t === 'gap') {
      var s = String(v == null ? '' : v).trim(), accs = [].concat(q.acc != null ? q.acc : right).map(normText);
      if (s && !(q.lim && s.split(/\s+/).length > q.lim) && accs.indexOf(normText(s)) > -1) got = m;
    } else {
      var c = String(v == null ? '' : v).trim();
      if (c && c === right[0]) got = m;
    }
    return m > 1 ? { ok: got === m, part: got + '/' + m } : { ok: !!got };
  }

  // One version's paper, with the answers; with `att`, that student's answers and marks.
  function examPaper(E, ver, att) {
    var paper = E.papers[ver], key = answerKey(E, ver), sec = el('section', 'paper');
    if (!paper) { sec.appendChild(el('p', 'alert', 'Version ' + esc(ver) + ' is not in this exam.')); return sec; }
    var res = att && att.results ? parseResults(att.results) : null, ans = att ? keyed(att.answers) : {};
    var secScores = {};
    if (att && att.secs) String(att.secs).split('; ').forEach(function (x) { var m = /^(.*) (\d+(?:\.\d+)?\/\d+(?:\.\d+)?)$/.exec(x); if (m) secScores[m[1]] = m[2]; });
    if (!att) {
      sec.appendChild(el('h2', null, esc(paper.title || E.kj.title || E.exam) + ': version ' + esc(ver)));
      sec.appendChild(el('p', 'meta', 'Exam <b>' + esc(E.exam) + '</b> &middot; build ' + esc(E.kj.build) + (paper.minutes ? ' &middot; ' + paper.minutes + ' minutes' : '') +
        (paper.sequence ? ' &middot; one part at a time, in order' : '')));
    }
    var audios = [];
    paper.sections.forEach(function (s) {
      sec.appendChild(el('h3', 'sech', esc(s.title) + (secScores[s.title] ? ' <span class="score">' + esc(secScores[s.title].replace('/', ' / ')) + '</span>' : '')));
      if (s.intro) sec.appendChild(el('p', 'fine', s.intro));
      s.parts.forEach(function (p) {
        sec.appendChild(el('h3', 'parth', (p.label ? '<span class="pn">' + esc(p.label) + '</span>' : '') + esc(p.title || '')));
        if (p.audio) {
          var a = el('div', 'aud');
          var b = el('button', 'alt', 'Load the recording' + (p.audio.label ? ': ' + esc(String(p.audio.label).replace(/^Listen:\s*/, '')) : '')); b.type = 'button';
          a.appendChild(b); sec.appendChild(a); audios.push(b);
          b.addEventListener('click', function () {
            b.disabled = true; b.textContent = 'Loading…';
            getBin(E.base + p.audio.src).then(function (buf) { return decrypt(buf, p.audio.key); }).then(function (plain) {
              var au = document.createElement('audio'); au.controls = true;
              au.src = URL.createObjectURL(new Blob([plain], { type: p.audio.type || 'audio/mpeg' }));
              a.replaceChild(au, b);
            }, function () { b.disabled = false; b.textContent = 'The recording could not be loaded. Try again'; });
          });
        }
        if (p.text) sec.appendChild(more('Show the passage', p.text, 'text'));
        p.groups.forEach(function (g) {
          sec.appendChild(groupHead(g));
          g.qs.forEach(function (q) {
            var qd = Object.assign({}, q, key[q.k] || {}), k = q.k;
            var r = !att ? null : res ? res[k] || null : markHere(qd, ans[k]);
            sec.appendChild(question(qd, g, { who: att ? 'ans' : 'key', res: r, mine: ans[k] }));
          });
        });
      });
    });
    return sec;
  }

  window.Papers = {
    ROOT: ROOT, esc: esc, el: el, nk: nk, natural: natural, parseResults: parseResults, keyed: keyed, mark: mark, more: more,
    readQuiz: readQuiz, quizBody: quizBody, openExam: openExam, OPEN_ERR: OPEN_ERR, examPaper: examPaper
  };
})();
