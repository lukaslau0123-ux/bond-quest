// Compare the local build with the live GitHub Pages copy, ignoring only the
// build stamp and line-ending style. A byte-identical body means the deploy
// shipped exactly what verify.mjs signed off on.
const fs = require('fs');
const https = require('https');

function get(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'bq-check', 'Cache-Control': 'no-cache' } }, (res) => {
      if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    }).on('error', reject);
  });
}

function normalise(s) {
  return s.replace(/\r\n/g, '\n').replace(/<!-- build:[^>]*-->/, '<!-- build -->');
}

(async () => {
  const local = fs.readFileSync('index.html', 'utf8');
  const live = await get('https://lukaslau0123-ux.github.io/bond-quest/?cb=' + Date.now());
  const a = normalise(local);
  const b = normalise(live);
  console.log('local chars: ' + a.length);
  console.log('live  chars: ' + b.length);
  console.log('identical apart from build stamp: ' + (a === b));
  if (a !== b) {
    const min = Math.min(a.length, b.length);
    for (let i = 0; i < min; i++) {
      if (a[i] !== b[i]) {
        console.log('first diff at ' + i);
        console.log('  local: ' + JSON.stringify(a.slice(i - 60, i + 90)));
        console.log('  live : ' + JSON.stringify(b.slice(i - 60, i + 90)));
        break;
      }
    }
  }
  const stamp = (s) => (s.match(/build: ([^|]+)\|/) || [])[1];
  console.log('local stamp: ' + (stamp(local) || '').trim());
  console.log('live  stamp: ' + (stamp(live) || '').trim());
})();
