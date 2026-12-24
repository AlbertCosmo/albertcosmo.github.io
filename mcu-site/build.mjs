// Builds the MCU class site (see README.md): node mcu-site/build.mjs  ->  mcu-site/dist/_worker.js
// The class pages of this repository are the only source. Their links to quizzes, exams and PDFs are made
// absolute, because those stay on albertcosmo.github.io.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';

const CLASSES = ['19203', '44201', '84202', '89154'];
const SITE = 'https://albertcosmo.github.io/';
const here = new URL('./', import.meta.url), root = new URL('../', here);
const read = (p, base) => readFileSync(new URL(p, base), 'utf8');

function classPage(cls) {
  let s = read(`${cls}/index.html`, root);
  s = s.replace(/\b(href|src)="([^"]*)"/g, (all, attr, url) =>
    /^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(url) ? all : `${attr}="${new URL(url.replace(/&amp;/g, '&'), SITE + cls + '/').href.replace(/&/g, '&amp;')}"`);
  const bar = `<form method="post" action="/logout" style="max-width:820px;margin:0 auto;padding:16px 30px 0;display:flex;justify-content:space-between;align-items:center;gap:16px;font-size:16px;color:var(--faint)">
  <span>Class ${cls}</span>
  <button type="submit" style="font:inherit;color:var(--accent);background:none;border:0;padding:8px 0;cursor:pointer;text-decoration:underline;text-underline-offset:3px">Sign out</button>
</form>`;
  if (s.split('<body>').length !== 2 || s.split('</head>').length !== 2) throw new Error(`${cls}/index.html: expected one <body> and one </head>`);
  return s.replace('</head>', () => '<meta name="robots" content="noindex">\n</head>').replace('<body>', () => '<body>\n' + bar);
}

const pages = Object.fromEntries(CLASSES.map(c => [c, classPage(c)]));
const data = `const PAGES = ${JSON.stringify(pages)};\nconst GATE = ${JSON.stringify(read('gate.html', here))};\n`;
const src = read('worker.js', here), line = "import { PAGES, GATE } from './pages.js';\n";
if (!src.includes(line)) throw new Error('worker.js: the pages import is missing');
const dist = new URL('dist/', here);
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
writeFileSync(new URL('_worker.js', dist), src.replace(line, () => data));
console.log('Built mcu-site/dist/_worker.js: ' + CLASSES.join(', '));
