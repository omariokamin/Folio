// Inspector CSS view must not let a crafted colour break out of an HTML attribute (XSS via an opened .folio.json).
// Run: node tests/inspector-css.test.js
const { run, ok } = require('./harness');

run([
  ['a colour containing a quote cannot inject an attribute', async (page) => {
    await page.evaluate(() => {
      const S = Folio.store;
      const n = S.buildFromTree({ type: 'frame', name: 'Crafted', x: 0, y: 0, width: 100, height: 100, style: { fills: [{ type: 'solid', color: 'rgba(0,0,0,1" data-pwn="1" onmouseover="window.__xss=1)' }] } });
      S.select([n.id]);
      S.commit('crafted');
    });
    await page.waitForSelector('.ins-code .tk-swatch', { timeout: 10000 });
    const r = await page.evaluate(() => ({
      injected: document.querySelectorAll('.ins-code [data-pwn], .ins-code [onmouseover]').length,
      shown: document.querySelector('.ins-code').textContent.includes('data-pwn'),
    }));
    ok(r.injected === 0, 'no attribute injected into the CSS view', r.injected);
    ok(r.shown, 'the crafted value is still shown as text', r.shown);
  }],
]);
