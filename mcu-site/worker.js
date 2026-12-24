/* The MCU class site on Cloudflare Pages: one address for the four classes. A student types their student
 * number and gets the page of their own class, never another one.
 *
 * build.mjs puts the class pages into PAGES below and writes the result to dist/_worker.js. The pages live
 * inside the Worker, not as files, so there is no address that opens one without a student number.
 *
 * Bindings (Cloudflare > Workers & Pages > amcu > Settings):
 *   ROSTER       KV namespace; its key "roster" holds {"19203": ["11234567", ...], "44201": [...], ...,
 *                "teacher": [...]}. An ID under "teacher" opens all the classes, with links between them.
 *   SESSION_KEY  secret; signs the cookie. Changing it signs everybody out.
 */
import { PAGES, GATE } from './pages.js';

const COOKIE = '__Host-mcu', HOURS = 12, TEACHER = 'teacher';

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain' } });
    if (path === '/login' && req.method === 'POST') return login(req, env);
    if (path === '/logout' && req.method === 'POST') return seeOther(cookie('', 0));
    if (path !== '/') return seeOther();
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const who = await readSession(req, env);
    if (who === TEACHER) return html(teacherPage(url.searchParams.get('c')));
    return html(who ? PAGES[who] : gate(''));
  }
};

async function login(req, env) {
  let typed = '';
  try { typed = String((await req.formData()).get('id') || ''); } catch { /* not a form: treated as blank */ }
  const id = normId(typed);
  if (!id) return html(gate('Type your student ID.'), 400);
  const roster = await env.ROSTER.get('roster', { type: 'json', cacheTtl: 60 });
  if (!roster) return html(gate('The class lists cannot be read right now. Please try again in a minute.'), 503);
  const cls = [TEACHER, ...Object.keys(PAGES)].find(c => (roster[c] || []).some(x => normId(x) === id));
  if (!cls) return html(gate('This student ID is not on any of my class lists. Check the number, or email me.'), 403);
  const body = cls + '.' + (Date.now() + HOURS * 3600e3);
  return seeOther(cookie(body + '.' + hex(await crypto.subtle.sign('HMAC', await key(env), utf8(body))), HOURS * 3600));
}

async function readSession(req, env) {
  const m = (req.headers.get('Cookie') || '').match(/(?:^|;\s*)__Host-mcu=(\d+|teacher)\.(\d+)\.([0-9a-f]{64})(?:;|$)/);
  if (!m || Number(m[2]) < Date.now() || !(m[1] === TEACHER || Object.hasOwn(PAGES, m[1]))) return null;
  const sig = Uint8Array.from(m[3].match(/../g), h => parseInt(h, 16));
  return await crypto.subtle.verify('HMAC', await key(env), sig, utf8(m[1] + '.' + m[2])) ? m[1] : null;
}

// The class page with links to the other classes in the bar at the top.
function teacherPage(c) {
  const all = Object.keys(PAGES), cls = all.includes(c) ? c : all[0];
  const links = all.map(x => x === cls ? `<b aria-current="page" style="color:var(--ink)">${x}</b>`
    : `<a href="/?c=${x}" style="color:var(--accent)">${x}</a>`).join(' ');
  return PAGES[cls].replace(`<span>Class ${cls}</span>`, `<nav aria-label="Classes" style="display:flex;flex-wrap:wrap;gap:4px 18px">${links}</nav>`);
}

// Like the exam server: spaces, letter case, full-width digits and leading zeros do not matter. A trailing
// "@mcu2" (the e-book username) is dropped too.
function normId(v) {
  const s = String(v).normalize('NFKC').replace(/\s+/g, '').replace(/@.*$/, '').toUpperCase();
  return /^\d+$/.test(s) ? s.replace(/^0+(?=.)/, '') : s;
}

function key(env) {
  if (!env.SESSION_KEY) throw new Error('SESSION_KEY is not set');
  return crypto.subtle.importKey('raw', utf8(env.SESSION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
function utf8(s) { return new TextEncoder().encode(s); }
function hex(buf) { return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''); }
function cookie(value, maxAge) { return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`; }
function gate(msg) { return GATE.replace('<!--MSG-->', msg ? `<p class="msg" id="msg" role="alert">${msg}</p>` : ''); }
function seeOther(setCookie) {
  const h = new Headers({ Location: '/', 'Cache-Control': 'no-store' });
  if (setCookie) h.set('Set-Cookie', setCookie);
  return new Response(null, { status: 303, headers: h });
}
function html(body, status = 200) {
  return new Response(body, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin'
  } });
}
