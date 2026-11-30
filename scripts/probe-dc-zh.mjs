(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    if (!document.body.classList.contains('lang-zh')) { B.toggleLanguage(); await sleep(400); }
    const $ = (s) => document.querySelector(s);
    const CJK = /[\u4e00-\u9fff]/;

    /* An untouched chest is already wrong in several ways at once, so pressing
       Check on an empty diagram exercises every error card in one shot. */
    const out = [];
    for (const dcId of ['dc-nacl', 'dc-hcl', 'dc-ch4']) {
      const node = B.NODES.find((n) => n.dc === dcId);
      if (!node) { out.push({ dcId, err: 'no node' }); continue; }
      B.interact && 0;
      B.openDotCross(node);
      await sleep(600);
      const check = [...document.querySelectorAll('#dotcrossModal button')].find((b) => /Check|檢查/.test(b.textContent || ''));
      if (!check) { out.push({ dcId, err: 'no check button' }); continue; }
      check.click();
      await sleep(500);
      const fb = $('#dcFeedback');
      const txt = (fb && fb.textContent) || '';
      const cards = [...document.querySelectorAll('#dcFeedback .wx')].map((c) => ({
        title: ((c.querySelector('.wxTitle') || {}).textContent || '').trim(),
        you: ((c.querySelector('.wxTag.you') && c.querySelector('.wxTxt')) || {}).textContent || '',
      }));
      out.push({
        dcId,
        shown: !!(fb && fb.className.includes('show')),
        cjk: CJK.test(txt),
        len: txt.replace(/\s+/g, ' ').trim().length,
        cardCount: cards.length,
        titles: cards.map((c) => c.title).slice(0, 6),
        anyLatinOnlyCard: cards.filter((c) => !CJK.test(c.you) && c.you.replace(/[A-Za-z0-9+\-−\s()[\]]/g, '').length === 0).length,
        sample: txt.replace(/\s+/g, ' ').trim().slice(0, 220),
      });
      const close = [...document.querySelectorAll('#dotcrossModal button, .modal button')].find((b) => /Close|關閉|Back/.test(b.textContent || ''));
      if (close) close.click();
      await sleep(400);
    }
    return { rows: out };
  } catch (e) { return { err: String((e && e.message) || e), stack: String((e && e.stack) || '').split('\n').slice(0, 4) }; }
})();
