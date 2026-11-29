// JSX import (SPEC "JSX import (v0.12)"): static React/JSX → Folio layers. Run: node tests/jsx-import.test.js
// Needs internet for the Tailwind cases (tailwindcss@4.3.3 from jsDelivr, the real path Folio uses).
const { run, ok } = require('./harness');

/** Import JSX into a fresh page and return a plain outline of the resulting layers. */
const importJsx = (page, src, opts = {}) =>
  page.evaluate(async ([src, opts]) => {
    const res = await Folio.importer.fromJsx(src, { width: 600, ...opts });
    const S = Folio.store;
    const walk = (id) => { const n = S.get(id); return { type: n.type, name: n.name, w: Math.round(n.width), h: Math.round(n.height), text: n.text && n.text.content, color: n.text && n.text.color, size: n.text && n.text.size, weight: n.text && n.text.weight, fills: n.style && n.style.fills, padding: n.layout && n.layout.padding, gap: n.layout && n.layout.gap, dir: n.layout && n.layout.direction, radius: n.style && n.style.radius, children: (n.children || []).map(walk) }; };
    return { warnings: res.warnings, tree: walk(res.rootId) };
  }, [src, opts]);

const find = (n, pred) => (pred(n) ? n : (n.children || []).reduce((hit, c) => hit || find(c, pred), null));

