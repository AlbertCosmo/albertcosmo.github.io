/* Test of the teacher page's "Quizzes and exams" tab (teacher.html at the site root) in a real browser (Chromium
 * through Playwright): the quizzes and exams linked from the class pages, each with its content and answers, links
 * typed in, and the Exam keys (kept by the server, or typed). final-exam.gs runs on the stand-in services, with test
 * builds of the demo exam (now in Settings) and of an earlier exam named mock-44201 (every question type).
 *   node final/tools/test/teacher-papers.mjs [--shots <folder>]
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { FINAL, ROOT, KEY_DEMO, KEY_TYPES, tempDir, build, typesSource, makeGas, answerSheet } from './util.mjs';
import { startServers } from './servers.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const argv = process.argv.slice(2);
const SHOTS = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// ---------------------------------------------------------------- what the class pages link to, read here
const CLASS_DIRS = readdirSync(ROOT).filter((d) => existsSync(join(ROOT, d, 'index.html')) && /class="wk"/.test(readFileSync(join(ROOT, d, 'index.html'), 'utf8')));
const linked = new Set();
for (const d of CLASS_DIRS) {
  const html = readFileSync(join(ROOT, d, 'index.html'), 'utf8');
  for (const m of html.matchAll(/href="([^"#?]+\.html)[^"]*"/g)) {
    const p = new URL(m[1], `https://x/${d}/`).pathname.slice(1);
    if (/(quiz|test)[^/]*\.html$/i.test(p) && /^[^/]+\/[^/]+$/.test(p)) linked.add(p);
  }
}
assert.ok(linked.size >= 15, 'the class pages link the quizzes: ' + [...linked].join(' '));

// ---------------------------------------------------------------- the exams
const tmp = tempDir('final-teacher-papers');
const exams = join(tmp, 'exams');
build(join(FINAL, 'tools', 'demo', 'exam.json'), exams, KEY_DEMO);
const TYPES_SRC = typesSource(tmp);
const buildAs = (src, exam, key) => execFileSync(process.execPath, [join(FINAL, 'tools', 'build.mjs'), src, '--exam', exam, '--key', key, '--out', exams], { encoding: 'utf8' });
buildAs(TYPES_SRC, 'mock-44201', KEY_TYPES);
buildAs(join(FINAL, 'tools', 'demo', 'exam.json'), 'spare', KEY_DEMO);      // on the site, linked from no class page
buildAs(join(FINAL, 'tools', 'demo', 'exam.json'), 'final-44201', KEY_DEMO); // 44201's final (Week 16); its mock is Week 15
const NTYPES = Object.keys(answerSheet(TYPES_SRC).A).length;
const PASS = 'a long teacher phrase';
const gas = makeGas(exams);
gas.setup();
gas.setSetting('Teacher passphrase', PASS);
const T = (what, extra = {}) => gas.post({ a: 'teacher', pass: PASS, do: what, ...extra });
// The earlier exam was in Settings once (so the server kept its key); now the demo is.
gas.setSetting('Exam', 'mock-44201');
gas.setSetting('Exam key', KEY_TYPES);
assert.equal(T('check', { op: 'op00000001' }).keyOk, true);
gas.setSetting('Exam', 'demo');
gas.setSetting('Exam key', KEY_DEMO);
assert.equal(T('check', { op: 'op00000002' }).keyOk, true);
const keptRow = () => gas.sheet('Settings').rows.findIndex((r) => r && String(r[0]).toLowerCase() === 'exam key mock-44201');
assert.ok(keptRow() > 0, 'the server kept the key of mock-44201');
gas.sheet('Settings').appendRow(['Exam key final-44201', KEY_DEMO, '']);   // a key row put in by hand, as for any earlier exam
gas.cache.delete('settings');

// The repository as GitHub lists it: the site's files, with the test exams in final/exams/.
const tree = [];
for (const d of readdirSync(ROOT)) {
  if (d.startsWith('.') || d === 'final') continue;
  if (existsSync(join(ROOT, d, 'index.html'))) tree.push(d + '/index.html');
  try { for (const f of readdirSync(join(ROOT, d))) if (f.endsWith('.html') && f !== 'index.html') tree.push(d + '/' + f); } catch (e) {}
}
for (const e of readdirSync(exams)) tree.push(`final/exams/${e}/key.json`);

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
async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  await ctx.route('https://api.github.com/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tree: tree.map((path) => ({ path })) }) }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push('console: ' + m.text()); });
  return page;
}
const URL0 = `${srv.siteUrl}/teacher.html`;
async function signIn(page, pass = PASS, hash = '#papers') {
  await page.goto(URL0 + hash);
  await page.fill('#pass', pass);
  await page.click('#lf button[type="submit"]');
  await page.waitForSelector('#main:not([hidden])');
  await page.waitForSelector('#plist .pcls');
  await page.waitForFunction(() => !/\d{5}\/|reading |listening /.test([...document.querySelectorAll('#plist button.pi')].map((b) => b.textContent).join('|')));  // titles read
}
const pi = (page, id, cls) => page.locator((cls ? `#plist .pcls:has(h3 a[href="${cls}/"]) ` : '#plist ') + `button.pi[data-id="${id}"]`).first();

let page;
try {
  await step('the tab lists, by class and week, every quiz and exam the class pages link', async () => {
    page = await newPage();
    await signIn(page);
    assert.equal(await page.isVisible('#papers'), true, '#papers in the address opens the tab');
    assert.equal(await page.isVisible('#control'), false);
    const ids = await page.$$eval('#plist .pcls:not(:last-child) button.pi', (b) => [...new Set(b.map((x) => x.dataset.id))]);
    const quizzes = ids.filter((x) => x.startsWith('q:')).map((x) => x.slice(2)).sort();
    assert.deepEqual(quizzes, [...linked].sort(), 'every linked quiz page, and nothing else');
    assert.ok(ids.includes('e:mock-44201'), '44201 links the mock exam');
    assert.ok(ids.includes('e:demo'), '19203 links the exam page, which gives the exam in Settings (no final-19203 here)');
    // Weeks as on the class pages.
    const w = await page.locator('#plist .pcls:has(h3 a[href="84202/"]) .pweek', { has: page.locator('button.pi[data-id="q:84202/reading-quiz-14.html"]') }).locator('.w').textContent();
    assert.match(w, /Week 14/);
    // The exam page is linked twice from 44201: "mock" (Week 15) and "final" (Week 16) each open their own exam folder.
    assert.match(await page.locator('#plist .pcls:has(h3 a[href="44201/"]) .pweek', { has: page.locator('button.pi[data-id="e:mock-44201"]') }).locator('.w').textContent(), /Week 15/);
    assert.match(await page.locator('#plist .pcls:has(h3 a[href="44201/"]) .pweek', { has: page.locator('button.pi[data-id="e:final-44201"]') }).locator('.w').textContent(), /Week 16/);
    // A link to one passage of a three-passage test says so (84202, Week 11).
    const one = pi(page, 'q:89154/reading-test-10.html', '84202');
    assert.equal(await one.getAttribute('data-pass'), '1');
    assert.match(await one.textContent(), /passage 1/);
    // On the site but linked from no class page: listed at the end.
    assert.match(await page.locator('#plist .pcls:last-child h3').textContent(), /not linked/);
    assert.deepEqual(await page.$$eval('#plist .pcls:last-child button.pi', (b) => b.map((x) => x.dataset.id)), ['e:spare']);
    assert.match(await page.textContent('#pstat'), /quizzes and exams linked from \d+ class pages/);
    await shot(page, 't1-list');
  });

  await step('each linked quiz opens with all its questions, the correct answers and the explanations', async () => {
    for (const p of [...linked].sort()) {
      await pi(page, 'q:' + p).click();
      await page.waitForSelector('#pview .paper .q');
      const want = await page.evaluate((src) => Papers.readQuiz(src).then((i) => i.passages.reduce((t, x) => t + x.groups.reduce((u, g) => u + g.qs.length, 0), 0)), p);
      const only = await pi(page, 'q:' + p).getAttribute('data-pass');
      if (!only) {
        assert.equal(await page.locator('#pview .q').count(), want, p);
        assert.ok(await page.locator('#pview .q .line .ok, #pview .q li.ok').count() >= want, p + ': a correct answer for each question');
      }
      assert.equal(await page.locator('#pview .q .line', { hasText: 'Student' }).count(), 0, 'no student lines');
      assert.match(await page.locator('#pview .paper .meta').textContent(), /linked from/);
      assert.equal(await page.locator(`#plist button.pi.on[data-id="q:${p}"]`).count() > 0, true, 'the chosen one is marked');
    }
    // Only the linked passage, then all three.
    await pi(page, 'q:89154/reading-test-10.html', '84202').click();
    await page.waitForSelector('#pview .paper .q');
    assert.equal(await page.locator('#pview h3.parth').count(), 1);
    await page.click('#pview .note button');
    await page.waitForFunction(() => document.querySelectorAll('#pview h3.parth').length === 3);
    await shot(page, 't2-quiz');
  });

  await step('an earlier exam opens with the key the server kept: every version, its answers', async () => {
    await pi(page, 'e:mock-44201').click();
    await page.waitForSelector('#pview .paper .q');
    assert.deepEqual(await page.$$eval('#pview .chips button', (b) => b.map((x) => x.textContent)), ['A', 'B']);
    assert.equal(await page.locator('#pview .paper .q').count(), NTYPES);
    assert.ok(await page.locator('#pview .q .line .ok, #pview .q li.ok').count() >= NTYPES);
    await page.click('#pview .chips button:text-is("B")');
    await page.waitForSelector('#pview .paper h2:has-text("version B")');
    assert.match(await page.locator('#pview .q').first().textContent(), /NO/);           // version B's answer to question 1
    await shot(page, 't3-exam-kept-key');
  });

  await step('the exam the exam page gives (in Settings): paper, answers, a recording', async () => {
    await pi(page, 'e:demo', '19203').click();
    await page.waitForSelector('#pview .paper .q');
    assert.match(await page.textContent('#pview'), /in the Settings tab now/);
    assert.equal(await page.locator('#pview .paper .q').count(), 20);
    await page.click('#pview .aud button');
    await page.waitForSelector('#pview .aud audio', { timeout: 20000 });
  });

  await step('no key on the server: the Exam key is asked once, then kept for the tab', async () => {
    gas.sheet('Settings').rows.splice(keptRow(), 1);
    gas.cache.delete('settings');
    await page.evaluate(() => sessionStorage.removeItem('final:keys'));
    await page.reload();
    await page.waitForSelector('#plist .pcls');
    await pi(page, 'e:mock-44201').click();
    await page.waitForSelector('#pview form .k');
    assert.match(await page.textContent('#pview form'), /Exam key mock-44201/);
    await page.fill('#pview form .k', KEY_DEMO);
    await page.click('#pview form button[type="submit"]');
    await page.waitForSelector('#pview form .err:not([hidden])');
    assert.match(await page.locator('#pview form .err').textContent(), /does not belong/);
    await page.fill('#pview form .k', KEY_TYPES.toUpperCase());
    await page.click('#pview form button[type="submit"]');
    await page.waitForSelector('#pview .paper .q');
    await page.reload();
    await page.waitForSelector('#plist .pcls');
    await pi(page, 'e:mock-44201').click();
    await page.waitForSelector('#pview .paper .q');
  });

  await step('links typed in: a quiz (live-site link), the exam page, a class page, another site', async () => {
    const go = async (t) => { await page.fill('#lk', t); await page.click('#lkform button[type="submit"]'); };
    await go('https://albertcosmo.github.io/84202/reading-quiz-14.html?c=84202&exam#passage-1');
    await page.waitForSelector('#pview .paper h2:has-text("Week 14")');
    await go('albertcosmo.github.io/final/?c=44201');
    await page.waitForSelector('#pview .chips');
    assert.match(await page.locator('#pview .paper h2').textContent(), /version/);
    await go('19203/');
    await page.waitForFunction(() => document.querySelector('#pcls').value === '19203');
    assert.equal(await page.locator('#plist .pcls').count(), 1);
    await go('https://example.com/quiz.html');
    assert.match(await page.locator('#lkerr').textContent(), /not a link to a page of this site/);
    await go('preview.html');
    await page.waitForSelector('#pview .alert');
    assert.match(await page.textContent('#pview .alert'), /no quiz questions/);
  });

  await step('a short passphrase: no keys from the server, and the page says why', async () => {
    gas.setSetting('Teacher passphrase', 'shortpass');
    const p2 = await newPage();
    await signIn(p2, 'shortpass');
    await pi(p2, 'e:demo').click();
    await p2.waitForSelector('#pview form .k');
    assert.match(await p2.textContent('#pview form'), /at least 12 characters/);
    gas.setSetting('Teacher passphrase', PASS);
    await p2.context().close();
  });

  await step('the exam control tab is unchanged; student names show in dark mode', async () => {
    const p3 = await newPage({ colorScheme: 'dark' });
    await p3.goto(URL0);
    await p3.fill('#pass', PASS);
    await p3.click('#lf button[type="submit"]');
    await p3.waitForSelector('#main:not([hidden])');
    assert.equal(await p3.isVisible('#control'), true);
    assert.equal(await p3.isVisible('#papers'), false);
    assert.match(await p3.textContent('#title'), /Practice Run/);
    await p3.click('.tabs button[data-tab="papers"]');
    await p3.waitForSelector('#plist .pcls');
    assert.match(p3.url(), /#papers$/);
    assert.notEqual(await p3.$eval('#plist button.pi', (b) => getComputedStyle(b).color), 'rgb(20, 20, 20)');
    await p3.click('.tabs button[data-tab="control"]');
    assert.doesNotMatch(p3.url(), /#papers/);
    await p3.context().close();
  });

  await step('phone width: the list, then the paper below it', async () => {
    const p4 = await newPage({ viewport: { width: 390, height: 844 } });
    await signIn(p4);
    await pi(p4, 'q:84202/reading-quiz-12.html').click();
    await p4.waitForSelector('#pview .paper .q');
    await p4.waitForTimeout(300);
    assert.ok(Math.abs(await p4.evaluate(() => document.querySelector('#pview').getBoundingClientRect().top)) < 5, 'scrolled to the paper');
    await shot(p4, 't4-phone');
    await p4.context().close();
  });

  assert.deepEqual(errors, []);
  console.log('\nall teacher page (Quizzes and exams) tests passed');
} finally {
  await browser.close();
  await srv.close();
}
