// Runs the built Worker in Node with made-up student numbers: node mcu-site/test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './build.mjs';

const code = readFileSync(new URL('dist/_worker.js', import.meta.url), 'utf8');
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const roster = { '19203': ['100'], '44201': ['0200'], '84202': ['300'], '89154': ['400', 'AB1'] };
const env = { SESSION_KEY: 'test', ROSTER: { get: async () => roster } };
const U = 'https://x.test';
const call = (path, o = {}, e = env) => worker.fetch(new Request(U + path, { redirect: 'manual', ...o }), e);
const login = (id, e) => call('/login', { method: 'POST', body: new URLSearchParams({ id }) }, e);
const page = c => call('/', { headers: { Cookie: c } }).then(r => r.text());
const isGate = t => t.includes('action="/login"') && !t.includes('Semester Plan');

assert(isGate(await (await call('/')).text()));
for (const [id, cls] of [['100', '19203'], ['200', '44201'], ['００200', '44201'], [' 300 ', '84202'], ['400@mcu2', '89154'], ['ab1', '89154']]) {
  const r = await login(id);
  assert.equal(r.status, 303, id);
  const c = r.headers.get('Set-Cookie').split(';')[0], t = await page(c);
  assert(t.includes(`<span>Class ${cls}</span>`), id);
  for (const o of Object.keys(roster)) if (o !== cls) assert(!t.includes(`<span>Class ${o}</span>`) && !t.includes(`<dd>${o}</dd>`), `${cls} shows ${o}`);
  assert(!/(href|src)="(?!https?:|mailto:|data:|#)/.test(t), cls + ': relative link left');
  // Changing the class in the cookie must not work.
  for (const o of Object.keys(roster)) if (o !== cls) assert(isGate(await page(c.replace(cls, o))));
}
for (const id of ['999', '19203', 'constructor', '<b>']) {
  const r = await login(id), t = await r.text();
  assert.equal(r.status, 403, id); assert(isGate(t)); assert(!r.headers.get('Set-Cookie'));
}
assert.equal((await login('  ')).status, 400);
assert.equal((await login('100', { ...env, ROSTER: { get: async () => null } })).status, 503);
for (const p of ['/19203/', '/19203/index.html', '/_worker.js', '/login']) assert.equal((await call(p)).status, 303, p);
const c = (await login('100')).headers.get('Set-Cookie').split(';')[0], real = Date.now;
Date.now = () => real() + 13 * 3600e3; assert(isGate(await page(c)), 'expired'); Date.now = real;
assert(isGate(await page('__Host-mcu=19203.9999999999999.' + '0'.repeat(64))));
console.log('All checks passed');
