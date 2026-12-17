/* Test of the Roll Call page's link to the final exam (rollcall/index.html, "Final exam"), in a real browser
 * (Chromium through Playwright), with final-exam.gs on the stand-in services and a test build of the demo exam:
 * matching, marking present, the report and CSV, records taken again (on opening the view, and for the report while
 * students were still in the exam), an exam server from before 15 December, and the teacher page's link to Roll Call.
 * Made-up students only.
 *   node final/tools/test/rollcall.mjs [--shots <folder>]
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FINAL, ROOT, KEY_DEMO, tempDir, build, makeGas } from './util.mjs';
import { startServers } from './servers.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const argv = process.argv.slice(2);
const SHOTS = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const tmp = tempDir('final-rollcall');
const exams = join(tmp, 'exams');
build(join(FINAL, 'tools', 'demo', 'exam.json'), exams, KEY_DEMO);

const PASS = 'a long teacher phrase';
const DAY = 86400000;
const gas = makeGas(exams);
gas.setup();
gas.setSetting('Exam', 'demo');
gas.setSetting('Exam key', KEY_DEMO);
gas.setSetting('Teacher passphrase', PASS);
const T = (what, extra = {}) => gas.post({ a: 'teacher', pass: PASS, do: what, ...extra });
const PIN = T('pin', { pin: 'new', op: 'op00000001' }).pin;
const dev = (n) => ('dev' + n + 'xxxxxxxxxxxxxxxxxxxx').slice(0, 20);
function student(id, name, cls, submit) {
  const s = gas.post({ a: 'start', id, pin: PIN, d: dev(id), name, cls });
  const b = gas.post({ a: 'begin', id, pin: PIN, d: dev(id), tok: s.tok, name, cls });
  assert.equal(b.state, 'exam', JSON.stringify(b));
  if (submit) gas.post({ a: 'submit', id, d: dev(id), tok: b.tok, seq: 1, ans: {}, why: 'by the student' });
}

// Roll call list of 44201: seven students in three groups (one with no group).
const rosters = [{ section: '44201', title: 'Test class', time: 'Tue 10:10', room: 'R1', students: [
  { no: 1, g: '1', id: '410000001', name: 'Amy Submitted' }, { no: 2, g: '1', id: '410000002', name: 'Ben Running' },
  { no: 3, g: '2', id: '410000003', name: 'Cara Restarted' }, { no: 4, g: '2', id: '410000004', name: 'Dan ResetOnly' },
  { no: 5, g: '3', id: '410000005', name: 'Eve OtherDay' }, { no: 6, g: '3', id: '410000006', name: 'Fay NoExam' },
  { no: 7, g: '', id: '0410000007', name: 'Gus LeadingZero' } ] },
  { section: '84202', title: 'Other class', time: 'Wed 9:10', room: 'R2', students: [ { no: 1, g: '1', id: '510000001', name: 'Hal Other' } ] }];

// The exam today, as the server records it.
student('410000001', 'Amy Submitted', '44201', true);
student('410000002', 'Ben Running', '44201', false);
student('410000003', 'Cara Restarted', '44201', true);
T('reset', { id: '410000003', op: 'op00000002' });
student('410000003', 'Cara Restarted', '44201', false);
student('410000004', 'Dan ResetOnly', '44201', true);
T('reset', { id: '410000004', op: 'op00000003' });
student('410000007', 'Gus LeadingZero', '44201', true);         // the roll call list has 0410000007
student('410000099', 'Ivy NotOnList', '44201', true);           // took it with 44201, not on the roll call list
student('510000001', 'Hal Other', '84202', true);               // another class
gas.advance(-DAY);                                              // yesterday
student('410000005', 'Eve OtherDay', '44201', true);
gas.advance(DAY);

const srv = await startServers({ root: ROOT, examsDir: exams, gas });
const browser = await chromium.launch();
const errors = [];
let n = 0;
async function step(name, fn) { await fn(); console.log('ok', ++n, name); }
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true }); };

try {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  const text = (s) => p.textContent(s);
  const tagsOf = (q) => q.$$eval('#absList tbody tr, #presList tbody tr', (rs) => Object.fromEntries(rs.map((r) => [r.querySelector('.sid').textContent, (r.querySelector('.ex') || {}).textContent || ''])));
  const tags = () => tagsOf(p);
  // Opening the exam view fetches the records again: wait until they are back.
  const openExam = async (q) => { await q.click('#examBtn'); await q.waitForSelector('#exResult:not([hidden])'); await q.waitForSelector('#exRefresh:not([disabled])'); };
  const today = await p.evaluate(() => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); });

  await step('roll call opens with the test lists', async () => {
    await p.goto(srv.siteUrl + '/rollcall/');
    await p.locator('#fileImport summary').click();
    await p.fill('#pasteIn', JSON.stringify(rosters));
    await p.click('#pasteBtn');
    await p.waitForSelector('#rollView:not([hidden]) .group');
    await p.click('.tab[data-sec="44201"]');
    await p.click('.st[data-id="410000006"]');                  // present in class, but no exam
  });

  await step('a wrong passphrase is refused', async () => {
    await p.click('#examBtn');
    await p.fill('#exPass', 'not the passphrase');
    await p.click('#exGo');
    await p.waitForFunction(() => document.querySelector('#exMsg').className === 'err');
    assert.match(await text('#exMsg'), /not right/);
    assert.equal(await p.isVisible('#exResult'), false);
  });

  await step('the records of today are matched to the list', async () => {
    await p.fill('#exPass', PASS);
    await p.click('#exGo');
    await p.waitForSelector('#exResult:not([hidden])');
    const s = await text('#exSummary');
    // 001 submitted, 002 in progress, 003 restarted (in progress), 004 reset only, 0410000007 submitted
    assert.match(s, /5 of the 7 students on this list started/);
    assert.match(s, /2 submitted, 2 still in the exam, 1 reset and not restarted/);
    assert.match(s, /5 of them are not marked present yet/);
    assert.match(s, /Marked present but no exam record: 1[\s\S]*410000006/);
    assert.match(s, /not on this list: 1[\s\S]*410000099 Ivy NotOnList/);
    assert.doesNotMatch(s, /510000001/);
    assert.match(s, /other days too/);
    assert.equal(await text('#exMark'), 'Mark all 5 present');
    assert.deepEqual(await p.$$eval('#exSel option', (o) => o.map((x) => x.value)), ['demo']);
    await shot(p, '1-exam');
  });

  await step('"Mark present" marks the five', async () => {
    await p.click('#exMark');
    assert.match(await text('#count'), /^6 present/);
    assert.equal(await text('#exMark'), 'All marked present');
    assert.equal(await p.isDisabled('#exMark'), true);
  });

  await step('the report shows each student\'s exam status', async () => {
    const calls = srv.opts.log.length;
    await p.click('#exReport');
    await p.waitForSelector('#absentView:not([hidden])');
    assert.match(await text('#absSub'), /demo: 5 on this list took it \(exam records at \d/);
    assert.equal(srv.opts.log.length, calls, 'records taken a moment ago are not fetched again');
    assert.deepEqual(await tags(), {
      '410000005': 'No exam record',
      '410000001': 'Exam submitted', '410000002': 'In the exam', '410000003': 'In the exam',
      '410000004': 'Exam reset, not restarted', '410000006': 'No exam record (marked present)', '0410000007': 'Exam submitted'
    });
    assert.match(await text('#exExtra'), /not on this list: 1[\s\S]*410000099/);
    await shot(p, '2-report');
  });

  await step('a student marked absent who took the exam is flagged', async () => {
    await p.click('[data-absent="410000001"]');
    assert.equal((await tags())['410000001'], 'Exam submitted (marked absent)');
    assert.equal(await p.$eval('#absList tr:has([data-present="410000001"]) .ex', (e) => e.className), 'ex bad');
    await p.click('[data-present="410000001"]');
  });

  await step('the CSV has the exam column', async () => {
    const csv = (await p.evaluate(() => resultCSV())).replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(csv[0], 'Date,Section,Status,No.,Student ID,Name,Group,Exam: demo');
    assert.ok(csv.includes(`${today},44201,Absent,5,410000005,Eve OtherDay,Group 3,not taken`), csv.join('\n'));
    assert.ok(csv.includes(`${today},44201,Present,3,410000003,Cara Restarted,Group 2,in progress`));
    assert.ok(csv.includes(`${today},44201,Present,7,0410000007,Gus LeadingZero,No group,submitted`));
    assert.ok(csv.includes(`${today},44201,Present,6,410000006,Fay NoExam,Group 3,not taken`));
    assert.ok(csv.includes(`${today},44201,Not on this list,,410000099,Ivy NotOnList,,submitted`));
    assert.equal(csv.length, 1 + 7 + 1);
  });

  await step('the link is kept for that day after a reload', async () => {
    await p.reload();
    await p.waitForSelector('#rollView:not([hidden]) .group');
    await p.click('#showAbsent');
    assert.match(await text('#absSub'), /demo: 5 on this list took it/);
  });

  await step('another day: the student who took it then', async () => {
    await p.click('#backBtn');
    await openExam(p);                                         // passphrase kept for the session: no login
    await p.click('.datebtn');
    assert.notEqual(await p.inputValue('#date'), today);
    const s = await text('#exSummary');
    assert.match(s, /1 of the 7 students on this list started/);
    assert.equal(await text('#exMark'), 'Mark all 1 present');
    await p.click('#exMark');
    await p.click('#exReport');
    assert.equal((await tags())['410000005'], 'Exam submitted');
  });

  await step('the link can be removed from a day; marks stay', async () => {
    await p.click('#backBtn');
    await openExam(p);
    await p.click('#exUnlink');
    await p.waitForSelector('#rollView:not([hidden])');
    assert.match(await text('#count'), /^1 present/);
    await p.click('#showAbsent');
    assert.equal(Object.values(await tags()).filter(Boolean).length, 0);
    assert.equal(await text('#exExtra'), '');
  });

  await step('a short passphrase falls back to the exam in Settings', async () => {
    gas.setSetting('Teacher passphrase', 'shortpass');
    const q = await browser.newPage();
    q.on('pageerror', (e) => errors.push(e.message));
    await q.goto(srv.siteUrl + '/rollcall/');
    await q.evaluate((r) => { localStorage.setItem('rollcall:rosters', JSON.stringify(r)); localStorage.setItem('rollcall:source', 'file'); localStorage.setItem('rollcall:class', '44201'); }, rosters);
    await q.reload();
    await q.click('#examBtn');
    await q.fill('#exPass', 'shortpass');
    await q.click('#exGo');
    await q.waitForSelector('#exResult:not([hidden])');
    // 'list' has no reset rows: Dan (reset only) is not counted.
    assert.match(await q.textContent('#exSummary'), /4 of the 7 students on this list started/);
    gas.setSetting('Teacher passphrase', PASS);
    await q.close();
  });

  await step('the server cannot be reached', async () => {
    const q = await browser.newPage();
    q.on('pageerror', (e) => errors.push(e.message));
    await q.goto(srv.siteUrl + '/rollcall/');
    await q.evaluate((r) => { localStorage.setItem('rollcall:rosters', JSON.stringify(r)); localStorage.setItem('rollcall:source', 'file'); }, rosters);
    await q.reload();
    srv.opts.down = true;
    await q.click('#examBtn');
    await q.fill('#exPass', PASS);
    await q.click('#exGo');
    await q.waitForFunction(() => document.querySelector('#exMsg').className === 'err', null, { timeout: 15000 });
    assert.match(await q.textContent('#exMsg'), /Cannot reach the exam server/);
    srv.opts.down = false;
    await q.close();
  });

  await step('phone width', async () => {
    const q = await browser.newPage({ viewport: { width: 390, height: 844 } });
    q.on('pageerror', (e) => errors.push(e.message));
    await q.goto(srv.siteUrl + '/rollcall/');
    await q.evaluate((r) => { localStorage.setItem('rollcall:rosters', JSON.stringify(r)); localStorage.setItem('rollcall:source', 'file'); localStorage.setItem('rollcall:class', '44201'); }, rosters);
    await q.reload();
    await q.click('#examBtn');
    await q.fill('#exPass', PASS);
    await q.click('#exGo');
    await q.waitForSelector('#exResult:not([hidden])');
    await q.click('#exMark');
    await q.click('#exReport');
    const over = await q.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, 'page wider than the phone by ' + over + 'px');
    await shot(q, '3-phone-report');
    await q.close();
  });

  // From here on the records on the server change.
  const fresh = async (opts = {}) => {
    const q = await browser.newPage(opts);
    q.on('pageerror', (e) => errors.push(e.message));
    q.on('dialog', (d) => d.accept());
    await q.goto(srv.siteUrl + '/rollcall/');
    await q.evaluate((r) => { localStorage.setItem('rollcall:rosters', JSON.stringify(r)); localStorage.setItem('rollcall:source', 'file'); localStorage.setItem('rollcall:class', '44201'); }, rosters);
    await q.reload();
    await q.waitForSelector('#rollView:not([hidden]) .group');
    return q;
  };
  let q2;

  await step('opening Final exam again counts the students who started since', async () => {
    q2 = await fresh();
    await q2.click('#examBtn');
    await q2.fill('#exPass', PASS);
    await q2.click('#exGo');
    await q2.waitForSelector('#exResult:not([hidden])');
    assert.match(await q2.textContent('#exSummary'), /5 of the 7 students on this list started[\s\S]*2 still in the exam/);
    assert.match(await q2.textContent('#exAt'), /^Exam records at \d/);
    await q2.click('#exMark');
    await q2.click('#exBack');
    student('410000006', 'Fay NoExam', '44201', false);            // starts now
    T('submit', { id: '410000002', op: 'op00000010' });              // Ben's exam is submitted
    await openExam(q2);                                              // no Refresh needed
    const s = await q2.textContent('#exSummary');
    assert.match(s, /6 of the 7 students on this list started/);
    assert.match(s, /3 submitted, 2 still in the exam, 1 reset and not restarted/);
    assert.equal(await q2.textContent('#exMark'), 'Mark 1 more present');
    await q2.click('#exMark');
    await q2.click('#exBack');
  });

  await step('the report updates the statuses of students who were still in the exam', async () => {
    T('submit', { id: '410000003', op: 'op00000011' });              // Cara's exam is submitted after the records
    const calls = srv.opts.log.length;
    await q2.click('#showAbsent');
    assert.equal((await tagsOf(q2))['410000003'], 'In the exam');   // records under a minute old: kept
    assert.equal(srv.opts.log.length, calls);
    await q2.click('#backBtn');
    await q2.evaluate(() => {                                        // the records are now two minutes old
      const k = 'rollcall:exam:44201:' + date, l = JSON.parse(localStorage.getItem(k));
      l.at -= 120000; localStorage.setItem(k, JSON.stringify(l)); load();
    });
    await q2.click('#showAbsent');
    await q2.waitForFunction(() => /exam records at/.test(document.querySelector('#absSub').textContent));
    assert.ok(srv.opts.log.length > calls, 'the records are taken again');
    assert.deepEqual(await tagsOf(q2), {
      '410000005': 'No exam record',
      '410000001': 'Exam submitted', '410000002': 'Exam submitted', '410000003': 'Exam submitted',
      '410000004': 'Exam reset, not restarted', '410000006': 'In the exam', '0410000007': 'Exam submitted'
    });
    const csv = (await q2.evaluate(() => resultCSV())).replace(/^\uFEFF/, '').trim().split('\r\n');
    assert.ok(csv.includes(`${today},44201,Present,3,410000003,Cara Restarted,Group 2,submitted`), csv.join('\n'));
    assert.ok(csv.includes(`${today},44201,Present,2,410000002,Ben Running,Group 1,submitted`), csv.join('\n'));
    // Offline: the report keeps the records it has.
    await q2.click('#backBtn');
    await q2.evaluate(() => { const k = 'rollcall:exam:44201:' + date, l = JSON.parse(localStorage.getItem(k)); l.at -= 120000; localStorage.setItem(k, JSON.stringify(l)); load(); });
    srv.opts.down = true;
    await q2.click('#showAbsent');
    await q2.waitForFunction(() => /exam records at/.test(document.querySelector('#absSub').textContent), null, { timeout: 15000 });
    srv.opts.down = false;
    assert.equal((await tagsOf(q2))['410000003'], 'Exam submitted');
    await shot(q2, '4-report-updated');
    await q2.close();
  });

  await step('an exam server from before 15 December: the exam in Settings, with a note', async () => {
    const q = await fresh();
    // That server answers 'review' with bad-request (it only knows 'list').
    await q.route((u) => u.href.startsWith(srv.apiUrl), async (route) => {
      const req = route.request();
      const body = req.method() === 'POST' ? req.postData() || '' : new URL(req.url()).searchParams.get('p') || '';
      if (/"do":"review"/.test(body)) return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: false, error: 'bad-request' }) });
      return route.continue();
    });
    await q.click('#examBtn');
    await q.fill('#exPass', PASS);
    await q.click('#exGo');
    await q.waitForSelector('#exResult:not([hidden])');
    const s = await q.textContent('#exSummary');
    // 'list': no reset rows, so Dan is not counted.
    assert.match(s, /5 of the 7 students on this list started[\s\S]*4 submitted, 1 still in the exam/);
    assert.match(s, /older version: only the exam in its Settings/);
    assert.deepEqual(await q.$$eval('#exSel option', (o) => o.map((x) => x.value)), ['demo']);
    await q.click('#exMark');
    assert.match(await q.textContent('#count'), /^5 present/);
    await q.close();
  });

  await step('the teacher page links to Roll Call', async () => {
    const t = await browser.newPage();
    t.on('pageerror', (e) => errors.push(e.message));
    await t.goto(srv.siteUrl + '/teacher.html');
    await t.fill('#pass', PASS);
    await t.click('#lf button');
    await t.waitForSelector('#main:not([hidden])');
    const a = t.locator('#sub a', { hasText: 'attendance in Roll Call' });
    assert.equal(await a.getAttribute('href'), 'rollcall/');
    const [r] = await Promise.all([t.waitForEvent('popup'), a.click()]);
    await r.waitForLoadState();
    assert.equal(new URL(r.url()).pathname, '/rollcall/');
    await t.close();
  });

  assert.deepEqual(errors, []);
  console.log(`\nall ${n} steps passed`);
} finally {
  await browser.close();
  await srv.close();
}
