/* SmartGreenhouse: prikaz. Sluša sloj podataka (data.js) i osvježava brojeve, graf, prekidače i 3D model. */
(function () {
  'use strict';
  const SG = window.SG, S = SG.state, CFG = SG.config, MET = SG.METRICS;
  const { isNum, fmt, clamp, hhmm, ago, HOUR } = SG;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ORDER = ['temp', 'soil', 'rh', 'light'];
  const SHORT = { temp: 'Temperatura', soil: 'Zemlja', rh: 'Zrak', light: 'Svjetlost' };
  const pct = (m, v) => clamp((v - MET[m].lo) / (MET[m].hi - MET[m].lo) * 100, 0, 100);
  const waiting = () => (S.last ? 'Nema podataka' : 'Čeka podatke');

  /* Broj koji se glatko mijenja prema novoj vrijednosti. */
  function setNum(el, v, d) {
    if (!isNum(v)) { cancelAnimationFrame(el._raf); el.textContent = '—'; el._v = undefined; return; }
    const from = isNum(el._v) ? el._v : v; el._v = v;
    cancelAnimationFrame(el._raf);
    if (reduce || from === v) { el.textContent = fmt(v, d); return; }
    const t0 = performance.now();
    const step = now => {
      const p = Math.min(1, (now - t0) / 550), e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(from + (v - from) * e, d);
      if (p < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  }
  function setChip(el, text, level) { el.textContent = text; el.dataset.level = level; }
  let toastTimer = 0;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 5000); }

  /* ===== Kartice očitanja ===== */
  $('#tiles').innerHTML = ORDER.map(m => {
    const M = MET[m], b0 = pct(m, M.band[0]), b1 = pct(m, M.band[1]);
    return '<article class="tile" data-m="' + m + '">' +
      '<h3 class="tile-name">' + M.name + '</h3>' +
      '<p class="tile-val"><span data-val>—</span><span class="unit">' + M.unit + '</span></p>' +
      '<span class="chip" data-level="off" data-chip>Čeka podatke</span>' +
      '<div class="range" aria-hidden="true"><i class="range-band" style="left:' + b0 + '%;width:' + (b1 - b0) + '%"></i><i class="range-dot" hidden></i></div>' +
      '<p class="range-legend">Optimalno ' + fmt(M.band[0], 0) + '–' + fmt(M.band[1], 0) + ' ' + M.unit + '</p>' +
      '<div class="spark"><svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path class="a"/><path class="l"/></svg></div>' +
      '</article>';
  }).join('');
  const tiles = {};
  $$('.tile').forEach(el => { tiles[el.dataset.m] = { val: $('[data-val]', el), chip: $('[data-chip]', el), dot: $('.range-dot', el), line: $('path.l', el), area: $('path.a', el) }; });

  function spark(m) {
    const pts = SG.series(m, Date.now() - HOUR), t = tiles[m];
    if (pts.length < 2) { t.line.setAttribute('d', ''); t.area.setAttribute('d', ''); return; }
    let lo = Infinity, hi = -Infinity;
    for (const p of pts) { if (p[1] < lo) lo = p[1]; if (p[1] > hi) hi = p[1]; }
    const span = Math.max(hi - lo, (MET[m].hi - MET[m].lo) * 0.02), mid = (hi + lo) / 2; lo = mid - span / 2; hi = mid + span / 2;
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
    const d = pts.map((p, i) => (i ? 'L' : 'M') + ((p[0] - t0) / (t1 - t0 || 1) * 100).toFixed(2) + ' ' + (36 - (p[1] - lo) / (hi - lo) * 32).toFixed(2)).join('');
    t.line.setAttribute('d', d); t.area.setAttribute('d', d + 'L100 40L0 40Z');
  }

  /* ===== Izvedene vrijednosti ===== */
  $('#derived').innerHTML =
    '<div class="derived-item"><b>VPD, deficit pare</b><span class="chip" data-level="off" id="vpdChip">Čeka podatke</span><span class="v"><span id="vpdVal">—</span> kPa</span><small>Koliko jako zrak izvlači vodu iz lista. Biljci odgovara između 0,4 i 1,6 kPa.</small></div>' +
    '<div class="derived-item"><b>Rosište</b><span class="v"><span id="dewVal">—</span> °C</span><small>Kad se staklo ili list ohlade ispod ove temperature, na njima se stvara kondenzacija.</small></div>';

  /* ===== Dijelovi plastenika: šta piše na kartici kad se klikne na dio modela ===== */
  const MODE = { connecting: 'Povezivanje', live: 'Uživo', offline: 'Veza prekinuta', demo: 'Demo podaci' };
  const SW_TEXT = { automatsko_zalijevanje: ['Uključeno', 'Isključeno'], otvaranje_prozora: ['Otvoren', 'Zatvoren'] };
  const code = k => '<code>' + k + '</code>';
  const band = m => fmt(MET[m].band[0], 0) + '–' + fmt(MET[m].band[1], 0) + ' ' + MET[m].unit;
  const row = (k, v) => '<div class="pl-row"><span>' + k + '</span><b>' + v + '</b></div>';
  const now = (m, d, unit) => { const v = SG.val(m); return isNum(v) ? fmt(v, d) + ' ' + unit : '—'; };
  const setWord = key => (!S.setLoaded ? waiting() : SW_TEXT[key][S.set[key] === true ? 0 : 1]);
  const big = m => {
    const v = SG.val(m), M = MET[m], st = SG.status(m);
    return '<div class="pl-big" data-m="' + m + '"><small>' + M.name + '</small><p>' + (isNum(v) ? fmt(v, M.d) : '—') + '<i>' + M.unit + '</i></p>' +
      '<span class="chip" data-level="' + st[1] + '">' + (isNum(v) ? st[0] : waiting()) + '</span></div>';
  };
  const NO_KEY = 'Kontroler ga ne upisuje u bazu, pa stranica ne zna da li radi.';
  const PARTS = {
    pi: {
      kind: 'Mikroračunar', name: 'Raspberry Pi 4', short: 'Raspberry Pi 4',
      desc: 'Mozak plastenika. Čita senzore, šalje očitanja u Firebase bazu i izvršava naredbe za zalijevanje i krov koje stignu sa stranice ili iz aplikacije.',
      live: () => row('Veza s bazom', MODE[S.mode]) + row('Zadnje čitanje', S.last ? ago(S.last) : '—') +
        row('Senzori koji šalju', ORDER.filter(m => SG.has(m)).length + ' od ' + ORDER.length),
      specs: [['Procesor', 'Broadcom BCM2711, 4 jezgre Cortex-A72, 64-bit'], ['Memorija', '1 do 8 GB, zavisno od verzije'], ['Bežična veza', 'Wi-Fi 2,4 i 5 GHz, Bluetooth 5.0'],
        ['Priključci', '40 GPIO pinova, 4 × USB, Gigabit Ethernet, 2 × micro HDMI'], ['Napajanje', '5 V preko USB-C'], ['Baza', code('smartmonitor-7b800')]],
    },
    relay: {
      kind: 'Upravljanje', name: 'Relejni modul', short: 'Releji',
      desc: 'Četiri releja preko kojih mikroračunar uključuje i isključuje potrošače. Relej odvaja osjetljivu elektroniku od struje koju vuku pumpa i ostali uređaji.',
      live: () => row('Automatsko zalijevanje', setWord('automatsko_zalijevanje')) + row('Krov', setWord('otvaranje_prozora')),
      specs: [['Broj kanala', '4'], ['Naredbe stižu iz čvora', code('postavke')]],
    },
    th: {
      kind: 'Senzor', name: 'Temperatura i vlažnost zraka', short: 'Senzor zraka',
      desc: 'Mjeri temperaturu i relativnu vlažnost zraka među biljkama. Iz ta dva broja stranica računa deficit pare (VPD) i rosište.',
      live: () => '<div class="pl-pair">' + big('temp') + big('rh') + '</div>' + row('VPD', now('vpd', 2, 'kPa')) + row('Rosište', now('dew', 1, '°C')),
      specs: [['Optimalna temperatura', band('temp')], ['Optimalna vlažnost', band('rh')], ['Ključevi u bazi', code('senzori/temperatura') + ' ' + code('senzori/vlaznost_zraka')]],
    },
    soil: {
      kind: 'Senzor', name: 'Sonda vlažnosti zemlje', short: 'Sonda u zemlji',
      desc: 'Zabodena je u zemlju kod korijena. Po njenom očitanju se vidi kada biljci treba voda, a zemlja na modelu tamni kako vlažnost raste.',
      live: () => big('soil'),
      specs: [['Optimalno', band('soil')], ['Suha zemlja', 'ispod ' + SG.T.soilCrit + ' %'], ['Ključ u bazi', code('senzori/vlaznost_zemlje')]],
    },
    light: {
      kind: 'Senzor', name: 'Senzor svjetlosti', short: 'Senzor svjetla',
      desc: 'Na vrhu stuba, odmah ispod krova, mjeri koliko svjetla stiže do biljaka. Kad izmjeri mrak, model prelazi u noćni prikaz.',
      live: () => big('light'),
      specs: [['Optimalno', band('light')], ['Slabo svjetlo', 'ispod ' + SG.T.lVLow + ' lux'], ['Ključ u bazi', code('senzori/svjetlost')]],
    },
    pump: {
      kind: 'Zalijevanje', name: 'Pumpa i rezervoar', short: 'Pumpa', set: 'automatsko_zalijevanje', act: ['Isključi zalijevanje', 'Uključi zalijevanje'],
      desc: 'Mala potopna pumpa u čaši s vodom gura vodu kroz crijevo do korijena biljaka. Dok je zalijevanje uključeno, kroz crijevo na modelu putuju kapi.',
      live: () => row('Automatsko zalijevanje', setWord('automatsko_zalijevanje')) + row('Vlažnost zemlje sada', now('soil', 1, '%')),
      specs: [['Ključ u bazi', code('postavke/automatsko_zalijevanje')]],
    },
    roof: {
      kind: 'Ventilacija', name: 'Krov koji se otvara', short: 'Krov', set: 'otvaranje_prozora', act: ['Zatvori krov', 'Otvori krov'],
      desc: 'Kosi krov od pleksiglasa sa šarkom na višoj strani. Kad se podigne, topao i vlažan zrak izlazi iz plastenika.',
      live: () => row('Krov', setWord('otvaranje_prozora')) + row('Temperatura sada', now('temp', 1, '°C')) + row('Vlažnost zraka sada', now('rh', 1, '%')),
      specs: [['Dimenzije plastenika', '45 × 50 cm'], ['Ključ u bazi', code('postavke/otvaranje_prozora')]],
    },
    fan: {
      kind: 'Ventilacija', name: 'Ventilator', short: 'Ventilator',
      desc: 'Stoji na zadnjem zidu i izvlači topao i vlažan zrak iz plastenika.',
      live: () => row('Temperatura sada', now('temp', 1, '°C')) + row('Vlažnost zraka sada', now('rh', 1, '%')) + '<p class="pl-note">' + NO_KEY + '</p>',
      specs: [['Stanje u bazi', 'nema ključa']],
    },
    led: {
      kind: 'Rasvjeta', name: 'LED traka za rast', short: 'LED traka',
      desc: 'Ljubičasto svjetlo je mješavina crvene i plave boje, koje biljka najviše koristi za fotosintezu. Traka pomaže kad dnevnog svjetla nema dovoljno.',
      live: () => row('Svjetlost sada', now('light', 0, 'lux')) + '<p class="pl-note">' + NO_KEY + ' Na modelu traka svijetli jače kad senzor mjeri mrak.</p>',
      specs: [['Stanje u bazi', 'nema ključa']],
    },
    solar: {
      kind: 'Napajanje', name: 'Solarni panel', short: 'Solarni panel',
      desc: 'Mali panel na krovu pretvara svjetlo u struju.',
      live: () => (isNum(SG.val('pvP'))
        ? row('Snaga', now('pvP', 1, 'W')) + row('Napon', now('pvV', 1, 'V')) + row('Struja', now('pvI', 2, 'A'))
        : '<p class="pl-note">Mjerenje panela još nije povezano. Kartica oživi čim kontroler počne slati ' + code('senzori/solar_napon') + ' i ' + code('senzori/solar_struja') + '.</p>') +
        row('Svjetlost sada', now('light', 0, 'lux')),
      specs: [['Ključevi u bazi', code('senzori/solar_napon') + ' ' + code('senzori/solar_struja')]],
    },
  };
  const TOUR = ['pi', 'relay', 'th', 'soil', 'light', 'pump', 'roof', 'fan', 'led', 'solar'];
  const PILL_PART = { temp: 'th', rh: 'th', soil: 'soil', light: 'light' };
  const DOTS = ['pi', 'relay', 'pump', 'roof', 'fan', 'led', 'solar'];

  /* ===== Oznake na 3D modelu i sam model ===== */
  const stage = $('#stage'), hsLayer = $('#hsLayer');
  hsLayer.innerHTML =
    ORDER.map(m => '<button class="hs" type="button" data-m="' + m + '" data-a="' + m + '" data-part="' + PILL_PART[m] + '"><span class="hs-pill"><span class="hs-name">' + SHORT[m] + '</span><span class="hs-val" data-hv>—</span></span></button>').join('') +
    DOTS.map((id, n) => '<button class="hs hs-dot" type="button" style="--n:' + n + '" data-a="' + id + '" data-part="' + id + '" aria-label="' + PARTS[id].name + ', prikaži detalje"><span class="hs-tag" aria-hidden="true">' + PARTS[id].name + '</span></button>').join('');
  const hs = {};
  $$('.hs', hsLayer).forEach(el => {
    if (el.dataset.m) { hs[el.dataset.m] = { el, val: $('[data-hv]', el) }; el.setAttribute('aria-label', SHORT[el.dataset.m] + ', prikaži detalje senzora'); }
    el.addEventListener('click', () => openPart(el.dataset.part));
  });
  const twin = SG.createTwin(stage, $$('.hs', hsLayer), {
    onPick: id => (id ? openPart(id) : closePart()),
    onHover: id => $$('.hs', hsLayer).forEach(el => el.classList.toggle('is-hover', !!id && el.dataset.part === id)),
  });

  /* ===== Kartica s detaljima: kamera priđe dijelu, kartica pokaže šta je i šta trenutno mjeri ===== */
  const panel = $('#part'), partAct = $('#partAct'), NAV_H = 48;
  let openId = null, liveHtml = '';
  /* Na užem ekranu su tačke na modelu presitne za prst, pa isti dijelovi stoje i kao red dugmadi ispod modela. */
  const strip = $('#strip');
  strip.innerHTML = TOUR.map(id => '<button type="button" data-part="' + id + '" aria-pressed="false">' + PARTS[id].short + '</button>').join('');
  $$('button', strip).forEach(b => b.addEventListener('click', () => openPart(b.dataset.part)));
  const markStrip = () => $$('button', strip).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.part === openId)));
  const usable = () => S.setLoaded && (S.mode === 'live' || S.mode === 'demo') && CFG.allowControl;
  function renderPart() {
    if (!openId) return;
    const P = PARTS[openId], html = P.live();
    if (html !== liveHtml) { liveHtml = html; $('#partLive').innerHTML = html; }
    partAct.hidden = !P.set;
    if (P.set) { partAct.textContent = P.act[S.set[P.set] === true ? 0 : 1]; partAct.disabled = !usable() || !!pending[P.set]; }
  }
  /* Na širokom ekranu kartica stoji desno pa se model pomjera ulijevo; na telefonu je kartica dolje pa se model diže. */
  function shift() {
    if (!matchMedia('(max-width: 820px)').matches) return [0.17, 0];
    const h = stage.clientHeight, over = NAV_H + 8 + h - (window.innerHeight - panel.offsetHeight - 8);
    return [0, clamp(over / h / 2, 0, 0.3)];
  }
  function openPart(id) {
    const P = PARTS[id]; if (!P || !twin) return;
    const first = !openId; openId = id; liveHtml = '';
    $('#partKind').textContent = P.kind; $('#partName').textContent = P.name; $('#partDesc').textContent = P.desc;
    $('#partSpecs').innerHTML = P.specs.map(r => '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>').join('');
    $('#partCount').textContent = (TOUR.indexOf(id) + 1) + ' od ' + TOUR.length;
    panel.hidden = false; stage.classList.add('is-focus'); panel.scrollTop = 0; markStrip();
    renderPart();
    const sh = shift(); twin.focus(id, sh[0], sh[1]);
    if (first) {
      if (matchMedia('(max-width: 820px)').matches) window.scrollTo({ top: stage.getBoundingClientRect().top + window.scrollY - NAV_H - 8, behavior: reduce ? 'auto' : 'smooth' });
      $('#partName').focus({ preventScroll: true });
    }
  }
  function closePart() {
    if (!openId) return;
    openId = null; panel.hidden = true; stage.classList.remove('is-focus'); markStrip();
    if (twin) twin.blur();
  }
  const step = d => openPart(TOUR[(TOUR.indexOf(openId) + d + TOUR.length) % TOUR.length]);
  $('#partClose').addEventListener('click', () => { closePart(); $('#twin').focus({ preventScroll: true }); });
  $('#partPrev').addEventListener('click', () => step(-1));
  $('#partNext').addEventListener('click', () => step(1));
  /* Jedan upis po ključu u isto vrijeme: brzi dupli klik ne smije poslati dvije suprotne naredbe. */
  const pending = {};
  function toggle(key) {
    if (!key || pending[key] || !usable()) return;
    pending[key] = true; render();
    SG.setSetting(key, S.set[key] !== true)
      .catch(() => toast('Promjena nije sačuvana. Baza je odbila upis ili veza trenutno nije dostupna.'))
      .finally(() => { pending[key] = false; render(); });
  }
  partAct.addEventListener('click', () => toggle(PARTS[openId] && PARTS[openId].set));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && openId) { closePart(); $('#twin').focus({ preventScroll: true }); } });
  window.addEventListener('resize', () => { if (openId && twin) { const sh = shift(); twin.focus(openId, sh[0], sh[1]); } });
  /* Kartica na telefonu stoji uz dno ekrana, pa se zatvara kad model izađe iz vidnog polja. */
  if (window.IntersectionObserver) new IntersectionObserver(es => { if (!es[0].isIntersecting) closePart(); }, { threshold: 0.05 }).observe(stage);

  /* ===== Prekidači ===== */
  const switches = $$('.switch');
  switches.forEach(sw => sw.addEventListener('click', () => toggle(sw.dataset.key)));
  function renderSwitches() {
    const online = S.mode === 'live' || S.mode === 'demo';
    for (const sw of switches) {
      const key = sw.dataset.key, on = S.set[key] === true, label = $('[data-state]', sw);
      sw.setAttribute('aria-checked', String(on));
      sw.disabled = !usable() || !!pending[key];
      sw.setAttribute('aria-busy', String(!!pending[key]));
      label.textContent = !S.setLoaded ? 'Čeka podatke' : !online ? 'Veza prekinuta' : SW_TEXT[key][on ? 0 : 1] + (CFG.allowControl ? '' : ', samo prikaz');
    }
  }

  /* ===== Zdravlje ===== */
  const RING = 552.92;
  function renderHealth(h) {
    const ring = $('#healthRing'), chip = $('#healthChip'), rows = $('#healthRows');
    if (!h.has) {
      ring.dataset.level = 'off'; $('#ringValue').style.strokeDashoffset = RING; setNum($('#healthScore'), undefined);
      setChip(chip, waiting(), 'off'); $('#healthMsg').textContent = 'Ocjena se računa čim stignu očitanja.'; rows.innerHTML = ''; return;
    }
    ring.dataset.level = h.level; $('#ringValue').style.strokeDashoffset = RING * (1 - h.score / 100);
    setNum($('#healthScore'), h.score, 0); setChip(chip, h.status, h.level);
    let msg = h.msg || (h.score === 100 ? 'Zemlja, temperatura i svjetlost su u dobrom rasponu.' : 'Nema hitnih problema. Stavke ispod pokazuju gdje ima prostora za poboljšanje.');
    if (!SG.isDay() && isNum(SG.val('light')) && SG.val('light') < SG.T.lVLow) msg += ' Noću je slabo svjetlo očekivano.';
    $('#healthMsg').textContent = msg;
    rows.innerHTML = [['Voda', h.water], ['Temperatura', h.temp], ['Svjetlost', h.light]]
      .map(r => '<li data-level="' + r[1][1] + '"><span class="k">' + r[0] + '</span><span class="t">' + r[1][0] + '</span><i class="d" aria-hidden="true"></i></li>').join('');
  }

  /* ===== Energija i zemljište ===== */
  const off = key => (SG.state.powDenied && !/potrosnja|azot|ph|ec/.test(key)
    ? 'Pravila baze ne dozvoljavaju stranici čitanje <code>napajanje/trenutno</code>, gdje uređaj šalje energiju. U Firebase pravila dodaj <code>"napajanje": { ".read": "auth != null" }</code>.'
    : 'Senzor još nije povezan. Ključ: <code>' + key + '</code>');
  $('#bento').innerHTML =
    '<article class="b" id="bPv"><h3>Solarni panel</h3><p class="b-val"><span data-v>—</span><span class="unit">W</span></p><p class="b-sub" data-s></p></article>' +
    '<article class="b" id="bBat"><h3>Baterija</h3><p class="b-val"><span data-v>—</span><span class="unit">%</span></p><div class="meter" aria-hidden="true"><i style="width:0"></i></div><p class="b-sub" data-s></p></article>' +
    '<article class="b" id="bLoad"><h3>Potrošnja</h3><p class="b-val"><span data-v>—</span><span class="unit">W</span></p><p class="b-sub" data-s></p></article>' +
    '<article class="b b-wide" id="bNpk"><h3>Hranjiva u zemlji</h3><div class="npk">' +
      [['n', 'Azot', 100], ['p', 'Fosfor', 60], ['k', 'Kalij', 300]].map(r => { const g = SG.NPK[r[0]]; return '<div class="npk-row" data-k="' + r[0] + '" data-max="' + r[2] + '"><b>' + r[1] + '</b><div class="meter" aria-hidden="true"><u style="left:' + g[0] / r[2] * 100 + '%;width:' + (g[1] - g[0]) / r[2] * 100 + '%"></u><s hidden></s></div><span data-v>—</span></div>'; }).join('') +
      '</div><p class="b-sub" data-s></p></article>' +
    '<article class="b b-narrow" id="bPh"><h3>pH zemlje</h3><p class="b-val"><span data-v>—</span></p><div class="meter" aria-hidden="true"><u style="left:40%;width:20%"></u><s hidden></s></div><p class="b-sub" data-s></p></article>' +
    '<article class="b b-narrow" id="bEc"><h3>Provodljivost</h3><p class="b-val"><span data-v>—</span><span class="unit">mS/cm</span></p><div class="meter" aria-hidden="true"><u style="left:20%;width:42.5%"></u><s hidden></s></div><p class="b-sub" data-s></p></article>';
  function card(id, on, value, d, sub) {
    const el = $(id); el.classList.toggle('is-off', !on);
    setNum($('[data-v]', el), on ? value : undefined, d);
    $('[data-s]', el).innerHTML = sub;
    return el;
  }
  function mark(el, on, left, level) { const s = $('.meter > s', el); s.hidden = !on; if (on) { s.style.left = clamp(left, 0, 100) + '%'; el.dataset.level = level; } else delete el.dataset.level; }
  const inBand = (v, b) => (v >= b[0] && v <= b[1] ? 'good' : 'warn');
  function renderEnergy() {
    const v = SG.val, pvP = v('pvP'), pvV = v('pvV'), pvI = v('pvI'), batP = v('batPct'), batV = v('batV'), batI = v('batI'), load = v('loadP');
    card('#bPv', isNum(pvP), pvP, 1, isNum(pvP) ? (isNum(pvV) && isNum(pvI) ? fmt(pvV, 1) + ' V, ' + fmt(pvI, 2) + ' A' : 'Snaga koju panel trenutno daje') : off('senzori/solar_napon'));
    let bs = off('senzori/baterija_napon');
    if (isNum(batP)) {
      const net = isNum(batI) && isNum(batV) ? batI * batV : undefined;
      bs = (isNum(batV) ? fmt(batV, 2) + ' V' : '') + (isNum(net) && Math.abs(net) >= 0.5 ? (isNum(batV) ? ', ' : '') + (net > 0 ? 'puni se ' : 'prazni se ') + fmt(Math.abs(net), 1) + ' W' : '');
      if (!SG.has('batPct')) bs += (bs ? '. ' : '') + 'Postotak je procjena iz napona za ' + SG.batName(batV) + '.';
    }
    const bat = card('#bBat', isNum(batP), batP, 0, bs);
    $('.meter > i', bat).style.width = (isNum(batP) ? batP : 0) + '%';
    if (isNum(batP)) bat.dataset.level = batP < SG.T.batLow / 2 ? 'crit' : batP < SG.T.batLow ? 'warn' : 'good'; else delete bat.dataset.level;
    if (isNum(load)) card('#bLoad', true, load, 1, 'Koliko sistem trenutno troši');
    else if (isNum(pvP) || isNum(batV)) card('#bLoad', true, SG.loadEstimate(), 1, 'Procjena iz postavki aplikacije. Za mjerenje kontroler treba slati ' + code('senzori/potrosnja') + '.');
    else card('#bLoad', false, undefined, 1, off('senzori/potrosnja'));

    let any = false;
    $$('#bNpk .npk-row').forEach(row => {
      const k = row.dataset.k, x = v(k), g = SG.NPK[k], on = isNum(x); any = any || on;
      $('[data-v]', row).textContent = on ? fmt(x, 0) + ' mg/kg' : '—';
      mark(row, on, on ? x / +row.dataset.max * 100 : 0, on ? inBand(x, g) : 'off');
    });
    $('#bNpk').classList.toggle('is-off', !any);
    $('#bNpk [data-s]').innerHTML = any ? 'Okvir na traci je ciljni raspon za vegetativni rast.' : off('senzori/azot, fosfor, kalij');
    const ph = v('ph'), ec = v('ec');
    mark(card('#bPh', isNum(ph), ph, 1, isNum(ph) ? 'Cilj 6,0–7,0' : off('senzori/ph')), isNum(ph), isNum(ph) ? (ph - 4) / 5 * 100 : 0, isNum(ph) ? inBand(ph, SG.SOIL.ph) : 'off');
    mark(card('#bEc', isNum(ec), ec, 2, isNum(ec) ? 'Cilj 0,8–2,5 mS/cm' : off('senzori/ec')), isNum(ec), isNum(ec) ? ec / 4 * 100 : 0, isNum(ec) ? inBand(ec, SG.SOIL.ec) : 'off');
  }

  /* ===== Graf: jedna serija, jedna osa, optimalni raspon kao pozadina ===== */
  const chart = { m: 'temp', h: 1, hover: -1, pts: [], x: null, y: null };
  const COLORS = { temp: '#f56300', soil: '#0071e3', rh: '#0a9aa8', light: '#c98a00' };
  const cv = $('#chart'), plot = $('#chartPlot'), tip = $('#chartTip');
  const FONT = getComputedStyle(document.body).fontFamily;
  function niceStep(span, n) { const raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f <= 1.5 ? 1 : f <= 3 ? 2 : f <= 7 ? 5 : 10) * p; }
  function drawChart() {
    const w = plot.clientWidth, h = plot.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const M = MET[chart.m], col = COLORS[chart.m], now = Date.now(), t0 = now - chart.h * HOUR, pts = SG.series(chart.m, t0);
    chart.pts = pts;
    if (chart.hoverT != null) { chart.hover = -1; for (let i = 0; i < pts.length; i++) if (pts[i][0] === chart.hoverT) { chart.hover = i; break; } }
    const cur = SG.val(chart.m);
    $('#chartNow').textContent = isNum(cur) ? fmt(cur, M.d) + ' ' + M.unit : '—';
    $('#chartEmpty').hidden = pts.length >= 2;
    if (pts.length < 2) { $('#chartMeta').textContent = ''; chart.x = null; tip.hidden = true; return; }

    let dmin = Infinity, dmax = -Infinity;
    for (const p of pts) { if (p[1] < dmin) dmin = p[1]; if (p[1] > dmax) dmax = p[1]; }
    $('#chartMeta').textContent = 'najniže ' + fmt(dmin, M.d) + ', najviše ' + fmt(dmax, M.d) + ' ' + M.unit + ' u prikazanom periodu';
    cv.setAttribute('aria-label', M.name + ', zadnjih ' + chart.h + ' h: trenutno ' + fmt(cur, M.d) + ' ' + M.unit + ', najniže ' + fmt(dmin, M.d) + ', najviše ' + fmt(dmax, M.d) + '.');
    let lo = Math.min(dmin, M.band[0]), hi = Math.max(dmax, M.band[1]);
    const padV = (hi - lo) * 0.1; lo = Math.max(M.lo, lo - padV); hi = hi + padV;
    const L = 46, Rr = 14, Tp = 10, B = 26, pw = w - L - Rr, ph = h - Tp - B;
    const X = t => L + (t - t0) / (now - t0) * pw, Y = v => Tp + (1 - (v - lo) / (hi - lo)) * ph;
    chart.x = X; chart.y = Y;

    /* optimalni raspon */
    const by1 = Y(Math.min(hi, M.band[1])), by0 = Y(Math.max(lo, M.band[0]));
    ctx.fillStyle = 'rgba(31,138,59,.075)'; ctx.fillRect(L, by1, pw, by0 - by1);
    ctx.font = '500 11px ' + FONT; ctx.fillStyle = '#1f8a3b'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
    if (by0 - by1 > 18) ctx.fillText('optimalno', L + pw - 6, by1 + 5);

    /* mreža i osa */
    const step = niceStep(hi - lo, 4), dec = step < 1 ? 1 : 0;
    ctx.textBaseline = 'middle'; ctx.lineWidth = 1;
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
      const y = Math.round(Y(v)) + 0.5;
      ctx.strokeStyle = 'rgba(0,0,0,.07)'; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(L + pw, y); ctx.stroke();
      ctx.fillStyle = '#6e6e73'; ctx.fillText(fmt(v, dec), L - 8, y);
    }
    ctx.textBaseline = 'alphabetic';
    const nx = w < 520 ? 3 : 5;
    for (let i = 0; i < nx; i++) {
      const t = t0 + (now - t0) * i / (nx - 1);
      ctx.textAlign = i === 0 ? 'left' : i === nx - 1 ? 'right' : 'center';
      ctx.fillText(i === nx - 1 ? 'sada' : hhmm(t), X(t), h - 6);
    }

    /* linija: prekid kad uzoraka nema duže od 10 minuta (ili tri koraka kod rjeđih uzoraka) */
    const gap = Math.max(10 * 60e3, chart.h * HOUR / 40), segs = []; let seg = [];
    for (let i = 0; i < pts.length; i++) { if (i && pts[i][0] - pts[i - 1][0] > gap) { segs.push(seg); seg = []; } seg.push(pts[i]); }
    segs.push(seg);
    const grad = ctx.createLinearGradient(0, Tp, 0, Tp + ph); grad.addColorStop(0, col + '24'); grad.addColorStop(1, col + '00');
    for (const s of segs) {
      if (s.length < 2) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(s[0][0]), Y(s[0][1]), 2, 0, 6.3); ctx.fill(); continue; }
      ctx.beginPath(); s.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
      ctx.lineTo(X(s[s.length - 1][0]), Tp + ph); ctx.lineTo(X(s[0][0]), Tp + ph); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
      ctx.beginPath(); s.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    }
    const dot = (p, r) => { ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), r + 2, 0, 6.3); ctx.fillStyle = '#fff'; ctx.fill(); ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), r, 0, 6.3); ctx.fillStyle = col; ctx.fill(); };
    dot(pts[pts.length - 1], 4);

    /* presjek pod pokazivačem */
    const hp = pts[chart.hover];
    if (hp) {
      const x = Math.round(X(hp[0])) + 0.5;
      ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, Tp); ctx.lineTo(x, Tp + ph); ctx.stroke();
      dot(hp, 4.5);
      tip.innerHTML = '<b>' + fmt(hp[1], M.d) + ' ' + M.unit + '</b>' + hhmm(hp[0]);
      tip.hidden = false;
      const tw = tip.offsetWidth, tx = clamp(X(hp[0]) - tw / 2, L, w - tw - 4), ty = Math.max(0, Y(hp[1]) - tip.offsetHeight - 14);
      tip.style.transform = 'translate(' + tx.toFixed(0) + 'px,' + ty.toFixed(0) + 'px)';
    } else tip.hidden = true;
  }
  function hoverAt(e) {
    if (!chart.x || !chart.pts.length) return;
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left; let best = -1, bd = Infinity;
    chart.pts.forEach((p, i) => { const d = Math.abs(chart.x(p[0]) - mx); if (d < bd) { bd = d; best = i; } });
    if (best !== chart.hover) { chart.hover = best; chart.hoverT = best >= 0 ? chart.pts[best][0] : null; drawChart(); }
  }
  cv.addEventListener('pointermove', hoverAt); cv.addEventListener('pointerdown', hoverAt);
  cv.addEventListener('pointerleave', () => { chart.hover = -1; chart.hoverT = null; drawChart(); });
  function seg(id, attr, apply) {
    const btns = $$('#' + id + ' button');
    btns.forEach(b => b.addEventListener('click', () => { btns.forEach(x => x.setAttribute('aria-pressed', String(x === b))); apply(b.dataset[attr]); chart.hover = -1; chart.hoverT = null; drawChart(); }));
  }
  seg('chartMetric', 'm', v => { chart.m = v; });
  seg('chartRange', 'h', v => { chart.h = +v; });
  if (window.ResizeObserver) new ResizeObserver(drawChart).observe(plot); else window.addEventListener('resize', drawChart);

  /* ===== Kamera: uključuje se na zahtjev, jer je adresa u lokalnoj mreži plastenika ===== */
  (function () {
    const img = $('#camImg'), idle = $('#camIdle'), text = $('#camText'), btn = $('#camBtn'); let timer = 0;
    function fail(url) {
      clearTimeout(timer); img.onload = img.onerror = null; img.removeAttribute('src'); img.hidden = true; idle.hidden = false; btn.hidden = false; btn.textContent = 'Pokušaj ponovo';
      text.textContent = location.protocol === 'https:' && /^http:/i.test(url)
        ? 'Preglednik blokira kameru jer ova stranica koristi HTTPS, a kamera HTTP. '
        : 'Kamera nije dostupna s ovog uređaja. Prijenos radi kad si u istoj mreži kao plastenik. ';
      const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Otvori prijenos u novoj kartici'; text.appendChild(a);
    }
    btn.addEventListener('click', () => {
      let url = S.cam || CFG.defaultCamera;
      try { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) throw 0; url = u.href; } catch (e) { text.textContent = 'Adresa kamere u bazi nije ispravna.'; return; }
      text.textContent = 'Povezujem se s kamerom.'; btn.hidden = true;
      img.onload = () => { clearTimeout(timer); idle.hidden = true; img.hidden = false; };
      img.onerror = () => fail(url);
      timer = setTimeout(() => fail(url), 8000);
      img.src = url;
    });
  })();

  /* ===== Stanje veze ===== */
  const HINT = $('#stageHint').textContent;
  function renderStatus() {
    const el = $('#status'); el.dataset.mode = S.mode;
    $('#statusText').textContent = MODE[S.mode];
    $('#statusDetail').textContent = S.mode === 'live' ? (S.changed ? 'promjena ' + ago(S.changed) : '') : S.mode === 'offline' ? (S.last ? 'zadnje čitanje ' + ago(S.last) : '') : S.mode === 'demo' ? 'baza nije dostupna' : '';
    const hint = $('#stageHint'), demo = S.mode === 'demo';
    hint.classList.toggle('is-demo', demo);
    hint.textContent = demo ? 'Baza trenutno nije dostupna, pa stranica prikazuje demo podatke. Veza se provjerava svakih 20 sekundi.' : HINT;
    $('#keyTransport').textContent = S.mode === 'connecting' ? 'Povezivanje' : ({ sdk: 'Firebase SDK, promjene stižu odmah', rest: 'REST, čitanje svake 3 s', demo: 'Demo simulator' }[S.transport] || '—');
    $('#keyLast').textContent = S.last ? ago(S.last) + ' (' + hhmm(S.last) + ')' : '—';
    $('#keyChanged').textContent = S.mode === 'demo' ? 'demo' : S.changed ? ago(S.changed) + ' (' + hhmm(S.changed) + ')' : S.last ? 'nema je otkako je stranica otvorena' : '—';
  }

  /* ===== Naslov u 3D: slova se uspravljaju jedno po jedno, naslov se naginje za pokazivačem i tone u dubinu pri skrolanju ===== */
  const title = $('.hero h1');
  let pingTitle = () => { };
  (function () {
    /* Naslov je na slova razbila kratka skripta u index.html, odmah ispod naslova, da animacija krene prije učitavanja 3D modela. */
    if (reduce || !title.classList.contains('is-split')) return;

    /* „Uživo.” zatreperi kad iz baze stigne novo očitanje, najviše jednom u šest sekundi. */
    const liveLine = $$('.h-line', title).pop(); let lastPing = 0, off = 0;
    $$('.h-ch', liveLine).forEach((c, i) => c.style.setProperty('--j', i));
    pingTitle = () => {
      const t = performance.now();
      if (!title.classList.contains('is-ready') || t - lastPing < 6000 || window.scrollY > 500) return;
      lastPing = t; liveLine.classList.remove('is-ping'); void liveLine.offsetWidth; liveLine.classList.add('is-ping');
      clearTimeout(off); off = setTimeout(() => liveLine.classList.remove('is-ping'), 1400);
    };

    /* nagib za pokazivačem i dubina pri skrolanju idu kroz CSS varijable, a računaju se najviše jednom po kadru */
    const hero = $('.hero'), fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
    const tilt = { x: 0, y: 0, gx: 0, gy: 0, sc: -1, raf: 0 };
    function tick() {
      tilt.raf = 0;
      tilt.x += (tilt.gx - tilt.x) * 0.09; tilt.y += (tilt.gy - tilt.y) * 0.09;
      const sc = clamp(window.scrollY / 460, 0, 1);
      hero.style.setProperty('--tx', tilt.x.toFixed(4)); hero.style.setProperty('--ty', tilt.y.toFixed(4));
      if (sc !== tilt.sc) { tilt.sc = sc; hero.style.setProperty('--sc', sc.toFixed(4)); }
      if (Math.abs(tilt.gx - tilt.x) + Math.abs(tilt.gy - tilt.y) > 0.002) kick();
    }
    function kick() { if (!tilt.raf) tilt.raf = requestAnimationFrame(tick); }
    if (fine) {
      hero.addEventListener('pointermove', e => { const r = hero.getBoundingClientRect(); tilt.gx = clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1); tilt.gy = clamp((e.clientY - r.top) / Math.min(r.height, 700) * 2 - 1, -1, 1); kick(); });
      hero.addEventListener('pointerleave', () => { tilt.gx = tilt.gy = 0; kick(); });
    }
    window.addEventListener('scroll', kick, { passive: true });
    kick();
  })();

  /* ===== Kartice se blago naginju prema pokazivaču ===== */
  if (!reduce && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    $$('.tile, .b').forEach(el => {
      el.classList.add('tilt');
      el.addEventListener('pointermove', e => {
        const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        el.style.setProperty('--rx', ((0.5 - y) * 7).toFixed(2) + 'deg'); el.style.setProperty('--ry', ((x - 0.5) * 7).toFixed(2) + 'deg');
        el.style.setProperty('--gx', (x * 100).toFixed(1) + '%'); el.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
      });
      el.addEventListener('pointerleave', () => { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
    });
  }

  /* ===== Traka s vrijednostima uživo ispod hedera ===== */
  const tickerEls = $$('.ticker-run');
  function renderTicker() {
    if (!tickerEls.length) return;
    const st = h => '<i data-level="' + h[1] + '"></i>';
    const items = ORDER.map(m => { const v = SG.val(m); return '<span class="tk"><b>' + SHORT[m] + '</b>' + (isNum(v) ? fmt(v, MET[m].d) + ' ' + MET[m].unit : '—') + st(SG.status(m)) + '</span>'; });
    const vpd = SG.val('vpd'); items.push('<span class="tk"><b>VPD</b>' + (isNum(vpd) ? fmt(vpd, 2) + ' kPa' : '—') + st(SG.status('vpd')) + '</span>');
    const h = SG.health(); items.push('<span class="tk"><b>Zdravlje</b>' + (h.has ? h.score + ' / 100' : '—') + st(h.has ? [0, h.level] : [0, 'off']) + '</span>');
    items.push('<span class="tk"><b>Veza</b>' + MODE[S.mode] + '</span>');
    const html = items.join('');
    tickerEls.forEach(el => { if (el._h !== html) { el._h = html; el.innerHTML = html + html; } });
  }

  /* ===== Sekcije se pojavljuju pri skrolanju (samo ako browser to podržava i korisnik ne traži manje pokreta) ===== */
  if (!reduce && window.IntersectionObserver) {
    const els = $$('.sec-head, .tile, .derived-item, .health-ring, .health-body, .chart-card, .b, .flow li, .system-side > *');
    els.forEach(el => el.classList.add('reveal'));
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((el, i) => { el.style.setProperty('--d', (i % 4) * 70 + 'ms'); io.observe(el); });
    /* Sigurnosna mreža: ako observer iz bilo kojeg razloga ne javi, ništa ne smije ostati nevidljivo. */
    setTimeout(() => els.forEach(el => { const r = el.getBoundingClientRect(); if (r.top < innerHeight) el.classList.add('is-in'); }), 2500);
  }

  /* ===== Navigacija: istakni sekciju koja je trenutno na ekranu ===== */
  (function () {
    const links = $$('.nav-links a').map(l => ({ l, sec: document.getElementById(l.hash.slice(1)) })).filter(x => x.sec);
    let cur;
    /* Šest sekcija, pa je provjera jeftina; skrol događaj ionako stiže najviše jednom po kadru. */
    function check() {
      /* Aktivna je zadnja sekcija čiji je vrh prešao gornju trećinu ekrana; u hederu nijedna. */
      const line = window.innerHeight * 0.35; let id = null;
      for (const x of links) if (x.sec.getBoundingClientRect().top <= line) id = x.sec.id;
      if (id === cur) return; cur = id;
      for (const x of links) { const on = x.sec.id === id; x.l.classList.toggle('is-active', on); if (on) x.l.setAttribute('aria-current', 'true'); else x.l.removeAttribute('aria-current'); }
    }
    window.addEventListener('scroll', check, { passive: true }); window.addEventListener('resize', check); check();
  })();

  /* ===== Aplikacija: okvir s ASD Garden se učitava tek kad se sekcija približi i samo na širem ekranu.
     Na telefonu se ne učitava (tamo kartica otvara aplikaciju preko cijelog ekrana). ===== */
  (function () {
    const phone = document.getElementById('appPhone'), frame = document.getElementById('appFrame');
    if (!phone || !frame) return;
    const wide = window.matchMedia('(min-width: 641px)');
    let near = !window.IntersectionObserver;
    function load() {
      if (frame.src || !near || !wide.matches) return;
      frame.addEventListener('load', () => phone.classList.add('is-ready'), { once: true });
      frame.src = frame.dataset.src;
    }
    if (window.IntersectionObserver) new IntersectionObserver(es => { if (es[0].isIntersecting) { near = true; load(); } }, { rootMargin: '600px 0px' }).observe(phone);
    if (wide.addEventListener) wide.addEventListener('change', load); else if (wide.addListener) wide.addListener(load);
    load();
  })();

  /* ===== Glavno osvježavanje ===== */
  function render() {
    const h = SG.health();
    for (const m of ORDER) {
      const v = SG.val(m), M = MET[m], st = SG.status(m), t = tiles[m];
      setNum(t.val, v, M.d);
      setChip(t.chip, isNum(v) ? st[0] : waiting(), st[1]);
      t.dot.hidden = !isNum(v); if (isNum(v)) t.dot.style.left = pct(m, v) + '%';
      spark(m);
      hs[m].val.textContent = isNum(v) ? fmt(v, M.d) + ' ' + M.unit : '—';
    }
    const vpd = SG.val('vpd'), vs = SG.status('vpd');
    setNum($('#vpdVal'), vpd, 2); setChip($('#vpdChip'), isNum(vpd) ? vs[0] : waiting(), vs[1]);
    setNum($('#dewVal'), SG.val('dew'), 1);
    renderTicker();
    renderHealth(h); renderEnergy(); renderSwitches(); renderStatus(); renderPart(); drawChart();
    if (twin) twin.update({
      windows: S.set.otvaranje_prozora === true, watering: S.set.automatsko_zalijevanje === true,
      temp: SG.val('temp'), soil: SG.val('soil'), rh: SG.val('rh'), light: SG.val('light'),
      score: h.has ? h.score : undefined, level: h.has ? h.level : 'off',
      pvP: SG.val('pvP'), energy: isNum(SG.val('pvP')) || isNum(SG.val('batV')),
    });
  }
  SG.on('sensors', render); SG.on('settings', render); SG.on('status', render);
  SG.on('sensors', () => { if (twin) twin.ping(); pingTitle(); });
  setInterval(() => { renderStatus(); renderPart(); }, 1000);
  render();
  SG.start();
})();
