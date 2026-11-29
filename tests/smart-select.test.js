// Smart click selection (SPEC "Interaction rules", v0.13): a click selects what you can see, not the
// invisible layout wrapper around it. Real mouse clicks on the canvas. Run: node tests/smart-select.test.js
const { run, ok } = require('./harness');

// artboard (fill) › Hero (no look) › Body (no look) › Actions (no look) › Button (fill) › Label (text)
//                                   › Statement (text)
//               › Card (fill) › Card text (text)
//                             › Chip (fill) › Chip text (text)
const FIXTURE = {
  type: 'frame', name: 'Page', x: 0, y: 0, width: 800, sizing: { w: 'fixed', h: 'hug' },
  layout: { mode: 'flex', direction: 'column', gap: 40, padding: [40, 40, 40, 40] },
  style: { fills: [{ type: 'solid', color: '#fafaf8' }] },
  children: [
    { type: 'frame', name: 'Hero', style: { fills: [] }, sizing: { w: 'fill', h: 'hug' }, layout: { mode: 'flex', direction: 'column', gap: 24 }, children: [
      { type: 'frame', name: 'Body', style: { fills: [] }, sizing: { w: 'fill', h: 'hug' }, layout: { mode: 'flex', direction: 'column', gap: 24 }, children: [
        { type: 'text', name: 'Statement', sizing: { w: 'fill', h: 'hug' }, text: { content: 'One person designs it.', size: 48 } },
        { type: 'frame', name: 'Actions', style: { fills: [] }, sizing: { w: 'fill', h: 'hug' }, layout: { mode: 'flex', direction: 'row' }, children: [
          { type: 'frame', name: 'Button', sizing: { w: 'hug', h: 'hug' }, layout: { mode: 'flex', direction: 'row', padding: [18, 28, 18, 28] }, style: { fills: [{ type: 'solid', color: '#2f5bff' }] },
            children: [{ type: 'text', name: 'Label', text: { content: 'Tell us what you are launching', size: 18, color: '#ffffff' } }] },
        ] },
      ] },
    ] },
    { type: 'frame', name: 'Card', sizing: { w: 'fill', h: 'hug' }, layout: { mode: 'flex', direction: 'column', padding: [48, 48, 48, 48] }, style: { fills: [{ type: 'solid', color: '#0a0a0a' }] },
      children: [{ type: 'text', name: 'Card text', text: { content: 'Ink block', size: 24, color: '#ffffff' } },
        { type: 'frame', name: 'Chip', sizing: { w: 'hug', h: 'hug' }, layout: { mode: 'flex', padding: [8, 12, 8, 12] }, style: { fills: [{ type: 'solid', color: '#2f5bff' }] },
          children: [{ type: 'text', name: 'Chip text', text: { content: 'New', size: 14, color: '#ffffff' } }] }] },
  ],
};

// Wrappers carry no fill, as frames made by the AI tools do (buildFromTree alone would paint them white).
/** Fresh fixture, zoomed to fit; returns name → id. */
async function setup(page) {
  return page.evaluate(async (tree) => {
    const S = Folio.store;
    S.select([]);
    const root = S.buildFromTree(tree);
    S.commit('fixture');
    Folio.canvas.zoomToFit([root.id]);
    await new Promise((r) => setTimeout(r, 300));
    const ids = {};
    [root.id, ...S.descendants(root.id)].forEach((id) => (ids[S.get(id).name] = id));
    return ids;
  }, FIXTURE);
}

/** Screen point inside a layer: its centre, or a point `inset` px in from its top-left corner. */
const point = (page, id, inset) => page.evaluate(([id, inset]) => {
  const r = Folio.render.el(id).getBoundingClientRect();
  return inset == null ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : { x: r.x + inset, y: r.y + inset };
}, [id, inset]);
const selected = (page) => page.evaluate(() => Folio.store.selection.map((id) => Folio.store.get(id).name));

