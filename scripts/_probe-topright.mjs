/* What is actually painted in the top-right strip, element by element? */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const s = document.getElementById('startBtn'); if (s) s.click();
    await sleep(1600);
    const out = [];
    document.querySelectorAll('body *').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      if (r.top > 60 || r.left < 1000) return;
      const t = (el.textContent || '').trim();
      if (!t || t.length > 20) return;
      if (el.children.length) return;
      out.push({ tag: el.tagName, id: el.id, cls: el.className, text: t, x: Math.round(r.left), y: Math.round(r.top) });
    });
    const auths = Array.from(document.querySelectorAll('#authBtn')).map((b) => {
      const r = b.getBoundingClientRect();
      return { id: b.id, text: b.textContent.trim(), x: Math.round(r.left), y: Math.round(r.top), parent: b.parentElement && b.parentElement.id };
    });
    return { strip: out, auths: auths, topbarHTML: document.getElementById('topbar').innerHTML.length };
  } catch (e) { return { err: String(e) }; }
})();
