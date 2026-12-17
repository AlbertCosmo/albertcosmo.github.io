/* Test of the teacher's preview page (preview.html at the site root) in a real browser (Chromium through Playwright):
 * the weekly quizzes (every quiz page on the site, with stand-in quiz records) and the final and mock exams
 * (final-exam.gs on the stand-in services, with test builds of the demo exam and an exam with every question type).
 *   node final/tools/test/preview.mjs [--shots <folder>]
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FINAL, ROOT, KEY_DEMO, KEY_TYPES, tempDir, build, typesSource, makeGas, answerSheet } from './util.mjs';
import { startServers } from './servers.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const argv = process.argv.slice(2);
const SHOTS = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// ---------------------------------------------------------------- the quiz pages, read here as the page reads them
function literal(src, name) {
  const m = new RegExp('(?:var|const|let)\\s+' + name + '\\s*=\\s*([\\[{])').exec(src);
  if (!m) return null;
  const open = m[1], close = open === '{' ? '}' : ']', i = m.index + m[0].length - 1;
  let d = 0, q = null;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (q) { if (c === '\\') k++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === open) d++;
    else if (c === close && --d === 0) return src.slice(i, k + 1);
  }
  return null;
}
function grab(src, name, seen = {}) {
  const text = literal(src, name);
  if (text === null) return null;
  seen[name] = 1;
  const scope = new Proxy({}, {
    has: (t, p) => typeof p === 'string' && /^[A-Z][A-Z0-9_]*$/.test(p) && new RegExp('(?:var|const|let)\\s+' + p + '\\s*=').test(src),
    get: (t, p) => { if (typeof p !== 'string' || seen[p]) return ''; const v = grab(src, p, { ...seen }); return v === null ? '' : v; }
  });
  return new Function('scope', 'with (scope) { return (' + text + '); }')(scope);
}
const QUIZ_FILE = /^(reading|listening)-(quiz|test)-[\w-]+\.html$/;
const quizPages = [];
for (const c of readdirSync(ROOT).filter((d) => /^\d{5}$/.test(d)).sort()) {
  for (const f of readdirSync(join(ROOT, c)).filter((x) => QUIZ_FILE.test(x))) {
    const html = readFileSync(join(ROOT, c, f), 'utf8');
    const src = html.match(/<script>([\s\S]*?)<\/script>/g).join('\n');
    const data = grab(src, 'DATA'), qs = data ? null : grab(src, 'QS');
    const passages = data ? (data.groups ? { 1: data } : data) : { 1: { groups: [{ qs: qs.map((x, i) => ({ ...x, n: i + 1 })) }] } };
    const all = [];
    Object.keys(passages).forEach((p) => passages[p].groups.forEach((g) => g.qs.forEach((x) => all.push({ ...x, p }))));
    quizPages.push({ path: `${c}/${f}`, cls: c, title: html.match(/<title>([^<]*)<\/title>/)[1].trim(), qs: all, npass: Object.keys(passages).length });
  }
}
assert.ok(quizPages.length >= 18, 'quiz pages found: ' + quizPages.length);
const keyOf = (n) => String(n).replace(/[–—]/g, '-');

// A stand-in for the quiz records (89154/exam-reports.gs): one student who did Reading Test 10 (all passages:
// the first 20 right, the rest wrong) and the Week 13 listening quiz "Dead Giveaway" in class 19203.
const T10 = quizPages.find((q) => q.path === '89154/reading-test-10.html');
const DG19 = quizPages.find((q) => q.path === '19203/listening-quiz-13-1.html');
function attemptOf(page, cls, passage, nRight) {
  const answers = {}, results = [];
  let score = 0, outOf = 0;
  page.qs.forEach((x, i) => {
    const right = i < nRight, k = keyOf(x.n);
    const m = x.t === 'multi' && x.pick ? x.pick : 1;
    let a;
    if (x.t === 'gap') a = right ? [].concat(x.acc || x.a)[0] : 'wrongword';
    else if (x.t === 'multi') a = right ? [].concat(x.a).sort() : ['A', 'B'].filter((y) => ![].concat(x.a).includes(y)).concat([].concat(x.a)[0]).slice(0, 2).sort();
    else if (x.t === 'sel') a = right ? x.a : (x.list || []).map((y) => y[0]).find((y) => y !== x.a);
    else if (x.t === 'tf' || x.t === 'tfng' || x.t === 'yng') a = right ? x.a : (x.a === 'FALSE' || x.a === 'NO' ? (x.t === 'yng' ? 'YES' : 'TRUE') : (x.t === 'yng' ? 'NO' : 'FALSE'));
    else a = right ? x.a : (x.a === 'A' ? 'B' : 'A');
    answers[x.n] = a;
    const got = right ? m : (x.t === 'multi' && x.pick ? 1 : 0);
    score += got; outOf += m;
    results.push(x.n + (m > 1 ? ` ${got}/${m}` : got ? ' ✓' : ' ✗'));
  });
  return { cls, test: page.title, passage, score, outOf, auto: false, submitted: Date.UTC(2026, 11, 10, 2, 30), results: results.join(', '), answers };
}
const RECORDS = { S100: [attemptOf(T10, '89154', 'All passages', 20), attemptOf(DG19, '19203', 'All passages', 7)] };

// ---------------------------------------------------------------- the exams
const tmp = tempDir('final-preview');
const exams = join(tmp, 'exams');
const DEMO_SRC = join(FINAL, 'tools', 'demo', 'exam.json');
build(DEMO_SRC, exams, KEY_DEMO);
const TYPES_SRC = typesSource(tmp);
build(TYPES_SRC, exams, KEY_TYPES);
const SHEET = answerSheet(DEMO_SRC), TSHEET = answerSheet(TYPES_SRC);
const answersFor = (sheet, kind) => Object.fromEntries(Object.entries(sheet).map(([k, q]) => [k, q[kind]]));

const PASS = 'a long teacher phrase';
const gas = makeGas(exams);
gas.setup();
gas.setSetting('Exam', 'typetest');
gas.setSetting('Exam key', KEY_TYPES);
gas.setSetting('Teacher passphrase', PASS);
const T = (what, extra = {}) => gas.post({ a: 'teacher', pass: PASS, do: what, ...extra });
const PIN = T('pin', { pin: 'new', op: 'op00000001' }).pin;
const dev = (n) => ('dev' + n + 'xxxxxxxxxxxxxxxxxxxx').slice(0, 20);
function student(id, name, cls, ans, submit) {
  const s = gas.post({ a: 'start', id, pin: PIN, d: dev(id), name, cls });
  const b = gas.post({ a: 'begin', id, pin: PIN, d: dev(id), tok: s.tok, name, cls });
  assert.equal(b.state, 'exam', JSON.stringify(b));
  const a = ans(b.ver);
  gas.post({ a: 'sync', id, d: dev(id), tok: b.tok, seq: 1, ans: a });
  if (submit) gas.post({ a: 'submit', id, d: dev(id), tok: b.tok, seq: 2, ans: a, why: 'by the student' });
  return b.ver;
}
// The earlier exam ("types", every question type): two students, then the Settings move on to "demo".
const tv1 = student('510000001', 'Tia Right', '44201', (v) => answersFor(TSHEET[v], 'right'), true);
student('510000002', 'Tom Wrong', '44201', (v) => answersFor(TSHEET[v], 'wrong'), true);
gas.setSetting('Exam', 'demo');
gas.setSetting('Exam key', KEY_DEMO);
T('check', { op: 'op00000002' });
// The exam now: all right, all wrong, half done (in progress), and one reset and started again.
const v1 = student('410000001', 'Amy Right', '84202', (v) => answersFor(SHEET[v], 'right'), true);
student('410000002', 'Ben Wrong', '84202', (v) => answersFor(SHEET[v], 'wrong'), true);
const v3 = student('410000003', 'Cara Half', '19203', (v) => Object.fromEntries(Object.entries(SHEET[v]).slice(0, 5).map(([k, q]) => [k, q.right])), false);
student('410000004', 'Dan Reset', '19203', (v) => answersFor(SHEET[v], 'right'), true);
T('reset', { id: '410000004', op: 'op00000003' });
student('410000004', 'Dan Reset', '19203', () => ({}), false);
const NQ = Object.keys(SHEET.A).length;            // 20 questions in each version of the demo

// ---------------------------------------------------------------- the browser
const srv = await startServers({ root: ROOT, examsDir: exams, gas });
const browser = await chromium.launch();
const errors = [];
let n = 0;
async function step(name, fn) {
  const t0 = Date.now();
  await fn();
  console.log(`ok ${++n} - ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: false }); }
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
let oldReceiver = false;
await ctx.route('https://api.github.com/**', (r) => r.abort());
await ctx.route('https://script.google.com/**', (r) => {
  const u = new URL(r.request().url());
  const h = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
  if (oldReceiver) return r.fulfill({ status: 200, headers: h, body: 'Exam mode reports: the receiver is running.' });
  const id = u.searchParams.get('id'), tests = (u.searchParams.get('tests') || '').split('|');
  const list = (RECORDS[id] || []).filter((a) => tests.includes(a.test));
  r.fulfill({ status: 200, headers: h, body: JSON.stringify({ ok: true, attempts: list }) });
});
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FAILED|api\.github\.com/.test(m.text())) errors.push('console: ' + m.text()); });
const URL0 = `${srv.siteUrl}/preview.html`;

try {
  await step('every quiz page opens with its questions, answers and explanations', async () => {
    await page.goto(URL0);
    await page.waitForSelector('#qlist button');
    assert.equal(await page.locator('#qlist button').count(), quizPages.length);
    for (const q of quizPages) {
      await page.click(`#qlist button[data-src="${q.path}"]`);
      await page.waitForSelector('#qout .paper');
      const got = await page.locator('#qout .q').count();
      assert.equal(got, q.qs.length, q.path);
      assert.equal(await page.locator('#qout .q .line .ok, #qout .q li.ok').count() >= q.qs.length, true, q.path + ': a correct answer for each question');
      assert.equal(await page.locator('#qout .q .ex').count(), q.qs.filter((x) => x.ex).length, q.path + ': explanations');
      assert.equal(await page.locator('#qout h2').textContent(), q.title);
      if (/listening/.test(q.path)) assert.equal(await page.locator('#qout audio').count(), 1, q.path + ': audio');
      else assert.equal(await page.locator('#qout details.more summary', { hasText: 'Show the passage' }).count(), q.npass, q.path + ': passages');
      assert.equal(await page.locator('#qout .q .line', { hasText: 'Student' }).count(), 0, 'no student lines on the answer key');
    }
    await page.click('#qlist button[data-src="89154/reading-test-10.html"]');
    await page.waitForSelector('#qout .paper');
    await shot(page, 'p1-quiz-key');
  });

  await step('a student\'s quizzes: the table, and each attempt marked as recorded', async () => {
    await page.fill('#qid', ' s100 ');
    await page.click('#qall');
    await page.waitForSelector('#qout table.sumtab');
    assert.equal(await page.locator('#qout table.sumtab tbody tr').count(), 2);
    const t10 = RECORDS.S100[0];
    await page.locator('#qout table.sumtab tbody tr', { hasText: 'Reading Test 10' }).click();
    await page.waitForSelector('#qout details.att[open] .paper');
    const box = page.locator('#qout details.att[open]');
    assert.equal(await box.locator('.q').count(), T10.qs.length, 'all three passages');
    assert.match(await box.locator('.score').textContent(), new RegExp(`${t10.score} / ${t10.outOf}`));
    assert.equal(await box.locator('.mk.ok').count(), 20);
    assert.equal(await box.locator('.mk.bad').count(), T10.qs.length - 20);
    assert.match(await box.locator('.q').last().textContent(), /1 \/ 2 marks/);
    await box.locator('.q').nth(19).scrollIntoViewIfNeeded();
    await shot(page, 'p2b-quiz-student-qs');
    assert.equal(await box.locator('.q .line', { hasText: 'Student' }).count() > 0, true);
    await shot(page, 'p2-quiz-student');
    // The same title exists in 19203 and in 44201: the attempt's class decides which page is shown.
    await page.locator('#qout table.sumtab tbody tr', { hasText: 'Dead Giveaway' }).click();
    const box2 = page.locator('#qout details.att[open]', { hasText: 'Dead Giveaway' });
    await box2.locator('.paper').waitFor();
    assert.equal(await box2.locator('a', { hasText: 'open the quiz page' }).getAttribute('href'), '19203/listening-quiz-13-1.html');
    assert.equal(await box2.locator('.mk.ok').count(), 7);
  });

  await step('a quiz opened with a student number shows that student\'s attempt, or says there is none', async () => {
    await page.click('#qlist button[data-src="89154/reading-test-10.html"]');
    await page.waitForSelector('#qout .paper .score');
    assert.equal(await page.locator('#qout .mk.ok').count(), 20);
    await page.click('#qlist button[data-src="84202/reading-quiz-15.html"]');
    await page.waitForSelector('#qout .note');
    assert.match(await page.textContent('#qout .note'), /No submitted attempt/);
    assert.equal(await page.locator('#qout .q').count(), 10);
    // The quiz records script not updated yet: a clear message, and the answer key still opens.
    oldReceiver = true;
    await page.click('#qall');
    await page.waitForSelector('#qout .alert');
    assert.match(await page.textContent('#qout .alert'), /older version/);
    await page.click('#qlist button[data-src="84202/reading-quiz-14.html"]');
    await page.waitForSelector('#qout .paper');
    assert.match(await page.textContent('#qout .alert'), /older version/);
    assert.equal(await page.locator('#qout .q').count(), 10);
    oldReceiver = false;
    await page.click('#qclear');
  });

  await step('exams: sign in; every student of the exam in Settings, with the reset row', async () => {
    await page.click('.tabs button[data-tab="exams"]');
    await page.fill('#epass', 'wrong passphrase!');
    await page.click('#eform button[type=submit]');
    await page.waitForSelector('#eerr:not([hidden])');
    assert.match(await page.textContent('#eerr'), /not right/);
    await page.fill('#epass', PASS);
    await page.click('#eform button[type=submit]');
    await page.waitForSelector('#eout table tbody tr.pick');
    assert.equal(await page.locator('#eout table tbody tr').count(), 5);
    assert.match(await page.textContent('#eout'), /2 submitted · average 10 \/ 20 · lowest 0, highest 20/);
    assert.match(await page.textContent('#eout'), /reset \d/);
    const opts = await page.locator('#esel option').allTextContents();
    assert.deepEqual(opts.map((o) => o.split(' ')[0]), ['demo', 'typetest']);
    await page.fill('#eout .fq', 'cara');
    assert.equal(await page.locator('#eout table tbody tr').count(), 1);
    await page.fill('#eout .fq', '');
    await shot(page, 'p3-exam-students');
  });

  await step('exams: one student\'s paper, marked; a half-done attempt is marked on the page', async () => {
    await page.locator('#eout tr.pick', { hasText: 'Amy Right' }).click();
    await page.waitForSelector('#eout .paper .q');
    assert.equal(await page.locator('#eout .q').count(), NQ);
    assert.equal(await page.locator('#eout .mk.ok').count(), NQ);
    assert.match(await page.textContent('#eout .info'), new RegExp(`demo, version ${v1}`));
    assert.match(await page.textContent('#eout .info'), /20 \/ 20/);
    await shot(page, 'p4-exam-student');
    await page.click('#eout button:has-text("All students")');
    await page.locator('#eout tr.pick', { hasText: 'Ben Wrong' }).click();
    await page.waitForSelector('#eout .paper .q');
    assert.equal(await page.locator('#eout .mk.bad').count(), NQ);
    await page.locator('#eout .q').nth(5).scrollIntoViewIfNeeded();
    await shot(page, 'p4b-exam-student-wrong');
    await page.click('#eout button:has-text("All students")');
    await page.locator('#eout tr.pick', { hasText: 'Cara Half' }).click();
    await page.waitForSelector('#eout .paper .q');
    assert.match(await page.textContent('#eout .info'), /not submitted yet/);
    // The first five answered right, the rest not answered.
    const right5 = Object.values(SHEET[v3]).slice(0, 5).reduce((t, q) => t + 1, 0);
    assert.equal(await page.locator('#eout .mk.ok').count(), right5);
    assert.equal(await page.locator('#eout .q .line .na', { hasText: 'no answer' }).count() +
                 await page.locator('#eout .q .line', { hasText: 'Student’s answer: no answer' }).count() >= 1, true);
    await page.click('#eout button:has-text("All students")');
  });

  await step('exams: the paper of each version with its answers; a recording opens', async () => {
    await page.click('#eviews button[data-v="paper"]');
    await page.waitForSelector('#eout .paper .q');
    for (const v of ['A', 'B', 'C', 'D']) {
      await page.click(`#eout .chips button:has-text("${v}")`);
      await page.waitForSelector(`#eout .paper h2:has-text("version ${v}")`);
      assert.equal(await page.locator('#eout .q').count(), Object.keys(SHEET[v]).length, 'version ' + v);
      assert.equal(await page.locator('#eout .q .line', { hasText: 'Student' }).count(), 0);
    }
    await page.click('#eout .aud button');
    await page.waitForSelector('#eout .aud audio');
    assert.match(await page.locator('#eout .aud audio').getAttribute('src'), /^blob:/);
    await shot(page, 'p5-exam-paper');
  });

  await step('exams: an earlier exam: its students; its paper opens with its key, typed or kept by the server', async () => {
    // The server kept the key of the earlier exam (row "Exam key typetest") while it was in Settings. Without that row:
    const sh = gas.sheet('Settings'), at = sh.rows.findIndex((r) => r && String(r[0]).toLowerCase() === 'exam key typetest');
    assert.ok(at > 0 && sh.rows[at][1] === KEY_TYPES, 'the server kept the key of typetest');
    const kept = sh.rows.splice(at, 1)[0];
    gas.cache.delete('settings');
    await page.click('#eviews button[data-v="students"]');
    await page.selectOption('#esel', 'typetest');
    await page.waitForSelector('#eout tr.pick:has-text("Tia Right")');
    assert.equal(await page.locator('#eout table tbody tr').count(), 2);
    await page.locator('#eout tr.pick', { hasText: 'Tia Right' }).click();
    // No key on the server for this exam: the recorded answers and marks, and a box for the key.
    await page.waitForSelector('#eout form .k');
    const nT = Object.keys(TSHEET[tv1]).length;
    assert.equal(await page.locator('#eout table tbody tr').count(), nT);
    await page.fill('#eout form .k', KEY_DEMO);
    await page.click('#eout form button[type=submit]');
    await page.waitForSelector('#eout form .err:not([hidden])');
    assert.match(await page.textContent('#eout form .err'), /does not belong/);
    await page.fill('#eout form .k', KEY_TYPES);
    await page.click('#eout form button[type=submit]');
    await page.waitForSelector('#eout .paper .q');
    assert.equal(await page.locator('#eout .q').count(), nT);
    assert.equal(await page.locator('#eout .mk.bad').count(), 0, 'every type marked right');
    await shot(page, 'p6-types-student');
    await page.click('#eviews button[data-v="paper"]');
    await page.waitForSelector('#eout .paper .q');
    assert.equal(await page.locator('#eout .q').count(), nT);
    // With the row back, a new sign-in opens the earlier exam's papers without typing its key.
    sh.rows.push(kept);
    gas.cache.delete('settings');
    await page.click('#eout2');
    await page.fill('#epass', PASS);
    await page.click('#eform button[type=submit]');
    await page.waitForSelector('#emain:not([hidden])');
    await page.selectOption('#esel', 'typetest');
    await page.locator('#eout tr.pick', { hasText: 'Tia Right' }).click();
    await page.waitForSelector('#eout .paper .q');
    assert.equal(await page.locator('#eout form .k').count(), 0, 'no key asked');
    assert.equal(await page.locator('#eout .q').count(), nT);
  });

  await step('a short passphrase is refused for answers; the Exam key alone opens the paper', async () => {
    gas.setSetting('Teacher passphrase', 'shortpass');
    await page.click('#eout2');
    await page.fill('#epass', 'shortpass');
    await page.click('#eform button[type=submit]');
    await page.waitForSelector('#eerr:not([hidden])');
    assert.match(await page.textContent('#eerr'), /at least 12 characters/);
    await page.fill('#kexam', 'demo');
    await page.fill('#kkey', KEY_TYPES);
    await page.click('#kform button[type=submit]');
    await page.waitForSelector('#kerr:not([hidden])');
    assert.match(await page.textContent('#kerr'), /does not belong/);
    await page.fill('#kkey', KEY_DEMO);
    await page.click('#kform button[type=submit]');
    await page.waitForSelector('#eout .paper .q');
    assert.equal(await page.locator('#eviews button[data-v="students"]').isHidden(), true);
    assert.equal(await page.locator('#eout .q').count(), NQ);
    gas.setSetting('Teacher passphrase', PASS);
  });

  await step('the sign-in of the exam control page carries over (same tab)', async () => {
    await page.click('#eout2');
    await page.goto(`${srv.siteUrl}/teacher.html`);
    await page.fill('#pass', PASS);
    await page.click('#lf button[type=submit]');
    await page.waitForSelector('#main:not([hidden])');
    await page.click('#sub a:has-text("preview")');
    await page.waitForURL(/preview\.html/);
    await page.click('.tabs button[data-tab="exams"]');
    await page.waitForSelector('#eout tr.pick');
  });

  assert.deepEqual(errors, []);
  console.log('all preview tests passed');
} finally {
  await browser.close();
  await srv.close();
}
