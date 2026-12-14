/* ============================================================
   Bond Quest — world engine (Three.js r128, UMD global THREE)
   ============================================================ */

const WORLD = (function () {
  let renderer, scene, camera, sun, hemi, ambient;
  let terrain, water;
  let player, playerBody;
  let limbs = { arms: [], legs: [], torso: null, cape: null };
  let vy = 0, onGround = true, walkPhase = 0, everLocked = false;
  /* Why look-availability is tracked at all: the tutorial tells a first-timer
     to "click once, then move the mouse". In a browser that refuses pointer
     lock (an embedded frame, a sandboxed preview, a permission prompt the
     player dismissed) that instruction is a dead end - the drag fallback works
     but nothing on screen says so. `lockState` records what actually happened
     so the banner can switch to the route that is known to work:
     'unknown' (never asked yet) | 'locked' | 'dragging' (lock failed or was
     refused) | 'touch'. */
  let lockState = 'unknown';
  let lockListeners = [];
  let clock;
  let keys = Object.create(null);
  let locked = false;
  let yaw = 0, pitch = 0.31, camDist = 10.5;
  let velocity = new THREE.Vector3();
  let pointerDown = false, lastPX = 0, lastPY = 0;
  // 觸控：搖桿向量、指標追蹤、跳躍佇列、互動回呼
  let touchMode = false;
  let stickX = 0, stickY = 0, stickId = null, stickCX = 0, stickCY = 0, stickRadius = 42;
  let touchJump = false, lookId = null, interactHandler = null;
  let primaryHandler = null;   // left-mouse attack callback (set by game.js)
  let nodes = [];
  let zoneNow = 'A';
  let elapsed = 0;
  const colliders = [];
  /* Boss arenas. The two field bosses sit at hand-placed coordinates, but tree
     scattering only avoided quest nodes and waypoints — so both arenas grew a
     forest inside them and the boss fought the player among trunks. Reserve a
     clearing around each boss spawn before scattering. */
  const BOSS_ARENAS = [
    { id: 'golem', x: -76, z: 82, r: 17 },
    { id: 'hydra', x: 74, z: -92, r: 17 },
    /* Nudged off the wp6 altar crystal at (84,66): the boss is 1.8 m wide and
       used to get stuck behind that collider, so it never closed to melee range
       and its charge attack never fired. */
    { id: 'tyrant', x: 90, z: 74, r: 17 },
    /* Three more guardians, one pair per bond family, each in its own clearing
       at the far corner of the zone it belongs to. */
    { id: 'warden', x: -132, z: -118, r: 17 },
    { id: 'chimera', x: 124, z: -124, r: 17 },
    { id: 'colossus', x: -130, z: 126, r: 17 }
  ];
  /* One set-piece landmark per region. Declared up here because scatter() runs
     before the landmarks are built and has to keep their clearings empty: a
     monument behind six pines and a boulder is not a landmark, and that is
     exactly what the first version looked like. */
  const LANDMARK_SITES = [
    { zone: 'A', x: -82, z: -22, r: 16 },
    { zone: 'B', x: 34, z: -94, r: 18 },
    { zone: 'C', x: -103, z: 44, r: 15 },
    { zone: 'D', x: 16, z: 44, r: 15 }
  ];
  const nodeMeshes = new Map();
  let windmillRotor;
  const TOWN = { left: -29, right: 29, front: -3, back: -46, elevation: 0.6 };

  function townDistance(x, z) {
    return Math.hypot(Math.max(0, TOWN.left - x, x - TOWN.right),
      Math.max(0, TOWN.back - z, z - TOWN.front));
  }
  let sky = null, rim = null, fireflies = null, ffBase = null;

  /* ============ combat / reward loop state ============ */
  const enemies = [];                 // active enemy records
  const fx = [];                      // transient visual effects
  const projectiles = [];             // travelling skill bolts
  const arrows = [];
  /* Enemy bolts. `spit` breeds fire one of these instead of swinging, so a
     ranged breed can hurt you from outside your sword reach. Same collision
     rules as the player's arrows, but they test against the player capsule. */
  const enemyShots = [];                  // the bow's real arrows: they carry the damage
  let shakeT = 0, shakeAmp = 0;       // camera shake on impacts
  let trailClock = 0;                  // zone-element trail emitter
  const ZONE_TRAIL = { A: 0x3fd8ff, B: 0x5fd0a8, C: 0xffc85f, D: 0xc6a7ff };
  let bondTrial = null;
  let bondTrialHooks = null;
  let dustTimer = 0;                  // footstep dust cadence
  let weaponGroup = null;             // current weapon model attached to hand
  let weaponId = 'sword';
  let charId = 'lyra';
  let skinId = 'default';
  let attackAnim = null;              // { t, dur, style } active attack pose
  let combatHooks = { onHit: null, onKill: null, onHurt: null, onDamage: null, onReaction: null, onLeech: null, onWard: null };  // set by game.js
  let combatEnabled = false;
  let hitStopT = 0;
  /* Support characters have no health pool to restore, so their "heal" is a
     ward: a short window in which incoming hits are ignored. Ticked in
     update(); read by every enemy damage site. */
  let playerWardT = 0;
  let dashT = 0, dashIFrames = 0, dashDX = 0, dashDZ = 0, dashCd = 0;
  /* Seconds between the end of one dodge and the start of the next. 0.24 s of
     movement plus 0.5 s of invulnerability per press is already a strong
     answer to a telegraphed slam; without a cooldown it is also the only answer,
     because a player can hold shift and never be hittable. The cooldown is what
     makes the dodge a decision. */
  const DASH_CD = 1.5;
  const trialTriggerRadius = 2.0;
  let fxGlow = null;
  let charMats = null;                // character material set for live re-skinning
  let skirtGrpRef = null;             // skirt group — hidden for male characters
  let companions = [];                // AI party followers [{ id, group, weaponId, atkCd, homeOffset }]
  let bossEnemy = null;               // active boss (kept for legacy HUD)
  const bossEnemies = [];              // optional multi-boss encounters

  function toonGradient(steps) {
    const data = new Uint8Array(steps * 4);
    for (let i = 0; i < steps; i++) {
      const v = Math.round(255 * (i + 1) / steps);
      data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
    }
    const t = new THREE.DataTexture(data, steps, 1, THREE.RGBAFormat);
    t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false; t.needsUpdate = true;
    return t;
  }
  const TOON = toonGradient(4);
  function animeToonMaterial(options) {
    const source = options || {};
    const params = Object.assign({}, source);
    const rimColor = new THREE.Color(params.rimColor == null ? 0xbfe8ff : params.rimColor);
    const rimStrength = params.rimStrength == null ? 0.24 : params.rimStrength;
    /* Height fog: density is multiplied by exp((fogBase - worldY) * falloff).
       Base lowered from 7.0 to 4.2 so distant peaks keep aerial perspective
       without the low ground taking the heaviest haze. Scope, measured rather
       than assumed: at fogDensity 0.0048 the fog term on the foreground lawn
       (fogDepth ~20) is only ~1.4%, so this changes the far field and does NOT
       explain the pale foreground - that comes from the ground albedo itself
       (see the zone palette in data.js). Confirmed by capture: p10/p50/p90
       133.7/164.3/216.6 -> 130.7/157.6/216.3, i.e. a small global shift. */
    const fogBase = params.fogBase == null ? 4.2 : params.fogBase;
    const fogFalloff = params.fogFalloff == null ? 0.055 : params.fogFalloff;
    const wind = !!params.wind;
    const flatShading = !!params.flatShading;
    /* `double` is this module's shorthand for a two-sided plane (banners,
       cloth). MeshToonMaterial has no such option, so it used to be forwarded
       verbatim and only ever produced a console warning - the banners stayed
       single-sided. Translate it to the real property. */
    const doubleSide = !!params.double;
    delete params.rimColor;
    delete params.rimStrength;
    delete params.fogBase;
    delete params.fogFalloff;
    delete params.wind;
    delete params.flatShading;
    delete params.double;
    if (!params.gradientMap) params.gradientMap = TOON;

    const material = new THREE.MeshToonMaterial(params);
    if (doubleSide) material.side = THREE.DoubleSide;
    material.flatShading = flatShading;
    material.userData.windTime = wind ? { value: 0 } : null;
    material.onBeforeCompile = function (shader) {
      shader.uniforms.uAnimeRimColor = { value: rimColor };
      shader.uniforms.uAnimeRimStrength = { value: rimStrength };
      shader.uniforms.uAnimeFogBase = { value: fogBase };
      shader.uniforms.uAnimeFogFalloff = { value: fogFalloff };
      if (wind) shader.uniforms.uAnimeWindTime = material.userData.windTime;

      shader.vertexShader = shader.vertexShader.replace(
        'void main() {',
        'varying float vAnimeWorldY;\n' +
        (wind ? 'uniform float uAnimeWindTime;\n' : '') +
        'void main() {'
      );
      if (wind) {
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          [
            'vec3 transformed = vec3( position );',
            '#ifdef USE_INSTANCING',
            '  float animeBlade = smoothstep( 0.0, 0.78, position.y );',
            '  vec3 animeRoot = instanceMatrix[ 3 ].xyz;',
            '  float animeWave = sin( uAnimeWindTime * 1.85 + animeRoot.x * 0.19 + animeRoot.z * 0.13 );',
            '  float animeGust = sin( uAnimeWindTime * 0.73 + animeRoot.x * 0.047 - animeRoot.z * 0.061 );',
            '  transformed.x += ( animeWave * 0.12 + animeGust * 0.07 ) * animeBlade * animeBlade;',
            '  transformed.z += ( animeGust * 0.10 - animeWave * 0.04 ) * animeBlade * animeBlade;',
            '#endif'
          ].join('\n')
        );
      }
      shader.vertexShader = shader.vertexShader.replace(
        '#include <fog_vertex>',
        '#include <fog_vertex>\n' +
        'vec4 animeLocalPosition = vec4( transformed, 1.0 );\n' +
        '#ifdef USE_INSTANCING\n' +
        '  animeLocalPosition = instanceMatrix * animeLocalPosition;\n' +
        '#endif\n' +
        'vAnimeWorldY = ( modelMatrix * animeLocalPosition ).y;'
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        'uniform vec3 uAnimeRimColor;\n' +
        'uniform float uAnimeRimStrength;\n' +
        'uniform float uAnimeFogBase;\n' +
        'uniform float uAnimeFogFalloff;\n' +
        'varying float vAnimeWorldY;\n' +
        'void main() {'
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <tonemapping_fragment>',
        [
          'float animeRim = pow( 1.0 - saturate( dot( normalize( normal ), normalize( vViewPosition ) ) ), 2.4 );',
          'gl_FragColor.rgb += uAnimeRimColor * animeRim * uAnimeRimStrength;',
          '#include <tonemapping_fragment>'
        ].join('\n')
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <fog_fragment>',
        [
          '#ifdef USE_FOG',
          '  float animeHeightDensity = exp( clamp( ( uAnimeFogBase - vAnimeWorldY ) * uAnimeFogFalloff, -1.5, 2.2 ) );',
          '  float animeFogFactor = 1.0 - exp( -fogDensity * fogDensity * fogDepth * fogDepth * animeHeightDensity );',
          '  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, saturate( animeFogFactor ) );',
          '#endif'
        ].join('\n')
      );
      material.userData.shader = shader;
    };
    material.customProgramCacheKey = function () { return 'anime-toon-height-fog-rim-' + (wind ? 'wind' : 'still'); };
    return material;
  }

  function toonMat(color, emissive, options) {
    const params = Object.assign({ color: color, gradientMap: TOON }, options || {});
    if (emissive) {
      params.emissive = emissive;
      params.emissiveIntensity = 0.55;
    }
    return animeToonMaterial(params);
  }
  function softDot(size) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d').createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    const ctx = c.getContext('2d'); ctx.fillStyle = g; ctx.fillRect(0,0,size,size);
    const t = new THREE.CanvasTexture(c); t.needsUpdate = true; return t;
  }

  const tmpV = new THREE.Vector3();
  const targetCam = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();

  const WORLD_MIN = -200, WORLD_MAX = 200, WALK_LIMIT = 190;
  const MAP_C = document.getElementById('minimap');

  /* ---------- deterministic noise ---------- */
  function hash2(ix, iz) {
    let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }
  function noise2(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
    return a * (1 - ux) * (1 - uz) + b * ux * (1 - uz) + c * (1 - ux) * uz + d * ux * uz;
  }
  function fbm(x, z) {
    let v = 0, amp = 0.5, f = 1;
    for (let i = 0; i < 4; i++) { v += noise2(x * f, z * f) * amp; amp *= 0.5; f *= 2; }
    return v;
  }
  function smoothstep(a, b, x) {
    x = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return x * x * (3 - 2 * x);
  }
  function zoneWeight(x, z, key) {
    const Z = ZONES[key];
    const d = Math.hypot(x - Z.cx, z - Z.cz);
    return 1 - smoothstep(54, 100, d);
  }

  function heightAt(x, z) {
    const wA = zoneWeight(x, z, 'A');
    const wC = zoneWeight(x, z, 'C');
    const wD = zoneWeight(x, z, 'D');
    let h = (fbm(x * 0.011 + 11.3, z * 0.011 + 7.7) - 0.5) * 9;
    h += wC * Math.pow(Math.max(0, fbm(x * 0.019, z * 0.019) - 0.40), 1.5) * 95;
    h -= wD * 1.6;
    h = h * (1 - 0.72 * wA) + wA * 0.55;
    const hub = 1 - smoothstep(16, 46, Math.hypot(x, z));
    h = h * (1 - hub) + hub * 0.6;
    const edge = Math.max(
      smoothstep(150, 196, Math.abs(x)),
      smoothstep(150, 196, Math.abs(z))
    );
    h += edge * 26;
    return THREE.MathUtils.lerp(TOWN.elevation, h, smoothstep(4, 17, townDistance(x, z)));
  }

  function zoneKeyAt(x, z) {
    let best = 'A', bestD = Infinity;
    for (const k in ZONES) {
      const Z = ZONES[k], d = Math.hypot(x - Z.cx, z - Z.cz);
      if (d < bestD) { bestD = d; best = k; }
    }
    return best;
  }
  /* The four region centres are all the same distance from the town hub, so
     the Chem Academy plaza sits exactly on the boundary between all four:
     standing still at the Academy flipped the region chip between "Ionic
     Plains" and "Covalent Forest" from one frame to the next, and the
     playtest read that as the player being in the wrong place. The LIVE
     region now needs a clear margin before it changes, so a border is
     crossed deliberately rather than by a stray step. The pure nearest-centre
     answer above still serves plant placement, which must not depend on
     where the player happens to be standing. */
  function liveZoneKey(x, z) {
    const cur = zoneNow;
    const Z = ZONES[cur];
    const curD = Z ? Math.hypot(x - Z.cx, z - Z.cz) : Infinity;
    const next = zoneKeyAt(x, z);
    if (next === cur) return cur;
    const N = ZONES[next];
    const nextD = N ? Math.hypot(x - N.cx, z - N.cz) : Infinity;
    /* 12 m of margin: neighbouring regions are about 120 m apart, so this is a
       tenth of the distance between them - far enough that a stray step cannot
       flip the label, close enough that walking at a border still crosses it. */
    return (curD - nextD > 12) ? next : cur;
  }

  /* ---------- builders ---------- */
  /* ---------- procedural surface textures ---------- */
  function makeGrainTexture(size, base, amp, cells) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const gs = cells || 8;
    const grid = [];
    for (let i = 0; i < (gs + 1) * (gs + 1); i++) grid.push(Math.random());
    const lerp = (a, b, t) => a + (b - a) * t;
    const sm = t => t * t * (3 - 2 * t);
    function noise(x, y) {
      const gx = x / size * gs, gy = y / size * gs;
      const x0 = Math.floor(gx), y0 = Math.floor(gy);
      const fx = sm(gx - x0), fy = sm(gy - y0);
      const i0 = y0 * (gs + 1) + x0;
      return lerp(
        lerp(grid[i0], grid[i0 + 1], fx),
        lerp(grid[i0 + gs + 1], grid[i0 + gs + 2], fx), fy);
    }
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = noise(x, y) * 0.62 + Math.random() * 0.38;
        const speck = Math.random() < 0.012 ? (Math.random() - 0.5) * amp * 2.6 : 0;
        const g = Math.max(0, Math.min(255, base + (v - 0.5) * amp * 2 + speck));
        const i4 = (y * size + x) * 4;
        img.data[i4] = img.data[i4 + 1] = img.data[i4 + 2] = g;
        img.data[i4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }

  function makeRockGeometry(seed) {
    const g = new THREE.IcosahedronGeometry(1, 3);
    const pos = g.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const n = v.normalize();
      const d = 1
        + 0.27 * Math.sin(n.x * 3.1 + seed) * Math.cos(n.y * 2.3 + seed * 1.7)
        + 0.17 * Math.sin(n.z * 4.2 - seed * 0.6)
        + 0.09 * Math.cos(n.x * 6.5 + n.z * 5.1 + seed)
        + 0.045 * Math.sin(n.x * 13 + n.z * 11 - n.y * 7 + seed);
      v.multiplyScalar(Math.max(0.55, d));
      v.y = Math.min(0.86 + v.x * 0.18, v.y * 0.94);
      pos.setXYZ(i, v.x, v.y, v.z);
      const layer = v.y + 0.21 * v.x - 0.12 * v.z + 0.035 * Math.sin(v.z * 10 + seed);
      const vein = Math.pow(Math.max(0, Math.cos(layer * 21 + seed)), 9);
      const shade = 0.73 + v.y * 0.105 + 0.05 * Math.sin(layer * 12 + seed);
      /* lichen / moss creeps over the upward-facing faces so boulders read as
         weathered rock instead of grey blobs. */
      const up = Math.max(0, Math.min(1, (v.y - 0.20) * 1.7));
      const moss = up * (0.45 + 0.55 * Math.max(0, Math.sin(v.x * 5.3 + v.z * 4.1 + seed * 2.0)));
      colors.set([
        shade + vein * 0.26 - moss * 0.26,
        shade * 0.98 + vein * 0.24 + moss * 0.16,
        shade * 0.94 + vein * 0.22 - moss * 0.17
      ], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }

  /* ---------- low vegetation (baked vertex colours) ---------- */

  /* merge geometries while keeping their baked vertex colours */
  function mergeColored(items) {
    const gs = items.map(function (it) {
      let g = it.g.clone();
      if (it.m) g.applyMatrix4(it.m);
      if (g.index) g = g.toNonIndexed();
      return g;
    });
    let n = 0;
    gs.forEach(function (g) { n += g.attributes.position.count; });
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let o = 0;
    gs.forEach(function (g) {
      const c = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3);
      if (g.attributes.color) col.set(g.attributes.color.array, o * 3);
      else col.fill(1, o * 3, (o + c) * 3);
      o += c;
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.computeVertexNormals();
    return out;
  }

  /* paint every vertex of a geometry with one linear colour (slight variation) */
  function paintGeometry(g, hex, vary) {
    const base = plS(hex);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    const amt = vary == null ? 0.12 : vary;
    for (let i = 0; i < n; i++) {
      const j = 1 + (Math.random() - 0.5) * amt;
      arr[i * 3] = base.r * j; arr[i * 3 + 1] = base.g * j; arr[i * 3 + 2] = base.b * j;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  }

  /* one tapered grass blade, root at the origin, tip toward +y */
  function makeBladeGeometry(o) {
    const segs = o.segs || 4, h = o.height, w = o.width, lean = o.lean || 0;
    const ang = o.angle || 0;
    const root = plS(o.root), tip = plS(o.tip);
    const dx = Math.sin(ang), dz = Math.cos(ang);
    const sx = Math.cos(ang), sz = -Math.sin(ang);
    const pos = [], col = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const half = Math.max(0.005, w * (1 - t) * (1 - t * 0.3));
      const bend = lean * h * t * t;
      const y = h * t * (1 - lean * 0.12 * t);
      pos.push(dx * bend + sx * half, y, dz * bend + sz * half);
      pos.push(dx * bend - sx * half, y, dz * bend - sz * half);
      const k = Math.pow(t, 0.7);
      const r = root.r + (tip.r - root.r) * k;
      const gg = root.g + (tip.g - root.g) * k;
      const bb = root.b + (tip.b - root.b) * k;
      col.push(r, gg, bb, r, gg, bb);
      if (i < segs) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  function makeTuftGeometry(o) {
    const blades = o.blades || 5, parts = [];
    for (let i = 0; i < blades; i++) {
      const ang = (i / blades) * Math.PI * 2 + Math.random() * 0.8;
      parts.push({
        g: makeBladeGeometry({
          angle: ang,
          height: o.height * (0.62 + Math.random() * 0.55),
          width: o.width * (0.7 + Math.random() * 0.6),
          lean: (o.spread || 0.3) * (0.5 + Math.random() * 0.9),
          segs: 4,
          root: o.root == null ? 0x1d3f1d : o.root,
          tip: o.tip == null ? 0x86cf5e : o.tip
        }),
        m: plM((Math.random() - 0.5) * 0.14, 0, (Math.random() - 0.5) * 0.14)
      });
    }
    return mergeColored(parts);
  }

  function makeFernGeometry() {
    const parts = [], fronds = 7;
    for (let i = 0; i < fronds; i++) {
      parts.push({
        g: makeBladeGeometry({
          angle: (i / fronds) * Math.PI * 2 + 0.25,
          height: 1.0 + Math.random() * 0.4,
          width: 0.15,
          lean: 0.95 + Math.random() * 0.45,
          segs: 5,
          root: 0x16301a,
          tip: 0x5fae47
        })
      });
    }
    return mergeColored(parts);
  }

  function makeMushroomGeometry(capHex) {
    const stalk = new THREE.CylinderGeometry(0.05, 0.075, 0.3, 6, 1);
    stalk.translate(0, 0.15, 0);
    paintGeometry(stalk, 0xe8dfc6, 0.10);
    const cap = new THREE.SphereGeometry(0.2, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
    cap.scale(1, 0.72, 1);
    cap.translate(0, 0.29, 0);
    paintGeometry(cap, capHex, 0.10);
    return mergeColored([{ g: stalk }, { g: cap }]);
  }

  function buildSky() {
    const geo = new THREE.SphereGeometry(360, 32, 18);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        top: { value: new THREE.Color(ZONES.A.skyTop) },
        horizon: { value: new THREE.Color(ZONES.A.skyBot).lerp(new THREE.Color(ZONES.A.skyTop), 0.16) },
        bot: { value: new THREE.Color(ZONES.A.skyBot) },
        sunColor: { value: new THREE.Color(0xffe7b0) }
      },
      vertexShader: 'varying vec3 vSkyDir; void main(){ vSkyDir = position; vec4 wp = modelMatrix * vec4(position,1.0); gl_Position = projectionMatrix * viewMatrix * wp; }',
      fragmentShader: [
        'uniform vec3 top;',
        'uniform vec3 horizon;',
        'uniform vec3 bot;',
        'uniform vec3 sunColor;',
        'varying vec3 vSkyDir;',
        'void main(){',
        '  vec3 d = normalize(vSkyDir);',
        '  float lower = smoothstep(-0.34, 0.06, d.y);',
        '  float upper = smoothstep(-0.04, 0.82, d.y);',
        '  vec3 col = mix(bot, horizon, lower);',
        '  col = mix(col, top, pow(upper, 0.72));',
        '  float haze = 1.0 - smoothstep(0.0, 0.22, abs(d.y));',
        '  col += horizon * haze * 0.12;',
        '  float sun = pow(max(dot(d, normalize(vec3(-0.42, 0.62, 0.34))), 0.0), 420.0);',
        '  float glow = pow(max(dot(d, normalize(vec3(-0.42, 0.62, 0.34))), 0.0), 18.0);',
        '  col += sunColor * (sun * 1.8 + glow * 0.16);',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n'),
      side: THREE.BackSide, depthWrite: false, fog: false
    });
    sky = new THREE.Mesh(geo, mat);
    sky.frustumCulled = false;
    scene.add(sky);
  }

  /* ---------- objective beacon ---------- */
  /* The marker is a wayfinding aid, not a landmark. The old numbers made it one:
     a 38-unit column with a 5.5-unit ground ring and a screen-sized icon that
     drew through every hill. These defaults keep the beam readable at a glance
     without standing in for the scenery. */
  const BEACON_CFG = {
    enabled: true,
    size: 1.0,
    height: 22,
    radius: 1.5,
    ringRadius: 4.2,
    minDist: 10,
    fadeStart: 55,
    fadeEnd: 130,
    maxDist: 150,
    through: false,
    condition: 'all',
    duration: 0,
    offsetY: 0
  };
  let beacon = null, beam = null, ringMesh = null;
  let beaconTarget = null, beaconUntil = 0;

  function makeBeamTexture() {
    /* The old texture only faded top-to-bottom: horizontally it was uniform, so
       the cylinder's silhouette was a hard edge and the beam read as a white
       slab cutting across whatever stood behind it. A horizontal falloff to
       zero at both edges turns it into a soft column with no visible rim. */
    const c = document.createElement('canvas'); c.width = 32; c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.25, 'rgba(255,255,255,.55)');
    g.addColorStop(0.75, 'rgba(255,255,255,.75)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 128);
    /* punch the horizontal falloff into the alpha channel */
    const img = ctx.getImageData(0, 0, 32, 128);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 32; x++) {
        const t = x / 31;
        const edge = Math.sin(Math.PI * t);          /* 0 at the rim, 1 mid */
        img.data[(y * 32 + x) * 4 + 3] *= edge * edge;
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.needsUpdate = true; return t;
  }

  function makeIconTexture() {
    const S = 128;
    const c = document.createElement('canvas'); c.width = c.height = S;
    const ctx = c.getContext('2d');

    const glow = ctx.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
    glow.addColorStop(0, 'rgba(255,255,255,.55)');
    glow.addColorStop(0.55, 'rgba(255,255,255,.16)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, S, S);

    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(Math.PI / 4);
    const r = 42;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-r, -r, r * 2, r * 2, 12);
    else ctx.rect(-r, -r, r * 2, r * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(28,64,54,.9)';
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(S / 2, S / 2, 11, 0, Math.PI * 2);
    ctx.fillStyle = '#1c4036';
    ctx.fill();

    const t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  function buildBeacon() {
    beacon = new THREE.Group();
    const col = 0x8ff0c8;

    /* A cylinder wrapped the falloff texture around the tube, so the gradient ran
       around the circumference and the column still showed vertical bands and a
       hard silhouette against the sky. A camera-facing sprite puts the texture
       where it was always meant to be - across the screen - so the column is soft
       on both edges from every angle, with no seam and no extra geometry. */
    const beamMat = new THREE.SpriteMaterial({
      map: makeBeamTexture(), color: col, transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    });
    beam = new THREE.Sprite(beamMat);
    beacon.add(beam);

    const ringMat = new THREE.MeshBasicMaterial({
      color: col, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false
    });
    ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), ringMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.08;
    beacon.add(ringMesh);

    /* The old beacon also hung a white diamond badge on the column. Standing in
       front of the CHEMISTRY shop it set a blank white diamond directly under the
       node's own gem - two diamonds stacked, the shop name unreadable behind
       them. The gem already marks the node and the beam already points at it; the
       badge added nothing, so the beacon is light only now. */

    beacon.visible = false;
    scene.add(beacon);
  }

  function setBeacon(node) {
    beaconTarget = node || null;
    beaconUntil = (node && BEACON_CFG.duration > 0) ? performance.now() + BEACON_CFG.duration * 1000 : 0;
    if (beacon && node) {
      const c = node.type === 'npc' ? 0x8ff0c8
        : node.type === 'chest' ? 0xffd27a
          : node.type === 'crystal' ? 0xbfa8ff
            : node.type === 'guild' ? 0x8fc8ff : 0xffa874;
      beam.material.color.setHex(c);
      ringMesh.material.color.setHex(c);
    }
  }

  function updateBeacon(t) {
    if (!beacon) return;
    const cfg = BEACON_CFG;
    if (!beaconTarget || !cfg.enabled) { beacon.visible = false; return; }
    if (beaconUntil && performance.now() > beaconUntil) { beacon.visible = false; return; }
    if (cfg.condition === 'main' && !beaconTarget.main) { beacon.visible = false; return; }

    const px = player.position.x, pz = player.position.z;
    const dx = beaconTarget.x - px, dz = beaconTarget.z - pz;
    const dist = Math.hypot(dx, dz);
    if (dist > cfg.maxDist) { beacon.visible = false; return; }

    beacon.visible = true;
    beacon.position.set(beaconTarget.x, heightAt(beaconTarget.x, beaconTarget.z) + cfg.offsetY, beaconTarget.z);

    let a = 1;
    if (dist > cfg.fadeStart) a = 1 - (dist - cfg.fadeStart) / Math.max(1, cfg.fadeEnd - cfg.fadeStart);
    if (dist < cfg.minDist) a *= Math.max(0.22, dist / cfg.minDist);
    a = Math.max(0, Math.min(1, a));

    const pulse = 0.72 + Math.sin(t * 2.4) * 0.28;
    const H = cfg.height, R = cfg.radius;

    /* Sprites are sized in world units on both axes, so the column is
       H tall and 2R wide, standing on the ground like the cylinder did. */
    beam.visible = true;
    beam.scale.set(R * 2.6, H, 1);
    beam.position.y = H / 2;
    beam.material.opacity = 0.34 * a * pulse;

    const rs = cfg.ringRadius * (1 + Math.sin(t * 2.0) * 0.05);
    ringMesh.scale.set(rs, rs, rs);
    ringMesh.material.opacity = 0.55 * a * (0.85 + Math.sin(t * 3.1) * 0.15);
  }

  function buildTerrain() {
    const SEG = 150, SIZE = 420;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    const tmp = new THREE.Color();
    const HUB = new THREE.Color(0.15, 0.285, 0.17);
    /* Salt flats used to be 0.62 grey - nearly twice the luminance of the grass
       they were blended into - and at 0.86 strength they bleached most of the
       Ionic Plains to a pale sage. The lawn measured #839181 against plaza stone
       at #a4ad9e: a 2% value difference, which is why the ground read as one
       undifferentiated field. Salt now sits just above the grass so it reads as
       dried ground rather than snow. */
    const SAND = new THREE.Color(0.50, 0.44, 0.31);
    const SNOW = new THREE.Color(0.93, 0.96, 0.99);
    const SALT = new THREE.Color(0.42, 0.41, 0.36);
    const zoneCols = {};
    for (const k in ZONES) zoneCols[k] = new THREE.Color(ZONES[k].ground[0], ZONES[k].ground[1], ZONES[k].ground[2]);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = heightAt(x, z);
      pos.setY(i, h);

      let wsum = 0;
      const ws = {};
      for (const k in ZONES) { ws[k] = zoneWeight(x, z, k) + 0.001; wsum += ws[k]; }
      col.setRGB(0, 0, 0);
      for (const k in ZONES) {
        tmp.copy(zoneCols[k]);
        col.r += tmp.r * ws[k] / wsum;
        col.g += tmp.g * ws[k] / wsum;
        col.b += tmp.b * ws[k] / wsum;
      }
      const hubW = (1 - smoothstep(34, 96, Math.hypot(x, z))) * Math.max(0, 1 - ws.D * 1.7);
      if (hubW > 0.01) col.lerp(HUB, hubW * 0.85);
      /* salt flats — the plains are evaporated salt country, so broad pale
         patches break up the one flat tone the quadrant used to have. They are
         painted before the grain so the cracks still read as ground. */
      const saltPatch = Math.max(0, ws.A - 0.30) * smoothstep(0.44, 0.64, fbm(x * 0.043 + 21.7, z * 0.038 - 8.2));
      if (saltPatch > 0.01) col.lerp(SALT, Math.min(0.80, saltPatch * 0.86));
      const grain = (fbm(x * 0.09 + 3.1, z * 0.09 + 8.4) - 0.5) * 0.26;
      col.addScalar(grain);
      const shade = 0.86 + Math.max(-0.16, Math.min(0.22, h * 0.010));
      col.multiplyScalar(shade);
      const sand = (1 - smoothstep(-1.8, 1.2, h)) * Math.max(0, 1 - ws.D * 1.8);
      if (sand > 0.01) col.lerp(SAND, sand * 0.62);
      const snow = smoothstep(24, 44, h);
      if (snow > 0.01) col.lerp(SNOW, snow * 0.92);
      colors[i * 3] = Math.max(0, Math.min(1, col.r));
      colors[i * 3 + 1] = Math.max(0, Math.min(1, col.g));
      colors[i * 3 + 2] = Math.max(0, Math.min(1, col.b));
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const groundTex = makeGrainTexture(256, 228, 30, 9);
    groundTex.repeat.set(78, 78);
    const groundBump = makeGrainTexture(256, 198, 34, 30);
    groundBump.repeat.set(150, 150);
    const mat = animeToonMaterial({
      color: 0xffffff, vertexColors: true, map: groundTex,
      bumpMap: groundBump, bumpScale: 0.18, rimStrength: 0.08
    });
    terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    scene.add(terrain);

    const wgeo = new THREE.PlaneGeometry(420, 420, 1, 1);
    wgeo.rotateX(-Math.PI / 2);
    const wmat = animeToonMaterial({
      color: 0x3d90aa, emissive: 0x123f58, emissiveIntensity: 0.18,
      transparent: true, opacity: 0.52, rimColor: 0xd6fbff, rimStrength: 0.38
    });
    water = new THREE.Mesh(wgeo, wmat);
    water.position.y = -3.0;
    scene.add(water);
  }

  function buildTown() {
    const town = new THREE.Group();
    town.name = 'Windvale';
    scene.add(town);
    const y = TOWN.elevation;
    const timber = 0x694b39, stone = 0xadb1a9, roofRed = 0x934c48, brass = 0xba8a52;
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const batches = new Map();
    const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), point = new THREE.Vector3(), scale = new THREE.Vector3();
    function box(color, x, height, z, w, h, depth, rx = 0, rz = 0) {
      if (!batches.has(color)) batches.set(color, []);
      rotation.setFromEuler(new THREE.Euler(rx, 0, rz));
      batches.get(color).push(matrix.compose(point.set(x, y + height, z), rotation, scale.set(w, h, depth)).clone());
    }
    function block(x, z, w, depth) {
      colliders.push({ x, z, halfX: w / 2, halfZ: depth / 2 });
    }
    function paving(x, z, columns, rows) {
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < columns; col++) {
          const colors = [0xbeb7a8, 0xaaa899, 0xc9c0aa, 0xb7af9f];
          box(colors[(row * 5 + col * 7 + Math.floor(row / 3)) % colors.length],
            x + (col - (columns - 1) / 2) * 1.16, -0.028, z + row * 0.91, 1.14, 0.13, 0.89);
        }
      }
    }
    function house(x, z, w, d, h, plaster, roof, academy = false) {
      const front = z + d / 2;
      box(stone, x, 0.28, z, w + 0.14, 0.7, d + 0.14);
      box(plaster, x, h / 2 + 0.31, z, w, h, d);
      const half = w / 2 + 0.38, pitch = 0.52;
      const eaves = h + 0.29;
      [-1, 1].forEach(side => {
        box(roof, x + side * half / 2, eaves + Math.tan(pitch) * half / 2, z, half / Math.cos(pitch), 0.23, d + 0.8, 0, -side * pitch);
        for (let row = 1; row <= 4; row++) {
          const t = row / 5;
          box(roofRed, x + side * half * t, eaves + Math.tan(pitch) * half * (1 - t) + 0.16, z, 0.055, 0.084, d + 0.84);
        }
        for (let row = 0; row < 5; row++) {
          const band = half / 5;
          box(plaster, x + side * band * (row + 0.5), eaves + Math.tan(pitch) * half * (1 - (row + 1) / 5) / 2,
            z, band + 0.06, Math.tan(pitch) * half * (1 - (row + 1) / 5) + 0.12, d - 0.04);
        }
        box(timber, x + side * (w / 2 - 0.08), h / 2 + 0.31, front + 0.02, 0.2, h, 0.18);
        box(timber, x + side * (w / 2 - 0.05), h / 2 + 0.31, z, 0.2, h, d + 0.16);
        const wx = x + side * w * 0.28;
        box(timber, wx, h * 0.57, front + 0.065, 1.22, 1.3, 0.17);
        box(0x53838a, wx, h * 0.57, front + 0.16, 0.84, 0.94, 0.04);
        box(brass, wx, h * 0.57, front + 0.19, 0.075, 0.94, 0.04);
        box(brass, wx, h * 0.57, front + 0.19, 0.84, 0.075, 0.04);
        box(timber, wx, eaves - 0.57, front + 0.12, 1.65, 0.13, 0.12, 0, side * 0.42);
      });
      box(timber, x, eaves - 0.17, front + 0.1, w, 0.24, 0.17);
      box(timber, x, 1.35, front + 0.075, academy ? 2.2 : 1.24, 2.55, 0.2);
      box(0x865e43, x, 1.37, front + 0.19, academy ? 1.86 : 1.00, 2.25, 0.10);
      box(brass, x + 0.32, 1.32, front + 0.26, 0.085, 0.085, 0.075);
      if (academy) {
        box(0x376c70, x, 3.34, front + 0.24, 4.8, 0.94, 0.17);
        const canvas = document.createElement('canvas');
        canvas.width = 512; canvas.height = 96;
        const ctx = canvas.getContext('2d');
        ctx.font = 'bold 58px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff2cc'; ctx.fillText('CHEM ACADEMY', 256, 48);
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.55, 0.84), new THREE.MeshBasicMaterial({
          map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false
        }));
        sign.position.set(x, y + 3.34, front + 0.34);
        town.add(sign);
        /* Phase 2: two cloth banners beside the academy entrance (sway via Ambient). */
        [-1, 1].forEach(side => {
          const cloth = new THREE.Mesh(
            new THREE.PlaneGeometry(0.85, 2.4, 4, 6),
            toonMat(side < 0 ? 0x3fd8ff : 0xffc85f, null, { double: true })
          );
          cloth.position.set(x + side * 3.4, y + 3.0, front + 0.30);
          cloth.userData.banner = side;
          cloth.castShadow = false;
          town.add(cloth);
        });
      }
      block(x, z, w + 0.10, d + 0.12);
    }
    paving(0, -36, 7, 42);
    paving(-8.12, -22.35, 7, 13);
    paving(8.12, -22.35, 7, 13);
    house(0, -39.2, 11.5, 7.8, 6.6, 0xe3ca9e, 0x486b6d, true);
    [
      [-11, -6, 6, 5, 4.6], [11, -6, 6.2, 5, 5.0], [-18, -13, 7, 6, 5.2], [18, -13, 7, 6.2, 5.6],
      [-17, -23, 6.8, 5.8, 4.8], [17, -23, 7.2, 6, 5.4], [-12, -32, 6.6, 6, 5],
      [12, -32, 6.8, 6, 5.5], [-21, -33, 5.7, 5, 4.7]
    ].forEach(([x, z, w, d, h], i) => house(x, z, w, d, h, [0xddc49e, 0xe4d2ad, 0xd6c2a3][i % 3], [roofRed, 0xa5644c, 0x667278][i % 3]));
    [-1, 1].forEach(side => {
      box(stone, side * 5.1, 2.9, -3.8, 3.3, 5.8, 3.4);
      box(roofRed, side * 5.1, 5.86, -3.8, 3.68, 0.33, 3.8);
      box(stone, side * 15.5, 1.5, -3.8, 17.4, 3, 1.4);
      for (let col = 0; col < 9; col++) {
        box(stone, side * (7.2 + col * 1.96), 3.24, -3.8, 0.86, 0.58, 1.52);
      }
      block(side * 5.1, -3.8, 3.3, 3.4);
      block(side * 15.5, -3.8, 17.4, 1.4);
    });
    // Keep the central entrance open for the third-person camera.
    for (const side of [-1, 1]) {
      box(0x4e7980, side * 4.8, 3.45, -2.03, 0.88, 2.05, 0.075);
      box(brass, side * 4.8, 3.8, -1.98, 0.34, 0.09, 0.055, 0, Math.PI / 4);
    }
    function round(color, x, height, z, upper, lower, h) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(upper, lower, h, 20), toonMat(color));
      mesh.position.set(x, y + height, z); mesh.castShadow = true; mesh.receiveShadow = true;
      town.add(mesh);
    }
    round(stone, -5.4, 0.34, -17.6, 2.55, 2.70, 0.68);
    round(0x589da6, -5.4, 0.70, -17.6, 2.24, 2.24, 0.075);
    round(stone, -5.4, 1.01, -17.6, 0.38, 0.64, 0.83);
    round(0x8ebbbc, -5.4, 1.59, -17.6, 0.58, 0.28, 0.35);
    colliders.push({ x: -5.4, z: -17.6, r: 2.7 });
    round(0xd8c6a5, 21, 4.1, -37, 1.58, 2.4, 8.5);
    round(roofRed, 21, 9.6, -37, 0.16, 2.05, 2.8);
    colliders.push({ x: 21, z: -37, r: 2.4 });
    windmillRotor = new THREE.Group();
    windmillRotor.position.set(21, y + 7.1, -35.1);
    const sail = toonMat(0xece2c3), beamMat = toonMat(timber);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group(); arm.rotation.z = i * Math.PI / 2;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.75, 0.18), beamMat);
      spar.position.y = 1.85; arm.add(spar);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.42, 0.11), sail);
      blade.position.set(0.42, 2.32, 0); arm.add(blade);
      windmillRotor.add(arm);
    }
    town.add(windmillRotor);
    batches.forEach((matrices, color) => {
      const mesh = new THREE.InstancedMesh(cube, toonMat(color), matrices.length);
      matrices.forEach((transform, i) => mesh.setMatrixAt(i, transform));
      mesh.castShadow = color !== 0xbeb7a8 && color !== 0xaaa899 && color !== 0xc9c0aa && color !== 0xb7af9f;
      mesh.receiveShadow = true; town.add(mesh);
    });
  }

  function scatter() {
    const rand = (function (seed) {
      let s = seed;
      return function () { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    })(20261120);

    /* a prop belongs to the region it physically stands in. The soft weight
       alone reaches ~72 m out, well past the border, so forest plants used to
       grow in the plains and the cavern and every quadrant read as woodland. */
    const inZone = (x, z, key) => zoneKeyAt(x, z) === key;
    const nearNode = (x, z, r) => nodes.some(n => Math.hypot(n.x - x, n.z - z) < r)
      || WAYPOINTS.some(w => Math.hypot(w.x - x, w.z - z) < Math.max(r, 8.5))
      || BOSS_ARENAS.some(a => Math.hypot(a.x - x, a.z - z) < a.r + r * 0.5)
      /* landmark clearings stay empty, or the monument is lost behind timber */
      || LANDMARK_SITES.some(o => Math.hypot(o.x - x, o.z - z) < o.r + Math.max(r, 1.6));
    const occupied = [];
    function reserve(x, z, radius, nodeBuffer) {
      if (townDistance(x, z) < radius + 1.0 || nearNode(x, z, radius + nodeBuffer)) return false;
      if (LANDMARK_SITES.some(o => Math.hypot(o.x - x, o.z - z) < o.r + radius)) return false;
      if (occupied.some(o => Math.hypot(o.x - x, o.z - z) < o.radius + radius + 0.45)) return false;
      occupied.push({ x, z, radius });
      return true;
    }

    /* trees — two species, each with layered canopies so the forest reads as a
       forest instead of a field of identical traffic cones. */
    const treeN = 340;
    const trunkGeo = new THREE.CylinderGeometry(0.46, 0.82, 5.6, 7);
    /* bark is the one surface the strong ambient light washes out worst, so it
       uses the character material (linear colour + rim) instead of toonMat */
    const trunkMat = plMat(0x4e3626, plRamps().G3, { rimStrength: 0.10 });
    /* pine: three stacked skirts, wide at the bottom, tight at the top */
    const pineA = new THREE.ConeGeometry(2.85, 3.9, 9);
    const pineB = new THREE.ConeGeometry(2.15, 3.4, 9);
    const pineC = new THREE.ConeGeometry(1.35, 2.8, 8);
    /* broadleaf: a cluster of rounded blobs */
    const broadA = new THREE.IcosahedronGeometry(1.72, 1);
    const broadB = new THREE.IcosahedronGeometry(1.20, 1);
    const leafMat = toonMat(0x3f7a46, null, { rimColor: 0xb8e8b6, rimStrength: 0.2, flatShading: true });
    const leafMat2 = toonMat(0x4f8f4a, null, { rimColor: 0xcdeec0, rimStrength: 0.22, flatShading: true });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeN);
    const pineMeshes = [pineA, pineB, pineC].map(function (geo) {
      const im = new THREE.InstancedMesh(geo, leafMat, treeN);
      im.castShadow = true; im.receiveShadow = true; return im;
    });
    const broadMeshes = [broadA, broadB].map(function (geo) {
      const im = new THREE.InstancedMesh(geo, leafMat2, treeN);
      im.castShadow = true; im.receiveShadow = true; return im;
    });
    const pineCount = [0, 0, 0], broadCount = [0, 0];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const c = new THREE.Color();
    const PINE_LAYER_Y = [3.15, 6.05, 8.55];
    const PINE_LAYER_S = [1.0, 0.78, 0.55];
    let placed = 0, guard = 0;
    while (placed < treeN && guard++ < 30000) {
      const x = (rand() * 2 - 1) * 185, z = (rand() * 2 - 1) * 185;
      if (zoneWeight(x, z, 'B') < 0.68 || !inZone(x, z, 'B')) continue;
      if (Math.hypot(x, z) < 26) continue;
      const sc = 0.7 + rand() * 0.9;
      if (!reserve(x, z, 2.6 * sc, 3.8)) continue;
      const y = heightAt(x, z);
      const yaw = rand() * Math.PI * 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      /* trunk: a little lean so the treeline is not perfectly vertical */
      s.set(sc, sc, sc);
      p.set(x, y + 2.7 * sc - 0.2, z);
      m.compose(p, q, s);
      trunks.setMatrixAt(placed, m);
      const pine = rand() < 0.72;
      if (pine) {
        PINE_LAYER_Y.forEach(function (ly, i) {
          const ls = sc * PINE_LAYER_S[i];
          p.set(x, y + ly * sc, z);
          s.set(ls * (0.92 + rand() * 0.16), sc * (0.92 + rand() * 0.2), ls * (0.92 + rand() * 0.16));
          m.compose(p, q, s);
          pineMeshes[i].setMatrixAt(pineCount[i], m);
          c.setHSL(0.30 + rand() * 0.05, 0.40 + rand() * 0.16, 0.24 + rand() * 0.11);
          pineMeshes[i].setColorAt(pineCount[i], c);
          pineCount[i]++;
        });
      } else {
        /* broadleaf: main crown plus two offset lobes for a lumpy silhouette */
        const lobes = [
          [0, 7.1, 0, 1.0],
          [0.95, 6.2, 0.55, 0.72],
          [-0.85, 6.5, -0.62, 0.66],
          [0.15, 8.05, -0.35, 0.58]
        ];
        lobes.forEach(function (L, i) {
          const mesh = i < 2 ? broadMeshes[0] : broadMeshes[1];
          const idx = i < 2 ? broadCount[0]++ : broadCount[1]++;
          p.set(x + L[0] * sc, y + L[1] * sc, z + L[2] * sc);
          const ls = sc * L[3] * (0.9 + rand() * 0.2);
          s.set(ls, ls * (0.82 + rand() * 0.2), ls);
          m.compose(p, q, s);
          mesh.setMatrixAt(idx, m);
          c.setHSL(0.26 + rand() * 0.07, 0.38 + rand() * 0.2, 0.30 + rand() * 0.14);
          mesh.setColorAt(idx, c);
        });
      }
      colliders.push({ x, z, r: 0.75 * sc });
      placed++;
    }
    trunks.count = placed;
    pineMeshes.forEach(function (mm, i) { mm.count = pineCount[i]; scene.add(mm); });
    broadMeshes.forEach(function (mm, i) { mm.count = broadCount[i]; scene.add(mm); });
    trunks.castShadow = true;
    scene.add(trunks);

    /* fallen logs + stumps give the woodland floor some structure */
    const logN = 26, stumpN = 34;
    const logGeo = new THREE.CylinderGeometry(0.34, 0.38, 3.4, 7);
    const stumpGeo = new THREE.CylinderGeometry(0.42, 0.52, 0.72, 8);
    const logs = new THREE.InstancedMesh(logGeo, trunkMat, logN);
    const stumps = new THREE.InstancedMesh(stumpGeo, trunkMat, stumpN);
    let ln = 0, sn = 0; guard = 0;
    while (ln < logN && guard++ < 4000) {
      const x = (rand() * 2 - 1) * 170, z = (rand() * 2 - 1) * 170;
      if (zoneWeight(x, z, 'B') < 0.6 || !inZone(x, z, 'B') || Math.hypot(x, z) < 30) continue;
      const sc = 0.8 + rand() * 0.7;
      if (!reserve(x, z, 1.6 * sc, 2.4)) continue;
      const y = heightAt(x, z);
      q.setFromEuler(new THREE.Euler(Math.PI / 2, rand() * Math.PI * 2, rand() * 0.12));
      s.set(sc, sc, sc);
      p.set(x, y + 0.36 * sc, z);
      m.compose(p, q, s);
      logs.setMatrixAt(ln++, m);
      colliders.push({ x, z, r: 1.1 * sc });
    }
    guard = 0;
    while (sn < stumpN && guard++ < 4000) {
      const x = (rand() * 2 - 1) * 175, z = (rand() * 2 - 1) * 175;
      if (zoneWeight(x, z, 'B') < 0.55 || !inZone(x, z, 'B') || Math.hypot(x, z) < 28) continue;
      const sc = 0.75 + rand() * 0.85;
      if (!reserve(x, z, 0.9 * sc, 2.2)) continue;
      const y = heightAt(x, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      s.set(sc, sc, sc);
      p.set(x, y + 0.3 * sc, z);
      m.compose(p, q, s);
      stumps.setMatrixAt(sn++, m);
    }
    logs.count = ln; stumps.count = sn;
    logs.castShadow = true; stumps.castShadow = true; stumps.receiveShadow = true;
    scene.add(logs); scene.add(stumps);

    /* undergrowth — low shrubs and fern clumps so the forest floor is not bare */
    const shrubN = 260;
    const shrubGeo = new THREE.IcosahedronGeometry(0.62, 0);
    const shrubMat = toonMat(0x3a6f3c, null, { rimColor: 0xa8e0a0, rimStrength: 0.24, flatShading: true });
    const shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubN);
    let sh = 0; guard = 0;
    while (sh < shrubN && guard++ < 6000) {
      const x = (rand() * 2 - 1) * 178, z = (rand() * 2 - 1) * 178;
      if (zoneWeight(x, z, 'B') < 0.5 || !inZone(x, z, 'B') || Math.hypot(x, z) < 24) continue;
      const y = heightAt(x, z);
      const sc = 0.55 + rand() * 1.0;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      s.set(sc * (0.9 + rand() * 0.5), sc * (0.55 + rand() * 0.35), sc * (0.9 + rand() * 0.5));
      p.set(x, y + 0.36 * sc, z);
      m.compose(p, q, s);
      shrubs.setMatrixAt(sh, m);
      c.setHSL(0.27 + rand() * 0.08, 0.36 + rand() * 0.22, 0.24 + rand() * 0.14);
      shrubs.setColorAt(sh, c);
      sh++;
    }
    shrubs.count = sh;
    shrubs.castShadow = true; shrubs.receiveShadow = true;
    scene.add(shrubs);

    /* rocks — three deformed variants + small stones */
    const rockN = 210;
    const rockTex = makeGrainTexture(160, 212, 40, 6);
    rockTex.repeat.set(1.8, 1.8);
    const rockMat = animeToonMaterial({
      color: 0xffffff, map: rockTex, vertexColors: true, flatShading: true, rimStrength: 0.18
    });
    const variants = [0, 1, 2].map(function (vi) {
      const geo = makeRockGeometry(vi * 2.37 + 1.13);
      const im = new THREE.InstancedMesh(geo, rockMat, Math.ceil(rockN / 3) + 6);
      im.castShadow = true; im.receiveShadow = true;
      return { mesh: im, n: 0 };
    });
    const rockVertex = new THREE.Vector3();
    function positionRock(geometry, x, z, sink) {
      if (townDistance(x, z) < 1 || nearNode(x, z, 3.2)) return 0;
      const vertices = geometry.attributes.position;
      let radius = 0;
      for (let i = 0; i < vertices.count; i++) {
        rockVertex.fromBufferAttribute(vertices, i).multiply(s).applyQuaternion(q);
        radius = Math.max(radius, Math.hypot(rockVertex.x, rockVertex.z));
      }
      if (!reserve(x, z, radius, 3.2)) return 0;
      const groundContacts = [];
      for (let i = 0; i < vertices.count; i += 3) {
        rockVertex.fromBufferAttribute(vertices, i).multiply(s).applyQuaternion(q);
        if (rockVertex.y < 0) groundContacts.push(heightAt(x + rockVertex.x, z + rockVertex.z) - rockVertex.y);
      }
      groundContacts.sort((a, b) => a - b);
      const contact = groundContacts[Math.floor(groundContacts.length * 0.94)];
      p.set(x, contact - sink, z);
      m.compose(p, q, s);
      return radius;
    }
    let rIdx = 0; guard = 0;
    while (rIdx < rockN && guard++ < 9000) {
      const x = (rand() * 2 - 1) * 188, z = (rand() * 2 - 1) * 188;
      if (Math.hypot(x, z) < 16) continue;
      const sc = 0.55 + rand() * 2.3;
      q.setFromEuler(new THREE.Euler(rand() * 0.5, rand() * Math.PI, rand() * 0.4));
      s.set(sc * (0.85 + rand() * 0.4), sc * (0.55 + rand() * 0.6), sc * (0.85 + rand() * 0.4));
      const V = variants[rIdx % 3];
      const radius = positionRock(V.mesh.geometry, x, z, sc * 0.15);
      if (!radius) continue;
      V.mesh.setMatrixAt(V.n, m);
      const wA = zoneWeight(x, z, 'A'), wC = zoneWeight(x, z, 'C'), wD = zoneWeight(x, z, 'D');
      /* these are linear multipliers, so keep them low: 0.44 linear reads as
         ~0.70 on screen and turned every boulder into a pale blob */
      if (wA > 0.5) c.setRGB(0.34 + rand() * 0.08, 0.35 + rand() * 0.07, 0.37 + rand() * 0.07);
      else if (wC > 0.5) c.setRGB(0.19 + rand() * 0.06, 0.18 + rand() * 0.05, 0.17 + rand() * 0.05);
      else if (wD > 0.5) c.setRGB(0.15 + rand() * 0.05, 0.12 + rand() * 0.04, 0.24 + rand() * 0.07);
      else c.setRGB(0.21 + rand() * 0.06, 0.23 + rand() * 0.06, 0.20 + rand() * 0.05);
      V.mesh.setColorAt(V.n, c);
      V.n++;
      rIdx++;
      if (sc > 0.95) colliders.push({ x, z, r: radius * 0.82 });
    }
    variants.forEach(function (V) { V.mesh.count = V.n; scene.add(V.mesh); });

    /* loose stones scattered near rocks */
    const stoneN = 160;
    const stoneMesh = new THREE.InstancedMesh(makeRockGeometry(9.31), rockMat, stoneN);
    let si = 0; guard = 0;
    while (si < stoneN && guard++ < 6000) {
      const x = (rand() * 2 - 1) * 185, z = (rand() * 2 - 1) * 185;
      if (Math.hypot(x, z) < 12) continue;
      const sc = 0.18 + rand() * 0.42;
      q.setFromEuler(new THREE.Euler(rand(), rand() * Math.PI, rand()));
      s.set(sc, sc * (0.6 + rand() * 0.5), sc);
      if (!positionRock(stoneMesh.geometry, x, z, sc * 0.18)) continue;
      stoneMesh.setMatrixAt(si, m);
      c.setRGB(0.20 + rand() * 0.09, 0.21 + rand() * 0.08, 0.19 + rand() * 0.08);
      stoneMesh.setColorAt(si, c);
      si++;
    }
    stoneMesh.count = si; stoneMesh.castShadow = true; stoneMesh.receiveShadow = true;
    scene.add(stoneMesh);

    /* rock spires in the metal mountains */
    const spireN = 48;
    const spireMesh = new THREE.InstancedMesh(makeRockGeometry(4.77), rockMat, spireN);
    let pi2 = 0; guard = 0;
    while (pi2 < spireN && guard++ < 4000) {
      const x = (rand() * 2 - 1) * 180, z = (rand() * 2 - 1) * 180;
      if (Math.hypot(x, z) < 30) continue;
      if (zoneWeight(x, z, 'C') < 0.55 || !inZone(x, z, 'C')) continue;
      const sc = 1.0 + rand() * 1.6;
      const hh = 3.4 + rand() * 5.2;
      q.setFromEuler(new THREE.Euler((rand() - 0.5) * 0.18, rand() * Math.PI, (rand() - 0.5) * 0.18));
      s.set(sc, hh * 0.5, sc);
      const radius = positionRock(spireMesh.geometry, x, z, hh * 0.12);
      if (!radius) continue;
      spireMesh.setMatrixAt(pi2, m);
      c.setRGB(0.17 + rand() * 0.05, 0.16 + rand() * 0.05, 0.15 + rand() * 0.05);
      spireMesh.setColorAt(pi2, c);
      pi2++;
      colliders.push({ x, z, r: radius * 0.82 });
    }
    spireMesh.count = pi2; spireMesh.castShadow = true; spireMesh.receiveShadow = true;
    scene.add(spireMesh);

    /* crystal shards (D zone) */
    const shardN = 150;
    const shGeo = new THREE.OctahedronGeometry(1.1, 0);
    const shMat = animeToonMaterial({
      color: 0x5330c9, emissive: 0x2a1177, emissiveIntensity: 1.15,
      flatShading: true, rimColor: 0xc9bcff, rimStrength: 0.48
    });
    const shards = new THREE.InstancedMesh(shGeo, shMat, shardN);
    placed = 0; guard = 0;
    while (placed < shardN && guard++ < 7000) {
      const x = (rand() * 2 - 1) * 185, z = (rand() * 2 - 1) * 185;
      if (Math.hypot(x, z) < 34) continue;
      if (zoneWeight(x, z, 'D') < 0.45 || !inZone(x, z, 'D')) continue;
      const y = heightAt(x, z);
      const sc = 0.5 + rand() * 2.1;
      p.set(x, y + sc * 0.8, z);
      q.setFromEuler(new THREE.Euler((rand() - 0.5) * 0.7, rand() * Math.PI, (rand() - 0.5) * 0.7));
      s.set(sc * 0.62, sc * (1.2 + rand() * 0.9), sc * 0.62);
      const radius = positionRock(shGeo, x, z, sc * 0.30);
      if (!radius) continue;
      shards.setMatrixAt(placed, m);
      c.setHSL(0.71 + rand() * 0.05, 0.62 + rand() * 0.18, 0.50 + rand() * 0.12);
      shards.setColorAt(placed, c);
      placed++;
      if (sc > 1.35) colliders.push({ x, z, r: radius * 0.82 });
    }
    shards.count = placed;
    scene.add(shards);

    /* grass tufts — tapered blades with baked vertex colours. The old
       three-sided cones could not carry colour per blade and read as pale
       cream spikes in daylight, which made the forest floor look painted. */
    const windTime = { value: 0 };
    const grassN = 1800;
    const gGeo = makeTuftGeometry({ blades: 6, height: 0.92, spread: 0.34, width: 0.072 });
    const gMat = animeToonMaterial({
      color: 0xffffff, vertexColors: true, side: THREE.DoubleSide,
      rimColor: 0xc8f0b8, rimStrength: 0.14, wind: true
    });
    gMat.userData.windTime = windTime;
    const grass = new THREE.InstancedMesh(gGeo, gMat, grassN);
    let gi = 0, gg = 0;
    while (gi < grassN && gg++ < 20000) {
      const x = (rand() * 2 - 1) * 186, z = (rand() * 2 - 1) * 186;
      const wB = zoneWeight(x, z, 'B');
      if (wB < 0.45 || !inZone(x, z, 'B')) continue;
      if (townDistance(x, z) < 1 || nearNode(x, z, 4)) continue;
      const y = heightAt(x, z);
      if (y < -0.9) continue;
      const sc = 0.7 + rand() * 1.0;
      p.set(x, y - 0.04, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      s.set(sc * (0.85 + rand() * 0.4), sc * (0.8 + rand() * 0.55), sc * (0.85 + rand() * 0.4));
      m.compose(p, q, s);
      grass.setMatrixAt(gi, m);
      const g2 = rand();
      c.setRGB(0.86 + g2 * 0.18, 0.9 + g2 * 0.16, 0.8 + g2 * 0.14);
      grass.setColorAt(gi, c);
      gi++;
    }
    grass.count = gi;
    grass.frustumCulled = false;
    grass.receiveShadow = true;
    scene.add(grass);

    /* ferns — bigger fronds that break up the flat floor between grass patches */
    const fernN = 340;
    const fernGeo = makeFernGeometry();
    const fernMat = animeToonMaterial({
      color: 0xffffff, vertexColors: true, side: THREE.DoubleSide,
      rimColor: 0xa8e0a0, rimStrength: 0.18, wind: true
    });
    fernMat.userData.windTime = windTime;
    const ferns = new THREE.InstancedMesh(fernGeo, fernMat, fernN);
    let fn = 0, fguard = 0;
    while (fn < fernN && fguard++ < 9000) {
      const x = (rand() * 2 - 1) * 184, z = (rand() * 2 - 1) * 184;
      if (zoneWeight(x, z, 'B') < 0.55 || !inZone(x, z, 'B') || Math.hypot(x, z) < 20) continue;
      if (townDistance(x, z) < 1 || nearNode(x, z, 3.4)) continue;
      const y = heightAt(x, z);
      if (y < -0.6) continue;
      const sc = 0.8 + rand() * 0.9;
      p.set(x, y - 0.03, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      s.set(sc, sc * (0.85 + rand() * 0.5), sc);
      m.compose(p, q, s);
      ferns.setMatrixAt(fn, m);
      c.setRGB(0.78 + rand() * 0.3, 0.9 + rand() * 0.26, 0.7 + rand() * 0.26);
      ferns.setColorAt(fn, c);
      fn++;
    }
    ferns.count = fn;
    ferns.frustumCulled = false;
    scene.add(ferns);

    /* mushrooms — small clusters that give the floor a readable scale */
    const mushMat = animeToonMaterial({
      color: 0xffffff, vertexColors: true, side: THREE.DoubleSide,
      rimColor: 0xffe6c0, rimStrength: 0.16
    });
    const mushSets = [
      { geo: makeMushroomGeometry(0xc4553f), n: 150 },
      { geo: makeMushroomGeometry(0xd9a24a), n: 110 }
    ];
    mushSets.forEach(function (set) {
      const mesh = new THREE.InstancedMesh(set.geo, mushMat, set.n);
      let mi = 0, mguard = 0;
      while (mi < set.n && mguard++ < 8000) {
        const x = (rand() * 2 - 1) * 182, z = (rand() * 2 - 1) * 182;
        if (zoneWeight(x, z, 'B') < 0.5 || !inZone(x, z, 'B') || Math.hypot(x, z) < 18) continue;
        if (townDistance(x, z) < 1 || nearNode(x, z, 3)) continue;
        const y = heightAt(x, z);
        if (y < -0.7) continue;
        const sc = 0.7 + rand() * 0.8;
        p.set(x, y - 0.02, z);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
        s.set(sc, sc * (0.9 + rand() * 0.5), sc);
        m.compose(p, q, s);
        mesh.setMatrixAt(mi, m);
        mi++;
      }
      mesh.count = mi;
      mesh.castShadow = true;
      scene.add(mesh);
    });

    scene.userData.grassWindTime = windTime;

    /* wildflowers */
    const flN = 240;
    const fGeo = new THREE.SphereGeometry(0.10, 6, 5);
    const fMat = animeToonMaterial({ color: 0xffffff, emissive: 0x222222, emissiveIntensity: 0.15, rimStrength: 0.28 });
    const flowers = new THREE.InstancedMesh(fGeo, fMat, flN);
    let fi = 0, fg = 0;
    const petals = [0xfff4c2, 0xffc6dd, 0xd8f0ff, 0xffe08a];
    while (fi < flN && fg++ < 6000) {
      const x = (rand() * 2 - 1) * 180, z = (rand() * 2 - 1) * 180;
      if (zoneWeight(x, z, 'B') < 0.35 || !inZone(x, z, 'B')) continue;
      if (townDistance(x, z) < 1 || nearNode(x, z, 4)) continue;
      const y = heightAt(x, z);
      if (y < -0.6) continue;
      p.set(x, y + 0.5 + rand() * 0.3, z);
      q.identity();
      const sc2 = 0.8 + rand() * 0.8;
      s.set(sc2, sc2, sc2);
      m.compose(p, q, s);
      flowers.setMatrixAt(fi, m);
      c.setHex(petals[Math.floor(rand() * petals.length)]);
      flowers.setColorAt(fi, c);
      fi++;
    }
    flowers.count = fi;
    scene.add(flowers);

    /* dry scrub — the plains are salt country, so the only thing that grows
       there is pale straw tuft and low grey herb. Same tuft geometry as the
       forest grass, warmed and desaturated, so it costs one draw call; it is
       also sparser than the forest floor, which is the point. */
    const scrubN = 360;
    const scrubMat = animeToonMaterial({
      color: 0xffffff, vertexColors: true, side: THREE.DoubleSide,
      rimColor: 0xe8e2c4, rimStrength: 0.10, wind: true
    });
    scrubMat.userData.windTime = windTime;
    const scrub = new THREE.InstancedMesh(gGeo, scrubMat, scrubN);
    let si2 = 0, sguard = 0;
    while (si2 < scrubN && sguard++ < 12000) {
      const x = (rand() * 2 - 1) * 186, z = (rand() * 2 - 1) * 186;
      if (zoneWeight(x, z, 'A') < 0.55 || !inZone(x, z, 'A')) continue;
      if (townDistance(x, z) < 1 || nearNode(x, z, 4)) continue;
      const y = heightAt(x, z);
      if (y < -0.8 || y > 14) continue;
      const sc = 0.55 + rand() * 0.8;
      p.set(x, y - 0.04, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      s.set(sc * (0.8 + rand() * 0.5), sc * (0.55 + rand() * 0.5), sc * (0.8 + rand() * 0.5));
      m.compose(p, q, s);
      scrub.setMatrixAt(si2, m);
      const w = rand();
      c.setRGB(0.76 + w * 0.18, 0.73 + w * 0.16, 0.52 + w * 0.16);
      scrub.setColorAt(si2, c);
      si2++;
    }
    scrub.count = si2;
    scrub.frustumCulled = false;
    scene.add(scrub);

    /* slag — the mountains are a worked range, so dark broken stone chips lie
       across the ground where the plains have straw. */
    const slagN = 420;
    const slagMesh = new THREE.InstancedMesh(makeRockGeometry(13.7), rockMat, slagN);
    let sg = 0, sgguard = 0;
    while (sg < slagN && sgguard++ < 9000) {
      const x = (rand() * 2 - 1) * 188, z = (rand() * 2 - 1) * 188;
      if (zoneWeight(x, z, 'C') < 0.5 || !inZone(x, z, 'C')) continue;
      if (Math.hypot(x, z) < 24) continue;
      const sc = 0.22 + rand() * 0.55;
      q.setFromEuler(new THREE.Euler(rand(), rand() * Math.PI, rand()));
      s.set(sc * (0.9 + rand() * 0.5), sc * (0.35 + rand() * 0.4), sc * (0.9 + rand() * 0.5));
      if (!positionRock(slagMesh.geometry, x, z, sc * 0.16)) continue;
      slagMesh.setMatrixAt(sg, m);
      c.setRGB(0.16 + rand() * 0.07, 0.15 + rand() * 0.06, 0.15 + rand() * 0.06);
      slagMesh.setColorAt(sg, c);
      sg++;
    }
    slagMesh.count = sg;
    slagMesh.receiveShadow = true;
    scene.add(slagMesh);

    /* distant mountain ring */
    for (let mi = 0; mi < 18; mi++) {
      const ang = mi / 18 * Math.PI * 2 + 0.35;
      const rr = 300 + rand() * 50;
      const hh = 50 + rand() * 60;
      const mm = new THREE.Mesh(
        new THREE.ConeGeometry(38 + rand() * 26, hh, 5),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0x93a9c0).lerp(new THREE.Color(ZONES.A.fog), 0.45), fog: true })
      );
      mm.position.set(Math.cos(ang) * rr, hh / 2 - 14, Math.sin(ang) * rr);
      mm.rotation.y = rand() * Math.PI;
      scene.add(mm);
    }

    /* fireflies */
    const pcount = 170;
    ffBase = [];
    for (let pi = 0; pi < pcount; pi++) {
      const x = (rand() * 2 - 1) * 170, z = (rand() * 2 - 1) * 170;
      const y = heightAt(x, z) + 1.2 + rand() * 5.5;
      ffBase.push([x, y, z]);
    }
    const pgeo = new THREE.BufferGeometry();
    const parr = new Float32Array(pcount * 3);
    ffBase.forEach(function (b, i2) { parr[i2 * 3] = b[0]; parr[i2 * 3 + 1] = b[1]; parr[i2 * 3 + 2] = b[2]; });
    pgeo.setAttribute('position', new THREE.BufferAttribute(parr, 3));
    const pmat = new THREE.PointsMaterial({
      color: 0xcfffe4, size: 1.25, map: softDot(64), transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    });
    fireflies = new THREE.Points(pgeo, pmat);
    scene.add(fireflies);

    /* cave glow lights (max 6) */
    for (let i = 0; i < 6; i++) {
      const ang = i / 6 * Math.PI * 2 + 0.6;
      const x = 60 + Math.cos(ang) * (40 + (i % 2) * 16);
      const z = 60 + Math.sin(ang) * (40 + (i % 2) * 16);
      const pl = new THREE.PointLight(i % 2 ? 0x6f8bff : 0x8a6bff, 0.5, 48, 2);
      pl.position.set(x, heightAt(x, z) + 8, z);
      scene.add(pl);
    }
  }

  /* ---------- region landmarks ----------
     Before this the four quadrants differed by tint alone: the plains owned no
     prop at all, every plant grew only in the forest, and the mountains and the
     cavern shared the same boulders. Crossing a border told you nothing. Each
     region now carries one silhouette you can read from the road plus a little
     ground litter in its own colour — merged or instanced, so the whole
     addition costs a handful of draw calls instead of a hundred. */
  const landmarkZones = [];
  function buildLandmarks() {
    const rand = (function (seed) {
      let st = seed;
      return function () {
        st |= 0; st = st + 0x6D2B79F5 | 0;
        let t = Math.imul(st ^ st >>> 15, 1 | st);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
    })(20261205);

    const stoneMat = animeToonMaterial({
      color: 0xffffff, vertexColors: true, flatShading: true, rimStrength: 0.16
    });
    /* a landmark may not sit on a quest node, a waypoint, a boss arena, the
       town, or on another landmark */
    function siteOf(zone) {
      return LANDMARK_SITES.find(function (o) { return o.zone === zone; });
    }
    function siteClear(x, z, r) {
      if (townDistance(x, z) < r + 2) return false;
      if (nodes.some(function (n) { return Math.hypot(n.x - x, n.z - z) < r + 4; })) return false;
      if (WAYPOINTS.some(function (w) { return Math.hypot(w.x - x, w.z - z) < r + 6.5; })) return false;
      if (BOSS_ARENAS.some(function (a) { return Math.hypot(a.x - x, a.z - z) < a.r + r; })) return false;
      if (landmarkZones.some(function (o) { return Math.hypot(o.x - x, o.z - z) < o.r + r; })) return false;
      landmarkZones.push({ x: x, z: z, r: r });
      return true;
    }
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    const eul = new THREE.Euler();
    /* one transform record for a merged part. `hex === null` keeps the geometry's
       own baked vertex colours (weathered rock), otherwise the part is painted
       flat in that colour. */
    function part(list, geo, x, y, z, rx, ry, rz, sx, sy, sz, hex, vary) {
      if (hex != null) paintGeometry(geo, hex, vary);
      eul.set(rx || 0, ry || 0, rz || 0);
      quat.setFromEuler(eul);
      pos.set(x, y, z);
      scl.set(sx == null ? 1 : sx, sy == null ? 1 : sy, sz == null ? 1 : sz);
      list.push({ g: geo, m: new THREE.Matrix4().compose(pos, quat, scl) });
    }
    function emit(list, shadow) {
      if (!list.length) return;
      const mesh = new THREE.Mesh(mergeColored(list), stoneMat);
      mesh.castShadow = !!shadow; mesh.receiveShadow = true;
      scene.add(mesh);
    }
    function glow(geo, x, y, z, colour, emissive, intensity, sy) {
      const mesh = new THREE.Mesh(geo, animeToonMaterial({
        color: colour, emissive: emissive, emissiveIntensity: intensity,
        flatShading: true, rimColor: 0xffffff, rimStrength: 0.34
      }));
      mesh.position.set(x, y, z);
      if (sy) mesh.scale.y = sy;
      scene.add(mesh);
      return mesh;
    }
    /* gravel in the region's own colour, so the ground underfoot votes too */
    function litter(count, x0, z0, spread, inZone, hex, maxSc) {
      const list = [];
      for (let i = 0; i < count; i++) {
        const ang = rand() * Math.PI * 2, rr = 5.5 + rand() * spread;
        const x = x0 + Math.cos(ang) * rr, z = z0 + Math.sin(ang) * rr;
        if (zoneKeyAt(x, z) !== inZone) continue;
        if (townDistance(x, z) < 1.6) continue;
        if (nodes.some(function (n) { return Math.hypot(n.x - x, n.z - z) < 3.0; })) continue;
        const sc = 0.2 + rand() * maxSc;
        part(list, new THREE.OctahedronGeometry(1, 0), x, heightAt(x, z) + sc * 0.30, z,
          rand() * 0.6, rand() * Math.PI, rand() * 0.6, sc, sc * 0.72, sc, hex, 0.2);
      }
      emit(list, false);
    }

    /* A · Ionic Plains — a salt pan ringed by leaning monoliths. The plain used
       to read as bare grass; salt is what a dried ionic lake leaves behind.
       Sited away from the town so the green hub tint does not wash it out. */
    const siteA = siteOf('A');
    if (siteClear(siteA.x, siteA.z, siteA.r)) {
      const ax = siteA.x, az = siteA.z, gy = heightAt(ax, az);
      const list = [];
      part(list, new THREE.CylinderGeometry(8.6, 10.4, 0.6, 18), ax, gy + 0.05, az, 0, 0.3, 0, 1, 1, 1, 0xcfd2c6, 0.05);
      part(list, new THREE.CylinderGeometry(6.2, 7.0, 0.36, 16), ax, gy + 0.34, az, 0, 1.1, 0, 1, 1, 1, 0xdfe2d6, 0.05);
      for (let i = 0; i < 7; i++) {
        const ang = i / 7 * Math.PI * 2 + 0.25;
        const lx = ax + Math.cos(ang) * 8.4, lz = az + Math.sin(ang) * 8.4;
        const h = 4.4 + rand() * 3.4;
        const mono = new THREE.CylinderGeometry(0.40 + rand() * 0.22, 0.92 + rand() * 0.34, h, 6);
        const gyy = heightAt(lx, lz);
        /* lean every pillar toward the pan: a ring that has been standing a while */
        part(list, mono, lx, gyy + h * 0.5 - 0.4, lz, 0, rand() * Math.PI, -Math.cos(ang) * 0.09, 1, 1, 1, 0xdfe2d8, 0.10);
        colliders.push({ x: lx, z: lz, r: 0.95 });
      }
      emit(list, true);
      /* two faintly lit ion shards keep the accent colour in the region */
      glow(new THREE.OctahedronGeometry(0.55, 0), ax + 2.6, gy + 1.5, az - 2.2, 0x9fd8ff, 0x2f7fc4, 1.1, 2.1);
      glow(new THREE.OctahedronGeometry(0.44, 0), ax - 3.0, gy + 1.2, az + 2.6, 0xbfe4ff, 0x357fb0, 1.0, 1.8);
      litter(90, ax, az, 22, 'A', 0xd6d9cf, 0.42);
    }

    /* B · Covalent Forest — one stone arch over a lit crystal: a shared pair,
       drawn large enough to read from the treeline. The arch is a half torus so
       both feet land on the ground wherever the hill slopes. */
    const siteB = siteOf('B');
    if (siteClear(siteB.x, siteB.z, siteB.r)) {
      const bx = siteB.x, bz = siteB.z, gy = heightAt(bx, bz);
      const list = [];
      const arch = new THREE.TorusGeometry(3.4, 0.55, 6, 14, Math.PI);
      part(list, arch, bx, gy + 0.45, bz, 0, 0.42, 0, 1, 1, 1, 0xa9a291, 0.12);
      part(list, arch.clone(), bx, gy + 0.45, bz - 0.9, 0, 0.42 + Math.PI * 0.52, 0, 0.86, 0.86, 0.86, 0xb9b2a4, 0.12);
      for (let i = 0; i < 2; i++) {
        const side = i ? -1 : 1;
        part(list, new THREE.CylinderGeometry(0.86, 1.18, 1.2, 7), bx + side * 3.4, gy + 0.25, bz + side * 0.05,
          0, rand() * Math.PI, 0, 1, 1, 1, 0x8f8a7c, 0.12);
        colliders.push({ x: bx + side * 3.4, z: bz, r: 1.2 });
      }
      emit(list, true);
      const crystal = glow(new THREE.OctahedronGeometry(0.8, 0), bx, gy + 3.9, bz - 0.75, 0x9dffd5, 0x2a8f6a, 1.2, 1.9);
      crystal.rotation.y = 0.4;
    }

    /* C · Metallic Mountains — a mine cut: dark slabs prised apart with the ore
       vein still glowing in the gap. */
    const siteC = siteOf('C');
    if (siteClear(siteC.x, siteC.z, siteC.r)) {
      const cx = siteC.x, cz = siteC.z, gy = heightAt(cx, cz);
      const list = [];
      for (let i = 0; i < 3; i++) {
        const w = 6.4 - i * 1.1, hh = 3.6 + rand() * 1.2, thick = 1.5 + rand() * 0.6;
        const bx2 = cx - i * 3.1, bz2 = cz + (i - 1) * 2.4;
        part(list, new THREE.BoxGeometry(w, hh, thick), bx2, heightAt(bx2, bz2) + hh * 0.42, bz2,
          (rand() - 0.5) * 0.16, (rand() - 0.5) * 0.5, (i - 1) * 0.14, 1, 1, 1, i === 1 ? 0x39393d : 0x2f2f33, 0.10);
        colliders.push({ x: bx2, z: bz2, r: 2.0 });
      }
      emit(list, true);
      glow(new THREE.BoxGeometry(0.7, 4.2, 0.5), cx + 1.4, gy + 2.0, cz + 0.6, 0xffe08a, 0xffb734, 0.9);
      glow(new THREE.BoxGeometry(0.45, 2.4, 0.35), cx + 2.1, gy + 1.4, cz - 1.1, 0xffd86a, 0xd98f18, 0.9);
      litter(60, cx, cz, 18, 'C', 0x3a3a40, 0.40);
    }

    /* D · Crystal Cavern — a cluster of tall shards, the region's own silhouette
       rather than another handful of the same scattered crystals. */
    const siteD = siteOf('D');
    if (siteClear(siteD.x, siteD.z, siteD.r)) {
      const dx = siteD.x, dz = siteD.z, gy = heightAt(dx, dz);
      const list = [];
      for (let i = 0; i < 7; i++) {
        const ang = i / 7 * Math.PI * 2 + 0.5;
        const rr = 1.4 + rand() * 4.6;
        const lx = dx + Math.cos(ang) * rr, lz = dz + Math.sin(ang) * rr;
        const hh = 4.2 + rand() * 4.6;
        const w2 = 0.9 + rand() * 0.9;
        part(list, new THREE.ConeGeometry(w2, hh, 5), lx, heightAt(lx, lz) + hh * 0.42, lz,
          (rand() - 0.5) * 0.22, rand() * Math.PI, (rand() - 0.5) * 0.22, 1, 1, 1, 0x6a4ad2, 0.18);
        if (hh > 5.6) colliders.push({ x: lx, z: lz, r: w2 * 0.8 });
      }
      emit(list, true);
      glow(new THREE.OctahedronGeometry(1.25, 0), dx, gy + 4.4, dz, 0x9b7bff, 0x5a34d8, 1.25, 2.6);
      litter(55, dx, dz, 16, 'D', 0x4a37a0, 0.34);
    }
  }


  /* ---------- teleport waypoints ---------- */
  const wpMeshes = new Map();

  function buildWaypoints() {
    WAYPOINTS.forEach(function (w) {
      const g = new THREE.Group();
      const y = heightAt(w.x, w.z);

      const step = new THREE.Mesh(new THREE.CylinderGeometry(2.55, 2.8, 0.24, 8), toonMat(0x3b4750));
      step.position.y = 0.11; step.receiveShadow = true; g.add(step);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.35, 0.52, 8), toonMat(0x596a76));
      base.position.y = 0.36; base.castShadow = true; base.receiveShadow = true; g.add(base);

      const runeMat = new THREE.MeshBasicMaterial({
        color: 0x5fd6c8, transparent: true, opacity: 0.28,
        side: THREE.DoubleSide, depthWrite: false
      });
      const rune = new THREE.Mesh(new THREE.RingGeometry(1.35, 1.75, 36), runeMat);
      rune.rotation.x = -Math.PI / 2; rune.position.y = 0.63; g.add(rune);

      const shardMat = toonMat(0x76909c);
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2 + Math.PI / 4;
        const sh = new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.7, 4), shardMat);
        sh.position.set(Math.cos(a) * 1.78, 1.22, Math.sin(a) * 1.78);
        sh.rotation.y = -a;
        sh.castShadow = true;
        g.add(sh);
      }

      const crysMat = animeToonMaterial({
        color: 0x4c5c64, emissive: 0x0d2a2c, emissiveIntensity: 0.4,
        transparent: true, opacity: 0.9, rimColor: 0x9ff2ea, rimStrength: 0.38
      });
      const crys = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), crysMat);
      crys.position.y = 2.6; crys.scale.set(1, 1.55, 1);
      crys.castShadow = true;
      g.add(crys);

      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x9ff2ea, transparent: true, opacity: 0.16,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.05, 6, 40), haloMat);
      halo.position.y = 2.6; halo.rotation.x = Math.PI / 2;
      g.add(halo);

      const beamMat = new THREE.MeshBasicMaterial({
        map: makeBeamTexture(), color: 0x8ff0e6, transparent: true, opacity: 0.05,
        blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide, fog: true
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 1, 16, 1, true), beamMat);
      beam.position.y = 6.2; beam.scale.y = 7.4;
      g.add(beam);

      g.position.set(w.x, y, w.z);
      scene.add(g);
      wpMeshes.set(w.id, {
        group: g, crys: crys, halo: halo, rune: rune, beam: beam,
        crysMat: crysMat, runeMat: runeMat, haloMat: haloMat, beamMat: beamMat,
        unlocked: false, flash: 0, phase: Math.random() * 6.28
      });
      colliders.push({ x: w.x, z: w.z, r: 1.2 });
    });
  }

  function setWaypointState(id, unlocked) {
    const o = wpMeshes.get(id);
    if (!o) return;
    if (o.unlocked === unlocked && o.ready) return;
    o.unlocked = !!unlocked;
    o.ready = true;
    if (unlocked) {
      o.crysMat.color.setHex(0x3fd8cc);
      o.crysMat.emissive.setHex(0x1a8f86);
      o.crysMat.emissiveIntensity = 0.95;
      o.crysMat.opacity = 1;
      o.runeMat.color.setHex(0x9ff8ee);
      o.haloMat.opacity = 0.8;
      o.beamMat.opacity = 0.16;
      o.flash = performance.now() / 1000 + 0.001;
    } else {
      o.crysMat.color.setHex(0x4c5c64);
      o.crysMat.emissive.setHex(0x0d2a2c);
      o.crysMat.emissiveIntensity = 0.4;
      o.crysMat.opacity = 0.9;
      o.runeMat.color.setHex(0x40605e);
      o.haloMat.opacity = 0.16;
      o.beamMat.opacity = 0.05;
      o.flash = 0;
      o.group.scale.setScalar(1);
    }
  }

  function updateWaypoints(t) {
    wpMeshes.forEach(function (o) {
      const bob = Math.sin(t * 1.5 + o.phase) * 0.13;
      o.crys.rotation.y = t * (o.unlocked ? 1.1 : 0.35);
      o.crys.position.y = 2.6 + bob;
      o.halo.position.y = 2.6 + bob;
      o.halo.rotation.z = t * (o.unlocked ? 1.4 : 0.35);
      o.halo.scale.setScalar(1 + Math.sin(t * 2.1 + o.phase) * 0.05);
      if (o.unlocked) {
        o.runeMat.opacity = 0.45 + Math.sin(t * 2.4 + o.phase) * 0.16;
      }
      if (o.flash) {
        const el = performance.now() / 1000 - o.flash;
        if (el > 1.0) {
          o.flash = 0;
          o.group.scale.setScalar(1);
          o.beamMat.opacity = o.unlocked ? 0.16 : 0.05;
        } else {
          const k = Math.max(0, el) / 1.0;
          o.group.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.13);
          o.beamMat.opacity = (o.unlocked ? 0.16 : 0.05) + 0.32 * (1 - k);
        }
      }
    });
  }

  /* ---------- Forge Keeper as the Sister (nun) — per approved concept sheet ----------
     Brown layered gown + grey veil over white coif, rope cincture with tassels,
     wooden cross + rosary at the hip, black shoes. Original procedural geometry. */
  function buildNunKeeper() {
    const g = new THREE.Group();
    const brown = toonMat(0x5a4636);
    const brownDark = toonMat(0x3e3128);
    const brownMid = toonMat(0x6e5a48);
    const grey = toonMat(0x9a9aa2);
    const white = toonMat(0xf0ede4);
    const skin = toonMat(0xe9bc98);
    const hairM = toonMat(0x6a452c);
    const wood = toonMat(0x8a5a34);
    const M = (geo, mat, x, y, z, cast) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (cast !== false) m.castShadow = true;
      g.add(m); return m;
    };
    /* gown — outer skirt (brown, flared) */
    M(new THREE.CylinderGeometry(0.62, 1.05, 1.55, 14), brown, 0, 0.82, 0);
    /* hem under-layer (lighter brown) */
    M(new THREE.CylinderGeometry(0.70, 1.12, 0.42, 14), brownMid, 0, 0.22, 0);
    /* upper scapular (darker brown, torso) */
    M(new THREE.CylinderGeometry(0.44, 0.62, 1.05, 12), brownDark, 0, 2.02, 0);
    /* shoulder cape */
    M(new THREE.CylinderGeometry(0.50, 0.56, 0.45, 12), brownDark, 0, 2.48, 0);
    /* white collar (neck band) */
    M(new THREE.CylinderGeometry(0.20, 0.26, 0.22, 10), white, 0, 2.62, 0);
    /* rope cincture (white waist cord) */
    M(new THREE.TorusGeometry(0.52, 0.035, 8, 20), white, 0, 1.62, 0).rotation.x = Math.PI / 2;
    /* cincture tassels hanging front-left */
    M(new THREE.CylinderGeometry(0.02, 0.03, 0.62, 6), white, -0.30, 1.28, 0.42, false);
    M(new THREE.SphereGeometry(0.055, 8, 6), white, -0.30, 0.94, 0.42, false);
    M(new THREE.CylinderGeometry(0.02, 0.03, 0.50, 6), white, -0.24, 1.32, 0.40, false);
    M(new THREE.SphereGeometry(0.05, 8, 6), white, -0.24, 1.04, 0.40, false);
    /* wooden cross at the hip */
    M(new THREE.BoxGeometry(0.09, 0.46, 0.045), wood, 0.34, 1.28, 0.46);
    M(new THREE.BoxGeometry(0.26, 0.09, 0.045), wood, 0.34, 1.36, 0.46);
    /* rosary — loop of small beads down the right side */
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 1.35 + 0.5;
      const bx = 0.40 + Math.cos(a) * 0.16, by = 1.60 - Math.abs(Math.sin(a)) * 0.55 - 0.05, bz = 0.44 + Math.sin(a * 0.6) * 0.05;
      M(new THREE.SphereGeometry(0.035, 6, 5), wood, bx, Math.max(1.05, by), bz, false);
    }
    /* head + face */
    const head = M(new THREE.SphereGeometry(0.30, 16, 14), skin, 0, 2.92, 0.02);
    head.scale.set(0.92, 1.0, 0.94);
    /* brown hair fringe peeking under the coif */
    M(new THREE.SphereGeometry(0.315, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hairM, 0, 2.93, 0.02);
    /* white coif band across the forehead */
    M(new THREE.TorusGeometry(0.27, 0.055, 8, 20), white, 0, 2.99, 0.02, false).rotation.x = Math.PI / 2.25;
    /* grey veil — back drape (long, down to mid-back) */
    const veilBack = M(new THREE.CylinderGeometry(0.24, 0.52, 1.55, 12, 1, true), grey, 0, 2.10, -0.16);
    veilBack.material.side = THREE.DoubleSide;
    /* veil side falls */
    [-1, 1].forEach(sd => {
      const fall = M(new THREE.CylinderGeometry(0.13, 0.20, 1.05, 8, 1, true), grey, sd * 0.30, 2.30, 0.02);
      fall.material.side = THREE.DoubleSide;
      fall.rotation.z = sd * 0.10;
    });
    /* veil crown over the top of the head */
    M(new THREE.SphereGeometry(0.335, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), grey, 0, 2.93, -0.02);
    /* hands folded in prayer */
    M(new THREE.SphereGeometry(0.075, 8, 6), skin, -0.10, 1.95, 0.42);
    M(new THREE.SphereGeometry(0.075, 8, 6), skin, 0.02, 1.93, 0.44);
    /* black shoes peeking at the hem */
    M(new THREE.BoxGeometry(0.20, 0.10, 0.30), toonMat(0x1d1a18), -0.18, 0.05, 0.10);
    M(new THREE.BoxGeometry(0.20, 0.10, 0.30), toonMat(0x1d1a18), 0.18, 0.05, 0.10);
    return g;
  }

  /* ============================================================
     NPC 人形建模 — 每個 NPC 一個專屬造型（同 Forge Keeper 修女同級）
     · 全程序化幾何，零外部資源；比例對齊玩家（總高約 3.24）
     · 唔加 PointLight，避免 draw call 爆；發光靠 emissive 材質
     ============================================================ */
  const NPC_LOOK = {
    /* ---- 主線 ---- */
    n1:  { robe: 0x2f5680, robe2: 0x1e3a5c, trim: 0xdfeaf6, hair: 0x33404f, helm: 'hood',   prop: 'crystal', aura: 0x6fb8e8, eye: 0xa8ecff, cape: true },
    n3:  { robe: 0x3c7f74, robe2: 0x24564f, trim: 0xcdf3e6, hair: 0x9fd8c8, helm: 'none',   prop: 'orb',     aura: 0x5fe0c0, eye: 0xc8fff2, cape: true, veil: true },
    n5:  { robe: 0x2b7a92, robe2: 0x1a5165, trim: 0xd6f4ff, hair: 0x64c8e0, helm: 'none',   prop: 'orb',     aura: 0x59d3ff, eye: 0xdff8ff, cape: true, hairLong: true },
    n7:  { robe: 0x6d7a63, robe2: 0x4a5443, trim: 0xe6e9d8, hair: 0x8d9a84, helm: 'hood',   prop: 'staff',   aura: 0xbfe0a0, eye: 0xe8ffcc, cape: true },
    n9:  { robe: 0x4b3f7a, robe2: 0x322a54, trim: 0xe4dcff, hair: 0x2a2440, helm: 'hood',   prop: 'book',    aura: 0x9d8cff, eye: 0xd8ccff, cape: true },
    /* ---- 副線 ---- */
    s1:  { robe: 0x7a5238, robe2: 0x543523, trim: 0xd8c8a8, hair: 0x4a3324, helm: 'hood',   prop: 'lantern', aura: 0xd9a066, eye: 0xffcf9a, cape: true },
    s2:  { robe: 0x5f6d7a, robe2: 0x3d4854, trim: 0xdfe6ee, hair: 0x3a3026, helm: 'helm',   prop: 'pick',    aura: 0xa8c4dd, eye: 0xffd98a, trousers: true, metal: 0x8fa0b0 },
    s4:  { robe: 0x4e8a4a, robe2: 0x2f5c2d, trim: 0xd8f0c8, hair: 0x8fd07a, helm: 'none',   prop: 'none',    aura: 0x7ee05a, eye: 0xe0ffc8, cape: true, veil: true },
    s6:  { robe: 0xa9603a, robe2: 0x7a3f22, trim: 0xe8cfa8, hair: 0x3a2418, helm: 'none',   prop: 'hammer',  aura: 0xff9a5a, eye: 0xffd0a0, trousers: true, metal: 0xc07848 },
    s7:  { robe: 0x9aa8b6, robe2: 0x6d7c8c, trim: 0xf2f7fb, hair: 0xc8d4e0, helm: 'helm',   prop: 'none',    aura: 0xd8f0ff, eye: 0xffffff, metal: 0xd8e4ee },
    s9:  { robe: 0x2a2b36, robe2: 0x171820, trim: 0x6a6f85, hair: 0x111218, helm: 'hood',   prop: 'orb',     aura: 0x7f6fd8, eye: 0xb0a8ff, cape: true },
    s10: { robe: 0x3f7fa8, robe2: 0x27586f, trim: 0xd8f0ff, hair: 0x7fc0e0, helm: 'none',   prop: 'orb',     aura: 0x6fd8ff, eye: 0xe8faff, cape: true, veil: true },
    s11: { robe: 0x6a8f9c, robe2: 0x445f6b, trim: 0xe0f2f6, hair: 0x8fb8c4, helm: 'none',   prop: 'staff',   aura: 0x8fe0f0, eye: 0xf0ffff, cape: true, spiky: true },
    s12: { robe: 0xb9c2cc, robe2: 0x8a96a4, trim: 0xffffff, hair: 0xdfe8f2, helm: 'crown',  prop: 'crystal', aura: 0xc8e8ff, eye: 0xffffff, metal: 0xdfe8f2 },
    s13: { robe: 0x5a4a70, robe2: 0x3b2f4d, trim: 0xcbbce0, hair: 0x2e2440, helm: 'hood',   prop: 'cage',    aura: 0xa88fe0, eye: 0xd8c8ff, cape: true },
    /* ---- second field pass (the nine formulae that had no node) ---- */
    s14: { robe: 0x7d8894, robe2: 0x525b66, trim: 0xe4ecf4, hair: 0x9aa6b2, helm: 'helm',   prop: 'hammer',  aura: 0xb8cfe0, eye: 0xdff0ff, metal: 0xb0bcc8, trousers: true },
    s16: { robe: 0x8a7a3c, robe2: 0x5e5226, trim: 0xf0e6b8, hair: 0xd8c878, helm: 'none',   prop: 'orb',     aura: 0xe8d060, eye: 0xfff4b0, cape: true, veil: true },
    s17: { robe: 0x4a6b52, robe2: 0x2d4633, trim: 0xc8e8cc, hair: 0x88b890, helm: 'hood',   prop: 'lantern', aura: 0x9fe8a8, eye: 0xe0ffe4, cape: true },
    s18: { robe: 0x35363c, robe2: 0x1f2026, trim: 0x9aa0ab, hair: 0x2a2b31, helm: 'hood',   prop: 'pick',    aura: 0x8f96a4, eye: 0xd8dde6, cape: true },
    s19: { robe: 0x6b5a8a, robe2: 0x453a5c, trim: 0xe0d4f4, hair: 0xa894c8, helm: 'helm',   prop: 'hammer',  aura: 0xb8a0e8, eye: 0xe8dcff, metal: 0x9a8ac0, trousers: true },
    s21: { robe: 0xb08a62, robe2: 0x7a5e40, trim: 0xf4e8d4, hair: 0x8a6a44, helm: 'none',   prop: 'staff',   aura: 0xffc890, eye: 0xffe8c8, cape: true },
    s22: { robe: 0x8a9aa2, robe2: 0x5c6a72, trim: 0xe8f2f6, hair: 0xb8c8d0, helm: 'hood',   prop: 'book',    aura: 0xc0e8f0, eye: 0xe8ffff, cape: true },
    s23: { robe: 0xd4a83c, robe2: 0x9a7620, trim: 0xfff4c8, hair: 0xffe788, helm: 'crown',  prop: 'crystal', aura: 0xffd75a, eye: 0xfffbe0, metal: 0xffe27a, cape: true },
    s24: { robe: 0xc0c8d0, robe2: 0x8a929a, trim: 0xf4f8fb, hair: 0x9aa2aa, helm: 'none',   prop: 'orb',     aura: 0xd8e8f4, eye: 0xffffff, metal: 0xc8d0d8 }
  };

  /* ---- deterministic stand-ins for the third field pass (s25-s65) ----------
     Those 41 side nodes exist so every formula the brief lists is reachable, and
     hand-authoring 41 more looks would be 41 chances to make a typo. Instead each
     unseen id is hashed into a look, so the fallback is stable across reloads (the
     same NPC always looks the same), distinct from its neighbours, and still drawn
     with the same toon-banded plMat materials as the hand-authored ones. Hand-
     authored entries above always win. */
  const NPC_PALETTE = [
    { robe: 0x3f6a9c, robe2: 0x27455f, trim: 0xdfeaf6, hair: 0x2f3a46, aura: 0x7fc0ff, eye: 0xd8f0ff },
    { robe: 0x3c7f74, robe2: 0x24564f, trim: 0xcdf3e6, hair: 0x8fd0c0, aura: 0x5fe0c0, eye: 0xc8fff2 },
    { robe: 0x8a6a3c, robe2: 0x5c4726, trim: 0xf2e4c4, hair: 0x4a3524, aura: 0xe0b060, eye: 0xffe4b0 },
    { robe: 0x6a5a8a, robe2: 0x453a5c, trim: 0xe0d4f4, hair: 0xa894c8, aura: 0xb8a0e8, eye: 0xe8dcff },
    { robe: 0x7a4a4a, robe2: 0x522f2f, trim: 0xf0d8d8, hair: 0x8a5a5a, aura: 0xff9a9a, eye: 0xffd8d8 },
    { robe: 0x4a7a4a, robe2: 0x2f522f, trim: 0xd8f0c8, hair: 0x7fc07a, aura: 0x9fe07a, eye: 0xe4ffc8 },
    { robe: 0x4a6a7a, robe2: 0x2f4552, trim: 0xd8ecf6, hair: 0x7fa8c0, aura: 0x8fd0e8, eye: 0xe0f8ff },
    { robe: 0x8a7a5a, robe2: 0x5c5238, trim: 0xf0e8d4, hair: 0xb8a888, aura: 0xd8c890, eye: 0xfff0c8 }
  ];
  const NPC_HELMS = ['hood', 'none', 'helm', 'none', 'hood', 'crown'];
  const NPC_PROPS = ['orb', 'crystal', 'book', 'staff', 'lantern', 'none', 'cage'];

  function hashId(id) {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h;
  }
  function autoLook(id) {
    const h = hashId(id);
    const pal = NPC_PALETTE[h % NPC_PALETTE.length];
    const look = {
      robe: pal.robe, robe2: pal.robe2, trim: pal.trim, hair: pal.hair,
      helm: NPC_HELMS[(h >>> 3) % NPC_HELMS.length],
      prop: NPC_PROPS[(h >>> 6) % NPC_PROPS.length],
      aura: pal.aura, eye: pal.eye
    };
    /* vary the silhouette too, or 41 recoloured copies still read as one NPC */
    if ((h >>> 9) % 3 === 0) look.cape = true;
    if ((h >>> 11) % 4 === 0) look.trousers = true;
    if ((h >>> 13) % 4 === 0) look.veil = true;
    if ((h >>> 15) % 5 === 0) look.hairLong = true;
    if ((h >>> 17) % 6 === 0) look.spiky = true;
    if (look.helm === 'helm' || look.helm === 'crown') look.metal = pal.trim;
    return look;
  }
  function lookFor(id) { return NPC_LOOK[id] || autoLook(id); }

  function npcFigure(s) {
    const g = new THREE.Group();
    /* 用角色專用材質（plMat）：線性色域 + rim light，令 NPC 同玩家同一質感，
       唔會喺強環境光下變灰白 */
    const R3 = plRamps().G3, R4 = plRamps().G4, R2 = plRamps().G2;
    const robe  = plMat(s.robe  != null ? s.robe  : 0x2e8e7a, R3, { rimStrength: 0.42 });
    const robe2 = plMat(s.robe2 != null ? s.robe2 : 0x1f6455, R3, { rimStrength: 0.38 });
    const trim  = plMat(s.trim  != null ? s.trim  : 0xf0e8d9, R2, { rimStrength: 0.30 });
    const skin  = plMat(0xE9BC98, R4);
    const hairM = plMat(s.hair  != null ? s.hair  : 0x3a2a1e, R4);
    const metal = plMat(s.metal != null ? s.metal : 0xb9c2cc, R2, { rimStrength: 0.55 });
    const dark  = plMat(0x241f1b, R2);
    const glow  = function (hex, i) {
      return new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: i != null ? i : 1 });
    };
    const M = function (geo, mat, x, y, z, cast) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (cast !== false) m.castShadow = true;
      g.add(m); return m;
    };
    const gown = s.trousers !== true;

    /* ---------- 下身 ---------- */
    if (gown) {
      const skirt = M(new THREE.CylinderGeometry(0.52, 0.84, 1.40, 14), robe, 0, 0.82, 0);
      skirt.receiveShadow = true;
      M(new THREE.CylinderGeometry(0.60, 0.90, 0.34, 14), robe2, 0, 0.24, 0);
      M(new THREE.TorusGeometry(0.545, 0.040, 8, 20), trim, 0, 0.72, 0).rotation.x = Math.PI / 2;
      M(new THREE.BoxGeometry(0.20, 0.09, 0.30), dark, -0.17, 0.05, 0.10, false);
      M(new THREE.BoxGeometry(0.20, 0.09, 0.30), dark, 0.17, 0.05, 0.10, false);
    } else {
      [-1, 1].forEach(function (sd) {
        M(new THREE.CylinderGeometry(0.175, 0.145, 1.06, 9), robe2, sd * 0.20, 0.62, 0);
        M(new THREE.BoxGeometry(0.27, 0.18, 0.44), dark, sd * 0.20, 0.10, 0.08);
      });
    }

    /* ---------- 上身 ---------- */
    M(new THREE.CylinderGeometry(0.42, 0.60, 1.04, 12), robe, 0, 1.98, 0);
    M(new THREE.CylinderGeometry(0.47, 0.55, 0.44, 12), robe2, 0, 2.44, 0);   /* shoulder mantle */
    M(new THREE.CylinderGeometry(0.185, 0.24, 0.20, 10), trim, 0, 2.61, 0);   /* collar */
    M(new THREE.TorusGeometry(0.505, 0.042, 8, 18), trim, 0, 1.61, 0).rotation.x = Math.PI / 2;
    /* chest emblem — 化合物色提示 */
    M(new THREE.OctahedronGeometry(0.085, 0), glow(s.aura != null ? s.aura : 0x9fe8d0, 0.9), 0, 2.10, 0.44, false);

    /* ---------- 手臂 + 手 ---------- */
    let handPos = null;
    [-1, 1].forEach(function (sd) {
      /* 肩關節先兜住外套外緣，再向外傾，否則手臂會埋入軀幹 */
      const arm = M(new THREE.CylinderGeometry(0.125, 0.098, 0.76, 9), robe, sd * 0.545, 2.02, 0);
      arm.rotation.z = sd * 0.20;
      const fore = M(new THREE.CylinderGeometry(0.098, 0.082, 0.34, 9), robe2, sd * 0.645, 1.52, 0.03);
      fore.rotation.z = sd * 0.10;
      const h = M(new THREE.SphereGeometry(0.092, 10, 8), skin, sd * 0.672, 1.335, 0.06);
      if (sd > 0) handPos = h.position.clone();
    });

    /* ---------- 頭 ---------- */
    const head = M(new THREE.SphereGeometry(0.30, 16, 14), skin, 0, 2.92, 0.02);
    head.scale.set(0.92, 1.0, 0.94);
    M(new THREE.SphereGeometry(0.06, 8, 6), skin, 0, 2.86, 0.30, false);            /* nose */
    /* 眼睛（發光） */
    const eyeMat = glow(s.eye != null ? s.eye : 0xe8f4ff, 1);
    [-1, 1].forEach(function (sd) {
      const e = M(new THREE.SphereGeometry(0.045, 8, 6), eyeMat, sd * 0.105, 2.955, 0.275, false);
      e.scale.set(1, 1.15, 0.6);
    });

    /* ---------- 髮 / 頭飾 ---------- */
    const helm = s.helm || 'none';
    if (helm === 'hood') {
      const hood = M(new THREE.SphereGeometry(0.345, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), robe2, 0, 2.94, -0.02);
      hood.scale.set(1, 1.08, 1);
      /* 兜帽後垂 */
      const drape = M(new THREE.CylinderGeometry(0.22, 0.46, 1.15, 12, 1, true), robe2, 0, 2.30, -0.20);
      drape.material.side = THREE.DoubleSide;
      /* 兜帽前緣 */
      M(new THREE.TorusGeometry(0.29, 0.055, 8, 20), trim, 0, 3.00, 0.06, false).rotation.x = Math.PI / 2.3;
    } else if (helm === 'helm') {
      const cap = M(new THREE.SphereGeometry(0.325, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), metal, 0, 2.96, 0.01);
      cap.scale.set(1, 0.95, 1);
      M(new THREE.TorusGeometry(0.30, 0.05, 8, 20), metal, 0, 2.90, 0.02, false).rotation.x = Math.PI / 2;
      /* 頭燈 */
      M(new THREE.BoxGeometry(0.13, 0.11, 0.09), metal, 0, 3.03, 0.30, false);
      M(new THREE.SphereGeometry(0.045, 8, 6), glow(0xffd98a, 1), 0, 3.03, 0.35, false);
      /* 側護片 */
      [-1, 1].forEach(function (sd) {
        M(new THREE.BoxGeometry(0.07, 0.22, 0.20), metal, sd * 0.29, 2.80, 0.02, false);
      });
    } else if (helm === 'crown') {
      const cap = M(new THREE.SphereGeometry(0.315, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, 0, 2.95, 0.02);
      cap.scale.set(1, 0.95, 1);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const sh = M(new THREE.OctahedronGeometry(0.075, 0), glow(0xdff2ff, 0.95),
          Math.cos(a) * 0.26, 3.16 + (i % 2) * 0.05, Math.sin(a) * 0.26 + 0.02, false);
        sh.rotation.y = a;
      }
    } else {
      /* 普通髮型 */
      const cap = M(new THREE.SphereGeometry(0.315, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM, 0, 2.94, 0.02);
      cap.scale.set(1, 1.0, 1);
      /* 瀏海 */
      [-0.18, -0.06, 0.06, 0.18].forEach(function (bx, i) {
        M(new THREE.BoxGeometry(0.11, 0.20, 0.06), hairM, bx, 2.86 - (i % 2) * 0.03, 0.275, false).rotation.z = bx * 0.6;
      });
    }
    /* 長髮 / 面紗 */
    if (s.hairLong) {
      [-1, 1].forEach(function (sd) {
        M(new THREE.CylinderGeometry(0.10, 0.07, 1.10, 8), hairM, sd * 0.27, 2.34, -0.16);
      });
    }
    if (s.veil) {
      const veil = M(new THREE.CylinderGeometry(0.26, 0.62, 1.30, 12, 1, true), trim, 0, 2.16, -0.22);
      veil.material = new THREE.MeshBasicMaterial({ color: s.trim != null ? s.trim : 0xdff2f0, transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false });
      veil.castShadow = false;
    }

    /* ---------- 披風 ---------- */
    if (s.cape) {
      const cape = M(new THREE.CylinderGeometry(0.46, 0.86, 1.50, 12, 1, true), robe2, 0, 1.86, -0.20);
      cape.material.side = THREE.DoubleSide;
      cape.rotation.x = -0.06;
    }

    /* ---------- 尖刺點綴 ---------- */
    if (s.spiky) {
      [-1, 1].forEach(function (sd) {
        M(new THREE.ConeGeometry(0.075, 0.42, 6), metal, sd * 0.44, 2.58, -0.10).rotation.z = sd * 0.5;
      });
      M(new THREE.ConeGeometry(0.06, 0.34, 6), metal, 0, 3.24, -0.04);
    }

    /* ---------- 道具（右手） ---------- */
    const hx = handPos ? handPos.x : 0.62, hy = handPos ? handPos.y : 1.39, hz = handPos ? handPos.z : 0.05;
    switch (s.prop) {
      case 'crystal': {
        const c = M(new THREE.OctahedronGeometry(0.16, 0), glow(s.aura, 0.95), hx + 0.04, hy + 0.22, hz + 0.06, false);
        c.scale.set(0.8, 1.5, 0.8);
        g.userData.spin = c;
        break;
      }
      case 'orb': {
        const o = M(new THREE.SphereGeometry(0.135, 12, 10), glow(s.aura, 0.9), hx + 0.05, hy + 0.26, hz + 0.08, false);
        const ring = M(new THREE.TorusGeometry(0.20, 0.016, 6, 18), glow(s.aura, 0.55), hx + 0.05, hy + 0.26, hz + 0.08, false);
        ring.rotation.x = 1.1;
        g.userData.spin = o;
        break;
      }
      case 'staff': {
        M(new THREE.CylinderGeometry(0.045, 0.055, 2.30, 8), toonMat(0x6b4a30), hx + 0.04, hy + 0.72, hz + 0.04);
        M(new THREE.TorusGeometry(0.135, 0.032, 6, 16), metal, hx + 0.04, hy + 1.90, hz + 0.04, false);
        M(new THREE.OctahedronGeometry(0.10, 0), glow(s.aura, 0.95), hx + 0.04, hy + 2.02, hz + 0.04, false);
        break;
      }
      case 'hammer': {
        M(new THREE.CylinderGeometry(0.048, 0.055, 1.05, 8), toonMat(0x6b4a30), hx + 0.04, hy + 0.42, hz + 0.04);
        const hd = M(new THREE.BoxGeometry(0.44, 0.26, 0.24), metal, hx + 0.04, hy + 0.95, hz + 0.04);
        hd.rotation.z = 0.06;
        break;
      }
      case 'pick': {
        M(new THREE.CylinderGeometry(0.045, 0.05, 1.15, 8), toonMat(0x6b4a30), hx + 0.04, hy + 0.46, hz + 0.04);
        const blade = M(new THREE.BoxGeometry(0.62, 0.10, 0.12), metal, hx + 0.04, hy + 1.02, hz + 0.04);
        blade.rotation.z = 0.0;
        M(new THREE.ConeGeometry(0.07, 0.22, 6), metal, hx - 0.28, hy + 1.02, hz + 0.04).rotation.z = Math.PI / 2;
        M(new THREE.ConeGeometry(0.07, 0.22, 6), metal, hx + 0.36, hy + 1.02, hz + 0.04).rotation.z = -Math.PI / 2;
        break;
      }
      case 'lantern': {
        M(new THREE.TorusGeometry(0.075, 0.014, 6, 12), metal, hx + 0.02, hy + 0.20, hz + 0.10, false).rotation.x = Math.PI / 2;
        M(new THREE.CylinderGeometry(0.075, 0.085, 0.20, 8), metal, hx + 0.02, hy + 0.03, hz + 0.10, false);
        M(new THREE.SphereGeometry(0.062, 8, 6), glow(0xffb84d, 1), hx + 0.02, hy + 0.03, hz + 0.10, false);
        M(new THREE.ConeGeometry(0.09, 0.09, 8), metal, hx + 0.02, hy - 0.10, hz + 0.10, false).rotation.x = Math.PI;
        break;
      }
      case 'book': {
        const bk = M(new THREE.BoxGeometry(0.30, 0.40, 0.09), toonMat(0x8a4a3a), hx + 0.02, hy + 0.16, hz + 0.10);
        bk.rotation.x = -0.35;
        M(new THREE.BoxGeometry(0.26, 0.34, 0.02), toonMat(0xf4ecd8), hx + 0.02, hy + 0.16, hz + 0.15, false).rotation.x = -0.35;
        break;
      }
      case 'cage': {
        const cr = M(new THREE.TorusGeometry(0.155, 0.022, 6, 18), metal, hx + 0.04, hy + 0.26, hz + 0.08, false);
        cr.rotation.y = 0.6;
        const cr2 = M(new THREE.TorusGeometry(0.155, 0.022, 6, 18), metal, hx + 0.04, hy + 0.26, hz + 0.08, false);
        cr2.rotation.set(0, 0.6, Math.PI / 2);
        const cr3 = M(new THREE.TorusGeometry(0.155, 0.022, 6, 18), metal, hx + 0.04, hy + 0.26, hz + 0.08, false);
        cr3.rotation.set(Math.PI / 2, 0.6, 0);
        M(new THREE.SphereGeometry(0.075, 10, 8), glow(s.aura, 0.95), hx + 0.04, hy + 0.26, hz + 0.08, false);
        g.userData.spin = cr;
        break;
      }
      default: break;
    }

    /* ---------- 腳下光環（化合物色） ---------- */
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.86, 0.032, 6, 32),
      new THREE.MeshBasicMaterial({ color: s.aura != null ? s.aura : 0x9fe8d0, transparent: true, opacity: 0.55, depthWrite: false })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.07;
    g.add(ring);
    g.userData.auraRing = ring;

    return g;
  }

  function buildNodeMeshes() {    nodes.forEach(n => {
      const g = new THREE.Group();
      const y = heightAt(n.x, n.z);
      let color;
      if (n.type === 'npc') color = 0x4fd6a4;
      else if (n.type === 'chest') color = 0xffc85f;
      else if (n.type === 'guild') color = 0x6fb8e8;
      else if (n.type === 'shop') color = 0xff9d5c;
      else color = 0xa99ff0;

      if (n.type === 'npc') {
        if (n.id === 'n4') { g.add(buildNunKeeper()); }
        else { g.add(npcFigure(lookFor(n.id))); }
        /* 每位 NPC 腳下加一個柔光地貼，令佢喺場景中更突出 */
        const pad = new THREE.Mesh(
          new THREE.CircleGeometry(1.05, 24),
          new THREE.MeshBasicMaterial({
            color: lookFor(n.id).aura, transparent: true,
            opacity: 0.10, depthWrite: false, side: THREE.DoubleSide
          })
        );
        pad.rotation.x = -Math.PI / 2; pad.position.y = 0.045; g.add(pad);
      } else if (n.type === 'chest') {
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(2.4, 1.5, 1.7),
          toonMat(0xb07f2c)
        );
        base.position.y = 0.85; base.castShadow = true; g.add(base);
        const lid = new THREE.Mesh(
          new THREE.BoxGeometry(2.5, 0.55, 1.8),
          toonMat(0xe8c26a, 0x3a2a08)
        );
        lid.position.y = 1.85; g.add(lid);
      } else if (n.type === 'guild') {
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(6.4, 3.2, 5.2),
          toonMat(0x3b4a63)
        );
        wall.position.y = 1.6; wall.castShadow = true; wall.receiveShadow = true; g.add(wall);
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(5.2, 2.6, 4),
          toonMat(0x27405c)
        );
        roof.position.y = 4.5; roof.rotation.y = Math.PI / 4; roof.castShadow = true; g.add(roof);
        const door = new THREE.Mesh(
          new THREE.BoxGeometry(1.5, 2.2, 0.25),
          toonMat(0x8a5a2b)
        );
        door.position.set(0, 1.1, 2.62); g.add(door);
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(2.8, 1.15, 0.2),
          animeToonMaterial({ color: 0x5aa8e0, emissive: 0x1b5c85, emissiveIntensity: 0.45 })
        );
        sign.position.set(0, 3.55, 2.7); g.add(sign);
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(2.4, 0.18, 0.1),
          animeToonMaterial({ color: 0xe8f4ff, emissive: 0x9fd8ff, emissiveIntensity: 0.5 })
        );
        stripe.position.set(0, 3.55, 2.82); g.add(stripe);
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.09, 0.09, 3.2, 6),
          toonMat(0x9aa8b8)
        );
        pole.position.set(3.1, 3.2, 2.2); g.add(pole);
        const flag = new THREE.Mesh(
          new THREE.PlaneGeometry(1.5, 0.9),
          toonMat(0x6fb8e8, null, { side: THREE.DoubleSide })
        );
        flag.position.set(3.85, 4.2, 2.2); g.add(flag);
      } else if (n.type === 'shop') {
        const counter = new THREE.Mesh(
          new THREE.BoxGeometry(4.2, 1.2, 2.4),
          toonMat(0x7a5433)
        );
        counter.position.y = 0.6; counter.castShadow = true; g.add(counter);
        const roof = new THREE.Mesh(
          new THREE.BoxGeometry(4.8, 0.22, 3.0),
          toonMat(0xd2691e)
        );
        roof.position.set(0, 3.0, 0); roof.rotation.x = 0.12; roof.castShadow = true; g.add(roof);
        [[-1.9, -1.3], [1.9, -1.3], [-1.9, 1.3], [1.9, 1.3]].forEach(function (p) {
          const post = new THREE.Mesh(
            new THREE.CylinderGeometry(0.1, 0.1, 3.0, 6),
            toonMat(0x8a6a45)
          );
          post.position.set(p[0], 1.5, p[1]); g.add(post);
        });
        const crate = new THREE.Mesh(
          new THREE.BoxGeometry(1.0, 1.0, 1.0),
          toonMat(0x9a7040)
        );
        crate.position.set(1.5, 0.5, 1.9); crate.rotation.y = 0.4; g.add(crate);
        const crate2 = crate.clone(); crate2.position.set(0.55, 0.5, 2.1); crate2.scale.setScalar(0.8); g.add(crate2);
        const lamp = new THREE.PointLight(0xffb36b, 0.9, 14, 2);
        lamp.position.set(0, 2.4, 0); g.add(lamp);
      } else {
        const cr = new THREE.Mesh(
          new THREE.OctahedronGeometry(1.35, 0),
          animeToonMaterial({ color: 0xb0a2ff, emissive: 0x6344d8, emissiveIntensity: 1.1, rimColor: 0xe1dbff, rimStrength: 0.5 })
        );
        cr.position.y = 1.9; cr.scale.y = 1.5; g.add(cr);
        const pl = new THREE.PointLight(0x8b6dff, 0.8, 16, 2);
        pl.position.y = 2.2; g.add(pl);
      }

      /* The marker used to run emissiveIntensity 1.3 on its own colour, which
         ACES pushed to pure white: every quest gem in town read as a blank white
         diamond floating over the roofs, and the guild's sat in front of the
         CHEMISTRY sign. A marker needs to be legible, not incandescent - so the
         emissive drops to a tint and the shape keeps its own colour. */
      const marker = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        animeToonMaterial({ color: color, emissive: color, emissiveIntensity: 0.45, transparent: true, opacity: 0.95, rimStrength: 0.46 })
      );
      marker.position.y = n.type === 'npc' ? 5.0 : (n.type === 'guild' ? 7.2 : n.type === 'shop' ? 4.6 : 3.6);
      g.add(marker);

      g.position.set(n.x, y, n.z);
      scene.add(g);
      const col = { x: n.x, z: n.z, r: n.colliderR || 1.9 };
      colliders.push(col);
      nodeMeshes.set(n.id, {
        group: g, marker, baseColor: color,
        collider: col, colliderR: n.colliderR || 1.9,
        hidden: false, fade: null
      });
    });
  }

  /* ============================================================
     玩家角色重製 — 依 docs/角色规格-v1.md
     · 純程序化幾何，所有顏色經 plS() 轉線性（規格 §0 問題 1、§6）
     · 角色專用 toon ramp G2/G3/G4（§7），不動世界的 TOON
     · 每個 Group 內按「材質」合併幾何 → 1 mesh = 1 draw call（§2.0、§11）
     ============================================================ */

  /* sRGB → 線性：寫進材質前先轉，否則上屏被 renderer 二次編碼抬亮。
     回傳 Color 物件而不是 hex —— 暗色（鞋底／褲襪）轉線性後數值只有 0.005 級，
     用 getHex() 量化到 8 bit 會把暗階全部壓到 1~4，明度階梯就沒了。 */
  function plS(hex) {
    const c = new THREE.Color(hex);
    if (c.convertSRGBToLinear) c.convertSRGBToLinear();
    return c;
  }

  /* 自訂 toon ramp（世界用 4 階太黑，角色另建） */
  function plGradTex(vals) {
    const n = vals.length, d = new Uint8Array(n * 4);
    vals.forEach(function (v, i) {
      const b = Math.round(v * 255);
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
    });
    const t = new THREE.DataTexture(d, n, 1, THREE.RGBAFormat);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false; t.needsUpdate = true;
    return t;
  }
  let _plRamps = null;
  function plRamps() {
    if (!_plRamps) _plRamps = {
      G2: plGradTex([0.62, 1.00]),                  // 硬面：皮、金屬、鞋底
      G3: plGradTex([0.52, 0.78, 1.00]),            // 布：外套、裙、領巾
      G4: plGradTex([0.46, 0.66, 0.84, 1.00])       // 有機：膚、髮、臉
    };
    return _plRamps;
  }

  /* 角色材質：hex 是「上屏目標色」，內部先轉線性 */
  function plMat(hex, ramp, opt) {
    const m = animeToonMaterial({
      color: plS(hex), gradientMap: ramp,
      rimColor: opt && opt.rimColor ? opt.rimColor : 0xcdeaff,
      rimStrength: opt && opt.rimStrength != null ? opt.rimStrength : 0.32
    });
    if (opt) {
      if (opt.double) m.side = THREE.DoubleSide;
      if (opt.back) m.side = THREE.BackSide;
      if (opt.flat) m.flatShading = true;
      if (opt.vc) m.vertexColors = true;      /* 顏色寫在頂點色裡：一個 mesh 多種顏色仍是 1 個 draw call */
    }
    return m;
  }

  /* 幾何合併：烘矩陣 → 合成一個 BufferGeometry（r128 沒有 BufferGeometryUtils） */
  function plMerge(items) {
    const gs = items.map(function (it) {
      let g = it.g.clone();
      if (it.m) g.applyMatrix4(it.m);
      if (g.index) g = g.toNonIndexed();
      return g;
    });
    let n = 0;
    gs.forEach(function (g) { n += g.attributes.position.count; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let o = 0;
    gs.forEach(function (g) {
      pos.set(g.attributes.position.array, o * 3);
      if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      o += g.attributes.position.count;
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.computeBoundingSphere();
    return out;
  }

  /* 位置／旋轉／縮放 → Matrix4 */
  function plM(x, y, z, rx, ry, rz, sx, sy, sz) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
    const s = (sx == null) ? 1 : sx;
    return new THREE.Matrix4().compose(
      new THREE.Vector3(x || 0, y || 0, z || 0), q,
      new THREE.Vector3(s, (sy == null) ? s : sy, (sz == null) ? s : sz));
  }

  /* Lathe 捷徑：[ [r,y], ... ] */
  function plLathe(pts, seg) {
    return new THREE.LatheGeometry(pts.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), seg);
  }

  /* 刀片髮：4 面錐壓扁成刀狀，原點在髮根、尖端朝 +y */
  function plLock(len, w, thick, segs) {
    const g = new THREE.ConeGeometry(w, len, 4, segs || 2);
    g.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, thick == null ? 0.42 : thick));
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(0, len / 2, 0));
    return g;
  }

  /* 臉部貼圖（規格 §3.2）：canvas 512×768，phi/theta 逐一換算成像素 */
  /* ======================================================================
     角色造型工具（buildPlayer 專用）
     全部是程序幾何，沒有任何外部模型或貼圖檔。
     · plTube   環狀放樣管：每一圈可有不同的寬、前後深度、方度與摺皺
     · plBand   貼合剖面的弧帶（外推 d，用來疊在別的件上面）
     · plStrand 扁平錐形髮束
     · plPatch / plStrip  投影到頭骨曲面的臉部貼片
     角度慣例與 r128 CylinderGeometry 相同：θ=0 在 +z，直接寫角度，不加 π/2。
     ====================================================================== */

  /* 摺皺：[n, amp, phase, n2, amp2, phase2] → amp·cos(n·a+ph) + amp2·cos(n2·a+ph2) */
  function plFold(f, a) {
    if (!f) return 0;
    let v = 0;
    if (f[1]) v += f[1] * Math.cos(f[0] * a + (f[2] || 0));
    if (f[4]) v += f[4] * Math.cos(f[3] * a + (f[5] || 0));
    return v;
  }

  /* 環狀放樣。rings 必須由下而上（y 遞增）。
     ring: { y, rx, rzF, rzB, sq, ox, oz, fold, wob, wave }
       rx  半寬；rzF / rzB 前 / 後深度（前後不對稱）；sq 超橢圓方度（2=橢圓，>2 較方）
       fold 徑向摺皺；wob 下擺上下起伏；wave 垂直於表面的波紋（披風用）
     opt: { a0, aLen, capTop, capBot } */
  function plTube(rings, seg, opt) {
    opt = opt || {};
    const nr = rings.length, cols = seg + 1;
    const a0 = opt.a0 || 0, aLen = (opt.aLen == null) ? Math.PI * 2 : opt.aLen;
    const pos = [], uv = [], idx = [];
    for (let i = 0; i < nr; i++) {
      const r = rings[i];
      const rzF = (r.rzF != null) ? r.rzF : r.rx, rzB = (r.rzB != null) ? r.rzB : rzF;
      const e = 2 / (r.sq || 2);
      for (let j = 0; j <= seg; j++) {
        const a = a0 + (j / seg) * aLen;
        const s = Math.sin(a), c = Math.cos(a), f = 1 + plFold(r.fold, a);
        pos.push((r.ox || 0) + r.rx * f * Math.sign(s) * Math.pow(Math.abs(s), e),
          r.y + plFold(r.wob, a),
          (r.oz || 0) + (c >= 0 ? rzF : rzB) * f * Math.sign(c) * Math.pow(Math.abs(c), e) + plFold(r.wave, a));
        uv.push(j / seg, i / (nr - 1));
      }
    }
    for (let i = 0; i < nr - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const cap = function (ring, up) {
      const k = pos.length / 3, r = rings[ring];
      pos.push(r.ox || 0, r.y, r.oz || 0); uv.push(0.5, up ? 1 : 0);
      for (let j = 0; j < seg; j++) {
        const a = ring * cols + j, b = a + 1;
        if (up) idx.push(k, a, b); else idx.push(k, b, a);
      }
    };
    if (opt.capTop) cap(nr - 1, true);
    if (opt.capBot) cap(0, false);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    if (aLen >= Math.PI * 2 - 1e-6) {          /* 接縫兩側法線平均，避免一條陰影線 */
      const n = g.attributes.normal;
      for (let i = 0; i < nr; i++) {
        const a = i * cols, b = a + seg;
        const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
        const l = Math.hypot(x, y, z) || 1;
        n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
      }
    }
    return g;
  }

  /* 在 rings 這條剖面上取 y 高度（線性內插），給疊件與定位用。
     摺皺的「褶數」不內插（內插會變成非整數、相位整圈跑掉），只內插振幅。 */
  function plRingAt(rings, y) {
    let i = 0;
    while (i < rings.length - 2 && y > rings[i + 1].y) i++;
    const a = rings[i], b = rings[i + 1];
    const t = Math.max(0, Math.min(1, (y - a.y) / ((b.y - a.y) || 1)));
    const L = function (k, d) {
      const va = (a[k] != null) ? a[k] : d, vb = (b[k] != null) ? b[k] : d;
      return va + (vb - va) * t;
    };
    const F = function (k) {
      const fa = a[k], fb = b[k];
      if (!fa && !fb) return null;
      const src = fa || fb, out = [src[0]];
      for (let q = 1; q < src.length; q++) {
        const va = (fa && fa[q] != null) ? fa[q] : 0, vb = (fb && fb[q] != null) ? fb[q] : 0;
        out.push(va + (vb - va) * t);
      }
      return out;
    };
    const ra = (a.rzF != null) ? a.rzF : a.rx, rb = (b.rzF != null) ? b.rzF : b.rx;
    const ba = (a.rzB != null) ? a.rzB : ra, bb = (b.rzB != null) ? b.rzB : rb;
    return {
      y: y, rx: L('rx', 0), rzF: ra + (rb - ra) * t, rzB: ba + (bb - ba) * t,
      sq: L('sq', 2), ox: L('ox', 0), oz: L('oz', 0), fold: F('fold'), wob: F('wob'), wave: F('wave')
    };
  }

  /* 貼合弧帶：沿 rings 剖面在 y0..y1 之間取樣，整體外推 d。
     疊在別的件上面時 d 必須 ≥ 0.015，否則會被埋進去。
     simple=true 只留上下兩圈（薄邊）；否則上下各收一圈做出厚度（lip=0 時收成水平環）。 */
  function plBand(rings, y0, y1, d, a0, aLen, seg, rows, simple, lip) {
    const out = [], n = rows || 1;
    const edge = (lip == null) ? Math.min(0.010, (y1 - y0) * 0.3) : lip;
    const push = function (y, dd) {
      const r = plRingAt(rings, y);
      r.rx += dd; r.rzF += dd; r.rzB += dd; out.push(r);
    };
    if (simple) { push(y0, d); push(y1, d); }
    else {
      push(y0, edge ? 0.003 : d - 0.004); push(y0 + edge, d);
      for (let i = 1; i < n; i++) push(y0 + (y1 - y0) * (i / n), d);
      push(y1 - edge, d); push(y1, edge ? 0.003 : d - 0.004);
    }
    return plTube(out, seg, { a0: a0, aLen: aLen });
  }

  /* 剖面上 (角度 a, 高度 y) 的點，外推 d */
  function plSurf(rings, a, y, d) {
    const r = plRingAt(rings, y), e = 2 / (r.sq || 2);
    const s = Math.sin(a), c = Math.cos(a), rz = (c >= 0) ? r.rzF : r.rzB;
    return new THREE.Vector3((r.ox || 0) + (r.rx + d) * Math.sign(s) * Math.pow(Math.abs(s), e),
      y, (r.oz || 0) + (rz + d) * Math.sign(c) * Math.pow(Math.abs(c), e));
  }

  /* 幾何合併＋頂點色：items = [{ g, m?, c?, vc? }]
     c 是 sRGB 色碼（內部轉線性）；vc=true 則沿用幾何自帶的 color 屬性。 */
  function plMergeV(items) {
    const gs = items.map(function (it) {
      let g = it.g.clone();
      if (it.m) g.applyMatrix4(it.m);
      if (g.index) g = g.toNonIndexed();
      return g;
    });
    let n = 0;
    gs.forEach(function (g) { n += g.attributes.position.count; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
    let o = 0;
    gs.forEach(function (g, k) {
      const it = items[k], cnt = g.attributes.position.count;
      const cc = (it.c == null) ? null : (it.c.isColor ? it.c : plS(it.c));
      const gc = (it.vc && g.attributes.color) ? g.attributes.color.array : null;
      pos.set(g.attributes.position.array, o * 3);
      if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      for (let i = 0; i < cnt; i++) {
        const q = (o + i) * 3;
        if (gc) { col[q] = gc[i * 3]; col[q + 1] = gc[i * 3 + 1]; col[q + 2] = gc[i * 3 + 2]; }
        else { col[q] = cc ? cc.r : 1; col[q + 1] = cc ? cc.g : 1; col[q + 2] = cc ? cc.b : 1; }
      }
      o += cnt;
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  }

  /* 扁平錐形髮束：pts 是中心線，wAt / tAt 是半寬與半厚，ref 是「外側」的參考點。
     尖端收成一個頂點（pts 的最後一點）。 */
  function plStrand(pts, wAt, tAt, sides, ref) {
    const n = pts.length, pos = [], uv = [], idx = [];
    const T = new THREE.Vector3(), O = new THREE.Vector3(), B = new THREE.Vector3();
    for (let i = 0; i < n - 1; i++) {
      const t = i / (n - 1);
      T.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      O.subVectors(pts[i], ref); O.addScaledVector(T, -O.dot(T));
      if (O.lengthSq() < 1e-8) O.set(0, 0, 1);
      O.normalize(); B.crossVectors(T, O).normalize();
      const w = wAt(t), th = tAt(t);
      for (let j = 0; j < sides; j++) {
        const a = j / sides * Math.PI * 2, ca = Math.cos(a) * th, sa = Math.sin(a) * w;
        pos.push(pts[i].x + O.x * ca + B.x * sa, pts[i].y + O.y * ca + B.y * sa, pts[i].z + O.z * ca + B.z * sa);
        uv.push(j / sides, t);
      }
    }
    for (let i = 0; i < n - 2; i++) {
      for (let j = 0; j < sides; j++) {
        const a = i * sides + j, b = i * sides + (j + 1) % sides, c = a + sides, d = b + sides;
        idx.push(a, b, c, b, d, c);
      }
    }
    const k = pos.length / 3, tip = pts[n - 1], base = (n - 2) * sides;
    pos.push(tip.x, tip.y, tip.z); uv.push(0.5, 1);
    for (let j = 0; j < sides; j++) idx.push(base + j, base + (j + 1) % sides, k);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /* 頭骨曲面：phi 方位角（0=+z，往 +x 為正），theta 與 +y 的夾角。
     與 buildPlayer 的 skullGeo 完全同一組數字，所以貼片一定貼在臉上。 */
  const PL_SKULL = { rx: 0.315, ry: 0.330, rz: 0.3102 };
  function plSkull(phi, theta, lift) {
    const S = PL_SKULL, sr = Math.sin(theta), y = S.ry * Math.cos(theta);
    const k = 1 - 0.24 * THREE.MathUtils.smoothstep(-y, 0.05, 0.31);
    const x = S.rx * sr * Math.sin(phi) * k, z = S.rz * sr * Math.cos(phi);
    let nx = x / (S.rx * S.rx * k), ny = y / (S.ry * S.ry), nz = z / (S.rz * S.rz);
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const d = lift || 0;
    return [x + nx * d, y + ny * d, z + nz * d, nx, ny, nz];
  }

  /* 臉部貼片：把 (u,v) 平面上的逆時針外形投影到頭骨，沿法線抬高 lift。
     inner 是內部縮放圈數（越大越貼合曲面）；flip 用於鏡像的那一側。 */
  function plPatch(outline, map, lift, inner, color, colorAt, flip) {
    const n = outline.length, pos = [], nor = [], col = [], idx = [];
    let cu = 0, cv = 0;
    outline.forEach(function (p) { cu += p[0]; cv += p[1]; });
    cu /= n; cv /= n;
    const put = function (u, v) {
      const q = map(u, v), p = plSkull(q[0], q[1], lift);
      pos.push(p[0], p[1], p[2]); nor.push(p[3], p[4], p[5]);
      const c = colorAt ? colorAt(u, v) : color;
      if (c) col.push(c.r, c.g, c.b); else col.push(1, 1, 1);
      return pos.length / 3 - 1;
    };
    const c0 = put(cu, cv), rings = [];
    for (let k = 1; k <= inner; k++) {
      const s = k / inner, ring = [];
      for (let i = 0; i < n; i++) ring.push(put(cu + (outline[i][0] - cu) * s, cv + (outline[i][1] - cv) * s));
      rings.push(ring);
    }
    for (let i = 0; i < n; i++) idx.push(c0, rings[0][i], rings[0][(i + 1) % n]);
    for (let k = 0; k < inner - 1; k++) {
      for (let i = 0; i < n; i++) {
        const a = rings[k][i], b = rings[k][(i + 1) % n], c = rings[k + 1][i], d = rings[k + 1][(i + 1) % n];
        idx.push(a, c, b, b, c, d);
      }
    }
    if (flip) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  /* 臉部細條（睫毛、眉毛、嘴）：us 是參數樣本，vA / vB 是下緣與上緣 */
  function plStrip(us, vA, vB, map, lift, color, colorAt, flip) {
    const pos = [], nor = [], col = [], idx = [];
    us.forEach(function (u, i) {
      [vA(u), vB(u)].forEach(function (v, k) {
        const q = map(u, v), p = plSkull(q[0], q[1], lift);
        pos.push(p[0], p[1], p[2]); nor.push(p[3], p[4], p[5]);
        const c = colorAt ? colorAt(u, v, k) : color;
        if (c) col.push(c.r, c.g, c.b); else col.push(1, 1, 1);
      });
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
    if (flip) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  /* 頭髮外殼：從髮際線（thMax(phi)）往上收成一頂點，lip 是內收的一圈（做出厚度） */
  function plCap(c, ax, thMax, seg, rows, lip) {
    const pos = [], uv = [], idx = [], cols = seg + 1, total = rows + (lip ? 1 : 0);
    const put = function (phi, th, k) {
      const sr = Math.sin(th);
      pos.push(c[0] + ax[0] * k * sr * Math.sin(phi), c[1] + ax[1] * k * Math.cos(th), c[2] + ax[2] * k * sr * Math.cos(phi));
      uv.push(phi / (Math.PI * 2), 1 - th / Math.PI);
    };
    for (let i = 0; i <= total; i++) {
      for (let j = 0; j <= seg; j++) {
        const phi = (j % seg) / seg * Math.PI * 2, tm = thMax(phi);
        if (lip && i === 0) put(phi, tm, lip);
        else put(phi, Math.max(0.10, tm * (1 - (i - (lip ? 1 : 0)) / rows)), 1);
      }
    }
    for (let i = 0; i < total; i++) {
      for (let j = 0; j < seg; j++) {
        const a = i * cols + j, b = a + 1, c2 = a + cols, d = c2 + 1;
        idx.push(a, b, c2, b, d, c2);
      }
    }
    const k = pos.length / 3, top = total * cols;
    pos.push(c[0], c[1] + ax[1], c[2]); uv.push(0.5, 1);
    for (let j = 0; j < seg; j++) idx.push(k, top + j, top + j + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const n = g.attributes.normal;
    for (let i = 0; i <= total; i++) {
      const a = i * cols, b = a + seg;
      const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1;
      n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
    }
    return g;
  }

  /* 臉部貼圖（規格 §3.2 的座標系）：canvas 512×768。
     只畫膚色、下顎陰影、腮紅與眼窩陰影；眼睛、眉毛、嘴改成立體幾何。 */
  function makeFaceTexture() {
    const W = 512, H = 768;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = '#E9BC98'; x.fillRect(0, 0, W, H);
    const soft = function (px, py, r, sy, rgb, a) {
      const rg = x.createRadialGradient(px, py, 2, px, py, r);
      rg.addColorStop(0, 'rgba(' + rgb + ',' + a + ')'); rg.addColorStop(1, 'rgba(' + rgb + ',0)');
      x.save(); x.translate(px, py); x.scale(1, sy); x.translate(-px, -py);
      x.fillStyle = rg; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill(); x.restore();
    };
    const g = x.createLinearGradient(0, 440, 0, H);          /* 下顎陰影 */
    g.addColorStop(0, 'rgba(201,143,112,0)'); g.addColorStop(1, 'rgba(201,143,112,0.55)');
    x.fillStyle = g; x.fillRect(0, 440, W, H - 440);
    soft(351, 432, 40, 0.62, '240,128,128', 0.42);         /* 腮紅 */
    soft(161, 432, 40, 0.62, '240,128,128', 0.42);
    soft(372, 362, 54, 0.80, '190,128,100', 0.26);         /* 眼窩陰影（襯托立體眼睛） */
    soft(140, 362, 54, 0.80, '190,128,100', 0.26);
    soft(256, 420, 14, 0.55, '201,143,112', 0.45);         /* 鼻底陰影 */
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.anisotropy = 4;
    return t;
  }

  function buildPlayer() {
    const CR = plRamps(), G2 = CR.G2, G3 = CR.G3, G4 = CR.G4;
    const TAU = Math.PI * 2;

    /* ---- 比例常數（規格 §1，腳底 y=0、頭頂 3.26） ---- */
    const P = {
      ySoleBot: 0.000, yHip: 1.500, ySkirtHem: 1.120, yBelt: 1.580,
      yTorsoPiv: 1.700, yChest: 2.120, yShoulder: 2.260, yNeck: 2.300,
      yChin: 2.400, yHeadC: 2.730, ySkullTop: 3.060, yAhoge: 3.260
    };
    const R = {
      headX: 0.315, headY: 0.330, headZ: 0.310,
      shoulderPivX: 0.265, hipPivX: 0.145,
      ZS_TORSO: 0.74, ZS_SKIRT: 0.88
    };
    /* 臉貼圖方位補償：r128 SphereGeometry 的 u=0.25 對應 +z，故為 0。 */
    const FACE_OFFSET = 0;
    /* 頭部整體縮放（與 ensureCharGear 的 HEAD_Y / SKULL_* 對應，不可改） */
    const HEAD_SCALE = [0.79, 0.84, 0.83], HEAD_LIFT = 0.035;

    /* ---- 配色（§6，全部是上屏目標色，寫進材質由 plMat 轉線性） ---- */
    const C = {
      coat: 0x343A4D, coatDark: 0x202638, tights: 0x382D2D,
      skirt: 0x30374A, skirtIn: 0x171B28,
      cream: 0xF0E8D9, creamDim: 0xCFC1AA,
      skin: 0xE9BC98, skinDim: 0xC98F70,
      hair: 0x5A3828, hairDark: 0x342018,
      leather: 0x6F4933, leatherDark: 0x3A261D, sole: 0x201713,
      gold: 0xC28A36, goldLight: 0xE4BD69,
      scarf: 0x343A4D, silver: 0xBFC5C8, red: 0xA84335, bedroll: 0xA88764
    };
    const MAT = {
      coat: plMat(C.coat, G3, { double: true, vc: true }),
      coatDark: plMat(C.coatDark, G3),
      tights: plMat(C.tights, G3),
      skirt: plMat(C.skirt, G3, { flat: true, double: true, vc: true }),
      skirtIn: plMat(C.skirtIn, G3, { back: true }),
      cream: plMat(C.cream, G3, { double: true }),
      creamDim: plMat(C.creamDim, G3, { double: true }),
      skin: plMat(C.skin, G4),
      skinDim: plMat(C.skinDim, G4),
      hair: plMat(C.hair, G4, { double: true, vc: true }),
      hairDark: plMat(C.hairDark, G4, { flat: true }),
      leather: plMat(C.leather, G2),
      leatherDark: plMat(C.leatherDark, G2),
      sole: plMat(C.sole, G2),
      gold: plMat(C.gold, G2),
      goldLight: plMat(C.goldLight, G2),
      scarf: plMat(C.scarf, G3, { double: true, vc: true }),
      silver: plMat(C.silver, G2),
      red: plMat(C.red, G3, { double: true }),
      bedroll: plMat(C.bedroll, G3),
      /* 固定色多色材質：顏色寫在頂點色裡，一個 mesh 只要一個 draw call */
      hard: plMat(0xffffff, G2, { vc: true }),
      cloth: plMat(0xffffff, G3, { vc: true, double: true }),
      organic: plMat(0xffffff, G4, { vc: true }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false })
    };

    /* Mark character materials for live re-skinning (we clone so world objects are unaffected). */
    MAT.coat.userData = { role: 'coat', orig: C.coat };
    MAT.coatDark.userData = { role: 'coatDark', orig: C.coatDark };
    MAT.skirt.userData = { role: 'skirt', orig: C.skirt };
    MAT.scarf.userData = { role: 'scarf', orig: C.scarf };
    MAT.hair.userData = { role: 'hair', orig: C.hair };
    MAT.hairDark.userData = { role: 'hairDark', orig: C.hairDark };
    MAT.tights.userData = { role: 'tights', orig: C.tights };
    Object.keys(MAT).forEach(k => { if (!MAT[k].userData.role) MAT[k].userData = { role: 'fixed' }; });
    charMats = MAT;   // module-level reference for live re-skinning

    function put(parent, geo, material, cast) {
      const m = new THREE.Mesh(geo, material);
      m.castShadow = (cast !== false);
      parent.add(m);
      return m;
    }
    const V = function (x, y, z) { return new THREE.Vector3(x, y, z); };
    const WHITE = new THREE.Color(1, 1, 1);
    /* 換色時 applyCharacterLook 用 darken(coat, 0.62)（sRGB 空間），
       換算成線性就是 0.62^2.2 ≈ 0.349，所以深色部位用頂點色係數就能跟著外套換色 */
    const COAT_DARK = new THREE.Color(0.349, 0.349, 0.349);
    const SKIRT_IN = new THREE.Color(0.268, 0.268, 0.268);   /* skirt × 0.55 */
    const HAIR_SHADE = new THREE.Color(0.72, 0.72, 0.72);
    const SCARF_SHADE = new THREE.Color(0.72, 0.72, 0.72);
    const linspace = function (a, b, n) { const o = []; for (let i = 0; i < n; i++) o.push(a + (b - a) * i / (n - 1)); return o; };
    const plFace = function (a, x, y, z) {      /* 圓盤軸線朝 (sin a, 0, cos a) */
      return plM(x, y, z, 0, a, 0).multiply(plM(0, 0, 0, Math.PI / 2, 0, 0));
    };

    player = new THREE.Group();

    /* ================= 腿 + 靴（pivot 在髖，§2.10） ================= */
    limbs.legs = [];
    const SHIN = [
      { y: -0.530, rx: 0.076, rzF: 0.078, rzB: 0.082, sq: 2.1 },
      { y: -0.300, rx: 0.090, rzF: 0.086, rzB: 0.106, sq: 2.1 },   /* 小腿肚在後 */
      { y: -0.120, rx: 0.096, rzF: 0.092, rzB: 0.102, sq: 2.1 },
      { y:  0.000, rx: 0.094, rzF: 0.092, rzB: 0.096, sq: 2.1 }
    ];
    const SHAFT = [
      { y: -0.800, rx: 0.096, rzF: 0.098, rzB: 0.104, sq: 2.2 },
      { y: -0.640, rx: 0.100, rzF: 0.100, rzB: 0.110, sq: 2.2 },
      { y: -0.500, rx: 0.112, rzF: 0.112, rzB: 0.120, sq: 2.2 },
      { y: -0.440, rx: 0.116, rzF: 0.116, rzB: 0.124, sq: 2.2 },   /* 靴口最寬 */
      { y: -0.400, rx: 0.100, rzF: 0.098, rzB: 0.106, sq: 2.2 }    /* 收向小腿 */
    ];
    /* 鞋面：沿腳長放樣（之後轉 90° 讓 y 軸變成 z 軸；rzF=朝下、rzB=朝上） */
    const FOOT = [
      { y: -0.130, rx: 0.062, rzF: 0.062, rzB: 0.060, sq: 2.3 },
      { y: -0.100, rx: 0.088, rzF: 0.070, rzB: 0.092, sq: 2.3 },
      { y: -0.040, rx: 0.100, rzF: 0.070, rzB: 0.106, sq: 2.3 },
      { y:  0.030, rx: 0.104, rzF: 0.070, rzB: 0.100, sq: 2.3 },
      { y:  0.090, rx: 0.100, rzF: 0.070, rzB: 0.082, sq: 2.3 },
      { y:  0.140, rx: 0.090, rzF: 0.068, rzB: 0.062, sq: 2.3 },
      { y:  0.172, rx: 0.068, rzF: 0.062, rzB: 0.044, sq: 2.3 },
      { y:  0.190, rx: 0.036, rzF: 0.046, rzB: 0.026, sq: 2.3 },
      { y:  0.197, rx: 0.012, rzF: 0.026, rzB: 0.012, sq: 2.3 }    /* 圓頭 */
    ];
    const SOLE = FOOT.filter(function (r, i) { return i % 2 === 0; })
      .map(function (r) { return { y: r.y, rx: r.rx + 0.008, rzF: 0.045, rzB: 0.045, sq: 4 }; });
    [-1, 1].forEach(function (sd) {
      const upperLeg = new THREE.Group();
      upperLeg.position.set(R.hipPivX * sd, P.yHip, 0);
      /* 大腿：上細、中段最寬、膝蓋收細；中心線略向內收，避免髖球戳出裙外 */
      const THIGH = [
        { y: -0.575, rx: 0.090, rzF: 0.092, rzB: 0.098, sq: 2.1 },
        { y: -0.400, rx: 0.100, rzF: 0.104, rzB: 0.110, sq: 2.1, ox: -sd * 0.004 },
        { y: -0.200, rx: 0.106, rzF: 0.112, rzB: 0.118, sq: 2.1, ox: -sd * 0.008 },
        { y: -0.040, rx: 0.102, rzF: 0.106, rzB: 0.112, sq: 2.1, ox: -sd * 0.012 },
        { y:  0.015, rx: 0.096, rzF: 0.098, rzB: 0.104, sq: 2.1, ox: -sd * 0.012 }
      ];
      put(upperLeg, plMerge([
        { g: new THREE.SphereGeometry(0.100, 8, 5) },
        { g: plTube(THIGH, 12) },
        { g: new THREE.SphereGeometry(0.098, 10, 6), m: plM(0, -0.56, 0) }
      ]), MAT.tights);

      const lowerLeg = new THREE.Group();
      lowerLeg.position.set(0, -0.56, 0);
      put(lowerLeg, plTube(SHIN, 12), MAT.tights);
      const boot = [
        { g: plTube(SHAFT, 14), c: C.leather },
        { g: plBand(SHAFT, -0.475, -0.405, 0.016, 0, TAU, 14, 1), c: C.leather },         /* 翻摺靴口 */
        { g: plBand(SHAFT, -0.418, -0.392, 0.034, 0, TAU, 14, 1), c: C.cream },          /* 靴口滾邊 */
        { g: plBand(SHAFT, -0.725, -0.685, 0.016, 0, TAU, 14, 1), c: C.leatherDark }     /* 腳踝束帶 */
      ];
      [-0.50, -0.56, -0.62, -0.68].forEach(function (y) {
        const p = plSurf(SHAFT, 0, y, 0.010);
        boot.push({ g: new THREE.BoxGeometry(0.074, 0.014, 0.012), m: plM(0, p.y, p.z), c: C.cream });
      });
      const bk = plSurf(SHAFT, sd * 0.75, -0.705, 0.022);
      boot.push({ g: new THREE.BoxGeometry(0.040, 0.052, 0.014), m: plM(bk.x, bk.y, bk.z, 0, sd * 0.75, 0), c: C.gold });
      put(lowerLeg, plMergeV(boot), MAT.hard);

      const foot = new THREE.Group();
      foot.position.set(0, -0.785, 0.055);
      const RX = Math.PI / 2;
      const footItems = [
        { g: plTube(FOOT, 10, { capTop: true, capBot: true }), m: plM(0, 0, 0, RX, 0, 0), c: C.leather },
        { g: plTube(SOLE, 10, { capTop: true, capBot: true }), m: plM(0, -0.105, 0, RX, 0, 0), c: C.sole }
      ];
      [-0.070, 0.020, 0.105].forEach(function (z) {          /* 鞋底防滑紋 */
        footItems.push({ g: new THREE.BoxGeometry(0.150, 0.012, 0.028), m: plM(0, -0.149, z), c: C.sole });
      });
      put(foot, plMergeV(footItems), MAT.hard);

      upperLeg.add(lowerLeg); lowerLeg.add(foot);
      upperLeg.userData = { lower: lowerLeg, foot: foot };
      player.add(upperLeg);
      limbs.legs.push(upperLeg);
    });

    /* ================= 裙（§2.7） ================= */
    const skirtGrp = new THREE.Group();
    skirtGrpRef = skirtGrp;
    player.add(skirtGrp);
    const SKIRT = [
      { y: 1.120, rx: 0.402, rzF: 0.352, rzB: 0.356, sq: 2.0, fold: [12, 0.080, 0, 7, 0.020, 1.1], wob: [12, 0.014, 0] },
      { y: 1.260, rx: 0.338, rzF: 0.292, rzB: 0.298, sq: 2.0, fold: [12, 0.055, 0, 7, 0.012, 1.1] },
      { y: 1.400, rx: 0.270, rzF: 0.222, rzB: 0.230, sq: 2.0, fold: [12, 0.032, 0, 7, 0.006, 1.1] },
      { y: 1.520, rx: 0.215, rzF: 0.156, rzB: 0.166, sq: 2.0, fold: [12, 0.014, 0, 7, 0.003, 1.1] },
      { y: 1.565, rx: 0.195, rzF: 0.136, rzB: 0.146, sq: 2.0 }
    ];
    const skirtInner = plTube([SKIRT[0], SKIRT[2], SKIRT[4]], 36);
    skirtInner.scale(0.975, 1, 0.975);
    put(skirtGrp, plMergeV([
      { g: plTube(SKIRT, 36), c: WHITE },
      { g: skirtInner, c: SKIRT_IN }
    ]), MAT.skirt);
    put(skirtGrp, plMergeV([
      { g: plBand(SKIRT, 1.104, 1.136, 0.016, 0, TAU, 36, 1, true), c: C.gold },           /* 裙擺金邊 */
      /* 襯裙：比裙擺長一點點，從下面看得到層次 */
      { g: plTube([
        { y: 1.085, rx: 0.345, rzF: 0.300, rzB: 0.304, fold: [12, 0.030, 0.3] },
        { y: 1.300, rx: 0.270, rzF: 0.232, rzB: 0.240 },
        { y: 1.520, rx: 0.205, rzF: 0.150, rzB: 0.160 }
      ], 18), c: C.cream }
    ]), MAT.cloth);

    /* ================= 軀幹（pivot 必須在 y=1.70） ================= */
    const torsoGrp = new THREE.Group();
    torsoGrp.position.set(0, P.yTorsoPiv, 0);
    limbs.torso = torsoGrp; playerBody = torsoGrp;
    player.add(torsoGrp);
    const toTorso = plM(0, -P.yTorsoPiv, 0);

    /* 外套剖面：胸腹前平、後圓，腰最細，肩最寬（不再是正圓柱） */
    const TORSO = [
      { y: -0.170, rx: 0.214, rzF: 0.150, rzB: 0.168, sq: 2.2 },
      { y: -0.100, rx: 0.205, rzF: 0.144, rzB: 0.162, sq: 2.2 },
      { y:  0.000, rx: 0.198, rzF: 0.140, rzB: 0.156, sq: 2.2 },
      { y:  0.100, rx: 0.214, rzF: 0.156, rzB: 0.164, sq: 2.3 },
      { y:  0.220, rx: 0.244, rzF: 0.180, rzB: 0.176, sq: 2.5 },
      { y:  0.340, rx: 0.260, rzF: 0.192, rzB: 0.180, sq: 2.6 },
      { y:  0.440, rx: 0.262, rzF: 0.188, rzB: 0.180, sq: 2.6 },
      { y:  0.520, rx: 0.242, rzF: 0.166, rzB: 0.166, sq: 2.4 },
      { y:  0.600, rx: 0.192, rzF: 0.132, rzB: 0.136, sq: 2.2 },
      { y:  0.645, rx: 0.128, rzF: 0.096, rzB: 0.100, sq: 2.0 }
    ];
    /* 衣擺：疊在裙的剖面上（同一組摺皺），前方開口 70°，下緣帶滾邊 */
    const TAIL_A0 = 35 * Math.PI / 180, TAIL_LEN = TAU - 70 * Math.PI / 180;

    const torsoHard = [
      { g: plTube(TORSO, 20), c: C.leather },
      { g: plBand(TORSO, -0.176, -0.074, 0.034, 0, TAU, 20, 1, false, 0), c: C.leatherDark },   /* 腰帶 */
      { g: plBand(TORSO, -0.074, 0.060, 0.016, 0.46, 0.20, 2, 2), c: C.leatherDark },          /* 腰帶耳 */
      { g: plBand(TORSO, -0.074, 0.060, 0.016, -0.46, 0.20, 2, 2), c: C.leatherDark }
    ];
    const bz = plSurf(TORSO, 0, -0.125, 0.046).z;
    torsoHard.push({ g: new THREE.CylinderGeometry(0.056, 0.056, 0.022, 6), m: plFace(0, 0, -0.125, bz), c: C.gold });
    torsoHard.push({ g: new THREE.CylinderGeometry(0.026, 0.026, 0.028, 8), m: plFace(0, 0, -0.125, bz + 0.004), c: C.goldLight });
    const em = plSurf(TORSO, -0.60, 0.320, 0.040);
    torsoHard.push({ g: new THREE.CylinderGeometry(0.056, 0.056, 0.016, 8), m: plFace(-0.60, em.x, em.y, em.z), c: C.gold });
    [0.40, 0.28, 0.16].forEach(function (y) {
      const p = plSurf(TORSO, 0, y, 0.020);
      torsoHard.push({ g: new THREE.SphereGeometry(0.018, 6, 4), m: plM(0, p.y, p.z), c: C.gold });
    });
    /* 腰間提燈（外殼併進固定色硬面材質） */
    torsoHard.push({ g: new THREE.CylinderGeometry(0.050, 0.050, 0.120, 8), m: plM(0.39, -0.215, -0.04), c: C.gold });
    torsoHard.push({ g: new THREE.CylinderGeometry(0.058, 0.058, 0.020, 8), m: plM(0.39, -0.150, -0.04), c: C.goldLight });
    torsoHard.push({ g: new THREE.BoxGeometry(0.170, 0.018, 0.012), m: plM(0.315, -0.125, -0.04), c: C.leatherDark });
    put(torsoGrp, plMergeV(torsoHard), MAT.hard);
    const lantern = put(torsoGrp, new THREE.SphereGeometry(0.046, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, toneMapped: false, fog: false }));
    lantern.position.set(0.39, -0.120, -0.04);

    /* 肩披（前方開口）＋胸前片＋衣擺：同一個外套材質，深色用頂點色係數 */
    const MANTLE = [
      { y: 0.340, rx: 0.300, rzF: 0.212, rzB: 0.218, sq: 2.3 },
      { y: 0.460, rx: 0.298, rzF: 0.208, rzB: 0.214, sq: 2.3 },
      { y: 0.560, rx: 0.254, rzF: 0.176, rzB: 0.184, sq: 2.2 },
      { y: 0.612, rx: 0.202, rzF: 0.142, rzB: 0.150, sq: 2.1 }
    ];
    put(torsoGrp, plMergeV([
      { g: plTube(MANTLE, 20, { a0: 0.87, aLen: TAU - 1.74 }), c: COAT_DARK },
      { g: plBand(TORSO, 0.020, 0.500, 0.016, -0.24, 0.48, 8, 5), c: WHITE },
      { g: plBand(SKIRT, 1.220, 1.530, 0.030, TAIL_A0, TAIL_LEN, 30, 4), m: toTorso, c: WHITE }
    ]), MAT.coat);

    const trim = [
      { g: plBand(SKIRT, 1.206, 1.236, 0.046, TAIL_A0, TAIL_LEN, 30, 1, true), m: toTorso, c: C.cream },   /* 衣擺滾邊 */
      { g: plBand(SKIRT, 1.220, 1.530, 0.046, TAIL_A0 - 0.035, 0.07, 2, 4), m: toTorso, c: C.cream },       /* 開口滾邊 */
      { g: plBand(SKIRT, 1.220, 1.530, 0.046, TAIL_A0 + TAIL_LEN - 0.035, 0.07, 2, 4), m: toTorso, c: C.cream },
      { g: plTube([                                                                  /* 立領 */
        { y: 0.585, rx: 0.118, rzF: 0.100, rzB: 0.106 },
        { y: 0.655, rx: 0.104, rzF: 0.090, rzB: 0.096 },
        { y: 0.700, rx: 0.110, rzF: 0.096, rzB: 0.102 }
      ], 16), c: C.cream }
    ];
    [[0.47, 0.30, 0.32, 0.57, 0.024], [-0.47, 0.30, 0.32, 0.57, 0.024],
     [0.38, 0.24, 0.10, 0.32, 0.020], [-0.38, 0.24, 0.10, 0.32, 0.020]].forEach(function (l) {   /* 翻領 */
      trim.push({ g: plBand(TORSO, l[2], l[3], l[4], l[0] - l[1] / 2, l[1], 4, 2), c: C.cream });
    });
    for (let i = 0; i < 16; i++) {                                                    /* 縫線 */
      const a = TAIL_A0 + 0.10 + i * (TAIL_LEN - 0.20) / 15;
      trim.push({ g: plBand(SKIRT, 1.238, 1.250, 0.050, a - 0.025, 0.05, 1, 1, true), m: toTorso, c: C.leatherDark });
    }
    put(torsoGrp, plMergeV(trim), MAT.cloth);

    /* ================= 手臂（§2.8，pivot 不動） ================= */
    limbs.arms = [];
    [1, -1].forEach(function (sd) {
      const upperArm = new THREE.Group();
      upperArm.position.set(R.shoulderPivX * sd, P.yShoulder - P.yTorsoPiv, 0);
      upperArm.rotation.z = 0.17 * sd;
      const SLEEVE = [
        { y: -0.345, rx: 0.088, rzF: 0.088, rzB: 0.092, sq: 2.1 },
        { y: -0.220, rx: 0.104, rzF: 0.104, rzB: 0.108, sq: 2.1 },
        { y: -0.080, rx: 0.118, rzF: 0.118, rzB: 0.122, sq: 2.1 },
        { y:  0.000, rx: 0.112, rzF: 0.112, rzB: 0.116, sq: 2.1 }
      ];
      put(upperArm, plMergeV([
        { g: new THREE.SphereGeometry(0.145, 12, 8), m: plM(0, 0, 0, 0, 0, 0, 1.08, 0.82, 1.0), c: WHITE },
        { g: new THREE.SphereGeometry(0.165, 10, 4, 0, TAU, 0, 1.15), m: plM(0, 0.012, 0, 0, 0, 0, 1.12, 0.86, 1.06), c: COAT_DARK }   /* 肩甲 */
      ]), MAT.coat);
      put(upperArm, plMergeV([
        { g: plTube(SLEEVE, 12), c: C.cream },
        { g: new THREE.SphereGeometry(0.092, 10, 6), m: plM(0, -0.36, 0), c: C.skin }
      ]), MAT.cloth);

      const lowerArm = new THREE.Group();
      lowerArm.position.set(0, -0.36, 0);
      const FOREARM = [
        { y: -0.335, rx: 0.064, rzF: 0.064, rzB: 0.066, sq: 2.1 },
        { y: -0.270, rx: 0.072, rzF: 0.072, rzB: 0.074, sq: 2.1 },
        { y: -0.120, rx: 0.084, rzF: 0.084, rzB: 0.086, sq: 2.1 },
        { y:  0.000, rx: 0.088, rzF: 0.088, rzB: 0.090, sq: 2.1 }
      ];
      put(lowerArm, plMergeV([
        { g: plTube(FOREARM, 12), c: C.skin },
        { g: plBand(FOREARM, -0.088, -0.014, 0.018, 0, TAU, 12, 1), c: C.cream },       /* 袖口 */
        { g: plBand(FOREARM, -0.104, -0.080, 0.036, 0, TAU, 12, 1), c: C.gold },        /* 袖口金邊 */
        { g: plBand(FOREARM, -0.325, -0.165, 0.016, 0, TAU, 12, 2), c: C.leatherDark }  /* 護腕 */
      ]), MAT.cloth);

      const hand = new THREE.Group();
      hand.position.set(0, -0.375, 0.006);
      put(hand, plMergeV([
        { g: new THREE.SphereGeometry(0.072, 10, 8), m: plM(0, 0, 0, 0, 0, 0, 0.86, 1.12, 0.80), c: C.leatherDark },
        { g: new THREE.SphereGeometry(0.028, 6, 5), m: plM(0.030 * sd, 0.035, 0.036, 0, 0, -0.5 * sd), c: C.leatherDark }
      ]), MAT.hard);
      const weaponMount = new THREE.Group();
      hand.add(weaponMount);

      upperArm.add(lowerArm); lowerArm.add(hand);
      upperArm.userData = { lower: lowerArm, hand: hand, weaponMount: weaponMount };
      torsoGrp.add(upperArm);
      limbs.arms.push(upperArm);
    });

    /* ================= 頭（§3、§4） ================= */
    const headGrp = new THREE.Group();
    headGrp.position.set(0, P.yHeadC - P.yTorsoPiv, 0);
    torsoGrp.add(headGrp);
    limbs.head = headGrp;

    const FACE_HALF = 57 * Math.PI / 180;
    const skullGeo = new THREE.SphereGeometry(0.330, 24, 18);
    {
      const uv = skullGeo.attributes.uv, p = skullGeo.attributes.position;
      for (let i = 0; i < uv.count; i++) {
        const phi = uv.getX(i) * Math.PI * 2;
        uv.setX(i, (phi - (Math.PI / 2 - FACE_HALF)) / (FACE_HALF * 2) + FACE_OFFSET);
      }
      skullGeo.scale(0.955, 1.0, 0.94);
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), jaw = THREE.MathUtils.smoothstep(-y, 0.05, 0.31);
        p.setX(i, p.getX(i) * (1 - 0.24 * jaw));
      }
      skullGeo.computeVertexNormals();
    }
    put(headGrp, skullGeo, animeToonMaterial({
      color: 0xffffff, map: makeFaceTexture(), gradientMap: G4,
      rimColor: 0xffe8d7, rimStrength: 0.28
    }));

    /* ---- 立體五官：眼白 → 虹膜 → 瞳孔 → 高光 → 睫毛，全部貼在頭骨曲面上 ---- */
    const SK = {
      sclera: plS(0xF7F1E8), irisHi: plS(0x2E7FA8), irisLo: plS(0x7FD4CE), pupil: plS(0x16283A),
      lash: plS(0x1A1420), lashLo: plS(0x8A5A50), brow: plS(0x5A3828), mouth: plS(0xA85E58),
      skin: plS(C.skin), skinDim: plS(C.skinDim), white: new THREE.Color(1, 1, 1),
      red: plS(C.red), gold: plS(C.gold)
    };
    /* 眼寬 dPhi 讓「眼白 + 睫毛」在世界空間約 0.124 寬、0.134 高（規格 §3.2：0.115×0.125 ±10%） */
    const EYE = { phi: 0.45, dPhi: 0.222, th: 1.4798, dTh: 0.270, v0: 0.15 };
    const lidUp = function (u) { return 0.92 * Math.pow(Math.max(0, 1 - u * u), 0.75) + 0.10 * u; };
    const lidLo = function (u) { return -0.62 * Math.pow(Math.max(0, 1 - u * u), 0.85) + 0.06 * u; };
    const clampU = function (u) { return Math.max(-1, Math.min(1, u)); };
    const eyeOutline = function (n) {
      const pts = [];
      for (let i = 0; i <= n; i++) { const u = -1 + 2 * i / n; pts.push([u, lidLo(u)]); }
      for (let i = n - 1; i >= 1; i--) { const u = -1 + 2 * i / n; pts.push([u, lidUp(u)]); }
      return pts;
    };
    const ellipse = function (cx, cy, rx, ry, n, clampFn) {
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU;
        const u = cx + rx * Math.cos(a);
        let v = cy + ry * Math.sin(a);
        if (clampFn) v = clampFn(u, v);
        pts.push([u, v]);
      }
      return pts;
    };
    const irisCol = function (u, v) { return SK.irisLo.clone().lerp(SK.irisHi, Math.max(0, Math.min(1, (v + 0.62) / 1.52))); };
    const lashT = function (u) { return 0.10 + 0.10 * Math.max(0, 1 - u * u) + 0.07 * Math.max(0, u); };
    const flick = function (u) { return u > 1 ? (u - 1) * 0.9 : 0; };
    const browC = function (u) { return 1.52 + 0.16 * u - 0.12 * u * u; };
    const browH = function (u) { return 0.075 * (1 - 0.55 * (u + 0.95) / 2.03) + 0.012; };
    const face = [], shine = [];
    [1, -1].forEach(function (s) {
      const map = function (u, v) { return [s * (EYE.phi + u * EYE.dPhi), EYE.th - (v - EYE.v0) * EYE.dTh]; };
      const flip = s < 0;
      face.push({ g: plPatch(eyeOutline(8), map, 0.005, 2, SK.sclera, null, flip), vc: true });
      face.push({ g: plPatch(ellipse(0.02, 0.16, 0.70, 0.78, 16, function (u, v) {
        return Math.max(lidLo(u) + 0.02, Math.min(lidUp(u) - 0.03, v));
      }), map, 0.010, 2, null, irisCol, flip), vc: true });
      face.push({ g: plPatch(ellipse(0.02, 0.10, 0.30, 0.34, 12), map, 0.014, 1, SK.pupil, null, flip), vc: true });
      face.push({ g: plStrip(linspace(-1.10, 1.16, 14),
        function (u) { return lidUp(clampU(u)) - lashT(u) * 0.55 - flick(u); },
        function (u) { return lidUp(clampU(u)) + lashT(u) * 0.45 + flick(u); },
        map, 0.018, SK.lash, null, flip), vc: true });
      face.push({ g: plStrip(linspace(-0.10, 1.02, 8),
        function (u) { return lidLo(u) - 0.055; }, function (u) { return lidLo(u) + 0.010; },
        map, 0.012, SK.lashLo, null, flip), vc: true });
      face.push({ g: plStrip(linspace(-0.75, 0.85, 8),
        function (u) { return lidUp(u) + 0.300; }, function (u) { return lidUp(u) + 0.345; },
        map, 0.006, SK.skinDim, null, flip), vc: true });                           /* 眼皮摺線 */
      face.push({ g: plStrip(linspace(-0.95, 1.08, 8),
        function (u) { return browC(u) - browH(u); }, function (u) { return browC(u) + browH(u); },
        map, 0.009, SK.brow, null, flip), vc: true });
      shine.push({ g: plPatch(ellipse(-0.28 * s, 0.50, 0.17, 0.19, 10), map, 0.022, 1, SK.white, null, flip), vc: true });
      shine.push({ g: plPatch(ellipse(0.30 * s, -0.12, 0.09, 0.10, 8), map, 0.022, 1, SK.white, null, flip), vc: true });
    });
    /* 鼻樑：沿中線的一道隆起，愈往下愈高，兩側用暗一階的膚色 */
    {
      const pos = [], nor = [], col = [], idx = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5, th = 1.18 + t * 0.42, hw = 0.035 + 0.055 * t, lift = 0.004 + 0.022 * t * t;
        [[-hw, 0.003, SK.skinDim], [0, lift, SK.skin], [hw, 0.003, SK.skinDim]].forEach(function (q) {
          const p = plSkull(q[0], th, q[1]);
          pos.push(p[0], p[1], p[2]); nor.push(p[3], p[4], p[5]); col.push(q[2].r, q[2].g, q[2].b);
        });
        if (i) { const a = (i - 1) * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      face.push({ g: g, vc: true });
    }
    const mouthMap = function (u, v) { return [u * 0.085, 1.8415 - v * 0.115]; };
    const mouthC = function (u) { return 0.16 * u * u - 0.05; };
    const mouthH = function (u) { return 0.055 * (1 - 0.6 * u * u) + 0.012; };
    face.push({ g: plStrip(linspace(-1, 1, 10),
      function (u) { return mouthC(u) - mouthH(u); }, function (u) { return mouthC(u) + mouthH(u); },
      mouthMap, 0.007, SK.mouth, null, false), vc: true });
    face.push({ g: plStrip(linspace(-0.45, 0.45, 6),
      function (u) { return -0.34 + 0.06 * u * u - 0.035; }, function (u) { return -0.34 + 0.06 * u * u + 0.035; },
      mouthMap, 0.005, SK.skinDim, null, false), vc: true });                       /* 下唇陰影 */
    /* 頸、鼻頭、髮帶與髮扣 */
    face.push({ g: plTube([
      { y: -0.520, rx: 0.078, rzF: 0.072, rzB: 0.080 },
      { y: -0.300, rx: 0.074, rzF: 0.068, rzB: 0.076 },
      { y: -0.160, rx: 0.080, rzF: 0.074, rzB: 0.082 }
    ], 12), c: SK.skin });
    face.push({ g: new THREE.SphereGeometry(0.022, 8, 6), m: plM(0, -0.022, 0.318, 0, 0, 0, 1, 0.85, 0.75), c: SK.skin });
    face.push({ g: new THREE.TorusGeometry(0.050, 0.017, 5, 10), m: plM(-0.36, -0.98, 0.375, 0.55, 0, 0), c: SK.red });
    face.push({ g: new THREE.TorusGeometry(0.046, 0.012, 5, 10), m: plM(-0.345, -0.86, 0.365, 0.55, 0, 0), c: SK.gold });
    put(headGrp, plMergeV(face), MAT.organic);
    put(headGrp, plMergeV(shine), MAT.glow, false);

    /* ---- 頭髮：外殼 + 劉海 + 側髮 + 後髮 + 麻花辮 + 呆毛 ---- */
    const hairItems = [], HC = V(0, 0, 0);
    const capC = [0, 0.010, -0.012], capA = [0.337, 0.353, 0.332];
    const capTh = function (phi) {
      const a = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
      return 0.80 + 1.15 * THREE.MathUtils.smoothstep(a, 0.55, 1.75);
    };
    hairItems.push({ g: plCap(capC, capA, capTh, 28, 7, 0.90), c: WHITE });
    const BANG = [
      [-0.62, -0.70, 0.215, 0.050], [-0.42, -0.47, 0.185, 0.058], [-0.22, -0.24, 0.205, 0.052], [-0.02, -0.05, 0.190, 0.062],
      [0.18, 0.20, 0.210, 0.054], [0.38, 0.44, 0.185, 0.060], [0.58, 0.68, 0.215, 0.050]
    ];
    BANG.forEach(function (b, i) {
      const th1 = Math.acos(b[2] / PL_SKULL.ry), pts = [];
      for (let k = 0; k <= 5; k++) {
        const t = k / 5, q = plSkull(b[0] + (b[1] - b[0]) * t, 0.66 + (th1 - 0.66) * t, 0.026 + 0.012 * Math.sin(Math.PI * t));
        pts.push(V(q[0], q[1], q[2]));
      }
      hairItems.push({ g: plStrand(pts,
        function (t) { return b[3] * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.12))) * (1 - 0.75 * t * t); },
        function (t) { return 0.020 * (1 - 0.7 * t); }, 5, HC), c: (i % 2) ? HAIR_SHADE : WHITE });
    });
    [[1.05, 1.12, 2.05, 0.045], [1.45, 1.52, 2.25, 0.055], [2.10, 2.20, 2.35, 0.060]].forEach(function (s) {
      [1, -1].forEach(function (sd) {
        const pts = [];
        for (let k = 0; k <= 7; k++) {
          const t = k / 7, q = plSkull(sd * (s[0] + (s[1] - s[0]) * t), 0.75 + (s[2] - 0.75) * t, 0.030 + 0.014 * Math.sin(Math.PI * t));
          pts.push(V(q[0], q[1], q[2]));
        }
        hairItems.push({ g: plStrand(pts,
          function (t) { return s[3] * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, t + 0.15))) * (1 - 0.7 * t * t); },
          function (t) { return 0.022 * (1 - 0.7 * t); }, 5, HC), c: (sd > 0) ? WHITE : HAIR_SHADE });
      });
    });
    [[0, 0.070], [0.1746, 0.062], [-0.1746, 0.062]].forEach(function (b, i) {      /* 後髮：垂在外殼外面 */
      const pts = [V(b[0] * 0.95, -0.030, -0.325), V(b[0] * 1.02, -0.150, -0.338), V(b[0] * 1.04, -0.250, -0.346), V(b[0] * 0.92, -0.335, -0.326)];
      hairItems.push({ g: plStrand(pts,
        function (t) { return b[1] * (1 - 0.6 * t * t); }, function (t) { return 0.026 * (1 - 0.6 * t); }, 5, HC),
        c: (i === 1) ? HAIR_SHADE : WHITE });
    });
    const braidGuide = new THREE.CatmullRomCurve3([
      V(-0.20, 0.02, -0.29), V(-0.33, -0.12, -0.20), V(-0.42, -0.40, 0.08),
      V(-0.41, -0.68, 0.30), V(-0.36, -0.94, 0.37), V(-0.37, -1.05, 0.375)
    ]);
    for (let s = 0; s < 3; s++) {
      const pts = [];
      for (let k = 0; k <= 18; k++) {
        const t = k / 18, p = braidGuide.getPoint(t), tg = braidGuide.getTangent(t);
        const n1 = V(0, 1, 0).cross(tg).normalize(), n2 = tg.clone().cross(n1).normalize();
        const a = (t * 5 + s / 3) * TAU, r = 0.044 * (1 - t * t) + 0.006;
        pts.push(p.clone().addScaledVector(n1, Math.cos(a) * r).addScaledVector(n2, Math.sin(a) * r));
      }
      hairItems.push({ g: plStrand(pts,
        function (t) { return 0.040 * (1 - t * t) + 0.006; }, function (t) { return 0.040 * (1 - t * t) + 0.006; }, 5, HC),
        c: (s === 1) ? HAIR_SHADE : WHITE });
    }
    /* 呆毛：尖端剛好落在總高 3.26（頭部縮放 0.84、抬升 0.035 之後） */
    const ahoge = [V(0.020, 0.330, -0.040), V(0.050, 0.420, -0.050), V(0.070, 0.500, -0.020), V(0.050, 0.555, 0.030), V(0.010, 0.5893, 0.070)];
    hairItems.push({ g: plStrand(ahoge,
      function (t) { return 0.024 * (1 - 0.5 * t); }, function (t) { return 0.014 * (1 - 0.5 * t); }, 5, HC), c: WHITE });
    const hairMesh = put(headGrp, plMergeV(hairItems), MAT.hair);
    hairMesh.name = 'Elara swept hair and side braid';

    headGrp.scale.set(HEAD_SCALE[0], HEAD_SCALE[1], HEAD_SCALE[2]);
    headGrp.position.y += HEAD_LIFT;

    /* ================= 領巾 + 披風（§2.11，pivot 在領口） ================= */
    const cape = new THREE.Group();
    cape.position.set(0, 2.34 - P.yTorsoPiv, -0.16);
    torsoGrp.add(cape);
    limbs.cape = cape;
    const SCARF = [
      { y: -0.078, rx: 0.142, rzF: 0.128, rzB: 0.134, oz: 0.15, fold: [5, 0.030, 0.3, 3, 0.020, 1.0] },
      { y: -0.020, rx: 0.150, rzF: 0.136, rzB: 0.140, oz: 0.15, fold: [5, 0.035, 0.6, 3, 0.020, 1.4] },
      { y:  0.046, rx: 0.138, rzF: 0.124, rzB: 0.130, oz: 0.15, fold: [5, 0.030, 0.9, 3, 0.020, 1.8] }
    ];
    put(cape, plMergeV([
      { g: plTube(SCARF, 16), c: WHITE },
      { g: new THREE.SphereGeometry(0.052, 8, 6), m: plM(0.075, -0.035, 0.305, 0, 0, 0, 1.15, 0.85, 0.75), c: WHITE },   /* 結 */
      { g: plStrand([V(0.070, -0.060, 0.395), V(0.082, -0.150, 0.400), V(0.078, -0.250, 0.392)],
        function (t) { return 0.046 - 0.010 * t; }, function () { return 0.014; }, 5, V(0, -0.1, 0)), c: WHITE },
      { g: plStrand([V(0.088, -0.060, 0.392), V(0.120, -0.135, 0.396), V(0.130, -0.215, 0.386)],
        function (t) { return 0.040 - 0.010 * t; }, function () { return 0.013; }, 5, V(0, -0.1, 0)), c: SCARF_SHADE }
    ]), MAT.scarf);

    const capeLengths = [0.42, 0.54, 0.66];
    const capeWidths = [[0.68, 0.74], [0.74, 0.92], [0.92, 1.16]];
    const capeSegments = [];
    let capeParent = cape;
    for (let i = 0; i < 3; i++) {
      const joint = new THREE.Group();
      joint.position.set(0, i ? -capeLengths[i - 1] : -0.07, i ? -0.025 : -0.02);
      joint.rotation.x = 0.10 + i * 0.07;
      const w0 = capeWidths[i][0] / 2 / 0.717, w1 = capeWidths[i][1] / 2 / 0.717, len = capeLengths[i];
      const rings = [
        { y: -len, rx: w1, rzF: 0, rzB: 0.10 + i * 0.03, sq: 2.0, wave: [7, 0.036, 0.4 + i, 3, 0.014, 1.1] },
        { y: -len * 0.5, rx: (w0 + w1) / 2, rzF: 0, rzB: 0.09 + i * 0.03, sq: 2.0, wave: [7, 0.024, 0.4 + i, 3, 0.010, 1.1] },
        { y: 0, rx: w0, rzF: 0, rzB: 0.08 + i * 0.03, sq: 2.0, wave: [7, 0.012, 0.4 + i, 3, 0.006, 1.1] }
      ];
      put(joint, plMergeV([{ g: plTube(rings, 14, { a0: Math.PI - 0.80, aLen: 1.60 }), c: WHITE }]), MAT.coat);
      if (i === 2) {                                                  /* 披風下緣金邊 */
        put(joint, plMergeV([{ g: plBand(rings, -len - 0.004, -len + 0.034, 0.016, Math.PI - 0.80, 1.60, 14, 1, true), c: C.gold }]), MAT.cloth);
      }
      capeParent.add(joint); capeParent = joint; capeSegments.push(joint);
    }
    cape.userData.segments = capeSegments;

    /* ================= 背包 ================= */
    const backpack = new THREE.Group();
    backpack.position.set(0, 0.12, -0.245);
    backpack.rotation.x = -0.10;
    put(backpack, plMergeV([
      { g: new THREE.BoxGeometry(0.50, 0.64, 0.24), m: plM(0, 0.16, -0.02), c: C.leather },
      { g: new THREE.BoxGeometry(0.56, 0.20, 0.035), m: plM(0, 0.42, -0.155), c: C.bedroll },
      { g: new THREE.BoxGeometry(0.18, 0.25, 0.16), m: plM(0.17, 0.03, -0.158), c: C.leatherDark },
      { g: new THREE.BoxGeometry(0.18, 0.25, 0.16), m: plM(-0.17, 0.03, -0.158), c: C.leatherDark },
      { g: new THREE.BoxGeometry(0.055, 0.065, 0.02), m: plM(0.17, 0.075, -0.245), c: C.gold },
      { g: new THREE.BoxGeometry(0.055, 0.065, 0.02), m: plM(-0.17, 0.075, -0.245), c: C.gold },
      { g: new THREE.CylinderGeometry(0.125, 0.125, 0.50, 10), m: plM(0, 0.50, -0.055, 0, 0, Math.PI / 2), c: C.bedroll },
      { g: new THREE.TorusGeometry(0.140, 0.022, 5, 10), m: plM(0.25, 0.53, -0.035, 0, Math.PI / 2, 0), c: C.leatherDark },
      { g: new THREE.TorusGeometry(0.140, 0.022, 5, 10), m: plM(-0.25, 0.53, -0.035, 0, Math.PI / 2, 0), c: C.leatherDark },
      { g: new THREE.BoxGeometry(0.44, 0.055, 0.03), m: plM(0, -0.06, -0.243), c: C.gold }
    ]), MAT.hard);
    torsoGrp.add(backpack);
    limbs.backpack = backpack; limbs.backMount = null;

    /* ================= 法球（§2.9） ================= */
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), animeToonMaterial({
      color: 0xc8fff0, emissive: 0x35e0b0, emissiveIntensity: 1.5, rimColor: 0xffffff, rimStrength: 0.65
    }));
    orb.position.set(-0.02, 0, 0.085);
    limbs.arms[0].userData.hand.add(orb);
    const orbLight = new THREE.PointLight(0x54e3b0, 0.8, 7, 2);
    orbLight.position.copy(orb.position);
    limbs.arms[0].userData.hand.add(orbLight);
    limbs.orb = [orb, orbLight];

    /* ================= 影子與腳下光圈（§2.12，數值是玩法提示，不動） ================= */
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.0), new THREE.MeshBasicMaterial({
      map: softDot(64), transparent: true, opacity: 0.42, depthWrite: false
    }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02;
    player.add(shadow);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.24, 32), new THREE.MeshBasicMaterial({
      color: 0x9ff5d0, transparent: true, opacity: 0.5, side: THREE.DoubleSide
    }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04;
    player.add(ring);

    player.position.set(0, heightAt(0, 0), 0);
    player.rotation.y = Math.PI;
    scene.add(player);
  }

  function init(canvas) {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (THREE.sRGBEncoding !== undefined) renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.78;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(ZONES.A.sky);
    scene.fog = new THREE.FogExp2(ZONES.A.fog, 0.0048);

    camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 420);

    hemi = new THREE.HemisphereLight(0x9dbfe8, 0x2a3324, 0.18);
    scene.add(hemi);
    ambient = new THREE.AmbientLight(0xffffff, 0.035);
    scene.add(ambient);

    sun = new THREE.DirectionalLight(0xffd9a0, 1.13);
    sun.position.set(70, 120, 40);
    sun.castShadow = true;
    /* 1024 over a 92-unit span is ~11 texels/unit, and the eaves are thin
       boxes: the depth comparison failed along their underside and produced a
       sawtooth of lit/dark teeth (visible under every roof in QC/bg-bare.png).
       normalBias offsets along the surface normal, which is what a thin
       downward-facing overhang needs; a plain negative bias alone only trades
       the acne for peter-panning. */
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.normalBias = 0.15;
    sun.shadow.radius = 2;
    sun.shadow.bias = -0.0004;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 320;
    const d = 46;
    sun.shadow.camera.left = -d; sun.shadow.camera.right = d;
    sun.shadow.camera.top = d; sun.shadow.camera.bottom = -d;
    scene.add(sun);
    scene.add(sun.target);

    rim = new THREE.DirectionalLight(0x9fd4ff, 0.34);
    rim.position.set(-80, 55, -90);
    scene.add(rim);

    clock = new THREE.Clock();
    nodes = NODES.slice();

    buildSky();
    buildTerrain();
    buildTown();
    scatter();
    buildLandmarks();
    buildNodeMeshes();
    buildWaypoints();
    buildPlayer();
    buildBeacon();
    /* Phase 2 ambient motion — after all meshes exist so cloth/sky can be found. */
    if (window.Ambient) window.Ambient.init(scene);
    bindInput();
    window.addEventListener('resize', onResize);
    updateCamera(1);
    return { scene, camera, renderer };
  }

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  /* ---------------- touch controls ---------------- */
  function detectTouch() {
    // 手動覆寫：?touch=1 強制觸控模式（方便在電腦上測試版面）、?touch=0 強制關閉
    if (/[?&]touch=1\b/.test(location.search)) return true;
    if (/[?&]touch=0\b/.test(location.search)) return false;
    // 以「主指標」判斷：手機/平板 = coarse 且無 fine；有滑鼠或觸控板 = fine → 桌面模式
    // 注意：不可用 navigator.maxTouchPoints，Windows 即使無觸控螢幕也可能回報 >0
    try {
      const coarse = window.matchMedia('(pointer: coarse)');
      const fine = window.matchMedia('(pointer: fine)');
      if (coarse.matches && !fine.matches) return true;
      if (fine.matches) return false;
    } catch (e) { }
    return (navigator.maxTouchPoints || 0) > 1;
  }

  function resetStick() {
    stickX = 0; stickY = 0; stickId = null;
    const base = document.getElementById('stickBase');
    const knob = document.getElementById('stickKnob');
    if (base) base.classList.remove('active');
    if (knob) knob.style.transform = 'translate(0px,0px)';
  }

  function bindTouch() {
    touchMode = detectTouch();
    if (!touchMode) return;
    document.body.classList.add('is-touch');

    const base = document.getElementById('stickBase');
    const knob = document.getElementById('stickKnob');
    const jumpBtn = document.getElementById('jumpBtn');
    const actBtn = document.getElementById('actBtn');
    const lh = document.getElementById('lockHint');

    // 觸控裝置不會有 pointer lock，改用可自動消失的操作提示
    if (lh) {
      lh.textContent = 'Left stick to walk · drag the right side to look';
      setTimeout(function () { lh.classList.add('hide'); }, 6000);
    }

    if (base && knob) {
      const radius = function () { return Math.max(28, base.clientWidth * 0.32); };

      const move = function (e) {
        if (e.pointerId !== stickId) return;
        let dx = e.clientX - stickCX, dy = e.clientY - stickCY;
        const d = Math.hypot(dx, dy);
        if (d > stickRadius) { dx = dx / d * stickRadius; dy = dy / d * stickRadius; }
        knob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
        const dead = 7; // 死區，防止手指輕觸就走
        stickX = Math.abs(dx) < dead ? 0 : dx / stickRadius;
        stickY = Math.abs(dy) < dead ? 0 : dy / stickRadius;
        const m = Math.hypot(stickX, stickY);
        if (m > 1) { stickX /= m; stickY /= m; }
        e.preventDefault();
      };

      const start = function (e) {
        if (stickId !== null) return;
        stickId = e.pointerId;
        const r = base.getBoundingClientRect();
        stickCX = r.left + r.width / 2;
        stickCY = r.top + r.height / 2;
        stickRadius = radius();
        base.classList.add('active');
        try { base.setPointerCapture(e.pointerId); } catch (err) { }
        move(e);
      };

      const end = function (e) {
        if (e.pointerId !== stickId) return;
        resetStick();
      };

      base.addEventListener('pointerdown', start);
      base.addEventListener('pointermove', move);
      base.addEventListener('pointerup', end);
      base.addEventListener('pointercancel', end);
      base.addEventListener('lostpointercapture', end);
      base.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
    }

    if (jumpBtn) {
      jumpBtn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        touchJump = true;
        jumpBtn.classList.add('on');
      });
      const off = function () { jumpBtn.classList.remove('on'); };
      jumpBtn.addEventListener('pointerup', off);
      jumpBtn.addEventListener('pointercancel', off);
      jumpBtn.addEventListener('pointerleave', off);
    }

    if (actBtn) {
      actBtn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        actBtn.classList.add('on');
        if (interactHandler) interactHandler();
      });
      const off = function () { actBtn.classList.remove('on'); };
      actBtn.addEventListener('pointerup', off);
      actBtn.addEventListener('pointercancel', off);
      actBtn.addEventListener('pointerleave', off);
    }

    // 互動提示氣泡本身也可點，等於按 E
    const prompt = document.getElementById('prompt');
    if (prompt) {
      prompt.addEventListener('click', function () { if (interactHandler) interactHandler(); });
    }
  }

  function setInteractHandler(fn) { interactHandler = fn; }
  function setPrimaryHandler(fn) { primaryHandler = fn; }

  function bindInput() {
    window.addEventListener('keydown', e => {
      if (locked || e.defaultPrevented) return;
      const k = e.key.toLowerCase();
      keys[k] = true;
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    });
    window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
    window.addEventListener('blur', clearKeys);

    const cv = renderer.domElement;

    cv.addEventListener('click', requestLock);

    /* Left mouse button = primary attack (Genshin/CS-style), active only while
       pointer-locked so menu clicks and the initial lock click are safe. */
    cv.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (document.pointerLockElement !== cv) return;
      if (primaryHandler) primaryHandler();
    });

    document.addEventListener('pointerlockchange', function () {
      const on = document.pointerLockElement === cv;
      if (on) everLocked = true;
      const lh = document.getElementById('lockHint');
      if (lh) lh.classList.toggle('hide', on);
      setLockState(on ? 'locked' : 'dragging');
    });
    /* A refused lock fires `pointerlockerror` and, in Chrome, a rejected
       promise. Both mean the same thing to the player: the mouse is not
       captured and dragging is now the only way to look around. */
    document.addEventListener('pointerlockerror', function () {
      setLockState('dragging');
    });

    document.addEventListener('mousemove', function (e) {
      if (locked) return;
      if (document.pointerLockElement !== cv) return;
      yaw -= e.movementX * 0.0023;
      pitch = Math.max(-0.32, Math.min(0.9, pitch + e.movementY * 0.0017));
    });

    // fallback: drag to look (only when pointer lock is unavailable) — 觸控也走這條
    cv.addEventListener('pointerdown', e => {
      if (locked || document.pointerLockElement === cv) return;
      if (lookId !== null) return;              // 一次只追蹤一根手指，避免與搖桿打架
      lookId = e.pointerId;
      pointerDown = true; lastPX = e.clientX; lastPY = e.clientY;
      if (e.pointerType === 'touch') e.preventDefault();
    });
    window.addEventListener('pointerup', e => {
      if (lookId === null || e.pointerId === lookId) { pointerDown = false; lookId = null; }
    });
    window.addEventListener('pointercancel', e => {
      if (lookId === null || e.pointerId === lookId) { pointerDown = false; lookId = null; }
    });
    window.addEventListener('pointermove', e => {
      if (!pointerDown || lookId !== e.pointerId) return;
      if (locked || document.pointerLockElement === cv) return;
      const dx = e.clientX - lastPX, dy = e.clientY - lastPY;
      lastPX = e.clientX; lastPY = e.clientY;
      yaw -= dx * 0.0042;
      pitch = Math.max(-0.32, Math.min(0.9, pitch + dy * 0.0026));
    });

    cv.addEventListener('wheel', e => {
      if (locked) return;
      camDist = Math.max(5, Math.min(20, camDist + e.deltaY * 0.012));
      e.preventDefault();
    }, { passive: false });

    bindTouch();
  }

  function clearKeys() { keys = Object.create(null); }

  function setLocked(v) {
    locked = v;
    if (v) {
      clearKeys(); pointerDown = false; lookId = null; resetStick(); touchJump = false;
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }
  function isLocked() { return locked; }

  function requestLock() {
    const cv = renderer.domElement;
    if (locked || touchMode || document.pointerLockElement === cv) return;
    /* The API can be missing entirely (some embedded frames). There is nothing
       to ask for, so dragging is the answer from the start rather than after a
       failed click. */
    if (!cv.requestPointerLock) { setLockState('dragging'); return; }
    try {
      const result = cv.requestPointerLock();
      if (result && result.catch) result.catch(() => { setLockState('dragging'); });
    } catch (e) { setLockState('dragging'); }
  }
  /* Every panel calls setLocked(true); this is the only call the closers make
     on the way back out. Clearing `locked` here as well as asking for the mouse
     is the whole job: on a machine where the pointer lock never actually landed
     (touch, the drag-look fallback, a headless run) `everLocked` stays false, so
     the old body did nothing at all and the world ignored every key for the
     rest of the session after one challenge was closed. */
  function relock() {
    if (locked) locked = false;
    if (everLocked && !document.pointerLockElement) requestLock();
  }

  /* Tell the game layer what the look controls actually are on this machine.
     game.js paints the training banner from this, so the two can never drift:
     the banner would otherwise keep promising a mouse capture that this
     browser will never grant. */
  function setLockState(next) {
    if (lockState === next) return;
    lockState = next;
    /* The hint pill sits over the world, so it has to name the control that
       works on this machine rather than repeating the one that was refused. */
    const hint = document.getElementById('lockHint');
    if (hint) {
      hint.textContent = next === 'dragging' ? 'Drag to look' : 'Click to lock mouse';
      hint.classList.toggle('hide', next === 'locked');
    }
    for (const fn of lockListeners.slice()) { try { fn(next); } catch (e) { } }
  }
  function onLockState(fn) {
    lockListeners.push(fn);
    try { fn(lockState); } catch (e) { }
    return function () {
      const i = lockListeners.indexOf(fn);
      if (i >= 0) lockListeners.splice(i, 1);
    };
  }
  function getLockState() { return touchMode ? 'touch' : lockState; }

  function nearestNode(maxDist) {
    let best = null, bestD = Infinity;
    for (const n of nodes) {
      const rec = nodeMeshes.get(n.id);
      if (rec && rec.hidden) continue;          /* collected / finished: no ghost prompt */
      const d = Math.hypot(n.x - player.position.x, n.z - player.position.z);
      const r = n.ir || maxDist;
      if (d < r && d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  function moveMob(en, x, z) {
    let nx = x, nz = z;
    for (let pass = 0; pass < 2; pass++) {
      for (const c of colliders) {
        if (c.r <= 0) continue;
        const r = en.bodyRadius || 0.65;
        if (c.halfX !== undefined) {
          const gx = c.halfX + r - Math.abs(nx - c.x), gz = c.halfZ + r - Math.abs(nz - c.z);
          if (gx > 0 && gz > 0) {
            if (gx < gz) nx = c.x + (Math.sign(nx - c.x) || 1) * (c.halfX + r);
            else nz = c.z + (Math.sign(nz - c.z) || 1) * (c.halfZ + r);
          }
        } else {
          let dx = nx - c.x, dz = nz - c.z, d = Math.hypot(dx, dz), md = c.r + r;
          if (d < md) { if (d < 0.0001) { dx = 1; dz = 0; d = 1; } nx = c.x + dx / d * md; nz = c.z + dz / d * md; }
        }
      }
    }
    return [nx, nz];
  }
  function movePlayer(dt) {
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const dir = new THREE.Vector3();

    // 鍵盤與虛擬搖桿合併成一個方向向量（搖桿保留類比力度）
    let ix = 0, iy = 0;
    if (keys['w'] || keys['arrowup']) iy -= 1;
    if (keys['s'] || keys['arrowdown']) iy += 1;
    if (keys['a'] || keys['arrowleft']) ix -= 1;
    if (keys['d'] || keys['arrowright']) ix += 1;
    ix += stickX; iy += stickY;

    const inLen = Math.hypot(ix, iy);
    const speed = (bondTrial && !bondTrial.complete) ? 32 : 16;
    if (inLen > 0.02) {
      const mag = Math.min(1, inLen);
      dir.copy(fwd).multiplyScalar(-iy / inLen).addScaledVector(right, ix / inLen).multiplyScalar(mag);
    }
    const targetVel = dir.clone().multiplyScalar(speed);
    velocity.lerp(targetVel, 1 - Math.exp(-10 * dt));

    let nx = player.position.x + velocity.x * dt;
    let nz = player.position.z + velocity.z * dt;
    if (dashT > 0) { dashT = Math.max(0, dashT - dt); nx += dashDX * 28 * dt; nz += dashDZ * 28 * dt; }

    let px = Math.max(-WALK_LIMIT, Math.min(WALK_LIMIT, nx));
    let pz = Math.max(-WALK_LIMIT, Math.min(WALK_LIMIT, nz));

    for (let pass = 0; pass < 3; pass++) {
      for (const c of colliders) {
        if (c.r <= 0) continue;
        if (c.halfX !== undefined) {
          const gapX = c.halfX + 0.75 - Math.abs(px - c.x);
          const gapZ = c.halfZ + 0.75 - Math.abs(pz - c.z);
          if (gapX > 0 && gapZ > 0) {
            if (gapX < gapZ) px += (Math.sign(px - c.x) || 1) * gapX;
            else pz += (Math.sign(pz - c.z) || 1) * gapZ;
          }
          continue;
        }
        let dx = px - c.x, dz = pz - c.z;
        let dist = Math.hypot(dx, dz);
        const minD = c.r + 1.0;
        if (dist < minD) {
          // At the exact centre there is no normal to push along. Use a stable
          // escape vector instead of leaving the avatar permanently embedded.
          if (dist < 0.0001) { dx = 1; dz = 0; dist = 1; }
          px = c.x + dx / dist * minD;
          pz = c.z + dz / dist * minD;
        }
      }
    }
    player.position.x = px;
    player.position.z = pz;

    // jump + gravity
    const gy = heightAt(px, pz);
    if ((keys[' '] || touchJump) && onGround) { vy = 9.6; onGround = false; touchJump = false; if (window.SFX) SFX.jump(); }
    vy -= 26 * dt;
    player.position.y += vy * dt;
    if (player.position.y <= gy) {
      player.position.y = gy; vy = 0; onGround = true;
    } else if (player.position.y > gy + 0.03) {
      onGround = false;
    }

    if (dir.lengthSq() > 0.01) {
      const targetRot = Math.atan2(dir.x, dir.z);
      let diff = targetRot - player.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      player.rotation.y += diff * (1 - Math.exp(-12 * dt));
    }

    // walk animation
    const spd = velocity.length();
    walkPhase += dt * (3.2 + spd * 0.95);
    const amp = Math.min(1, spd / 7) * 0.7;
    /* footstep dust while running on the ground */
    dustTimer -= dt;
    if (spd > 4 && onGround && dustTimer <= 0 && combatEnabled) {
      dustTimer = 0.17;
      addFxDust(player.position.x, player.position.y, player.position.z);
    }
    if (limbs.legs.length === 2) {
      if (onGround) {
        limbs.legs.forEach(function (leg, i) {
          const stride = Math.sin(walkPhase + i * Math.PI);
          const knee = leg.userData.lower;
          const foot = leg.userData.foot;
          leg.rotation.x = stride * amp;
          knee.rotation.x = Math.max(0, -stride) * amp * 0.82;
          foot.rotation.x = -leg.rotation.x * 0.20 - knee.rotation.x * 0.28;
        });
        limbs.arms[0].rotation.x = -Math.sin(walkPhase) * amp * 0.75;
        limbs.arms[1].rotation.x = Math.sin(walkPhase) * amp * 0.75;
        limbs.arms.forEach(function (arm) {
          arm.userData.lower.rotation.x = -0.12 - Math.max(0, -arm.rotation.x) * 0.25;
          arm.userData.hand.rotation.z = 0;
        });
        if (limbs.torso) limbs.torso.position.y = 1.7 + Math.abs(Math.sin(walkPhase)) * 0.035 * amp;
        if (limbs.torso) limbs.torso.rotation.z = Math.sin(walkPhase) * 0.02 * amp;
      } else {
        limbs.legs[0].rotation.x = 0.55;
        limbs.legs[1].rotation.x = -0.25;
        limbs.legs[0].userData.lower.rotation.x = 0.32;
        limbs.legs[1].userData.lower.rotation.x = 0.68;
        limbs.legs[0].userData.foot.rotation.x = -0.16;
        limbs.legs[1].userData.foot.rotation.x = -0.28;
        limbs.arms[0].rotation.x = -0.7;
        limbs.arms[1].rotation.x = -0.35;
        limbs.arms[0].userData.lower.rotation.x = -0.42;
        limbs.arms[1].userData.lower.rotation.x = -0.28;
        if (limbs.torso) limbs.torso.position.y = 1.7;
      }
      if (limbs.cape) {
        limbs.cape.rotation.x = 0;
        limbs.cape.rotation.z = Math.sin(walkPhase * 0.8) * 0.018;
        const capeSegments = limbs.cape.userData.segments || [];
        capeSegments.forEach(function (segment, i) {
          const flow = 0.10 + i * 0.07 + amp * (0.18 + i * 0.09);
          segment.rotation.x = flow + Math.sin(elapsed * 4.2 - i * 0.72) * (0.025 + amp * 0.035);
          segment.rotation.z = Math.sin(elapsed * 2.1 - i * 0.55) * (0.012 + amp * 0.018);
        });
      }
      if (limbs.torso) {
        limbs.torso.rotation.y = 0;
        const idle = Math.max(0, 1 - spd / 5);
        limbs.torso.scale.y = 1 + Math.sin(elapsed * 1.7) * 0.013 * idle;
        limbs.arms[0].rotation.z = 0.17 + Math.sin(elapsed * 1.1) * 0.02 * idle;
        limbs.arms[1].rotation.z = -limbs.arms[0].rotation.z;
        limbs.arms.forEach(arm => {
          arm.rotation.y = 0;
          arm.userData.hand.rotation.z = 0;
        });
        if (limbs.head) {
          limbs.head.rotation.y = Math.sin(elapsed * 0.52) * 0.035 * idle;
          limbs.head.rotation.z = -limbs.torso.rotation.z * 0.45;
        }
      }
    }
  }

  /* Third-person camera occlusion.
     BUG: the arm was pinned at camDist and only floor-clamped, so any wall,
     tree or boss between the player and the camera erased the avatar from the
     frame ("things block each other"). March the arm against the same collider
     list that drives movement and pull the camera to the last clear sample. */
  const CAM_MARGIN = 0.5, CAM_STEPS = 16, CAM_MIN = 2.2;
  let camClear = 1;
  function cameraClearance(fromX, fromY, fromZ, toX, toY, toZ) {
    for (let i = 1; i <= CAM_STEPS; i++) {
      const t = i / CAM_STEPS;
      const cx = fromX + (toX - fromX) * t;
      const cz = fromZ + (toZ - fromZ) * t;
      for (let k = 0; k < colliders.length; k++) {
        const c = colliders[k];
        if (c.halfX !== undefined) {
          if (Math.abs(cx - c.x) < c.halfX + CAM_MARGIN &&
              Math.abs(cz - c.z) < c.halfZ + CAM_MARGIN) return (i - 1) / CAM_STEPS;
        } else if ((c.r || 0) >= 0.45 &&
          (cx - c.x) * (cx - c.x) + (cz - c.z) * (cz - c.z) < (c.r + CAM_MARGIN) * (c.r + CAM_MARGIN)) {
          return (i - 1) / CAM_STEPS;
        }
      }
    }
    return 1;
  }

  function updateCamera(dtOrInit) {
    const dist = camDist;
    const h = 2.9;
    const eyeX = player.position.x, eyeZ = player.position.z;
    const eyeY = player.position.y + 2.15;
    let wantX = eyeX + Math.sin(yaw) * dist * Math.cos(pitch);
    let wantY = player.position.y + h + Math.sin(pitch) * dist;
    let wantZ = eyeZ + Math.cos(yaw) * dist * Math.cos(pitch);
    const clear = cameraClearance(eyeX, eyeY, eyeZ, wantX, wantY, wantZ);
    /* ease in fast, ease out slowly: snapping back out is what makes pull-in feel cheap */
    const target = Math.max(CAM_MIN, dist * clear);
    const rate = target < camDist * camClear ? 1 - Math.exp(-26 * (dtOrInit === 1 ? 0.016 : dtOrInit))
      : 1 - Math.exp(-4 * (dtOrInit === 1 ? 0.016 : dtOrInit));
    camClear = camClear + (Math.min(1, target / dist) - camClear) * rate;
    if (camClear < 1) {
      wantX = eyeX + (wantX - eyeX) * camClear;
      wantY = eyeY + (wantY - eyeY) * camClear;
      wantZ = eyeZ + (wantZ - eyeZ) * camClear;
      const floor = heightAt(wantX, wantZ) + 1.1;
      if (wantY < floor) wantY = floor;
    }
    targetCam.set(wantX, wantY, wantZ);
    if (dtOrInit === 1) { camera.position.copy(targetCam); camClear = Math.min(1, target / dist); }
    else camera.position.lerp(targetCam, 1 - Math.exp(-9 * dtOrInit));
    /* impact camera shake */
    if (shakeT > 0) {
      shakeT -= dtOrInit === 1 ? 0 : dtOrInit;
      const a = shakeAmp * Math.max(0, shakeT) * 2.2;
      camera.position.x += (Math.random() - 0.5) * a;
      camera.position.y += (Math.random() - 0.5) * a * 0.6;
      if (shakeT <= 0) shakeAmp = 0;
    }

    const gmin = heightAt(camera.position.x, camera.position.z) + 1.4;
    if (camera.position.y < gmin) camera.position.y = gmin;

    tmpV.set(player.position.x, player.position.y + 1.92, player.position.z);
    camera.lookAt(tmpV);
    /* When the arm is short enough that the camera sits inside the avatar we
       render the inside of the coat instead of the world. Fade the avatar out
       below 2.9 m and back in above 3.2 m (hysteresis stops flicker). */
    const armNow = Math.hypot(camera.position.x - player.position.x, camera.position.z - player.position.z);
    if (armNow < 2.9) player.visible = false;
    else if (armNow > 3.2) player.visible = true;
  }

  function updateZoneAndFog(dt) {
    const k = liveZoneKey(player.position.x, player.position.z);
    if (k !== zoneNow) { zoneNow = k; if (typeof onZoneChange === 'function') onZoneChange(k); }
    const Z = ZONES[zoneNow];
    const lerp = 1 - Math.exp(-2.2 * dt);
    scene.fog.color.lerp(new THREE.Color(Z.fog), lerp);
    scene.background.lerp(new THREE.Color(Z.skyBot), lerp);
    if (sky) {
      sky.material.uniforms.top.value.lerp(new THREE.Color(Z.skyTop), lerp);
      sky.material.uniforms.bot.value.lerp(new THREE.Color(Z.skyBot), lerp);
      sky.material.uniforms.horizon.value.lerp(
        new THREE.Color(Z.skyBot).lerp(new THREE.Color(Z.skyTop), 0.16), lerp
      );
    }
    sun.target.position.set(player.position.x, player.position.y, player.position.z);
    sun.position.set(player.position.x + 70, player.position.y + 120, player.position.z + 40);
    rim.position.set(player.position.x - 70, player.position.y + 48, player.position.z - 65);
  }

  let onZoneChange = null;

  function animateMarkers(t) {
    nodeMeshes.forEach((o, id) => {
      /* finished nodes (collected shard / completed conversation) dissolve away so the
         world does not keep showing a prop the player already dealt with */
      if (o.fade) {
        if (o.fade.t0 === null) o.fade.t0 = t;
        const k = Math.max(0, Math.min(1, (t - o.fade.t0) / o.fade.dur));
        const e = 1 - Math.pow(1 - k, 2);
        o.group.scale.setScalar(1 - 0.55 * e);
        o.marker.material.opacity = 0.95 * (1 - k);
        o.marker.rotation.y = t * 4.2;
        o.marker.position.y = (o.marker.userData.baseY || (o.marker.userData.baseY = o.marker.position.y)) + e * 1.1;
        if (k >= 1) { o.group.visible = false; o.fade = null; }
        return;
      }
      if (o.hidden) { if (o.group.visible) o.group.visible = false; return; }
      o.marker.rotation.y = t * 1.4;
      o.marker.position.y = (o.marker.userData.baseY || (o.marker.userData.baseY = o.marker.position.y)) + Math.sin(t * 2 + id.length) * 0.28;
      /* NPC 手上道具旋轉 + 腳下光環呼吸（npcFigure 會設 userData.spin / auraRing） */
      o.group.children.forEach(c => {
        if (c.userData.spin) c.userData.spin.rotation.y = t * 1.9;
        if (c.userData.auraRing) {
          const p = 0.42 + Math.sin(t * 1.6) * 0.14;
          c.userData.auraRing.material.opacity = p;
          c.userData.auraRing.scale.setScalar(1 + Math.sin(t * 1.6) * 0.05);
        }
      });
    });
  }

  function setNodeState(id, state) {
    const o = nodeMeshes.get(id);
    if (!o) return;
    if (state === 'done') {
      if (o.hidden) return;
      o.hidden = true;
      o.marker.material.color.setHex(0x4a6a60);
      o.marker.material.emissive.setHex(0x1e3a33);
      o.marker.material.opacity = 0.95;
      /* start the dissolve and free the spot the node used to block */
      o.fade = { t0: null, dur: 0.62 };
      if (o.collider) o.collider.r = 0;
      const p = o.group.position;
      addFxRing(p.x, p.y + 1.15, p.z, o.baseColor, 2.6, 0.6);
      for (let i = 0; i < 6; i++) {
        addFxSpark(
          p.x + (Math.random() - 0.5) * 1.5,
          p.y + 1.0 + Math.random() * 1.4,
          p.z + (Math.random() - 0.5) * 1.5,
          o.baseColor
        );
      }
    } else if (state === 'locked') {
      o.hidden = false;
      o.fade = null;
      o.group.visible = true;
      o.group.scale.setScalar(1);
      o.marker.material.color.setHex(0x555a5c);
      o.marker.material.emissive.setHex(0x222426);
      o.marker.material.opacity = 0.55;
      if (o.collider) o.collider.r = o.colliderR;
    } else {
      o.hidden = false;
      o.fade = null;
      o.group.visible = true;
      o.group.scale.setScalar(1);
      o.marker.material.color.setHex(o.baseColor);
      o.marker.material.emissive.setHex(o.baseColor);
      o.marker.material.opacity = 0.95;
      if (o.collider) o.collider.r = o.colliderR;
    }
  }

  function teleportTo(x, z) {
    clearKeys();
    velocity.set(0, 0, 0);
    vy = 0; onGround = true;
    const ax = x, az = z + 5.8;
    player.position.set(ax, heightAt(ax, az) + 0.05, az);
    player.rotation.y = Math.PI;
    updateCamera(1);
    if (sky) sky.position.copy(camera.position);
  }

  /* ==================================================================
     COMBAT MODULE — weapons, enemies, effects, animation, AI
     All models are original procedural geometry in the existing toon style.
     ================================================================== */

  /* ---------- weapon model factory (returns a Group) ---------- */
  function buildWeapon(id) {
    const def = (typeof WEAPONS !== 'undefined') ? WEAPONS.find(w => w.id === id) : null;
    const w = def || { type: 'sword', color: 0xdfeaf2, glow: 0x8ff0c8 };
    const steel = plMat(w.color, plRamps().G2);
    const glow = new THREE.MeshBasicMaterial({ color: w.glow });
    const grip = plMat(0x40322c, plRamps().G2);
    const gold = plMat(0xe8c46a, plRamps().G2);
    const g = new THREE.Group();
    const add = (geo, mat, x, y, z, rx, ry, rz) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
      g.add(m); return m;
    };
    const t = w.type;
    if (t === 'sword' || t === 'great') {
      const L = t === 'great' ? 1.15 : 0.82, W = t === 'great' ? 0.13 : 0.085;
      add(new THREE.CylinderGeometry(0.028, 0.032, 0.26, 8), grip, 0, -0.13, 0);           // handle
      add(new THREE.BoxGeometry(W * 3.4, 0.05, 0.06), gold, 0, 0.01, 0);                    // crossguard
      const blade = new THREE.BoxGeometry(W, L, 0.035);
      add(blade, steel, 0, 0.03 + L / 2, 0);
      add(new THREE.ConeGeometry(W * 0.72, 0.16, 4), steel, 0, 0.03 + L + 0.08, 0);         // tip
      add(new THREE.BoxGeometry(0.012, L * 0.92, 0.008), glow, 0, 0.03 + L / 2, 0.021);     // rune
    } else if (t === 'staff') {
      add(new THREE.CylinderGeometry(0.026, 0.030, 1.55, 8), grip, 0, 0.30, 0);
      add(new THREE.TorusGeometry(0.13, 0.022, 8, 20), gold, 0, 1.06, 0);
      add(new THREE.IcosahedronGeometry(0.10, 0), glow, 0, 1.06, 0);
      add(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), 0, 1.06, 0);
    } else if (t === 'bow') {
      const bow = add(new THREE.TorusGeometry(0.42, 0.028, 8, 24, Math.PI * 1.15), gold, 0, 0.25, 0, 0, 0, Math.PI * 0.42);
      bow.scale.set(0.55, 1, 1);
      add(new THREE.CylinderGeometry(0.004, 0.004, 0.82, 5), glow, 0.10, 0.25, 0);          // string
      add(new THREE.CylinderGeometry(0.028, 0.028, 0.24, 8), grip, 0, 0.10, 0);
    } else if (t === 'spear') {
      add(new THREE.CylinderGeometry(0.022, 0.026, 1.62, 7), grip, 0, 0.30, 0);
      add(new THREE.CylinderGeometry(0.03, 0.03, 0.10, 8), gold, 0, 1.12, 0);
      add(new THREE.ConeGeometry(0.075, 0.46, 6), steel, 0, 1.42, 0);
      add(new THREE.ConeGeometry(0.032, 0.20, 5), glow, 0, 1.40, 0);
      add(new THREE.BoxGeometry(0.012, 1.30, 0.009), glow, 0, 0.34, 0.026);
      add(new THREE.ConeGeometry(0.05, 0.20, 4), steel, 0, -0.52, 0);
    } else if (t === 'scythe') {
      add(new THREE.CylinderGeometry(0.024, 0.028, 1.58, 7), grip, 0, 0.28, 0);
      const arc = add(new THREE.TorusGeometry(0.52, 0.045, 6, 22, Math.PI * 0.95), steel, 0.34, 1.14, 0);
      arc.rotation.set(0, 0, Math.PI * 0.92);
      const edge = add(new THREE.TorusGeometry(0.52, 0.014, 5, 22, Math.PI * 0.95), glow, 0.34, 1.14, 0.012);
      edge.rotation.set(0, 0, Math.PI * 0.92);
      add(new THREE.SphereGeometry(0.062, 8, 6), gold, 0.02, 1.02, 0);
    } else if (t === 'daggers') {
      [-1, 1].forEach(sd => {
        add(new THREE.CylinderGeometry(0.020, 0.024, 0.18, 8), grip, sd * 0.07, -0.09, 0);
        add(new THREE.BoxGeometry(0.05, 0.42, 0.03), steel, sd * 0.07, 0.21, 0, 0, 0, sd * 0.12);
        add(new THREE.BoxGeometry(0.010, 0.38, 0.008), glow, sd * 0.07, 0.21, 0.018, 0, 0, sd * 0.12);
      });
    }
    g.userData.type = t;
    g.userData.kind = 'weapon';
    g.userData.tipY = t === 'great' ? 1.34 : t === 'daggers' ? 0.42 : t === 'spear' ? 1.62 : t === 'scythe' ? 1.60 : 1.01;
    return g;
  }

  /* ---------- attach / swap weapon on right hand ---------- */
  function equipWeapon(id) {
    weaponId = id;
    const mount = limbs.arms[1] && limbs.arms[1].userData.weaponMount;
    if (weaponGroup && mount) mount.remove(weaponGroup);
    if (!limbs.arms[1]) return;
    weaponGroup = buildWeapon(id);
    const type = weaponGroup.userData.type;
    const blade = type === 'sword' || type === 'great' || type === 'daggers';
    weaponGroup.position.set(-0.01, -0.014, 0.028);
    weaponGroup.rotation.set(blade ? 2.62 : 0.18, 0, blade ? 0.34 : 0);
    weaponGroup.scale.setScalar(type === 'sword' ? 1.14 : 1.05);
    mount.add(weaponGroup);
  }

  /* ---------- apply a colour skin + gender/role tint to the character ---------- */
  /* Big readable burst the moment you swap characters: the ground implodes into
     a rune ring, twin light columns erupt, motes spiral up, and the camera kicks.
     Colour is the *new* character's element, so the swap also tells you who you
     just became. */
  function characterSwitchFlare(quick) {
    if (!player) return;
    /* quick = keep it snappy for rapid party swapping (0.3 s instead of 0.7 s) */
    const Q = !!quick;
    const C = (typeof CHARACTERS !== 'undefined') && CHARACTERS.find(c => c.id === charId);
    const EL = (typeof ELEMENTS !== 'undefined' && C && ELEMENTS[C.element]) ? ELEMENTS[C.element] : null;
    const col = EL ? EL.color : 0x9ff5d0;
    const px = player.position.x, py = player.position.y, pz = player.position.z;
    /* ground: a ring that implodes inward (energy being drawn in) ... */
    const gather = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.06, 48),
      new THREE.MeshBasicMaterial({
        color: col, transparent: true, opacity: 0.85, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
      })
    );
    gather.rotation.x = -Math.PI / 2;
    gather.position.set(px, py + 0.05, pz);
    gather.renderOrder = 6;
    scene.add(gather);
    fx.push({ mesh: gather, t: 0, dur: Q ? 0.24 : 0.42, kind: 'ring', maxR: -0.86 });
    /* ... and two shockwaves that blast outward right after */
    addFxRing(px, py + 0.02, pz, col, Q ? 3.0 : 3.8, Q ? 0.34 : 0.62);
    addFxRing(px, py + 0.03, pz, 0xffffff, Q ? 1.6 : 2.0, Q ? 0.22 : 0.36);
    addFxDust(px, py, pz);
    /* twin light columns: a white core inside an element-coloured sheath */
    const sheath = new THREE.Mesh(
      new THREE.CylinderGeometry(0.48, 1.15, 7.4, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: col, transparent: true, opacity: 0.78, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.NormalBlending, toneMapped: false,
        map: burstFadeTexture()
      })
    );
    sheath.position.set(px, py + 3.7, pz);
    sheath.renderOrder = 9;
    scene.add(sheath);
    fx.push({ mesh: sheath, t: 0, dur: Q ? 0.32 : 0.72, kind: 'pillar' });
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.34, 6.6, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 1.0, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        map: burstFadeTexture()
      })
    );
    core.position.set(px, py + 3.3, pz);
    core.renderOrder = 10;
    scene.add(core);
    fx.push({ mesh: core, t: 0, dur: Q ? 0.26 : 0.5, kind: 'pillar', baseOpacity: 0.95 });
    /* motes spiral up out of the ground */
    const moteCount = Q ? 9 : 18;
    for (let i = 0; i < moteCount; i++) {
      const a = (i / moteCount) * Math.PI * 2;
      const spMat = new THREE.SpriteMaterial({
        map: fxGlow || (fxGlow = softDot(64)), color: i % 3 ? col : 0xffffff,
        transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const sp = new THREE.Sprite(spMat);
      sp.position.set(px + Math.cos(a) * 0.9, py + 0.4 + Math.random() * 0.8, pz + Math.sin(a) * 0.9);
      sp.scale.setScalar(0.34 + Math.random() * 0.22);
      scene.add(sp);
      fx.push({
        mesh: sp, t: 0, dur: (Q ? 0.34 : 0.62) + Math.random() * 0.3, kind: 'trail',
        vx: Math.cos(a) * 0.9, vy: 3.4 + Math.random() * 1.6, vz: Math.sin(a) * 0.9
      });
    }
    /* flash the character's own aura so the new body reads as "powered up" */
    if (charAura) charAura.userData.pulse = 1;
    triggerShake(Q ? 0.12 : 0.22, Q ? 0.16 : 0.3);
  }

  /* ---------- per-character element aura ---------- */
  let charAura = null;
  function ensureCharacterAura() {
    if (charAura || !player) return charAura;
    charAura = new THREE.Group();
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: fxGlow || (fxGlow = softDot(64)), color: 0xffffff, transparent: true,
      opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    }));
    halo.position.set(0, 1.34, -0.34);
    halo.scale.setScalar(1.5);
    charAura.add(halo);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.02, 1.16, 44),
      new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.4, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.NormalBlending, toneMapped: false
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.07;
    charAura.add(ring);
    charAura.renderOrder = 8;
    charAura.userData = { halo: halo, ring: ring, pulse: 0, t: 0 };
    player.add(charAura);
    return charAura;
  }

  function updateCharacterAura(dt) {
    if (!charAura) return;
    const u = charAura.userData;
    u.t += dt;
    u.pulse = Math.max(0, u.pulse - dt * 1.7);
    const breathe = 0.5 + 0.5 * Math.sin(u.t * 2.1);
    u.halo.material.opacity = 0.06 + breathe * 0.04 + u.pulse * 0.3;
    u.ring.material.opacity = 0.26 + breathe * 0.1 + u.pulse * 0.55;
    u.ring.rotation.z += dt * 0.8;
    const s = 1 + u.pulse * 0.55;
    u.ring.scale.set(s, s, s);
    u.halo.scale.setScalar(1.5 + u.pulse * 0.9);
    if (charGear && charGear.mira.visible && charGear.mira.userData.orbs) {
      const orbs = charGear.mira.userData.orbs;
      for (let i = 0; i < orbs.length; i++) {
        const a = u.t * 1.5 + i * (Math.PI * 2 / orbs.length);
        orbs[i].position.set(Math.cos(a) * 0.72, 1.55 + Math.sin(u.t * 2.2 + i) * 0.1, Math.sin(a) * 0.72);
      }
    }
  }

  /* ---- signature gear: each character keeps one unmistakable silhouette
     cue on top of the recoloured outfit (shield, orbs, bow, hood). ---- */
  let charGear = null;
  /* Every character owns a distinct silhouette: hat, hood, plate, cape, blades.
     The base body is one merged mesh, so identity comes from this kit of
     individually-built pieces plus per-character proportions (CHAR_LOOK). */
  const CHAR_LOOK = {
    lyra:   { male: false, skirt: true,  scale: [1.00, 1.00, 1.00], torso: 1.00 },
    kael:   { male: true,  skirt: false, scale: [1.09, 1.05, 1.09], torso: 1.24 },
    mira:   { male: false, skirt: true,  scale: [1.00, 1.02, 1.00], torso: 1.00 },
    dorian: { male: true,  skirt: false, scale: [1.03, 1.02, 1.03], torso: 1.10 },
    vex:    { male: false, skirt: true,  scale: [0.97, 1.00, 0.97], torso: 0.96 },
    nyx:    { male: false, skirt: true,  scale: [0.99, 1.01, 0.99], torso: 1.04 },
    orin:   { male: true,  skirt: false, scale: [1.14, 1.07, 1.14], torso: 1.30 },
    ione:   { male: false, skirt: true,  scale: [0.98, 1.03, 0.98], torso: 0.94 }
  };

  function ensureCharGear() {
    if (charGear || !player || !limbs) return charGear;
    const ids = Object.keys(CHAR_LOOK);
    const gear = {};
    ids.forEach(function (k) { gear[k] = new THREE.Group(); });

    const steel = toonMat(0x9fb2c6, 0x1b2836);
    const steelDark = toonMat(0x7d8fa3, 0x141d26);
    const wood = toonMat(0x6d4a2c);
    const leather = toonMat(0x5a3b26, 0x160d07);
    const cloth = toonMat(0x2a2136, 0x120c1a);
    const hatMat = toonMat(0x5f3f86, 0x1d1030);      /* Mira: violet hat and robe */
    const hoodMat = toonMat(0x1b1822, 0x07050b);     /* Vex: near-black hood and cape */
    const gold = toonMat(0xe8c26a, 0x60460f);
    const emberGlow = animeToonMaterial({ color: 0xff9a4a, emissive: 0xff4a12, emissiveIntensity: 1.0, rimStrength: 0.4 });
    const voltGlow = animeToonMaterial({ color: 0xd6e8ff, emissive: 0x4f9cff, emissiveIntensity: 1.3, rimStrength: 0.4 });
    const tideGlow = animeToonMaterial({ color: 0xbdf2ff, emissive: 0x2f9fd0, emissiveIntensity: 1.1, rimStrength: 0.4 });
    const shadeGlow = animeToonMaterial({ color: 0xd7b6f0, emissive: 0x7b45b8, emissiveIntensity: 1.1, rimStrength: 0.4 });

    function add(g, geo, mat, x, y, z, rx, ry, rz, sx, sy, sz) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x || 0, y || 0, z || 0);
      m.rotation.set(rx || 0, ry || 0, rz || 0);
      if (sx !== undefined) m.scale.set(sx, sy === undefined ? sx : sy, sz === undefined ? sx : sz);
      m.castShadow = true;
      g.add(m);
      return m;
    }

    /* short hair shells: the long braid is hidden for headgear characters, these keep a hairline.
       The shell rim MUST sit at or above the hairline (design-space y ~ 2.95). The head is centred
       at y ~ 2.81 with half-extents (0.25, 0.277, 0.257); eyes are at y ~ 2.87, mouth ~ 2.74.
       A shell whose rim dips below 2.95 bulges out past the skull and covers the face. */
    /* A hair shell is a partial sphere centred on the SKULL (y 2.783) whose thetaLength
       stops the rim at the hairline (y >= 2.93). Centring a hemisphere at the rim height
       instead makes it hover above the crown like a bowl. */
    /* The skull is SphereGeometry(0.330) scaled by headGrp (0.79, 0.84, 0.83), so in
       player space its half-extents are x 0.261, y 0.277, z 0.274, centred at HEAD_Y.
       Gear lives on `player`, not on headGrp, so these are the numbers to match. */
    const HEAD_Y = 2.783;
    const SKULL_X = 0.261, SKULL_Y = 0.277, SKULL_Z = 0.274;
    /* A shell is a UNIT sphere scaled to the skull times `grow`, cut at `rimY`.
       Because it shares the skull's proportions its rim always sits on the scalp instead
       of hanging out past the temples like a brim. `grow` 1.03 = lying on the hair. */
    function headShell(g, rimY, grow, mat, sy, extraZ) {
      const k = grow || 1.03;
      const rx = SKULL_X * k, ry = SKULL_Y * k * (sy || 1.0), rz = SKULL_Z * k;
      const c = Math.max(-1, Math.min(1, (rimY - HEAD_Y) / ry));
      const len = Math.acos(c);
      /* unit sphere -> scale straight to the skull half-extents */
      add(g, new THREE.SphereGeometry(1, 40, 26, 0, Math.PI * 2, 0, len), mat || charMats.hair,
        0, HEAD_Y, extraZ || 0, 0, 0, 0, rx, ry, rz);
      const sr = Math.sin(len);
      return { rx: rx, rz: rz, ry: ry, rimR: rx * sr, rimZ: rz * sr, rimY: rimY };
    }
    function hairCap(g, rimY, sy, grow) {
      headShell(g, rimY, grow || 1.03, charMats.hair, sy, 0);
    }
    /* no hair shell under Kael's helm: the dome sits on the skull directly */
    hairCap(gear.mira, 2.938, 1.00, 1.030);
    hairCap(gear.vex, 2.938, 1.00, 1.035);
    hairCap(gear.nyx, 2.936, 1.00, 1.030);

    /* ---------- Elara · road-worn adventurer: short shoulder cape + braid tie ---------- */
    add(gear.lyra, new THREE.ConeGeometry(0.42, 0.50, 14, 1, true), cloth, 0, 2.20, 0.035, 0.10, 0, 0, 1.0, 1.0, 0.30);
    add(gear.lyra, new THREE.TorusGeometry(0.30, 0.055, 6, 16), leather, 0, 2.30, -0.02, Math.PI / 2, 0, 0);
    add(gear.lyra, new THREE.TorusGeometry(0.052, 0.018, 5, 10), gold, 0, 2.02, -0.34, 0.2, 0, 0);
    add(gear.lyra, new THREE.BoxGeometry(0.11, 0.58, 0.07), leather, 0.24, 1.86, 0.14, 0, 0, 0.42);

    /* ---------- Kael · vanguard: pauldrons, breastplate, helm dome that starts at the hairline ---------- */
    [-1, 1].forEach(function (sd) {
      add(gear.kael, new THREE.SphereGeometry(0.21, 14, 10), steel, 0.31 * sd, 2.31, 0, 0, 0, 0, 1.35, 0.74, 1.15);
      add(gear.kael, new THREE.SphereGeometry(0.15, 12, 9), steelDark, 0.33 * sd, 2.19, 0.02, 0, 0, 0, 1.30, 0.60, 1.10);
    });
    add(gear.kael, new THREE.BoxGeometry(0.56, 0.46, 0.26), steel, 0, 2.03, 0.13);
    add(gear.kael, new THREE.BoxGeometry(0.42, 0.10, 0.10), gold, 0, 2.10, 0.27);
    /* helm: a dome seated on the hairline; no nose guard, no brow band */
    const kaelDom = headShell(gear.kael, 2.952, 1.062, steel, 1.0, 0);
    /* rim ring follows the dome's ACTUAL rim ellipse (never its widest slice) */
    add(gear.kael, new THREE.TorusGeometry(kaelDom.rimR, 0.016, 8, 32), steelDark,
      0, kaelDom.rimY, 0, Math.PI / 2, 0, 0, 1.0, 1.0, kaelDom.rimZ / kaelDom.rimR);
    add(gear.kael, new THREE.BoxGeometry(0.040, 0.075, 0.34), gold, 0, 3.055, -0.03);
    /* cheek plates flank the jaw from the outside, they never cross the face silhouette */
    [-1, 1].forEach(function (sd) {
      add(gear.kael, new THREE.BoxGeometry(0.050, 0.24, 0.07), steel, 0.288 * sd, 2.700, 0.050, 0, 0.55 * sd, 0.05 * sd);
    });
    const kaelShield = new THREE.Group();
    const kDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.40, 0.42, 0.06, 20), steel);
    kDisc.rotation.x = Math.PI / 2;
    kaelShield.add(kDisc);
    const kBoss = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), gold);
    kBoss.position.z = 0.06; kaelShield.add(kBoss);
    const kRim = new THREE.Mesh(new THREE.TorusGeometry(0.405, 0.028, 6, 24), steelDark);
    kaelShield.add(kRim);
    kaelShield.position.set(-0.46, 1.86, 0.16);
    kaelShield.rotation.set(0.08, 0.52, -0.10);
    gear.kael.add(kaelShield);

    /* ---------- Mira · arcane caster: wide-brim hat riding above the crown, long robe ---------- */
    /* brim: 1.25x the head width, tilted slightly so it never reads as a flat disc */
    add(gear.mira, new THREE.CylinderGeometry(0.316, 0.352, 0.026, 26), hatMat, 0, 3.062, -0.008, 0.075, 0, 0);
    add(gear.mira, new THREE.CylinderGeometry(0.202, 0.232, 0.10, 20, 1, true), hatMat, 0, 3.118, 0);
    add(gear.mira, new THREE.TorusGeometry(0.212, 0.016, 6, 22), tideGlow, 0, 3.076, 0, Math.PI / 2, 0, 0);
    /* pointed crown, three faces of taper so the silhouette reads as cloth, not a cone */
    add(gear.mira, new THREE.ConeGeometry(0.208, 0.46, 18), hatMat, 0, 3.330, -0.006, 0.06, 0, 0);
    add(gear.mira, new THREE.SphereGeometry(0.058, 10, 8), tideGlow, 0, 3.556, -0.012);
    add(gear.mira, new THREE.CylinderGeometry(0.36, 0.70, 1.16, 18, 1, true), hatMat, 0, 1.02, 0);
    add(gear.mira, new THREE.TorusGeometry(0.37, 0.035, 6, 18), tideGlow, 0, 1.58, 0, Math.PI / 2, 0, 0);
    gear.mira.userData.orbs = [];

    /* ---------- Dorian · ranger: headband at the hairline, capelet, longbow + quiver ---------- */
    add(gear.dorian, new THREE.CylinderGeometry(0.300, 0.316, 0.090, 24, 1, true), leather, 0, 3.010, 0);
    add(gear.dorian, new THREE.ConeGeometry(0.40, 0.56, 14, 1, true), cloth, 0, 2.16, 0.055, 0.10, 0, 0, 1.0, 1.0, 0.28);
    add(gear.dorian, new THREE.TorusGeometry(0.22, 0.05, 6, 14), leather, 0, 2.30, 0.02, Math.PI / 2, 0, 0);
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.028, 5, 24, Math.PI * 1.08), wood);
    bow.position.set(0.30, 2.10, -0.46); bow.rotation.set(0.24, 0.52, -0.58);
    gear.dorian.add(bow);
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.18, 4), toonMat(0xf0e6cf));
    string.position.set(0.30, 2.10, -0.46); string.rotation.set(0.24, 0.52, Math.PI / 2 - 0.58);
    gear.dorian.add(string);
    const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.08, 0.54, 10), leather);
    quiver.position.set(-0.335, 2.10, -0.42); quiver.rotation.set(0.26, 0, 0.30);
    gear.dorian.add(quiver);
    [-0.10, 0.02, 0.12].forEach(function (o, i) {
      add(gear.dorian, new THREE.CylinderGeometry(0.008, 0.008, 0.34, 4), toonMat(0xe8e0cc), -0.335 + o, 2.38, -0.38, 0.26, 0, 0.30);
    });

    /* ---------- Vex · shadow dancer: low crown hood, back drape, short cape, twin daggers ---------- */
    /* Hood: a FULL dome seated on the hairline. A partial sphere leaves an open front rim
       that catches the key light and draws a thin pale wire arc straight across the face. */
    headShell(gear.vex, 2.934, 1.078, hoodMat, 1.0, -0.006);
    add(gear.vex, new THREE.ConeGeometry(0.150, 0.42, 10), hoodMat, 0, 3.130, -0.235, -0.55, 0, 0);
    add(gear.vex, new THREE.ConeGeometry(0.285, 0.74, 12, 1, true), hoodMat, 0, 2.560, -0.330, -0.34, 0, 0);
    add(gear.vex, new THREE.ConeGeometry(0.47, 1.05, 14, 1, true), hoodMat, 0, 1.80, 0.055, 0.06, 0, 0, 1.0, 1.0, 0.28);
    [-1, 1].forEach(function (sd) {
      add(gear.vex, new THREE.ConeGeometry(0.045, 0.44, 4), steel, 0.34 * sd, 1.60, 0.06, Math.PI, 0, 0.18 * sd);
      add(gear.vex, new THREE.TorusGeometry(0.055, 0.016, 5, 10), shadeGlow, 0.34 * sd, 1.83, 0.06, Math.PI / 2, 0, 0);
    });

    /* ---------- Nyx · storm duelist: circlet on the hairline, crossed sabers, one shoulder guard ---------- */
    /* Circlet: a slim solid band hugging the hair (a thin torus half-buried in the hair
       shell z-fights the scalp and reads as a wire across the brow). */
    add(gear.nyx, new THREE.CylinderGeometry(0.268, 0.278, 0.042, 26, 1, true), steelDark, 0, 2.958, 0);
    add(gear.nyx, new THREE.OctahedronGeometry(0.046, 0), voltGlow, 0, 3.010, 0.214);
    [-1, 1].forEach(function (sd) {
      add(gear.nyx, new THREE.BoxGeometry(0.055, 1.10, 0.022), steel, 0.20 * sd, 2.10, -0.44, 0.16, 0, 0.46 * sd);
      add(gear.nyx, new THREE.BoxGeometry(0.075, 0.14, 0.05), leather, 0.20 * sd, 1.60, -0.48, 0.16, 0, 0.46 * sd);
    });
    const stormMat = toonMat(0x2b3a5e, 0x0b1222);
    add(gear.nyx, new THREE.ConeGeometry(0.50, 1.30, 16, 1, true), stormMat, 0, 1.74, 0.055, 0.06, 0, 0, 1.0, 1.0, 0.28);
    add(gear.nyx, new THREE.SphereGeometry(0.15, 12, 9), stormMat, 0.31, 2.31, 0, 0, 0, 0, 1.05, 0.55, 0.95);
    add(gear.nyx, new THREE.OctahedronGeometry(0.072, 0), voltGlow, 0, 2.03, 0.23);
    add(gear.nyx, new THREE.ConeGeometry(0.44, 0.70, 14, 1, true), cloth, 0, 2.14, 0.055, 0.10, 0, 0, 1.0, 1.0, 0.28);
    add(gear.nyx, new THREE.CylinderGeometry(0.34, 0.39, 0.17, 16, 1, true), cloth, 0, 2.28, -0.01);
    add(gear.nyx, new THREE.ConeGeometry(0.090, 0.82, 8), charMats.hair, 0.16, 2.10, -0.42, 0.30, 0, -0.16);

    /* ---------- Orin · ember monk: prayer beads, sash, staff, heavy fists, topknot on the crown ---------- */
    const robeMat = toonMat(0x8a3410, 0x240a03);
    add(gear.orin, new THREE.CylinderGeometry(0.33, 0.64, 1.42, 18, 1, true), robeMat, 0, 0.92, 0);
    add(gear.orin, new THREE.CylinderGeometry(0.33, 0.38, 0.19, 16, 1, true), robeMat, 0, 2.33, -0.01, 0, 0, 0, 1.0, 1.0, 0.72);
    add(gear.orin, new THREE.CylinderGeometry(0.34, 0.30, 0.60, 16, 1, true), robeMat, 0, 2.02, 0.0, 0, 0, 0, 1.0, 1.0, 0.70);
    add(gear.orin, new THREE.TorusGeometry(0.19, 0.028, 6, 18), gold, 0, 2.29, 0.05, 1.46, 0, 0);
    add(gear.orin, new THREE.BoxGeometry(0.46, 0.10, 0.32), emberGlow, 0, 1.45, 0.02);
    [-1, 1].forEach(function (sd) {
      add(gear.orin, new THREE.TorusGeometry(0.078, 0.024, 6, 12), emberGlow, 0.31 * sd, 1.66, 0.05, Math.PI / 2, 0, 0);
      add(gear.orin, new THREE.SphereGeometry(0.155, 12, 9), robeMat, 0.31 * sd, 2.26, 0, 0, 0, 0, 1.05, 0.55, 1.0);
    });
    add(gear.orin, new THREE.CylinderGeometry(0.045, 0.045, 1.86, 8), wood, -0.43, 2.02, -0.45, 0.14, 0, 0.32);
    add(gear.orin, new THREE.TorusGeometry(0.13, 0.028, 6, 14), emberGlow, -0.74, 2.94, -0.40, 0.5, 0, 0);
    /* shaved-cap hair shell on the hairline + topknot on the crown */
    headShell(gear.orin, 2.940, 1.028, charMats.hair, 1.0, 0);
    add(gear.orin, new THREE.SphereGeometry(0.076, 10, 8), charMats.hairDark, 0, 3.086, -0.075);
    add(gear.orin, new THREE.TorusGeometry(0.070, 0.018, 5, 12), gold, 0, 3.055, -0.075, Math.PI / 2, 0, 0);

    /* ---------- Ione · ion warden: lattice censer-staff, floating charge shards, veiled crown ----------
       Her whole read is "the lattice": a staff that projects a charged field, and
       octahedral shards that orbit her shoulders like ions locked into a cell. The
       shards live in userData so the motion layer can orbit them; everything else
       is static so the silhouette stays legible at combat distance. */
    const latticeMat = animeToonMaterial({ color: 0xc8fff4, emissive: 0x36c9b4, emissiveIntensity: 1.15, rimStrength: 0.45 });
    const wardenCloth = toonMat(0x1f4a48, 0x08191a);
    const wardenTrim = toonMat(0xd8f4ea, 0x2c4a44);
    /* long split robe: two cones so the front opens and the legs read through */
    add(gear.ione, new THREE.ConeGeometry(0.34, 1.34, 18, 1, true), wardenCloth, -0.14, 0.94, 0.02, 0.04, 0, 0, 1.0, 1.0, 0.86);
    add(gear.ione, new THREE.ConeGeometry(0.34, 1.34, 18, 1, true), wardenCloth, 0.14, 0.94, 0.02, 0.04, 0, 0, 1.0, 1.0, 0.86);
    /* waist cinch and a narrow lectern-stole down the front */
    add(gear.ione, new THREE.CylinderGeometry(0.30, 0.33, 0.17, 18, 1, true), wardenTrim, 0, 1.55, 0.01, 0, 0, 0, 1.0, 1.0, 0.78);
    add(gear.ione, new THREE.BoxGeometry(0.115, 1.02, 0.030), wardenTrim, 0, 1.98, 0.245, 0.06, 0, 0);
    add(gear.ione, new THREE.OctahedronGeometry(0.058, 0), latticeMat, 0, 2.28, 0.262);
    /* veiled crown: a slim band plus a hanging veil that reads as cloth, not hair */
    add(gear.ione, new THREE.CylinderGeometry(0.264, 0.272, 0.048, 26, 1, true), wardenTrim, 0, 2.952, 0);
    add(gear.ione, new THREE.ConeGeometry(0.268, 0.30, 22, 1, true), wardenCloth, 0, 2.905, -0.028, 0.10, 0, 0, 1.10, 1.0, 1.10);
    add(gear.ione, new THREE.OctahedronGeometry(0.052, 0), latticeMat, 0, 3.008, 0.226);
    /* censer-staff: shaft in the right hand, a caged crystal at the head */
    add(gear.ione, new THREE.CylinderGeometry(0.036, 0.042, 1.96, 10), wood, -0.44, 2.00, -0.40, 0.13, 0, 0.30);
    add(gear.ione, new THREE.TorusGeometry(0.105, 0.020, 6, 14), wardenTrim, -0.585, 2.96, -0.52, 1.30, 0, 0.30);
    const censer = new THREE.Mesh(new THREE.IcosahedronGeometry(0.088, 0), latticeMat);
    censer.position.set(-0.585, 2.96, -0.52); gear.ione.add(censer);
    gear.ione.userData.censer = censer;
    /* three orbiting charge shards, evenly spaced so the orbit never looks random */
    gear.ione.userData.shards = [];
    for (let i = 0; i < 3; i++) {
      const sh = new THREE.Mesh(new THREE.OctahedronGeometry(0.062, 0), latticeMat);
      const a = (i / 3) * Math.PI * 2;
      sh.position.set(Math.cos(a) * 0.46, 2.16 + (i % 2) * 0.14, Math.sin(a) * 0.46);
      sh.userData.orbit = a;
      gear.ione.add(sh);
      gear.ione.userData.shards.push(sh);
    }
    /* the field ring under her feet, faint, so the support slot reads on the ground */
    const field = new THREE.Mesh(new THREE.RingGeometry(0.30, 0.62, 30, 1),
      new THREE.MeshBasicMaterial({ color: 0x8ff0e6, transparent: true, opacity: 0.20, side: THREE.DoubleSide, depthWrite: false }));
    field.rotation.x = -Math.PI / 2; field.position.y = 0.035;
    gear.ione.add(field);
    gear.ione.userData.field = field;

    Object.keys(gear).forEach(function (k) {
      gear[k].visible = false;
      player.add(gear[k]);
    });
    charGear = gear;
    return charGear;
  }

  function applyCharacterLook(charIdArg, skinIdArg) {
    if (charIdArg) charId = charIdArg;
    if (skinIdArg) skinId = skinIdArg;
    const C = (typeof CHARACTERS !== 'undefined') && CHARACTERS.find(c => c.id === charId);
    if (!C || !player || !charMats) return;
    /* Each character has a signature coat colour; skin overrides it with a themed palette. */
    const palette = {
      default: null,                                  // use character's own colour
      ember:   { coat: 0xC8453A, dark: 0x8A2E28, skirt: 0xE8915A, scarf: 0xF0B44A, hair: 0x5A2A24 },
      tide:    { coat: 0x2F74A8, dark: 0x1D4E78, skirt: 0x5FC8D8, scarf: 0x8FE8F0, hair: 0x244A66 },
      aurora:  { coat: 0x8A5FC0, dark: 0x5E3F8A, skirt: 0xB89AE8, scarf: 0x8FF0D8, hair: 0x6A4A86 },
      nova:    { coat: 0xC9A83A, dark: 0x8C7226, skirt: 0xF0DC7A, scarf: 0xFFF0A0, hair: 0x7A6A30 }
    };
    const pal = palette[skinId] || (palette.default ? palette[palette.default] : null);
    const coat = pal ? pal.coat : C.color;
    const tint = (mat, hex) => { if (mat && mat.color && mat.userData.role !== 'fixed') mat.color.copy(new THREE.Color(plS(hex))); };
    const darken = (hex, f) => {
      const c = new THREE.Color(hex); c.multiplyScalar(f);
      return c.getHex();
    };
    tint(charMats.coat, coat);
    tint(charMats.coatDark, darken(coat, 0.62));
    tint(charMats.skirt, pal ? pal.skirt : (C.gender === 'male' ? darken(coat, 0.8) : C.color));
    tint(charMats.scarf, pal ? pal.scarf : coat);
    tint(charMats.hair, pal ? pal.hair : C.hair);
    tint(charMats.hairDark, darken(pal ? pal.hair : C.hair, 0.7));
    /* proportions come from CHAR_LOOK so every character has its own build,
       not just a different coat colour */
    const L = CHAR_LOOK[charId] || CHAR_LOOK.lyra;
    const male = L.male;
    /* the shared braid is hidden wherever that character wears headgear */
    const NO_HAIR = { kael: 1, mira: 1, vex: 1, nyx: 1, orin: 1 };
    const hairMesh = limbs.head && limbs.head.getObjectByName('Elara swept hair and side braid');
    if (hairMesh) hairMesh.visible = !NO_HAIR[charId];
    limbs.orb.forEach(part => { part.visible = charId !== 'lyra'; });
    if (skirtGrpRef) skirtGrpRef.visible = L.skirt;
    if (charMats.tights) tint(charMats.tights, male ? 0x24303c : (charId === 'lyra' ? 0x382D2D : 0x1B3A46));
    player.scale.set(L.scale[0], L.scale[1], L.scale[2]);
    if (limbs.torso) limbs.torso.scale.x = L.torso;
    /* element aura: a soft halo + a ring at the feet in the character's element
       colour, so who is on the field is readable at a glance */
    const gear = ensureCharGear();
    if (gear) {
      Object.keys(gear).forEach(function (k) { gear[k].visible = (k === charId); });
      if (charId === 'mira' && gear.mira.userData.orbs && !gear.mira.userData.orbs.length) {
        for (let i = 0; i < 3; i++) {
          const orb = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10),
            animeToonMaterial({ color: 0x9ff4ff, emissive: 0x1d7fa8, emissiveIntensity: 1.0 }));
          gear.mira.add(orb);
          gear.mira.userData.orbs.push(orb);
        }
      }
    }
    const aura = ensureCharacterAura();
    if (aura) {
      const el = (EL_COLOR(C.element));
      aura.userData.halo.material.color.copy(el);
      aura.userData.ring.material.color.copy(el);
      aura.visible = true;
    }
  }

  function EL_COLOR(elementId) {
    const EL = (typeof ELEMENTS !== 'undefined' && ELEMENTS[elementId]) ? ELEMENTS[elementId] : null;
    const c = new THREE.Color(EL ? EL.color : 0x9ff5d0);
    return c;
  }

  /* ---------- shop thumbnails ----------
     Real 3D renders of the actual weapon meshes and character models, baked once into
     data URLs and reused as shop artwork. A dedicated offscreen renderer keeps this
     away from the game canvas (no resize, no flicker) and the cache makes it a
     one-time cost of a few milliseconds per item. */
  let thumbRig = null;
  let thumbScene = null;
  let thumbCam = null;
  const thumbCache = {};

  function ensureThumbRig() {
    if (thumbRig) return true;
    try {
      const cv = document.createElement('canvas');
      thumbRig = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, preserveDrawingBuffer: true });
      if (THREE.sRGBEncoding !== undefined) thumbRig.outputEncoding = THREE.sRGBEncoding;
      thumbRig.toneMapping = THREE.ACESFilmicToneMapping;
      thumbRig.toneMappingExposure = 1.06;
      thumbRig.setClearColor(0x000000, 0);
      thumbScene = new THREE.Scene();
      const key = new THREE.DirectionalLight(0xffe9cf, 2.1);
      key.position.set(2.6, 3.4, 3.0); thumbScene.add(key);
      const fillL = new THREE.DirectionalLight(0x9fd4ff, 1.0);
      fillL.position.set(-3.0, 1.2, 1.6); thumbScene.add(fillL);
      const backL = new THREE.DirectionalLight(0xffffff, 0.9);
      backL.position.set(0.4, 2.0, -3.4); thumbScene.add(backL);
      thumbScene.add(new THREE.AmbientLight(0xffffff, 0.62));
      thumbCam = new THREE.PerspectiveCamera(30, 1, 0.02, 80);
      return true;
    } catch (e) {
      thumbRig = null;
      return false;
    }
  }

  /* render whatever is currently in the thumb scene with an explicit camera setup */
  function renderThumbCam(px, py, pz, tx, ty, tz, fov) {
    thumbCam.fov = fov;
    thumbCam.position.set(px, py, pz);
    thumbCam.lookAt(tx, ty, tz);
    thumbCam.near = 0.05;
    thumbCam.far = 60;
    thumbCam.updateProjectionMatrix();
    thumbRig.setSize(224, 224, false);
    thumbRig.render(thumbScene, thumbCam);
    return thumbRig.domElement.toDataURL('image/png');
  }

  function bakeThumb(obj) {
    const holder = new THREE.Group();
    holder.add(obj);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    if (box.isEmpty()) return '';
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    holder.position.copy(center).multiplyScalar(-1);
    thumbScene.add(holder);
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const fov = 30;
    const dist = (maxDim * 0.5) / Math.tan((fov * 0.5) * Math.PI / 180) * 1.02;
    thumbCam.fov = fov;
    thumbCam.position.set(dist * 0.17, maxDim * 0.07, dist);
    thumbCam.lookAt(0, 0, 0);
    thumbCam.near = Math.max(0.01, maxDim * 0.04);
    thumbCam.far = maxDim * 24;
    thumbCam.updateProjectionMatrix();
    thumbRig.setSize(224, 224, false);
    thumbRig.render(thumbScene, thumbCam);
    const url = thumbRig.domElement.toDataURL('image/png');
    thumbScene.remove(holder);
    holder.remove(obj);
    return url;
  }

  /* a weapon is modelled along +Y from the grip, so tilt it into a 3/4 hero pose */
  function weaponThumb(id) {
    const key = 'w:' + id;
    if (thumbCache[key] !== undefined) return thumbCache[key];
    let url = '';
    if (ensureThumbRig()) {
      try {
        const g = buildWeapon(id);
        const type = g.userData.type;
        const tilt = (type === 'scythe' || type === 'bow') ? -0.46 : (type === 'spear') ? -0.34 : -0.68;
        g.rotation.set(0, Math.PI * 0.20, tilt);
        url = bakeThumb(g);
      } catch (e) { url = ''; }
    }
    thumbCache[key] = url;
    return url;
  }

  /* character portrait: borrow the real player model, swap its look, render, restore */
  function characterThumb(cid) {
    const key = 'c:' + cid;
    if (thumbCache[key] !== undefined) return thumbCache[key];
    let url = '';
    if (ensureThumbRig() && player && player.parent) {
      const home = player.parent;
      const pos = player.position.clone();
      const rot = player.rotation.clone();
      const scl = player.scale.clone();
      const prevChar = charId, prevSkin = skinId;
      const aura = ensureCharacterAura();
      const auraVis = aura ? aura.visible : true;
      try {
        home.remove(player);
        thumbScene.add(player);
        player.position.set(0, 0, 0);
        player.rotation.set(0, 0, 0);
        player.scale.set(1, 1, 1);
        if (aura) aura.visible = false;
        applyCharacterLook(cid, 'default');
        player.position.set(0, 0, 0);
        player.rotation.set(0, -0.34, 0);
        /* the model carries a contact shadow and a feet ring: neither belongs in a portrait */
        const hidden = [];
        player.children.forEach(function (ch) {
          if (ch.isMesh && ch.geometry && (ch.geometry.type === 'PlaneGeometry' || ch.geometry.type === 'RingGeometry')) {
            hidden.push([ch, ch.visible]); ch.visible = false;
          }
        });
        /* 3/4 bust: head, shoulders and coat read better than a full body at shop size */
        thumbScene.add(player);
        player.position.set(0, 0, 0);
        url = renderThumbCam(0.62, 2.78, 3.05, 0, 2.42, 0, 32);
        thumbScene.remove(player);
        hidden.forEach(function (pair) { pair[0].visible = pair[1]; });
      } catch (e) { url = ''; }
      try {
        if (player.parent) player.parent.remove(player);
        home.add(player);
        player.position.copy(pos);
        player.rotation.copy(rot);
        player.scale.copy(scl);
        charId = prevChar; skinId = prevSkin;
        applyCharacterLook(prevChar, prevSkin);
        if (aura) aura.visible = auraVis;
      } catch (e2) { /* restore best effort */ }
    }
    thumbCache[key] = url;
    return url;
  }

  /* outfit tab: three colour chips that describe the palette */
  const SKIN_SWATCH = {
    default: [0x343a4d, 0x8a9bb2, 0x5a3828],
    ember: [0xC8453A, 0xE8915A, 0xF0B44A],
    tide: [0x2F74A8, 0x5FC8D8, 0x8FE8F0],
    aurora: [0x8A5FC0, 0xB89AE8, 0x8FF0D8],
    nova: [0xC9A83A, 0xF0DC7A, 0xFFF0A0]
  };

  function skinSwatch(id) {
    const s = SKIN_SWATCH[id] || SKIN_SWATCH.default;
    return s.map(function (h) { return '#' + ('000000' + h.toString(16)).slice(-6); });
  }

  /* ---------- enemy model factory (original procedural animals) ---------- */
  function buildEnemy(typeId) {
    /* Phase 2: upgraded procedural models. Selected versions:
       ionic→v2 prism wraith, covalent→v2 orbital twin, metallic→v3 molten anvil.
       Elara (player) is intentionally untouched. We keep the legacy parts.legs /
       parts.body contract so the existing AI, hit-flash and death animation work. */
    /* Style B ("Obsidian Lattice") is the shipped look: slab stone, near-black
       fill, neon edge lines. The models live in _src/models-enemy-b.js and this
       is the only switch that reaches them. ?style=a (or ENEMY_STYLE='a') brings
       the original round toon models back for a side-by-side comparison. */
    if (typeof window !== 'undefined' && window.ENEMY_STYLE !== 'a' &&
        window.EnemyStyleB && window.EnemyStyleB.has(typeId)) {
      const alt = window.EnemyStyleB.build(typeId);
      if (alt) {
        const EB = (typeof ENEMY_TYPES !== 'undefined') && ENEMY_TYPES.find(t => t.id === typeId);
        alt.scale.setScalar((EB && EB.scale) || 1);
        return alt;
      }
    }
    const upgradeMap = { slime: 'ionic', boar: 'covalent', crab: 'metallic' };
    if (typeof window !== 'undefined' && window.PreviewVariants && upgradeMap[typeId]) {
      const family = upgradeMap[typeId];
      const version = ({ ionic: 2, covalent: 2, metallic: 3 })[family];
      const model = window.PreviewVariants.build(family, version);
      if (model) {
        const legs = [], parts = { legs: legs };
        model.traverse(function (o) {
          if (!o.isMesh) return;
          o.castShadow = true; o.receiveShadow = true;
          if (o.userData.orbit !== undefined || o.userData.shell !== undefined || o.userData.float !== undefined) legs.push(o);
          if (!parts.body && o.geometry && o.geometry.type === 'SphereGeometry') parts.body = o;
          if (!parts.body) parts.body = o;
        });
        parts.body = parts.body || model;
        model.userData.parts = parts;
        const E0 = (typeof ENEMY_TYPES !== 'undefined') && ENEMY_TYPES.find(e => e.id === typeId);
        model.scale.setScalar((E0 && E0.scale) || 1);
        return model;
      }
    }
    const E = (typeof ENEMY_TYPES !== 'undefined') && ENEMY_TYPES.find(e => e.id === typeId);
    const e = E || { color: 0x9b6b4a, scale: 1 };
    const bodyMat = plMat(e.color, plRamps().G4);
    const dark = plMat(0x3a2c28, plRamps().G2);
    const glow = new THREE.MeshBasicMaterial({ color: 0xff6a5a });
    const g = new THREE.Group();
    const legs = [], parts = { legs: legs };
    const add = (geo, mat, x, y, z, sx, sy, sz) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); if (sx) { m.scale.set(sx, sy, sz); m.userData.bs = [sx, sy, sz]; }
      m.castShadow = true; g.add(m); return m;
    };
    if (typeId === 'boar') {
      add(new THREE.SphereGeometry(0.55, 14, 10), bodyMat, 0, 0.62, 0, 1.25, 0.85, 0.95);
      add(new THREE.SphereGeometry(0.34, 12, 10), bodyMat, 0, 0.72, 0.62, 1, 0.9, 0.95);   // head
      add(new THREE.ConeGeometry(0.09, 0.28, 6), dark, -0.18, 0.92, 0.78, 1, 1, 1);        // tusks
      add(new THREE.ConeGeometry(0.09, 0.28, 6), dark, 0.18, 0.92, 0.78, 1, 1, 1);
      [[-0.3, 0.32], [0.3, 0.32], [-0.3, -0.32], [0.3, -0.32]].forEach(function (lp) {
        const leg = add(new THREE.CylinderGeometry(0.06, 0.05, 0.42, 6), dark, lp[0], 0.21, lp[1]);
        legs.push(leg);
      });
      add(new THREE.SphereGeometry(0.07, 8, 6), glow, -0.15, 0.80, 0.88);                 // eyes
      add(new THREE.SphereGeometry(0.07, 8, 6), glow, 0.15, 0.80, 0.88);
      g.userData.height = 1.1;
    } else if (typeId === 'slime') {
      parts.body = add(new THREE.SphereGeometry(0.46, 16, 12), bodyMat, 0, 0.42, 0, 1.1, 0.95, 1.1);
      add(new THREE.SphereGeometry(0.09, 8, 6), glow, -0.18, 0.52, 0.40);
      add(new THREE.SphereGeometry(0.09, 8, 6), glow, 0.18, 0.52, 0.40);
      g.userData.height = 0.9;
    } else if (typeId === 'wisp') {
      /* Floating cinder spirit: no legs, a bright core, a flame crown and
         orbiting embers. `parts.body` squashes so it "breathes" while idle. */
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffb066, toneMapped: false });
      const emberMat = new THREE.MeshBasicMaterial({ color: 0xff7a3c, toneMapped: false });
      parts.body = add(new THREE.SphereGeometry(0.34, 14, 12), bodyMat, 0, 0.72, 0, 1, 1.18, 1);
      add(new THREE.SphereGeometry(0.19, 12, 10), coreMat, 0, 0.74, 0.16);
      add(new THREE.ConeGeometry(0.24, 0.62, 8), emberMat, 0, 1.24, 0, 1, 1, 1);
      add(new THREE.ConeGeometry(0.15, 0.40, 7), emberMat, -0.16, 1.14, -0.06, 1, 1, 1).rotation.z = 0.28;
      add(new THREE.ConeGeometry(0.15, 0.40, 7), emberMat, 0.16, 1.14, -0.06, 1, 1, 1).rotation.z = -0.28;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const ember = add(new THREE.OctahedronGeometry(0.075, 0),
          i % 2 ? coreMat : emberMat, Math.cos(a) * 0.52, 0.55 + (i % 3) * 0.16, Math.sin(a) * 0.52);
        ember.userData.orbitRing = a;
      }
      /* Orbiting embers spin as one ring so they never look like flailing legs. */
      g.userData.orbit = g.children.filter(m => m.userData.orbitRing !== undefined);
      add(new THREE.SphereGeometry(0.055, 8, 6), coreMat, -0.11, 0.80, 0.30);
      add(new THREE.SphereGeometry(0.055, 8, 6), coreMat, 0.11, 0.80, 0.30);
      g.userData.hover = 0.34;                 // it floats, so it never touches the ground
      g.userData.height = 1.35;
    } else if (typeId === 'golem') {
      /* Slate Golem: heavy stone brute. Wide slab torso, boulder shoulders,
         stubby braced legs and a glowing crack running down the chest. */
      const rock = plMat(0x6d7682, plRamps().G3, { rimStrength: 0.35 });
      const rock2 = plMat(0x4a525c, plRamps().G2);
      const seam = new THREE.MeshBasicMaterial({ color: 0x8ff0e6, toneMapped: false });
      parts.body = add(new THREE.CylinderGeometry(0.52, 0.62, 0.34, 10), rock2, 0, 1.10, 0);
      add(new THREE.BoxGeometry(0.98, 0.62, 0.62), rock, 0, 1.52, 0);
      add(new THREE.BoxGeometry(0.30, 0.26, 0.30), rock2, 0, 1.86, 0.10);
      add(new THREE.BoxGeometry(0.36, 0.20, 0.26), rock, 0, 1.94, 0.28);       // brow slab
      add(new THREE.BoxGeometry(0.055, 0.42, 0.05), seam, -0.10, 1.52, 0.33);  // chest crack
      add(new THREE.BoxGeometry(0.16, 0.055, 0.05), seam, 0.02, 1.40, 0.33);
      add(new THREE.BoxGeometry(0.10, 0.045, 0.06), seam, -0.09, 1.90, 0.40);
      add(new THREE.BoxGeometry(0.10, 0.045, 0.06), seam, 0.09, 1.90, 0.40);
      [-1, 1].forEach(sd => {
        const sh = add(new THREE.SphereGeometry(0.28, 10, 8), rock, sd * 0.60, 1.72, 0, 1.1, 0.85, 1.0);
        sh.rotation.z = -sd * 0.18;
        add(new THREE.BoxGeometry(0.22, 0.30, 0.30), rock2, sd * 0.52, 1.38, 0).rotation.z = sd * 0.12;  // upper arm
        add(new THREE.BoxGeometry(0.20, 0.34, 0.26), rock, sd * 0.56, 1.02, 0.02);                        // forearm
        add(new THREE.BoxGeometry(0.26, 0.24, 0.30), rock2, sd * 0.58, 0.80, 0.06);                       // fist
        const leg = add(new THREE.BoxGeometry(0.28, 0.52, 0.30), rock2, sd * 0.28, 0.52, 0);
        legs.push(leg);
        add(new THREE.BoxGeometry(0.32, 0.16, 0.42), rock2, sd * 0.29, 0.12, 0.06);
      });
      g.userData.height = 1.95;
    } else if (typeId === 'stalker') {
      /* Bond Stalker: low four-legged hunter. Long thin limbs, a swept-back
         horned skull and a glowing spine, so its outline is nothing like the
         boar (round) or the crab (wide). */
      const hide = plMat(0x6f5a86, plRamps().G3, { rimStrength: 0.3 });
      const bone = plMat(0x2b2434, plRamps().G2);
      const spine = new THREE.MeshBasicMaterial({ color: 0xd39bff, toneMapped: false });
      parts.body = add(new THREE.SphereGeometry(0.42, 14, 10), hide, 0, 0.86, -0.06, 1.05, 0.78, 1.42);
      add(new THREE.SphereGeometry(0.30, 12, 10), hide, 0, 0.92, 0.60, 1, 0.82, 1.12);      // skull
      add(new THREE.BoxGeometry(0.34, 0.16, 0.26), bone, 0, 1.04, 0.72);                     // jaw
      [-1, 1].forEach(sd => {
        const horn = add(new THREE.ConeGeometry(0.075, 0.52, 5), bone, sd * 0.17, 1.16, 0.60);
        horn.rotation.x = -0.5; horn.rotation.z = sd * 0.22;
        add(new THREE.SphereGeometry(0.06, 8, 6), glow, sd * 0.13, 0.97, 0.84);              // eyes
        /* Long folded legs: thigh back, shin forward, claw on the ground. */
        [[0.30, 0.52], [0.30, -0.42]].forEach((lp, i) => {
          const thigh = add(new THREE.CylinderGeometry(0.055, 0.045, 0.52, 6), bone, sd * 0.26, 0.52, lp[1] + 0.10);
          thigh.rotation.x = i ? 0.55 : -0.55; legs.push(thigh);
          const shin = add(new THREE.CylinderGeometry(0.045, 0.032, 0.54, 6), bone, sd * 0.30, 0.24, lp[1] - 0.06);
          shin.rotation.x = i ? -0.35 : 0.35; legs.push(shin);
        });
      });
      for (let i = 0; i < 5; i++) {
        const sp = add(new THREE.ConeGeometry(0.05, 0.26, 4), spine, 0, 1.06 + i * 0.03, 0.34 - i * 0.20);
        sp.rotation.x = -0.35;
      }
      add(new THREE.ConeGeometry(0.10, 0.62, 6), bone, 0, 0.86, -0.72).rotation.x = 1.15;   // tail blade
      g.userData.height = 1.5;
    } else if (typeId === 'sentinel') {
      /* Lattice Sentinel: a tall armoured obelisk. Stacks of ionic slabs with
         floating shards orbiting the crown; the tallest, most readable threat. */
      const slab = plMat(0x5f8791, plRamps().G3, { rimStrength: 0.4 });
      const trim = plMat(0x2c3f47, plRamps().G2);
      const rune = new THREE.MeshBasicMaterial({ color: 0x8ff0e6, toneMapped: false });
      parts.body = add(new THREE.BoxGeometry(0.86, 0.42, 0.72), trim, 0, 1.26, 0);
      add(new THREE.BoxGeometry(0.74, 0.72, 0.60), slab, 0, 1.78, 0);
      add(new THREE.BoxGeometry(0.52, 0.40, 0.44), slab, 0, 2.30, 0.02);
      add(new THREE.BoxGeometry(0.30, 0.26, 0.30), trim, 0, 2.62, 0.06);
      add(new THREE.BoxGeometry(0.12, 0.08, 0.06), rune, 0, 2.62, 0.22);                    // visor
      add(new THREE.BoxGeometry(0.50, 0.05, 0.05), rune, 0, 1.78, 0.31);                     // chest line
      add(new THREE.BoxGeometry(0.05, 0.56, 0.05), rune, 0, 1.78, 0.31);
      [-1, 1].forEach(sd => {
        add(new THREE.BoxGeometry(0.20, 0.58, 0.24), trim, sd * 0.48, 1.86, 0);              // arm
        add(new THREE.BoxGeometry(0.26, 0.20, 0.28), slab, sd * 0.50, 1.52, 0.04);           // fist
        const shard = add(new THREE.OctahedronGeometry(0.16, 0), rune, sd * 0.62, 2.46, 0);
        shard.userData.orbitRing = sd > 0 ? 0 : Math.PI;
        const leg = add(new THREE.BoxGeometry(0.24, 0.72, 0.26), trim, sd * 0.24, 0.72, 0);
        legs.push(leg);
        add(new THREE.BoxGeometry(0.30, 0.18, 0.44), slab, sd * 0.25, 0.10, 0.06);           // plinth foot
      });
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2;
        add(new THREE.ConeGeometry(0.07, 0.34, 4), rune, Math.cos(a) * 0.44, 2.06, Math.sin(a) * 0.44);
      }
      g.userData.orbit = g.children.filter(m => m.userData.orbitRing !== undefined);
      g.userData.orbitR = 0.62; g.userData.orbitY = 2.46; g.userData.orbitSpeed = 0.85;
      g.userData.height = 2.85;
    } else if (typeId === 'husk') {
      /* Split Husk: lopsided bulk with two halves pulling apart, a cracked
         core visible through the seam. Reads as unstable and aggressive. */
      const skin = plMat(0x9a5f4a, plRamps().G3, { rimStrength: 0.25 });
      const crust = plMat(0x40281f, plRamps().G2);
      const core = new THREE.MeshBasicMaterial({ color: 0xffb066, toneMapped: false });
      parts.body = add(new THREE.SphereGeometry(0.46, 14, 12), skin, -0.10, 0.82, 0, 1.0, 1.12, 0.95);
      add(new THREE.SphereGeometry(0.40, 14, 12), skin, 0.14, 0.78, 0.02, 0.94, 1.04, 0.90);
      add(new THREE.SphereGeometry(0.20, 12, 10), core, 0.02, 0.80, 0.10);                   // exposed core
      add(new THREE.SphereGeometry(0.24, 12, 10), skin, -0.06, 1.24, 0.06);                  // head lump
      [-1, 1].forEach(sd => {
        add(new THREE.SphereGeometry(0.065, 8, 6), glow, sd * 0.10, 1.26, 0.24);
        add(new THREE.BoxGeometry(0.16, 0.30, 0.18), crust, sd * 0.44, 0.86, 0.10).rotation.z = -sd * 0.4;
        const leg = add(new THREE.CylinderGeometry(0.09, 0.07, 0.44, 6), crust, sd * 0.22, 0.24, 0);
        legs.push(leg);
        for (let i = 0; i < 3; i++) {
          add(new THREE.ConeGeometry(0.06, 0.30, 4), crust, sd * (0.20 + i * 0.10), 1.16 - i * 0.22, -0.28).rotation.x = -0.6;
        }
      });
      g.userData.height = 1.5;
    } else { // crab
      parts.body = add(new THREE.SphereGeometry(0.52, 14, 10), bodyMat, 0, 0.52, 0, 1.3, 0.65, 1);
      [-1, 1].forEach(sd => {
        const claw = add(new THREE.SphereGeometry(0.22, 10, 8), bodyMat, sd * 0.62, 0.5, 0.1);
        legs.push(claw);
        add(new THREE.ConeGeometry(0.14, 0.4, 6), dark, sd * 0.78, 0.72, 0.16, 1, 1, 1);
        for (let i = -1; i <= 1; i++) legs.push(add(new THREE.CylinderGeometry(0.04, 0.03, 0.4, 5), dark, sd * 0.5, 0.2, i * 0.3));
      });
      add(new THREE.SphereGeometry(0.07, 8, 6), glow, -0.2, 0.7, 0.45);
      add(new THREE.SphereGeometry(0.07, 8, 6), glow, 0.2, 0.7, 0.45);
      g.userData.height = 0.95;
    }
    g.userData.parts = parts;
    g.scale.setScalar(e.scale || 1);
    return g;
  }

  /* ---------- spawn enemies around fields & roads ---------- */
  function spawnEnemies() {
    enemies.forEach(en => { if (en.group.parent) scene.remove(en.group); });
    enemies.length = 0;
    bossEnemies.length = 0;
    bossEnemy = null;
    if (!combatEnabled || typeof ENEMY_TYPES === 'undefined') return;
    const zones = Object.keys(ZONES);
    /* 50 is the confirmed density; the old hard 34 clamp silently capped it. */
    const N = Math.min(COMBAT_RULES.enemyCap, 50);
    /* Enemies are placed as WAR BANDS, not as a uniform scatter. A lone boar
       spread over a 70 m ring is not a fight: the player walks for a minute and
       finds nothing, then dies to three of them at once. Bands of 3-6 put a
       readable pack every short walk out of town, and the band's distance from
       town decides its weight class, so the gradient survives. */
    let placed = 0, guard = 0;
    while (placed < N && guard++ < 400) {
      const zone = zones[placed % zones.length];
      const Z = ZONES[zone];
      const ang = Math.random() * Math.PI * 2;
      /* Bands live 18-52 m from a zone centre: close enough to find on foot,
         far enough that town itself stays safe. */
      const rad = 18 + Math.random() * 34;
      const bx = Math.max(-185, Math.min(185, Z.cx + Math.cos(ang) * rad));
      const bz = Math.max(-185, Math.min(185, Z.cz + Math.sin(ang) * rad));
      if (townDistance(bx, bz) < 12) continue;
      /* far bands field the heavy breeds; near bands field the light ones. */
      const far = rad > 34;
      const packSize = far ? 3 + Math.floor(Math.random() * 3) : 4 + Math.floor(Math.random() * 3);
      /* One band shares a weight class, so a player learns to read a pack and
         respond with the right kit rather than poking a random soup. */
      const roll = Math.random();
      let band = [];
      if (far) {
        if (roll < 0.30) band = ['golem', 'crab'];
        else if (roll < 0.58) band = ['sentinel', 'wisp'];
        else if (roll < 0.80) band = ['stalker', 'husk'];
        else band = ['crab', 'husk'];
      } else {
        if (roll < 0.34) band = ['boar', 'stalker'];
        else if (roll < 0.64) band = ['slime', 'husk'];
        else if (roll < 0.86) band = ['wisp', 'slime'];
        else band = ['boar', 'slime'];
      }
      for (let k = 0; k < packSize && placed < N; k++) {
        const type = ENEMY_TYPES.find(t => t.id === band[k % band.length]) || ENEMY_TYPES[0];
        /* Pack members stand in a loose arc around the band anchor so they
           arrive together instead of single file. */
        const a2 = ang + (k / packSize) * Math.PI * 2 + Math.random() * 0.5;
        const r2 = 1.4 + Math.random() * 3.4;
        const x = Math.max(-185, Math.min(185, bx + Math.cos(a2) * r2));
        const z = Math.max(-185, Math.min(185, bz + Math.sin(a2) * r2));
        if (townDistance(x, z) < 10) continue;
        const group = buildEnemy(type.id);
        group.position.set(x, heightAt(x, z), z);
        scene.add(group);
        enemies.push({
          id: 'e' + placed, type: type, group: group,
          hp: type.hp, maxHp: type.hp, alive: true,
          respawn: 0, hitFlash: 0, bob: Math.random() * 6.28,
          /* Collision footprint scales with the model so a sentinel blocks a
             wider path than a slime and melee range feels honest. */
          bodyRadius: 0.52 * (type.scale || 1),
          bodyScale: type.scale || 1,
          homeX: x, homeZ: z, state: 'idle',
          /* Staggered opening cooldown: a whole band must not swing on the same
             frame, or the player eats six hits before they can read one. */
          atkCd: 0.4 + Math.random() * 1.1
        });
        placed++;
      }
    }
    /* Six guardians, two per bond family, all far from the academy and none
       gating the chemistry path. The Rift Tyrant still only manifests once the
       nine main stops are done (game.js spawns it), so the endgame beat is
       unchanged — the other five are optional field bosses. */
    spawnBoss('golem');
    spawnBoss('hydra');
    spawnBoss('warden');
    spawnBoss('chimera');
    spawnBoss('colossus');
  }

  /* ---------- 60-second bond trial ---------- */
  function trialLabelSprite(text, color) {
    const cv = document.createElement('canvas');
    cv.width = 320; cv.height = 76;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.font = '800 27px "Segoe UI", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(3,10,12,.92)';
    ctx.strokeText(text, cv.width / 2, cv.height / 2);
    ctx.fillStyle = '#' + Number(color).toString(16).padStart(6, '0');
    ctx.fillText(text, cv.width / 2, cv.height / 2);
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
    const sp = new THREE.Sprite(mat);
    sp.position.y = 2.95;
    sp.scale.set(1.65, 0.39, 1);   /* Phase 2: smaller label so it does not cover the upgraded model */
    return sp;
  }

  function makeTrialMote(def, index) {
    const g = new THREE.Group();
    const baseY = heightAt(def.x, def.z);
    g.position.set(def.x, baseY, def.z);
    const coreMat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 1, depthWrite: false, toneMapped: false });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), coreMat);
    core.position.y = 1.55;
    g.add(core);
    const ringMat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.035, 8, 28), ringMat);
    ring.position.y = 1.55;
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    const glowMat = new THREE.SpriteMaterial({ map: fxGlow || (fxGlow = softDot(64)), color: def.color, transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false });
    const glow = new THREE.Sprite(glowMat);
    glow.position.y = 1.55;
    glow.scale.setScalar(2.35);
    g.add(glow);
    const floorMat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.52, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const floor = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.02, 32), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.055;
    g.add(floor);
    const beamMat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.13, 2.6, 8, 1, true), beamMat);
    beam.position.y = 1.3;
    g.add(beam);
    const label = trialLabelSprite(def.family === 'ionic' ? 'IONIC' : def.family === 'covalent' ? 'COVALENT' : 'METALLIC', def.color);
    g.add(label);
    scene.add(g);
    return { group: g, def, index, alive: true, core, ring, glow, floor, beam, label, phase: index * 2.1 };
  }

  function startBondTrial(cfg) {
    stopBondTrial();
    const c = cfg || {};
    const cx = Number.isFinite(c.x) ? c.x : player.position.x;
    const cz = Number.isFinite(c.z) ? c.z : player.position.z - 5;
    const specs = [
      { family: 'ionic', model: 'slime', color: 0x3fd8ff, name: 'Ionic Shardling', x: cx - 3.35, z: cz - 3.8 },
      { family: 'covalent', model: 'boar', color: 0x5fd0a8, name: 'Covalent Binder', x: cx + 3.35, z: cz - 3.8 },
      { family: 'metallic', model: 'crab', color: 0xffc85f, name: 'Metallic Warden', x: cx, z: cz - 6.0 }
    ];
    enemies.forEach(en => { if (!en.trial) { en._trialHidden = true; en.group.visible = false; } });
    const trialEnemies = specs.map(function (spec, index) {
      const baseType = ENEMY_TYPES.find(t => t.id === spec.model) || ENEMY_TYPES[0];
      const type = Object.assign({}, baseType, { name: spec.name, score: 5, gold: 3 });
      const group = buildEnemy(spec.model);
      group.position.set(spec.x, heightAt(spec.x, spec.z), spec.z);
      group.scale.setScalar(type.scale);
      const label = trialLabelSprite(spec.family.toUpperCase(), spec.color);
      label.position.y = 2.0; group.add(label);
      const ringMat = new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.08, 32), ringMat);
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.055; group.add(ring);
      scene.add(group);
      const en = { id: 'trial-' + spec.family, trial: true, trialFamily: spec.family, trialColor: spec.color, type: type, group: group, hp: 20, maxHp: 20, alive: true, respawn: 0, hitFlash: 0, bob: Math.random() * 6.28, homeX: spec.x, homeZ: spec.z, state: 'idle', atkCd: 1.1 + index * 0.35, telegraph: 0, bindTimer: 0, trialCounted: false, trialRing: ring, trialLabel: label };
      enemies.push(en); return en;
    });
    bondTrial = { enemies: trialEnemies, kills: 0, collected: 0, total: trialEnemies.length, complete: false, started: performance.now(), triggerRadius: trialTriggerRadius };
    setCombatEnabled(true);
    return { total: trialEnemies.length, triggerRadius: trialTriggerRadius };
  }
  function clearTrialGroup(g) { if (!g) return; scene.remove(g); g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
  function stopBondTrial() {
    if (bondTrial) bondTrial.enemies.forEach(en => { const i = enemies.indexOf(en); if (i >= 0) enemies.splice(i, 1); clearTrialGroup(en.group); });
    enemies.forEach(en => { if (en._trialHidden) { en._trialHidden = false; en.group.visible = combatEnabled && en.alive; } });
    bondTrial = null;
  }
  function setBondTrialHooks(h) { bondTrialHooks = h || null; }
  function getBondTrialState() { if (!bondTrial) return { active: false, kills: 0, collected: 0, total: 0, complete: false }; return { active: true, kills: bondTrial.kills, collected: bondTrial.kills, total: bondTrial.total, complete: bondTrial.complete, elapsed: (performance.now() - bondTrial.started) / 1000 }; }
  function updateBondTrial(dt, totalTime) {
    if (!bondTrial) return;
    bondTrial.enemies.forEach((en, index) => {
      if (!en.alive) { if (!en.trialCounted) { en.trialCounted = true; bondTrial.kills++; bondTrial.collected = bondTrial.kills; if (bondTrialHooks && bondTrialHooks.onKill) bondTrialHooks.onKill(en, bondTrial.kills, bondTrial.total); } if (en.group && en.group.visible && en.dying <= 0) en.group.visible = false; return; }
      if (en.trialLabel) { const dx = player.position.x - en.group.position.x, dz = player.position.z - en.group.position.z; const near = dx * dx + dz * dz <= bondTrial.triggerRadius * bondTrial.triggerRadius; en.trialLabel.material.opacity = near ? 1 : 0.72; en.trialLabel.position.y = 2.95 + Math.sin(totalTime * 2.2 + index) * 0.06; }
      if (en.trialRing) { en.trialRing.material.opacity = en.bindTimer > 0 ? 0.9 : 0.32 + Math.sin(totalTime * 2.8 + index) * 0.1; en.trialRing.scale.setScalar(en.bindTimer > 0 ? 1.12 : 1); }
    });
    if (!bondTrial.complete && bondTrial.kills >= bondTrial.total) { bondTrial.complete = true; if (bondTrialHooks && bondTrialHooks.onComplete) bondTrialHooks.onComplete({ elapsed: (performance.now() - bondTrial.started) / 1000 }); }
  }

  /* ---------- transient effects ---------- */
  function addFxRing(x, y, z, color, maxR, dur) {
    const mat = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.34, 24), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.08, z);
    scene.add(mesh);
    fx.push({ mesh: mesh, t: 0, dur: dur || 0.4, maxR: maxR || 2, kind: 'ring' });
  }
  function addFxBolt(x1, y1, z1, x2, y2, z2, color) {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x1, y1 + 1.0, z1), new THREE.Vector3((x1 + x2) / 2, Math.max(y1, y2) + 1.45, (z1 + z2) / 2), new THREE.Vector3(x2, y2 + 1.0, z2)]);
    const mat = new THREE.LineBasicMaterial({ color: color, transparent: true, opacity: 0.95, depthWrite: false });
    const line = new THREE.Line(geo, mat); scene.add(line); fx.push({ mesh: line, t: 0, dur: 0.28, kind: 'bolt' });
  }
  function addBladeRibbon(attack) {
    if (!weaponGroup) return;
    const tipY = weaponGroup.userData.tipY;
    const inner = weaponGroup.localToWorld(new THREE.Vector3(0, tipY * 0.3, 0));
    const outer = weaponGroup.localToWorld(new THREE.Vector3(0, tipY, 0));
    const previous = attack.blade;
    attack.blade = { inner, outer };
    if (!previous || previous.outer.distanceToSquared(outer) > 4) return;
    const geometry = new THREE.BufferGeometry().setFromPoints([previous.inner, previous.outer, outer, inner]);
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const material = new THREE.MeshBasicMaterial({
      color: attack.weapon.glow, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false
    });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    fx.push({ mesh, t: 0, dur: 0.13, kind: 'ribbon' });
  }
  function addFxSpark(x, y, z, color) {
    const mat = new THREE.SpriteMaterial({ map: fxGlow || (fxGlow = softDot(64)), color, transparent: true, opacity: 0.9, depthWrite: false });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y + 1.1, z); sp.scale.setScalar(0.9);
    scene.add(sp);
    fx.push({ mesh: sp, t: 0, dur: 0.23, kind: 'spark' });
  }
  /* ---------- slash FX ----------
     A crescent of energy that sweeps out in front of the player on every swing.
     It is drawn in the plane facing the camera (the plane a flat floor ring can
     never fill) and layered three times: a wide tinted smear that survives bright
     sand, a saturated body, and a white-hot core. This fires even on a whiff, so
     "did my attack come out?" is always answered. */
  let _slashTex = null;
  function slashTexture() {
    if (_slashTex) return _slashTex;
    const c = document.createElement('canvas');
    c.width = 128; c.height = 32;
    const g = c.getContext('2d');
    const img = g.createImageData(128, 32);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 128; x++) {
        const u = x / 127, v = y / 31;
        const across = Math.sin(Math.PI * v);
        const along = Math.sin(Math.PI * u);
        const a = Math.pow(across, 0.65) * Math.pow(along, 0.45);
        const i4 = (y * 128 + x) * 4;
        img.data[i4] = img.data[i4 + 1] = img.data[i4 + 2] = 255;
        img.data[i4 + 3] = Math.round(a * 255);
      }
    }
    g.putImageData(img, 0, 0);
    _slashTex = new THREE.CanvasTexture(c);
    _slashTex.needsUpdate = true;
    return _slashTex;
  }

  /* one curved band: inner and outer edge sweep together, tapered at both tips */
  function makeSlashBandGeometry(radius, width, sweep, segs) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const a = -sweep * 0.5 + sweep * t;
      const w = Math.max(0.02, width * Math.pow(Math.sin(Math.PI * t), 0.55));
      const rIn = radius - w * 0.5, rOut = radius + w * 0.5;
      const cx = Math.cos(a), cy = Math.sin(a);
      pos.push(cx * rIn, cy * rIn, 0, cx * rOut, cy * rOut, 0);
      uv.push(t, 0, t, 1);
      if (i < segs) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return geo;
  }

  function addSlashLayer(x, y, z, yaw, radius, width, sweep, color, o) {
    const opt = o || {};
    const geo = makeSlashBandGeometry(radius, width, sweep, 26);
    const mat = new THREE.MeshBasicMaterial({
      map: slashTexture(), color: color, transparent: true,
      opacity: opt.opacity == null ? 0.9 : opt.opacity,
      blending: opt.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide, depthWrite: false, depthTest: false, toneMapped: false
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.y = yaw + Math.PI;             /* plane faces the camera */
    mesh.rotation.z = opt.rot0 == null ? 0.95 : opt.rot0;
    const fwd = opt.forward == null ? radius * 0.4 : opt.forward;
    mesh.position.set(x + Math.sin(yaw) * fwd, y + (opt.height == null ? 1.22 : opt.height), z + Math.cos(yaw) * fwd);
    mesh.renderOrder = opt.renderOrder == null ? 12 : opt.renderOrder;
    scene.add(mesh);
    fx.push({
      mesh: mesh, t: 0, dur: (opt.dur || 0.3), kind: 'slash',
      rot0: opt.rot0 == null ? 0.95 : opt.rot0,
      spin: opt.spin == null ? 1.9 : opt.spin,
      scale0: opt.scale0 == null ? 0.7 : opt.scale0,
      scale1: opt.scale1 == null ? 1.2 : opt.scale1,
      baseOpacity: mat.opacity
    });
  }

  function addSwingArc(x, y, z, yaw, radius, color, dur) {
    const d = dur || 0.28;
    const base = new THREE.Color(color);
    const bright = base.clone().lerp(new THREE.Color(0xffffff), 0.5);
    /* wide soft smear — the layer that guarantees the swing is visible */
    addSlashLayer(x, y, z, yaw, radius, radius * 0.55, 2.3, base, {
      opacity: 0.34, forward: radius * 0.42, rot0: 1.0, spin: 2.0,
      scale0: 0.66, scale1: 1.22, dur: d, renderOrder: 11
    });
    /* saturated body */
    addSlashLayer(x, y, z, yaw, radius * 0.95, radius * 0.24, 2.15, bright, {
      opacity: 0.95, forward: radius * 0.42, rot0: 1.0, spin: 2.0,
      scale0: 0.7, scale1: 1.2, dur: d * 0.95, renderOrder: 12
    });
    /* white-hot edge */
    addSlashLayer(x, y, z, yaw, radius * 0.92, radius * 0.085, 2.05, 0xffffff, {
      opacity: 1.0, additive: true, forward: radius * 0.42, rot0: 1.0, spin: 2.0,
      scale0: 0.7, scale1: 1.2, dur: d * 0.8, renderOrder: 13
    });
    /* sparks flung off the arc so the swing has weight */
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.SpriteMaterial({
        map: fxGlow || (fxGlow = softDot(64)), color: bright, transparent: true,
        opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const sp = new THREE.Sprite(mat);
      const side = (i - 1) * 0.55;
      sp.position.set(
        x + Math.sin(yaw) * (radius * 0.7) + Math.cos(yaw) * side,
        y + 1.3 + Math.random() * 0.5,
        z + Math.cos(yaw) * (radius * 0.7) - Math.sin(yaw) * side
      );
      sp.scale.setScalar(0.3 + Math.random() * 0.25);
      scene.add(sp);
      fx.push({
        mesh: sp, t: 0, dur: 0.26 + Math.random() * 0.12, kind: 'trail',
        vx: Math.sin(yaw) * 2.2 + (Math.random() - 0.5), vy: 0.8 + Math.random() * 0.6,
        vz: Math.cos(yaw) * 2.2 + (Math.random() - 0.5)
      });
    }
  }
  /* A hit that is actually readable: a bright flash, a ring, and a spray of
     shards flying outward. `power` 1 = light hit · 2 = heavy · 3 = skill. */
  function addHitImpact(x, y, z, color, power) {
    const p = power || 1;
    const flashMat = new THREE.SpriteMaterial({
      map: fxGlow || (fxGlow = softDot(64)), color, transparent: true,
      opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const flash = new THREE.Sprite(flashMat);
    flash.position.set(x, y + 1.15, z);
    flash.scale.setScalar(1.5 + p * 0.7);
    scene.add(flash);
    fx.push({ mesh: flash, t: 0, dur: 0.20, kind: 'impact', grow: 2.6 + p * 1.1 });
    addFxRing(x, y, z, color, 1.5 + p * 1.0, 0.26 + p * 0.05);
    const shards = 4 + p * 2;
    for (let i = 0; i < shards; i++) {
      const a = Math.random() * Math.PI * 2, up = 0.5 + Math.random() * 1.1;
      const spMat = new THREE.SpriteMaterial({
        map: fxGlow || (fxGlow = softDot(64)), color, transparent: true,
        opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const sp = new THREE.Sprite(spMat);
      sp.position.set(x + (Math.random() - 0.5) * 0.4, y + 0.9 + Math.random() * 0.6, z + (Math.random() - 0.5) * 0.4);
      sp.scale.setScalar(0.26 + Math.random() * 0.2);
      scene.add(sp);
      fx.push({
        mesh: sp, t: 0, dur: 0.34 + Math.random() * 0.16, kind: 'trail',
        vx: Math.cos(a) * (1.4 + p * 0.6), vy: up * (1.1 + p * 0.4), vz: Math.sin(a) * (1.4 + p * 0.6)
      });
    }
  }
  function updateElementTrail(dt) {
    trailClock += dt;
    if (trailClock < 0.052 || !player) return;
    if (velocity.lengthSq() < 0.35) return;
    trailClock = 0;
    const zone = liveZoneKey(player.position.x, player.position.z);
    const color = ZONE_TRAIL[zone] || ZONE_TRAIL.A;
    const mat = new THREE.SpriteMaterial({ map: fxGlow || (fxGlow = softDot(64)), color, transparent: true, opacity: 0.52, depthWrite: false });
    const sp = new THREE.Sprite(mat);
    sp.position.set(
      player.position.x + (Math.random() - 0.5) * 0.52,
      player.position.y + 0.28 + Math.random() * 0.48,
      player.position.z + (Math.random() - 0.5) * 0.52
    );
    sp.scale.setScalar(0.24 + Math.random() * 0.16);
    scene.add(sp);
    fx.push({ mesh: sp, t: 0, dur: 0.72 + Math.random() * 0.2, kind: 'trail',
      vx: (Math.random() - 0.5) * 0.22, vy: 0.22 + Math.random() * 0.2, vz: (Math.random() - 0.5) * 0.22 });
  }
  function addFxDust(x, y, z) {    const mat = new THREE.SpriteMaterial({ map: fxGlow || (fxGlow = softDot(64)), color: 0xcfc8b8, transparent: true, opacity: 0.5, depthWrite: false });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x + (Math.random() - 0.5) * 0.5, y + 0.15, z + (Math.random() - 0.5) * 0.5);
    sp.scale.setScalar(0.55);
    scene.add(sp);
    fx.push({ mesh: sp, t: 0, dur: 0.7, kind: 'dust' });
  }
  function removeFx(index) {
    const { mesh } = fx[index];
    scene.remove(mesh);
    if (mesh.isMesh) mesh.geometry.dispose();
    mesh.material.dispose();
    fx.splice(index, 1);
  }
  function updateFx(dt) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i]; f.t += dt;
      const k = f.t / f.dur;
      if (k >= 1) { removeFx(i); continue; }
      if (f.t < 0) continue;
      if (f.kind === 'ring') {
        const s = 1 + k * f.maxR; f.mesh.scale.setScalar(s);
        f.mesh.material.opacity = 0.9 * (1 - k);
      } else if (f.kind === 'ribbon') {
        f.mesh.material.opacity = 0.65 * (1 - k);
      } else if (f.kind === 'spark') {
        f.mesh.position.y += dt * 1.2; f.mesh.material.opacity = 1 - k;
        f.mesh.scale.setScalar(0.55 + k * 0.4);
      } else if (f.kind === 'impact') {
        /* hit flash: punches out then fades fast */
        f.mesh.scale.setScalar((1.5 + (f.grow || 3)) * (0.35 + k * 0.85));
        f.mesh.material.opacity = 0.95 * (1 - k) * (1 - k);
      } else if (f.kind === 'slash') {
        /* sweep the crescent down through the swing, fading as it goes */
        const e = 1 - Math.pow(1 - k, 2.2);
        f.mesh.rotation.z = f.rot0 - e * f.spin;
        const sc = f.scale0 + (f.scale1 - f.scale0) * e;
        f.mesh.scale.set(sc, sc, 1);
        const fadeIn = Math.min(1, k * 8);
        f.mesh.material.opacity = (f.baseOpacity || 0.9) * fadeIn * Math.pow(1 - k, 1.6);
      } else if (f.kind === 'arc') {
        /* legacy crescent (kept for any older call site) */
        const sc = 0.80 + k * 0.45;
        f.mesh.scale.set(sc, sc, sc);
        f.mesh.rotation.z = -0.75 + k * (f.sweep || 1.5);
        f.mesh.material.opacity = 0.95 * (1 - k) * (1 - k * 0.4);
      } else if (f.kind === 'spike') {
        /* stone spike: shoots up out of the ground, then sinks back in */
        const rise = k < 0.28 ? k / 0.28 : 1 - Math.max(0, (k - 0.55) / 0.45) * 0.9;
        f.mesh.scale.set(1, Math.max(0.06, rise), 1);
        f.mesh.position.y += dt * 0.55 * (k < 0.3 ? 1 : 0);
        if (f.mesh.material.transparent !== true) { f.mesh.material.transparent = true; }
        f.mesh.material.opacity = k < 0.75 ? 1 : Math.max(0, 1 - (k - 0.75) / 0.25);
      } else if (f.kind === 'flame') {
        /* ember column: balloons outward and dissolves upward */
        const sc = 1 + k * (f.grow || 0.5);
        f.mesh.scale.set(sc, 1 + k * 0.5, sc);
        f.mesh.position.y += dt * 1.1;
        f.mesh.material.opacity = 0.55 * (1 - k) * (1 - k);
      } else if (f.kind === 'spiral') {        /* shade vortex: motes spiral inward and dissolve into the caster */
        f.angle += dt * (f.spin || 6);
        f.radius = Math.max(0.25, f.radius - dt * 3.4);
        f.mesh.position.x = f.cx + Math.cos(f.angle) * f.radius;
        f.mesh.position.z = f.cz + Math.sin(f.angle) * f.radius;
        f.mesh.position.y = f.mesh.position.y * 0.985 + 0.35 * dt;
        f.mesh.material.opacity = 0.85 * (1 - k);
      } else if (f.kind === 'pillar') {
        /* character-swap light column: flares wide then collapses upward */
        const sc = 1 + k * 0.85;
        f.mesh.scale.set(sc, 1 + k * 0.4, sc);
        f.mesh.material.opacity = (f.baseOpacity || 0.55) * (1 - k) * (1 - k);
        f.mesh.position.y += dt * 1.6;
      } else if (f.kind === 'dust') {
        f.mesh.position.y += dt * 0.5;
        f.mesh.scale.setScalar(0.55 + k * 0.9);
        f.mesh.material.opacity = 0.5 * (1 - k);
      } else if (f.kind === 'trail') {
        f.mesh.position.x += (f.vx || 0) * dt;
        f.mesh.position.y += (f.vy || 0) * dt;
        f.mesh.position.z += (f.vz || 0) * dt;
        f.mesh.material.opacity = 0.52 * (1 - k);
        f.mesh.scale.setScalar((0.28 + k * 0.24) * (1 - k * 0.2));
      } else if (f.kind === 'bolt') { f.mesh.material.opacity = 0.95 * (1 - k); }
    }
  }

  function triggerShake(amp, dur) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    shakeAmp = Math.max(shakeAmp, amp);
    shakeT = Math.max(shakeT, dur || 0.25);
  }

  /* ---------- dash with i-frames ---------- */
  function dashPlayer() {
    /* Refused while the dodge is still moving and while the cooldown is
       running, so a press can never be a no-op the player cannot explain. */
    if (!combatEnabled || dashT > 0 || dashCd > 0) return false;
    let dx = velocity.x, dz = velocity.z; const len = Math.hypot(dx, dz);
    if (len > 0.1) { dx /= len; dz /= len; } else { dx = Math.sin(player.rotation.y); dz = Math.cos(player.rotation.y); }
    dashDX = dx; dashDZ = dz; dashT = 0.24; dashIFrames = 0.5; dashCd = DASH_CD;
    /* A ring low to the ground and a short upward flare: the one piece of
       feedback that says "that was the dodge" rather than "I moved". */
    addFxDust(player.position.x, player.position.y, player.position.z);
    addFxRing(player.position.x, player.position.y, player.position.z, 0x9ff5d0, 1.6, 0.28);
    addFxRing(player.position.x, player.position.y + 0.5, player.position.z, 0xd8fff0, 1.0, 0.4);
    if (window.SFX && SFX.jump) SFX.jump(); return true;
  }
  /* Read by the HUD every frame: seconds of cooldown left, the fraction the
     bar should show, and whether the press would be refused right now. */
  function dashState() {
    return {
      left: Math.max(0, dashCd),
      max: DASH_CD,
      ready: combatEnabled && dashCd <= 0 && dashT <= 0,
      iframes: Math.max(0, dashIFrames)
    };
  }

  /* ---------- character-specific skill engine (local preview) ----------
     The caller supplies a SKILL_KITS entry, so an effect is never inferred
     from a shared element. Damage and visuals share one target-resolution
     pass; R cannot do anything until game.js opens its 100-energy gate. */
  function skillTargets(reach, frontal) {
    const px = player.position.x, pz = player.position.z;
    const fx0 = Math.sin(player.rotation.y), fz0 = Math.cos(player.rotation.y);
    return enemies.filter(en => {
      if (!en.alive) return false;
      const dx = en.group.position.x - px, dz = en.group.position.z - pz;
      const d = Math.hypot(dx, dz);
      return d <= reach && (!frontal || d < 1 || (dx * fx0 + dz * fz0) / d > 0.1);
    });
  }

  function strikeEnemy(en, amount, kind, color, knock) {
    if (!en || !en.alive) return false;
    en.hp -= Math.max(1, Math.round(amount));
    en.hitFlash = Math.max(en.hitFlash || 0, 0.28);
    const dx = en.group.position.x - player.position.x, dz = en.group.position.z - player.position.z;
    const len = Math.hypot(dx, dz) || 1, k = en.boss ? Math.min(0.55, knock || 0) : (knock || 0);
    en.group.position.x += dx / len * k; en.group.position.z += dz / len * k;
    addHitImpact(en.group.position.x, en.group.position.y, en.group.position.z, color, kind === 'ult' ? 3 : 2);
    if (combatHooks.onDamage) combatHooks.onDamage(en, amount, kind);
    if (combatHooks.onHit) combatHooks.onHit(en, amount, 0, true, kind);
    if (en.hp <= 0) {
      en.alive = false; en.respawn = COMBAT_RULES.respawnDelay; en.dying = 0.45;
      addFxRing(en.group.position.x, en.group.position.y, en.group.position.z, color, 3.2, 0.65);
      if (combatHooks.onKill) combatHooks.onKill(en);
    }
    return true;
  }

  function addLightningPath(x1, z1, x2, z2, color, height) {
    const y1 = heightAt(x1, z1), y2 = heightAt(x2, z2);
    const points = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, mid = Math.sin(t * Math.PI);
      points.push(new THREE.Vector3(x1 + (x2 - x1) * t + (i && i < 8 ? (Math.random() - .5) * .45 : 0),
        y1 + (y2 - y1) * t + (height || 1.5) * mid + .25,
        z1 + (z2 - z1) * t + (i && i < 8 ? (Math.random() - .5) * .45 : 0)));
    }
    const curve = new THREE.CatmullRomCurve3(points);
    [0.14, 0.045].forEach((radius, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: i ? 0xffffff : color, transparent:true, opacity:i ? .98 : .4,
        blending:THREE.AdditiveBlending, depthWrite:false, toneMapped:false });
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, radius, 5, false), mat);
      scene.add(mesh); fx.push({ mesh, t:0, dur:.48, kind:'bolt' });
    });
  }

  function addSkillPillar(x, z, color, height, radius, delay) {
    const y = heightAt(x, z), h = height || 4;
    const geo = new THREE.CylinderGeometry((radius || .55) * .45, radius || .55, h, 9, 1, true);
    const mat = new THREE.MeshBasicMaterial({ color, map:burstFadeTexture(), transparent:true, opacity:.42,
      blending:THREE.AdditiveBlending, side:THREE.DoubleSide, depthWrite:false, toneMapped:false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + h * .5, z); scene.add(mesh);
    fx.push({ mesh, t:-(delay || 0), dur:.72 + (delay || 0), kind:'pillar', baseOpacity:.42 });
    addFxRing(x, y, z, color, 3.8, .55);
  }

  function addSkillVisual(def, ultimate, targets) {
    const px = player.position.x, py = player.position.y, pz = player.position.z;
    const col = def.color, big = ultimate ? 1.65 : 1;
    const calm = def.fx === 'ward' || def.fx === 'sanctuary';
    addFxRing(px, py, pz, col, calm ? (ultimate ? 6.4 : 3.4) : (ultimate ? 9 : 4.2), ultimate ? .85 : .45);
    addFxRing(px, py + .04, pz, 0xffffff, calm ? (ultimate ? 3.4 : 1.8) : (ultimate ? 5.5 : 2.2), .34);
    const fxName = def.fx;
    if (fxName === 'fan' || fxName === 'cone') {
      for (let i = -2; i <= 2; i++) addSwingArc(px, py, pz, player.rotation.y + i * .18, (fxName === 'cone' ? 3.4 : 4.2) * big, col, .42);
      for (let i = 0; i < (ultimate ? 14 : 7); i++) {
        const a = i / (ultimate ? 14 : 7) * Math.PI * 2, x = px + Math.cos(a) * 3.3, z = pz + Math.sin(a) * 3.3;
        addSkillPillar(x, z, i % 2 ? 0xffc06a : col, 3.2, .55);
      }
    } else if (fxName === 'nova' || fxName === 'crucible') {
      for (let i = 0; i < 18; i++) {
        const a = i / 18 * Math.PI * 2, r = 2.5 + (i % 3) * 2.1;
        addSkillPillar(px + Math.cos(a) * r, pz + Math.sin(a) * r, i % 2 ? col : 0xffdf9a, 5.2, .8, (i % 3) * .07);
      }
      addFxRing(px, py, pz, 0xffc067, 13, 1.0);
    } else if (fxName === 'spikes' || fxName === 'fortress') {
      /* Stone shards, not traffic cones: each spike is a tapered 4-sided
         prism tipped at an angle, lit from the inside by a thin emissive core
         so the family colour reads against tan rock. Heights alternate so the
         ring looks shattered instead of moulded. */
      const n = ultimate ? 20 : 10;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + 0.2;
        const r = ultimate ? 2.6 + (i % 4) * 1.7 : 1.5 + (i % 3) * 0.9;
        const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
        const h = (ultimate ? 3.4 : 2.1) * (0.72 + ((i * 7) % 5) * 0.11);
        const lean = 0.16 + ((i * 3) % 4) * 0.06;
        const geo = new THREE.CylinderGeometry(0.02, ultimate ? 0.44 : 0.30, h, 4, 1);
        const shard = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
          color: 0x8c7a5e, roughness: .82, metalness: .08, flatShading: true,
          emissive: new THREE.Color(col).multiplyScalar(.22), transparent: true, opacity: .96 }));
        shard.position.set(x, heightAt(x, z) + h * .46, z);
        shard.rotation.set(Math.cos(a) * lean, a, Math.sin(a) * lean);
        scene.add(shard);
        fx.push({ mesh: shard, t: 0, dur: ultimate ? 1.05 : .72, kind: 'spike' });
        /* an inner glowing edge sells the "charged stone" read at a glance */
        const core = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.10, h * 0.9, 4, 1),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .55,
            blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        core.position.copy(shard.position); core.rotation.copy(shard.rotation);
        scene.add(core); fx.push({ mesh: core, t: 0, dur: ultimate ? 1.05 : .72, kind: 'spike' });
        addFxRing(x, heightAt(x, z) + .05, z, col, 1.5, .30);
      }
    } else if (fxName === 'orbit' || fxName === 'deluge') {
      const n = ultimate ? 16 : 7;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, r = ultimate ? 2.5 + (i % 4) * 1.8 : 1.7 + i * .3;
        const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
        addSkillPillar(x, z, i % 2 ? col : 0xb3f3ff, ultimate ? 7 : 3.8, ultimate ? .75 : .42);
      }
    } else if (fxName === 'cross' || fxName === 'vortex') {
      for (let i = 0; i < (ultimate ? 30 : 14); i++) {
        const a = i / (ultimate ? 30 : 14) * Math.PI * 2;
        const mat = new THREE.SpriteMaterial({ map:fxGlow || (fxGlow=softDot(64)), color:i % 3 ? col : 0xffb6fa,
          transparent:true, opacity:.85, depthWrite:false, blending:THREE.AdditiveBlending });
        const sp = new THREE.Sprite(mat); sp.position.set(px + Math.cos(a) * 5, py + 1, pz + Math.sin(a) * 5); sp.scale.setScalar(1.2);
        scene.add(sp); fx.push({ mesh:sp, t:0, dur:ultimate ? 1.05 : .65, kind:'spiral', cx:px, cz:pz, angle:a, radius:5, spin:8 });
      }
      addSwingArc(px, py, pz, player.rotation.y + .7, 4.6 * big, col, .65);
      addSwingArc(px, py, pz, player.rotation.y - .7, 4.6 * big, col, .65);
    } else if (fxName === 'ward' || fxName === 'sanctuary') {
      /* A dome, not a burst: the support field is a place the player stands
         inside. It has to read as a boundary around the party without washing
         the screen white, so the shell is drawn normally (not additively), its
         opacity stays low, and the pillars are short outline columns instead of
         tall additive beams that used to fill the whole lens. */
      const R = ultimate ? 7.2 : 4.2;
      const shell = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshBasicMaterial({ color:col, transparent:true, opacity:ultimate ? .085 : .055,
          depthWrite:false, side:THREE.BackSide }));
      shell.position.set(px, py + .02, pz); scene.add(shell);
      fx.push({ mesh:shell, t:0, dur:ultimate ? 1.6 : .95, kind:'dome' });
      addFxRing(px, py, pz, col, R * 1.05, ultimate ? 1.0 : .62);
      addFxRing(px, py + .03, pz, 0xeafffb, R * .62, ultimate ? .7 : .45);
      const runes = ultimate ? 10 : 6;
      for (let i = 0; i < runes; i++) {
        const a2 = i / runes * Math.PI * 2, r2 = R * .82;
        addSkillPillar(px + Math.cos(a2) * r2, pz + Math.sin(a2) * r2, i % 2 ? col : 0xeafffb, ultimate ? 2.2 : 1.4, .26);
      }
      targets.forEach(en => addFxRing(en.group.position.x, en.group.position.y, en.group.position.z, col, 1.7, .4));
    } else if (['volley','chain','storm','web'].indexOf(fxName) >= 0) {
      const list = targets.length ? targets : [{ group:{ position:{ x:px + Math.sin(player.rotation.y)*6, z:pz + Math.cos(player.rotation.y)*6 } } }];
      list.forEach((en, i) => {
        addLightningPath(px, pz, en.group.position.x, en.group.position.z, col, ultimate ? 5 : 2.5);
        if (ultimate) addSkillPillar(en.group.position.x, en.group.position.z, col, 8, .6);
      });
      if (fxName === 'web') for (let i = 1; i < list.length; i++) addLightningPath(list[i-1].group.position.x,list[i-1].group.position.z,list[i].group.position.x,list[i].group.position.z,col,2);
    }
  }

  function spawnSkillProjectile(def, offset, damage, ultimate) {
    const a = player.rotation.y + (offset || 0), col = def.color;
    const mat = new THREE.MeshBasicMaterial({ color:col, toneMapped:false });
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(ultimate ? .15 : .09, ultimate ? 1.0 : .65, 6), mat);
    mesh.rotation.x = Math.PI / 2; mesh.rotation.y = a;
    mesh.position.set(player.position.x, player.position.y + 1.5, player.position.z);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map:fxGlow || (fxGlow=softDot(64)), color:col, transparent:true, opacity:.75, blending:THREE.AdditiveBlending, depthWrite:false }));
    glow.scale.setScalar(ultimate ? 1.6 : .9); mesh.add(glow); scene.add(mesh);
    projectiles.push({ mesh, vx:Math.sin(a)*20, vz:Math.cos(a)*20, life:def.reach/20, damage, color:col, kind:ultimate?'ult':'skill' });
  }

  function performSkill(def, ultimate, power) {
    if (!def || attackAnim || !combatEnabled) return false;
    attackAnim = { t:0, duration:ultimate ? 1.05 : .58, style:'cast', weapon:{ glow:def.color, damage:12, anim:'cast' }, attackType:ultimate?'ult':'burst', impacted:false, power:power || 1 };
    const base = 16 * def.damage * (power || 1);
    const frontal = ['fan','cone','volley'].indexOf(def.fx) >= 0;
    const targets = skillTargets(def.reach, frontal);
    addSkillVisual(def, ultimate, targets);
    if (def.fx === 'volley') [-.16,0,.16].forEach(a => spawnSkillProjectile(def,a,base,ultimate));
    else {
      targets.forEach(en => {
        strikeEnemy(en, base, ultimate?'ult':'skill', def.color, def.knock || .25);
        if (def.slow) en.bindTimer = Math.max(en.bindTimer || 0, def.slow);
      });
      const chained = new Set(targets);
      let left = def.chain || 0;
      while (left-- > 0 && targets.length) {
        const source = targets[0];
        let next = null, best = 8.5;
        enemies.forEach(en => {
          if (!en.alive || chained.has(en)) return;
          const d = Math.hypot(en.group.position.x-source.group.position.x,en.group.position.z-source.group.position.z);
          if (d < best) { best=d;next=en; }
        });
        if (!next) break;
        chained.add(next); targets.push(next);
        addLightningPath(source.group.position.x,source.group.position.z,next.group.position.x,next.group.position.z,def.color,2.5);
        strikeEnemy(next,base*.65,ultimate?'ult':'chain',def.color,.1);
      }
      if (def.leech && targets.length && combatHooks.onLeech) combatHooks.onLeech(Math.round(base*def.leech*Math.min(3,targets.length)));
    }
    /* a support skill grants its ward even when nothing is in range */
    if (def.ward) { playerWardT = Math.max(playerWardT, def.ward); if (combatHooks.onWard) combatHooks.onWard(def.ward); }
    triggerShake(ultimate ? .38 : .14, ultimate ? .45 : .18);
    hitStopT = ultimate ? .12 : .055;
    return true;
  }

  function updateSkillProjectiles(dt) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i]; p.life -= dt;
      p.mesh.position.x += p.vx * dt; p.mesh.position.z += p.vz * dt;
      p.mesh.position.y = heightAt(p.mesh.position.x,p.mesh.position.z) + 1.25;
      let hit = null;
      for (let j=0;j<enemies.length;j++) {
        const en=enemies[j]; if (!en.alive) continue;
        if (Math.hypot(en.group.position.x-p.mesh.position.x,en.group.position.z-p.mesh.position.z) < .9 + (en.bodyScale || en.type.scale || 1)*.35) { hit=en;break; }
      }
      if (hit) strikeEnemy(hit,p.damage,p.kind,p.color,.15);
      if (hit || p.life <= 0) {
        if (hit) addFxRing(hit.group.position.x,hit.group.position.y,hit.group.position.z,p.color,2.3,.35);
        scene.remove(p.mesh); p.mesh.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material)o.material.dispose();}); projectiles.splice(i,1);
      }
    }
  }

  function performAttack(weapon, comboStep, attackMode, onImpact, power) {
    if (!combatEnabled || attackAnim) return false;
    const type = attackMode === true ? 'burst' : (typeof attackMode === 'string' ? attackMode : 'light');
    /* A ranged weapon never swings: every attack mode it has (light, heavy,
       finisher) fires arrows, which is what makes the bow read as a bow. */
    const ranged = weapon.anim === 'shoot';
    const style = type === 'burst' ? 'cast'
      : ranged ? 'shoot'
      : (type === 'heavy' || type === 'charged') ? 'heavy'
      : type === 'finisher' ? (weapon.anim === 'heavy' ? 'heavy' : 'slash')
      : weapon.anim;
    const duration = type === 'burst' ? 0.55
      : type === 'charged' ? 0.95
      : type === 'heavy' ? 0.82
      : type === 'finisher' ? weapon.rate * 1.18
      : weapon.rate;
    attackAnim = { t: 0, duration, style, weapon, comboStep, attackType: type, onImpact, impacted: false, blade: null, power: power == null ? 1 : power };
    return true;
  }
  /* Each element's burst looks different, so pressing K actually feels like
     casting a different spell depending on who you are playing. */
  let burstFadeTex = null;
  function burstFadeTexture() {
    if (burstFadeTex) return burstFadeTex;
    const cv = document.createElement('canvas');
    cv.width = 8; cv.height = 64;
    const g2 = cv.getContext('2d');
    /* fades out at BOTH ends: whichever way the texture ends up mapped, the
       column can never show a hard rim against the sky or the ground */
    const grd = g2.createLinearGradient(0, 0, 0, 64);
    grd.addColorStop(0.0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.16, 'rgba(255,255,255,0.5)');
    grd.addColorStop(0.46, 'rgba(255,255,255,1)');
    grd.addColorStop(0.74, 'rgba(255,255,255,0.34)');
    grd.addColorStop(1.0, 'rgba(255,255,255,0)');
    g2.fillStyle = grd;
    g2.fillRect(0, 0, 8, 64);
    burstFadeTex = new THREE.CanvasTexture(cv);
    burstFadeTex.wrapS = burstFadeTex.wrapT = THREE.ClampToEdgeWrapping;
    return burstFadeTex;
  }

  function addBurstSignature(C, EL, px, py, pz, w, power) {
    const key = C ? C.element : null;
    const col = EL ? EL.color : (w.glow || 0xff8a3c);
    /* charge scales the spectacle, but never below 0.4 so a half-charged cast
       still looks like a cast */
    const pw = Math.max(0.4, Math.min(1, power == null ? 1 : power));
    /* universal burst baseline: ground shockwave + bright column so every
       element reads as a big skill, not just a recoloured swing */
    addFxRing(px, py, pz, col, 2.6 + pw * 2.6, 0.55);
    addFxRing(px, py, pz, 0xffffff, 1.3 + pw * 1.5, 0.34);
    /* A vertical fade keeps the column readable as a rush of energy at the
       caster's feet instead of a solid slab that hides the character. */
    const colH = 3.6 + pw * 2.0;
    const colGeo = new THREE.ConeGeometry(0.86 + pw * 0.5, colH, 16, 5, true);
    /* Double-sided additive white was the single biggest screen blowout: the
       far wall of the cone got drawn on top of the near wall and stacked to
       pure white, hiding the caster. One face, lower opacity, same read. */
    const colMat = new THREE.MeshBasicMaterial({
      color: col, map: burstFadeTexture(), transparent: true, opacity: 0.17 + pw * 0.13,
      depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false
    });
    const beam = new THREE.Mesh(colGeo, colMat);
    beam.position.set(px, py + colH * 0.5, pz);
    beam.rotation.y = 0.3;
    beam.renderOrder = 10;
    scene.add(beam);
    fx.push({ mesh: beam, t: 0, dur: 0.42 + pw * 0.16, kind: 'pillar' });
    if (key === 'ember') {
      /* Ember: a flame column erupts at the caster, plus embers raining out.
         Sprites alone were too faint over bright sand — a solid flame cone and a
         bright core make the cast unmistakable. */
      const flameMat = new THREE.MeshBasicMaterial({
        color: 0xff6a1e, transparent: true, opacity: 0.38, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide
      });
      for (let i = 0; i < 3; i++) {
        const coneGeo = new THREE.ConeGeometry((0.95 - i * 0.22) * (0.75 + pw * 0.55), (2.6 + i * 1.1) * (0.65 + pw * 0.7), 9, 1, true);
        const cone = new THREE.Mesh(coneGeo, flameMat.clone());
        cone.position.set(px, py + 1.1 + i * 0.4, pz);
        cone.rotation.y = i * 0.7;
        cone.renderOrder = 11;
        scene.add(cone);
        fx.push({ mesh: cone, t: 0, dur: 0.55 + i * 0.08, kind: 'flame', grow: 0.55 });
      }
      const coreMat = new THREE.SpriteMaterial({
        map: fxGlow || (fxGlow = softDot(64)), color: 0xffd9a0, transparent: true,
        opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const core = new THREE.Sprite(coreMat);
      core.position.set(px, py + 1.35, pz);
      core.scale.setScalar(2.4 + pw * 1.6);
      scene.add(core);
      fx.push({ mesh: core, t: 0, dur: 0.34, kind: 'impact', grow: 3.4 });
      for (let i = 0; i < 5; i++) {
        const mat = new THREE.SpriteMaterial({
          map: fxGlow || (fxGlow = softDot(64)), color: i % 2 ? 0xffb066 : col,
          transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending
        });
        const sp = new THREE.Sprite(mat);
        const a = (i / 5) * Math.PI * 2;
        sp.position.set(px + Math.cos(a) * 0.9, py + 0.5, pz + Math.sin(a) * 0.9);
        sp.scale.setScalar(1.5);
        scene.add(sp);
        fx.push({ mesh: sp, t: 0, dur: 0.62, kind: 'trail', vx: Math.cos(a) * 0.5, vy: 3.4, vz: Math.sin(a) * 0.5 });
      }
      addFxRing(px, py, pz, 0xff8a3c, 3.4 + pw * 2.2, 0.5);
    } else if (key === 'tide') {
      /* Tide: three expanding water rings at different heights, plus a solid
         water disc so the cast is visible against pale sand. */
      for (let i = 0; i < 3; i++) addFxRing(px, py + i * 0.62, pz, i % 2 ? 0x6fe4ff : col, (3.0 + i * 1.6) * (0.7 + pw * 0.45), 0.6 + i * 0.14);
      const discGeo = new THREE.RingGeometry(0.55, 1.85, 44);
      const discMat = new THREE.MeshBasicMaterial({
        color: 0x1f8fc9, transparent: true, opacity: 0.55, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.NormalBlending, toneMapped: false
      });
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(px, py + 0.12, pz);
      scene.add(disc);
      /* ring-kind scaling multiplies by (1 + maxR), so keep maxR small: a big
         value turned the puddle into a plate covering half the field of view. */
      fx.push({ mesh: disc, t: 0, dur: 0.52, kind: 'ring', maxR: 0.85 });
    } else if (key === 'terra') {
      /* Terra: stone spikes punch up out of the ground around the player. */
      const spikeMat = plMat(0x8a7150, plRamps().G3, { rimStrength: 0.3 });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + Math.random() * 0.3;
        const r = 1.4 + Math.random() * 1.5;
        const sx = px + Math.cos(a) * r, sz = pz + Math.sin(a) * r;
        const hS = (2.1 + Math.random() * 1.3) * (0.85 + pw * 0.5);
        const geoS = new THREE.ConeGeometry((0.26 + Math.random() * 0.13) * (0.9 + pw * 0.4), hS, 5);
        /* clone so fading/disposal never touches the shared rock material */
        const ownMat = spikeMat.clone();
        ownMat.transparent = true;
        const meshS = new THREE.Mesh(geoS, ownMat);
        meshS.position.set(sx, heightAt(sx, sz) + hS * 0.42, sz);
        meshS.rotation.set((Math.random() - 0.5) * 0.3, Math.random() * Math.PI, (Math.random() - 0.5) * 0.3);
        meshS.castShadow = true;
        scene.add(meshS);
        fx.push({ mesh: meshS, t: 0, dur: 0.75, kind: 'spike' });
      }
      addFxRing(px, py, pz, col, 3.4, 0.42);
    } else if (key === 'volt') {
      /* Volt: forked lightning strikes down around the player.
         Drawn as tapered tubes, not Line primitives: WebGL ignores linewidth, so
         1px lines were invisible behind the grass at normal play distance. */
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const r = 1.2 + Math.random() * 2.0;
        const tx = px + Math.cos(a) * r, tz = pz + Math.sin(a) * r;
        const gy = heightAt(tx, tz);
        const pts = [];
        const segs = 6;
        for (let s = 0; s <= segs; s++) {
          const k = s / segs;
          const jitter = s === 0 || s === segs ? 0 : 0.55;
          pts.push(new THREE.Vector3(
            tx + (Math.random() - 0.5) * jitter,
            gy + 5.4 * (1 - k) + 0.06,
            tz + (Math.random() - 0.5) * jitter
          ));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tubeGeo = new THREE.TubeGeometry(curve, 14, 0.042 + Math.random() * 0.022, 5, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color: i % 2 ? 0xffffff : 0xfff2b0, transparent: true, opacity: 0.95,
          depthWrite: false, toneMapped: false
        });
        const bolt = new THREE.Mesh(tubeGeo, tubeMat);
        scene.add(bolt);
        fx.push({ mesh: bolt, t: 0, dur: 0.42, kind: 'bolt' });
        /* glow sheath so the strike reads as light, not as a grey stick */
        const glowGeo = new THREE.TubeGeometry(curve, 14, 0.105, 5, false);
        const glowMat = new THREE.MeshBasicMaterial({
          color: col, transparent: true, opacity: 0.22, depthWrite: false,
          blending: THREE.AdditiveBlending, toneMapped: false
        });
        const glowSheath = new THREE.Mesh(glowGeo, glowMat);
        scene.add(glowSheath);
        fx.push({ mesh: glowSheath, t: 0, dur: 0.42, kind: 'bolt' });
        addFxRing(tx, gy, tz, col, 1.5, 0.34);
        addFxRing(tx, gy, tz, 0xffffff, 0.9, 0.20);
      }
    } else if (key === 'shade') {
      /* Shade: a dark vortex spirals in and drains toward the player. */
      for (let i = 0; i < 10; i++) {
        const mat = new THREE.SpriteMaterial({
          map: fxGlow || (fxGlow = softDot(64)), color: i % 3 ? col : 0x2a1030,
          transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending
        });
        const sp = new THREE.Sprite(mat);
        const a = (i / 10) * Math.PI * 2;
        sp.position.set(px + Math.cos(a) * 2.6, py + 0.6 + Math.random() * 1.4, pz + Math.sin(a) * 2.6);
        sp.scale.setScalar(0.9);
        scene.add(sp);
        fx.push({
          mesh: sp, t: 0, dur: 0.6, kind: 'spiral',
          cx: px, cz: pz, angle: a, radius: 2.6, spin: 7
        });
      }
      addFxRing(px, py, pz, 0x2a1030, 3.6, 0.5);
    }
  }


  /* ---------- the bow fires arrows, not instant hits ----------
     Every other weapon resolves at the end of its swing, which is right for a
     blade. A bow should visibly travel, so the shot spawns an arrow and the
     damage lands where the arrow actually stops. */
  function spawnPlayerArrow(angle, damage, color, kind) {
    const g = new THREE.Group();
    const shaftMat = new THREE.MeshBasicMaterial({ color: color, toneMapped: false });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.86, 5), shaftMat);
    shaft.rotation.x = Math.PI / 2; g.add(shaft);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.26, 5), shaftMat);
    tip.rotation.x = Math.PI / 2; tip.position.z = 0.52; g.add(tip);
    [-1, 1].forEach(sd => {
      const vane = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.22), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, toneMapped: false }));
      vane.position.set(sd * 0.06, 0, -0.34); g.add(vane);
    });
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: fxGlow || (fxGlow = softDot(64)), color: color,
      transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false
    }));
    halo.scale.setScalar(1.05); g.add(halo);
    const px = player.position.x, pz = player.position.z;
    g.position.set(px + Math.sin(angle) * 0.7, player.position.y + 1.42, pz + Math.cos(angle) * 0.7);
    g.rotation.y = angle;
    scene.add(g);
    arrows.push({ mesh: g, vx: Math.sin(angle) * 34, vz: Math.cos(angle) * 34, life: 0.55, damage: damage, color: color, kind: kind || 'arrow' });
  }

  function updatePlayerArrows(dt) {
    for (let i = arrows.length - 1; i >= 0; i--) {
      const a = arrows[i];
      a.life -= dt;
      const nx = a.mesh.position.x + a.vx * dt, nz = a.mesh.position.z + a.vz * dt;
      /* Stop on a wall before stopping on a body, so an arrow can never fly
         through a building to reach a target the player cannot see. */
      let blocked = false;
      for (let k = 0; k < colliders.length; k++) {
        const c = colliders[k];
        if (c.halfX !== undefined) {
          if (Math.abs(nx - c.x) < c.halfX && Math.abs(nz - c.z) < c.halfZ) { blocked = true; break; }
        } else if ((c.r || 0) >= 0.45 && (nx - c.x) * (nx - c.x) + (nz - c.z) * (nz - c.z) < c.r * c.r) { blocked = true; break; }
      }
      if (!blocked) { a.mesh.position.x = nx; a.mesh.position.z = nz; }
      a.mesh.position.y = heightAt(a.mesh.position.x, a.mesh.position.z) + 1.42;
      let hit = null;
      if (!blocked) {
        for (let j = 0; j < enemies.length; j++) {
          const en = enemies[j];
          if (!en.alive) continue;
          const reach = 0.55 + (en.bodyRadius || 0.5);
          if (Math.hypot(en.group.position.x - a.mesh.position.x, en.group.position.z - a.mesh.position.z) < reach) { hit = en; break; }
        }
      }
      if (hit) {
        const dirX = a.vx / 34, dirZ = a.vz / 34;
        applyDamage(hit, a.damage, a.kind, dirX * 0.3, dirZ * 0.3);
        if (combatHooks.onHit) combatHooks.onHit(hit, a.damage, 0, false, a.kind);
        addFxRing(hit.group.position.x, hit.group.position.y, hit.group.position.z, a.color, 1.5, 0.3);
      }
      if (hit || blocked || a.life <= 0) {
        if (blocked) addFxRing(a.mesh.position.x, heightAt(a.mesh.position.x, a.mesh.position.z), a.mesh.position.z, a.color, 1.1, 0.28);
        scene.remove(a.mesh);
        a.mesh.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        arrows.splice(i, 1);
      }
    }
  }

  /* ---------- enemy bolts ---------- */
  /* A `spit` breed fires a slow, visible bolt: it travels about 11 m/s, so a
     player who was watching the muzzle can step out of it, and a player who
     was not definitely eats it. The bolt dies on a wall like every other
     projectile in this build, so nothing shoots through a building. */
  function spawnEnemyShot(g, px, pz, T) {
    const geo = new THREE.IcosahedronGeometry(0.17, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff8a4c, transparent: true, opacity: 0.95, toneMapped: false });
    const mesh = new THREE.Mesh(geo, mat);
    const sy = g.position.y + 1.15;
    mesh.position.set(g.position.x, sy, g.position.z);
    scene.add(mesh);
    const ax = px - g.position.x, az = pz - g.position.z;
    const l = Math.max(0.0001, Math.hypot(ax, az));
    const spd = 11.0;
    enemyShots.push({ mesh: mesh, vx: (ax / l) * spd, vz: (az / l) * spd, life: 2.4, damage: T.damage || 10, owner: T.id });
  }

  function updateEnemyShots(dt) {
    const px = player.position.x, pz = player.position.z;
    for (let i = enemyShots.length - 1; i >= 0; i--) {
      const s2 = enemyShots[i];
      s2.life -= dt;
      const nx = s2.mesh.position.x + s2.vx * dt, nz = s2.mesh.position.z + s2.vz * dt;
      let blocked = false;
      for (let k = 0; k < colliders.length; k++) {
        const c = colliders[k];
        if (c.halfX !== undefined) {
          if (Math.abs(nx - c.x) < c.halfX && Math.abs(nz - c.z) < c.halfZ) { blocked = true; break; }
        } else if ((c.r || 0) >= 0.45 && (nx - c.x) * (nx - c.x) + (nz - c.z) * (nz - c.z) < c.r * c.r) { blocked = true; break; }
      }
      if (!blocked) { s2.mesh.position.x = nx; s2.mesh.position.z = nz; }
      s2.mesh.position.y = heightAt(s2.mesh.position.x, s2.mesh.position.z) + 1.15;
      s2.mesh.rotation.x += dt * 9; s2.mesh.rotation.y += dt * 7;
      const near = Math.hypot(s2.mesh.position.x - px, s2.mesh.position.z - pz) < 0.72;
      const gone = near || blocked || s2.life <= 0;
      if (near && dashIFrames <= 0 && combatHooks.onHurt) combatHooks.onHurt({ type: { damage: s2.damage } }, s2.damage);
      if (gone) {
        addFxRing(s2.mesh.position.x, heightAt(s2.mesh.position.x, s2.mesh.position.z), s2.mesh.position.z, 0xff8a4c, 1.0, 0.26);
        scene.remove(s2.mesh);
        s2.mesh.geometry.dispose(); s2.mesh.material.dispose();
        enemyShots.splice(i, 1);
      }
    }
  }

  function resolveAttack(attack) {
    const w = attack.weapon; const comboStep = attack.comboStep || 0;
    const attackType = attack.attackType || (attack.isSkill ? 'burst' : 'light');
    const isBurst = attackType === 'burst', isHeavy = attackType === 'heavy';
    const isCharged = attackType === 'charged';
    const isFinisher = attackType === 'finisher' || (attackType === 'light' && comboStep === 2);
    const C = (typeof CHARACTERS !== 'undefined') && CHARACTERS.find(c => c.id === charId);
    /* Elemental burst: per-character element modifies dmg / radius / adds effects. */
    const EL = (typeof ELEMENTS !== 'undefined' && C && ELEMENTS[C.element]) ? ELEMENTS[C.element] : null;
    /* power < 1 = a skill cast before the meter is full (still useful, just weaker) */
    const power = attack.power == null ? 1 : attack.power;
    const reach = w.reach * (isBurst ? (EL ? EL.radius : 2.0)
      : isCharged ? 1.62 : isHeavy ? 1.34 : isFinisher ? 1.22 : 1);
    const comboMul = 1 + Math.min(COMBAT_RULES.comboCap, comboStep || 0) * COMBAT_RULES.comboBonus;
    const dmg = Math.round((w.damage + (C ? C.bonus * 20 : 0)) * comboMul
      * (isBurst ? (EL ? EL.dmgMul : 3.3) : isCharged ? 1.95 : isHeavy ? 1.45 : isFinisher ? 1.42 : 1) * power);
    const px = player.position.x, py = player.position.y, pz = player.position.z;
    /* The bow is a ranged weapon: hand the shot to a real arrow and stop here.
       Every melee path below stays exactly as it was. */
    if (attack.style === 'shoot' && !isBurst) {
      const fwd = player.rotation.y;
      const shots = isFinisher ? 3 : isHeavy ? 2 : 1;
      for (let i = 0; i < shots; i++) {
        const spread = shots === 1 ? 0 : (i - (shots - 1) / 2) * 0.10;
        spawnPlayerArrow(fwd + spread, Math.max(1, Math.round(dmg * (shots > 1 ? 0.72 : 1))), w.glow || 0xffe08a, attackType);
      }
      hitStopT = Math.max(hitStopT, 0.03);
      triggerShake(isFinisher ? 0.08 : 0.05, 0.10);
      if (attack.onImpact) attack.onImpact({ hit: false, killed: 0, damage: dmg });
      return;
    }
    const fwdX = Math.sin(player.rotation.y), fwdZ = Math.cos(player.rotation.y);
    const hitPower = isBurst ? 3 : isCharged ? 2.6 : isHeavy ? 2 : isFinisher ? 2 : 1;
    /* Always show a swing arc in front of the player, even on a whiff — this is
       what makes "did my attack come out?" obvious. */
    const arcColor = isBurst && EL ? EL.color : (w.glow || 0x9ff5d0);
    addSwingArc(px, py, pz, player.rotation.y,
      isBurst ? 3.4 : isCharged ? 3.35 : isHeavy ? 3.0 : isFinisher ? 2.7 : 2.3,
      arcColor, isBurst ? 0.42 : isCharged ? 0.38 : isHeavy ? 0.30 : 0.26);
    /* Each character's skill gets its OWN signature effect, not just a recolour. */
    if (isBurst) addBurstSignature(C, EL, px, py, pz, w, power);
    if (isBurst || isHeavy || isFinisher || isCharged) {
      addFxRing(px, py, pz, isBurst && EL ? EL.color : w.glow,
        isBurst ? (EL ? 2.2 + EL.radius * 1.6 : 5.8) : isCharged ? 4.6 : isHeavy ? 3.1 : 1.9,
        isBurst ? 0.52 : isCharged ? 0.46 : 0.34);
    }
    /* charged slam: a second, wider shockwave + a white snap so the extra weight reads */
    if (isCharged) {
      addFxRing(px, py + 0.02, pz, 0xffffff, 2.8, 0.30);
      addFxRing(px, py + 0.01, pz, w.glow, 6.4, 0.55);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.3;
        addFxSpark(px + Math.cos(a) * 1.1, py + 0.25, pz + Math.sin(a) * 1.1, w.glow, 1.5);
      }
    }
    if (isFinisher) addFxRing(px, py + 0.04, pz, 0xffffff, 2.2, 0.28);
    let hitAny = false, killed = 0; const reactionSources = {}, reactionSeen = {};
    const burstHitList = [];   // for volt chain + shade leech
    function applyDamage(en, amount, kind, knockX, knockZ) {
      if (!en || !en.alive || amount <= 0) return false;
      en.hp -= amount; en.hitFlash = Math.max(en.hitFlash || 0, 0.22);
      /* Bosses are heavy: a full player knockback (2.2 m on an ionic hit) shoved
         the boss out of the player's own reach, so the follow-up swing whiffed.
         Cap boss displacement so the combo can continue. */
      if (en.boss) {
        const kLen = Math.hypot(knockX || 0, knockZ || 0);
        if (kLen > 0.55) { const s = 0.55 / kLen; knockX *= s; knockZ *= s; }
      }
      if (knockX || knockZ) { en.group.position.x += knockX; en.group.position.z += knockZ; }
      /* Big, readable impact on every hit (scaled by how heavy the swing was). */
      addHitImpact(en.group.position.x, en.group.position.y, en.group.position.z, en.trialColor || arcColor, hitPower);
      if (combatHooks.onDamage) combatHooks.onDamage(en, amount, kind);
      if (en.hp <= 0) { en.alive = false; en.respawn = COMBAT_RULES.respawnDelay; en.dying = 0.45; addFxRing(en.group.position.x, en.group.position.y, en.group.position.z, en.trialColor || 0xffc85f, 2.4, 0.55); killed++; if (combatHooks.onKill) combatHooks.onKill(en); }
      return true;
    }
    enemies.slice().forEach(en => {
      if (!en.alive) return;
      const dx = en.group.position.x - px, dz = en.group.position.z - pz; const dist = Math.hypot(dx, dz);
      if (dist > reach) return;
      const dot = (dx * fwdX + dz * fwdZ) / (dist || 1);
      if (!isBurst && dist > 0.65 && dot < (attack.style === 'shoot' ? 0.55 : 0.06)) return;
      hitAny = true; const family = en.trialFamily;
      burstHitList.push(en);
      const knock = family === 'ionic' ? 1.45 : family === 'metallic' ? 0.62 : 0.2;
      const elKnock = (isBurst && EL && EL.knock) ? EL.knock : 0;
      applyDamage(en, dmg, attackType, fwdX * (knock + elKnock + (isHeavy ? 0.8 : 0)), fwdZ * (knock + elKnock + (isHeavy ? 0.8 : 0)));
      if (isBurst && EL && EL.slow) en.bindTimer = Math.max(en.bindTimer || 0, EL.slow);   // tide: chill slow
      if (combatHooks.onHit) combatHooks.onHit(en, dmg, comboStep, isBurst, attackType);
      if (!family) return;
      reactionSeen[family] = true; reactionSources[family] = en;
      if (family === 'ionic') {
        enemies.forEach(other => { if (other === en || !other.alive) return; const cdx = other.group.position.x - en.group.position.x, cdz = other.group.position.z - en.group.position.z; if (cdx * cdx + cdz * cdz > 7.5 * 7.5) return; addFxBolt(en.group.position.x, en.group.position.y, en.group.position.z, other.group.position.x, other.group.position.y, other.group.position.z, 0x6fe7ff); applyDamage(other, Math.max(1, Math.round(dmg * 0.45)), 'chain', cdx * 0.18, cdz * 0.18); });
      } else if (family === 'covalent') { en.bindTimer = 2.4; addFxRing(en.group.position.x, en.group.position.y, en.group.position.z, 0x5fd0a8, 1.5, 0.55); }
      else if (family === 'metallic') { addFxRing(en.group.position.x, en.group.position.y, en.group.position.z, 0xffc85f, 4.4, 0.55); enemies.forEach(other => { if (other === en || !other.alive) return; const adx = other.group.position.x - en.group.position.x, adz = other.group.position.z - en.group.position.z; if (adx * adx + adz * adz > 4.2 * 4.2) return; applyDamage(other, Math.max(1, Math.round(dmg * 0.35)), 'shockwave', adx * 0.12, adz * 0.12); }); }
    });
    Object.keys(reactionSeen).forEach(function (family) { if (combatHooks.onReaction) combatHooks.onReaction({ family: family, enemy: reactionSources[family] }); });
    /* volt: chain lightning to extra nearby foes; shade: leech heal per kill/hit */
    if (isBurst && EL && EL.chain && burstHitList.length) {
      const chained = new Set(burstHitList);
      burstHitList.slice(0, 1).forEach(src => {
        let links = 0;
        enemies.forEach(other => {
          if (links >= EL.chain || !other.alive || chained.has(other)) return;
          const cdx = other.group.position.x - src.group.position.x, cdz = other.group.position.z - src.group.position.z;
          if (cdx * cdx + cdz * cdz > 9 * 9) return;
          chained.add(other); links++;
          addFxBolt(src.group.position.x, src.group.position.y, src.group.position.z, other.group.position.x, other.group.position.y, other.group.position.z, EL.color);
          applyDamage(other, Math.max(1, Math.round(dmg * 0.55)), 'chain', 0, 0);
        });
      });
    }
    if (isBurst && EL && EL.leech && hitAny && combatHooks.onLeech) combatHooks.onLeech(Math.round(dmg * EL.leech * Math.min(3, burstHitList.length)));
    if (hitAny) { hitStopT = Math.max(hitStopT, isBurst ? 0.09 : isHeavy ? 0.07 : 0.045); triggerShake(isBurst ? 0.24 : isHeavy ? 0.18 : isFinisher ? 0.11 : 0.07, isBurst ? 0.24 : 0.14); }
    if (attack.onImpact) attack.onImpact({ hit: hitAny, killed, damage: dmg });
  }

  /* ---------- override limb poses during an attack (called after movePlayer) ---------- */
  function applyAttackPose(dt) {
    const attack = attackAnim;
    if (!attack || !limbs.arms.length) return;
    attack.t += dt;
    const progress = Math.min(1, attack.t / attack.duration);
    const { style } = attack;
    const blade = style === 'slash' || style === 'heavy' || style === 'flurry' || style === 'sweep';
    const windEnd = blade ? 0.32 : 0.36;
    const followEnd = blade ? 0.65 : 0.60;
    const impact = blade ? 0.49 : 0.48;
    const wind = style === 'thrust' ? [-1.22, 0.34, 0.16, -0.40, 0.05, 0.44, -0.58]
      : style === 'sweep' ? [-1.06, -0.74, 0.40, -1.24, -0.16, 0.68, -0.26]
      : style === 'heavy' ? [-1.30, 0.25, 0.49, -1.17, -0.22, 0.45, -0.52]
      : blade ? [-0.48, 0.36, 0.55, -0.98, -0.20, 0.38, -0.35]
      : style === 'shoot' ? [-1.38, -0.22, 0.14, -0.88, 0, 0.24, -1.12]
      : [-0.85, 0.19, 0.42, -0.95, -0.1, 0.20, -0.62];
    const follow = style === 'thrust' ? [-1.56, 0.04, -0.06, -0.10, 0, -0.14, -0.96]
      : style === 'sweep' ? [-1.00, 1.04, -0.30, -0.50, 0.22, -0.60, -0.20]
      : blade ? [-1.05, -0.92, -0.25, -0.38, 0.18, -0.46, -0.26]
      : style === 'shoot' ? [-1.48, -0.24, 0.18, -0.28, 0, 0.22, -1.28]
      : [-1.52, -0.15, 0.34, -0.40, 0.1, -0.12, -0.92];
    const [left, right] = limbs.arms;
    const elbow = right.userData.lower;
    const wrist = right.userData.hand;
    const torso = limbs.torso;
    const rest = [right.rotation.x, right.rotation.y, right.rotation.z, elbow.rotation.x,
      wrist.rotation.z, torso.rotation.y, left.rotation.x];
    const [from, to, blend] = progress < windEnd
      ? [rest, wind, progress / windEnd]
      : progress < followEnd ? [wind, follow, (progress - windEnd) / (followEnd - windEnd)]
      : [follow, rest, (progress - followEnd) / (1 - followEnd)];
    const eased = blend * blend * (3 - 2 * blend);
    [wind, follow].forEach(frame => {
      [1, 2, 4, 5].forEach(index => { frame[index] *= -1; });
    });
    const pose = from.map((value, index) => THREE.MathUtils.lerp(value, to[index], eased));
    [right.rotation.x, right.rotation.y, right.rotation.z, elbow.rotation.x,
      wrist.rotation.z, torso.rotation.y, left.rotation.x] = pose;
    if (blade && progress >= windEnd && progress <= followEnd + 0.12) addBladeRibbon(attack);
    if (!attack.impacted && progress >= impact) {
      attack.impacted = true;
      resolveAttack(attack);
    }
    if (progress === 1) attackAnim = null;
  }

  /* ---------- enemy AI, animation, respawn ---------- */
  function updateCombat(dt) {
    /* Ticked before the early return so the cooldown keeps running while the
     pointer is unlocked or combat is off; otherwise the bar would freeze. */
    if (dashIFrames > 0) dashIFrames = Math.max(0, dashIFrames - dt);
    if (dashCd > 0) dashCd = Math.max(0, dashCd - dt);
    if (!combatEnabled || locked) return;
    const px = player.position.x, pz = player.position.z;
    function ensureTelegraphRing(g) { if (g.userData.telegraphRing) return g.userData.telegraphRing; const mat = new THREE.MeshBasicMaterial({ color: 0xff5b45, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }); const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.12, 32), mat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.07; ring.visible = false; g.add(ring); g.userData.telegraphRing = ring; return ring; }
    enemies.forEach(en => {
      if (!en.alive) {
        if (en.dying > 0) { en.dying -= dt; const k = Math.max(0, en.dying / 0.45); en.group.rotation.x = -(1 - k) * 1.45; en.group.scale.setScalar(en.type.scale * Math.max(0.05, k)); if (en.dying <= 0) { en.group.visible = false; en.group.rotation.x = 0; } }
        if (en.trial || en.boss || en.add) return;
        en.respawn -= dt; if (en.respawn <= 0) { en.alive = true; en.hp = en.maxHp; en.group.visible = true; en.group.rotation.x = 0; en.group.scale.setScalar(en.type.scale); en.group.position.set(en.homeX, heightAt(en.homeX, en.homeZ), en.homeZ); }
        return;
      }
      const g = en.group; if (en.bindTimer > 0) en.bindTimer = Math.max(0, en.bindTimer - dt);
      if (en.boss) {
        if (en.hitFlash > 0) { en.hitFlash -= dt; g.scale.setScalar(en.type.scale * (1 + en.hitFlash * 0.5)); }
        else g.scale.setScalar(en.type.scale * (en.state === 'telegraph' ? 1.035 : 1));
        return;
      }
      const dx = px - g.position.x, dz = pz - g.position.z; const dist = Math.hypot(dx, dz);
      if (townDistance(px, pz) === 0 && !en.trial) en.state = 'idle';
      else if (dist < COMBAT_RULES.aggroRange && dist > COMBAT_RULES.attackRange) { const slow = en.bindTimer > 0 ? 0.32 : 1; const sp = en.type.speed * slow * dt; const chaseX = g.position.x + (dx / dist) * sp, chaseZ = g.position.z + (dz / dist) * sp; if (en.trial || townDistance(chaseX, chaseZ) > 1) { const safe = moveMob(en, chaseX, chaseZ); g.position.set(safe[0], g.position.y, safe[1]); } /* models face local +Z; atan2(dx,dz) turns the front toward the player (same convention as the player & companions). */ g.rotation.y = Math.atan2(dx, dz); en.state = 'chase'; }
      else if (dist <= COMBAT_RULES.attackRange) {
        en.state = 'attack';
        const T = en.type;
        const tel = T.tel || 0.5, cd = T.cd || 1.5, shape = T.atk || 'swipe';
        if (en.telegraph > 0) {
          en.telegraph = Math.max(0, en.telegraph - dt);
          const tr = ensureTelegraphRing(g); tr.visible = true;
          /* A slam's warning ring grows to its real radius so the player can
             read how far to step out; a swipe only needs a short pulse. */
          const ringR = shape === 'slam' ? 2.5 : 1.1;
          tr.scale.setScalar((1 + (1 - en.telegraph / tel) * 0.55) * (ringR / 1.1));
          tr.material.opacity = 0.45 + Math.abs(Math.sin(elapsed * 28)) * 0.45;
          /* A lunge commits early: it travels during the warning, so standing
             still is what makes it land. */
          if (shape === 'lunge' && en.lungeX !== undefined) {
            const lsp = (T.speed * 2.6) * dt;
            const safe2 = moveMob(en, g.position.x + en.lungeX * lsp, g.position.z + en.lungeZ * lsp);
            g.position.set(safe2[0], g.position.y, safe2[1]);
          }
          if (en.telegraph <= 0) {
            tr.visible = false;
            /* `cd` is the whole swing-to-swing cycle, not just the recovery.
               Setting it to the full value stacked telegraph + cycle, which is
               why a five-strong pack could only land one hit in two seconds. */
            en.atkCd = Math.max(0.18, cd - tel);
            let landed = false;
            if (shape === 'slam') landed = dist <= 2.5 + (en.bodyRadius || 0.5);
            else if (shape === 'lunge') landed = dist <= COMBAT_RULES.attackRange + 1.5;
            else landed = dist <= COMBAT_RULES.attackRange + 0.6;
            if (shape === 'spit') {
              spawnEnemyShot(g, px, pz, T);
              addFxRing(g.position.x, g.position.y + 1.1, g.position.z, 0xffb066, 1.1, 0.26);
            } else if (landed && dashIFrames <= 0 && combatHooks.onHurt) {
              combatHooks.onHurt(en, T.damage || 10);
            }
          }
        } else {
          en.atkCd -= dt;
          if (en.atkCd <= 0) {
            en.atkCd = 999;              /* resolved by the telegraph branch */
            en.telegraph = tel;
            en.lungeX = undefined;
            if (shape === 'lunge') { const l = Math.max(0.0001, Math.hypot(dx, dz)); en.lungeX = dx / l; en.lungeZ = dz / l; }
            ensureTelegraphRing(g).visible = true;
            if (shape === 'slam') addFxRing(g.position.x, g.position.y, g.position.z, 0xff5b45, 2.1, 0.34);
            else addFxRing(g.position.x, g.position.y, g.position.z, 0xff5b45, 1.4, 0.32);
          }
        }
      } else { en.state = 'idle'; const tr = g.userData.telegraphRing; if (tr) tr.visible = false; }
      const hover = g.userData.hover || 0;
      g.position.y = heightAt(g.position.x, g.position.z) + hover + Math.abs(Math.sin(elapsed * 3 + en.bob)) * (hover ? 0.14 : 0.07);
      const parts = g.userData.parts;
      if (parts) { const moveK = en.state === 'chase' ? (en.bindTimer > 0 ? 0.28 : 1) : en.state === 'attack' ? 0.55 : 0.18; if (parts.legs && parts.legs.length) parts.legs.forEach(function (lg, i) { lg.rotation.x = Math.sin(elapsed * 9 + i * Math.PI * 0.72) * 0.55 * moveK; lg.rotation.z = Math.cos(elapsed * 9 + i * 1.7) * 0.14 * moveK; }); if (parts.body && parts.body.userData.bs) { const bs = parts.body.userData.bs; const sq = Math.sin(elapsed * 4.5 + en.bob); parts.body.scale.set(bs[0] * (1 - sq * 0.05), bs[1] * (1 + sq * 0.12), bs[2] * (1 - sq * 0.05)); } }
      /* Ember Wisp: the ember ring orbits, and each mote bobs on its own phase. */
      if (g.userData.orbit) {
        /* Each model owns its ring geometry: the wisp's embers hug its core,
           the sentinel's shards circle its own crown height. */
        const OR = g.userData.orbitR || 0.52;
        const OY = g.userData.orbitY || 0.55;
        const OSP = g.userData.orbitSpeed || 1.5;
        g.userData.orbit.forEach(function (m, i) {
          const a = (m.userData.orbitRing || 0) + elapsed * OSP;
          const r = OR + Math.sin(elapsed * 2.2 + i) * 0.06;
          m.position.set(Math.cos(a) * r, OY + (i % 3) * 0.16 + Math.sin(elapsed * 3.1 + i * 1.3) * 0.06, Math.sin(a) * r);
        });
      }
      /* Metallic lattice: the electron sea drifts around the cation array. */
      if (g.userData.sea) g.userData.sea.rotation.y += dt * (g.userData.seaSpeed || 2.2);
      if (en.hitFlash > 0) { en.hitFlash -= dt; g.scale.setScalar(en.type.scale * (1 + en.hitFlash * 0.8)); } else g.scale.setScalar(en.type.scale * (en.telegraph > 0 ? 1.04 : 1));
    });
    updateCompanions(dt);
    updateBoss(dt);
    updateBossHazards(dt);
    applyAttackPose(dt);
  }

  /* ---------- party companions (collected characters follow & fight) ---------- */
  function setParty(roster) {
    /* roster: owned character ids, EXCLUDING the active one. */
    companions.forEach(c => { if (c.group.parent) scene.remove(c.group); });
    companions.length = 0;
    if (!Array.isArray(roster)) return;
    roster.forEach((id, i) => {
      const C = (typeof CHARACTERS !== 'undefined') && CHARACTERS.find(c => c.id === id);
      if (!C) return;
      const g = buildCompanionModel(C);
      g.position.set(player.position.x - 1.6 * (i + 1), 0, player.position.z + 1.2);
      scene.add(g);
      companions.push({ id: id, def: C, group: g, atkCd: 0, slot: i });
    });
  }
  /* 隊友模型：同玩家/NPC 同一套 plMat 材質與比例語言（唔再係火柴人）。
     每位隊友有自己嘅配色、髮型、披肩同招牌武器。腿仍然 tag userData.leg
     俾 updateCompanions 做行路擺腿動畫。 */
  function buildCompanionModel(C) {
    const g = new THREE.Group();
    const R2 = plRamps().G2, R3 = plRamps().G3, R4 = plRamps().G4;
    const male = C.gender === 'male';
    const coat   = plMat(C.color, R3, { rimStrength: 0.40 });
    const coat2  = plMat(new THREE.Color(C.color).multiplyScalar(0.66).getHex(), R3, { rimStrength: 0.34 });
    const skin   = plMat(0xE9BC98, R4);
    const hairM  = plMat(C.hair, R4);
    const cloth  = plMat(C.gender === 'male' ? 0x2b2a30 : 0x3a3540, R3);
    const leather = plMat(0x5b3d2a, R3);
    const gold   = plMat(0xc28a36, R2, { rimStrength: 0.55 });
    const dark   = plMat(0x1d1a18, R2);
    const M = (geo, mat, x, y, z, cast) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (cast !== false) m.castShadow = true;
      g.add(m); return m;
    };

    /* ---------- 腿 / 靴（用 pivot group 令擺腿自然，pivot 標 tag userData.leg） ---------- */
    [-1, 1].forEach(sd => {
      const pivot = new THREE.Group();
      pivot.position.set(sd * 0.155, 1.30, 0);
      pivot.userData.leg = true;
      g.add(pivot);
      const add = (geo, mat, y, z) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(0, y, z || 0);
        m.castShadow = true;
        pivot.add(m); return m;
      };
      add(new THREE.CylinderGeometry(0.115, 0.098, 0.62, 9), cloth, -0.32, 0);
      add(new THREE.CylinderGeometry(0.098, 0.086, 0.52, 9), cloth, -0.87, 0.005);
      add(new THREE.CylinderGeometry(0.128, 0.112, 0.40, 9), leather, -1.06, 0.01);
      add(new THREE.BoxGeometry(0.20, 0.11, 0.34), dark, -1.245, 0.07);
    });

    /* ---------- 下身：男裝褲／女裝裙 ---------- */
    if (male) {
      M(new THREE.CylinderGeometry(0.30, 0.34, 0.36, 12), coat2, 0, 1.30, 0);
      /* 前後開衩長擺 */
      M(new THREE.BoxGeometry(0.26, 0.52, 0.10), coat, -0.16, 1.06, 0.15);
      M(new THREE.BoxGeometry(0.26, 0.52, 0.10), coat, 0.16, 1.06, 0.15);
    } else {
      const skirt = M(new THREE.CylinderGeometry(0.40, 0.66, 0.86, 14), coat, 0, 1.06, 0);
      skirt.receiveShadow = true;
      M(new THREE.CylinderGeometry(0.46, 0.70, 0.22, 14), coat2, 0, 0.72, 0);
      M(new THREE.TorusGeometry(0.415, 0.030, 8, 18), gold, 0, 0.94, 0).rotation.x = Math.PI / 2;
    }
    /* 腰帶 */
    M(new THREE.CylinderGeometry(0.315, 0.325, 0.13, 12), leather, 0, 1.40, 0);
    M(new THREE.BoxGeometry(0.11, 0.11, 0.06), gold, 0, 1.40, 0.31, false);

    /* ---------- 軀幹 ---------- */
    M(new THREE.CylinderGeometry(0.285, 0.335, 0.72, 12), coat, 0, 1.86, 0);
    /* 胸口交叉皮革 + 元素寶石位 */
    M(new THREE.BoxGeometry(0.52, 0.075, 0.06), leather, 0, 2.02, 0.28).rotation.z = 0.42;
    /* 披肩 mantle */
    const mantle = M(new THREE.CylinderGeometry(0.335, 0.40, 0.30, 12), coat2, 0, 2.26, 0);
    mantle.receiveShadow = true;
    /* 立領 */
    M(new THREE.CylinderGeometry(0.165, 0.215, 0.20, 10), coat2, 0, 2.44, -0.01);

    /* ---------- 手臂 + 手 ---------- */
    let handR = null;
    [-1, 1].forEach(sd => {
      const up = M(new THREE.CylinderGeometry(0.098, 0.082, 0.56, 9), coat, sd * 0.375, 2.10, 0);
      up.rotation.z = sd * 0.16;
      const lo = M(new THREE.CylinderGeometry(0.082, 0.070, 0.46, 9), coat2, sd * 0.435, 1.62, 0.02);
      lo.rotation.z = sd * 0.07;
      M(new THREE.CylinderGeometry(0.086, 0.086, 0.10, 9), leather, sd * 0.465, 1.40, 0.03);
      const hand = M(new THREE.SphereGeometry(0.082, 10, 8), skin, sd * 0.475, 1.31, 0.05);
      if (sd > 0) handR = hand.position.clone();
    });

    /* ---------- 頭 ---------- */
    M(new THREE.CylinderGeometry(0.115, 0.135, 0.12, 8), skin, 0, 2.55, 0);
    const head = M(new THREE.SphereGeometry(0.235, 16, 14), skin, 0, 2.78, 0.01);
    head.scale.set(0.93, 1.0, 0.95);
    M(new THREE.SphereGeometry(0.048, 8, 6), skin, 0, 2.74, 0.235, false);
    /* 眼 */
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2a2431 });
    [-1, 1].forEach(sd => {
      const e = M(new THREE.SphereGeometry(0.036, 8, 6), eyeMat, sd * 0.082, 2.80, 0.212, false);
      e.scale.set(1, 1.2, 0.55);
    });

    /* ---------- 髮型（每人不同） ---------- */
    const capHair = () => M(new THREE.SphereGeometry(0.248, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hairM, 0, 2.80, 0.005);
    if (C.id === 'kael') {
      /* 短刺髮 + 後頸硬毛 */
      capHair();
      [-0.14, -0.05, 0.05, 0.14].forEach((bx, i) => {
        M(new THREE.ConeGeometry(0.075, 0.30, 6), hairM, bx, 3.02 - (i % 2) * 0.03, 0.02).rotation.z = bx * 1.6;
      });
      M(new THREE.BoxGeometry(0.34, 0.14, 0.12), hairM, 0, 2.62, -0.20, false);
    } else if (C.id === 'mira') {
      /* 長直髮 + 后冠髮帶 */
      capHair();
      [-1, 1].forEach(sd => {
        const side = M(new THREE.CylinderGeometry(0.085, 0.055, 1.05, 8), hairM, sd * 0.235, 2.28, -0.09);
        side.rotation.z = sd * 0.06;
      });
      M(new THREE.CylinderGeometry(0.115, 0.075, 0.95, 8), hairM, 0, 2.26, -0.235);
      M(new THREE.TorusGeometry(0.225, 0.028, 8, 18), gold, 0, 2.94, 0.01, false).rotation.x = Math.PI / 2.05;
    } else if (C.id === 'dorian') {
      /* 兜帽 + 羽毛 */
      const hood = M(new THREE.SphereGeometry(0.275, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), coat2, 0, 2.80, -0.02);
      hood.scale.set(1, 1.10, 1);
      M(new THREE.CylinderGeometry(0.30, 0.40, 0.34, 12, 1, true), coat2, 0, 2.62, -0.13).material.side = THREE.DoubleSide;
      M(new THREE.ConeGeometry(0.065, 0.46, 6), gold, 0.24, 3.02, -0.10, false).rotation.z = -0.55;
      M(new THREE.ConeGeometry(0.05, 0.34, 6), gold, 0.34, 2.94, -0.10, false).rotation.z = -0.85;
    } else if (C.id === 'vex') {
      /* 高馬尾 + 面罩 */
      capHair();
      M(new THREE.SphereGeometry(0.135, 10, 8), hairM, 0, 3.00, -0.20);
      const tail = M(new THREE.CylinderGeometry(0.085, 0.030, 1.15, 8), hairM, 0, 2.44, -0.30);
      tail.rotation.x = -0.20;
      M(new THREE.BoxGeometry(0.30, 0.115, 0.05), cloth, 0, 2.685, 0.205, false);
    } else {
      capHair();
      M(new THREE.SphereGeometry(0.235, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), hairM, 0, 2.80, 0);
    }

    /* ---------- 招牌武器（掛右手） ---------- */
    const WID = C.id === 'dorian' ? 'bows' : C.id === 'vex' ? 'daggers' : C.id === 'mira' ? 'staff' : C.id === 'kael' ? 'great' : 'sword';
    const wg = buildWeapon(WID);
    wg.scale.setScalar(0.95);
    if (handR) wg.position.set(handR.x + 0.02, handR.y + 0.02, handR.z + 0.02);
    else wg.position.set(0.40, 1.30, 0.08);
    wg.rotation.z = -0.28;
    wg.rotation.x = 0.10;
    g.add(wg);

    /* ---------- 元素寶石（胸前，會轉） ---------- */
    const EL = (typeof ELEMENTS !== 'undefined') && ELEMENTS[C.element];
    if (EL) {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), new THREE.MeshBasicMaterial({ color: EL.color }));
      gem.position.set(0, 1.98, 0.30);
      g.add(gem);
      g.userData.gem = gem;
    }

    /* ---------- 地面指示環 ---------- */
    if (EL) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.020, 6, 26),
        new THREE.MeshBasicMaterial({ color: EL.color, transparent: true, opacity: 0.34, depthWrite: false })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.06;
      g.add(ring);
    }

    g.userData.parts = { legs: g.children.filter(m => m.userData.leg) };
    return g;
  }
  function updateCompanions(dt) {
    if (!companions.length) return;
    const R = (typeof PARTY_RULES !== 'undefined') ? PARTY_RULES : { followDist: 2.6, catchUpDist: 7, aiAttackRange: 3.2, aiDamageMul: 0.55 };
    companions.forEach((c, i) => {
      const g = c.group;
      /* follow formation: staggered trail behind-left of the player */
      const offAng = player.rotation.y + Math.PI + (i - (companions.length - 1) / 2) * 0.55;
      const tx = player.position.x + Math.sin(offAng) * R.followDist;
      const tz = player.position.z + Math.cos(offAng) * R.followDist;
      const dx = tx - g.position.x, dz = tz - g.position.z;
      const dist = Math.hypot(dx, dz);
      const catchUp = Math.hypot(player.position.x - g.position.x, player.position.z - g.position.z) > R.catchUpDist;
      const sp = (catchUp ? c.def.speed * 1.9 : c.def.speed * 1.1) * dt;
      if (dist > 0.35) {
        g.position.x += (dx / dist) * Math.min(sp, dist);
        g.position.z += (dz / dist) * Math.min(sp, dist);
        g.rotation.y = Math.atan2(dx, dz);
        /* leg swing while moving */
        const t = elapsed * 9;
        g.children.forEach(m => { if (m.userData.leg) m.rotation.x = Math.sin(t + (m.position.x > 0 ? 0 : Math.PI)) * 0.5; });
      } else {
        g.children.forEach(m => { if (m.userData.leg) m.rotation.x *= 0.8; });
        g.rotation.y = player.rotation.y;
      }
      g.position.y = heightAt(g.position.x, g.position.z);
      if (g.userData.gem) g.userData.gem.rotation.y += dt * 2.4;
      /* AI: attack nearest alive enemy in range on cooldown */
      c.atkCd -= dt;
      if (c.atkCd <= 0 && combatEnabled) {
        let best = null, bd = R.aiAttackRange;
        enemies.forEach(en => {
          if (!en.alive) return;
          const d = Math.hypot(en.group.position.x - g.position.x, en.group.position.z - g.position.z);
          if (d < bd) { bd = d; best = en; }
        });
        if (best) {
          c.atkCd = 1.5 + Math.random() * 0.7;
          const dmg = Math.max(1, Math.round((c.def.bonus + 0.6) * 10 * R.aiDamageMul));
          best.hp -= dmg; best.hitFlash = Math.max(best.hitFlash || 0, 0.22);
          addFxSpark(best.group.position.x, best.group.position.y, best.group.position.z, (ELEMENTS[c.def.element] || {}).color || 0x8ff0c8);
          if (combatHooks.onDamage) combatHooks.onDamage(best, dmg, 'companion');
          if (best.hp <= 0) { best.alive = false; best.respawn = COMBAT_RULES.respawnDelay; best.dying = 0.45; if (combatHooks.onKill) combatHooks.onKill(best); }
        }
      }
    });
  }

  /* ---------- the Rift Tyrant (world boss) ---------- */
  /* Bespoke boss model: an obsidian plated colossus — four arms, horned helm,
     glowing rift seams down the chest, orbiting shard crown. Built at ~2.6 units
     and scaled by BOSS.scale so it towers over the 3.26-unit player.
     Keeps the parts.legs / parts.body contract so hit-flash, death topple and
     leg swing all keep working. */
  function buildRiftTyrant() {
    const g = new THREE.Group();
    const R2 = plRamps().G2, R3 = plRamps().G3, R4 = plRamps().G4;
    /* plMat() converts sRGB to linear, so a hex that looks mid-dark in a colour
       picker renders almost black here. The first two passes (0x2b2433 and
       0x453d55) both came out as one flat silhouette against the Crystal Cavern
       floor, so the plates are set far lighter than they read as source values. */
    const plate  = plMat(0x6d6183, R3, { rimStrength: 0.82, rimColor: 0xffc9b4 });
    const plate2 = plMat(0x4b4160, R2, { rimStrength: 0.70, rimColor: 0xffc9b4 });
    const bone   = plMat(0xe2d5c0, R4,  { rimStrength: 0.34 });
    const rift   = new THREE.MeshBasicMaterial({ color: 0xff5b45 });
    const rift2  = new THREE.MeshBasicMaterial({ color: 0xffa07a });
    const legs = [], parts = { legs: legs, body: null };
    const M = (geo, mat, x, y, z, cast) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (cast !== false) m.castShadow = true;
      g.add(m); return m;
    };

    /* ---- digitigrade legs (pivot groups so the walk swing stays attached) ---- */
    [-1, 1].forEach(sd => {
      const pivot = new THREE.Group();
      pivot.position.set(sd * 0.30, 1.04, 0);
      pivot.userData.leg = true;
      g.add(pivot);
      legs.push(pivot);
      const add = (geo, mat, y, z) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(0, y, z || 0);
        m.castShadow = true;
        pivot.add(m); return m;
      };
      add(new THREE.CylinderGeometry(0.205, 0.165, 0.56, 9), plate, -0.28, 0);
      add(new THREE.ConeGeometry(0.10, 0.24, 6), bone, -0.55, 0.17).rotation.x = Math.PI * 0.5;
      add(new THREE.CylinderGeometry(0.165, 0.130, 0.52, 9), plate2, -0.82, 0.005);
      add(new THREE.CylinderGeometry(0.175, 0.155, 0.16, 9), rift2, -0.60, 0.01);   // glowing knee seam
      add(new THREE.BoxGeometry(0.34, 0.15, 0.54), plate2, -1.03, 0.14);
      [-0.10, 0.10].forEach(tx => add(new THREE.ConeGeometry(0.055, 0.20, 5), bone, -1.05, 0.42 + 0, tx)
        .rotation.x = Math.PI * 0.5);
    });

    /* ---- hips + torso ---- */
    M(new THREE.CylinderGeometry(0.365, 0.425, 0.30, 12), plate2, 0, 0.98, 0);
    const belly = M(new THREE.CylinderGeometry(0.345, 0.455, 0.56, 12), plate, 0, 1.34, 0);
    belly.receiveShadow = true;
    const chest = M(new THREE.CylinderGeometry(0.475, 0.365, 0.60, 12), plate, 0, 1.78, 0);
    chest.receiveShadow = true;
    parts.body = chest;
    /* chest plate + rift seams */
    M(new THREE.BoxGeometry(0.66, 0.50, 0.16), plate2, 0, 1.84, 0.36);
    M(new THREE.BoxGeometry(0.10, 0.44, 0.06), rift, 0, 1.62, 0.44, false);
    M(new THREE.BoxGeometry(0.30, 0.055, 0.06), rift, 0, 1.88, 0.45, false);
    M(new THREE.BoxGeometry(0.055, 0.30, 0.06), rift2, -0.16, 1.30, 0.40, false);
    M(new THREE.BoxGeometry(0.055, 0.22, 0.06), rift2, 0.16, 1.30, 0.40, false);

    /* ---- pauldrons ---- */
    [-1, 1].forEach(sd => {
      const p = M(new THREE.SphereGeometry(0.30, 12, 10), plate2, sd * 0.50, 1.98, 0);
      p.scale.set(1.05, 0.80, 1.05);
      M(new THREE.ConeGeometry(0.095, 0.36, 6), bone, sd * 0.58, 2.20, -0.06).rotation.z = -sd * 0.42;
      M(new THREE.ConeGeometry(0.070, 0.26, 6), bone, sd * 0.40, 2.14, 0.10).rotation.z = -sd * 0.18;
    });

    /* ---- four arms: upper pair heavy, lower pair smaller ---- */
    [-1, 1].forEach(sd => {
      const up = M(new THREE.CylinderGeometry(0.120, 0.098, 0.50, 9), plate, sd * 0.60, 1.74, 0);
      up.rotation.z = sd * 0.18;
      const fo = M(new THREE.CylinderGeometry(0.102, 0.086, 0.48, 9), plate2, sd * 0.70, 1.33, 0.02);
      fo.rotation.z = sd * 0.06;
      M(new THREE.SphereGeometry(0.125, 10, 8), plate2, sd * 0.735, 1.06, 0.03);
      [-0.075, 0, 0.075].forEach((cz, i) => {
        M(new THREE.ConeGeometry(0.032, 0.20, 5), bone, sd * 0.735 + i * 0.0, 0.98, cz + 0.10)
          .rotation.x = Math.PI * 0.55;
      });
      /* lower arm pair */
      const u2 = M(new THREE.CylinderGeometry(0.082, 0.068, 0.36, 8), plate, sd * 0.42, 1.32, 0.06);
      u2.rotation.z = sd * 0.40;
      const f2 = M(new THREE.CylinderGeometry(0.072, 0.058, 0.34, 8), plate2, sd * 0.53, 1.04, 0.10);
      f2.rotation.z = sd * 0.12;
      M(new THREE.SphereGeometry(0.088, 9, 7), plate2, sd * 0.565, 0.87, 0.12);
    });

    /* ---- neck + horned helm ---- */
    M(new THREE.CylinderGeometry(0.145, 0.185, 0.13, 9), plate2, 0, 2.12, 0);
    const head = M(new THREE.SphereGeometry(0.245, 14, 12), plate, 0, 2.30, 0.01);
    head.scale.set(0.95, 1.0, 0.96);
    M(new THREE.BoxGeometry(0.30, 0.14, 0.20), plate2, 0, 2.17, 0.14);          // jaw guard
    [-1, 1].forEach(sd => {
      const horn = M(new THREE.ConeGeometry(0.080, 0.46, 6), bone, sd * 0.19, 2.52, -0.02);
      horn.rotation.z = -sd * 0.42;
      const horn2 = M(new THREE.ConeGeometry(0.048, 0.26, 5), bone, sd * 0.27, 2.34, -0.10);
      horn2.rotation.z = -sd * 0.85;
      M(new THREE.BoxGeometry(0.115, 0.040, 0.05), rift, sd * 0.105, 2.32, 0.225, false);
    });
    M(new THREE.ConeGeometry(0.062, 0.34, 6), bone, 0, 2.62, -0.04);

    /* ---- orbiting shard crown (spun from updateBoss) ---- */
    const shards = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.105, 0), i % 2 ? rift : rift2);
      s.position.set(Math.cos(a) * 0.84, 1.60 + (i % 3) * 0.34, Math.sin(a) * 0.84);
      shards.add(s);
    }
    g.add(shards);
    g.userData.shards = shards;

    /* ---- ground rift ring ---- */
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff5b45, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.035, 6, 32), ringMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.04;
    g.add(ring);
    g.userData.ring = ring;

    /* Draw-call trim: the plate/bone/rift pieces above are static, so bake them
       into one mesh per material. `chest` stays a separate mesh because the
       squash test reads parts.body, and the shard crown is a child group so it
       keeps spinning. 63 draw calls → 13. */
    plBakeStatic(g, [chest, ring]);
    legs.forEach(function (pivot) { plBakeStatic(pivot); });

    g.userData.height = 2.70;
    g.userData.parts = parts;
    return g;
  }

  /* Six guardians, two per bond family. `atk` names the attack SHAPE, so the
     player has to read the telegraph differently for each one instead of
     learning a single dodge and reusing it.
     Display copy (name, zh, tell, hint) lives in data.js BOSSES so the HUD, the
     bestiary and this table never drift apart; only combat numbers live here. */
  const BOSS_VARIANTS = {
    golem:    { id:'golem',    hp:330, speed:1.8, damage:13, score:180, gold:110, scale:2.05, color:0x72cfff, x:-76,  z:82,   reach:4.6, range:28, family:'ionic',    atk:'slam',   tel:0.95, rec:2.4 },
    hydra:    { id:'hydra',    hp:270, speed:2.7, damage:10, score:200, gold:125, scale:1.75, color:0x66efb2, x:74,   z:-92,  reach:3.0, range:34, family:'covalent', atk:'volley', tel:0.72, rec:1.9, float:0.18 },
    tyrant:   { id:'tyrant',   hp:420, speed:2.4, damage:16, score:280, gold:180, scale:2.6,  color:0xff5b45, x:90,   z:74,   reach:3.6, range:26, family:'metallic', atk:'charge', tel:0.78, rec:2.6 },
    warden:   { id:'warden',   hp:300, speed:1.5, damage:12, score:210, gold:130, scale:2.15, color:0x8fc6ff, x:-132, z:-118, reach:4.0, range:30, family:'ionic',    atk:'cage',   tel:1.05, rec:2.5, float:0.35 },
    chimera:  { id:'chimera',  hp:360, speed:2.2, damage:11, score:230, gold:145, scale:2.3,  color:0xffd35a, x:124,  z:-124, reach:3.4, range:32, family:'metallic', atk:'spiral', tel:0.86, rec:2.2 },
    colossus: { id:'colossus', hp:480, speed:1.6, damage:18, score:260, gold:170, scale:2.5,  color:0x9be86a, x:-130, z:126,  reach:5.0, range:30, family:'covalent', atk:'summon', tel:1.15, rec:2.8 }
  };
  /* Lazily read the display copy out of data.js so this module never has to
     duplicate the strings (and never trips over script order). */
  function bossCopy(id) {
    const fallback = { name: id, zh: id, tell: '', tellZh: '' };
    if (typeof BOSSES === 'undefined') return fallback;
    const row = BOSSES.find(b => b.id === id);
    return row ? { name: row.name, zh: row.zh, tell: row.tell, tellZh: row.tellZh, family: row.family } : fallback;
  }
  function bossMat(color, emissive) {
    return new THREE.MeshToonMaterial({ color:color, gradientMap:TOON, emissive:emissive || 0x000000, emissiveIntensity:0.55 });
  }
  /* Draw-call trim for boss bodies: the meshes that sit directly on one pivot
     group and share a material are baked (world transform → pivot space) and
     emitted as ONE mesh per material. A mesh the animation writes to (anything
     carrying userData.spin / orbit / shell / float, any InstancedMesh) is kept
     as-is, and meshes that live inside a child pivot are never pulled out of it,
     so leg/arm swings keep their geometry. Call it once per pivot group. */
  function plBakeStatic(group, skip) {
    const skipSet = new Set(skip || []);
    const buckets = new Map();
    const sources = [];
    group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    for (let i = 0; i < group.children.length; i++) {
      const o = group.children[i];
      if (!o.isMesh || skipSet.has(o) || o.isInstancedMesh || Array.isArray(o.material)) continue;
      if (!o.geometry || !o.geometry.attributes.position) continue;
      const ud = o.userData || {};
      if (ud.spin || ud.orbit !== undefined || ud.shell !== undefined || ud.float !== undefined) continue;
      let b = buckets.get(o.material);
      if (!b) { b = { items: [], cast: false, recv: false }; buckets.set(o.material, b); }
      b.items.push({ g: o.geometry, m: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
      if (o.castShadow) b.cast = true;
      if (o.receiveShadow) b.recv = true;
      sources.push(o);
    }
    const merged = [];
    buckets.forEach(function (b, mat) {
      const mesh = new THREE.Mesh(plMerge(b.items), mat);
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.recv;
      group.add(mesh);
      merged.push(mesh);
    });
    /* detach only the recorded sources — the merged meshes share their material
       keys, so a material-based filter here would delete the new geometry too */
    sources.forEach(function (o) { if (o.parent === group) group.remove(o); });
    return merged;
  }
  function buildIonicGolem() {
    const g = new THREE.Group(), rock=bossMat(0x344b63), edge=bossMat(0x6286a5), glow=bossMat(0x7be5ff,0x237eae), core=bossMat(0xd3f9ff,0x53c9ff);
    function M(geo,mat,x,y,z){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;g.add(m);return m;}
    M(new THREE.DodecahedronGeometry(.73,0),rock,0,1.45,0);
    M(new THREE.OctahedronGeometry(.30,0),core,0,1.48,.67);
    M(new THREE.BoxGeometry(1.08,.17,.77),edge,0,1.87,0);
    M(new THREE.DodecahedronGeometry(.37,0),edge,0,2.19,0);
    M(new THREE.BoxGeometry(.42,.075,.045),glow,0,2.20,.32);
    const parts={legs:[],arms:[]};
    [-1,1].forEach(sd=>{
      const leg=new THREE.Group();leg.position.set(sd*.38,.9,0);g.add(leg);parts.legs.push(leg);
      const shin=new THREE.Mesh(new THREE.DodecahedronGeometry(.30,0),rock);shin.scale.set(.8,1.3,.8);shin.position.y=-.36;leg.add(shin);
      const foot=new THREE.Mesh(new THREE.BoxGeometry(.52,.25,.72),edge);foot.position.set(0,-.71,.14);leg.add(foot);
      const arm=new THREE.Group();arm.position.set(sd*.82,1.70,0);g.add(arm);parts.arms.push(arm);
      const fist=new THREE.Mesh(new THREE.DodecahedronGeometry(.43,0),rock);fist.position.set(sd*.12,-.58,.05);arm.add(fist);
      const band=new THREE.Mesh(new THREE.TorusGeometry(.30,.07,6,12),glow);band.position.set(sd*.08,-.34,0);band.rotation.x=Math.PI/2;arm.add(band);
      M(new THREE.OctahedronGeometry(.20,0),glow,sd*.70,1.95,0);
    });
    const orbit=new THREE.Group();
    for(let i=0;i<4;i++){const m=new THREE.Mesh(new THREE.OctahedronGeometry(.15,0),i%2?core:glow);const a=i*Math.PI/2;m.position.set(Math.cos(a)*1.05,1.42,Math.sin(a)*1.05);orbit.add(m);}g.add(orbit);
    const ring=new THREE.Mesh(new THREE.RingGeometry(.84,.94,48),new THREE.MeshBasicMaterial({color:0x6fe7ff,transparent:true,opacity:.65,side:THREE.DoubleSide,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.05;g.add(ring);
    g.userData={parts:parts,orbit:orbit,ring:ring,height:2.6};return g;
  }
  function buildCovalentHydra() {
    const g=new THREE.Group(),skin=bossMat(0x255e57),scale=bossMat(0x4ca57d),glow=bossMat(0xa8ffd4,0x35b881),bone=bossMat(0xd2ecc2);
    function M(geo,mat,x,y,z,parent){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;(parent||g).add(m);return m;}
    const body=M(new THREE.SphereGeometry(.65,12,9),skin,0,.65,0);body.scale.set(1,1,1.5);
    for(let i=0;i<5;i++)M(new THREE.ConeGeometry(.12,.40,5),scale,0,1.13,-.55+i*.25).rotation.x=-.25;
    const heads=[];
    [-1,0,1].forEach((sd,i)=>{
      const neck=new THREE.Group();neck.position.set(sd*.45,.75,.15);g.add(neck);
      const n=M(new THREE.CylinderGeometry(.16,.25,.85,7),scale,0,.35,0,neck);n.rotation.z=-sd*.32;
      const h=M(new THREE.SphereGeometry(.27,10,8),skin,sd*.15,.84,.06,neck);h.scale.set(1,.8,1.2);
      M(new THREE.BoxGeometry(.26,.12,.30),scale,sd*.15,.78,.25,neck);
      [-1,1].forEach(eye=>M(new THREE.SphereGeometry(.038,6,5),glow,sd*.15+eye*.115,.90,.23,neck));
      [-1,1].forEach(sd2=>{const horn=M(new THREE.ConeGeometry(.055,.29,5),bone,sd*.15+sd2*.16,1.04,0,neck);horn.rotation.z=-sd2*.4;});
      heads.push(neck);
    });
    const parts={legs:[]};
    [-1,1].forEach(sd=>{const leg=new THREE.Group();leg.position.set(sd*.42,.55,.25);g.add(leg);M(new THREE.CylinderGeometry(.12,.18,.55,6),skin,0,-.25,0,leg);M(new THREE.BoxGeometry(.3,.13,.42),scale,0,-.54,.1,leg);parts.legs.push(leg);});
    const tail=M(new THREE.ConeGeometry(.25,1.25,7),skin,0,.64,-1.0);tail.rotation.x=-Math.PI/2;
    const ring=new THREE.Mesh(new THREE.RingGeometry(.82,.91,48),new THREE.MeshBasicMaterial({color:0x66efb2,transparent:true,opacity:.55,side:THREE.DoubleSide,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.05;g.add(ring);
    g.userData={parts:parts,heads:heads,ring:ring,height:2.0};return g;
  }
  function buildLatticeWarden() {
    /* Ionic cage guardian: a real cube-shaped lattice of eight ions with the
       twelve cube edges drawn in, alternating cations (bar) and anions (cage),
       and a small dim nucleus where the body would be. The first pass scattered
       the ions on a ring and drew eight radial spokes, which read as a plus sign
       rather than a crystal. Reading as a structure is the whole point: it must
       not look like the Golem at a distance. */
    const g=new THREE.Group(),cage=bossMat(0x1d4a75),bar=bossMat(0x8fd2f5),glow=bossMat(0xbfeaff,0x2e8fd0),core=bossMat(0xeaf9ff,0x1f6f9e);
    function M(geo,mat,x,y,z,parent){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;(parent||g).add(m);return m;}
    const shell=new THREE.Group();shell.position.y=1.62;g.add(shell);
    /* eight cube corners; half sit forward, half back, so the cube reads in 3D */
    const S=.86, C=[[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1],[-1,1,-1],[1,1,-1],[1,1,1],[-1,1,1]];
    const ions=[];
    C.forEach((c,i)=>{
      const ion=new THREE.Group();
      ion.position.set(c[0]*S,c[1]*S,c[2]*S);
      ion.userData.baseY=c[1]*S;   /* updateBoss bobs around this, not a flat ±.72 */
      shell.add(ion);ions.push(ion);
      const box=new THREE.Mesh(new THREE.BoxGeometry(.38,.38,.38),i%2?cage:bar);
      box.castShadow=true;ion.add(box);
      const dot=new THREE.Mesh(new THREE.OctahedronGeometry(.105,0),glow);
      dot.position.set(c[0]*.20,c[1]*.20,c[2]*.20);ion.add(dot);
    });
    /* the twelve edges: four along x, four along y, four along z */
    const EDGES=[[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    EDGES.forEach(e=>{
      const a=C[e[0]], b=C[e[1]];
      const ax=a[0]*S, ay=a[1]*S, az=a[2]*S, bx=b[0]*S, by=b[1]*S, bz=b[2]*S;
      const len=Math.hypot(bx-ax,by-ay,bz-az);
      const mid=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,len*.98,5),bar);
      mid.position.set((ax+bx)/2,(ay+by)/2,(az+bz)/2);
      /* aim the cylinder (default +Y) along the edge */
      mid.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),
        new THREE.Vector3(bx-ax,by-ay,bz-az).normalize());
      mid.castShadow=true;shell.add(mid);
    });
    /* A bare cage of eight ions photographed as empty scaffolding. A solid inner
       block gives the guardian mass, and the ions ring it the way anions ring a
       cation in a real lattice. Kept inside the cube so it never hides an ion. */
    const block=new THREE.Mesh(new THREE.BoxGeometry(.58,.58,.58),cage);
    block.castShadow=true;block.position.y=1.62;g.add(block);
    /* the glowing nucleus pokes out of the front face; parked at dead centre it
       would sit inside the block and never be drawn */
    const nucleus=M(new THREE.IcosahedronGeometry(.20,1),core,0,1.62,.30);
    /* No horizontal halo torus here: rotated flat it read as a flying-saucer
       disc cutting across the cube and hiding the front ions. The cube edges
       are the shape the player is meant to read. */
    const parts={legs:[],arms:[]};
    [-1,1].forEach(sd=>{
      const leg=new THREE.Group();leg.position.set(sd*.44,.92,0);g.add(leg);parts.legs.push(leg);
      M(new THREE.CylinderGeometry(.14,.20,.62,6),cage,0,-.30,0,leg);
      M(new THREE.BoxGeometry(.42,.20,.52),bar,0,-.68,.06,leg);
      const arm=new THREE.Group();arm.position.set(sd*.96,1.62,0);g.add(arm);parts.arms.push(arm);
      M(new THREE.CylinderGeometry(.11,.14,.86,6),cage,sd*.10,-.34,0,arm);
      const hand=M(new THREE.IcosahedronGeometry(.24,0),glow,sd*.14,-.82,0,arm);
      hand.scale.set(1,.8,1);
    });
    const ring=new THREE.Mesh(new THREE.RingGeometry(.92,.99,48),new THREE.MeshBasicMaterial({color:0x8fc6ff,transparent:true,opacity:.6,side:THREE.DoubleSide,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.05;g.add(ring);
    g.userData={parts:parts,shell:shell,ions:ions,nucleus:nucleus,ring:ring,height:2.7};return g;
  }
  function buildDelocalisedChimera() {
    /* Metallic guardian: a lean iron core trailed by a cloud of drifting
       electron orbs — the sea itself is the weapon. */
    const g=new THREE.Group(),steel=bossMat(0x4a5560),edge=bossMat(0x8d9aa8),glow=bossMat(0xffe27a,0xc9a233),eye=bossMat(0xfff8d0,0xffe066);
    function M(geo,mat,x,y,z,parent){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;(parent||g).add(m);return m;}
    const torso=M(new THREE.CylinderGeometry(.52,.72,.92,8),steel,0,1.50,0);
    torso.rotation.z=Math.PI/2;torso.rotation.y=Math.PI/2;torso.rotation.order='YZX';
    M(new THREE.SphereGeometry(.44,10,8),edge,0,1.60,.10).scale.set(1,.92,1.05);
    M(new THREE.BoxGeometry(.86,.16,.30),steel,0,1.98,0);
    const head=M(new THREE.DodecahedronGeometry(.34,0),steel,0,2.28,.06);
    head.scale.set(1,.86,1.1);
    [-1,1].forEach(sd=>M(new THREE.SphereGeometry(.055,6,5),eye,sd*.13,2.31,.30));
    [-1,1].forEach(sd=>{const h=M(new THREE.ConeGeometry(.075,.42,5),edge,sd*.20,2.55,-.04);h.rotation.z=-sd*.30;});
    const parts={legs:[],arms:[]};
    [-1,1].forEach(sd=>{
      const leg=new THREE.Group();leg.position.set(sd*.34,1.02,0);g.add(leg);parts.legs.push(leg);
      M(new THREE.CylinderGeometry(.135,.10,.60,6),steel,0,-.30,0,leg);
      M(new THREE.BoxGeometry(.34,.16,.56),edge,0,-.62,.10,leg);
      const arm=new THREE.Group();arm.position.set(sd*.62,1.78,0);g.add(arm);parts.arms.push(arm);
      M(new THREE.CylinderGeometry(.10,.12,.88,6),steel,sd*.16,-.36,0,arm);
      const claw=M(new THREE.ConeGeometry(.13,.40,5),edge,sd*.22,-.86,.06,arm);claw.rotation.x=Math.PI;
    });
    /* the delocalised electron sea: orbs orbiting the torso */
    const sea=new THREE.Group();sea.position.y=1.55;g.add(sea);
    const orbs=[];
    for(let i=0;i<10;i++){
      const a=i*Math.PI*2/10, r=.95+((i%3)*.22);
      const m=new THREE.Mesh(new THREE.SphereGeometry(.105,7,6),glow);
      m.position.set(Math.cos(a)*r, Math.sin(i*1.7)*.38, Math.sin(a)*r);
      sea.add(m);orbs.push(m);
    }
    const ring=new THREE.Mesh(new THREE.RingGeometry(.86,.94,48),new THREE.MeshBasicMaterial({color:0xffd35a,transparent:true,opacity:.58,side:THREE.DoubleSide,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.05;g.add(ring);
    g.userData={parts:parts,sea:sea,orbs:orbs,ring:ring,height:2.9};return g;
  }
  function buildMolecularColossus() {
    /* Covalent guardian: a heavy body studded with shared-pair dumbbells that
       visibly detach when it splits into molecules. */
    const g=new THREE.Group(),mass=bossMat(0x3f6b3a),bark=bossMat(0x6f9a5c),glow=bossMat(0xd6ff9a,0x74bc3f);
    function M(geo,mat,x,y,z,parent){const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.castShadow=true;(parent||g).add(m);return m;}
    const trunk=M(new THREE.SphereGeometry(.86,12,10),mass,0,1.42,0);trunk.scale.set(1.05,1.12,.92);
    M(new THREE.CylinderGeometry(.62,.78,.50,9),bark,0,2.10,0);
    const head=M(new THREE.DodecahedronGeometry(.46,0),mass,0,2.52,.04);
    head.scale.set(1,.9,1.02);
    [-1,1].forEach(sd=>M(new THREE.SphereGeometry(.07,6,5),glow,sd*.17,2.57,.36));
    M(new THREE.BoxGeometry(.30,.09,.10),glow,0,2.40,.40);
    const parts={legs:[],arms:[]};
    [-1,1].forEach(sd=>{
      const leg=new THREE.Group();leg.position.set(sd*.46,.98,0);g.add(leg);parts.legs.push(leg);
      M(new THREE.CylinderGeometry(.20,.26,.70,7),mass,0,-.34,0,leg);
      M(new THREE.BoxGeometry(.50,.24,.66),bark,0,-.74,.10,leg);
      const arm=new THREE.Group();arm.position.set(sd*.94,1.86,0);g.add(arm);parts.arms.push(arm);
      M(new THREE.CylinderGeometry(.16,.20,1.02,7),mass,sd*.16,-.42,0,arm);
      M(new THREE.DodecahedronGeometry(.30,0),bark,sd*.24,-.98,.04,arm);
    });
    /* simple-molecule studs: each "dumbbell" hold is now a real molecule drawn
       ball-and-stick, so the fourth structure class is visible in the world and not
       only in the preview page. Angles come from the geometry itself:
         H2O  — bent, H–O–H = 104.5°  (lobes at ±52.25° from the +y axis)
         CO2  — linear, O=C=O = 180°   (lobes on the ±x axis)
         CH4  — tetrahedral, H–C–H = 109.5° (lobes at the cube corners (1,1,1)…)
       The animation contract is unchanged: updateBoss() spins `userData.dumbbells`
       around Y and wobbles Z, so each hold is still one Group of rigid children. */
    const O_RED=0xd9483b,H_WHITE=0xf2f4f6,C_GREY=0x2b3036,STICK=0x8f9aa6;
    const oMat=bossMat(O_RED,0x5a120c),hMat=bossMat(H_WHITE,0x6a6f76),cMat=bossMat(C_GREY,0x0c0e12),stickMat=bossMat(STICK,0x20262c);
    /* build one ball-and-stick molecule inside `hold` from a list of
       {el, r, p:[x,y,z]} atoms and [i,j] bonds; merged per element + one stick mesh */
    const ballGeo=(r,x,y,z)=>new THREE.SphereGeometry(r,10,8).applyMatrix4(new THREE.Matrix4().makeTranslation(x,y,z));
    const strutGeo=(a,b,rad)=>{const d=new THREE.Vector3().subVectors(b,a),len=d.length();const m=new THREE.Matrix4();
      m.makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.clone().normalize()));
      m.setPosition(a.x+d.x*.5,a.y+d.y*.5,a.z+d.z*.5);
      return new THREE.CylinderGeometry(rad,rad,len,7,1,false).applyMatrix4(m);};
    const molecule=(hold,atoms,bonds,sr)=>{
      const by={};
      atoms.forEach(a=>{(by[a.el]=by[a.el]||[]).push(ballGeo(a.r,a.p[0],a.p[1],a.p[2]));});
      Object.keys(by).forEach(el=>{const mesh=new THREE.Mesh(plMerge(by[el].map(g=>({g}))),el==='O'?oMat:el==='H'?hMat:cMat);mesh.castShadow=true;hold.add(mesh);});
      if(bonds.length){const sticks=bonds.map(b=>strutGeo(new THREE.Vector3().fromArray(atoms[b[0]].p),new THREE.Vector3().fromArray(atoms[b[1]].p),sr));
        const sm=new THREE.Mesh(plMerge(sticks.map(g=>({g}))),stickMat);sm.castShadow=true;hold.add(sm);}
    };
    const H2O=(()=>{const half=104.5/2*Math.PI/180,bl=.30;return {atoms:[{el:'O',r:.20,p:[0,0,0]},{el:'H',r:.13,p:[Math.sin(half)*bl,Math.cos(half)*bl,0]},{el:'H',r:.13,p:[-Math.sin(half)*bl,Math.cos(half)*bl,0]}],bonds:[[0,1],[0,2]]};})();
    const CO2={atoms:[{el:'C',r:.17,p:[0,0,0]},{el:'O',r:.20,p:[.40,0,0]},{el:'O',r:.20,p:[-.40,0,0]}],bonds:[[0,1],[0,2]]};
    const CH4=(()=>{const q=.22;return {atoms:[{el:'C',r:.18,p:[0,0,0]},{el:'H',r:.12,p:[q,q,q]},{el:'H',r:.12,p:[q,-q,-q]},{el:'H',r:.12,p:[-q,q,-q]},{el:'H',r:.12,p:[-q,-q,q]}],bonds:[[0,1],[0,2],[0,3],[0,4]]};})();
    const dumbbells=[];
    /* [x, y, z, scale, molecule] — the crown is H2O, the shoulders CH4, the chest
       and back are CO2, so every glance shows all three shapes. */
    [[0,3.10,0,1.25,H2O],[-.80,2.32,-.30,1.0,CH4],[.82,2.28,.28,1.0,CH4],[0,1.32,-.92,1.0,CO2],[0,1.26,.94,1.0,CO2]].forEach(cfg=>{
      const hold=new THREE.Group();hold.position.set(cfg[0],cfg[1],cfg[2]);hold.scale.setScalar(cfg[3]);g.add(hold);
      molecule(hold,cfg[4].atoms,cfg[4].bonds,cfg[4]===CO2?.045:.05);
      dumbbells.push(hold);
    });
    const ring=new THREE.Mesh(new THREE.RingGeometry(.96,1.06,48),new THREE.MeshBasicMaterial({color:0x9be86a,transparent:true,opacity:.58,side:THREE.DoubleSide,depthWrite:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.05;g.add(ring);
    g.userData={parts:parts,dumbbells:dumbbells,ring:ring,height:3.0};return g;
  }
  function buildBossModel(id) {
    if (id === 'golem') return buildIonicGolem();
    if (id === 'hydra') return buildCovalentHydra();
    if (id === 'warden') return buildLatticeWarden();
    if (id === 'chimera') return buildDelocalisedChimera();
    if (id === 'colossus') return buildMolecularColossus();
    return buildRiftTyrant();
  }
  function spawnBoss(variant, x, z) {
    const id = variant || 'tyrant';
    const existing=bossEnemies.find(e=>e.bossId===id&&e.alive);
    if(existing)return existing;
    if(id==='tyrant' && bossEnemy && bossEnemy.bossId==='tyrant')return bossEnemy;
    /* A reprised guardian must not leave its dead twin in the roster or the HUD
       would list the same boss twice. */
    for(let i=bossEnemies.length-1;i>=0;i--){ if(bossEnemies[i].bossId===id && !bossEnemies[i].alive) bossEnemies.splice(i,1); }
    const D=BOSS_VARIANTS[id]||BOSS_VARIANTS.tyrant;
    const CP=bossCopy(id);
    const group=buildBossModel(id);
    group.scale.setScalar(D.scale);
    const bx=Number.isFinite(x)?x:D.x,bz=Number.isFinite(z)?z:D.z;
    group.position.set(bx,heightAt(bx,bz),bz);scene.add(group);
    const en={id:'boss-'+id,boss:true,bossId:id,trialFamily:D.family||'ionic',trialColor:D.color,
      type:{id:'boss-'+id,name:CP.name,zh:CP.zh,hp:D.hp,speed:D.speed,damage:D.damage,score:D.score,gold:D.gold,scale:D.scale},
      group:group,hp:D.hp,maxHp:D.hp,alive:true,respawn:0,hitFlash:0,bob:Math.random()*6.28,homeX:bx,homeZ:bz,state:'idle',atkCd:1.5,telegraph:0,cast:0,phase:0,bodyRadius:1.15*D.scale*0.6,
      charge:{t:0,dx:0,dz:0}, spiral:{left:0,t:0,ang:0}};
    enemies.push(en);bossEnemies.push(en);if(id==='tyrant'||!bossEnemy)bossEnemy=en;return en;
  }
  function spawnBossEncounter(variant,x,z){return spawnBoss(variant,x,z);}
  function bossAlive() { return bossEnemies.some(e=>e.bossId==='tyrant'&&e.alive); }

  /* ---------- boss hazards: delayed ground damage that the player must leave ---------- */
  const bossHazards = [];
  function bossHazard(x, z, radius, delay, dmg, color) {
    bossHazards.push({ x: x, z: z, r: radius, t: delay, delay: delay, dmg: dmg, color: color });
    addFxRing(x, heightAt(x, z) + 0.05, z, color, radius, delay);
  }
  function updateBossHazards(dt) {
    for (let i = bossHazards.length - 1; i >= 0; i--) {
      const h = bossHazards[i];
      h.t -= dt;
      if (h.t > 0) continue;
      const d = Math.hypot(player.position.x - h.x, player.position.z - h.z);
      if (d <= h.r && dashIFrames <= 0 && combatHooks.onHurt) combatHooks.onHurt({ type: { damage: h.dmg } }, h.dmg);
      for (let k = 0; k < 10; k++) {
        const a = k * Math.PI / 5;
        addFxSpark(h.x + Math.cos(a) * h.r * 0.7, heightAt(h.x, h.z) + 0.4, h.z + Math.sin(a) * h.r * 0.7, h.color, 2.0);
      }
      bossHazards.splice(i, 1);
    }
  }
  /* A shot in an arbitrary direction, so a boss can fan or spiral instead of
     always aiming dead at the player. Same array and collision path as the
     regular enemy shots, so it is blocked by walls just the same. */
  function spawnBossShot(g, ang, dmg, color, speed, life) {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 0), new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.95, toneMapped: false }));
    mesh.position.set(g.position.x, g.position.y + 1.35, g.position.z);
    scene.add(mesh);
    const sp = speed || 11.0;
    enemyShots.push({ mesh: mesh, vx: Math.sin(ang) * sp, vz: Math.cos(ang) * sp, life: life || 2.4, damage: dmg, owner: 'boss' });
  }
  /* Colossus adds: a couple of real field enemies so the summon is a fight,
     not decoration. They count as ordinary kills for rewards. */
  function spawnBossAdd(x, z) {
    if (typeof ENEMY_TYPES === 'undefined' || !combatEnabled) return;
    const pick = ['wisp', 'stalker', 'husk'][Math.floor(Math.random() * 3)];
    const type = ENEMY_TYPES.find(t => t.id === pick) || ENEMY_TYPES[0];
    const group = buildEnemy(type.id);
    group.position.set(x, heightAt(x, z), z);
    scene.add(group);
    enemies.push({ id: 'add' + Math.floor(Math.random() * 1e6), add: true, type: type, group: group, hp: type.hp, maxHp: type.hp, alive: true, respawn: 0, hitFlash: 0, bob: Math.random() * 6.28, bodyRadius: 0.52 * (type.scale || 1), bodyScale: type.scale || 1, homeX: x, homeZ: z, state: 'chase', atkCd: 0.5 + Math.random() * 0.5 });
    addFxRing(x, heightAt(x, z) + 0.05, z, 0x9be86a, 2.2, 0.45);
  }

  /* Each guardian resolves its telegraph into a DIFFERENT attack. This is the
     whole point of having six: the player learns six answers, not one dodge. */
  function fireBossAttack(en, D, dx, dz, dist) {
    const g = en.group, ang = Math.atan2(dx, dz);
    const dmg = en.type && en.type.damage ? en.type.damage : 18;
    if (D.atk === 'slam') {
      /* GOLEM — radial shockwave at its feet. Answer: walk out of the ring. */
      const radius = D.reach;
      addFxRing(g.position.x, g.position.y + .05, g.position.z, D.color, radius, .5);
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; addFxSpark(g.position.x + Math.cos(a) * radius * .55, g.position.y + .35, g.position.z + Math.sin(a) * radius * .55, D.color, 1.6); }
      if (dist <= radius && dashIFrames <= 0 && combatHooks.onHurt) combatHooks.onHurt(en, dmg);
    } else if (D.atk === 'volley') {
      /* HYDRA — three travelling bolts in a fan. Answer: strafe sideways. */
      for (let i = -1; i <= 1; i++) spawnBossShot(g, ang + i * 0.26, Math.round(dmg * 0.8), D.color, 12.0, 2.2);
      for (let i = 0; i < 3; i++) addFxBolt(g.position.x, g.position.y + 2.3, g.position.z, g.position.x + Math.sin(ang + (i - 1) * .26) * Math.min(dist, 9), g.position.y + 1, g.position.z + Math.cos(ang + (i - 1) * .26) * Math.min(dist, 9), D.color);
    } else if (D.atk === 'charge') {
      /* TYRANT — locks a line and gores through it. Answer: dash across it. */
      en.charge.t = 0.9; en.charge.dx = dx / dist; en.charge.dz = dz / dist;
      addFxBolt(g.position.x, g.position.y + 1.4, g.position.z, g.position.x + en.charge.dx * 12, g.position.y + 1.4, g.position.z + en.charge.dz * 12, D.color);
    } else if (D.atk === 'cage') {
      /* WARDEN — seals a shrinking cell around the player. Answer: break out
         before it closes; the damage lands where the player STOOD. */
      bossHazard(player.position.x, player.position.z, 3.4, 0.85, Math.round(dmg * 1.1), D.color);
      g.userData.ring && (g.userData.ring.visible = true);
    } else if (D.atk === 'spiral') {
      /* CHIMERA — a rotating spray of electron orbs. Answer: weave between
         them rather than backing straight off. */
      en.spiral.left = 10; en.spiral.t = 0; en.spiral.ang = ang;
    } else if (D.atk === 'summon') {
      /* COLOSSUS — splits off two molecules and stomps. Answer: clear the adds
         (they are the chemistry lesson) instead of face-tanking. */
      const ring = 3.2;
      for (let i = 0; i < 2; i++) { const a = ang + Math.PI * (i ? 1.5 : 0.5); spawnBossAdd(g.position.x + Math.sin(a) * ring, g.position.z + Math.cos(a) * ring); }
      bossHazard(g.position.x, g.position.z, D.reach * 0.9, 0.5, Math.round(dmg * 0.85), D.color);
    }
  }

  function updateBoss(dt) {
    bossEnemies.forEach(en=>{
      if(!en.alive)return;
      const g=en.group,D=BOSS_VARIANTS[en.bossId]||BOSS_VARIANTS.tyrant,px=player.position.x,pz=player.position.z;
      const dx=px-g.position.x,dz=pz-g.position.z,dist=Math.hypot(dx,dz)||.001;
      /* travelling attacks that outlive the telegraph */
      if(en.spiral.left>0){
        en.spiral.t-=dt;
        if(en.spiral.t<=0){
          en.spiral.t=0.11;en.spiral.left--;
          /* Fire on the current angle FIRST, then advance the sweep. Advancing
             before firing sent the opening orb 24 degrees wide, so at six metres
             the whole volley sailed past the player and the attack did nothing. */
          spawnBossShot(g,en.spiral.ang,Math.round((en.type.damage||15)*0.6),D.color,9.5,2.0);
          en.spiral.ang+=0.42;
        }
      }
      if(en.charge.t>0){
        en.charge.t-=dt;
        const step=D.speed*3.4*dt;
        const safe=moveMob(en,g.position.x+en.charge.dx*step,g.position.z+en.charge.dz*step);
        if(townDistance(safe[0],safe[1])>1){g.position.x=safe[0];g.position.z=safe[1];}
        if(en.charge.t%0.08<dt)addFxSpark(g.position.x,g.position.y+1.2,g.position.z,D.color,1.4);
        if(dist<2.0&&dashIFrames<=0&&combatHooks.onHurt){combatHooks.onHurt(en,Math.round(en.type.damage*1.3));en.charge.t=0;}
      }
      if(en.state==='telegraph'){
        en.cast-=dt;en.phase+=dt;
        if(g.userData.ring){g.userData.ring.visible=true;g.userData.ring.material.opacity=.35+Math.abs(Math.sin(elapsed*20))*.55;g.userData.ring.scale.setScalar(1+(1-en.cast/en.telegraph)*1.8);}
        if(g.userData.parts&&g.userData.parts.arms)g.userData.parts.arms.forEach(a=>a.rotation.x=-1.4*Math.min(1,en.phase/Math.max(.3,en.telegraph*.7)));
        if(g.userData.shell)g.userData.shell.rotation.y+=dt*2.4;
        if(g.userData.sea)g.userData.sea.rotation.y+=dt*3.2;
        if(en.cast<=0){
          en.state='recover';en.atkCd=D.rec||2.4;en.phase=0;
          fireBossAttack(en,D,dx,dz,dist);
          if(g.userData.parts&&g.userData.parts.arms)g.userData.parts.arms.forEach(a=>a.rotation.x=0);
        }
      }else if(en.state==='recover'){
        en.atkCd-=dt;if(en.atkCd<=0)en.state=dist<D.range?'chase':'idle';
        if(g.userData.ring)g.userData.ring.material.opacity=.16;
      }else if(dist<D.range){
        g.rotation.y=Math.atan2(dx,dz);en.atkCd-=dt;
        if(dist>D.reach*.72){en.state='chase';const sp=D.speed*(en.bindTimer>0?.32:1)*dt;const safe=moveMob(en,g.position.x+dx/dist*sp,g.position.z+dz/dist*sp);if(townDistance(safe[0],safe[1])>1){g.position.x=safe[0];g.position.z=safe[1];}}
        else {en.state='attack';if(en.atkCd<=0){en.state='telegraph';en.telegraph=D.tel||.82;en.cast=en.telegraph;en.phase=0;addFxRing(g.position.x,g.position.y+.06,g.position.z,D.color,1.2,.3);}}
      }else en.state='idle';
      g.position.y=heightAt(g.position.x,g.position.z)+(D.float||0);
      if(g.userData.shards){g.userData.shards.rotation.y+=dt*.9;g.userData.shards.position.y=Math.sin(elapsed*1.6)*.1;}
      if(g.userData.orbit)g.userData.orbit.rotation.y+=dt*.8;
      if(g.userData.sea)g.userData.sea.rotation.y+=dt*1.1;
      if(g.userData.ions)g.userData.ions.forEach((io,i)=>{io.position.y=(io.userData.baseY||0)+Math.sin(elapsed*1.5+i)*.06;});
      if(g.userData.dumbbells)g.userData.dumbbells.forEach((db,i)=>{db.rotation.y+=dt*(.5+i*.18);db.rotation.z=Math.sin(elapsed*1.1+i)*.18;});
      if(g.userData.heads)g.userData.heads.forEach((h,i)=>{h.rotation.z=Math.sin(elapsed*1.8+i*1.9)*.12;h.rotation.x=Math.sin(elapsed*2.1+i)*.08;});
      const moving=en.state==='chase'||en.charge.t>0;(g.userData.parts&&g.userData.parts.legs||[]).forEach((leg,i)=>{leg.rotation.x=moving?Math.sin(elapsed*6+i*Math.PI)*.35:leg.rotation.x*.88;});
    });
  }
  function bossInfo() {
    const active=bossEnemy||bossEnemies[0];if(!active)return null;
    return {name:active.type.name,hp:Math.max(0,active.hp),maxHp:active.maxHp,alive:active.alive,x:active.group.position.x,z:active.group.position.z,state:active.state,variant:active.bossId,total:bossEnemies.length};
  }
  function getBosses(){
    return bossEnemies.map(e=>{
      const D=BOSS_VARIANTS[e.bossId]||BOSS_VARIANTS.tyrant;
      const CP=bossCopy(e.bossId);
      return {id:e.bossId,name:CP.name,zh:CP.zh,hp:Math.max(0,e.hp),maxHp:e.maxHp,alive:e.alive,state:e.state,cast:e.cast||0,x:e.group.position.x,z:e.group.position.z,
        family:D.family||'ionic',tel:D.tel||0.82,atk:D.atk||'slam',
        tell:CP.tell?{en:CP.tell,zh:CP.tellZh}:null};
    });
  }

  /* ---------- combat public helpers ---------- */
  function setCombatEnabled(enabled) {
    combatEnabled = enabled;
    enemies.forEach(enemy => { enemy.group.visible = enabled && enemy.alive && !enemy._trialHidden; });
    if (enabled && enemies.length === 0) spawnEnemies();
    if (!enabled) {
      attackAnim = null;
      shakeT = 0;
      for (let i = fx.length - 1; i >= 0; i--) removeFx(i);
    }
  }
  function setCombatHooks(h) { combatHooks = h || {}; }
  function getEnemies() { return enemies.map(e => ({ id: e.id, type: e.type.id, family: e.trialFamily || null, hp: e.hp, maxHp: e.maxHp, alive: e.alive, bind: e.bindTimer || 0, telegraph: e.telegraph || 0, add: !!e.add, x: e.group.position.x, z: e.group.position.z })); }

  /* ---------- minimap ---------- */
  /* 以玩家為中心的局部地圖：解決「全世界壓縮太多、要手動放大先睇到」嘅問題。
     放大倍率由 MM_VIEW 控制（數值越小＝越近、越大越清晰）。目標在視野外時，
     於地圖邊緣畫方向箭頭，玩家永遠知道往哪走。 */
  const MMW = 360;
  const MM_VIEW = 130;              // 可視半徑（世界單位）；130 約涵蓋一個分區
  const MM_HALF = MMW / 2;
  function drawMinimap(playerPos, camYaw, allNodes, doneSet, target, wpUnlocked) {
    const ctx = MAP_C.getContext('2d');
    ctx.clearRect(0, 0, MMW, MMW);
    const sc = MM_HALF / MM_VIEW;                        // 世界單位 → 像素
    const toMap = (x, z) => [MM_HALF + (x - playerPos.x) * sc, MM_HALF + (z - playerPos.z) * sc];
    const px = MM_HALF, py = MM_HALF;                    // 玩家固定在中心

    ctx.save();
    ctx.beginPath(); ctx.arc(MM_HALF, MM_HALF, MM_HALF - 3, 0, Math.PI * 2); ctx.clip();

    /* 底色 */
    ctx.fillStyle = 'rgba(18,30,34,.55)';
    ctx.fillRect(0, 0, MMW, MMW);

    /* 分區色塊 + 代號 */
    const zc = { A: 'rgba(120,170,210,.34)', B: 'rgba(90,160,105,.36)', C: 'rgba(130,132,140,.36)', D: 'rgba(120,95,180,.38)' };
    for (const k in ZONES) {
      const Z = ZONES[k];
      const [mx, my] = toMap(Z.cx, Z.cz);
      ctx.fillStyle = zc[k];
      ctx.beginPath(); ctx.arc(mx, my, 78 * sc, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.22)';
      ctx.font = '700 26px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(k, mx, my);
    }
    const [townX, townY] = toMap(TOWN.left, TOWN.back);
    const townWidth = (TOWN.right - TOWN.left) * sc, townHeight = (TOWN.front - TOWN.back) * sc;
    ctx.fillStyle = 'rgba(224,193,137,.22)';
    ctx.fillRect(townX, townY, townWidth, townHeight);
    ctx.strokeStyle = 'rgba(245,213,150,.8)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(townX, townY, townWidth, townHeight);

    /* 任務節點 */
    allNodes.forEach(n => {
      const [mx, my] = toMap(n.x, n.z);
      if (mx < -20 || mx > MMW + 20 || my < -20 || my > MMW + 20) return;
      const isDone = doneSet.has(n.id);
      const rr = n.main ? 6.4 : 4.4;
      let col = '#a99ff0';
      if (isDone) col = 'rgba(110,140,130,.6)';
      else if (n.type === 'npc') col = '#4fd6a4';
      else if (n.type === 'chest') col = '#ffc85f';
      else if (n.type === 'guild') col = '#6fb8e8';
      else if (n.type === 'shop') col = '#ff9d5c';
      ctx.beginPath(); ctx.arc(mx, my, rr, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
      if (n.main && !isDone) {
        ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 2; ctx.stroke();
        ctx.beginPath(); ctx.arc(mx, my, rr + 4, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1.4; ctx.stroke();
      } else if (!isDone) {
        ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1.2; ctx.stroke();
      }
    });

    /* 傳送錨點 */
    if (typeof WAYPOINTS !== 'undefined') {
      WAYPOINTS.forEach(function (w) {
        const m = toMap(w.x, w.z);
        if (m[0] < -20 || m[0] > MMW + 20 || m[1] < -20 || m[1] > MMW + 20) return;
        const on = wpUnlocked && wpUnlocked.has(w.id);
        ctx.save(); ctx.translate(m[0], m[1]); ctx.rotate(Math.PI / 4);
        ctx.beginPath(); ctx.rect(-5, -5, 10, 10);
        ctx.fillStyle = on ? '#7fe8e0' : 'rgba(120,142,152,.65)'; ctx.fill();
        ctx.strokeStyle = on ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.3)';
        ctx.lineWidth = 1.6; ctx.stroke(); ctx.restore();
      });
    }

    /* 目標：視野內畫路線＋脈衝圈；視野外在邊緣畫方向箭頭 */
    if (target) {
      const [tx, ty] = toMap(target.x, target.z);
      const dx = tx - px, dy = ty - py;
      const dist = Math.hypot(dx, dy);
      if (dist <= MM_HALF - 26) {
        ctx.save();
        ctx.setLineDash([7, 6]);
        ctx.strokeStyle = 'rgba(143,240,200,.8)'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke();
        ctx.restore();
        const pulse = 12 + Math.sin(performance.now() / 320) * 3;
        ctx.strokeStyle = 'rgba(143,240,200,.95)'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.arc(tx, ty, pulse, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(tx, ty, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#eafff7'; ctx.fill();
      } else {
        const a = Math.atan2(dy, dx), er = MM_HALF - 26;
        const ex = px + Math.cos(a) * er, ey = py + Math.sin(a) * er;
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(a);
        ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-8, -8); ctx.lineTo(-8, 8);
        ctx.closePath();
        ctx.fillStyle = 'rgba(143,240,200,.95)'; ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1.4; ctx.stroke();
        ctx.restore();
      }
    }

    /* 玩家（中心，白色三角隨視角旋轉） */
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-camYaw);
    ctx.beginPath();
    ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(0, 4.5); ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.restore();

    ctx.restore();   // 解除圓形裁剪

    /* 邊框 + 指北 */
    ctx.beginPath(); ctx.arc(MM_HALF, MM_HALF, MM_HALF - 3, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.fillStyle = 'rgba(220,240,232,.9)';
    ctx.font = '700 16px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText('N', MM_HALF, 22);
    ctx.textAlign = 'left';
  }

  let lastT = 0;
  function update(dt, totalTime) {
    elapsed = totalTime;
    if (playerWardT > 0) playerWardT = Math.max(0, playerWardT - dt);
    if (hitStopT > 0) { hitStopT = Math.max(0, hitStopT - dt); dt *= 0.08; }
    if (windmillRotor) windmillRotor.rotation.z = totalTime * 0.32;
    if (scene.userData.grassWindTime) scene.userData.grassWindTime.value = totalTime;
    if (!locked) movePlayer(dt);
    updateElementTrail(dt);
    updateCharacterAura(dt);
    updateBondTrial(dt, totalTime);
    updateCombat(dt);
    /* effects must keep animating even when combat is switched off, otherwise a
       half-played swing or spark freezes on screen */
    updateFx(dt);
    updateSkillProjectiles(dt);
    updatePlayerArrows(dt);
    updateEnemyShots(dt);
    updateCamera(dt);
    updateBeacon(totalTime);
    updateWaypoints(totalTime);
    if (sky) sky.position.copy(camera.position);
    if (fireflies) {
      const pos = fireflies.geometry.attributes.position;
      for (let i = 0; i < ffBase.length; i += 3) {
        const b = ffBase[i], t2 = totalTime * 0.7 + i * 0.37;
        pos.array[i] = b[0] + Math.sin(t2) * 1.6;
        pos.array[i + 1] = b[1] + Math.sin(t2 * 1.3) * 0.8;
        pos.array[i + 2] = b[2] + Math.cos(t2 * 0.9) * 1.6;
      }
      pos.needsUpdate = true;
    }
    updateZoneAndFog(dt);
    animateMarkers(totalTime);
    if (window.Ambient) window.Ambient.update(dt, totalTime);
    renderer.render(scene, camera);
  }

  return {
    init, update, drawMinimap, heightAt, zoneKeyAt, nearestNode,
    setLocked, isLocked, setNodeState, clearKeys, requestLock, relock, setBeacon, BEACON_CFG,
    setInteractHandler, setPrimaryHandler, isTouchMode: function () { return touchMode; },
    /* Which look controls actually work here: 'locked' | 'dragging' | 'touch'.
       The training banner reads it so it never instructs a control the browser
       refused to give us. */
    onLockState, getLockState,
    setWaypointState, teleportTo,
  /* QA hook: the same look the mesh builder uses, so a probe can prove the 41
     third-pass NPCs are not all clones of n1. */
  nodeLook: lookFor,
    /* combat API */
    setCombatEnabled, setCombatHooks, spawnEnemies, getEnemies,
    performAttack, performSkill, dashPlayer, dashState, equipWeapon, applyCharacterLook, characterSwitchFlare,
    get wardTime() { return playerWardT; }, addWard: (s) => { playerWardT = Math.max(playerWardT, s); }, get enemyShotCount() { return enemyShots.length; }, get enemyShots() { return enemyShots.map(s2 => ({ x: s2.mesh.position.x, z: s2.mesh.position.z, dmg: s2.damage })); }, spawnArrow: spawnPlayerArrow, get arrowCount() { return arrows.length; },
    startBondTrial, stopBondTrial, setBondTrialHooks, getBondTrialState,
    setParty, spawnBoss, spawnBossEncounter, bossAlive, bossInfo, getBosses,
    /* debug helper: drop one enemy of a given type in front of the player */
    spawnEnemyOfType: function (typeId, x, z) {
      const type = (typeof ENEMY_TYPES !== 'undefined') && ENEMY_TYPES.find(t => t.id === typeId);
      if (!type) return null;
      const group = buildEnemy(typeId);
      const px = Number.isFinite(x) ? x : player.position.x;
      const pz = Number.isFinite(z) ? z : player.position.z - 6;
      group.position.set(px, heightAt(px, pz), pz);
      scene.add(group);
      enemies.push({ id: 'dbg-' + typeId, type: type, group: group, hp: type.hp, maxHp: type.hp, alive: true, respawn: 0, hitFlash: 0, bob: Math.random() * 6.28, homeX: px, homeZ: pz, state: 'idle', atkCd: 0 });
      return group;
    },
    /* shop artwork: real 3D renders, cached */
    shopThumb: function (kind, id) {
      try {
        if (kind === 'gear') return weaponThumb(id);
        if (kind === 'characters') return characterThumb(id);
      } catch (e) { /* no thumb */ }
      return '';
    },
    skinSwatch: function (id) { return skinSwatch(id); },
    get combatState() { return { weapon: weaponId, character: charId, skin: skinId, enabled: combatEnabled }; },
    get scene() { return scene; },
    get townBounds() { return { ...TOWN }; },
    get camera() { return camera; },
    get renderer() { return renderer; },
    get player() { return player; },
    get nodes() { return nodes; },
    /* debug/QA: lets a probe detect props that overlap each other or a quest node */
    get colliders() { return colliders; },
    get zoneNow() { return zoneNow; },
    get companions() { return companions; },
    /* debug/QA: lets a probe measure that effects actually spawned */
    /* debug/QA: lets a probe confirm each guardian fires its own hazard shape */
    get bossHazards() { return bossHazards.map(h => ({ x: h.x, z: h.z, r: h.r, t: h.t })); },
    get fxCount() { return fx.length; },
    get projectileCount() { return projectiles.length; },
    get arrowCount() { return arrows.length; },
    spawnArrow: spawnPlayerArrow,
    get attackState() { return attackAnim ? { type:attackAnim.attackType, t:attackAnim.t, duration:attackAnim.duration } : null; },
    get fxKinds() { const k = {}; fx.forEach(f => { k[f.kind] = (k[f.kind] || 0) + 1; }); return k; },
    /* debug/QA: lets a probe see exactly which effects a single cast added */
    fxSince: (n) => fx.slice(n),
    get sceneCount() { return scene.children.length; },
    get objectCount() { let n = 0; scene.traverse(o => { if (o.isMesh) n++; }); return n; },
    get yaw() { return yaw; },
    /* QA/screenshot helper: aim the orbit camera without faking input events. */
    faceAt: (y, p) => { yaw = y; if (p !== undefined) pitch = p; },
    set onZoneChange(fn) { onZoneChange = fn; },
    get keys() { return keys; }
  };
})();
