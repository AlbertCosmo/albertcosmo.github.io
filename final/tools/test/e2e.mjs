/* End-to-end test of the final exam in a real browser (Chromium through Playwright), against final-exam.gs
 * running on the stand-in services (gas-mock.mjs).
 *   node final/tools/test/e2e.mjs [--shots <folder>]
 * Needs Playwright with Chromium (require('playwright') must work).
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { FINAL, ROOT, KEY_DEMO, KEY_TYPES, KEY_SEQ, tempDir, build, typesSource, seqSource, makeGas, answerSheet, score } from './util.mjs';
import { startServers } from './servers.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const argv = process.argv.slice(2);
const SHOTS = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const tmp = tempDir('final-e2e');
const exams = join(tmp, 'exams');
const DEMO_SRC = join(FINAL, 'tools', 'demo', 'exam.json');
build(DEMO_SRC, exams, KEY_DEMO);
const TYPES_SRC = typesSource(tmp);
build(TYPES_SRC, exams, KEY_TYPES);
const SEQ_SRC = seqSource(tmp);
build(SEQ_SRC, exams, KEY_SEQ);
const SHEET = answerSheet(DEMO_SRC), TSHEET = answerSheet(TYPES_SRC), QSEQ = answerSheet(SEQ_SRC).A;

const PASS = 'a long teacher phrase';
const gas = makeGas(exams);
gas.setup();
gas.setSetting('Exam key', KEY_DEMO);
gas.setSetting('Teacher passphrase', PASS);
gas.setRoster([['84202', '410000001', 'Amy Chen'], ['84202', '410000002', 'Ben Lin'], ['89154', '410000003', 'Cara Wu']]);

const srv = await startServers({ root: ROOT, examsDir: exams, gas, syncMs: 2500 });
const browser = await chromium.launch();
const errors = [];
let n = 0;
async function step(name, fn) {
  const t0 = Date.now();
  await fn();
  console.log(`ok ${++n} - ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: join(SHOTS, name + '.png') }); }
async function newPage(label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  // While the test breaks POST on purpose, the browser reports the refused answers: expected.
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text()) && !(srv.opts.postBroken && /CORS|ERR_FAILED/.test(m.text()))) errors.push(`${label} console: ${m.text()}`); });
  page.on('dialog', (d) => d.accept());
  return page;
}
const row = (id) => gas.sheet('Attempts').records().filter((r) => String(r['Student no.']) === id && String(r.Exam).indexOf('(reset') < 0).pop();
const h2 = (page) => page.locator('#card h2');

// The steps before the exam.
async function enter(page, id, pin, { cls = '', name = '', wrongPin = false } = {}) {
  await page.goto(`${srv.siteUrl}/final/${cls ? '?c=' + cls : ''}`);
  await page.fill('#g-id', id);
  await page.click('#f button[type=submit]');
  if (name) {
    await page.waitForSelector('#g-name', { state: 'visible' });
    await page.fill('#g-name', name);
    await page.click('#f button[type=submit]');
  }
  await page.click('#hs-play');
  await page.waitForSelector('#hs-ok:not([disabled])', { timeout: 10000 });
  await page.click('#hs-ok');
  await page.waitForSelector('#g-pin');
  if (wrongPin) {
    await page.fill('#g-pin', String((Number(pin) + 1) % 1000000).padStart(6, '0'));
    await page.click('#f button[type=submit]');
    await page.waitForSelector('#card .err:not([hidden])');
    assert.match(await page.textContent('#card .err'), /not right/);
  }
  await page.fill('#g-pin', pin);
  await page.click('#f button[type=submit]');
}

// Answer questions on the page: keys -> 'right' or 'wrong'. Returns what was given.
async function answer(page, sheet, which) {
  const given = {};
  for (const [k, kind] of Object.entries(which)) {
    const q = sheet[k], v = q[kind];
    const box = page.locator(`.q[data-k="${k}"]`);
    if (q.t === 'gap') await box.locator('input').fill(v);
    else if (q.t === 'sel' || q.t === 'box') await box.locator('select').selectOption(v);
    else for (const x of [].concat(v)) await box.locator(`.opt[data-k="${x}"]`).click();
    given[k] = v;
  }
  return given;
}
async function tabCounts(page) { return page.$$eval('.xtab .cnt', (els) => els.map((e) => e.textContent)); }
// The line under the clock is redrawn 4 times a second: wait for one redraw, so that it shows the latest answers.
async function waitSaved(page) { await page.waitForTimeout(400); await page.waitForFunction(() => document.querySelector('#xsave').textContent === 'All answers saved', null, { timeout: 15000 }); }
async function veil(page, re, timeout = 15000) {
  await page.waitForFunction((src) => { const v = document.querySelector('.veil h2'); return v && new RegExp(src).test(v.textContent); }, re.source, { timeout });
}
async function teacherRow(tp, id, re, timeout = 15000) {
  await tp.waitForFunction(([i, src]) => { const r = document.querySelector(`tr[data-key="r|${i}"]`); return r && new RegExp(src).test(r.textContent); }, [id, re.source], { timeout });
}
const teacherBtn = (tp, id, a) => tp.locator(`tr[data-key="r|${id}"] button[data-a="${a}"]`);

let PIN = '', tp;
try {
  await step('teacher page: passphrase, new PIN', async () => {
    tp = await newPage('teacher');
    await tp.goto(`${srv.siteUrl}/teacher.html`);
    await tp.fill('#pass', 'wrong');
    await tp.click('#lf button');
    await tp.waitForSelector('#lerr:not([hidden])');
    await tp.fill('#pass', PASS);
    await tp.click('#lf button');
    await tp.waitForSelector('#main:not([hidden])');
    assert.match(await tp.textContent('#pin'), /Closed/);
    assert.match(await tp.textContent('#facts'), /Exam key OK/);
    await tp.click('#newpin');
    await tp.waitForFunction(() => /^\d{6}$/.test(document.querySelector('#pin').textContent));
    PIN = await tp.textContent('#pin');
    await shot(tp, '01-teacher-empty');
  });

  const amy1 = await newPage('amy-pc1');
  let ver1 = '', given1 = {};
  await step('student: number, headset, wrong PIN then right PIN, details, start', async () => {
    await amy1.goto(`${srv.siteUrl}/final/?c=84202`);
    await shot(amy1, '02-student-number');
    await amy1.fill('#g-id', '41000009');
    await amy1.click('#f button[type=submit]');
    await amy1.waitForSelector('#card .err:not([hidden])');
    assert.match(await amy1.textContent('#card .err'), /not on the list/);
    await enter(amy1, ' 410000001 ', PIN, { cls: '84202', wrongPin: true });
    await amy1.waitForSelector('#c-go');
    assert.match(await amy1.textContent('#card'), /Amy Chen/);
    assert.match(await amy1.textContent('#card'), /30 minutes, in 2 sections \(Reading, Listening\)/);
    // The data notice: the exam cannot start before the box is ticked.
    assert.match(await amy1.textContent('#card label.agree'), /recorded and may be studied for educational and academic purposes\./);
    assert.match(await amy1.textContent('#card .rules'), /activity in the exam is recorded.*may study this data later/);
    assert.equal(await amy1.isDisabled('#c-go'), true);
    await amy1.check('#c-ok');
    assert.equal(await amy1.isDisabled('#c-go'), false);
    await shot(amy1, '03-student-confirm');
    await amy1.click('#c-go');
    await amy1.waitForSelector('#exam:not([hidden])');
    assert.deepEqual(await tabCounts(amy1), ['0/10', '0/10']);
    ver1 = row('410000001').Version;
    assert.match(ver1, /^[ABCD]$/);
    assert.ok((await amy1.textContent('.xsec[data-i="0"] article.text')).length > 500, 'the reading text is there');
  });

  await step('answer the reading, go to the listening; the recording loads', async () => {
    const which = {};
    for (let i = 1; i <= 10; i++) which[i] = i === 1 ? 'wrong' : 'right';
    Object.assign(given1, await answer(amy1, SHEET[ver1], which));
    assert.deepEqual(await tabCounts(amy1), ['10/10', '0/10']);
    // Highlight two phrases of the passage, then remove the second by clicking it (for the activity record).
    for (const [para, from, len] of [[0, 0, 12], [1, 4, 10]]) {
      await amy1.evaluate(([i, a, n]) => {
        const ps = [...document.querySelectorAll('.xsec[data-i="0"] article.text p')].filter((p) => p.textContent.trim().length > 40);
        const w = document.createTreeWalker(ps[i], NodeFilter.SHOW_TEXT); let t = w.nextNode(); while (t && t.data.trim().length < a + n) t = w.nextNode();
        const r = document.createRange(); r.setStart(t, a); r.setEnd(t, a + n);
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      }, [para, from, len]);
      await amy1.click('.xsec[data-i="0"] .hlb');
    }
    assert.equal(await amy1.locator('.xsec[data-i="0"] mark.hl').count() >= 2, true);
    const second = await amy1.locator('.xsec[data-i="0"] mark.hl').last().textContent();
    await amy1.locator('.xsec[data-i="0"] mark.hl').last().click();
    assert.equal(await amy1.locator('.xsec[data-i="0"] mark.hl').filter({ hasText: second }).count(), 0);
    // From the start of the passage to the end and back (the scroll path of the activity record: a row each second).
    await amy1.$eval('.xsec[data-i="0"] article.text p', (p) => p.scrollIntoView({ block: 'start' }));
    await amy1.waitForTimeout(1600);
    await amy1.$eval('.xsec[data-i="0"] article.text p:last-of-type', (p) => p.scrollIntoView({ block: 'end' }));
    await amy1.waitForTimeout(1600);
    await amy1.$eval('.xsec[data-i="0"] article.text p', (p) => p.scrollIntoView({ block: 'start' }));
    await amy1.waitForTimeout(2600);
    await shot(amy1, '04-reading');
    await amy1.click('.xsec[data-i="0"] .secnav .btn:not(.alt)');
    await amy1.waitForSelector('.xsec[data-i="1"]:not([hidden])');
    await amy1.waitForSelector('.xsec[data-i="1"] audio:not([hidden])', { timeout: 20000 });
    const media = await amy1.$eval('.xsec[data-i="1"] audio', (a) => new Promise((res) => {
      const done = () => res({ src: a.src.slice(0, 5), dur: a.duration, err: a.error && a.error.code });
      if (a.readyState >= 1) done(); else { a.addEventListener('loadedmetadata', done); a.addEventListener('error', done); setTimeout(done, 8000); }
    }));
    assert.equal(media.src, 'blob:');
    assert.ok(media.dur > 30, 'the decrypted recording plays: ' + JSON.stringify(media));
    // Listen: play, answer question 11 while it plays, go back to the start and hear it again, pause (activity record).
    const au = (fn) => amy1.$eval('.xsec[data-i="1"] audio', fn);
    await au((a) => a.play().catch(() => {}));
    await amy1.waitForTimeout(2500);
    Object.assign(given1, await answer(amy1, SHEET[ver1], { 11: 'right' }));
    await au((a) => { a.currentTime = 0; });
    await amy1.waitForTimeout(1500);
    // Jump ahead to 20 s while it plays, pause, go back to 15 s, and play again.
    await au((a) => { a.currentTime = 20; });
    await amy1.waitForTimeout(1200);
    await au((a) => a.pause());
    await au((a) => { a.currentTime = 15; });
    await amy1.waitForTimeout(400);
    await au((a) => a.play().catch(() => {}));
    await amy1.waitForTimeout(1500);
    await au((a) => a.pause());
    Object.assign(given1, await answer(amy1, SHEET[ver1], { 12: 'right', 13: 'right', 14: 'right', 15: 'right' }));   // 11: above
    await waitSaved(amy1);
    assert.equal(row('410000001').Answered, 15);
    await shot(amy1, '05-listening');
  });

  await step('teacher pauses: the clock stops and the page says the answers are saved', async () => {
    await teacherRow(tp, '410000001', /In progress/);
    await teacherBtn(tp, '410000001', 'pause').click();
    await teacherRow(tp, '410000001', /Paused/);
    await veil(amy1, /paused your exam/);
    await amy1.waitForFunction(() => /answers are saved/.test(document.querySelector('.veil .vstat').textContent), null, { timeout: 10000 });
    const c1 = await amy1.textContent('#xclock');
    await amy1.waitForTimeout(1500);
    assert.equal(await amy1.textContent('#xclock'), c1);
    await teacherRow(tp, '410000001', /answers saved/, 20000);
    await shot(amy1, '06-paused');
    await shot(tp, '07-teacher-paused');
  });

  const amy2 = await newPage('amy-pc2');
  await step('another computer: the exam moves there with the answers, still paused', async () => {
    await enter(amy2, '410000001', PIN, { cls: '84202' });
    await amy2.waitForFunction(() => /Welcome back/.test(document.querySelector('#card h2').textContent));
    assert.match(await amy2.textContent('#card'), /moved to this computer/);
    assert.match(await amy2.textContent('#card'), /paused/);
    await amy2.click('#card .btn');
    await amy2.waitForSelector('#exam:not([hidden])');
    await veil(amy2, /paused your exam/);
    assert.deepEqual(await tabCounts(amy2), ['10/10', '5/10']);
    for (const [k, v] of Object.entries(given1)) {
      const q = SHEET[ver1][k], box = amy2.locator(`.q[data-k="${k}"]`);
      if (q.t === 'gap') assert.equal(await box.locator('input').inputValue(), v);
      else if (q.t === 'sel' || q.t === 'box') assert.equal(await box.locator('select').inputValue(), v);
      else assert.deepEqual(await box.locator('.opt.sel').evaluateAll((b) => b.map((x) => x.dataset.k)), [].concat(v));
    }
    await amy1.waitForFunction(() => /exam has moved/.test(document.querySelector('#card h2').textContent), null, { timeout: 15000 });
    await teacherRow(tp, '410000001', /Paused/);
    assert.equal(row('410000001').Computers, 2);
  });

  await step('teacher resumes; the student finishes and submits on the new computer; the score is shown', async () => {
    await teacherBtn(tp, '410000001', 'resume').click();
    await veil(amy2, /restarted/);
    await amy2.click('.veil .btn');
    await amy2.click('.xtab[data-i="1"]');
    Object.assign(given1, await answer(amy2, SHEET[ver1], { 16: 'right', 17: 'right', 18: 'right', 19: 'right', 20: 'wrong' }));
    const c1 = await amy2.textContent('#xclock');
    await amy2.waitForTimeout(1300);
    assert.notEqual(await amy2.textContent('#xclock'), c1, 'the clock runs again');
    await amy2.click('.xsec[data-i="1"] .secnav .btn:not(.alt)');
    await veil(amy2, /Submit your exam/);
    assert.match(await amy2.textContent('.veil'), /Reading: 10 of 10 answered.*Listening: 10 of 10 answered/);
    await amy2.click('#v-yes');
    await amy2.waitForSelector('#card.done', { timeout: 15000 });
    const expect = score(SHEET[ver1], given1);
    assert.equal(expect, 18);
    assert.match(await amy2.textContent('#card .score'), new RegExp(`Your score: ${expect} / 20`));
    assert.match(await amy2.textContent('#card .secs'), /Reading 9 \/ 10.*Listening 9 \/ 10/);
    await shot(amy2, '08-done');
    const r = row('410000001');
    assert.equal(r.Status, 'submitted');
    assert.equal(r.Score, 18);
    assert.match(r.Events, /started, version [A-D]; agreed to the data notice.*paused by the teacher.*moved to computer 2.*resumed by the teacher.*submitted \(by the student\)/);
    // The activity record: one for each computer, with the answers, the highlights and the time on the paragraphs.
    const acts = JSON.parse(r.Activity), recs = Object.values(acts);
    assert.equal(recs.length, 2, 'a record from each computer');
    const one = recs.find((x) => x.ev.some((e) => e[1] === 'h')), two = recs.find((x) => x !== one);
    assert.ok(one && two, 'the first computer has the highlights');
    assert.ok(one.agreed > 0, 'the time the box was ticked');
    assert.equal(one.ev.filter((e) => e[1] === 'h').length, 2);
    assert.equal(one.ev.filter((e) => e[1] === 'u').length, 1);
    assert.ok(one.q['1'][1] != null && one.q['1'][5] === 1, 'question 1 answered first: ' + JSON.stringify(one.q['1']));
    assert.equal(one.q['1'][0], '0-0');
    assert.ok(one.para['0-0'].reduce((s, x) => s + x, 0) > 0, 'time on the paragraphs');
    const path = one.path['0-0'].map((x) => x[1]);
    const down = path.lastIndexOf(0, path.findIndex((x) => x > 0));
    assert.ok(down > -1 && path.slice(down + 1).some((x) => x > 0) && path[path.length - 1] === 0, 'down the passage and back up: ' + JSON.stringify(path));
    assert.ok(one.sec['0'] > 0 && one.pf['0-0'] != null && one.pf['1-0'] != null);
    assert.ok(one.ev.some((e) => e[1] === 'n' && e[2] === 1), 'the listening tab was shown');
    assert.ok(['16', '17', '18', '19', '20'].every((k) => two.q[k] && two.q[k][1] != null), 'the second computer: questions 16 to 20');
    // The recording: the first 5 seconds heard twice (about 4 s in all), its length, and question 11 answered while it played.
    assert.ok((one.seg['1-0'] || [])[0] >= 3, 'seconds heard of the first segment: ' + JSON.stringify(one.seg));
    assert.ok(one.alen['1-0'] > 30);
    const a11 = one.ev.find((e) => e[1] === 'a' && e[2] === '11');
    assert.ok(a11 && a11[5] >= 2 && a11[6] === 1, 'question 11 answered at about 2-3 s, playing: ' + JSON.stringify(a11));
    const ks = one.ev.filter((e) => e[1] === 'k' && e[2] === '1-0'), at = (k) => one.ev.indexOf(k);
    assert.equal(ks.length, 3, 'three seeks: ' + JSON.stringify(ks));
    assert.ok(ks[0][3] >= 2 && ks[0][4] === 0, 'the seek back to the start, from where it was: ' + JSON.stringify(ks[0]));
    assert.ok(ks[1][3] >= 1 && ks[1][3] <= 3 && ks[1][4] === 20, 'the jump ahead, from about 1-2 s to 20 s: ' + JSON.stringify(ks[1]));
    assert.ok(ks[2][3] >= 21 && ks[2][3] <= 22 && ks[2][4] === 15, 'back from about 21 s to 15 s: ' + JSON.stringify(ks[2]));
    const px = one.ev.filter((e) => 'px'.includes(e[1]) && e[2] === '1-0' && at(e) > at(ks[1]));
    assert.ok(px.length === 3 && px[0][1] === 'x' && px[0][3] >= 21 && px[1][1] === 'p' && px[1][3] === 15 && px[2][1] === 'x',
      'pause at about 21 s, play at 15 s, pause: ' + JSON.stringify(px));
    assert.ok(at(px[0]) < at(ks[2]) && at(ks[2]) < at(px[1]), 'in the order they happened');
    assert.ok(one.seg['1-0'][3] >= 0.8 && one.seg['1-0'][4] >= 0.5, '15-20 s and 20-25 s heard: ' + JSON.stringify(one.seg));
    assert.equal(one.aud['1-0'][3], 3, 'three seeks counted');
    assert.ok(one.ev.some((e) => e[1] === 'a' && e[2] === '1' && e[5] === null), 'a reading question has no recording position');
    assert.ok(two.env && two.env.vp === '1280x860');
    await teacherRow(tp, '410000001', /Submitted.*18 \/ 20/);
  });

  const ben = await newPage('ben');
  await step('reload during the exam: back without the PIN, unsaved answers kept, recorded as leaving', async () => {
    await enter(ben, '410000002', PIN, { cls: '84202' });
    await ben.check('#c-ok');
    await ben.click('#c-go');
    await ben.waitForSelector('#exam:not([hidden])');
    const v = row('410000002').Version;
    await answer(ben, SHEET[v], { 2: 'right' });
    await ben.reload();
    await ben.waitForFunction(() => document.querySelector('#card h2').textContent === 'Your exam');
    assert.match(await ben.textContent('#card'), /reloaded/);
    await ben.click('#card .btn');
    await ben.waitForSelector('#exam:not([hidden])');
    assert.deepEqual(await tabCounts(ben), ['1/10', '0/10']);
    await waitSaved(ben);
    assert.equal(row('410000002').Departures, 1);
  });

  await step('leaving the page twice more submits the exam automatically', async () => {
    const away = async () => {
      await ben.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
      await ben.waitForTimeout(200);
      await ben.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    };
    await away();
    await veil(ben, /left the exam page/);
    assert.match(await ben.textContent('.veil'), /\(2 of 3\).*once more/);
    await shot(ben, '09-left-page');
    await ben.click('.veil .btn');
    await away();
    await ben.waitForSelector('#card.done', { timeout: 15000 });
    const r = row('410000002');
    assert.equal(r.Status, 'submitted');
    assert.equal(r.Departures, 3);
    assert.match(r.Events, /submitted \(left the page 3 times\)/);
    assert.match(r['Departure log'], /reloaded the page.*switched tab or app.*switched tab or app/);
  });

  const cara = await newPage('cara');
  await step('time up: the page submits by itself when the clock reaches zero', async () => {
    await enter(cara, '410000003', PIN, { cls: '89154' });
    await cara.check('#c-ok');
    await cara.click('#c-go');
    await cara.waitForSelector('#exam:not([hidden])');
    const v = row('410000003').Version;
    await answer(cara, SHEET[v], { 1: 'right', 2: 'right' });
    await waitSaved(cara);
    gas.advance(30 * 60000 - 12000);           // the server's clock jumps to 12 seconds before the end
    await cara.waitForFunction(() => /^0:/.test(document.querySelector('#xclock').textContent), null, { timeout: 10000 });
    await cara.waitForSelector('#card.done', { timeout: 30000 });
    assert.match(await cara.textContent('#card .score'), /2 \/ 20/);
    assert.match(row('410000003').Events, /submitted \(time up\)/);
  });

  await step('no roster, typed name, every question type, and the GET fallback when POST answers cannot be read', async () => {
    gas.setSetting('Exam', 'typetest');
    gas.setSetting('Exam key', KEY_TYPES);
    gas.setRoster([]);
    srv.opts.postBroken = true;
    const gets = srv.opts.log.length;
    const tess = await newPage('tess');
    await enter(tess, 't100', PIN, { name: 'Tess Type' });
    await tess.waitForSelector('#c-go');
    assert.match(await tess.textContent('#card'), /Tess Type/);
    await tess.check('#c-ok');
    await tess.click('#c-go');
    await tess.waitForSelector('#exam:not([hidden])');
    const v = row('T100').Version;
    // Choose TWO: a third letter is not taken.
    await tess.click('.q[data-k="6-7"] .opt[data-k="A"]');
    await tess.click('.q[data-k="6-7"] .opt[data-k="C"]');
    await tess.click('.q[data-k="6-7"] .opt[data-k="E"]');
    assert.deepEqual(await tess.locator('.q[data-k="6-7"] .opt.sel').evaluateAll((b) => b.map((x) => x.dataset.k)), ['A', 'C']);
    assert.deepEqual(await tabCounts(tess), ['2/10', '0/3'], 'questions 6-7 count as two');
    await tess.click('.q[data-k="6-7"] .opt[data-k="A"]');
    await tess.click('.q[data-k="6-7"] .opt[data-k="C"]');
    // Typing in a gap question: a misspelling, a pause, three deletions, the word again, a pause (two spellings kept).
    const gapK = Object.keys(TSHEET[v]).find((k) => TSHEET[v][k].t === 'gap' && TSHEET[v][k].s === 0);
    const gin = tess.locator(`.q[data-k="${gapK}"] input`);
    await gin.click();
    await gin.pressSequentially('wrod', { delay: 40 });
    await tess.waitForTimeout(2300);
    for (let i = 0; i < 3; i++) await gin.press('Backspace');
    await gin.pressSequentially('ord', { delay: 40 });
    await tess.waitForTimeout(2300);
    // The pointer over the options of a choice question: a stay on one option, then on another, then away.
    const optK = Object.keys(TSHEET[v]).find((k) => ['mcq', 'tf', 'tfng', 'yng'].includes(TSHEET[v][k].t) && TSHEET[v][k].s === 0);
    const optKeys = await tess.locator(`.q[data-k="${optK}"] .opt`).evaluateAll((b) => b.map((x) => x.dataset.k));
    await tess.locator(`.q[data-k="${optK}"] .opt[data-k="${optKeys[0]}"]`).hover();
    await tess.waitForTimeout(700);
    await tess.locator(`.q[data-k="${optK}"] .opt[data-k="${optKeys[1]}"]`).hover();
    await tess.waitForTimeout(500);
    await tess.mouse.move(2, 2);
    await shot(tess, '10-types-reading');
    const which = Object.fromEntries(Object.keys(TSHEET[v]).map((k) => [k, 'right']));
    const r1 = {}, r2 = {};
    Object.keys(which).forEach((k) => { (TSHEET[v][k].s === 0 ? r1 : r2)[k] = 'right'; });
    await answer(tess, TSHEET[v], r1);
    // The same item of the list for two questions of a group: a note under both, gone once they differ.
    const dupe = async (a, b, sel) => {
      const val = await tess.inputValue(`.q[data-k="${a}"] ${sel}`);
      await tess.selectOption(`.q[data-k="${b}"] ${sel}`, val);
      assert.equal((await tess.textContent(`.q[data-k="${b}"] .dupe`)).trim(), `You also chose ${val} for question ${a}.`);
      assert.equal((await tess.textContent(`.q[data-k="${a}"] .dupe`)).trim(), `You also chose ${val} for question ${b}.`);
      if (b === 12) await shot(tess, '11b-repeated-word');
      await answer(tess, TSHEET[v], { [b]: 'right' });
      assert.equal(await tess.locator(`.q[data-k="${a}"] .dupe`).isHidden(), true);
      assert.equal(await tess.locator(`.q[data-k="${b}"] .dupe`).isHidden(), true);
    };
    await dupe(4, 5, 'select');
    await tess.click('.xtab[data-i="1"]');
    await answer(tess, TSHEET[v], r2);
    await dupe(11, 12, 'select');
    assert.deepEqual(await tabCounts(tess), ['10/10', '3/3']);
    await shot(tess, '11-types-listening');
    await tess.click('#xsubmit');
    await tess.click('#v-yes');
    await tess.waitForSelector('#card.done', { timeout: 15000 });
    assert.match(await tess.textContent('#card .score'), /15 \/ 15/);
    const used = srv.opts.log.slice(gets);
    assert.ok(used.some((x) => x.m === 'GET' && x.a === 'submit'), 'the answers went by GET');
    // The activity record still goes by POST (the server keeps it although the browser cannot read the answer),
    // with the submission too, so that it has every answer.
    assert.ok(used.some((x) => x.m === 'POST' && x.a === 'submit'), 'the submission with the record was tried by POST first');
    const tact = Object.values(JSON.parse(row('T100').Activity || '{}'));
    assert.equal(tact.length, 1, 'the activity record reached the server');
    assert.ok(tact[0].n >= 12, 'with every answer: ' + tact[0].n);
    // Typing: 4 letters, 3 deletions, 3 letters (the right answer was then filled in without keys), and the spellings.
    const ty = tact[0].ty[gapK];
    assert.ok(ty && ty[2] === 10 && ty[3] === 3 && ty[0] != null && ty[1] >= ty[0], 'keys and deletions: ' + JSON.stringify(ty));
    assert.deepEqual(ty[4].slice(0, 2), ['wrod', 'word'], 'the spellings tried: ' + JSON.stringify(ty[4]));
    assert.equal(ty[4][ty[4].length - 1], TSHEET[v][gapK].right, 'the last spelling is the answer');
    // The pointer: at least the two stays, about 0.7 s and 0.5 s.
    const mo = tact[0].mo[optK];
    assert.ok(mo && mo[0] >= 2 && mo[1][optKeys[0]] >= 5 && mo[1][optKeys[1]] >= 3, 'the pointer over the options: ' + JSON.stringify(mo));
    assert.ok(!tact[0].cutmo, 'nothing left out');
    srv.opts.postBroken = false;
  });

  await step('teacher: reopen, reset, PIN shown large', async () => {
    // A student number that the Sheet keeps as a number ("007" comes back as 7, too short for the server): Reset works.
    const att = gas.sheet('Attempts'), src = att.rows.find((r) => r && String(r[0]) === 'typetest' && String(r[1]) === 'T100');
    const copy = src.slice(); copy[1] = 7; att.rows.push(copy);
    await tp.click('#refresh');
    await teacherRow(tp, '7', /Submitted/);
    await teacherBtn(tp, '7', 'reset').click();
    await tp.waitForFunction(() => !document.querySelector('tr[data-key="r|7"]'), null, { timeout: 15000 });
    await teacherRow(tp, 'T100', /Submitted/);
    await teacherBtn(tp, 'T100', 'reopen').click();
    await teacherRow(tp, 'T100', /Paused/);
    await teacherBtn(tp, 'T100', 'reset').click();
    await tp.waitForFunction(() => !document.querySelector('tr[data-key="r|T100"]'));
    await tp.click('#showpin');
    assert.equal(await tp.textContent('.big .p'), PIN);
    await shot(tp, '12-pin-large');
    await tp.click('.big');
    await tp.click('#closepin');
    await tp.waitForFunction(() => /Closed/.test(document.querySelector('#pin').textContent));
  });

  await step('sequence: one part at a time, in order; finished parts can be opened again; a reload stays on the same part; no retake', async () => {
    gas.setSetting('Exam', 'seqtest');
    gas.setSetting('Exam key', KEY_SEQ);
    gas.setRoster([['84202', '410000009', 'Sam Seq']]);
    await tp.click('#newpin');
    await tp.waitForFunction(() => /^\d{6}$/.test(document.querySelector('#pin').textContent));
    const pin = await tp.textContent('#pin');
    const sam = await newPage('sam');
    await enter(sam, '410000009', pin, { cls: '84202' });
    await sam.check('#c-ok');
    await sam.click('#c-go');
    await sam.waitForSelector('#exam:not([hidden])');
    const titles = () => sam.$$eval('.xtab', (els) => els.map((e) => e.firstChild.textContent.trim() + ' ' + e.title));
    const state = () => sam.$$eval('.xtab', (els) => els.map((e) => e.classList.contains('on') ? 'on' : e.classList.contains('past') ? 'past' : 'later'));
    const shown = () => sam.$$eval('.xsec', (els) => els.filter((e) => !e.hidden).map((e) => e.dataset.i));
    async function done(re) { await sam.click('.xsec:not([hidden]) .next'); await veil(sam, re); }
    await veil(sam, /How this exam works/);                      // said once, at the start
    assert.match(await sam.textContent('.veil'), /5 parts.*Reading 1, Reading 2, Reading 3, Listening 1, Listening 2.*can go back/s);
    await sam.click('#v-begin');

    assert.deepEqual(await titles(), ['R1 Reading 1', 'R2 Reading 2', 'R3 Reading 3', 'L1 Listening 1', 'L2 Listening 2']);
    assert.deepEqual(await state(), ['on', 'later', 'later', 'later', 'later']);
    await sam.click('.xtab[data-i="3"]', { force: true });                         // a later part cannot be opened
    assert.deepEqual(await shown(), ['0']);
    assert.match(await sam.textContent('.xsec:not([hidden]) .sechead'), /Part 1 of 5/);
    await answer(sam, QSEQ, { 1: 'right', 2: 'right' });
    await done(/Finished Reading 1/);
    await sam.click('#v-yes');
    assert.deepEqual(await shown(), ['1']);
    assert.deepEqual(await state(), ['past', 'on', 'later', 'later', 'later']);
    await sam.click('.xtab[data-i="0"]');                         // a finished one opens again
    assert.deepEqual(await shown(), ['0']);
    assert.deepEqual(await state(), ['on', 'past', 'later', 'later', 'later']);
    await sam.click('.xtab[data-i="2"]', { force: true });                         // but still not a later one
    assert.deepEqual(await shown(), ['0']);
    await answer(sam, QSEQ, { 1: 'wrong' });                      // an answer there can be changed, and changed back
    await answer(sam, QSEQ, { 1: 'right' });
    await sam.click('.xsec:not([hidden]) .next');                 // the next part is open already: no question asked
    assert.deepEqual(await shown(), ['1']);
    assert.equal(await sam.locator('.veil').count(), 0);
    await shot(sam, '13-sequence-part-2');

    await answer(sam, QSEQ, { 3: 'right' });
    await done(/Finished Reading 2/);
    assert.match(await sam.textContent('.veil .miss'), /Not answered: 4/);
    await shot(sam, '14-sequence-done-ask');
    await sam.click('#v-no');                                    // stay, then go on after all
    assert.deepEqual(await shown(), ['1']);
    await done(/Finished Reading 2/);
    await sam.click('#v-yes');
    assert.deepEqual(await shown(), ['2']);

    // A reload before answering anything in Reading 3: this computer remembers the part.
    await sam.reload();
    await sam.waitForFunction(() => document.querySelector('#card h2').textContent === 'Your exam');
    await sam.click('#card .btn');
    await sam.waitForSelector('#exam:not([hidden])');
    assert.deepEqual(await shown(), ['2']);
    assert.deepEqual(await state(), ['past', 'past', 'on', 'later', 'later']);

    await answer(sam, QSEQ, { 5: 'right', 6: 'right' });
    await done(/Finished Reading 3/);
    await sam.click('#v-yes');
    assert.match(await sam.textContent('.xsec:not([hidden]) .sechead'), /Part 4 of 5/);
    assert.equal(await sam.locator('.xsec:not([hidden]) audio').count(), 1, 'the recording is in this part');
    await answer(sam, QSEQ, { 7: 'right' });
    await done(/Finished Listening 1/);
    await sam.click('#v-yes');
    assert.equal((await sam.textContent('.xsec:not([hidden]) .next')).trim(), 'Finish and submit');
    await answer(sam, QSEQ, { 8: 'wrong' });
    await sam.click('.xsec:not([hidden]) .next');
    await veil(sam, /Submit your exam/);
    assert.match(await sam.textContent('.veil .sum'), /7 of 8 answered.*Reading 2.*Not answered: 4/s);
    await shot(sam, '15-sequence-submit');
    await sam.click('#v-no');
    // Back from a recording to an unfinished reading: answer the missing question, then return and submit.
    await sam.click('.xtab[data-i="1"]');
    assert.deepEqual(await shown(), ['1']);
    await answer(sam, QSEQ, { 4: 'right' });
    await shot(sam, '16-sequence-back');
    await sam.click('.xsec:not([hidden]) .secnav .alt');           // the back button
    assert.deepEqual(await shown(), ['0']);
    await sam.click('.xtab[data-i="4"]');
    await sam.click('.xsec:not([hidden]) .next');
    await veil(sam, /Submit your exam/);
    assert.match(await sam.textContent('.veil .sum'), /8 of 8 answered/);
    await sam.click('#v-yes');
    await sam.waitForSelector('#card.done', { timeout: 15000 });
    assert.match(await sam.textContent('#card .score'), /7 \/ 8/);
    assert.equal(row('410000009').Score, 7);

    // The same student number cannot open it again, even typed with full-width digits, and the score is not shown again.
    await sam.click('#card .btn');
    await enter(sam, '\uFF14\uFF11\uFF10\uFF10\uFF10\uFF10\uFF10\uFF10\uFF19', pin, { cls: '84202' });
    await sam.waitForSelector('#card.done', { timeout: 15000 });
    assert.equal(await sam.textContent('#card h2'), 'Already submitted');
    assert.match(await sam.textContent('#card'), /\(410000009\) has already been submitted\. It cannot be opened again\./);
    assert.equal(await sam.locator('#card .score').count(), 0, 'no score');
    assert.equal(await sam.locator('#exam:not([hidden])').count(), 0, 'the exam does not open');
    assert.equal(gas.sheet('Attempts').records().filter((r) => String(r['Student no.']) === '410000009').length, 1, 'still one attempt');
  });

  await step('teacher: exam analysis (filters, charts, one student, a passage, a recording, a question) and all the data as a ZIP', async () => {
    await tp.click('.tabs button[data-tab="analysis"]');
    await tp.waitForSelector('#aout .afil');
    await tp.selectOption('#aexam', 'demo');
    await tp.waitForFunction(() => /^demo: \d+ rows, [1-9]\d* with an activity record\.[^]*\d\.$/.test(document.querySelector('#astat').textContent), null, { timeout: 15000 });
    await tp.waitForSelector('#aout figure.ch');
    const F = (f) => `#aout select[data-f="${f}"]`;
    const caps = () => tp.$$eval('#aout figcaption', (e) => e.map((x) => x.textContent));
    // The question types come from the paper.
    const types = await tp.$$eval(F('type') + ' option', (o) => o.map((x) => x.textContent));
    assert.ok(['True / False', 'Gap fill (typed)', 'Multiple choice (one)'].every((t) => types.includes(t)), JSON.stringify(types));
    let c = await caps();
    assert.ok(['How many students got each score (%)', 'Share right, by question type', 'Share right, by passage and recording',
      'Median time on each passage and recording (exam running)', 'Share right, each question (low = hard)', 'Median time to answer, each question (seconds)'].every((x) => c.includes(x)), JSON.stringify(c));
    assert.ok(await tp.locator('#aout svg .bar').count() > 10, 'columns drawn');
    // Hovering a column shows its numbers.
    await tp.locator('#aout svg .mk').nth(12).hover();
    assert.match(await tp.textContent('#aout .atip'), /question \d+.*\n.*Right: /s);
    if (SHOTS) await tp.screenshot({ path: join(SHOTS, '20-analysis.png'), fullPage: true });
    // One student: the timeline, the comparison, the highlights.
    await tp.selectOption(F('sid'), '410000001');
    await tp.waitForSelector('#aout h2:text("Amy Chen (410000001)")');
    c = await caps();
    assert.ok(c.includes('When each question was first answered (minutes after the start)'), JSON.stringify(c));
    assert.equal(await tp.locator('#aout .sv .ok').count() + await tp.locator('#aout .sv .no').count(), 20, 'a mark for each question');
    assert.equal(await tp.locator('#aout .sv .no').count(), 2, 'questions 1 and 20 wrong');
    assert.match(await tp.textContent('#aout'), /\(removed\)/);
    // Her recording, 5 seconds at a time.
    await tp.selectOption(F('part'), '1-0');
    assert.ok((await caps()).some((x) => /^Seconds heard of each 5 seconds of Listening/.test(x)));
    if (SHOTS) await tp.screenshot({ path: join(SHOTS, '21-analysis-student.png'), fullPage: true });
    // All students, a reading passage: paragraphs and highlighted words; then one question.
    await tp.selectOption(F('sid'), '');
    await tp.selectOption(F('part'), '0-0');
    c = await caps();
    assert.ok(c.includes('Mean seconds on each paragraph') && c.includes('Highlights in each paragraph (all students)'), JSON.stringify(c));
    const q = await tp.$eval(F('item'), (s) => s.options[1].value);
    await tp.selectOption(F('item'), q);
    assert.ok((await caps()).includes('Answers given'));
    assert.match(await tp.textContent('#aout'), /correct answer: /);
    // The class filter keeps only that class.
    await tp.selectOption(F('item'), ''); await tp.selectOption(F('part'), '');
    const classes = await tp.$$eval(F('cls') + ' option', (o) => o.map((x) => x.value).filter(Boolean));
    assert.ok(classes.includes('84202'));
    await tp.selectOption(F('cls'), '84202');
    assert.ok((await tp.$$eval(F('sid') + ' option', (o) => o.length)) >= 2);
    await tp.selectOption(F('cls'), '');
    // All the data: a ZIP with the CSV files, the raw data and a codebook (never the Exam key).
    const zipOf = async () => {
      const [dl] = await Promise.all([tp.waitForEvent('download'), tp.click('#aout [data-dl="zip"]')]);
      const path = await dl.path();
      const list = execFileSync('python3', ['-c', 'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps({n: z.read(n).decode("utf-8") for n in z.namelist()}))', path], { maxBuffer: 1 << 26 });
      return { name: dl.suggestedFilename(), files: JSON.parse(list) };
    };
    const z = await zipOf();
    assert.equal(z.name, 'demo-all-data.zip');
    assert.deepEqual(Object.keys(z.files), ['README.txt', 'students.csv', 'answers-and-times.csv', 'questions.csv', 'passages-and-recordings.csv', 'reliability.csv', 'events.csv', 'paragraphs.csv', 'recordings.csv', 'raw-data.json']);
    assert.match(z.files['answers-and-times.csv'], /^\ufeffexam,id,name,cls,ver,status,score,outOf,item,type,type_label,question,correct_answer,part,part_title,section,mark,marks,answer,first_s,/);
    assert.match(z.files['answers-and-times.csv'], /\r\ndemo,410000001,Amy Chen,84202,[A-D],submitted,18,20,1,/);
    assert.ok(z.files['answers-and-times.csv'].split('\r\n').some((l) => /^demo,410000001,.*,gap,Gap fill \(typed\),.*,[a-z-]+( \/ [a-z-]+)*,/.test(l)), 'the accepted answers of a typed question');
    assert.match(z.files['events.csv'], /,highlight,0-0,/);
    assert.match(z.files['recordings.csv'], /\r\ndemo,410000001,Amy Chen,[A-D],1-0,Listening[^,]*,1,0,5,\d/);
    // The measures derived from the record (answer changes by direction, listening preview, paragraph in view).
    const head = (f) => z.files[f].replace(/^\ufeff/, '').split('\r\n')[0];
    assert.match(head('answers-and-times.csv'), /,rapid,first_answer,first_answer_right,answer_path,wrong_to_right,right_to_wrong,wrong_to_wrong,recording_preview_s,answered_before_first_play,paragraph_in_view_at_answer,keys,deletions,typing_s,spellings_n,spellings_tried,hover_visits,options_hovered,hover_s,hover_on_answer_s,hover_on_correct_s,hover_by_option$/);
    assert.match(head('questions.csv'), /,first_answer_right,first_wrong_final_right,first_right_final_wrong,keys_mean,deletions_mean,spellings_mean,hover_visits_mean,options_hovered_mean,hover_on_correct_share$/);
    assert.match(head('students.csv'), /,record_shortened,wrong_to_right,right_to_wrong,wrong_to_wrong,keys,deletions,hover_visits$/);
    assert.match(head('passages-and-recordings.csv'), /,recording_s,preview_median_s,most_highlighted$/);
    assert.match(z.files['README.txt'], /wrong_to_right, right_to_wrong, wrong_to_wrong/);
    assert.match(z.files['README.txt'], /keys \(letters, spaces and deletions\)/);
    assert.match(z.files['README.txt'], /hover_visits \(stays of the mouse or pen pointer/);
    const amyRows = z.files['answers-and-times.csv'].split('\r\n').filter((l) => l.startsWith('demo,410000001,'));
    // A choice question in the passage: a direction, no listening measures; the paragraph is blank or a number (the test
    // answers within the first second of the passage, before the scroll path has a row).
    // Then the typing columns (blank for a choice question) and the pointer columns (blank when no pointer data at all).
    const HOVER = ',\\d*,\\d*,[\\d.]*,[\\d.]*,[\\d.]*,[^,]*', TYPING = ',\\d+,\\d+,\\d*,\\d+,[^,]*';
    assert.ok(amyRows.some((l) => new RegExp(',(0|1),[^,]*,\\d+,\\d+,\\d+,,,\\d*,,,,,' + HOVER + '$').test(l)), 'a reading question with a direction');
    assert.ok(amyRows.some((l) => new RegExp(',\\d+,[01],(,,,,,' + HOVER + '|' + TYPING + ',,,,,,)$').test(l)), 'a listening question with its preview');
    assert.ok(amyRows.some((l) => new RegExp(',gap,Gap fill \\(typed\\),.*' + TYPING + ',,,,,,$').test(l)), 'a typed question with its typing columns');
    const raw = JSON.parse(z.files['raw-data.json']);
    assert.ok(raw.attempts.find((x) => x.id === '410000001').act, 'the activity records are in the raw data');
    assert.ok(!JSON.stringify(z.files).includes(KEY_DEMO), 'no Exam key in the download');
    // Without names.
    await tp.check('#aout [data-f="anon"]');
    const za = await zipOf();
    assert.doesNotMatch(JSON.stringify(za.files), /Amy Chen|410000001/);
    assert.match(za.files['students.csv'], /\r\ndemo,S\d{3},,/);
  });

  assert.deepEqual(errors, [], 'no errors in the pages');
  console.log(`\nAll ${n} steps passed.`);
} catch (e) {
  console.error('FAILED at step ' + (n + 1) + ':', e);
  if (errors.length) console.error('Page errors:', errors);
  console.error('Server requests (last 15):', srv.opts.log.slice(-15));
  process.exitCode = 1;
} finally {
  await browser.close();
  await srv.close();
}
