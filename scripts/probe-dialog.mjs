// What the training question screen actually shows, and how much room is left
// on it. Dumps the dialog markup skeleton, the clue block, the option list, and
// the geometry of every child so a content addition has a measured budget.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const out = { vw: innerWidth, vh: innerHeight };

    window.__bq.tut.show(4);
    await sleep(80);
    const node = window.__bq.NODES.filter((n) => n.main)[0];
    window.__bq.openDialog(node);
    await sleep(420);

    const r = (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), Math.round(b.left), Math.round(b.right), Math.round(b.height), Math.round(b.width)].join(','); };
    const box = document.querySelector('.modal.show') || document.getElementById('dlg');
    out.found = !!box;
    out.ids = Array.from(document.querySelectorAll('[id]')).map((e) => e.id).filter((i) => /dlg|dialog|modal|clue|opt/i.test(i)).slice(0, 40);
    if (box) {
      out.box = { cls: box.className, id: box.id, geo: r(box), sh: box.scrollHeight, ch: box.clientHeight };
      out.kids = Array.from(box.querySelectorAll('*'))
        .slice(0, 45)
        .map((el) => el.tagName + '|' + (el.className || '') + '|' + getComputedStyle(el).fontSize + '|' + r(el) + '|' + (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 55));
    }
    out.bodyClass = document.body.className;
    return JSON.stringify(out);
  } catch (e) {
    return JSON.stringify({ err: e.message, stack: String(e.stack).split('\n')[1] || '' });
  }
})()
