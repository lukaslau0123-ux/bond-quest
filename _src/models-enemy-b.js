/* ============================================================
   models-enemy-b.js — "OBSIDIAN LATTICE" enemy art direction (Style B)
   ------------------------------------------------------------
   A proposed art style for all 8 enemy types, offered as an
   alternative to the current chunky toon look (Style A).

   The visual language, deliberately different from Style A:
     · matte near-black faceted body, flat shading, no gradients
     · the type colour appears only as glowing edge outlines,
       one emissive core shard, and a ground sigil ring
     · bodies are assembled from SEPARATED chunks with visible gaps,
       so every silhouette reads as a broken crystal lattice
     · no round eyes — a rune bar / sigil carries the "face" instead

   Pure procedural geometry. No assets, no game logic.
   Opt-in only: window.ENEMY_STYLE = 'b' (default stays Style A).
   ============================================================ */
(function (global) {
  'use strict';
  var T = global.THREE;
  if (!T) { global.EnemyStyleB = null; return; }

  /* slate greys: dark enough to read as stone, light enough that the solid
     body is a volume and not only a wireframe. A faint accent emissive keeps
     each type's family colour readable in the bright daytime world, where a
     pure MeshStandardMaterial would render almost black. */
  var STONE = [0x4d5862, 0x3d4750, 0x59646f, 0x333b43];

  /* One context per built model, so materials and edge materials are shared
     inside a body (cheap) but never across bodies (hit-flash stays local). */
  function ctx(hex) {
    var stones = {}, edges = {};
    return {
      hex: hex,
      g: new T.Group(),
      stone: function (i) {
        i = i % STONE.length;
        if (!stones[i]) stones[i] = new T.MeshStandardMaterial({
          color: STONE[i], roughness: 0.88, metalness: 0.10, flatShading: true,
          /* a whisper of the family colour, so the body never reads as a
             black silhouette in the bright overworld */
          emissive: new T.Color(hex).multiplyScalar(0.16)
        });
        return stones[i];
      },
      edge: function (op) {
        var k = op || 1;
        if (!edges[k]) edges[k] = new T.LineBasicMaterial({
          color: hex, transparent: true, opacity: op || 0.95, depthWrite: false, fog: false
        });
        return edges[k];
      }
    };
  }

  function glass(hex, op) {
    return new T.MeshBasicMaterial({
      color: hex, transparent: true, opacity: op === undefined ? 0.9 : op,
      depthWrite: false, toneMapped: false, side: T.DoubleSide
    });
  }

  /* A chunk = solid body + its glowing wire outline, as ONE object.
     The outline is a child, so it follows every limb rotation and orbit. */
  function chunk(c, geo, matIndex, x, y, z, sx, sy, sz) {
    var m = new T.Mesh(geo, c.stone(matIndex));
    m.position.set(x, y, z);
    if (sx !== undefined) m.scale.set(sx, sy === undefined ? sx : sy, sz === undefined ? sx : sz);
    m.castShadow = true; m.receiveShadow = true;
    var line = new T.LineSegments(new T.EdgesGeometry(geo, 28), c.edge());
    line.scale.setScalar(1.015);
    m.add(line);
    c.g.add(m);
    return m;
  }

  function core(c, size, x, y, z) {
    var m = new T.Mesh(new T.OctahedronGeometry(size, 0), glass(c.hex, 0.95));
    m.position.set(x, y, z);
    var halo = new T.Mesh(new T.OctahedronGeometry(size * 1.9, 0), glass(c.hex, 0.20));
    m.add(halo);
    c.g.add(m);
    m.userData.spin = 0.9;
    return m;
  }

  /* ground sigil: a faint disc plus a thin vertical rim, so the creature
     reads as anchored to the ground even though its body is mostly gaps */
  function sigil(c, radius, y) {
    var disc = new T.Mesh(new T.RingGeometry(radius * 0.84, radius, 32, 1), glass(c.hex, 0.22));
    disc.rotation.x = -Math.PI / 2; disc.position.y = y;
    c.g.add(disc);
    var rim = new T.LineSegments(
      new T.EdgesGeometry(new T.CylinderGeometry(radius, radius, 0.006, 24, 1, true)), c.edge(0.5));
    rim.position.y = y;
    c.g.add(rim);
    return disc;
  }

  /* ------------------------------------------------ the eight bodies ---- */

  /* boar — CHARGING WEDGE: stacked angular plates, forward tusks */
  function boar(c) {
    var legs = [];
    chunk(c, new T.BoxGeometry(0.72, 0.26, 0.62), 0, 0, 0.60, -0.02, 1.15, 1, 1.25);
    chunk(c, new T.BoxGeometry(0.56, 0.22, 0.50), 1, 0, 0.80, 0.18);
    chunk(c, new T.ConeGeometry(0.30, 0.46, 4), 2, 0, 0.90, 0.52).rotation.x = -0.35;
    [-1, 1].forEach(function (s) {
      chunk(c, new T.TetrahedronGeometry(0.16, 0), 3, s * 0.17, 1.00, 0.66, 1, 1.5, 1).rotation.z = s * 0.5;
      [[0.26, 0.24], [0.26, -0.26]].forEach(function (lp) {
        legs.push(chunk(c, new T.BoxGeometry(0.09, 0.36, 0.09), 2, s * lp[0], 0.20, lp[1]));
      });
    });
    chunk(c, new T.BoxGeometry(0.30, 0.05, 0.05), 3, 0, 0.97, 0.74);
    core(c, 0.075, 0, 0.74, 0.44);
    sigil(c, 0.95, 0.02);
    c.g.userData.height = 1.16;
    return { legs: legs, body: c.g.children[0] };
  }

  /* slime — BROKEN CELL: loose shard cluster around an empty middle */
  function slime(c) {
    chunk(c, new T.IcosahedronGeometry(0.30, 0), 1, 0, 0.34, 0, 1.1, 0.85, 1.1);
    for (var i = 0; i < 4; i++) {
      var a = i / 4 * Math.PI * 2 + 0.5;
      chunk(c, new T.TetrahedronGeometry(0.17, 0), i, Math.cos(a) * 0.34, 0.52 + (i % 2) * 0.12, Math.sin(a) * 0.34)
        .rotation.set(a, a * 0.6, i * 0.3);
    }
    chunk(c, new T.BoxGeometry(0.22, 0.05, 0.05), 2, 0, 0.40, 0.30);
    core(c, 0.085, 0, 0.38, 0);
    sigil(c, 0.66, 0.02);
    c.g.userData.height = 0.78;
    return { legs: [], body: c.g.children[0] };
  }

  /* wisp — SIGNAL SHARD: one tilted tetra plus three orbit shards */
  function wisp(c) {
    var body = chunk(c, new T.TetrahedronGeometry(0.40, 0), 0, 0, 0.96, 0);
    body.rotation.set(0.4, 0.2, 0.7);
    var orbit = [];
    for (var i = 0; i < 3; i++) {
      var a = i / 3 * Math.PI * 2;
      var sh = chunk(c, new T.OctahedronGeometry(0.13, 0), 2,
        Math.cos(a) * 0.58, 0.78 + i * 0.14, Math.sin(a) * 0.58, 1, 1.5, 1);
      sh.userData.orbitRing = a;
      orbit.push(sh);
    }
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

  /* crab — CLAW LATTICE: wide flat plate, two long angular claws */
  function crab(c) {
    var legs = [];
    chunk(c, new T.BoxGeometry(0.92, 0.20, 0.46), 0, 0, 0.44, 0);
    chunk(c, new T.BoxGeometry(0.40, 0.14, 0.22), 2, 0, 0.56, 0.20);
    [-1, 1].forEach(function (s) {
      chunk(c, new T.BoxGeometry(0.40, 0.08, 0.10), 1, s * 0.62, 0.52, 0.22).rotation.z = -s * 0.22;
      var claw = chunk(c, new T.TetrahedronGeometry(0.19, 0), 3, s * 0.86, 0.50, 0.40, 1, 0.8, 1.5);
      claw.rotation.y = s * 0.5;
      legs.push(claw);
      for (var i = -1; i <= 1; i++) {
        legs.push(chunk(c, new T.BoxGeometry(0.06, 0.30, 0.06), 2, s * 0.46, 0.17, i * 0.26));
      }
    });
    core(c, 0.08, 0, 0.60, 0.30);
    sigil(c, 0.80, 0.02);
    c.g.userData.height = 0.90;
    return { legs: legs, body: c.g.children[0] };
  }

  /* golem — SLAB COLOSSUS: big separated slabs, huge shoulders */
  function golem(c) {
    var legs = [];
    chunk(c, new T.BoxGeometry(0.70, 0.26, 0.60), 2, 0, 0.80, 0);
    chunk(c, new T.BoxGeometry(0.96, 0.52, 0.56), 0, 0, 1.28, 0);
    chunk(c, new T.BoxGeometry(0.34, 0.30, 0.34), 1, 0, 1.70, 0.06);
    chunk(c, new T.BoxGeometry(0.40, 0.08, 0.06), 3, 0, 1.70, 0.26);
    [-1, 1].forEach(function (s) {
      chunk(c, new T.TetrahedronGeometry(0.30, 0), 1, s * 0.62, 1.52, 0, 1, 0.9, 1);
      chunk(c, new T.BoxGeometry(0.20, 0.40, 0.24), 2, s * 0.66, 1.16, 0.02);
      chunk(c, new T.BoxGeometry(0.26, 0.22, 0.28), 3, s * 0.68, 0.90, 0.06);
      legs.push(chunk(c, new T.BoxGeometry(0.26, 0.46, 0.28), 2, s * 0.26, 0.46, 0));
      chunk(c, new T.BoxGeometry(0.30, 0.12, 0.36), 1, s * 0.26, 0.14, 0.04);
    });
    core(c, 0.11, 0, 1.30, 0.30);
    sigil(c, 1.05, 0.02);
    c.g.userData.height = 1.90;
    return { legs: legs, body: c.g.children[1] };
  }

  /* stalker — SPINE HUNTER: long horizontal wedge, segmented dorsal spines */
  function stalker(c) {
    var legs = [];
    chunk(c, new T.BoxGeometry(0.42, 0.30, 1.10), 0, 0, 0.86, -0.04).rotation.x = 0.06;
    chunk(c, new T.TetrahedronGeometry(0.24, 0), 2, 0, 0.90, 0.62, 1, 0.85, 1.35);
    chunk(c, new T.BoxGeometry(0.26, 0.06, 0.20), 3, 0, 0.78, 0.76);
    [-1, 1].forEach(function (s) {
      var horn = chunk(c, new T.ConeGeometry(0.06, 0.44, 4), 2, s * 0.14, 1.08, 0.54);
      horn.rotation.set(-0.55, 0, s * 0.20);
      [[0.28, 0.34], [0.28, -0.30]].forEach(function (lp, i) {
        var thigh = chunk(c, new T.BoxGeometry(0.08, 0.44, 0.08), 2, s * lp[0], 0.58, lp[1]);
        thigh.rotation.x = i ? 0.5 : -0.5;
        legs.push(thigh);
        var shin = chunk(c, new T.BoxGeometry(0.06, 0.46, 0.06), 3, s * (lp[0] + 0.05), 0.24, lp[1] - 0.07);
        shin.rotation.x = i ? -0.32 : 0.32;
        legs.push(shin);
      });
    });
    for (var i = 0; i < 4; i++) {
      chunk(c, new T.TetrahedronGeometry(0.09, 0), 3, 0, 1.02 + i * 0.02, 0.28 - i * 0.22).rotation.x = -0.3;
    }
    chunk(c, new T.ConeGeometry(0.09, 0.54, 4), 2, 0, 0.84, -0.72).rotation.x = 1.2;
    core(c, 0.075, 0, 0.92, 0.34);
    sigil(c, 0.92, 0.02);
    c.g.userData.height = 1.42;
    return { legs: legs, body: c.g.children[0] };
  }

  /* sentinel — OBELISK GATE: tall stacked prisms with gaps, floating crown */
  function sentinel(c) {
    var legs = [];
    chunk(c, new T.BoxGeometry(0.86, 0.18, 0.70), 3, 0, 0.22, 0);
    chunk(c, new T.BoxGeometry(0.62, 0.66, 0.52), 0, 0, 0.68, 0);
    chunk(c, new T.BoxGeometry(0.50, 0.54, 0.44), 1, 0, 1.34, 0);
    chunk(c, new T.BoxGeometry(0.34, 0.40, 0.32), 2, 0, 1.90, 0.02);
    chunk(c, new T.BoxGeometry(0.14, 0.06, 0.05), 3, 0, 1.94, 0.18);
    chunk(c, new T.BoxGeometry(0.44, 0.04, 0.04), 3, 0, 1.08, 0.27);
    var crown = [];
    for (var i = 0; i < 3; i++) {
      var a = i / 3 * Math.PI * 2;
      var sh = chunk(c, new T.OctahedronGeometry(0.10, 0), 1,
        Math.cos(a) * 0.42, 2.30, Math.sin(a) * 0.42, 1, 1.6, 1);
      sh.userData.orbitRing = a;
      crown.push(sh);
    }
    core(c, 0.10, 0, 1.34, 0.22);
    sigil(c, 0.95, 0.02);
    c.g.userData.orbit = crown;
    c.g.userData.orbitR = 0.42;
    c.g.userData.orbitY = 2.30;
    c.g.userData.orbitSpeed = 0.7;
    c.g.userData.height = 2.34;
    return { legs: legs, body: c.g.children[1] };
  }

  /* husk — SPLIT CORE: two halves pulled apart, core shard in the gap */
  function husk(c) {
    var legs = [];
    [-1, 1].forEach(function (s) {
      chunk(c, new T.BoxGeometry(0.30, 0.60, 0.42), s < 0 ? 0 : 1, s * 0.24, 0.82, 0).rotation.z = s * 0.10;
      chunk(c, new T.TetrahedronGeometry(0.17, 0), 2, s * 0.30, 1.16, 0.02).rotation.z = s * 0.6;
      legs.push(chunk(c, new T.BoxGeometry(0.11, 0.34, 0.11), 3, s * 0.17, 0.22, 0));
      var arm = chunk(c, new T.BoxGeometry(0.09, 0.40, 0.09), 2, s * 0.42, 0.86, 0.10);
      arm.rotation.z = -s * 0.45;
      chunk(c, new T.TetrahedronGeometry(0.10, 0), 3, s * 0.52, 0.64, 0.12);
    });
    core(c, 0.13, 0, 0.88, 0.06);
    sigil(c, 0.72, 0.02);
    c.g.userData.height = 1.34;
    return { legs: legs, body: c.g.children[0] };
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
