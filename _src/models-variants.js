/* ============================================================
   models-variants.js — Phase 1b: alternative bond-enemy + academy models
   v1 = original (PreviewModels.build). v2 / v3 = new takes.
   Elara is intentionally NOT included (user froze the player model).
   Pure procedural geometry, no external assets, no game logic.

   Every bond-enemy variant now carries the structure motif of its family,
   so the four classes of structure entity read at a glance (FR-CB-01):
     ionic      v2 / v3  — red cation / blue anion checkerboard + links
     covalent   v2 / v3  — diamond tetrahedral network / graphite sheets
     metallic   v2 / v3  — cation array inside a flowing electron sea
     molecule   v2 / v3  — H2O bent 104.5° / CO2 linear 180° + CH4 109.5°
   ============================================================ */
(function (global) {
  'use strict';
  var PM = global.PreviewModels; if (!PM) { global.PreviewVariants = null; return; }
  var T = global.THREE, H = PM.helpers;
  var put = H.put;

  /* r128 does not convert colours: every colour handed to a material is
     converted sRGB → linear here (same rule as plS() in world.js). The
     shared helpers take a raw hex, so each one is wrapped. */
  function fix(m) {
    if (!m) return m;
    if (m.color && m.color.convertSRGBToLinear) m.color.convertSRGBToLinear();
    if (m.emissive && m.emissive.convertSRGBToLinear) m.emissive.convertSRGBToLinear();
    return m;
  }
  function toon(color, emissive, ei) { return fix(H.toon(color, emissive, ei)); }
  function glow(color, op) { return fix(H.glow(color, op)); }
  function rim(mesh, color, scale, op) { return fix(H.rim(mesh, color, scale, op)); }

  var ION_CAT = 0xe2483c, ION_AN = 0x2f6fe0;   /* cation red, anion blue */
  var BOND = 0xc9d4dc;                          /* pale covalent bond sticks */
  var METAL = 0xd9a441;                         /* gold metal cation */
  var SEA = 0xbff4ff;                           /* delocalised electrons */
  var LINK = 0xd8ecff;                          /* faint electrostatic links */
  var O_RED = 0xe2483c, H_WHITE = 0xf4f7fa, C_GREY = 0x3a3f47;   /* element colours */

  /* ------------------------------------------------ geometry kit ---- */

  function mat(x, y, z, rx, ry, rz, sx, sy, sz) {
    var q = new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0));
    return new T.Matrix4().compose(
      new T.Vector3(x || 0, y || 0, z || 0), q,
      new T.Vector3(sx === undefined ? 1 : sx, sy === undefined ? (sx === undefined ? 1 : sx) : sy,
        sz === undefined ? (sx === undefined ? 1 : sx) : sz));
  }

  /* Merge a list of { geo, m } into ONE geometry (BufferGeometryUtils is
     not vendored): bake each transform, concatenate position / normal /
     index. One mesh per material = one draw call per material. */
  function merge(parts, motif) {
    var pos = [], nor = [], idx = [], off = 0;
    parts.forEach(function (p) {
      var g = p.geo.clone();
      if (p.m) g.applyMatrix4(p.m);
      var a = g.attributes.position, n = g.attributes.normal;
      for (var i = 0; i < a.count; i++) {
        pos.push(a.getX(i), a.getY(i), a.getZ(i));
        if (n) nor.push(n.getX(i), n.getY(i), n.getZ(i)); else nor.push(0, 1, 0);
      }
      if (g.index) { var ia = g.index.array; for (var j = 0; j < ia.length; j++) idx.push(ia[j] + off); }
      else { for (var k = 0; k < a.count; k++) idx.push(k + off); }
      off += a.count;
    });
    var out = new T.BufferGeometry();
    out.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    out.setIndex(idx);
    /* read-only QA tag: how many ions / nodes / bonds this geometry holds */
    if (motif) out.motif = motif;
    return out;
  }

  function strut(a, b, r, seg, capped) {
    var d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    var len = d.length();
    var g = new T.CylinderGeometry(r, r, len, seg || 5, 1, !capped);
    var q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    return {
      geo: g,
      m: new T.Matrix4().compose(
        new T.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new T.Vector3(1, 1, 1))
    };
  }

  function add(g, parts, material, x, y, z, motif) { return put(g, merge(parts, motif), material, x, y, z); }
  function ball(r, x, y, z, sx, sy, sz) {
    return { geo: new T.IcosahedronGeometry(r, 2), m: mat(x, y, z, 0, 0, 0, sx, sy, sz) };
  }
  function lineMat(color, op) {
    return new T.LineBasicMaterial({ color: fix(new T.Color(color)), transparent: true, opacity: op, depthWrite: false, toneMapped: false, fog: false });
  }

  /* ------------------------------------------------ family motifs ---- */

  /* IONIC LATTICE — alternating cations (small, red) and anions (large,
     blue) in a checkerboard + one faint LineSegments of electrostatic
     links. Two merged meshes + one line object. Returns the cation mesh. */
  function ionicLattice(g, o) {
    var nx = o.nx, ny = o.ny, nz = o.nz, d = o.d;
    var cx = (nx - 1) / 2, cy = (ny - 1) / 2, cz = (nz - 1) / 2;
    var cat = [], an = [], links = [];
    function at(i, j, k) { return [(i - cx) * d, (j - cy) * d, (k - cz) * d]; }
    for (var i = 0; i < nx; i++) for (var j = 0; j < ny; j++) for (var k = 0; k < nz; k++) {
      var p = at(i, j, k), isCat = ((i + j + k) % 2) === 0;
      (isCat ? cat : an).push({ geo: new T.IcosahedronGeometry(isCat ? o.rc : o.ra, 1), m: mat(p[0], p[1], p[2]) });
    }
    for (i = 0; i < nx; i++) for (j = 0; j < ny; j++) for (k = 0; k < nz; k++) {
      var a = at(i, j, k);
      [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach(function (s) {
        var ii = i + s[0], jj = j + s[1], kk = k + s[2];
        if (ii < nx && jj < ny && kk < nz) { var b = at(ii, jj, kk); links.push(a[0], a[1], a[2], b[0], b[1], b[2]); }
      });
    }
    var body = add(g, cat, toon(ION_CAT), o.x, o.y, o.z, 'cations:' + cat.length);
    body.add(put(body, merge(an, 'anions:' + an.length), toon(ION_AN), 0, 0, 0));
    var lg = new T.BufferGeometry();
    lg.setAttribute('position', new T.Float32BufferAttribute(links, 3));
    lg.motif = 'links:' + links.length / 6;
    body.add(new T.LineSegments(lg, lineMat(LINK, 0.38)));
    return body;
  }

  /* diamond-cubic fragment: fcc cell + two-atom basis, bonds = nearest
     neighbours (a·√3/4). Nodes left with a single dangling bond are
     dropped so the fragment has no stubs. */
  function diamondNet(o) {
    var a = o.a, bl = a * Math.sqrt(3) / 4, R = o.range || [2, 2, 2];
    var FCC = [[0, 0, 0], [0, .5, .5], [.5, 0, .5], [.5, .5, 0]];
    var nodes = [], sub = [], bonds = [];
    for (var i = -R[0]; i <= R[0]; i++) for (var j = -R[1]; j <= R[1]; j++) for (var k = -R[2]; k <= R[2]; k++) {
      for (var f = 0; f < 4; f++) for (var s = 0; s < 2; s++) {
        var p = [(i + FCC[f][0] + s * .25) * a, (j + FCC[f][1] + s * .25) * a, (k + FCC[f][2] + s * .25) * a];
        if (!o.keep || o.keep(p)) { nodes.push(p); sub.push(s); }
      }
    }
    for (var m = 0; m < nodes.length; m++) for (var n = m + 1; n < nodes.length; n++) {
      var dx = nodes[m][0] - nodes[n][0], dy = nodes[m][1] - nodes[n][1], dz = nodes[m][2] - nodes[n][2];
      if (Math.abs(Math.sqrt(dx * dx + dy * dy + dz * dz) - bl) < bl * 0.08) bonds.push([m, n]);
    }
    var deg = nodes.map(function () { return 0; });
    bonds.forEach(function (b) { deg[b[0]]++; deg[b[1]]++; });
    var alive = deg.map(function (d) { return d >= 2; });
    var remap = {}, outNodes = [], outSub = [];
    nodes.forEach(function (p, i) { if (alive[i]) { remap[i] = outNodes.length; outNodes.push(p); outSub.push(sub[i]); } });
    return {
      nodes: outNodes, sub: outSub, bl: bl,
      bonds: bonds.filter(function (b) { return alive[b[0]] && alive[b[1]]; })
        .map(function (b) { return [remap[b[0]], remap[b[1]]]; })
    };
  }

  /* GIANT COVALENT (diamond) — tetrahedral nodes joined by bond sticks. */
  function covalentNet(g, o) {
    var net = diamondNet(o);
    var nodeParts = net.nodes.map(function (p, i) {
      return { geo: new T.TetrahedronGeometry(o.nr, 0), m: mat(p[0], p[1], p[2], net.sub[i] ? Math.PI / 2 : 0, 0, 0) };
    });
    var stickParts = net.bonds.map(function (b) { return strut(net.nodes[b[0]], net.nodes[b[1]], o.sr, 5); });
    var body = add(g, nodeParts, toon(o.nodeColor, o.nodeColor, 0.18), o.x, o.y, o.z, 'nodes:' + nodeParts.length);
    body.add(put(body, merge(stickParts, 'bonds:' + stickParts.length), toon(o.stickColor), 0, 0, 0));
    return body;
  }

  /* GIANT COVALENT (graphite) — stacked hexagonal sheets with wide
     interlayer gaps (the weak interlayer forces), no bond across a gap. */
  function graphiteSheets(g, o) {
    var s = o.s, a1 = Math.sqrt(3) * s, a2 = Math.sqrt(3) * s / 2, a3 = 1.5 * s, n = o.n || 6;
    var nodes = [], bonds = [];
    for (var L = 0; L < o.layers; L++) {
      var base = nodes.length, y = (L - (o.layers - 1) / 2) * o.gap;
      for (var i = -n; i <= n; i++) for (var j = -n; j <= n; j++) {
        for (var b = 0; b < 2; b++) {
          var x = i * a1 + j * a2, z = j * a3 + b * s;
          if (!o.keep || o.keep(x, z)) nodes.push([x, y, z]);
        }
      }
      for (var m = base; m < nodes.length; m++) for (var q = m + 1; q < nodes.length; q++) {
        var dx = nodes[m][0] - nodes[q][0], dy = nodes[m][1] - nodes[q][1], dz = nodes[m][2] - nodes[q][2];
        if (Math.abs(Math.sqrt(dx * dx + dy * dy + dz * dz) - s) < s * 0.08) bonds.push([m, q]);
      }
    }
    var nodeParts = nodes.map(function (p, i) {
      return { geo: new T.OctahedronGeometry(o.nr, 0), m: mat(p[0], p[1], p[2], 0, i * 0.9, 0, 1, 0.62, 1) };
    });
    var stickParts = bonds.map(function (b) { return strut(nodes[b[0]], nodes[b[1]], o.sr, 4); });
    var body = add(g, nodeParts, toon(o.nodeColor, o.nodeColor, 0.18), o.x, o.y, o.z, 'nodes:' + nodeParts.length);
    body.add(put(body, merge(stickParts, 'bonds:' + stickParts.length), toon(o.stickColor), 0, 0, 0));
    return body;
  }

  /* METALLIC LATTICE — a regular array of metal cations in one toon mesh */
  function metalBlock(o) {
    var parts = [], cx = (o.nx - 1) / 2, cy = (o.ny - 1) / 2, cz = (o.nz - 1) / 2;
    for (var i = 0; i < o.nx; i++) for (var j = 0; j < o.ny; j++) for (var k = 0; k < o.nz; k++) {
      parts.push({ geo: new T.IcosahedronGeometry(o.r, 1), m: mat((i - cx) * o.d, (j - cy) * o.d, (k - cz) * o.d) });
    }
    return merge(parts, 'cations:' + parts.length);
  }

  /* the flowing electron sea: ONE InstancedMesh of small glow particles in
     a Group that the game spins around its local Y (userData.sea). */
  function electronSea(g, o) {
    var sea = new T.Group();
    sea.position.set(o.x, o.y, o.z);
    var im = new T.InstancedMesh(new T.IcosahedronGeometry(o.eR || 0.045, 0), glow(o.color, 0.9), o.n);
    for (var n = 0; n < o.n; n++) {
      var a = n * 2.399963, r = o.r * (0.55 + 0.45 * ((n * 0.6180339) % 1));
      var y = (((n * 0.381966) % 1) - 0.5) * o.h;
      im.setMatrixAt(n, mat(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    sea.add(im);
    g.add(sea);
    g.userData.sea = sea;
    g.userData.seaSpeed = o.speed || 2.2;
    return sea;
  }

  function groundDisc(g, color, r, op) {
    return put(g, new T.CircleGeometry(r, 28), glow(color, op), 0, 0.03, 0).rotation.x = -Math.PI / 2;
  }

  /* Rim light = a slightly enlarged BackSide shell. It is only used on
     single convex parts (atoms, fists, hammers, ion legs); the merged
     lattice bodies skip it to save triangles and a draw call. */

  /* ------------------------------------------------ IONIC ---- */

  /* v2 — "LATTICE CUBE": the rock-salt cube as a floating spirit: a 4×4×4
     checkerboard of cations and anions, with two eyes on the front face */
  function ionicV2() {
    var g = new T.Group();
    var body = ionicLattice(g, { nx: 4, ny: 4, nz: 4, d: 0.30, rc: 0.105, ra: 0.145, x: 0, y: 1.05, z: 0 });
    body.rotation.set(0.22, 0.5, 0);
    /* glowing eyes sit on the cube's front face so it reads as a creature */
    put(g, new T.BoxGeometry(0.11, 0.15, 0.04), glow(0x0d2a3a), -0.20, 1.16, 0.60).rotation.set(0.22, 0.5, 0);
    put(g, new T.BoxGeometry(0.11, 0.15, 0.04), glow(0x0d2a3a), 0.20, 1.16, 0.60).rotation.set(0.22, 0.5, 0);
    put(g, new T.TorusGeometry(0.78, 0.018, 6, 36), glow(0x8ff0ff, 0.6), 0, 1.05, 0).rotation.x = Math.PI / 2.2;
    groundDisc(g, 0x3fd8ff, 0.95, 0.16);
    g.userData.label = 'IONIC · lattice cube (v2)'; g.userData.family = 'ionic'; g.userData.height = 1.9;
    return g;
  }

  /* v3 — "SALT SLAB": a wide flat 6×2×4 lattice slab on four ion legs, so
     the same motif reads as a walker rather than a floating cube */
  function ionicV3() {
    var g = new T.Group();
    ionicLattice(g, { nx: 6, ny: 2, nz: 4, d: 0.30, rc: 0.105, ra: 0.145, x: 0, y: 0.86, z: 0 });
    [[-0.60, 0.36], [0.60, 0.36], [-0.60, -0.36], [0.60, -0.36]].forEach(function (lp, i) {
      var leg = put(g, merge([
        strut([0, 0, 0], [0, -0.30, 0], 0.05, 5, true),
        { geo: new T.IcosahedronGeometry(i % 2 ? 0.13 : 0.10, 1), m: mat(0, -0.36, 0) }
      ]), toon(i % 2 ? ION_AN : ION_CAT), lp[0], 0.66, lp[1]);
      rim(leg, 0x9ff4ff, 1.06, 0.25);
    });
    put(g, new T.BoxGeometry(0.11, 0.14, 0.04), glow(0x0d2a3a), -0.24, 0.98, 0.66);
    put(g, new T.BoxGeometry(0.11, 0.14, 0.04), glow(0x0d2a3a), 0.24, 0.98, 0.66);
    groundDisc(g, 0x3fd8ff, 1.05, 0.15);
    g.userData.label = 'IONIC · salt slab (v3)'; g.userData.family = 'ionic'; g.userData.height = 1.9;
    return g;
  }

  /* ------------------------------------------------ COVALENT ---- */

  /* v2 — "DIAMOND SHARD": a diamond-cubic network, the classic giant
     covalent structure, with eyes on the front node */
  function covalentV2() {
    var g = new T.Group();
    var body = covalentNet(g, {
      a: 0.46, x: 0, y: 1.05, z: 0, nr: 0.105, sr: 0.038,
      nodeColor: 0x4fc79a, stickColor: BOND,
      keep: function (p) { return Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) <= 0.52; }
    });
    put(g, new T.SphereGeometry(0.055, 10, 8), glow(0x0c2a22), -0.13, 1.12, 0.50);
    put(g, new T.SphereGeometry(0.055, 10, 8), glow(0x0c2a22), 0.13, 1.12, 0.50);
    groundDisc(g, 0x5fd0a8, 0.95, 0.13);
    g.userData.label = 'COVALENT · diamond shard (v2)'; g.userData.family = 'covalent'; g.userData.height = 1.7;
    return g;
  }

  /* v3 — "GRAPHITE STACK": three hexagonal sheets with wide interlayer
     gaps — the layered giant covalent structure */
  function covalentV3() {
    var g = new T.Group();
    var body = graphiteSheets(g, {
      s: 0.155, layers: 3, gap: 0.34, x: 0, y: 1.02, z: 0, nr: 0.070, sr: 0.026,
      nodeColor: 0x54cfa4, stickColor: BOND,
      keep: function (x, z) { return x * x + z * z <= 0.60 * 0.60; }
    });
    put(g, new T.SphereGeometry(0.05, 10, 8), glow(0x0c2a22), -0.14, 1.36, 0.50);
    put(g, new T.SphereGeometry(0.05, 10, 8), glow(0x0c2a22), 0.14, 1.36, 0.50);
    groundDisc(g, 0x5fd0a8, 0.95, 0.13);
    g.userData.label = 'COVALENT · graphite stack (v3)'; g.userData.family = 'covalent'; g.userData.height = 1.6;
    return g;
  }

  /* ------------------------------------------------ METALLIC ---- */

  /* v2 — "LATTICE COLOSSUS": a tall gold cation block wrapped in a
     flowing electron sea, slate shoulders and arms */
  function metallicV2() {
    var g = new T.Group();
    var body = put(g, metalBlock({ nx: 3, ny: 5, nz: 2, d: 0.34, r: 0.140 }), toon(METAL), 0, 1.55, 0);
    electronSea(g, { x: 0, y: 1.55, z: 0, r: 0.92, h: 1.60, n: 56, color: SEA });
    var dark = toon(0x5a3d1c), ore = toon(0xd8a13c);
    [-1, 1].forEach(function (s) {
      var arm = put(g, new T.BoxGeometry(0.28, 1.0, 0.30), dark, s * 0.90, 1.70, 0); arm.rotation.z = s * 0.12;
      var fist = put(g, new T.BoxGeometry(0.44, 0.40, 0.44), ore, s * 0.98, 1.04, 0.02); rim(fist, 0xffe6a8, 1.06, 0.3);
      put(g, new T.BoxGeometry(0.34, 0.5, 0.40), ore, s * 0.32, 0.35, 0);
    });
    put(g, new T.BoxGeometry(0.10, 0.08, 0.04), glow(0xfff4c0), -0.14, 2.52, 0.31);
    put(g, new T.BoxGeometry(0.10, 0.08, 0.04), glow(0xfff4c0), 0.14, 2.52, 0.31);
    groundDisc(g, 0xffc85f, 0.95, 0.13);
    g.userData.label = 'METALLIC · lattice colossus (v2)'; g.userData.family = 'metallic'; g.userData.height = 2.9;
    return g;
  }

  /* v3 — "MOLTEN ANVIL": a squat cation block, the same electron sea, and
     hammer fists */
  function metallicV3() {
    var g = new T.Group();
    var body = put(g, metalBlock({ nx: 4, ny: 3, nz: 3, d: 0.30, r: 0.125 }), toon(0xc98b2c), 0, 0.98, 0);
    electronSea(g, { x: 0, y: 0.98, z: 0, r: 0.95, h: 1.00, n: 48, color: SEA });
    var dark = toon(0x4a3218), ore = toon(0xc98b2c);
    put(g, new T.BoxGeometry(0.58, 0.46, 0.54), dark, 0, 1.78, 0.04).rotation.y = 0;
    put(g, new T.BoxGeometry(0.10, 0.08, 0.04), glow(0xfff0b0), -0.15, 1.82, 0.31);
    put(g, new T.BoxGeometry(0.10, 0.08, 0.04), glow(0xfff0b0), 0.15, 1.82, 0.31);
    [-1, 1].forEach(function (s) {
      var arm = put(g, new T.CylinderGeometry(0.18, 0.22, 0.78, 6), dark, s * 1.00, 1.20, 0); arm.rotation.z = s * 0.22;
      var hammer = put(g, new T.BoxGeometry(0.58, 0.42, 0.52), ore, s * 1.12, 0.72, 0.02); rim(hammer, 0xffe6a8, 1.06, 0.32);
      put(g, new T.BoxGeometry(0.40, 0.34, 0.50), ore, s * 0.34, 0.26, 0);
    });
    groundDisc(g, 0xffc85f, 0.95, 0.14);
    g.userData.label = 'METALLIC · molten anvil (v3)'; g.userData.family = 'metallic'; g.userData.height = 2.2;
    return g;
  }

  /* ------------------------------------------------ MOLECULE ---- */

  /* ball-and-stick: one merged mesh per element colour (O red, H white,
     C dark grey) plus one merged mesh of sticks. Angles come from the
     geometry itself, not from a label. */
  function molecule(g, atoms, bonds, o) {
    var by = {};
    atoms.forEach(function (a) { (by[a.el] = by[a.el] || []).push(ball(a.r, a.p[0], a.p[1], a.p[2])); });
    Object.keys(by).forEach(function (el) {
      var mesh = add(g, by[el], toon(el === 'O' ? O_RED : el === 'H' ? H_WHITE : C_GREY), o.x, o.y, o.z);
      rim(mesh, 0xffffff, 1.05, 0.22);
    });
    if (bonds.length) {
      add(g, bonds.map(function (b) { return strut(atoms[b[0]].p, atoms[b[1]].p, o.sr || 0.055, 8); }),
        toon(0x9aa6b2), o.x, o.y, o.z, 'bonds:' + bonds.length);
    }
    return g;
  }

  /* v2 — "WATER": H2O, bent, H–O–H = 104.5° */
  function moleculeV2() {
    var g = new T.Group();
    var half = 104.5 / 2 * Math.PI / 180, bl = 0.74;
    var hp = [Math.sin(half) * bl, Math.cos(half) * bl, 0];
    var atoms = [
      { el: 'O', r: 0.38, p: [0, 0, 0] },
      { el: 'H', r: 0.23, p: [hp[0], hp[1], 0] },
      { el: 'H', r: 0.23, p: [-hp[0], hp[1], 0] }
    ];
    var bonds = [[0, 1], [0, 2]];
    molecule(g, atoms, bonds, { x: 0, y: 0.86, z: 0, sr: 0.07 });
    put(g, new T.SphereGeometry(0.055, 10, 8), glow(0x1a0c0c), -0.14, 1.02, 0.35);
    put(g, new T.SphereGeometry(0.055, 10, 8), glow(0x1a0c0c), 0.14, 1.02, 0.35);
    groundDisc(g, 0xe2483c, 0.85, 0.13);
    g.userData.label = 'MOLECULE · H2O bent 104.5° (v2)'; g.userData.family = 'molecule'; g.userData.height = 1.9;
    /* read-only QA data: the probe recomputes the angles from these points */
    g.userData.atoms = atoms; g.userData.bonds = bonds;
    return g;
  }

  /* v3 — "CO2 + CH4": CO2 linear (O=C=O = 180°) with a CH4 tetrahedral
     companion (H–C–H = 109.5°) */
  function moleculeV3() {
    var g = new T.Group();
    /* CO2: carbon at the origin, oxygens on the ±x axis → 180° exactly */
    var co2 = [
      { el: 'C', r: 0.27, p: [0, 0, 0] },
      { el: 'O', r: 0.32, p: [0.72, 0, 0] },
      { el: 'O', r: 0.32, p: [-0.72, 0, 0] }
    ];
    var co2b = [[0, 1], [0, 2]];
    molecule(g, co2, co2b, { x: 0, y: 1.74, z: 0, sr: 0.06 });
    /* CH4: the four H–C–H angles are the tetrahedral angle when the four
       C–H vectors point at the corners of a cube: (1,1,1), (1,-1,-1),
       (-1,1,-1), (-1,-1,1). cos θ = -1/3 → θ = 109.47° */
    var q = 0.44;
    var ch4 = [
      { el: 'C', r: 0.25, p: [0, 0, 0] },
      { el: 'H', r: 0.18, p: [q, q, q] },
      { el: 'H', r: 0.18, p: [q, -q, -q] },
      { el: 'H', r: 0.18, p: [-q, q, -q] },
      { el: 'H', r: 0.18, p: [-q, -q, q] }
    ];
    var ch4b = [[0, 1], [0, 2], [0, 3], [0, 4]];
    molecule(g, ch4, ch4b, { x: 0, y: 0.72, z: 0, sr: 0.05 });
    put(g, new T.SphereGeometry(0.05, 10, 8), glow(0x1a0c0c), -0.12, 1.82, 0.26);
    put(g, new T.SphereGeometry(0.05, 10, 8), glow(0x1a0c0c), 0.12, 1.82, 0.26);
    groundDisc(g, 0xe2483c, 0.95, 0.13);
    g.userData.label = 'MOLECULE · CO2 linear 180° + CH4 109.5° (v3)'; g.userData.family = 'molecule'; g.userData.height = 2.2;
    /* read-only QA data: the probe recomputes the angles from these points */
    g.userData.molecules = [{ atoms: co2, bonds: co2b }, { atoms: ch4, bonds: ch4b }];
    return g;
  }

  /* ------------------------------------------------ ACADEMY ---- */
  /* v2 — "GRAND HALL": twin wings, pillars, dome, wide steps */
  function academyV2() {
    var g = new T.Group();
    var stone = toon(0xe3d9c4), stone2 = toon(0xb9ae97);
    var roof = toon(0x3f5d70), trim = toon(0x8fd8c0, 0x2f8a70, 0.4);
    put(g, new T.BoxGeometry(8.2, 0.28, 1.8), stone2, 0, 0.14, 3.9);
    put(g, new T.BoxGeometry(7.4, 0.28, 1.3), stone, 0, 0.42, 3.4);
    put(g, new T.BoxGeometry(7.6, 4.8, 4.6), stone, 0, 2.95, 0.6);
    [-1, 1].forEach(function (s) {
      put(g, new T.BoxGeometry(2.2, 3.6, 3.4), stone, s * 4.7, 2.35, 0.6);
      put(g, new T.ConeGeometry(1.7, 1.4, 4), roof, s * 4.7, 4.85, 0.6).rotation.y = Math.PI / 4;
      /* wing columns */
      [-1, 1].forEach(function (t) { put(g, new T.CylinderGeometry(0.18, 0.20, 3.5, 10), stone2, s * 4.7 + t * 0.85, 2.3, 2.35); });
    });
    var mainRoof = put(g, new T.ConeGeometry(5.4, 2.0, 4), roof, 0, 6.35, 0.6); mainRoof.rotation.y = Math.PI / 4; mainRoof.scale.z = 0.82;
    /* dome */
    put(g, new T.SphereGeometry(0.7, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), trim, 0, 7.4, 0.6, 1, 0.7, 1);
    put(g, new T.SphereGeometry(0.12, 10, 8), glow(0xffe9a8), 0, 7.95, 0.6);
    /* arch */
    [-1, 1].forEach(function (s) { put(g, new T.CylinderGeometry(0.22, 0.24, 3.1, 12), stone2, s * 1.25, 1.7, 3.0); });
    put(g, new T.TorusGeometry(1.25, 0.24, 10, 28, Math.PI), trim, 0, 3.25, 3.0);
    put(g, new T.BoxGeometry(2.1, 3.0, 0.14), toon(0x1c2a2e), 0, 1.7, 2.94);
    /* sign */
    var cv = document.createElement('canvas'); cv.width = 640; cv.height = 160;
    var c = cv.getContext('2d'); c.fillStyle = '#14242a'; c.fillRect(0, 0, 640, 160);
    c.strokeStyle = '#8fd8c0'; c.lineWidth = 8; c.strokeRect(8, 8, 624, 144);
    c.fillStyle = '#eafff6'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = 'bold 62px sans-serif'; c.fillText('CHEM ACADEMY', 320, 66);
    c.fillStyle = '#8fd8c0'; c.font = 'bold 22px sans-serif'; c.fillText('GRAND HALL · WINDVALE', 320, 126);
    put(g, new T.PlaneGeometry(3.7, 0.70), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), side: T.DoubleSide, toneMapped: false }), 0, 4.98, 3.04);
    [-1, 1].forEach(function (s) { [2.1, 3.4].forEach(function (y) {
      put(g, new T.BoxGeometry(0.72, 0.9, 0.1), glow(0xffe9a8, 0.8), s * 2.55, y, 2.96);
    }); });
    g.userData.label = 'CHEM ACADEMY · grand hall (v2)'; g.userData.height = 8.1;
    return g;
  }

  /* v3 — "GLASS LAB": modern glass-and-stone with observatory orb */
  function academyV3() {
    var g = new T.Group();
    var stone = toon(0xd9cfba), frame = toon(0x8fd8c0, 0x2f8a70, 0.35);
    var glass = toon(0x6fc4d8, 0x1f5f70, 0.35); glass.transparent = true; glass.opacity = 0.62;
    put(g, new T.BoxGeometry(6.6, 0.26, 1.5), stone, 0, 0.13, 3.5);
    put(g, new T.BoxGeometry(6.0, 4.2, 4.2), stone, 0, 2.35, 0.6);
    /* glass facade */
    put(g, new T.BoxGeometry(4.4, 3.1, 0.12), glass, 0, 2.45, 2.78);
    for (var i = -2; i <= 2; i++) { put(g, new T.BoxGeometry(0.08, 3.1, 0.14), frame, i * 0.88, 2.45, 2.86); }
    put(g, new T.BoxGeometry(4.5, 0.08, 0.14), frame, 0, 2.45, 2.86);
    /* roof + observatory orb */
    var roof = put(g, new T.BoxGeometry(6.4, 0.30, 4.6), frame, 0, 4.6, 0.6); rim(roof, 0x8fd8c0, 1.03, 0.25);
    put(g, new T.CylinderGeometry(0.55, 0.62, 0.7, 14), stone, 0, 5.05, 0.6);
    var orb = put(g, new T.SphereGeometry(0.62, 18, 14), glass, 0, 5.7, 0.6); rim(orb, 0x9ff4ff, 1.07, 0.5);
    put(g, new T.TorusGeometry(0.74, 0.03, 6, 30), frame, 0, 5.7, 0.6).rotation.x = Math.PI / 2.5;
    /* entrance */
    [-1, 1].forEach(function (s) { put(g, new T.CylinderGeometry(0.16, 0.18, 2.8, 12), stone, s * 1.2, 1.5, 2.95); });
    put(g, new T.TorusGeometry(0.92, 0.16, 10, 28, Math.PI), frame, 0, 2.75, 2.95);
    put(g, new T.BoxGeometry(1.6, 2.5, 0.12), toon(0x14242a), 0, 1.4, 2.9);
    /* sign */
    var cv = document.createElement('canvas'); cv.width = 640; cv.height = 160;
    var c = cv.getContext('2d'); c.fillStyle = '#14242a'; c.fillRect(0, 0, 640, 160);
    c.strokeStyle = '#8fd8c0'; c.lineWidth = 8; c.strokeRect(8, 8, 624, 144);
    c.fillStyle = '#eafff6'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = 'bold 62px sans-serif'; c.fillText('CHEM ACADEMY', 320, 66);
    c.fillStyle = '#8fd8c0'; c.font = 'bold 22px sans-serif'; c.fillText('MODERN LAB · WINDVALE', 320, 126);
    put(g, new T.PlaneGeometry(3.5, 0.66), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), side: T.DoubleSide, toneMapped: false }), 0, 4.16, 3.02);
    g.userData.label = 'CHEM ACADEMY · glass lab (v3)'; g.userData.height = 6.4;
    return g;
  }

  var builders = {
    ionic: [null, ionicV2, ionicV3],
    covalent: [null, covalentV2, covalentV3],
    metallic: [null, metallicV2, metallicV3],
    molecule: [null, moleculeV2, moleculeV3],
    academy: [null, academyV2, academyV3]
  };

  global.PreviewVariants = {
    hasVariants: function (name) { return !!builders[name]; },
    labels: { 1: 'v1', 2: 'v2', 3: 'v3' },
    build: function (name, variant) {
      var v = Number(variant) || 1;
      if (name === 'elara') return PM.build('elara');       // frozen
      var arr = builders[name]; if (!arr) return PM.build(name);
      var fn = arr[v - 1];
      if (fn) return fn();
      /* v1 is the base model from PreviewModels. `molecule` has no base model
         there, so its v1 falls back to its own v2 instead of returning null. */
      return PM.build(name) || (arr[1] ? arr[1]() : null);
    }
  };
})(window);