run([
  ['a click selects what you can see, skipping invisible wrappers', async (page) => {
    const ids = await setup(page);
    const btn = await point(page, ids['Label']);
    await page.mouse.click(btn.x, btn.y);
    ok(JSON.stringify(await selected(page)) === '["Button"]', 'clicking the button selects the button, not "Hero"', await selected(page));
    await page.keyboard.press('Escape');
    const st = await point(page, ids['Statement']);
    await page.mouse.click(st.x, st.y);
    ok(JSON.stringify(await selected(page)) === '["Statement"]', 'clicking a heading selects the heading', await selected(page));
    const card = await point(page, ids['Card'], 12); // the card's padding, not its text
    await page.mouse.click(card.x, card.y);
    ok(JSON.stringify(await selected(page)) === '["Card"]', 'clicking a filled block selects the block', await selected(page));
  }],

  ['clicking a selected layer again goes one visible level deeper', async (page) => {
    const ids = await setup(page);
    const p = await point(page, ids['Label']);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(400); // not a double-click
    await page.mouse.click(p.x, p.y);
    ok(JSON.stringify(await selected(page)) === '["Label"]', 'second click selects the label inside the button', await selected(page));
    await page.keyboard.press('Escape');
    ok(JSON.stringify(await selected(page)) === '["Button"]', 'Esc steps back up to the button', await selected(page));
  }],

  ['dragging a selected layer still moves that layer', async (page) => {
    const ids = await setup(page);
    const p = await point(page, ids['Label']);
    await page.mouse.click(p.x, p.y); // selects Button
    await page.waitForTimeout(400);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 30, p.y + 4, { steps: 5 });
    await page.mouse.up();
    ok(JSON.stringify(await selected(page)) === '["Button"]', 'a drag on the selected button keeps the button selected', await selected(page));
  }],

  ['double-click edits a button label; Cmd-click still goes deepest', async (page) => {
    const ids = await setup(page);
    const p = await point(page, ids['Label']);
    await page.mouse.dblclick(p.x, p.y);
    const editing = await page.evaluate(() => Folio.store.editingTextId && Folio.store.get(Folio.store.editingTextId).name);
    ok(editing === 'Label', 'double-clicking the button text starts editing it', editing);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.mouse.click(10, 10); // empty canvas clears
    await page.keyboard.down('Meta');
    await page.mouse.click(p.x, p.y);
    await page.keyboard.up('Meta');
    ok(JSON.stringify(await selected(page)) === '["Label"]', 'Cmd-click selects the deepest layer', await selected(page));
  }],

  ['double-click edits any text, however many filled layers sit around it', async (page) => {
    const ids = await setup(page);
    const p = await point(page, ids['Chip text']);
    await page.mouse.dblclick(p.x, p.y);
    const editing = await page.evaluate(() => Folio.store.editingTextId && Folio.store.get(Folio.store.editingTextId).name);
    ok(editing === 'Chip text', 'one double-click edits text inside a chip inside a card', editing);
    await page.keyboard.press('Escape');

    // the same inside a component instance: the edit becomes an override, the copy stays linked
    const inst = await page.evaluate(([btn, card]) => {
      const C = Folio.components;
      const id = C.createInstance(C.create([btn]).id, { parentId: card });
      Folio.store.commit('fixture');
      return id;
    }, [ids['Button'], ids['Card']]);
    await page.waitForTimeout(200);
    const label = await page.evaluate((id) => Folio.store.descendants(id).find((d) => Folio.store.get(d).type === 'text'), inst);
    const q = await point(page, label);
    await page.mouse.dblclick(q.x, q.y);
    ok(await page.evaluate(() => Folio.store.editingTextId) === label, 'one double-click edits text inside an instance');
    await page.keyboard.press('Meta+A');
    await page.keyboard.type('Book a call');
    await page.keyboard.press('Escape');
    const after = await page.evaluate(([i, l]) => ({ linked: !!Folio.store.get(i).instance, text: Folio.store.get(l).text.content }), [inst, label]);
    ok(after.linked && after.text === 'Book a call', 'the instance keeps its link and shows the new text', after);
  }],

  ['the inspector shows the layer path, and a crumb selects that layer', async (page) => {
    const ids = await setup(page);
    await page.evaluate((id) => Folio.store.select([id]), ids['Label']);
    await page.waitForSelector('.ins-path button');
    const crumbs = await page.$$eval('.ins-path button', (bs) => bs.map((b) => b.textContent));
    ok(JSON.stringify(crumbs) === JSON.stringify(['Page', 'Hero', 'Body', 'Actions', 'Button', 'Label']), 'path from artboard to the selection', crumbs);
    await page.click('.ins-path button:text-is("Hero")');
    ok(JSON.stringify(await selected(page)) === '["Hero"]', 'clicking a crumb selects that layer', await selected(page));
  }],
]);
