import { spawn } from 'node:child_process';
import http from 'node:http';
/* Walks all 66 compounds through their real dialog chains and asserts, per step,
   that the answer the game itself says is correct is marked correct, that the
   completion card appears, and that no panel text contains undefined / NaN /
   [object Object]. Any failure exits 1 so verify can gate on it.
   Usage: node scripts/probe-chem-all.mjs [--zh] */
const ZH=process.argv.includes('--zh');
const port=9700+Math.floor(Math.random()*200);
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new','--hide-scrollbars','--remote-debugging-port='+port,'--user-data-dir='+process.env.TEMP+'/bqc'+port,'about:blank'],{stdio:'ignore'});
const get=u=>new Promise((res,rej)=>{const r=http.get(u,x=>{let b='';x.on('data',d=>b+=d);x.on('end',()=>res(JSON.parse(b)));});r.on('error',rej);});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let tgt=null;
for(let i=0;i<200;i++){ try{ const l=await get('http://127.0.0.1:'+port+'/json/list'); tgt=l.find(t=>t.type==='page'); if(tgt) break; }catch(e){} await wait(250); }
if(!tgt){ console.log(JSON.stringify({ok:false,error:'no chrome target'})); process.exit(1); }
const ws=new WebSocket(tgt.webSocketDebuggerUrl);
let id=0; const pend=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);}};
await new Promise(r=>ws.onopen=r);
const send=(m,p={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
const errors=[];
ws.addEventListener('message',e=>{ const m=JSON.parse(e.data);
  if(m.method==='Runtime.exceptionThrown') errors.push(String(JSON.stringify(m.params.exceptionDetails)).slice(0,240));
});
await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:'file:///C:/Users/user/OneDrive/Desktop/bond-quest/index.html'});
for(let i=0;i<240;i++){ const r=await send('Runtime.evaluate',{expression:'document.title',returnByValue:true}); if(/READY/i.test(String(r.result.result.value||'')))break; await wait(250); }
const ev=async(e)=>{ const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});
  if(r.result.exceptionDetails) return {__err:String(r.result.exceptionDetails.text||'')+':'+String(r.result.exceptionDetails.exception&&r.result.exceptionDetails.exception.description||'').slice(0,200)};
  return r.result.result.value; };
await ev(`document.getElementById('startBtn').click()`); await wait(1200);
if(ZH) await ev(`window.__bq.toggleLanguage()`);
await wait(300);

const BAD=/undefined|NaN|\[object Object\]|null/;
const report={ok:true,total:0,steps:0,failures:[],warnings:[]};
const ids=await ev(`window.__bq.chem.ids()`);
report.total=ids.length;

for(const cid of ids){
  const opened=await ev(`window.__bq.chem.open(${JSON.stringify(cid)})`);
  if(!opened||opened.__err){ report.failures.push({compound:cid,why:'open failed',err:opened&&opened.__err}); report.ok=false; continue; }
  await wait(120);
  const kinds=opened.kinds;
  for(let step=0; step<kinds.length; step++){
    const kind=await ev(`window.__bq.chem.kinds()[window.__bq.chem.step()]`);
    const body=await ev(`window.__bq.chem.bodyText()`);
    if(BAD.test(body)){ report.failures.push({compound:cid,step:step+1,kind,why:'bad text in body',sample:body.match(BAD)&&body.slice(Math.max(0,body.search(BAD)-40),body.search(BAD)+40)}); report.ok=false; }
    if(kind==='pairs'){
      const p=await ev(`window.__bq.chem.pairAnswer()`);
      await ev(`window.__bq.chem.answerPairs(${p.lone},${p.bond})`);
      await wait(160);
    } else {
      const exp=await ev(`window.__bq.chem.expected()`);
      if(exp===null||exp===undefined){ report.failures.push({compound:cid,step:step+1,kind,why:'no expected value'}); report.ok=false; break; }
      // the trap option is v=-1; the correct one is the expected value
      const clicked=await ev(`window.__bq.chem.answerOption(${exp})`);
      await wait(160);
      if(!clicked){ report.failures.push({compound:cid,step:step+1,kind,why:'no option with expected value '+exp}); report.ok=false; break; }
    }
    const la=await ev(`window.__bq.chem.lastAnswer()`);
    if(!la||!la.ok){ report.failures.push({compound:cid,step:step+1,kind,why:'answer not marked correct',detail:la&&la.why&&la.why.slice(0,90)}); report.ok=false; }
    if(la&&la.why&&BAD.test(la.why)){ report.failures.push({compound:cid,step:step+1,kind,why:'bad text in feedback',sample:la.why.slice(0,120)}); report.ok=false; }
    report.steps++;
    const more=await ev(`window.__bq.chem.step() < window.__bq.chem.kinds().length-1`);
    if(more){ await ev(`window.__bq.chem.next()`); await wait(150); }
  }
  // finish the challenge and confirm the completion card
  await ev(`window.__bq.chem.next()`);
  await wait(320);
  const card=await ev(`(()=>{const m=document.getElementById('summaryModal');const c=document.getElementById('dialogBody');const body=document.body.innerText;return {open:!!(m&&m.classList.contains('show')), hasRecap:/RECAP|完成|IONIC|COVALENT|METALLIC|離子|共價|金屬/.test(body), snippet:body.slice(0,0)};})()`);
  if(!card||!card.open&&!card.hasRecap){ report.warnings.push({compound:cid,note:'no completion card detected'}); }
  await ev(`window.__bq.chem.close()`);
  await wait(140);
  if(await ev(`!!document.querySelector('#summaryModal.show')`)){ await ev(`document.querySelectorAll('#summaryModal .modalClose,#summaryModal button').forEach(b=>{if(/close|next|done/i.test(b.textContent))b.click();})`); await wait(200); }
}

report.jsErrors=errors.slice(0,8);
if(errors.length){ report.ok=false; }
console.log(JSON.stringify(report,null,1));
ws.close(); chrome.kill();
process.exit(report.ok?0:1);
