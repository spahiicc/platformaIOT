/* SmartGreenhouse: sloj podataka.
   Čita Firebase Realtime Database (isti projekat i isti ključevi kao aplikacija ASD Garden)
   i javlja promjene ostatku stranice. Redoslijed pokušaja:
     1. Firebase Web SDK (WebSocket, promjene stižu odmah)
     2. REST upiti svake 3 sekunde, ako se SDK ne može učitati ili ne isporuči podatke
     3. Demo podaci, jasno označeni, ako baza uopće nije dostupna */
(function () {
  'use strict';
  const SG = (window.SG = window.SG || {});

  /* ===== Konfiguracija (vrijednosti iz app/src/main/res/values/firebase.xml) ===== */
  SG.config = {
    firebase: {
      apiKey: 'AIzaSyC-Geo8DmSqfv0IstPexyhJu4ZhuCinjVM',
      databaseURL: 'https://smartmonitor-7b800-default-rtdb.europe-west1.firebasedatabase.app',
      projectId: 'smartmonitor-7b800',
      storageBucket: 'smartmonitor-7b800.firebasestorage.app',
      messagingSenderId: '962149812381',
    },
    sdkVersion: '10.12.2',
    defaultCamera: 'http://10.67.238.122:5000/video_feed',
    allowControl: true,   // false = prekidači su samo za prikaz, stranica ništa ne upisuje u bazu
    demoFallback: true,   // false = bez demo podataka kad baza nije dostupna
  };
  const CFG = SG.config;
  const DB = CFG.firebase.databaseURL;

  /* ===== Prijava: baza je privatna (pravila traže auth != null) =====
     Stranica se prijavljuje anonimno (Firebase Authentication > Sign-in method > Anonymous mora biti uključen).
     Isti korisnik se pamti u pregledniku, pa se pri svakom otvaranju ne pravi novi. */
  const AUTH_KEY = 'sg.fbAuth.v1';
  const Auth = {
    tok: null, exp: 0, busy: null,
    async call(url, body, form) {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }, body });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error('Prijava: ' + ((j.error && j.error.message) || ('HTTP ' + r.status)));
      return j;
    },
    async token(force) {
      if (!force && this.tok && Date.now() < this.exp - 120e3) return this.tok;
      if (this.busy) return this.busy;
      this.busy = (async () => {
        const key = CFG.firebase.apiKey;
        let saved = null; try { saved = localStorage.getItem(AUTH_KEY); } catch (e) { }
        let t = null, rt = null, ex = 3600;
        if (saved) {
          try {
            const j = await this.call('https://securetoken.googleapis.com/v1/token?key=' + key, 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(saved), true);
            t = j.id_token; rt = j.refresh_token; ex = +j.expires_in || 3600;
          } catch (e) { /* korisnik obrisan ili token istekao: napravi novog */ }
        }
        if (!t) {
          const j = await this.call('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + key, JSON.stringify({ returnSecureToken: true }));
          t = j.idToken; rt = j.refreshToken; ex = +j.expiresIn || 3600;
        }
        try { localStorage.setItem(AUTH_KEY, rt); } catch (e) { }
        this.tok = t; this.exp = Date.now() + ex * 1000;
        return t;
      })().finally(() => { this.busy = null; });
      return this.busy;
    },
    /* Adresa za REST s tokenom. Ako prijava ne uspije, pokušava bez tokena (radi dok su pravila javna). */
    async url(path) {
      try { return DB + '/' + path + '.json?auth=' + encodeURIComponent(await restToken()); }
      catch (e) { S.error = e.message; console.warn(e.message); return DB + '/' + path + '.json'; }
    },
  };
  SG.auth = Auth;

  /* ===== Pomoćne funkcije ===== */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const isNum = v => typeof v === 'number' && isFinite(v);
  const HOUR = 3600e3, DAY = 86400e3;
  function fmt(v, d) {
    if (!isNum(v)) return '—';
    d = d == null ? 1 : d;
    let s = Math.abs(v).toFixed(d), parts = s.split('.'), a = parts[0];
    if (a.length > 4) a = a.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (v < 0 && +s !== 0 ? '−' : '') + a + (parts[1] ? ',' + parts[1] : '');
  }
  const p2 = n => String(n).padStart(2, '0');
  const hhmm = t => { const d = new Date(t); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
  function ago(t) {
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 5) return 'upravo';
    if (s < 60) return 'prije ' + s + ' s';
    const m = Math.floor(s / 60);
    if (m < 60) return 'prije ' + m + ' min';
    return 'prije ' + Math.floor(m / 60) + ' h';
  }
  Object.assign(SG, { clamp, isNum, fmt, hhmm, ago, HOUR, DAY });

  /* ===== Pragovi: „Univerzalni profil” iz aplikacije ===== */
  const T = (SG.T = {
    soilCrit: 30, soilLow: 45, soilHigh: 80,
    tCold: 10, tCool: 18, tWarm: 28, tHot: 35,
    lVLow: 100, lLow: 200, lOk: 800, lHigh: 1200,
    rhLow: 40, rhHigh: 85, batLow: 20,
  });
  SG.METRICS = {
    temp:  { name: 'Temperatura',     unit: '°C',  d: 1, lo: 0, hi: 45,   band: [T.tCool, T.tWarm],    key: 'senzori/temperatura' },
    soil:  { name: 'Vlažnost zemlje', unit: '%',   d: 1, lo: 0, hi: 100,  band: [T.soilLow, T.soilHigh], key: 'senzori/vlaznost_zemlje' },
    rh:    { name: 'Vlažnost zraka',  unit: '%',   d: 1, lo: 0, hi: 100,  band: [T.rhLow, T.rhHigh],   key: 'senzori/vlaznost_zraka' },
    light: { name: 'Svjetlost',       unit: 'lux', d: 0, lo: 0, hi: 1400, band: [T.lLow, T.lHigh],     key: 'senzori/svjetlost' },
  };
  /* Stadij „vegetativni rast” iz aplikacije, mg/kg. */
  SG.NPK = { n: [30, 60], p: [15, 35], k: [90, 200] };
  SG.SOIL = { ph: [6.0, 7.0], ec: [0.8, 2.5] };

  /* ===== Čitanje ključeva: isti nazivi i alternativni nazivi kao u aplikaciji ===== */
  const ALIAS = {
    temp: ['temperatura'], soil: ['vlaznost_zemlje'], rh: ['vlaznost_zraka'], light: ['svjetlost'],
    pvV: ['solar_napon', 'napon_panela', 'panel_napon'], pvI: ['solar_struja', 'struja_panela', 'panel_struja'], pvP: ['solar_snaga', 'snaga_panela', 'panel_snaga'],
    batV: ['baterija_napon', 'napon_baterije'], batI: ['baterija_struja', 'struja_baterije'],
    batImA: ['struja_ma', 'baterija_struja_ma', 'struja_baterije_ma'], batPct: ['baterija_postotak', 'baterija_procenat', 'postotak_baterije'],
    loadP: ['potrosnja_snaga', 'potrosnja', 'snaga_potrosnje'],
    n: ['azot', 'minerali_azot', 'minerali_n', 'npk_n'], p: ['fosfor', 'minerali_fosfor', 'minerali_p', 'npk_p'], k: ['kalij', 'minerali_kalij', 'minerali_k', 'npk_k'],
    ph: ['ph', 'ph_zemlje', 'minerali_ph'], ec: ['ec', 'ec_zemlje', 'provodljivost', 'minerali_ec'],
  };
  /* Ugniježđeni čvorovi se poravnaju: senzori/solar/napon se čita kao solar_napon. */
  function flatten(o, pre, out) {
    out = out || {};
    for (const k in o || {}) {
      const v = o[k], key = (pre ? pre + '_' : '') + k;
      if (v && typeof v === 'object') flatten(v, key, out); else out[key.toLowerCase()] = v;
    }
    return out;
  }
  function pick(flat, m) {
    const a = ALIAS[m]; if (!a) return undefined;
    for (const k of a) {
      const v = flat[k];
      if (isNum(v)) return v;
      if (typeof v === 'string' && v.trim() !== '' && isFinite(+v)) return +v;
    }
    return undefined;
  }
  /* Baterija: isti tipovi i krivulje kao u aplikaciji ASD Garden 4.0 (Energija ▸ postavke).
     Tip se čita iz greenhouse_config/energy/bat kad je dostupan; inače se pogađa iz napona
     (do 4,5 V je Li-ion 1S, zadana baterija plastenika: 3 × 18650 paralelno). */
  const BATS = {
    li1: { name: 'Li-ion 3,7 V (1S)', chem: 'li', cells: 1 }, li2: { name: 'Li-ion 7,4 V (2S)', chem: 'li', cells: 2 }, li3: { name: 'Li-ion 11,1 V (3S)', chem: 'li', cells: 3 },
    lfp4: { name: 'LiFePO4 12,8 V (4S)', chem: 'lfp', cells: 4 }, lfp8: { name: 'LiFePO4 25,6 V (8S)', chem: 'lfp', cells: 8 },
    pb12: { name: 'Olovna 12 V', chem: 'pb', cells: 6 }, pb24: { name: 'Olovna 24 V', chem: 'pb', cells: 12 },
  };
  const CURVE = {
    li:  [[3.0, 0], [3.45, 5], [3.68, 10], [3.74, 20], [3.77, 30], [3.79, 40], [3.82, 50], [3.87, 60], [3.92, 70], [3.98, 80], [4.06, 90], [4.2, 100]],
    lfp: [[2.5, 0], [3.0, 10], [3.2, 20], [3.22, 30], [3.25, 40], [3.26, 50], [3.27, 60], [3.3, 70], [3.32, 80], [3.35, 90], [3.4, 100]],
    pb:  [[1.75, 0], [1.885, 10], [1.93, 20], [1.958, 30], [1.983, 40], [2.01, 50], [2.033, 60], [2.053, 70], [2.07, 80], [2.083, 90], [2.117, 100]],
  };
  SG.batType = null;   // ključ iz BATS kad ga aplikacija sačuva u bazi
  const fits = (b, v) => { const c = CURVE[b.chem]; return v >= b.cells * c[0][0] * 0.8 && v <= b.cells * c[c.length - 1][0] * 1.15; };
  function batFor(v) {
    /* Tip iz postavki aplikacije, osim ako izmjereni napon uopće ne odgovara tom tipu (npr. stara postavka 12,8 V uz bateriju od 3,7 V). */
    if (SG.batType && BATS[SG.batType] && (!isNum(v) || fits(BATS[SG.batType], v))) return BATS[SG.batType];
    if (!isNum(v) || v <= 4.5) return BATS.li1;
    if (v <= 9) return BATS.li2;
    if (v <= 16) return BATS.lfp4;
    return BATS.lfp8;
  }
  SG.batName = v => batFor(v).name;
  /* Potrošnja bez senzora: procjena iz postavki aplikacije (Energija ▸ postavke), zadano 0,8 W kao u aplikaciji. */
  SG.energyCfg = null;
  SG.loadEstimate = () => { const w = SG.energyCfg && +SG.energyCfg.loadW; return isFinite(w) && w > 0 ? w : 0.8; };
  function socFromV(v) {
    const b = batFor(v), c = CURVE[b.chem], x = v / b.cells;
    if (x <= c[0][0]) return 0;
    for (let i = 1; i < c.length; i++) if (x <= c[i][0]) return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * (x - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
    return 100;
  }
  const svp = t => 0.6108 * Math.exp(17.27 * t / (t + 237.3));
  function metric(flat, m) {
    switch (m) {
      case 'pvP': { const p = pick(flat, 'pvP'); if (isNum(p)) return p; const v = pick(flat, 'pvV'), i = pick(flat, 'pvI'); return isNum(v) && isNum(i) ? Math.max(0, v * i) : undefined; }
      case 'ec': { const e = pick(flat, 'ec'); return isNum(e) ? (e > 20 ? e / 1000 : e) : undefined; }
      case 'vpd': { const t = pick(flat, 'temp'), h = pick(flat, 'rh'); return isNum(t) && isNum(h) ? svp(t) * (1 - clamp(h, 0, 100) / 100) : undefined; }
      case 'dew': { const t = pick(flat, 'temp'), h = pick(flat, 'rh'); if (!isNum(t) || !isNum(h) || h <= 0) return undefined; const g = Math.log(h / 100) + 17.62 * t / (243.12 + t); return 243.12 * g / (17.62 - g); }
      /* Postoci ne mogu izaći iz 0–100, čak ni kad nekalibrisan senzor pošalje sirovu vrijednost (npr. 155). */
      case 'soil': case 'rh': { const v = pick(flat, m); return isNum(v) ? clamp(v, 0, 100) : undefined; }
      case 'batI': { const i = pick(flat, 'batI'); if (isNum(i)) return i; const ma = pick(flat, 'batImA'); return isNum(ma) ? ma / 1000 : undefined; }
      case 'batPct': { const p = pick(flat, 'batPct'); if (isNum(p)) return clamp(p, 0, 100); const v = pick(flat, 'batV'); return isNum(v) ? socFromV(v) : undefined; }
      default: return pick(flat, m);
    }
  }

  /* ===== Stanje ===== */
  const S = (SG.state = {
    mode: 'connecting',   // connecting | live | offline | demo
    transport: null,      // sdk | rest | demo
    flat: {}, set: {}, cam: null,
    last: 0,              // zadnje uspješno čitanje
    changed: 0,           // zadnja promjena vrijednosti koju je stranica vidjela
    hist: [],             // [{ t, d: { temp, soil, rh, light, ... } }]
    error: null,
  });
  SG.val = m => metric(S.flat, m);
  SG.has = m => isNum(pick(S.flat, m));
  SG.series = (m, since) => {
    const out = [];
    for (const s of S.hist) { if (s.t < since) continue; const v = s.d[m]; if (isNum(v)) out.push([s.t, v]); }
    return out;
  };

  const listeners = {};
  SG.on = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };
  function emit(ev) { (listeners[ev] || []).forEach(fn => { try { fn(S); } catch (e) { console.error(e); } }); }
  function setMode(m) { if (S.mode !== m) { S.mode = m; emit('status'); } }

  /* ===== Historija: baza čuva samo trenutno stanje, pa se uzorci bilježe u pregledniku ===== */
  const HKEY = 'sg.hist.v1', HIST_METRICS = ['temp', 'soil', 'rh', 'light', 'pvP', 'batPct'], STEP = 30e3, KEEP = DAY;
  function loadHist() {
    try {
      const arr = JSON.parse(localStorage.getItem(HKEY) || '[]'), min = Date.now() - KEEP;
      return Array.isArray(arr) ? arr.filter(s => s && s.t > min && s.d) : [];
    } catch (e) { return []; }
  }
  function saveHist() { try { localStorage.setItem(HKEY, JSON.stringify(S.hist)); } catch (e) { /* privatni prozor ili pun prostor */ } }
  function pushSample(t) {
    const d = {};
    for (const m of HIST_METRICS) { const v = metric(S.flat, m); if (isNum(v)) d[m] = +v.toFixed(2); }
    const last = S.hist[S.hist.length - 1];
    if (last && t - last.t < STEP) { last.d = d; return; }
    S.hist.push({ t, d });
    const min = t - KEEP;
    while (S.hist.length && S.hist[0].t < min) S.hist.shift();
    if (S.mode === 'live') saveHist();
  }

  /* ===== Prijem podataka =====
     Kao u aplikaciji: uređaj piše očitanja u senzori/ i u napajanje/trenutno/ (energija, voda),
     pa se oba čvora spajaju u jedan skup (senzori/ ima prednost kod istog ključa). */
  let lastSig = null, rawSen = null, rawPow = null;
  const merged = () => Object.assign({}, rawPow && typeof rawPow === 'object' ? rawPow : {}, rawSen && typeof rawSen === 'object' ? rawSen : {});
  function gotEnergyCfg(e) { SG.energyCfg = e && typeof e === 'object' ? e : null; const b = e && typeof e === 'object' ? e.bat : null; const nb = typeof b === 'string' && BATS[b] ? b : null; if (nb !== SG.batType) { SG.batType = nb; emit('sensors'); } }
  function gotSensors(raw, transport) {
    raw = raw && typeof raw === 'object' ? raw : {};
    if (transport !== 'demo' && S.mode === 'demo') stopDemo();
    const flat = flatten(raw), sig = JSON.stringify(flat), now = Date.now();
    if (lastSig !== null && sig !== lastSig) S.changed = now;
    lastSig = sig;
    S.flat = flat; S.last = now; S.transport = transport; S.error = null;
    S.cam = typeof flat.kamera_url === 'string' && flat.kamera_url ? flat.kamera_url : null;
    setMode(transport === 'demo' ? 'demo' : 'live');
    pushSample(now);
    emit('sensors');
  }
  let realSet = null;   // zadnje postavke iz prave baze, da ih gašenje dema ne obriše
  function gotSettings(o, demo) {
    S.set = Object.assign({}, S.set, o && typeof o === 'object' ? o : {});
    if (!demo) realSet = Object.assign({}, S.set);
    S.setLoaded = true;
    emit('settings');
  }

  /* ===== 1. Firebase Web SDK =====
     Stranica čita bazu kao:
     a) račun prijavljen u aplikaciju ASD Garden na ovoj stranici (prijava se dijeli s aplikacijom), ili
     b) anonimni korisnik stranice (Authentication ▸ Sign-in method ▸ Anonymous). On je u zasebnoj
        Firebase instanci „sg-site”, da se anonimna prijava stranice ne miješa s prijavom u aplikaciji. */
  let sdk = null, offs = [], F = null, A = null, M0 = null, appAuth = null, appDb = null, siteDb = null, appUid = null;
  const appUser = () => (appAuth && appAuth.currentUser && !appAuth.currentUser.isAnonymous ? appAuth.currentUser : null);
  const denied = e => /permission|denied|401|403/i.test(String(e && (e.code || e.message || e)));
  function subscribeSdk(db) {
    offs.forEach(off => { try { off(); } catch (e) { } }); offs = [];
    sdk = { db, ref: F.ref, set: F.set };
    offs.push(F.onValue(F.ref(db, 'napajanje/trenutno'), snap => { S.powDenied = false; rawPow = snap.val(); if (S.transport === 'sdk') gotSensors(merged(), 'sdk'); },
      err => { S.powDenied = denied(err); console.warn('napajanje/trenutno:', err && (err.code || err.message)); emit('sensors'); }));
    offs.push(F.onValue(F.ref(db, 'greenhouse_config/energy'), snap => gotEnergyCfg(snap.val()), () => { }));
    offs.push(F.onValue(F.ref(db, 'senzori'), snap => { stopRest(); rawSen = snap.val(); gotSensors(merged(), 'sdk'); }, err => {
      /* SDK je odbijen (npr. pravila baze): prebaci se na REST čak i ako je SDK ranije radio. */
      S.error = err && (err.code || err.message); if (S.transport === 'sdk') S.transport = null; sdk = null; startRest();
    }));
    offs.push(F.onValue(F.ref(db, 'postavke'), snap => gotSettings(snap.val()), () => { }));
    offs.push(F.onValue(F.ref(db, '.info/connected'), snap => {
      if (S.transport !== 'sdk') return;
      setMode(snap.val() ? 'live' : 'offline');
    }));
  }
  async function siteDatabase() {
    if (siteDb) return siteDb;
    const siteApp = M0.initializeApp(CFG.firebase, 'sg-site');
    /* Prijava prije čitanja: privatna baza odbija neprijavljene. */
    if (A) { try { await A.signInAnonymously(A.getAuth(siteApp)); } catch (e) { S.error = 'Prijava: ' + (e.code || e.message); console.warn(S.error); } }
    return (siteDb = F.getDatabase(siteApp));
  }
  async function startSdk() {
    const base = 'https://www.gstatic.com/firebasejs/' + CFG.sdkVersion + '/';
    const mods = await Promise.all([import(base + 'firebase-app.js'), import(base + 'firebase-database.js'), import(base + 'firebase-auth.js').catch(() => null)]);
    M0 = mods[0]; F = mods[1]; A = mods[2];
    const app = M0.initializeApp(CFG.firebase);
    appDb = F.getDatabase(app);
    if (A) {
      try {
        appAuth = A.getAuth(app);
        await new Promise(res => { const un = A.onAuthStateChanged(appAuth, () => { try { un(); } catch (e) { } res(); }); setTimeout(res, 4000); });
      } catch (e) { appAuth = null; }
    }
    appUid = appUser() ? appUser().uid : '';
    subscribeSdk(appUid ? appDb : await siteDatabase());
    /* Prijava ili odjava u aplikaciji: ponovo se pretplati s odgovarajućim pravima. */
    if (appAuth) A.onAuthStateChanged(appAuth, async () => {
      const uid = appUser() ? appUser().uid : '';
      if (uid === appUid) return;
      appUid = uid; subscribeSdk(uid ? appDb : await siteDatabase());
    });
  }
  /* Token za REST: račun iz aplikacije ako je prijavljen, inače anonimni korisnik stranice. */
  async function restToken() { const u = appUser(); if (u) { try { return await u.getIdToken(); } catch (e) { } } return Auth.token(); }

  /* ===== 2. REST ===== */
  let restOn = false, restTimer = 0, everLive = false, writeDone = 0;
  async function getJson(path) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
    try {
      let r = await fetch(await Auth.url(path), { signal: c.signal, cache: 'no-store' });
      /* Token je istekao ili opozvan: osvježi ga i pokušaj još jednom. */
      if (r.status === 401) { Auth.tok = null; r = await fetch(await Auth.url(path), { signal: c.signal, cache: 'no-store' }); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  function startRest() { if (restOn || S.transport === 'sdk') return; restOn = true; poll(); }
  function stopRest() { restOn = false; clearTimeout(restTimer); }
  async function poll() {
    if (!restOn) return;
    try {
      const asked = Date.now();
      const res = await Promise.all([getJson('senzori'), getJson('postavke').catch(() => undefined), getJson('napajanje/trenutno').then(v => { S.powDenied = false; return v; }, e => { S.powDenied = denied(e); return undefined; }), getJson('greenhouse_config/energy').catch(() => undefined)]);
      if (!restOn) return;
      everLive = true;
      rawSen = res[0]; if (res[2] !== undefined) rawPow = res[2]; if (res[3] !== undefined) gotEnergyCfg(res[3]);
      gotSensors(merged(), 'rest');
      /* Odgovor koji je krenuo prije zadnjeg upisa prekidača je zastario i ne smije ga poništiti. */
      if (res[1] !== undefined && asked >= writeDone) gotSettings(res[1]);
      restTimer = setTimeout(poll, 3000);
    } catch (e) {
      if (!restOn) return;
      S.error = S.error || e.message;
      if (everLive) { setMode('offline'); restTimer = setTimeout(poll, 10000); }
      else { if (CFG.demoFallback) startDemo(); else setMode('offline'); restTimer = setTimeout(poll, 20000); }
    }
  }

  /* ===== 3. Demo: isti simulator kao u aplikaciji, da stranica radi i bez baze ===== */
  let demoTimer = 0;
  const Demo = {
    noise(t, k) { const x = Math.sin(t / 1e5 * (k + 1) * 12.9898 + k * 78.233) * 43758.5453; return (x - Math.floor(x)) - 0.5; },
    at(t) {
      const d = new Date(t), h = d.getHours() + d.getMinutes() / 60, dayN = Math.floor(t / DAY);
      const cloud = 0.5 + 0.5 * Math.abs(Math.sin(dayN * 1.7)), sunk = Math.max(0, Math.sin(Math.PI * (h - 6.5) / 11.5));
      const day = Math.pow(sunk, 0.8) * cloud, wave = Math.sin(2 * Math.PI * (h - 9) / 24);
      const phase = (((t / (30 * HOUR) + 0.8) % 1) + 1) % 1;
      const temp = 21 + 5.5 * wave + 1.2 * Math.sin(dayN) + this.noise(t, 1) * 0.5;
      const pvP = 50 * day * 0.86 * (1 + this.noise(t, 4) * 0.08), pvV = day > 0.02 ? 16.5 + 2.6 * Math.min(1, day * 1.6) : 0.4;
      const batV = 13.16 + 0.3 * Math.min(1, day * 1.4) - 0.12 * (1 - sunk) * Math.min(1, Math.abs(h - 13) / 11) + this.noise(t, 5) * 0.02;
      const r = (v, n) => +v.toFixed(n == null ? 1 : n);
      return {
        temperatura: r(temp), vlaznost_zemlje: r(78 - 32 * Math.pow(phase, 0.9) + this.noise(t, 2) * 0.6), vlaznost_zraka: r(clamp(68 - 13 * wave + this.noise(t, 3) * 2, 30, 96)),
        svjetlost: Math.round(6 + 900 * day * (1 + this.noise(t, 6) * 0.06)),
        solar_napon: r(pvV, 2), solar_struja: r(pvV > 1 ? pvP / pvV : 0, 2), baterija_napon: r(batV, 2), baterija_struja: r((pvP - 5) / batV, 2), potrosnja: 5,
        azot: Math.round(38 + 4 * Math.sin(dayN / 3)), fosfor: Math.round(17 + 2 * Math.sin(dayN / 4)), kalij: Math.round(118 + 10 * Math.sin(dayN / 5)), ph: r(6.4 + 0.1 * Math.sin(dayN / 2)), ec: Math.round(1350 + 120 * Math.sin(dayN / 3)),
      };
    },
  };
  function startDemo() {
    if (S.mode === 'demo') return;
    const now = Date.now(), keep = S.flat;
    S.hist = [];
    for (let t = now - DAY; t < now - 60e3; t += 5 * 60e3) { S.flat = flatten(Demo.at(t)); const d = {}; for (const m of HIST_METRICS) { const v = metric(S.flat, m); if (isNum(v)) d[m] = +v.toFixed(2); } S.hist.push({ t, d }); }
    S.flat = keep;
    if (!S.setLoaded) gotSettings({ automatsko_zalijevanje: true, otvaranje_prozora: false }, true);
    const tick = () => gotSensors(Demo.at(Date.now()), 'demo');
    tick(); clearInterval(demoTimer); demoTimer = setInterval(tick, 3000);
  }
  function stopDemo() { clearInterval(demoTimer); demoTimer = 0; S.hist = loadHist(); lastSig = null; S.changed = 0; S.set = realSet ? Object.assign({}, realSet) : {}; S.setLoaded = !!realSet; }

  /* ===== Upis: jedina dva ključa koja i aplikacija upisuje ===== */
  SG.setSetting = async function (key, value) {
    if (!CFG.allowControl) throw new Error('Upravljanje je isključeno u konfiguraciji.');
    const prev = S.set[key];
    S.set = Object.assign({}, S.set, { [key]: !!value }); emit('settings');
    writeDone = Infinity;
    try {
      if (S.mode === 'demo') return;
      if (sdk && S.transport === 'sdk') await sdk.set(sdk.ref(sdk.db, 'postavke/' + key), !!value);
      else {
        const r = await fetch(await Auth.url('postavke/' + key), { method: 'PUT', body: JSON.stringify(!!value) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
      }
    } catch (e) {
      S.set = Object.assign({}, S.set, { [key]: prev }); emit('settings');
      throw e;
    } finally { writeDone = Date.now(); }
  };

  /* ===== Ocjena zdravlja biljke: isti pragovi i kazneni bodovi kao HealthViewModel u aplikaciji ===== */
  SG.isDay = () => { const h = new Date().getHours(); return h >= 8 && h < 17; };
  SG.health = function () {
    const tv = SG.val('temp'), sv = SG.val('soil'), lv = SG.val('light');
    const has = isNum(tv) || isNum(sv) || isNum(lv), t = tv, s = sv, l = lv;
    const NONE = ['Senzor ne šalje podatke', 'off'];
    let sc = 100, msgs = [], w, tp, lt;
    /* Senzor koji ne šalje ne smije oboriti ocjenu kao da je izmjerio nulu. */
    if (!isNum(s)) w = NONE;
    else if (s < T.soilCrit) { w = ['Kritično: zalij odmah', 'crit']; sc -= 30; msgs.push('Zemlja je vrlo suha. Zalij odmah.'); }
    else if (s < T.soilLow) { w = ['Nisko: preporučeno zalijevanje', 'warn']; sc -= 15; msgs.push('Vlažnost zemlje je niska. Preporučeno zalijevanje.'); }
    else if (s > T.soilHigh) { w = ['Visoko: previše vode', 'warn']; sc -= 10; msgs.push('Zemlja je previše vlažna. Smanji zalijevanje.'); }
    else w = ['Dovoljno vlage', 'good'];
    if (!isNum(t)) tp = NONE;
    else if (t < T.tCold) { tp = ['Prehladno za većinu biljaka', 'crit']; sc -= 25; msgs.push('Temperatura je preniska.'); }
    else if (t < T.tCool) { tp = ['Ispod optimalnog', 'warn']; sc -= 10; }
    else if (t > T.tHot) { tp = ['Prevruće: rizik toplotnog stresa', 'crit']; sc -= 25; msgs.push('Temperatura je opasno visoka.'); }
    else if (t > T.tWarm) { tp = ['Iznad optimalnog', 'warn']; sc -= 10; }
    else tp = ['Optimalno', 'good'];
    if (!isNum(l)) lt = NONE;
    else if (l < T.lVLow) { lt = ['Nedovoljno svjetla', 'crit']; sc -= 20; msgs.push('Nivo svjetla je prenizak.'); }
    else if (l < T.lLow) { lt = ['Slabo svjetlo', 'warn']; sc -= 10; }
    else if (l > T.lHigh) { lt = ['Prejako svjetlo: moguće ožegotine', 'warn']; sc -= 15; }
    else if (l > T.lOk) lt = ['Jako, ali prihvatljivo', 'good'];
    else lt = ['Dovoljno svjetla', 'good'];
    sc = clamp(sc, 0, 100);
    const st = sc >= 80 ? ['Zdravo', 'good'] : sc >= 50 ? ['Treba pažnju', 'warn'] : ['Kritično', 'crit'];
    return { has, score: sc, status: st[0], level: st[1], water: w, temp: tp, light: lt, msg: msgs.join(' ') };
  };
  /* Status jednog očitanja prema pragovima: [opis, nivo]. */
  SG.status = function (m) {
    const v = SG.val(m); if (!isNum(v)) return ['Nema podataka', 'off'];
    if (m === 'temp') return v < T.tCold ? ['Prehladno', 'crit'] : v < T.tCool ? ['Hladno', 'warn'] : v > T.tHot ? ['Prevruće', 'crit'] : v > T.tWarm ? ['Toplo', 'warn'] : ['Optimalno', 'good'];
    if (m === 'soil') return v < T.soilCrit ? ['Kritično suho', 'crit'] : v < T.soilLow ? ['Suho', 'warn'] : v > T.soilHigh ? ['Previše vlage', 'warn'] : ['Dobro', 'good'];
    if (m === 'rh') return v < T.rhLow ? ['Suh zrak', 'warn'] : v > T.rhHigh ? ['Previsoka', 'warn'] : ['Dobro', 'good'];
    if (m === 'light') return v < T.lVLow ? (SG.isDay() ? ['Nedovoljno', 'crit'] : ['Noć', 'off']) : v < T.lLow ? ['Slabo', 'warn'] : v > T.lHigh ? ['Prejako', 'warn'] : ['Dobro', 'good'];
    if (m === 'vpd') return v < 0.4 ? ['Prenizak', 'warn'] : v > 1.6 ? ['Previsok', 'warn'] : ['Dobro', 'good'];
    return ['', 'off'];
  };

  /* ===== Pokretanje ===== */
  SG.start = function () {
    S.hist = loadHist();
    emit('status');
    startSdk().catch(e => { S.error = e && e.message; startRest(); });
    /* SDK se učitao, ali podaci ne stižu (npr. blokiran WebSocket): uključi REST. */
    setTimeout(() => { if (S.transport !== 'sdk') startRest(); }, 7000);
  };
})();