run([
  ['inline style={{}} becomes real layer styles', async (page) => {
    const { tree } = await importJsx(page, `export default function Card() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 24, backgroundColor: '#1e293b', borderRadius: 16, width: 320 }}>
      <h2 style={{ color: '#ffffff', fontSize: 28, fontWeight: 700, margin: 0 }}>Hello &amp; welcome</h2>
      <p style={{ color: '#94a3b8', fontSize: 16, lineHeight: 1.5, margin: 0 }}>Imported from JSX</p>
    </div>
  );
}`);
    const title = find(tree, (n) => n.type === 'text' && /Hello/.test(n.text));
    const body = find(tree, (n) => n.type === 'text' && /Imported/.test(n.text));
    const card = find(tree, (n) => n.type === 'frame' && n.radius === 16);
    ok(title && title.text === 'Hello & welcome', 'heading text, entity decoded', title && title.text);
    ok(title && title.size === 28 && title.weight === 700 && /^#fff(fff)?$/i.test(title.color), 'heading size/weight/colour', title);
    ok(body && body.size === 16, 'paragraph size (unitless number got px)', body && body.size);
    // no Tailwind preflight here, so the browser's content-box sizing applies: 320 + 2 × 24 padding
    ok(card && card.w === 368 && card.dir === 'column' && card.gap === 12 && card.padding.join() === '24,24,24,24', 'card frame: width, column, gap, padding', card && { w: card.w, dir: card.dir, gap: card.gap, padding: card.padding });
    ok(card && card.fills[0] && /^#1e293b/i.test(card.fills[0].color), 'card fill', card && card.fills);
  }],

  // must run before any successful Tailwind load (the loaded compiler is cached); the next test is the retry
  ['offline: a failed Tailwind load is an error, never an unstyled import', async (page) => {
    const block = (r) => r.abort();
    await page.route(/tailwindcss@4\.3\.3/, block);
    const err = await page.evaluate(() => Folio.importer.fromJsx('<div className="p-4">x</div>').then(() => null, (e) => e.message));
    await page.unroute(/tailwindcss@4\.3\.3/, block);
    ok(/Could not load Tailwind/.test(err || ''), 'clear error when Tailwind cannot load', err);
  }],

  ['Tailwind className compiles, brand tokens included', async (page) => {
    const brand = await page.evaluate(() => {
      const B = Folio.brand;
      const b = B.create(B.templates()[0].id);
      B.setActive(b.id);
      const v = B.cssVars(b);
      return { primary: v['--color-primary'], radius: v['--radius-md'] };
    });
    const { tree } = await importJsx(page, `<div className="flex flex-col gap-3 p-6 w-80 bg-primary rounded-md">
  <h2 className="m-0 text-2xl font-bold text-[#ffffff]">Tailwind card</h2>
  <p className="m-0 text-base">A gap only exists between two children.</p>
</div>`);
    const card = find(tree, (n) => n.type === 'frame' && n.children.some((c) => c.text === 'Tailwind card'));
    const title = find(tree, (n) => n.text === 'Tailwind card');
    ok(card && card.w === 320, 'w-80 is 320px with preflight border-box', card && card.w);
    ok(card && card.dir === 'column' && card.gap === 12 && card.padding.join() === '24,24,24,24', 'flex-col gap-3 p-6', card && { dir: card.dir, gap: card.gap, padding: card.padding });
    const fill = card && card.fills[0] && card.fills[0].color;
    ok(fill && fill.toLowerCase() === String(brand.primary).toLowerCase(), 'bg-primary is the brand primary', { fill, brand: brand.primary });
    ok(card && card.radius === parseFloat(brand.radius), 'rounded-md is the brand radius, not Tailwind\'s 6px', { radius: card && card.radius, brand: brand.radius });
    ok(title && title.size === 24 && title.weight === 700, 'text-2xl font-bold', title && { size: title.size, weight: title.weight });
  }],

  // Oracle: the original artboard. Same 5% pixel threshold as the HTML round trip (handoff/dev-tests/import/roundtrip.js).
  ['round trip: Tailwind React export → fromJsx looks like the original', async (page) => {
    const results = await page.evaluate(async () => {
      const S = Folio.store;
      Folio.demo.build();
      S.commit('demo');
      const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
      const pixels = (img, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0); return x.getImageData(0, 0, w, h).data; };
      const out = [];
      for (const id of [...S.doc.roots]) {
        const n = S.get(id);
        const res = await Folio.importer.fromJsx(Folio.tailwind.jsxFor(id), { width: Math.round(n.width), name: n.name + ' (JSX)' });
        S.commit('import');
        await new Promise((r) => setTimeout(r, 300));
        const [A, B] = await Promise.all([Folio.exporter.pngDataUrl(id, { scale: 1 }), Folio.exporter.pngDataUrl(res.rootId, { scale: 1 })].map((p) => p.then(load)));
        const w = Math.max(A.width, B.width), h = Math.min(A.height, B.height);
        const a = pixels(A, w, h), b = pixels(B, w, h);
        let bad = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) bad++;
        out.push({ name: n.name, pct: Math.round((bad / (w * h)) * 10000) / 100, a: [A.width, A.height], b: [B.width, B.height], warnings: res.warnings });
      }
      return out;
    });
    ok(results.length === 3, 'three demo artboards', results.length);
    for (const r of results) ok(r.pct < 5, `"${r.name}": ${r.pct}% pixels differ`, { a: r.a, b: r.b, warnings: r.warnings });
  }],

  ['pasted code never runs, and the import sandbox is unchanged', async (page) => {
    const r = await page.evaluate(async () => {
      const sandboxes = [];
      const mo = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.tagName === 'IFRAME' && sandboxes.push(n.getAttribute('sandbox')))));
      mo.observe(document.body, { childList: true, subtree: true });
      const res = await Folio.importer.fromJsx(`export default function Evil({ items }) {
  return (
    <div onClick={() => { window.__ran = 'onClick'; }} title={(() => { window.__ran = 'attr'; return 'x'; })()}>
      {(() => { window.__ran = 'child'; })()}
      {items.map((i) => <span key={i}>{i}</span>)}
      <p dangerouslySetInnerHTML={{ __html: '<img src=x onerror="window.__ran=1">' }} />
      <a href="javascript:window.__ran='href'">Link</a>
      <img src="x" onError={() => { window.__ran = 'img'; }} />
      <Widget {...props} />
    </div>
  );
}`, { width: 400 });
      mo.disconnect();
      await new Promise((r) => setTimeout(r, 300));
      return { ran: window.__ran, sandboxes, warnings: res.warnings };
    });
    ok(r.ran === undefined, 'no pasted code ran', r.ran);
    ok(r.sandboxes.length > 0 && r.sandboxes.every((s) => s === 'allow-same-origin'), 'import iframe sandbox is exactly allow-same-origin', r.sandboxes);
    ok(r.warnings.some((w) => /items\.map/.test(w)), 'the dropped .map() is reported', r.warnings);
    ok(r.warnings.some((w) => /<Widget>/.test(w)) && r.warnings.some((w) => /spread/.test(w)), 'component and spread are reported', r.warnings);
  }],

  ['the Import box and paste detect JSX', async (page) => {
    // the import is a new artboard; the pasted <div> is its first child
    const box = (id) => page.evaluate((id) => { const a = Folio.store.get(id); const n = a && a.children.length ? Folio.store.get(a.children[0]) : a; return n && { w: Math.round(n.width), fill: n.style.fills[0] && n.style.fills[0].color }; }, id);
    const jsx = '<div className="w-80 h-10 bg-[#ff0000]"></div>';
    // paste from a code editor: highlighted markup in text/html, the JSX itself in text/plain
    const pasted = await page.evaluate(async (jsx) => { Folio.store.select([]); const r = await Folio.importer.pasteHtml('<pre><span style="color:#c678dd">&lt;div</span> className=…</pre>', { text: jsx }); return r && r.rootId; }, jsx);
    ok(pasted && JSON.stringify(await box(pasted)) === JSON.stringify({ w: 320, fill: '#ff0000' }), 'paste: JSX text wins over highlighted HTML', await box(pasted));
    // the File → Import HTML… box
    await page.evaluate(() => { Folio.store.select([]); Folio.importer.open(); });
    await page.fill('.im-code', jsx.replace('ff0000', '00ff00'));
    await page.click('.im-foot .f-btn--primary');
    await page.waitForFunction(() => !document.querySelector('.im-modal'), null, { timeout: 30000 });
    const boxed = await page.evaluate(() => Folio.store.selection[0]);
    ok(JSON.stringify(await box(boxed)) === JSON.stringify({ w: 320, fill: '#00ff00' }), 'Import box: JSX is imported as JSX', await box(boxed));
    // a full HTML page stays HTML even when a script mentions className
    const page2 = await page.evaluate(async () => { Folio.store.select([]); const r = await Folio.importer.pasteHtml('<!doctype html><html><body><div style="width:50px;height:50px;background:#0000ff"></div><script>el.className = "x"</script></body></html>'); return r && r.rootId; });
    const kid = await page.evaluate((id) => { const n = Folio.store.get(id); const k = n.children.length ? Folio.store.get(n.children[0]) : n; return { w: Math.round(k.width), fill: k.style.fills[0] && k.style.fills[0].color }; }, page2);
    ok(kid.w === 50 && kid.fill === '#0000ff', 'an HTML page is still imported as HTML', kid);
  }],
]);
