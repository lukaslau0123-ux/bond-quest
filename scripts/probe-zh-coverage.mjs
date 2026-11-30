(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
    const B = window.__bq;
    if (!B) return { err: 'no __bq' };
    const $ = (s) => document.querySelector(s);

    /* A fresh profile boots in English: the language lives in localStorage and
       defaults to 'en', so a URL hash does nothing. Flip it before measuring,
       otherwise every English string looks like a missing translation. */
    if (!document.body.classList.contains('lang-zh')) { B.toggleLanguage(); await sleep(400); }
    const zhOn = document.body.classList.contains('lang-zh');

    /* A Chinese player must never be handed an English-only line. CJK presence
       is the cheap objective test: every one of these strings is supposed to
       carry a zh twin, so zero CJK characters means the twin is missing. */
    const CJK = /[\u4e00-\u9fff]/;
    const KIND = { LOOK: 'comp', TRACE: 'ebeh', CONCLUDE: 'bond', COUNT: 'pairs', COMPARE: 'structure' };
    const readStep = () => {
      const el = $('.lessonObjective');
      if (!el) return { step: 0, kind: null };
      const t = el.textContent || '';
      const m = t.match(/STEP\s*(\d+)/i);
      let kind = null;
      for (const k of Object.keys(KIND)) if (new RegExp(k + '(?![A-Z])').test(t)) { kind = KIND[k]; break; }
      return { step: m ? Number(m[1]) : 0, kind };
    };

    const ids = Object.keys(B.COMP);
    const bad = [];
    const seenKinds = {};

    for (const id of ids) {
      const c = B.COMP[id];
      const node = B.NODES.find((n) => n.compound === id) || { id: 'aud-' + id, compound: id, pairs: c.pairs };
      B.openDialog(Object.assign({ pairs: c.pairs }, node));
      await sleep(420);

      for (let guard = 0; guard < 10; guard++) {
        const at = readStep();
        if (!at.step || !at.kind) break;
        const tag = `${id}/${at.kind}`;
        const qEl = $('.dlgQuestion') || $('.lessonObjective') && $('.lessonObjective').parentElement;
        const prompt = ($('.dlgQ') || $('.questionText') || {}).textContent || '';
        if (prompt && !CJK.test(prompt)) bad.push({ at: tag, what: 'prompt', text: prompt.slice(0, 60) });

        if (at.kind === 'pairs') {
          seenKinds[at.kind] = (seenKinds[at.kind] || 0) + 1;
          const lab = [...document.querySelectorAll('.pairLabel, .pairRow label, #electronTotal')].map((x) => x.textContent || '').join(' ');
          if (lab && !CJK.test(lab)) bad.push({ at: tag, what: 'pairsLabels', text: lab.slice(0, 60) });
          $('#pairLone').value = String(c.pairs.lone);
          $('#pairBond').value = String(c.pairs.bond);
          $('#pairLone').dispatchEvent(new Event('input', { bubbles: true }));
          $('#pairGo').click();
          await sleep(280);
        } else {
          seenKinds[at.kind] = (seenKinds[at.kind] || 0) + 1;
          const opts = [...document.querySelectorAll('#dlgOpts .opt')];
          for (const o of opts) {
            const t = (o.textContent || '').replace(/^[A-D]\s*/, '').trim();
            if (t && !CJK.test(t)) bad.push({ at: tag, what: 'option', text: t.slice(0, 60) });
          }
          /* Structure answers are found by trial: the card marks no correct flag
             in the DOM, so click until the feedback shows a tick. */
          let done = false;
          for (const o of opts) {
            o.click();
            await sleep(170);
            if (/✓/.test(($('#dlgFb') || {}).textContent || '')) { done = true; break; }
            const retry = [...document.querySelectorAll('#dialogActions button')].find((b) => !b.classList.contains('primary'));
            if (retry) { retry.click(); await sleep(160); }
          }
          if (!done) break;
        }
        await sleep(160);
        const next = $('#dialogActions .primary');
        if (!next) break;
        next.click();
        await sleep(300);
      }
      const close = $('#dialogCloseBtn');
      if (close) close.click();
      await sleep(260);
    }
    return { zhOn, compounds: ids.length, seenKinds, badCount: bad.length, bad: bad.slice(0, 12) };
  } catch (e) { return { err: String((e && e.message) || e), stack: String((e && e.stack) || '').split('\n').slice(0, 4) }; }
})();
