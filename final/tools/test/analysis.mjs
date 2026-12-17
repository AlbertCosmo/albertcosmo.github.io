/* Test of the measures that the exam analysis (assets/exam-analysis.js) derives from the activity record, with records
 * made by hand so that every expected number can be worked out on paper: answer changes by direction, the listening
 * preview, and the paragraph in view at the answer. Made-up students only.
 *   node final/tools/test/analysis.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { ROOT } from './util.mjs';

const ctx = { window: {} };
vm.runInNewContext(readFileSync(join(ROOT, 'assets', 'exam-analysis.js'), 'utf8'), ctx);
const { compute, csv } = ctx.window.ExamAnalysis;
let n = 0;
const step = (name, fn) => { fn(); console.log('ok', ++n, name); };

// One version: a passage (part 0-0, questions 1-4) and a recording (part 1-0, question 5).
const meta = { A: {
  1: { t: 'mc', text: 'One', ans: 'B' }, 2: { t: 'mc', text: 'Two', ans: 'B' }, 3: { t: 'tf', text: 'Three', ans: 'TRUE' },
  4: { t: 'gap', text: 'Four ___', ans: 'right words' }, 5: { t: 'mc', text: 'Five', ans: 'D' } } };
const T0 = Date.UTC(2026, 11, 18, 2, 10, 0);
function record({ cut = 0, ev, play }) {
  return { dev1: {
    v: 1, dev: 'dev1', t0: T0, agreed: T0, env: { vp: '1366x768' }, parts: { '0-0': 'Reading 1', '1-0': 'Listening 1' },
    pf: { '0-0': 0, '1-0': 100 }, sec: { 0: 100, 1: 60 },
    q: { 1: ['0-0', 10, 45, 2, 30, 1, ['B']], 2: ['0-0', 20, 50, 1, 20, 2, ['A']], 3: ['0-0', 30, 30, 0, 10, 3, ['TRUE']],
         4: ['0-0', 35, 44, 0, 10, 4, ['right words']], 5: ['1-0', ev.q5first, 130, 1, 25, 5, ['D']] },
    para: { '0-0': [10, 20, 30] }, path: cut ? {} : { '0-0': [[0, 0], [15, 1], [25, 2]] },
    aud: { '1-0': [1, 0, 0, 0, 50, 1] }, seg: {}, alen: { '1-0': 60 }, run: 160, idle: 0, n: 5, cut,
    ev: [[0, 'r', '1366x768'], [0, 'n', 0], ...ev.list, [100, 'n', 1], [play, 'p', '1-0', 0]].sort((a, b) => a[0] - b[0])
  } };
}
const changer = { q5first: 105, list: [
  [10, 'a', '1', 'A', 4700, null, null], [40, 'a', '1', 'C', 4670, null, null], [45, 'a', '1', 'B', 4665, null, null],   // wrong, wrong, right
  [20, 'a', '2', 'B', 4690, null, null], [50, 'a', '2', 'A', 4660, null, null],                                        // right, wrong
  [30, 'a', '3', 'TRUE', 4680, null, null],
  [35, 'a', '4', 'rig', 4675, null, null], [44, 'a', '4', 'right words', 4666, null, null],                            // typed: not classified
  [105, 'a', '5', 'C', 4605, null, null], [130, 'a', '5', 'D', 4580, 20, 1] ] };                                       // before the first play
const steady = { q5first: 120, list: [
  [10, 'a', '1', 'B', 4700, null, null], [20, 'a', '2', 'B', 4690, null, null], [30, 'a', '3', 'TRUE', 4680, null, null],
  [35, 'a', '4', 'right words', 4675, null, null], [120, 'a', '5', 'D', 4590, 19, 1] ] };
const base = { exam: 'test', cls: '19203', ver: 'A', status: 'submitted', outOf: 5, started: T0, used: 3 };
const attempts = [
  { ...base, id: 'S1', name: 'One', score: 4, results: '1 \u2713, 2 \u2717, 3 \u2713, 4 \u2713, 5 \u2713', answers: { 1: 'B', 2: 'A', 3: 'TRUE', 4: 'right words', 5: 'D' }, act: record({ ev: changer, play: 110 }) },
  { ...base, id: 'S2', name: 'Two', score: 4, results: '1 \u2713, 2 \u2717, 3 \u2713, 4 \u2713, 5 \u2713', answers: { 1: 'B', 2: 'A', 3: 'TRUE', 4: 'right words', 5: 'D' }, act: record({ ev: changer, play: 110, cut: 1 }) },
  { ...base, id: 'S3', name: 'Three', score: 5, results: '1 \u2713, 2 \u2713, 3 \u2713, 4 \u2713, 5 \u2713', answers: { 1: 'B', 2: 'B', 3: 'TRUE', 4: 'right words', 5: 'D' }, act: record({ ev: steady, play: 101 }) }
];
const F = compute(attempts, meta);
const row = (id, q) => F.rows.find((r) => r.id === id && r.item === String(q));
const pick = (r, ...k) => Object.fromEntries(k.map((x) => [x, r[x]]));
const DIR = ['first_answer', 'first_answer_right', 'answer_path', 'wrong_to_right', 'right_to_wrong', 'wrong_to_wrong'];

step('answer changes by direction, from the first answer', () => {
  assert.deepEqual(pick(row('S1', 1), ...DIR), { first_answer: 'A', first_answer_right: 0, answer_path: 'A > C > B', wrong_to_right: 1, right_to_wrong: 0, wrong_to_wrong: 1 });
  assert.deepEqual(pick(row('S1', 2), ...DIR), { first_answer: 'B', first_answer_right: 1, answer_path: 'B > A', wrong_to_right: 0, right_to_wrong: 1, wrong_to_wrong: 0 });
  assert.deepEqual(pick(row('S1', 3), ...DIR), { first_answer: 'TRUE', first_answer_right: 1, answer_path: 'TRUE', wrong_to_right: 0, right_to_wrong: 0, wrong_to_wrong: 0 });
  assert.deepEqual(pick(row('S1', 5), ...DIR), { first_answer: 'C', first_answer_right: 0, answer_path: 'C > D', wrong_to_right: 1, right_to_wrong: 0, wrong_to_wrong: 0 });
});

step('typed answers: the path, but no direction (they are recorded a word at a time)', () => {
  assert.deepEqual(pick(row('S1', 4), ...DIR), { first_answer: 'rig', first_answer_right: null, answer_path: 'rig > right words', wrong_to_right: null, right_to_wrong: null, wrong_to_wrong: null });
});

step('a shortened record gives none of the new measures', () => {
  for (const q of [1, 2, 3, 4, 5]) {
    const r = row('S2', q);
    assert.deepEqual(pick(r, ...DIR), { first_answer: '', first_answer_right: null, answer_path: '', wrong_to_right: null, right_to_wrong: null, wrong_to_wrong: null }, 'q' + q);
    assert.equal(r.recording_preview_s, null); assert.equal(r.answered_before_first_play, null); assert.equal(r.paragraph_in_view_at_answer, null);
  }
  assert.equal(row('S2', 1).mark, 1, 'the marks are still there');
});

step('listening: preview before the first play, and an answer given before it', () => {
  assert.deepEqual(pick(row('S1', 5), 'recording_preview_s', 'answered_before_first_play', 'paragraph_in_view_at_answer'), { recording_preview_s: 10, answered_before_first_play: 1, paragraph_in_view_at_answer: null });
  assert.deepEqual(pick(row('S3', 5), 'recording_preview_s', 'answered_before_first_play'), { recording_preview_s: 1, answered_before_first_play: 0 });
  assert.equal(row('S1', 1).recording_preview_s, null, 'not for reading');
  const part = F.parts.find((p) => p.part === '1-0');
  assert.equal(part.preview, 5.5, 'median of 10 and 1 (the shortened record left out)');
});

step('reading: the paragraph at the top of the screen at the first answer', () => {
  assert.deepEqual([1, 2, 3, 4].map((q) => row('S1', q).paragraph_in_view_at_answer), [1, 2, 3, 3]);
  // Not known before the first row of the path, nor after the last row of a full path (150 rows).
  const early = structuredClone(attempts[2]); early.act.dev1.path['0-0'] = [[12, 4]];
  // A full path: row i at second floor(i / 10), paragraph index i % 3; the last row (149) is at 14 s.
  const full = structuredClone(attempts[2]); full.act.dev1.path['0-0'] = Array.from({ length: 150 }, (_, i) => [Math.floor(i / 10), i % 3]);
  const g = (a) => Array.from(compute([a], meta).rows.filter((r) => r.part === '0-0'), (r) => r.paragraph_in_view_at_answer);
  assert.deepEqual(g(early), [null, 5, 5, 5], 'q1 at 10 s, before the first row at 12 s');
  assert.deepEqual(g(full), [2, null, null, null], 'q1 at 10 s: the last row by then is row 109, index 109 % 3 = 1, paragraph 2; q2-4 come after the full path ends');
});

step('each question: first answers right, and first wrong / final right (or the reverse)', () => {
  const it = (q) => F.items.find((x) => x.item === String(q));
  assert.deepEqual(pick(it(1), 'firstRight', 'w2r', 'r2w'), { firstRight: 0.5, w2r: 1, r2w: 0 });
  assert.deepEqual(pick(it(2), 'firstRight', 'w2r', 'r2w'), { firstRight: 1, w2r: 0, r2w: 1 });
  assert.deepEqual(pick(it(4), 'firstRight', 'w2r', 'r2w'), { firstRight: null, w2r: null, r2w: null });
});

step('each student: changes by direction over the choice questions', () => {
  const s = (id) => F.students.find((x) => x.id === id).dirs;
  assert.deepEqual([...s('S1')], [2, 1, 1]);
  assert.equal(s('S2'), null);
  assert.deepEqual([...s('S3')], [0, 0, 0]);
});

step('answers-and-times.csv: the earlier columns first, the new ones after', () => {
  const head = csv(F.rows).replace(/^\ufeff/, '').split('\r\n')[0];
  assert.match(head, /^exam,id,name,cls,ver,status,score,outOf,item,type,type_label,question,correct_answer,part,part_title,section,mark,marks,answer,first_s,/);
  assert.match(head, /,rapid,first_answer,first_answer_right,answer_path,wrong_to_right,right_to_wrong,wrong_to_wrong,recording_preview_s,answered_before_first_play,paragraph_in_view_at_answer$/);
  assert.ok(csv(F.rows).includes(',A > C > B,1,0,1,'), 'a path in the file');
});

console.log(`\nall ${n} steps passed`);
