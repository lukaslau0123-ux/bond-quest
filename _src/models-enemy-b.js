/* ============================================================
   models-enemy-b.js — "OBSIDIAN LATTICE" enemy art direction (Style B)
   ------------------------------------------------------------
   The shipped enemy look. Every body keeps its creature silhouette
   (legs at their joints, height, walk animation, orbit / hover hooks)
   but the mass is now built from the structure motif of its bond
   family, so the four classes of structure entity read at a glance
   (FR-CB-01):

     ionic lattice      slime, crab, sentinel
                        red cation (small) / blue anion (large) spheres in
                        a checkerboard + faint electrostatic links
     giant covalent     boar, wisp, stalker
                        diamond-like tetrahedral nodes joined by bond
                        sticks (boar, wisp) and stacked hexagonal graphite
                        sheets with wide interlayer gaps (stalker)
     metallic lattice   golem, husk
                        gold cation array wrapped in a flowing electron
                        sea (userData.sea, spun by world.js)

   Toon only: MeshToonMaterial + 3-band ramp for solids, MeshBasicMaterial
   (toneMapped:false) for glow, LineBasicMaterial (toneMapped:false) for the
   few link / sigil lines. No PBR anywhere.
   Pure procedural geometry. No assets, no game logic.
   Opt-in only: window.ENEMY_STYLE = 'b' (default stays Style A).
   ============================================================ */
