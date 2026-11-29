/*3d makta plastenika,plastenik je radjen po stvarnim dimenzijama i sve podatke vuce iz baze podataka */
(function () {
  'use strict';
  const SG = (window.SG = window.SG || {});
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

  SG.createTwin = function (stage, hotspots, opts) {
    opts = opts || {};
    const THREE = window.THREE, canvas = stage.querySelector('canvas');
    if (!THREE || !canvas) return null;
    let renderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }); }
    catch (e) { return null; }
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 160);
    const target = new THREE.Vector3(0, 1.75, 0);

    /* Za odsjaje na citvoj maketi i plasteniku */
    (function () {
      const pm = new THREE.PMREMGenerator(renderer), env = new THREE.Scene();
      env.add(new THREE.Mesh(new THREE.BoxGeometry(60, 60, 60), new THREE.MeshBasicMaterial({ color: 0x0a0c0f, side: THREE.BackSide })));
      const soft = (x, y, z, w, h, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
      soft(0, 24, 4, 22, 14, 0xb9c0c8); soft(-24, 8, 10, 12, 18, 0x7f9fd6); soft(22, 6, -14, 10, 14, 0xd9c4a0); soft(4, 3, 26, 26, 5, 0x4c6656);
      scene.environment = pm.fromScene(env, 0.035).texture;
      pm.dispose();
    })();

    /* ===== Mjere (1 = 10 cm): širina 45 cm, dužina 50 cm; visine su 5  */
    const W = 4.5, D = 5.0, HF = 2.5, HB = 4.2, hw = W / 2, hd = D / 2;
    const roofLen = Math.hypot(D, HB - HF), roofAng = Math.atan2(HB - HF, D);
    const roofY = z => HB - (z + hd) * (HB - HF) / D;
    const PX = -0.35, PZ = -hd + 0.95;           // stub s elektronikom
    const SOIL_TOP = 0.5;

    /* ===== Teksture iz koda ===== */
    function canvasTex(w, h, draw) {
      const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t;
    }
    let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const turfTex = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#2f7a2c'; g.fillRect(0, 0, w, h);
      const greens = ['#3e9a35', '#276b26', '#4fae3f', '#1f5a20', '#359032'];
      for (let i = 0; i < 5200; i++) { const x = rnd() * w, y = rnd() * h, a = rnd() * 6.28, l = 3 + rnd() * 5; g.strokeStyle = greens[i % 5]; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    });
    turfTex.wrapS = turfTex.wrapT = THREE.RepeatWrapping; turfTex.repeat.set(4, 4);
    const netTex = canvasTex(32, 32, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 5; g.strokeRect(0, 0, w, h); });
    netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping; netTex.repeat.set(9, 9);
    const qrTex = canvasTex(256, 304, (g, w) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, 304);
      g.fillStyle = '#1f9d4d'; const n = 21, c = 10, o = 23;
      const finder = (i, j) => { g.fillRect(o + i * c, o + j * c, 7 * c, 7 * c); g.fillStyle = '#fff'; g.fillRect(o + (i + 1) * c, o + (j + 1) * c, 5 * c, 5 * c); g.fillStyle = '#1f9d4d'; g.fillRect(o + (i + 2) * c, o + (j + 2) * c, 3 * c, 3 * c); };
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const corner = (i < 8 && j < 8) || (i > 12 && j < 8) || (i < 8 && j > 12); if (!corner && rnd() > 0.52) g.fillRect(o + i * c, o + j * c, c, c); }
      finder(0, 0); finder(14, 0); finder(0, 14);
      g.fillRect(0, 250, w, 54); g.fillStyle = '#fff'; g.font = '700 30px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SCAN ME', w / 2, 278);
    });

    /* ===== Materijali ===== */
    const M = {
      frame: new THREE.MeshStandardMaterial({ color: 0xc6cbd0, metalness: 0.75, roughness: 0.34 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0xdcecff, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.15, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.8 }),
      net: new THREE.MeshStandardMaterial({ color: 0xffffff, map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.9, envMapIntensity: 0.3 }),
      wood: new THREE.MeshStandardMaterial({ color: 0xd4b182, roughness: 0.8, envMapIntensity: 0.3 }),
      turf: new THREE.MeshStandardMaterial({ color: 0xffffff, map: turfTex, roughness: 1, envMapIntensity: 0.1 }),
      soil: new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 1, envMapIntensity: 0.1 }),
      stem: new THREE.MeshStandardMaterial({ color: 0x3c6b2a, roughness: 0.85, envMapIntensity: 0.25 }),
      bush: new THREE.MeshStandardMaterial({ color: 0x5fae3e, roughness: 0.9, flatShading: true, envMapIntensity: 0.25 }),
      yellow: new THREE.MeshStandardMaterial({ color: 0xf0b400, roughness: 0.3, envMapIntensity: 0.7 }),
      red: new THREE.MeshStandardMaterial({ color: 0xd61c10, roughness: 0.28, envMapIntensity: 0.7 }),
      box: new THREE.MeshStandardMaterial({ color: 0xa5aaad, roughness: 0.65, envMapIntensity: 0.4 }),
      pcb: new THREE.MeshStandardMaterial({ color: 0x1d7a3c, roughness: 0.5 }),
      relay: new THREE.MeshStandardMaterial({ color: 0x1c56c9, roughness: 0.5 }),
      relayCube: new THREE.MeshStandardMaterial({ color: 0x2f7df0, roughness: 0.4 }),
      black: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.5, envMapIntensity: 0.5 }),
      white: new THREE.MeshStandardMaterial({ color: 0xf4f5f6, roughness: 0.5 }),
      sticker: new THREE.MeshStandardMaterial({ color: 0xf2d01c, roughness: 0.5 }),
      qr: new THREE.MeshStandardMaterial({ color: 0xffffff, map: qrTex, roughness: 0.6, envMapIntensity: 0.3 }),
      statusLed: new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
      grow: new THREE.MeshStandardMaterial({ color: 0x3a2a55, emissive: 0xa45cff, emissiveIntensity: 1 }),
      hose: new THREE.MeshStandardMaterial({ color: 0xe6f2ff, transparent: true, opacity: 0.55, roughness: 0.2, emissive: 0x2f9bff, emissiveIntensity: 0, depthWrite: false }),
      cup: new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 }),
      water: new THREE.MeshStandardMaterial({ color: 0x4aa8ff, transparent: true, opacity: 0.6, roughness: 0.1, emissive: 0x1e90ff, emissiveIntensity: 0, depthWrite: false }),
      cell: new THREE.MeshStandardMaterial({ color: 0x0f1c3d, metalness: 0.5, roughness: 0.22, emissive: 0x1a55d6, emissiveIntensity: 0 }),
      ring: new THREE.MeshBasicMaterial({ color: 0x30d158 }),
      edge: new THREE.MeshStandardMaterial({ color: 0xeef6ff, transparent: true, opacity: 0.75, roughness: 0.15, envMapIntensity: 1.5 }),
      metal: new THREE.MeshStandardMaterial({ color: 0xd9dcdf, metalness: 0.9, roughness: 0.28 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xd4a52a, metalness: 0.8, roughness: 0.35 }),
      chip: new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.4 }),
      usb: new THREE.MeshStandardMaterial({ color: 0x1f6fe0, roughness: 0.5 }),
      act: new THREE.MeshBasicMaterial({ color: 0x30d158 }),
      bead: new THREE.MeshBasicMaterial({ color: 0x7cc4ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
      outline: new THREE.MeshBasicMaterial({ color: 0x9dffc0, side: THREE.BackSide }),
    };
    /* three r128 računa u linearnom prostoru, pa se sRGB boje iz dizajna prvo pretvaraju. */
    const col = hex => new THREE.Color(hex).convertSRGBToLinear();
    for (const k in M) { M[k].color.convertSRGBToLinear(); if (M[k].emissive) M[k].emissive.convertSRGBToLinear(); }
    const LEAF_BASE = [0x2f7a35, 0x235f2a, 0x3d8f3a].map(col), BUSH_BASE = col(0x5fae3e), SICK = col(0xb39b3a);
    M.leaves = LEAF_BASE.map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, envMapIntensity: 0.3 }));
    const SOIL_DRY = col(0x7a5a3c), SOIL_WET = col(0x21160e);
    const LEVEL = { good: col(0x30d158), warn: col(0xff9f0a), crit: col(0xff453a), off: col(0x8e8e93) };

    /* ===== Graditelji ===== */
    const world = new THREE.Group(); scene.add(world);
    const UP = new THREE.Vector3(0, 1, 0);
    function beam(parent, a, b, t, mat) {
      const A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]);
      const d = new THREE.Vector3().subVectors(B, A), len = d.length();
      const m = new THREE.Mesh(new THREE.BoxGeometry(t, len, t), mat || M.frame);
      m.position.copy(A).add(B).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(UP, d.normalize());
      m.castShadow = true; parent.add(m); return m;
    }
    function box(parent, w, h, d, mat, x, y, z) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    }
    function glassPane(geo) { const m = new THREE.Mesh(geo, M.glass); m.renderOrder = 2; world.add(m); return m; }
    function tube(points, r, mat) {
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(p[0], p[1], p[2]))), 64, r, 7), mat);
      world.add(m); return m;
    }
    function shape(pts) { const s = new THREE.Shape(); pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]))); s.closePath(); return new THREE.ShapeGeometry(s); }

    /* ===== Dijelovi na koje se može kliknuti =====
       tag() označava mreže koje pripadaju dijelu (za klik i obris), proxy() dodaje nevidljivu metu oko sitnih senzora. */
    const PART = {}, pickable = [];
    function tag(id, obj, noOutline) {
      const p = PART[id] || (PART[id] = { id, outline: [] });
      obj.traverse(m => { if (!m.isMesh) return; m.userData.part = id; if (noOutline) m.userData.noOutline = true; pickable.push(m); });
      return obj;
    }
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    function proxy(id, x, y, z, r) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), hidden); m.position.set(x, y, z); world.add(m); tag(id, m, true); }

    /* Daska s umjetnom travom; svijetleći rub ispod nje prati ocjenu zdravlja biljke. */
    const BW = 7.3, BD = 6.4;
    box(world, BW, 0.2, BD, M.wood, 0, -0.18, 0);
    box(world, BW - 0.1, 0.08, BD - 0.1, M.turf, 0, -0.04, 0).castShadow = false;
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(BW + 0.16, BD + 0.16), M.ring);
    ring.rotation.x = -Math.PI / 2; ring.position.y = -0.283; world.add(ring);

    /* Aluminijski okvir */
    const T = 0.14;
    for (const x of [-hw, hw]) {
      beam(world, [x, 0, hd], [x, HF, hd], T); beam(world, [x, 0, -hd], [x, HB, -hd], T);
      beam(world, [x, 0.07, -hd], [x, 0.07, hd], T);
      beam(world, [x, HB, -hd], [x, HF, hd], T);
    }
    for (const z of [-hd, hd]) { beam(world, [-hw, 0.07, z], [hw, 0.07, z], T); beam(world, [-hw, z < 0 ? HB : HF, z], [hw, z < 0 ? HB : HF, z], T); }
    beam(world, [-hw, HF, -hd], [-hw, HF, hd], 0.07);

    /* Pleksiglas: prednji i zadnji zid, desna strana cijela, lijeva dolje pleksiglas a gore mrežica */
    glassPane(new THREE.PlaneGeometry(W, HF)).position.set(0, HF / 2, hd);
    glassPane(new THREE.PlaneGeometry(W, HB)).position.set(0, HB / 2, -hd);
    const right = glassPane(shape([[-hd, 0], [hd, 0], [hd, HF], [-hd, HB]])); right.rotation.y = -Math.PI / 2; right.position.x = hw;
    const leftLow = glassPane(new THREE.PlaneGeometry(D, HF)); leftLow.rotation.y = Math.PI / 2; leftLow.position.set(-hw, HF / 2, 0);
    const net = new THREE.Mesh(shape([[-hd, HF], [hd, HF], [-hd, HB]]), M.net); net.rotation.y = -Math.PI / 2; net.position.x = -hw; net.renderOrder = 2; world.add(net);

    /* Krov: ploča koja leži na kosim profilima, sa šarkom na zadnjem (višem) rubu */
    const roof = new THREE.Group(); roof.position.set(0, HB + 0.09, -hd - 0.02); roof.rotation.x = roofAng; world.add(roof);
    const LW = W + 0.16, LL = roofLen + 0.12;
    const lid = new THREE.Mesh(new THREE.PlaneGeometry(LW, LL), M.glass); lid.rotation.x = -Math.PI / 2; lid.position.z = LL / 2 - 0.04; lid.renderOrder = 3; roof.add(lid);
    /* Svijetli rubovi ploče, da se pleksiglas vidi i kad je krov podignut. */
    for (const x of [-LW / 2, LW / 2]) tag('roof', beam(roof, [x, 0, -0.04], [x, 0, LL - 0.04], 0.035, M.edge)).castShadow = false;
    for (const z of [-0.04, LL - 0.04]) tag('roof', beam(roof, [-LW / 2, 0, z], [LW / 2, 0, z], 0.035, M.edge)).castShadow = false;
    const solar = new THREE.Group(); solar.position.set(-1.35, 0.05, 0.62); roof.add(solar);
    tag('solar', box(solar, 1.25, 0.05, 0.95, M.black, 0, 0, 0));
    for (let i = 0; i < 4; i++) tag('solar', box(solar, 0.27, 0.012, 0.85, M.cell, -0.45 + i * 0.3, 0.03, 0), true);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.025, 1.19), [M.white, M.white, M.qr, M.white, M.white, M.white]);
    plate.position.set(1.45, 0.035, roofLen - 0.8); plate.castShadow = true; roof.add(plate);

    /* Zemlja */
    box(world, W - 0.3, SOIL_TOP, D - 0.3, M.soil, 0, SOIL_TOP / 2, 0).castShadow = false;
    for (const p of [[-1.05, 1.15, 0.9], [0.55, 1.45, 0.8], [1.25, -0.2, 1.0], [-0.6, -0.9, 1.1]]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), M.soil); m.scale.set(p[2], 0.16, p[2]); m.position.set(p[0], SOIL_TOP, p[1]); m.receiveShadow = true; world.add(m);
    }

    /* Biljke: žuta i crvena ukrasna paprika, zeleni grmić */
    const leafGeo = new THREE.SphereGeometry(0.5, 10, 8), fruitGeo = new THREE.SphereGeometry(0.5, 10, 8);
    const plants = [];
    function pepper(x, z, mat, size) {
      const g = new THREE.Group();
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + rnd(), h = (0.5 + rnd() * 0.45) * size, hold = new THREE.Group(); hold.rotation.y = a;
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.022, h, 5), M.stem); st.position.y = h / 2; st.rotation.z = -0.3 - rnd() * 0.3; st.position.x = 0.12 * size; hold.add(st); g.add(hold);
      }
      for (let i = 0; i < 20; i++) {
        const a = i * 2.4 + rnd(), r = (0.16 + rnd() * 0.36) * size, y = (0.18 + rnd() * 0.62) * size, hold = new THREE.Group();
        hold.position.set(Math.cos(a) * r, y, Math.sin(a) * r); hold.rotation.y = -a;
        const leaf = new THREE.Mesh(leafGeo, M.leaves[i % 3]); leaf.scale.set(0.34 * size, 0.035, 0.15 * size); leaf.rotation.z = -0.25 - rnd() * 0.5; leaf.castShadow = true; hold.add(leaf); g.add(hold);
      }
      for (let i = 0; i < 17; i++) {
        const a = i * 2.4 + 1.2 + rnd(), r = (0.1 + rnd() * 0.4) * size, y = (0.5 + rnd() * 0.6) * size;
        const fr = new THREE.Mesh(fruitGeo, mat); fr.scale.set(0.15, 0.4, 0.15);
        fr.position.set(Math.cos(a) * r, y, Math.sin(a) * r); fr.rotation.set((rnd() - 0.5) * 0.9, 0, (rnd() - 0.5) * 0.9); fr.castShadow = true; g.add(fr);
      }
      g.position.set(x, SOIL_TOP + 0.08, z); g.userData.phase = rnd() * 6.28; world.add(g); plants.push(g);
    }
    pepper(-1.1, 1.05, M.yellow, 1.7);
    pepper(0.5, 1.3, M.red, 1.55);
    const bush = new THREE.Group();
    const bMain = new THREE.Mesh(new THREE.IcosahedronGeometry(0.66, 4), M.bush); bMain.scale.y = 0.82; bMain.position.y = 0.5; bMain.castShadow = true; bush.add(bMain);
    for (let i = 0; i < 7; i++) { const a = i * 0.9, s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26 + rnd() * 0.12, 3), M.bush); s.position.set(Math.cos(a) * 0.5, 0.3 + rnd() * 0.45, Math.sin(a) * 0.5); s.castShadow = true; bush.add(s); }
    bush.position.set(1.25, SOIL_TOP, -0.2); bush.userData.phase = 1.3; world.add(bush); plants.push(bush);

    /* Stub s elektronikom: kutija s pločom, relejni modul, senzor svjetla na vrhu */
    const postTop = roofY(PZ) - 0.12;
    beam(world, [PX, SOIL_TOP, PZ], [PX, postTop, PZ], 0.14);

    /* Raspberry Pi 4 na sivoj kutiji: ploča 85 × 56 mm, GPIO gore, Ethernet i USB desno, napajanje i HDMI dolje */
    tag('pi', box(world, 1.3, 1.0, 0.55, M.box, PX + 0.1, 3.0, PZ + 0.36));
    const pi = new THREE.Group(); pi.position.set(PX + 0.1, 3.0, PZ + 0.65); world.add(pi);
    tag('pi', box(pi, 0.85, 0.56, 0.03, M.pcb, 0, 0, 0));
    const piParts = new THREE.Group(); pi.add(piParts);
    box(piParts, 0.51, 0.05, 0.085, M.chip, -0.13, 0.235, 0.055);
    box(piParts, 0.49, 0.022, 0.1, M.gold, -0.13, 0.235, 0.058);
    box(piParts, 0.15, 0.15, 0.022, M.metal, -0.1, -0.01, 0.026);
    box(piParts, 0.1, 0.14, 0.016, M.chip, 0.08, -0.01, 0.023);
    box(piParts, 0.12, 0.075, 0.02, M.metal, -0.32, 0.12, 0.025);
    box(piParts, 0.07, 0.07, 0.014, M.chip, 0.2, 0.0, 0.022);
    box(piParts, 0.21, 0.16, 0.135, M.metal, 0.34, 0.17, 0.082);
    for (const y of [-0.005, -0.17]) box(piParts, 0.175, 0.135, 0.16, M.metal, 0.36, y, 0.095);
    box(piParts, 0.012, 0.085, 0.035, M.usb, 0.449, -0.005, 0.095);
    box(piParts, 0.012, 0.085, 0.035, M.chip, 0.449, -0.17, 0.095);
    box(piParts, 0.09, 0.035, 0.035, M.metal, -0.31, -0.262, 0.032);
    for (const x of [-0.17, -0.04]) box(piParts, 0.07, 0.035, 0.03, M.metal, x, -0.262, 0.03);
    box(piParts, 0.06, 0.06, 0.06, M.chip, 0.1, -0.25, 0.045);
    tag('pi', piParts, true);
    const led = (parent, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), mat || M.statusLed); m.position.set(x, y, z); parent.add(m); return m; };
    led(pi, -0.395, -0.2, 0.024); led(pi, -0.395, -0.14, 0.024, M.act);

    /* Relejni modul s četiri releja */
    tag('relay', box(world, 0.52, 1.0, 0.1, M.relay, PX + 1.12, 3.0, PZ + 0.3));
    for (let i = 0; i < 4; i++) tag('relay', box(world, 0.3, 0.19, 0.16, M.relayCube, PX + 1.12, 2.66 + i * 0.23, PZ + 0.42));
    led(world, PX + 1.3, 3.42, PZ + 0.37);

    /* Senzor svjetla na vrhu stuba */
    tag('light', box(world, 0.34, 0.1, 0.2, M.relay, PX, postTop - 0.02, PZ + 0.14));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.white); dome.position.set(PX + 0.08, postTop + 0.03, PZ + 0.2); world.add(dome); tag('light', dome, true);
    proxy('light', PX + 0.04, postTop, PZ + 0.16, 0.26);
    tube([[PX + 0.3, 2.5, PZ + 0.5], [-0.5, 1.7, -0.2], [-1.45, 1.15, 1.2], [-1.62, 0.9, 1.88]], 0.02, new THREE.MeshStandardMaterial({ color: col(0xff8a1f), roughness: 0.6 }));
    tube([[PX - 0.3, 2.5, PZ + 0.5], [PX - 0.5, 3.0, PZ + 0.75], [PX - 0.15, 3.6, PZ + 0.35], [PX, postTop - 0.05, PZ + 0.24]], 0.018, M.white);
    tube([[PX + 1.3, 2.6, PZ + 0.3], [1.3, 2.35, -1.75], [1.75, 2.6, -2.1], [1.45, 2.95, -2.25]], 0.02, M.black);

    /* Senzor temperature i vlažnosti zraka na stubu, sonda vlažnosti u zemlji */
    tag('th', box(world, 0.2, 0.26, 0.1, M.white, PX, 1.5, PZ + 0.12));
    proxy('th', PX, 1.5, PZ + 0.14, 0.26);
    tag('soil', box(world, 0.1, 0.42, 0.03, M.black, -1.62, SOIL_TOP + 0.16, 1.9));
    tag('soil', box(world, 0.12, 0.12, 0.05, M.white, -1.62, SOIL_TOP + 0.4, 1.9));
    proxy('soil', -1.62, SOIL_TOP + 0.3, 1.9, 0.28);

    /* Ventilator na zadnjem zidu */
    const fan = new THREE.Group(); fan.position.set(1.42, HB - 0.92, -hd + 0.2); world.add(fan);
    const F = 0.6;
    for (const s of [-1, 1]) { box(fan, 1.2, 0.1, 0.26, M.black, 0, s * (F - 0.05), 0); box(fan, 0.1, 1.2, 0.26, M.black, s * (F - 0.05), 0, 0); }
    const fring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.045, 8, 40), M.black); fan.add(fring);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.18, 24), M.black); hub.rotation.x = Math.PI / 2; fan.add(hub);
    const stick = new THREE.Mesh(new THREE.CircleGeometry(0.15, 24), M.sticker); stick.position.z = 0.095; fan.add(stick);
    for (let i = 0; i < 7; i++) {
      const hold = new THREE.Group(); hold.rotation.z = i / 7 * Math.PI * 2;
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.02), M.black); bl.position.x = 0.35; bl.rotation.x = 0.55; bl.userData.noOutline = true; hold.add(bl); fan.add(hold);
    }
    hub.userData.noOutline = true; tag('fan', fan);

    /* Ljubičasta LED traka: uz gornji zadnji profil i uz lijevi kosi profil */
    tag('led', box(world, W - 0.5, 0.05, 0.07, M.grow, 0, HB - 0.14, -hd + 0.13)).castShadow = false;
    tag('led', beam(world, [-hw + 0.13, HB - 0.16, -hd + 0.3], [-hw + 0.13, HF - 0.13, hd - 0.3], 0.055, M.grow)).castShadow = false;

    /* Čaša s vodom i pumpom, crijevo do biljaka */
    const CX = hw + 0.78, CZ = -0.9;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.43, 1.15, 28, 1, true), M.cup); cup.position.set(CX, 0.575, CZ); cup.renderOrder = 3; world.add(cup);
    const cupBase = new THREE.Mesh(new THREE.CircleGeometry(0.43, 28), M.cup); cupBase.rotation.x = -Math.PI / 2; cupBase.position.set(CX, 0.012, CZ); world.add(cupBase);
    const water = new THREE.Mesh(new THREE.CylinderGeometry(0.485, 0.435, 0.52, 28), M.water); water.position.set(CX, 0.28, CZ); water.renderOrder = 2; world.add(water);
    tag('pump', box(world, 0.3, 0.2, 0.2, M.white, CX, 0.13, CZ)).castShadow = false;
    tag('pump', cup, true); tag('pump', water, true);
    const hoseCurve = new THREE.CatmullRomCurve3([[CX, 0.25, CZ], [CX + 0.05, 1.0, CZ + 0.1], [CX - 0.2, 1.32, CZ + 0.5], [hw + 0.4, 0.9, 0.0], [hw, 0.68, 0.5], [1.5, 0.6, 1.0], [0.6, 0.58, 0.45], [-0.4, 0.58, 1.0], [-1.3, 0.58, 0.45], [-1.6, 0.58, -0.35]].map(p => new THREE.Vector3(p[0], p[1], p[2])));
    const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 64, 0.055, 7), M.hose); hose.renderOrder = 2; world.add(hose); tag('pump', hose, true);
    /* Kapi koje putuju kroz crijevo dok je zalijevanje uključeno */
    const beads = []; const beadGeo = new THREE.SphereGeometry(0.058, 10, 8);
    for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(beadGeo, M.bead); b.renderOrder = 4; b.visible = false; world.add(b); beads.push(b); }

    /* Magla za vlažnost zraka */
    const mistTex = canvasTex(64, 64, g => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
    const MIST = 60, mistPos = new Float32Array(MIST * 3);
    for (let i = 0; i < MIST; i++) { mistPos[i * 3] = (rnd() - 0.5) * (W - 0.7); mistPos[i * 3 + 1] = 0.8 + rnd() * 1.5; mistPos[i * 3 + 2] = (rnd() - 0.5) * (D - 0.7); }
    const mistGeo = new THREE.BufferGeometry(); mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
    const mistMat = new THREE.PointsMaterial({ map: mistTex, size: 1.0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xbfe2ff });
    const mist = new THREE.Points(mistGeo, mistMat); mist.renderOrder = 1; world.add(mist);

    /* ===== Svjetla ===== */
    const hemi = new THREE.HemisphereLight(0xc4dcff, 0x16201a, 0.5); scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff3df, 1.5);
    sun.position.set(5.5, 9.5, 4.5); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -6.5, right: 6.5, top: 6.5, bottom: -6.5, near: 1, far: 30 });
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x8fb6ff, 0.5); rim.position.set(-7, 5, -8); scene.add(rim);
    /* Ljubičasto svjetlo trake: jače kad senzor svjetla mjeri mrak, da se unutrašnjost vidi. */
    const grow = new THREE.PointLight(col(0xa868ff), 0.6, 9, 1.5); grow.position.set(-0.7, 3.2, -0.9); scene.add(grow);

    /* ===== Obrisi dijelova: uvećana kopija mreže okrenuta naopako, vidi se samo kao svijetli rub ===== */
    const sz = new THREE.Vector3();
    for (const m of pickable) {
      if (m.userData.noOutline) continue;
      const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox();
      g.boundingBox.getSize(sz);
      if (Math.min(sz.x, sz.y, sz.z) < 1e-3) continue;
      const h = new THREE.Mesh(g, M.outline); h.position.copy(m.position); h.quaternion.copy(m.quaternion);
      h.scale.set(m.scale.x * (1 + 0.07 / (sz.x * m.scale.x)), m.scale.y * (1 + 0.07 / (sz.y * m.scale.y)), m.scale.z * (1 + 0.07 / (sz.z * m.scale.z)));
      h.visible = false; m.parent.add(h); PART[m.userData.part].outline.push(h);
    }

    /* Gdje kamera stane kad se dio otvori: tačka u koju gleda, udaljenost i ugao iz kojeg se dio najbolje vidi. */
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const FOCUS = {
      pi: { at: V(PX + 0.1, 3.0, PZ + 0.6), dist: 6.4, az: 0.5, pol: 1.22 },
      relay: { at: V(PX + 1.12, 3.02, PZ + 0.4), dist: 5.8, az: 0.28, pol: 1.22 },
      th: { at: V(PX, 1.5, PZ + 0.14), dist: 5.6, az: 0.25, pol: 0.95 },
      soil: { at: V(-1.62, SOIL_TOP + 0.25, 1.9), dist: 5.4, az: -0.45, pol: 1.08 },
      light: { at: V(PX + 0.05, postTop - 0.02, PZ + 0.18), dist: 5.2, az: 0.5, pol: 1.2 },
      pump: { at: V(CX - 0.25, 0.7, CZ + 0.3), dist: 8.5, az: 1.15, pol: 1.12 },
      roof: { at: V(0, 0, LL / 2), obj: roof, dist: 16, az: 0.62, pol: 0.98 },
      fan: { at: V(1.42, HB - 0.92, -hd + 0.2), dist: 6.8, az: 0.22, pol: 1.25 },
      led: { at: V(-0.5, HB - 0.5, -hd + 0.6), dist: 11, az: 0.4, pol: 1.25 },
      solar: { at: V(0, 0, 0), obj: solar, dist: 7, az: -0.55, pol: 0.86 },
    };
    function worldPos(f, out) { out.copy(f.at); if (f.obj) f.obj.localToWorld(out); return out; }

    /* ===== Stanje koje se glatko približava ciljnim vrijednostima ===== */
    const tgt = { open: 0, water: 0, day: 0.55, soil: 0.55, mist: 0.1, vigor: 1, pv: 0 };
    const cur = Object.assign({}, tgt);

    /* ===== Kamera: povlačenje okreće model, klik na dio mu prilazi ===== */
    const HOME_POL = 1.17;
    const view = { az: 0.78, pol: HOME_POL, center: 0.78, phase: 0, vel: 0, radius: 22, intro: reduce ? 1 : 0, idleAt: 0, w: 1, h: 1 };
    const foc = { id: null, t: 0, pos: V(0, 0, 0), goal: V(0, 0, 0), dist: 8, goalDist: 8, sx: 0, sy: 0, gsx: 0, gsy: 0, goalAz: null, goalPol: HOME_POL, offset: false };
    const look = V(0, 0, 0);
    let drag = null, hoverId = null, pointer = null, flash = 0;
    function place() {
      const e = 1 - Math.pow(1 - view.intro, 3), k = foc.t < 0.5 ? 4 * foc.t * foc.t * foc.t : 1 - Math.pow(-2 * foc.t + 2, 3) / 2;
      const r = lerp(view.radius * (1 + (1 - e) * 0.5), foc.dist, k), az = view.az - (1 - e) * 0.9;
      look.copy(target).lerp(foc.pos, k);
      camera.position.set(look.x + r * Math.sin(az) * Math.sin(view.pol), look.y + r * Math.cos(view.pol), look.z + r * Math.cos(az) * Math.sin(view.pol));
      camera.lookAt(look);
      return k;
    }
    function showOutline() { for (const id in PART) { const on = id === foc.id || id === hoverId; for (const h of PART[id].outline) h.visible = on; } }

    /* Koji je dio pod pokazivačem: zraka kroz tačku na platnu, prvi pogođeni dio. */
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    function partAt(cx, cy) {
      const r = canvas.getBoundingClientRect();
      ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      /* Rub krova prelazi preko unutrašnjosti, pa krov dobija klik samo kad iza njega nema drugog dijela. */
      const hits = ray.intersectObjects(pickable, false);
      for (const h of hits) if (h.object.userData.part !== 'roof') return h.object.userData.part;
      return hits.length ? 'roof' : null;
    }
    function setHover(id) {
      if (id === hoverId) return;
      hoverId = id; showOutline(); canvas.style.cursor = id ? 'pointer' : '';
      if (opts.onHover) opts.onHover(id);
    }
    canvas.addEventListener('pointerdown', e => {
      drag = { x: e.clientX, y: e.clientY, az: view.az, pol: view.pol, touch: e.pointerType === 'touch', px: e.clientX, t: performance.now(), moved: false };
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { }
      view.vel = 0;
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag) { if (e.pointerType === 'mouse') pointer = { x: e.clientX, y: e.clientY }; return; }
      if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
        drag.moved = true; drag.x = e.clientX; drag.y = e.clientY; drag.px = e.clientX;
        foc.goalAz = null; stage.classList.add('is-dragging'); setHover(null);
      }
      view.az = drag.az - (e.clientX - drag.x) * 0.0075;
      if (!drag.touch) view.pol = clamp(drag.pol - (e.clientY - drag.y) * 0.005, 0.8, 1.42);
      view.vel = -(e.clientX - drag.px) * 0.0075; drag.px = e.clientX;
    });
    canvas.addEventListener('pointerup', e => {
      if (!drag) return;
      const click = !drag.moved && performance.now() - drag.t < 700;
      drag = null; stage.classList.remove('is-dragging'); view.idleAt = performance.now(); view.center = view.az; view.phase = 0;
      if (click && opts.onPick) opts.onPick(partAt(e.clientX, e.clientY));
    });
    canvas.addEventListener('pointercancel', () => { drag = null; stage.classList.remove('is-dragging'); });
    canvas.addEventListener('pointerleave', () => { pointer = null; setHover(null); });
    canvas.addEventListener('keydown', e => {
      const k = { ArrowLeft: -0.18, ArrowRight: 0.18 }[e.key];
      if (!k) return;
      e.preventDefault(); foc.goalAz = null; view.az += k; view.center = view.az; view.phase = 0; view.idleAt = performance.now();
    });

    /* ===== Oznake: 3D tačke projicirane na ekran. Tačke na krovu se pomjeraju zajedno s njim. ===== */
    const anchors = {
      temp: { at: V(PX, 1.42, PZ + 0.18) }, rh: { at: V(1.9, 1.95, -1.2) }, soil: { at: V(-1.62, SOIL_TOP + 0.5, 1.9) }, light: { at: V(PX + 0.08, postTop + 0.1, PZ + 0.2) },
      pi: { at: V(PX - 0.32, 3.4, PZ + 0.66) }, relay: { at: V(PX + 1.12, 3.0, PZ + 0.52) }, pump: { at: V(CX, 1.2, CZ) },
      fan: { at: V(1.42, HB - 0.92, -hd + 0.32) }, led: { at: V(-hw + 0.13, (HB + HF) / 2 - 0.15, 0) },
      roof: { at: V(0.55, 0.02, LL - 0.3), obj: roof }, solar: { at: V(-0.5, 0.06, 0.1), obj: solar },
    };
    const spots = (hotspots || []).map(el => ({ el, a: anchors[el.dataset.a] || { at: V(0, 1, 0) } }));
    const v3 = new THREE.Vector3();
    function project() {
      for (const s of spots) {
        worldPos(s.a, v3).project(camera);
        const x = (v3.x * 0.5 + 0.5) * view.w, y = (-v3.y * 0.5 + 0.5) * view.h;
        s.el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)';
        s.el.style.zIndex = String(1000 - Math.round(v3.z * 1000));
      }
    }

    /* Najmanja udaljenost kamere s koje cijeli model stane u kadar pri svakom uglu okretanja:
       obrisi daske i krova se projiciraju i traži se udaljenost na kojoj ostaju unutar margina. */
    const OUTLINE = [], R0 = Math.hypot(BW, BD) / 2 + 0.05, R1 = Math.hypot(hw, hd) + 0.25;
    for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; OUTLINE.push([Math.cos(a) * R0, -0.3, Math.sin(a) * R0], [Math.cos(a) * R1, HB + 0.55, Math.sin(a) * R1]); }
    function fit() {
      const save = { r: view.radius, i: view.intro, t: foc.t, pol: view.pol }; view.intro = 1; foc.t = 0; view.pol = HOME_POL;
      const headroom = 1 - Math.min(0.42, 150 / Math.max(1, view.h));
      let lo = 8, hi = 110;
      for (let n = 0; n < 16; n++) {
        const mid = (lo + hi) / 2; view.radius = mid; place(); camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        let ok = true;
        for (const p of OUTLINE) { v3.set(p[0], p[1], p[2]).project(camera); if (Math.abs(v3.x) > 0.95 || v3.y > headroom || v3.y < -0.93) { ok = false; break; } }
        if (ok) hi = mid; else lo = mid;
      }
      view.radius = save.r; view.intro = save.i; foc.t = save.t; view.pol = save.pol;
      return hi;
    }
    function resize() {
      const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
      view.w = w; view.h = h;
      renderer.setSize(w, h, false);
      if (foc.offset) { camera.clearViewOffset(); foc.offset = false; }
      camera.aspect = w / h; camera.updateProjectionMatrix();
      view.radius = fit();
    }
    if (window.ResizeObserver) new ResizeObserver(resize).observe(stage); else window.addEventListener('resize', resize);
    resize();

    /* ===== Petlja ===== */
    const ACT_DIM = col(0x0d3a1a), ACT_ON = col(0x5dff8a);
    let prev = performance.now(), visible = true, raf = 0, time = 0;
    function frame(now) {
      raf = requestAnimationFrame(frame);
      /* Vremenska oznaka kadra zna biti starija od performance.now(), pa dt nikad ne smije biti negativan (kamera bi išla unazad). */
      const dt = clamp((now - prev) / 1000, 0, 0.05); prev = Math.max(prev, now); time += dt;
      if (view.intro < 1) view.intro = Math.min(1, view.intro + dt / 2.2);
      for (const k in tgt) cur[k] = reduce ? tgt[k] : damp(cur[k], tgt[k], k === 'open' ? 2.6 : 3.2, dt);

      /* prilazak dijelu i povratak */
      foc.t = reduce ? (foc.id ? 1 : 0) : clamp(foc.t + (foc.id ? 1 : -1) * dt / 1.15, 0, 1);
      if (foc.id) worldPos(FOCUS[foc.id], foc.goal);
      const kd = reduce ? 1 : 1 - Math.exp(-5 * dt);
      foc.pos.lerp(foc.goal, kd); foc.dist = lerp(foc.dist, foc.goalDist, kd);
      foc.sx = lerp(foc.sx, foc.gsx, kd); foc.sy = lerp(foc.sy, foc.gsy, kd);

      if (!drag || !drag.moved) {
        if (foc.goalAz !== null) {
          const ka = reduce ? 1 : 1 - Math.exp(-3.4 * dt);
          view.az = lerp(view.az, foc.goalAz, ka); view.pol = lerp(view.pol, foc.goalPol, ka);
          view.center = view.az; view.phase = 0; view.idleAt = now; view.vel = 0;
          if (Math.abs(view.az - foc.goalAz) < 0.002 && Math.abs(view.pol - foc.goalPol) < 0.002) foc.goalAz = null;
        }
        else if (Math.abs(view.vel) > 0.0004) { view.az += view.vel; view.vel *= 0.92; view.center = view.az; view.phase = 0; view.idleAt = now; }
        else if (!reduce && now - view.idleAt > 2500) { view.phase += dt * 0.16; view.az = view.center + Math.sin(view.phase) * (foc.id ? 0.09 : 0.34); }
      }
      const k = place();
      /* Kad je kartica s detaljima otvorena, slika se pomjera u stranu da dio ne ostane ispod nje. */
      if (k > 0.001) { camera.setViewOffset(view.w, view.h, foc.sx * k * view.w, foc.sy * k * view.h, view.w, view.h); foc.offset = true; }
      else if (foc.offset) { camera.clearViewOffset(); foc.offset = false; }

      if (pointer && !drag) { camera.updateMatrixWorld(); setHover(partAt(pointer.x, pointer.y)); pointer = null; }

      const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
      roof.rotation.x = roofAng - cur.open * 0.3;
      M.hose.emissiveIntensity = cur.water * (0.75 + 0.5 * pulse);
      M.water.emissiveIntensity = cur.water * (0.35 + 0.25 * pulse);
      M.soil.color.copy(SOIL_DRY).lerp(SOIL_WET, clamp(cur.soil, 0, 1));
      const sick = clamp(1 - cur.vigor, 0, 1) * 0.85;
      M.leaves.forEach((m, i) => m.color.copy(LEAF_BASE[i]).lerp(SICK, sick));
      M.bush.color.copy(BUSH_BASE).lerp(SICK, sick);
      mistMat.opacity = cur.mist * 0.2;
      M.cell.emissiveIntensity = cur.pv * 0.9;
      /* zelena lampica na Raspberry Pi-u zatreperi kad stigne novo očitanje */
      flash = Math.max(0, flash - dt * 2.2);
      M.act.color.copy(ACT_DIM).lerp(ACT_ON, reduce ? 0.6 : flash * (0.55 + 0.45 * Math.sin(time * 38)));
      M.outline.color.setRGB(0.32 + 0.1 * pulse, 1, 0.52 + 0.1 * pulse);

      /* kapi vode putuju kroz crijevo */
      const flow = cur.water > 0.02;
      M.bead.opacity = cur.water * 0.85;
      for (let i = 0; i < beads.length; i++) {
        const b = beads[i]; b.visible = flow; if (!flow) continue;
        const u = ((reduce ? 0 : time * 0.16) + i / beads.length) % 1;
        hoseCurve.getPointAt(u, b.position); b.scale.setScalar(0.35 + 0.65 * Math.sin(Math.PI * u));
      }

      sun.intensity = 0.1 + 2.0 * cur.day;
      hemi.intensity = 0.16 + 0.5 * cur.day;
      rim.intensity = 0.5 - 0.2 * cur.day;
      grow.intensity = 0.35 + 1.9 * (1 - cur.day);
      M.grow.emissiveIntensity = 0.7 + 1.3 * (1 - cur.day);
      renderer.toneMappingExposure = lerp(1.0, 1.12, cur.day);

      if (!reduce) {
        for (const g of plants) g.rotation.z = Math.sin(time * 0.9 + g.userData.phase) * 0.02;
        const p = mistGeo.attributes.position;
        for (let i = 0; i < MIST; i++) { let y = p.getY(i) + dt * 0.06; if (y > 2.3) y = 0.8; p.setY(i, y); }
        p.needsUpdate = true;
      }
      world.updateMatrixWorld();
      project();
      renderer.render(scene, camera);
    }
    function run(on) {
      if (on && !raf) { prev = performance.now(); raf = requestAnimationFrame(frame); }
      else if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
    }
    if (window.IntersectionObserver) new IntersectionObserver(es => { visible = es[0].isIntersecting; run(visible && !document.hidden); }, { threshold: 0.02 }).observe(stage);
    document.addEventListener('visibilitychange', () => run(visible && !document.hidden));
    /* Ako grafička kartica izgubi WebGL kontekst (npr. telefon u pozadini), pauziraj i nastavi kad se vrati. */
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); run(false); }, false);
    canvas.addEventListener('webglcontextrestored', () => run(visible && !document.hidden), false);
    run(true);
    stage.classList.add('has-3d');

    return {
      parts: Object.keys(FOCUS),
      /* Vrijednosti iz baze -> ciljno stanje modela. Nedefinisano znači „senzor ne šalje”. */
      update(d) {
        const num = SG.isNum;
        tgt.open = d.windows ? 1 : 0;
        tgt.water = d.watering ? 1 : 0;
        tgt.day = num(d.light) ? Math.pow(clamp(d.light / 1000, 0, 1), 0.6) : 0.55;
        tgt.soil = num(d.soil) ? clamp((d.soil - 15) / 65, 0, 1) : 0.55;
        tgt.mist = num(d.rh) ? clamp((d.rh - 55) / 40, 0, 1) : 0.1;
        tgt.vigor = num(d.score) ? clamp(d.score / 100, 0, 1) : 1;
        tgt.pv = num(d.pvP) ? clamp(d.pvP / 40, 0, 1) : 0;
        M.ring.color.copy(LEVEL[d.level] || LEVEL.good);
      },
      /* Kamera prilazi dijelu. sx i sy su udio širine i visine za koji se slika pomjera od kartice s detaljima. */
      focus(id, sx, sy) {
        const f = FOCUS[id]; if (!f) return;
        const fresh = foc.t < 0.02;
        foc.id = id; foc.goalDist = f.dist; foc.gsx = sx || 0; foc.gsy = sy || 0;
        worldPos(f, foc.goal);
        if (fresh) { foc.pos.copy(foc.goal); foc.dist = f.dist; foc.sx = foc.gsx; foc.sy = foc.gsy; }
        foc.goalAz = f.az + Math.round((view.az - f.az) / (Math.PI * 2)) * Math.PI * 2; foc.goalPol = f.pol;
        showOutline();
      },
      blur() { if (!foc.id) return; foc.id = null; foc.goalAz = view.az; foc.goalPol = HOME_POL; showOutline(); },
      /* Novo očitanje je stiglo iz baze. */
      ping() { flash = 1; },
    };
  };
})();
