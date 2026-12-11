(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (id) => document.getElementById(id);
  for (let i = 0; i < 200 && !(window.__bq && window.__bq.tut); i++) await sleep(100);
  const b = $('startBtn'); if (b) b.click();
  await sleep(2600);
  try { window.__bq.tut.skip(true); } catch (e) { }
  await sleep(400);
  window.__bq.openDialog(window.__bq.NODES.find((n) => n.compound === 'nacl') || window.__bq.NODES[0]);
  await sleep(800);
  const bodyTextBefore = document.querySelector('#dialogModal .modalBody').innerText;
  $('dialogHintBtn').click();
  await sleep(800);
  const bodyTextAfter = document.querySelector('#dialogModal .modalBody').innerText;
  // diff: what got appended
  let i = 0; while (i < bodyTextBefore.length && bodyTextBefore[i] === bodyTextAfter[i]) i++;
  const added = bodyTextAfter.slice(i).replace(/\s+/g, ' ').trim();

  const headKids = Array.from(document.querySelector('#dialogModal .modalHead').children).map((k) => { const r = k.getBoundingClientRect(); return { cls: (k.className || k.tagName).toString().slice(0, 28), h: Math.round(r.height) }; });
  const cardTitle = (document.querySelector('#dialogModal .modalTitle, #dialogModal .modalHead b') || {}).innerText;
  const chapter = (document.querySelector('#npcChapter') || {}).innerText;
  return { addedHint: added.slice(0, 400), headKids, cardTitle, chapter, headText: document.querySelector('#dialogModal .modalHead').innerText.replace(/\s+/g,' ').slice(0, 300) };
})();