(function (global) {
  'use strict';
  var T = global.THREE;
  if (!T) { global.EnemyStyleB = null; return; }

  /* ------------------------------------------------ colour + ramp ---- */

  /* r128 does not convert colours: every colour handed to a material is
     converted sRGB → linear here (same rule as plS() in world.js). A raw
     hex would be encoded a second time and wash the model out. */
  function lin(hex) {
    var c = new T.Color(hex);
    if (c.convertSRGBToLinear) c.convertSRGBToLinear();
    return c;
  }

  /* 3-band toon ramp: a NearestFilter DataTexture, no external asset */
  var RAMP = (function () {
    var t = new T.DataTexture(new Uint8Array([70, 70, 70, 165, 165, 165, 245, 245, 245]), 3, 1, T.RGBFormat);
    t.minFilter = t.magFilter = T.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  })();

  /* slate greys for the stone frame (limbs, tusks, horns, slabs) */
  var STONE = [0x4d5862, 0x3d4750, 0x59646f, 0x333b43];
  /* family motifs */
  var ION_CAT = 0xe2483c, ION_AN = 0x2f6fe0;   /* cation red, anion blue */
  var BOND = 0xc9d4dc;                          /* pale covalent bond sticks */
  var METAL = 0xd9a441;                         /* gold metal cation */
  var SEA = 0xbff4ff;                           /* delocalised electrons */
  var LINK = 0xd8ecff;                          /* faint electrostatic links */

  /* One context per built model, so materials are shared inside a body
     (cheap) but never across bodies (hit-flash stays local). */
  function ctx(hex) {
    var toons = {}, glows = {}, solids = {}, lines = {};
    return {
      hex: hex,
      g: new T.Group(),
      /* solid toon material, cached per colour. `emissiveK` adds a whisper
         of the family colour so a dark body never reads as a black
         silhouette in the bright daytime world. */
      toon: function (color, emissiveK) {
        var k = color + '|' + (emissiveK || 0);
        if (!toons[k]) {
          var m = new T.MeshToonMaterial({ color: lin(color), gradientMap: RAMP });
          if (emissiveK) m.emissive = lin(hex).multiplyScalar(emissiveK);
          toons[k] = m;
        }
        return toons[k];
      },
      /* glow with depth write off (halos, ground sigil, electron sea) */
      glow: function (color, op) {
        var k = color + '|' + op;
        if (!glows[k]) glows[k] = new T.MeshBasicMaterial({
          color: lin(color), transparent: true, opacity: op, depthWrite: false, toneMapped: false
        });
        return glows[k];
      },
      /* opaque glow (eyes, core shard): still MeshBasicMaterial, still
         toneMapped:false, but it writes depth so it never sorts wrongly */
      solid: function (color) {
        if (!solids[color]) solids[color] = new T.MeshBasicMaterial({ color: lin(color), toneMapped: false });
        return solids[color];
      },
      /* the few edge / link lines: one LineSegments each, toneMapped off */
      line: function (color, op) {
        var k = color + '|' + op;
        if (!lines[k]) lines[k] = new T.LineBasicMaterial({
          color: lin(color), transparent: true, opacity: op, depthWrite: false, toneMapped: false, fog: false
        });
        return lines[k];
      }
    };
  }

  /* ------------------------------------------------ geometry kit ---- */

  function mat(x, y, z, rx, ry, rz, sx, sy, sz) {
    var q = new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0));
    return new T.Matrix4().compose(
      new T.Vector3(x || 0, y || 0, z || 0), q,
      new T.Vector3(sx === undefined ? 1 : sx, sy === undefined ? (sx === undefined ? 1 : sx) : sy,
        sz === undefined ? (sx === undefined ? 1 : sx) : sz));
  }

  /* Merge a list of { geo, m } (or ready BufferGeometry) into ONE geometry.
     BufferGeometryUtils is not vendored, so this is the tiny local
     equivalent: bake each transform, concatenate position / normal / index.
     One mesh per material = one draw call per material. */
  function merge(parts, motif) {
    var pos = [], nor = [], idx = [], off = 0;
    parts.forEach(function (p) {
      var g = (p.isBufferGeometry ? p : p.geo).clone();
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

  /* a strut between two points: bond sticks (5 sides, open ended) and
     limb segments (4 sides, capped) are both this */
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

  function addMesh(c, geo, material, x, y, z) {
    var m = new T.Mesh(geo, material);
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true; m.receiveShadow = true;
    c.g.add(m);
    return m;
  }
  function bake(c, parts, material, x, y, z, motif) {
    return addMesh(c, merge(parts, motif), material, x, y, z);
  }

  function box(w, h, d, x, y, z, rx, ry, rz) {
    return { geo: new T.BoxGeometry(w, h, d), m: mat(x, y, z, rx, ry, rz) };
  }
  function tet(r, x, y, z, rx, ry, rz, sx, sy, sz) {
    return { geo: new T.TetrahedronGeometry(r, 0), m: mat(x, y, z, rx, ry, rz, sx, sy, sz) };
  }
  function cone(r, h, seg, x, y, z, rx, ry, rz) {
    return { geo: new T.ConeGeometry(r, h, seg), m: mat(x, y, z, rx, ry, rz) };
  }

  /* ------------------------------------------------ family motifs ---- */

  /* IONIC LATTICE — alternating cations (small, red) and anions (large,
     blue) in a checkerboard, plus one faint LineSegments of electrostatic
     links between nearest neighbours. Two merged meshes (one per ion
     charge) + one line object; the anion mesh and the links are children
     of the cation mesh, so a squash on the body carries the whole lattice.
     Returns the cation mesh (the body's `body` mesh). */
  function ionicLattice(c, o) {
    var nx = o.nx, ny = o.ny, nz = o.nz, d = o.d;
    var cx = (nx - 1) / 2, cy = (ny - 1) / 2, cz = (nz - 1) / 2;
    var cat = [], an = [], links = [];
    function at(i, j, k) { return [(i - cx) * d, (j - cy) * d, (k - cz) * d]; }
    for (var i = 0; i < nx; i++) for (var j = 0; j < ny; j++) for (var k = 0; k < nz; k++) {
      var p = at(i, j, k), isCat = ((i + j + k) % 2) === 0;
      (isCat ? cat : an).push({
        geo: new T.IcosahedronGeometry(isCat ? o.rc : o.ra, 1), m: mat(p[0], p[1], p[2])
      });
    }
    /* links: +x, +y, +z neighbours only, so every pair is drawn once */
    for (i = 0; i < nx; i++) for (j = 0; j < ny; j++) for (k = 0; k < nz; k++) {
      var a = at(i, j, k);
      [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach(function (s) {
        var ii = i + s[0], jj = j + s[1], kk = k + s[2];
        if (ii < nx && jj < ny && kk < nz) {
          var b = at(ii, jj, kk);
          links.push(a[0], a[1], a[2], b[0], b[1], b[2]);
        }
      });
    }
    var body = bake(c, cat, c.toon(ION_CAT), o.x, o.y, o.z, 'cations:' + cat.length);
    var anMesh = new T.Mesh(merge(an, 'anions:' + an.length), c.toon(ION_AN));
    anMesh.castShadow = true; anMesh.receiveShadow = true;
    body.add(anMesh);
    var lg = new T.BufferGeometry();
    lg.setAttribute('position', new T.Float32BufferAttribute(links, 3));
    body.add(new T.LineSegments(lg, c.line(LINK, 0.38)));
    return body;
  }

  /* diamond-cubic fragment: fcc cell + two-atom basis; bonds are the
     nearest neighbours (distance a·√3/4). Atoms left with a single
     dangling bond are dropped so the fragment has no stubs. */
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
    nodes.forEach(function (p, i) {
      if (alive[i]) { remap[i] = outNodes.length; outNodes.push(p); outSub.push(sub[i]); }
    });
    return {
      nodes: outNodes, sub: outSub, bl: bl,
      bonds: bonds.filter(function (b) { return alive[b[0]] && alive[b[1]]; })
        .map(function (b) { return [remap[b[0]], remap[b[1]]]; })
    };
  }

  /* GIANT COVALENT (diamond) — tetrahedral nodes joined by bond sticks.
     Every node's four vertices point along its four bonds (the fcc basis
     atom uses the stock tetrahedron, the other sublattice is turned a
     quarter turn about x so its vertices meet its bonds too). Nodes and
     sticks are two merged meshes; sticks are a child of the node mesh.
     Returns the node mesh (the body's `body` mesh). */
  function covalentNet(c, o) {
    var net = diamondNet(o);
    var nodeParts = net.nodes.map(function (p, i) {
      return {
        geo: new T.TetrahedronGeometry(o.nr, 0),
        m: mat(p[0], p[1], p[2], net.sub[i] ? Math.PI / 2 : 0, 0, 0)
      };
    });
    var stickParts = net.bonds.map(function (b) { return strut(net.nodes[b[0]], net.nodes[b[1]], o.sr, 5); });
    var body = bake(c, nodeParts, c.toon(o.nodeColor, 0.10), o.x, o.y, o.z, 'nodes:' + nodeParts.length);
    var sticks = new T.Mesh(merge(stickParts, 'bonds:' + stickParts.length), c.toon(o.stickColor));
    sticks.castShadow = true; sticks.receiveShadow = true;
    body.add(sticks);
    return body;
  }

  /* GIANT COVALENT (graphite) — stacked hexagonal sheets with wide
     interlayer gaps (the gaps are the weak interlayer forces, so they are
     drawn much wider than a C–C bond). Honeycomb vertices and in-plane
     bonds only; no bond crosses a gap. */
  function graphiteSheets(c, o) {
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
    var body = bake(c, nodeParts, c.toon(o.nodeColor, 0.10), o.x, o.y, o.z, 'nodes:' + nodeParts.length);
    var sticks = new T.Mesh(merge(stickParts, 'bonds:' + stickParts.length), c.toon(o.stickColor));
    sticks.castShadow = true; sticks.receiveShadow = true;
    body.add(sticks);
    return body;
  }

  /* METALLIC LATTICE — a regular array of metal cations, merged into one
     toon mesh. */
  function metalBlock(o) {
    var parts = [], cx = (o.nx - 1) / 2, cy = (o.ny - 1) / 2, cz = (o.nz - 1) / 2;
    for (var i = 0; i < o.nx; i++) for (var j = 0; j < o.ny; j++) for (var k = 0; k < o.nz; k++) {
      parts.push({
        geo: new T.IcosahedronGeometry(o.r, 1),
        m: mat((i - cx) * o.d, (j - cy) * o.d, (k - cz) * o.d)
      });
    }
    return merge(parts, 'cations:' + parts.length);
  }

  /* the flowing electron sea: ONE InstancedMesh of small glow particles in
     a Group that world.js spins around its local Y (userData.sea /
     userData.seaSpeed). It is a direct child of the model, so it keeps
     spinning whatever the body squash does. */
  function electronSea(c, o) {
    var sea = new T.Group();
    sea.position.set(o.x, o.y, o.z);
    var im = new T.InstancedMesh(new T.IcosahedronGeometry(o.eR || 0.036, 0), c.glow(o.color, 0.9), o.n);
    for (var n = 0; n < o.n; n++) {
      var a = n * 2.399963, r = o.r * (0.55 + 0.45 * ((n * 0.6180339) % 1));
      var y = (((n * 0.381966) % 1) - 0.5) * o.h;
      im.setMatrixAt(n, mat(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    sea.add(im);
    c.g.add(sea);
    c.g.userData.sea = sea;
    c.g.userData.seaSpeed = o.speed || 2.2;
    return sea;
  }

  /* ------------------------------------------------ shared parts ---- */

  /* a limb: one mesh per joint (never two legs in one mesh), pivot at the
     joint, geometry hanging down from it */
  function limb(c, pts, w, material, x, y, z) {
    var parts = [];
    for (var i = 0; i < pts.length - 1; i++) parts.push(strut(pts[i], pts[i + 1], w, 4, true));
    return addMesh(c, merge(parts), material, x, y, z);
  }

  /* two glowing eyes, merged into one mesh */
  function eyes(c, dx, y, z, w, h, d, color) {
    var m = new T.Mesh(merge([
      { geo: new T.BoxGeometry(w, h, d), m: mat(-dx, y, z) },
      { geo: new T.BoxGeometry(w, h, d), m: mat(dx, y, z) }
    ]), c.solid(color === undefined ? c.hex : color));
    c.g.add(m);
    return m;
  }

  function core(c, size, x, y, z) {
    var m = new T.Mesh(new T.OctahedronGeometry(size, 0), c.solid(c.hex));
    m.position.set(x, y, z);
    m.add(new T.Mesh(new T.OctahedronGeometry(size * 1.9, 0), c.glow(c.hex, 0.20)));
    c.g.add(m);
    m.userData.spin = 0.9;
    return m;
  }

  /* ground sigil: a faint disc plus a thin vertical rim, so the creature
     reads as anchored to the ground even though its body is mostly gaps */
  function sigil(c, radius, y) {
    var disc = new T.Mesh(new T.RingGeometry(radius * 0.84, radius, 32, 1), c.glow(c.hex, 0.22));
    disc.rotation.x = -Math.PI / 2; disc.position.y = y;
    c.g.add(disc);
    var rim = new T.LineSegments(
      new T.EdgesGeometry(new T.CylinderGeometry(radius, radius, 0.006, 24, 1, true)), c.line(c.hex, 0.5));
    rim.position.y = y;
    c.g.add(rim);
    return disc;
  }

  /* ------------------------------------------------ the eight bodies ---- */

  /* boar — CHARGING WEDGE: diamond network torso, forward snout and tusks */
  function boar(c) {
    var legs = [];
    var body = covalentNet(c, {
      a: 0.30, x: 0, y: 0.70, z: -0.02, nr: 0.082, sr: 0.026,
      nodeColor: STONE[1], stickColor: BOND,
      keep: function (p) { return Math.abs(p[0]) <= 0.46 && Math.abs(p[1]) <= 0.20 && Math.abs(p[2]) <= 0.40; }
    });
    bake(c, [
      cone(0.25, 0.46, 4, 0, 0.84, 0.52, Math.PI / 2 + 0.18),          /* snout */
      tet(0.16, -0.17, 0.98, 0.66, 0, 0, -0.5, 1, 1.5, 1),             /* tusks */
      tet(0.16, 0.17, 0.98, 0.66, 0, 0, 0.5, 1, 1.5, 1)
    ], c.toon(STONE[3], 0.10));
    [-1, 1].forEach(function (s) {
      [[0.26, 0.24], [0.26, -0.26]].forEach(function (lp) {
        legs.push(limb(c, [[0, 0, 0], [0, -0.36, 0]], 0.05, c.toon(STONE[2], 0.10), s * lp[0], 0.38, lp[1]));
      });
    });
    eyes(c, 0.12, 0.95, 0.42, 0.08, 0.045, 0.04);
    core(c, 0.075, 0, 0.70, 0);
    sigil(c, 0.95, 0.02);
    c.g.userData.height = 1.16;
    return { legs: legs, body: body };
  }

  /* slime — BROKEN CELL: 3×3×3 ionic lattice, loose shards on top */
  function slime(c) {
    var body = ionicLattice(c, { nx: 3, ny: 3, nz: 3, d: 0.19, rc: 0.070, ra: 0.098, x: 0, y: 0.36, z: 0 });
    body.userData.bs = [1, 1, 1];
    var shards = [];
    for (var i = 0; i < 4; i++) {
      var a = i / 4 * Math.PI * 2 + 0.5;
      shards.push(tet(0.11, Math.cos(a) * 0.26, 0.62 + (i % 2) * 0.05, Math.sin(a) * 0.26, a, a * 0.6, i * 0.3));
    }
    bake(c, shards, c.toon(STONE[2], 0.12));
    eyes(c, 0.12, 0.44, 0.31, 0.07, 0.045, 0.04);
    core(c, 0.085, 0.095, 0.455, 0.095);
    sigil(c, 0.66, 0.02);
    c.g.userData.height = 0.78;
    return { legs: [], body: body };
  }

  /* wisp — SIGNAL SHARD: a floating tetrahedral diamond fragment with three
     orbiting bond fragments */
  function wisp(c) {
    var body = covalentNet(c, {
      a: 0.38, x: 0, y: 0.96, z: 0, nr: 0.085, sr: 0.028,
      nodeColor: STONE[0], stickColor: BOND,
      keep: function (p) { return Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) <= 0.36; }
    });
    body.userData.bs = [1, 1, 1];
    var orbit = [], dirs = [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]];
    for (var i = 0; i < 3; i++) {
      var a = i / 3 * Math.PI * 2;
      var frag = [{ geo: new T.TetrahedronGeometry(0.11, 0), m: null }];
      dirs.forEach(function (d) {
        frag.push(strut([0, 0, 0], [d[0] * 0.115, d[1] * 0.115, d[2] * 0.115], 0.026, 5));
      });
      var sh = addMesh(c, merge(frag), c.toon(BOND), Math.cos(a) * 0.58, 0.90, Math.sin(a) * 0.58);
      sh.userData.orbitRing = a;
      orbit.push(sh);
    }
    eyes(c, 0.11, 0.99, 0.36, 0.07, 0.045, 0.04);
    core(c, 0.14, 0, 0.96, 0);
    sigil(c, 0.60, 0.02);
    c.g.userData.orbit = orbit;
    c.g.userData.orbitR = 0.58;
    c.g.userData.orbitY = 0.90;
    c.g.userData.orbitSpeed = 1.0;
    c.g.userData.hover = 0.10;
    c.g.userData.height = 1.24;
    return { legs: [], body: body };
  }

  /* crab — CLAW LATTICE: a wide ionic slab, two claws and six legs */
  function crab(c) {
    var legs = [];
    var body = ionicLattice(c, { nx: 5, ny: 2, nz: 3, d: 0.19, rc: 0.072, ra: 0.100, x: 0, y: 0.47, z: 0 });
    [-1, 1].forEach(function (s) {
      /* claw arm: one object at its shoulder joint */
      legs.push(addMesh(c, merge([
        box(0.36, 0.08, 0.10, s * 0.16, 0, 0.06, 0, 0, -s * 0.22),
        tet(0.19, s * 0.36, -0.02, 0.24, 0, s * 0.5, 0, 1, 0.8, 1.5)
      ]), c.toon(STONE[1], 0.10), s * 0.56, 0.50, 0.14));
      for (var i = -1; i <= 1; i++) {
        legs.push(limb(c, [[0, 0, 0], [s * 0.04, -0.30, 0]], 0.034, c.toon(STONE[2], 0.10), s * 0.48, 0.32, i * 0.26));
      }
    });
    eyes(c, 0.15, 0.62, 0.31, 0.08, 0.045, 0.04);
    core(c, 0.08, 0.095, 0.47, 0.095);
    sigil(c, 0.80, 0.02);
    c.g.userData.height = 0.90;
    return { legs: legs, body: body };
  }

  /* golem — SLAB COLOSSUS: a gold cation block inside a spinning electron
     sea, slate frame around it */
  function golem(c) {
    var legs = [];
    var body = addMesh(c, metalBlock({ nx: 3, ny: 3, nz: 2, d: 0.27, r: 0.115 }), c.toon(METAL), 0, 1.24, 0);
    electronSea(c, { x: 0, y: 1.24, z: 0, r: 0.74, h: 0.84, n: 40, color: SEA });
    bake(c, [
      box(0.70, 0.24, 0.58, 0, 0.80, 0),                               /* hips */
      box(0.34, 0.30, 0.34, 0, 1.74, 0.06),                            /* head */
      tet(0.30, -0.62, 1.56, 0, 0, 0, 0.2, 1, 0.9, 1),                 /* shoulders */
      tet(0.30, 0.62, 1.56, 0, 0, 0, -0.2, 1, 0.9, 1),
      box(0.20, 0.40, 0.24, -0.68, 1.18, 0.02),                        /* arms */
      box(0.20, 0.40, 0.24, 0.68, 1.18, 0.02),
      box(0.26, 0.22, 0.28, -0.70, 0.90, 0.06),                        /* fists */
      box(0.26, 0.22, 0.28, 0.70, 0.90, 0.06),
      box(0.30, 0.12, 0.36, -0.26, 0.14, 0.04),                        /* feet */
      box(0.30, 0.12, 0.36, 0.26, 0.14, 0.04)
    ], c.toon(STONE[0], 0.12));
    [-1, 1].forEach(function (s) {
      legs.push(limb(c, [[0, 0, 0], [0, -0.46, 0]], 0.14, c.toon(STONE[2], 0.12), s * 0.26, 0.46, 0));
    });
    eyes(c, 0.12, 1.78, 0.25, 0.09, 0.05, 0.04);
    core(c, 0.11, 0, 1.24, 0);
    sigil(c, 1.05, 0.02);
    c.g.userData.height = 1.90;
    return { legs: legs, body: body };
  }

  /* stalker — SPINE HUNTER: three stacked graphite sheets as a long flat
     body, horns and dorsal spines, four bent legs */
  function stalker(c) {
    var legs = [];
    var body = graphiteSheets(c, {
      s: 0.115, layers: 3, gap: 0.20, x: 0, y: 0.88, z: -0.04, nr: 0.055, sr: 0.020,
      nodeColor: STONE[1], stickColor: BOND,
      keep: function (x, z) { return Math.abs(x) <= 0.24 && Math.abs(z) <= 0.62; }
    });
    var stone = [
      tet(0.24, 0, 0.90, 0.62, 0, 0, 0, 1, 0.85, 1.35),                 /* head */
      box(0.26, 0.06, 0.20, 0, 0.78, 0.76),                             /* jaw */
      cone(0.06, 0.44, 4, -0.14, 1.10, 0.54, -0.55, 0, -0.20),          /* horns */
      cone(0.06, 0.44, 4, 0.14, 1.10, 0.54, -0.55, 0, 0.20),
      cone(0.09, 0.54, 4, 0, 0.84, -0.74, 1.2, 0, 0)                    /* tail */
    ];
    for (var i = 0; i < 4; i++) stone.push(tet(0.09, 0, 1.20 + i * 0.02, 0.28 - i * 0.22, -0.3, 0, 0));
    bake(c, stone, c.toon(STONE[3], 0.10));
    [-1, 1].forEach(function (s) {
      [[0.34, 0.18, 0.08], [-0.30, -0.16, -0.10]].forEach(function (lp) {
        legs.push(limb(c, [[0, 0, 0], [0.04, -0.24, lp[1]], [0.06, -0.64, lp[2]]], 0.042,
          c.toon(STONE[2], 0.10), s * 0.28, 0.66, lp[0]));
      });
    });
    eyes(c, 0.09, 0.94, 0.78, 0.07, 0.04, 0.04);
    core(c, 0.075, 0, 0.98, 0);
    sigil(c, 0.92, 0.02);
    c.g.userData.height = 1.42;
    return { legs: legs, body: body };
  }

  /* sentinel — OBELISK GATE: a tall ionic tower on a base slab, floating
     ion crown */
  function sentinel(c) {
    var body = ionicLattice(c, { nx: 3, ny: 6, nz: 3, d: 0.30, rc: 0.095, ra: 0.130, x: 0, y: 1.10, z: 0 });
    bake(c, [box(0.86, 0.18, 0.70, 0, 0.14, 0)], c.toon(STONE[3], 0.10));
    var crown = [];
    for (var i = 0; i < 3; i++) {
      var a = i / 3 * Math.PI * 2, isCat = i !== 1;
      var sh = addMesh(c, new T.IcosahedronGeometry(isCat ? 0.11 : 0.14, 1),
        c.toon(isCat ? ION_CAT : ION_AN), Math.cos(a) * 0.42, 2.30, Math.sin(a) * 0.42);
      sh.userData.orbitRing = a;
      crown.push(sh);
    }
    eyes(c, 0.15, 1.66, 0.45, 0.09, 0.05, 0.04);
    core(c, 0.10, 0.15, 1.25, 0.15);
    sigil(c, 0.95, 0.02);
    c.g.userData.orbit = crown;
    c.g.userData.orbitR = 0.42;
    c.g.userData.orbitY = 2.30;
    c.g.userData.orbitSpeed = 0.7;
    c.g.userData.height = 2.34;
    return { legs: [], body: body };
  }

  /* husk — SPLIT CORE: two cation halves pulled apart, core shard in the
     gap, one electron sea flowing through it */
  function husk(c) {
    var legs = [];
    var geo = metalBlock({ nx: 2, ny: 3, nz: 2, d: 0.20, r: 0.085 });
    var body = addMesh(c, geo, c.toon(METAL), -0.26, 0.82, 0);
    var right = new T.Mesh(geo, c.toon(METAL));
    right.position.set(0.52, 0, 0);
    right.castShadow = true; right.receiveShadow = true;
    body.add(right);
    electronSea(c, { x: 0, y: 0.82, z: 0, r: 0.56, h: 0.62, n: 32, color: SEA });
    bake(c, [
      tet(0.17, -0.30, 1.20, 0.02, 0, 0, -0.6),                        /* crown shards */
      tet(0.17, 0.30, 1.20, 0.02, 0, 0, 0.6),
      box(0.09, 0.40, 0.09, -0.42, 0.86, 0.10, 0, 0, 0.45),            /* arms */
      box(0.09, 0.40, 0.09, 0.42, 0.86, 0.10, 0, 0, -0.45),
      tet(0.10, -0.52, 0.64, 0.12),                                    /* hands */
      tet(0.10, 0.52, 0.64, 0.12)
    ], c.toon(STONE[0], 0.12));
    [-1, 1].forEach(function (s) {
      legs.push(limb(c, [[0, 0, 0], [0, -0.34, 0]], 0.06, c.toon(STONE[3], 0.12), s * 0.17, 0.39, 0));
    });
    eyes(c, 0.26, 1.00, 0.20, 0.07, 0.045, 0.04);
    core(c, 0.13, 0, 0.86, 0.06);
    sigil(c, 0.72, 0.02);
    c.g.userData.height = 1.34;
    return { legs: legs, body: body };
  }

  var BUILD = {
    boar: boar, slime: slime, wisp: wisp, crab: crab,
    golem: golem, stalker: stalker, sentinel: sentinel, husk: husk
  };

  /* ENEMY_TYPES is optional: this table lets the preview page load without
     the game, and gives each type a neon accent that matches its family. */
  var ACCENT = {
    boar: 0xff8a4c, slime: 0x6ff0c8, wisp: 0xffb066, crab: 0xa79cff,
    golem: 0x9fd8e6, stalker: 0xd39bff, sentinel: 0x8ff0e6, husk: 0xffa060
  };

  function build(typeId, colorOverride) {
    var fn = BUILD[typeId];
    if (!fn) return null;
    var hex = colorOverride || (typeof ENEMY_TYPES !== 'undefined' &&
      (ENEMY_TYPES.find(function (t) { return t.id === typeId; }) || {}).color) || ACCENT[typeId] || 0xa8e6cf;
    var c = ctx(hex);
    var parts = fn(c);
    c.g.userData.parts = parts;
    c.g.userData.style = 'obsidian-lattice';
    c.g.userData.accent = hex;
    c.g.userData.typeId = typeId;
    return c.g;
  }

  global.EnemyStyleB = {
    name: 'Obsidian Lattice',
    build: build,
    types: Object.keys(BUILD),
    accent: ACCENT,
    has: function (id) { return !!BUILD[id]; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
