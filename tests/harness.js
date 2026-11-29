// Browser test harness: serves the repo on PORT, opens Folio in headless Chromium, collects pass/fail.
// Only the CDN files Folio really loads are allowed through; every other external request is aborted.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const net = require('net');
const path = require('path');

const PORT = 8199;
const ROOT = path.join(__dirname, '..');
const ALLOW = [
  'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/',
  'https://cdn.jsdelivr.net/npm/tailwindcss@4.3.3/',
];

let failures = 0;
function ok(cond, msg, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + msg + (extra === undefined ? '' : ' ' + JSON.stringify(extra).slice(0, 400)));
  if (!cond) failures++;
}

const portFree = () => new Promise((res) => { const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true))).listen(PORT, '127.0.0.1'); });

async function serve() {
  if (!(await portFree())) throw new Error(`Port ${PORT} is busy; stop whatever is using it first.`);
  const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 50 && (await portFree()); i++) await new Promise((r) => setTimeout(r, 100));
  return srv;
}

async function open() {
  const srv = await serve();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => (ALLOW.some((a) => r.request().url().startsWith(a)) ? r.continue() : r.abort()));
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => document.documentElement.classList.contains('folio-ready'));
  const close = async () => { await browser.close(); srv.kill(); };
  return { page, errors, close };
}

/** Run named tests in order; exit 1 when any check failed. */
async function run(tests) {
  const { page, errors, close } = await open();
  try {
    for (const [name, fn] of tests) {
      console.log('\n# ' + name);
      try { await fn(page); } catch (e) { ok(false, name + ' threw', e.message); }
    }
    ok(errors.length === 0, 'no page errors', errors);
  } finally {
    await close();
  }
  console.log(failures ? `\n${failures} failed` : '\nall passed');
  process.exit(failures ? 1 : 0);
}

module.exports = { run, ok };
