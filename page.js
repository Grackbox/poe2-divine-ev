// PoE2 Trade: Divine EV.
// Reads each listing as the trade site renders it (mod lines carry their stat id, value and tier
// range, e.g. "P4 [110—134]") and shows what Divine Orbs are expected to do to the weapon's total
// DPS (physical + elemental + chaos): one divine, and the target worth divining to.
// Body armours get the same for their defences (armour, evasion, energy shield).
// The projection assumes every rune socket holds a Perfect rune (+20% increased Physical Damage on
// weapons, +20% increased Armour, Evasion and Energy Shield on armour), and shows the result once
// more with the quality raised to 25%. Corrupted items only get their runes swapped.
(() => {
  'use strict';
  const TAG = '[divine-ev]';
  const VERSION = '3.60';
  const SAMPLES = 4000;
  const GOOD = 5;            // highlight when the target is at least this % above the current DPS
  const RUNE_PP = 20;        // Perfect Iron Rune: 20% increased Physical Damage per socket on a weapon
  const RUNE_DEF = 20;       // ... and 20% increased Armour, Evasion and Energy Shield on armour
  const TOP_QUALITY = 25;
  const ADD_AS_CLASSES = /^(Talisman|Bow|Spear)$/i; // weapons the user adds attack speed to
  const ADDED_AS = [12, 18, 15]; // talisman without attack speed: the mod the user adds, and the value counted
  // A Divine Orb rerolls every mod with a range except fractured ones (checked in game).
  // Runes show no range, so they stay fixed anyway.
  const FIXED = new Set(['fractured', 'rune']);

  const cache = new Map(); // data-id -> result
  // The target is the DPS that one roll in TARGET_TRIES reaches: about 7 divines on average.
  // With few outcomes (one narrow mod) more rolls reach it; p, the chance a divine does, is counted.
  const TARGET_TRIES = 7;
  function quantile(xs, q) {
    const v = Float64Array.from(xs).sort();
    return v[Math.min(v.length - 1, Math.floor(q * v.length))];
  }

  const num = s => parseFloat(String(s).replace(/[^\d.\-]/g, ''));

  function classify(text) {
    if (/^\d+(?:\.\d+)?% increased Physical Damage$/.test(text)) return 'pp';
    if (/^Adds \d+ to \d+ Physical Damage$/.test(text)) return 'flat';
    if (/^Adds \d+ to \d+ (Fire|Cold|Lightning|Chaos) Damage$/.test(text)) return 'ele';
    if (/^\d+(?:\.\d+)?% increased Attack Speed$/.test(text)) return 'as';
    return null;
  }

  function propEl(row, field) { return row.querySelector(`.item-popup [data-field="${field}"]`); }
  function propValue(row, field) {
    const el = propEl(row, field);
    if (!el) return null;
    const spans = el.querySelectorAll(':scope > span');
    return (spans[spans.length - 1] || el).textContent.trim();
  }
  // Sum of every "a-b" range after the label, e.g. "Elemental Damage: 117-164, 16-318".
  function propRanges(row, field) {
    const el = propEl(row, field);
    if (!el) return [0, 0];
    const t = el.textContent.split(':').slice(1).join(':');
    let lo = 0, hi = 0, x;
    const re = /(\d+)\s*[-–]\s*(\d+)/g;
    while ((x = re.exec(t))) { lo += +x[1]; hi += +x[2]; }
    return [lo, hi];
  }

  // One entry per mod line: {kind, type: explicit|crafted|rune|..., vals, ranges: [[lo,hi],..], tier}
  function readMods(row, cls = classify) {
    const out = [];
    row.querySelectorAll('.item-popup .item-mod').forEach(m => {
      const type = ([...m.classList].find(c => c.startsWith('item-mod--')) || '').slice(10);
      if (!type || type === 'pseudo') return;
      const textEl = m.querySelector('span.s.lc');
      if (!textEl) return;
      const text = textEl.textContent.replace(/\s+/g, ' ').trim();
      const kind = cls(text);
      if (!kind) return;
      const vals = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      const l = m.querySelector('span.lc.l');
      let ranges = [], tier = '';
      if (l) {
        tier = (l.firstChild && l.firstChild.nodeType === 3 ? l.firstChild.textContent : '').trim();
        // One "[lo—hi]" (or "[a—b to c—d]") per mod: a line can sum two mods, e.g. "P2 + P2".
        const d = [...l.querySelectorAll('.d')].map(e => e.textContent).join(' ');
        const re = /(\d+(?:\.\d+)?)(?:\s*[—–-]\s*(\d+(?:\.\d+)?))?/g;
        let x;
        while ((x = re.exec(d))) ranges.push([+x[1], x[2] !== undefined ? +x[2] : +x[1]]);
      }
      const name = (m.querySelector('span.lc.r .d') || {}).textContent || '';
      out.push({ kind, type, vals, ranges, tier, text, name: name.replace(/\s*\(.*$/, ''), raw: m.dataset.raw === '1' });
    });
    return out;
  }

  // A corrupted item ("Corrupted" or "Twice Corrupted") cannot be divined, qualitied or given sockets: only its runes can be swapped.
  const isCorrupted = row => [...row.querySelectorAll('.item-popup *')]
    .some(e => !e.childElementCount && /^(Twice )?Corrupted$/i.test(e.textContent.trim()));
  // A socket-bound rune holds its socket (poe2db's Socket-bound socketables): one that grants a
  // skill or a trigger; Aldur's conversion runes ("Forged by the Passion of Aldur", "Transforms all
  // ... modifiers"); the Warp runes ("Can roll Chronomancy modifiers", "Can have 1 additional
  // Crafted Modifier", "+1 Suffix Modifier allowed"); and any rune line without a figure, since a
  // plain rune always shows one. "Bonded:" lines come with plain runes too, so they do not count.
  const BOUND = /^(Grants Skill|Trigger|Can have \d+ additional|Can roll\b|Forged by\b|Transforms\b|When socketed\b|Socket-bound)|Modifiers? allowed/i;
  const boundRune = row => [...row.querySelectorAll('.item-popup .item-mod--rune')]
    .some(m => {
      const t = m.textContent.replace(/\s+/g, ' ').trim();
      return t && !/^Bonded\b/i.test(t) && (BOUND.test(t) || !/\d/.test(t));
    }) ? 1 : 0;
  // Rune sockets that can take a Perfect rune: the ones that can be made (1 or 2), more only when
  // the item comes with them; a corrupted item keeps what it has.
  // One-handed weapons, helmets, gloves and boots can be given 1 socket (spears checked in game),
  // the rest 2. Rings take none.
  const ONE_SOCKET = /^(Spear|One Hand (Sword|Axe|Mace)|Claw|Dagger|Flail|Sceptre|Wand|Helmets?|Gloves?|Boots?)$/i;
  const NO_SOCKET = /^Rings?$/i;
  const freeSockets = (row, corrupted, bound) => {
    const have = row.querySelectorAll('.sockets .socket--rune').length;
    const itemClass = ((row.querySelector('.item-popup .item-property') || {}).textContent || '').trim();
    const made = NO_SOCKET.test(itemClass) ? 0 : ONE_SOCKET.test(itemClass) ? 1 : 2;
    return Math.max(0, (corrupted ? have : Math.max(made, have)) - bound);
  };

  // "+20% to Maximum Quality" (an implicit on some bases) raises both the usual 20% and the 25%.
  const qualityBonus = row => [...row.querySelectorAll('.item-popup .item-mod')]
    .reduce((a, m) => {
      // The mod's own text: the line can carry more (a range, a tier) around it.
      const t = (m.querySelector('span.s.lc') || m).textContent.replace(/\s+/g, ' ').trim();
      const x = t.match(/^\+(\d+)% to Maximum Quality\b/i);
      return a + (x ? +x[1] : 0);
    }, 0);
  // Quality to compare with the site (it shows DPS at 20%), the usual maximum, and the 25% one.
  const qualities = (row, q, corrupted) => {
    if (corrupted) return { qSite: q, qR: q, qTop: q };
    const b = qualityBonus(row);
    return { qSite: Math.max(q, 20), qR: Math.max(q, 20 + b), qTop: TOP_QUALITY + b };
  };

  const rint = (a, b) => (Number.isInteger(a) && Number.isInteger(b))
    ? a + Math.floor(Math.random() * (b - a + 1)) : a + Math.random() * (b - a);

  const zero = () => ({ pp: 0, fmin: 0, fmax: 0, emin: 0, emax: 0, as: 0 });
  // v: the line's values, or one value per range. Several mods on one line add up; for
  // "Adds # to #" the values alternate low, high.
  function add(t, kind, v) {
    let s = 0, lo = 0, hi = 0;
    v.forEach((x, i) => { s += x; if (i % 2) hi += x; else lo += x; });
    if (v.length === 1) hi = lo;
    if (kind === 'pp') t.pp += s;
    else if (kind === 'as') t.as += s;
    else if (kind === 'flat') { t.fmin += lo; t.fmax += hi; }
    else { t.emin += lo; t.emax += hi; }
  }
  const plus = (a, b) => { const t = zero(); for (const k in t) t[k] = a[k] + b[k]; return t; };

  function compute(row) {
    const pd = propValue(row, 'pdamage');
    const apsS = propValue(row, 'aps');
    if (!pd || !apsS) return null; // not a weapon or not rendered yet
    const [dmin, dmax] = pd.split(/\s*[-–]\s*/).map(Number);
    const [e1, e2] = propRanges(row, 'edamage');
    const [c1, c2] = propRanges(row, 'cdamage');
    const aps = num(apsS);
    const q = num(propValue(row, 'quality') || '0') || 0;
    // Rune sockets only: a Bejewelled weapon's sockets take jewels, not runes.
    const bejewelled = [...row.querySelectorAll('.item-popup .item-mod')]
      .some(m => /^Bejewell?ed\b/i.test(m.textContent.trim()));
    // A socket-bound rune (it grants a skill, a trigger or an extra crafted modifier) holds its
    // socket; the other sockets still take Perfect runes. Its own lines carry no damage stats.
    const bound = boundRune(row);
    const corrupted = isCorrupted(row);
    const sockets = bejewelled ? 0 : freeSockets(row, corrupted, bound);
    const mods = readMods(row);

    const fixed = zero(), runes = zero(), cur = zero();
    const roll = [];
    for (const m of mods) {
      const re = !corrupted && !FIXED.has(m.type) && m.ranges.length >= (m.kind === 'flat' || m.kind === 'ele' ? 2 : 1);
      add(re ? cur : m.type === 'rune' ? runes : fixed, m.kind, m.vals);
      if (re) roll.push(m);
    }

    // The bare weapon, worked back from what the listing shows now.
    const have = plus(fixed, runes);
    // Quality multiplies physical damage on its own (the site's "at max Quality" figures show it).
    const inc0 = (1 + (cur.pp + have.pp) / 100) * (1 + q / 100);
    const base = {
      pmin: dmin / inc0 - cur.fmin - have.fmin,
      pmax: dmax / inc0 - cur.fmax - have.fmax,
      emin: e1 + c1 - cur.emin - have.emin,
      emax: e2 + c2 - cur.emax - have.emax,
      aps: aps / (1 + (cur.as + have.as) / 100),
    };
    const dps = (t, extra, qq) => {
      const s = plus(t, extra);
      const inc = (1 + s.pp / 100) * (1 + qq / 100);
      const phys = ((base.pmin + s.fmin) + (base.pmax + s.fmax)) / 2 * inc;
      const ele = ((base.emin + s.emin) + (base.emax + s.emax)) / 2;
      const a = base.aps * (1 + s.as / 100);
      return { total: (phys * kP + ele * kE) * a, phys: phys * kP * a, ele: ele * kE * a };
    };
    // The damage on the page is rounded, so the rebuilt base can be off by a point. Scale the
    // physical and elemental parts to the site's own DPS figures (at max quality when below it).
    let kP = 1, kE = 1;
    const site = f => { const el = row.querySelector(`[data-field="${f}"] .colourDefault`); return el ? num(el.textContent) : NaN; };
    const mine = dps(cur, have, Math.max(q, 20));
    const sp = site('pdps'), se = site('edps');
    if (sp > 0 && mine.phys > 0 && Math.abs(sp / mine.phys - 1) < 0.02) kP = sp / mine.phys;
    if (se > 0 && mine.ele > 0 && Math.abs(se / mine.ele - 1) < 0.02) kE = se / mine.ele;

    const perfect = zero();
    perfect.pp = RUNE_PP * sockets;
    let withRunes = sockets ? plus(fixed, perfect) : have; // no sockets: keep what is there
    const { qSite, qR, qTop } = qualities(row, q, corrupted);

    // As listed, brought to 20% quality: matches the site's DPS (or its "DPS at max Quality").
    const now = dps(cur, have, qSite);
    // A talisman, bow or spear without an attack speed mod gets one (12-18%) added by the user. Added before the
    // divines, every divine rerolls it with the rest; added after, it rolls once at the end.
    // Item class line: "Talisman", "Bow" (not "Crossbow").
    const itemClass = ((row.querySelector('.item-popup .item-property') || {}).textContent || '').trim();
    // No room for it when all three suffixes are fractured (they cannot be removed).
    const fracturedSuffixes = [...row.querySelectorAll('.item-popup .item-mod--fractured')]
      .filter(m => m.querySelector('span.lc.l.su') || /^S\d/.test((m.querySelector('span.lc.l') || {}).textContent || '')).length;
    const addAS = !corrupted && fracturedSuffixes < 3 && ADD_AS_CLASSES.test(itemClass) && !mods.some(m => m.kind === 'as' && m.type !== 'rune');
    const AS = { kind: 'as', type: 'explicit', vals: [ADDED_AS[2]], ranges: [[ADDED_AS[0], ADDED_AS[1]]], tier: '', name: '', text: 'added attack speed' };
    const midAS = Object.assign(zero(), { as: ADDED_AS[2] });
    const nowR = dps(cur, addAS ? plus(withRunes, midAS) : withRunes, qR); // perfect runes (+ the added attack speed at 15%)
    const nowQ = dps(cur, addAS ? plus(withRunes, midAS) : withRunes, qTop);

    // xs/xq: the DPS seen while divining (quality 20 / 25); fin/finQ: after the attack speed is
    // added at the end (same as xs/xq when nothing is added later).
    function simulate(pool, asAfter) {
      const xs = new Float64Array(SAMPLES), xq = new Float64Array(SAMPLES);
      const fin = new Float64Array(SAMPLES), finQ = new Float64Array(SAMPLES), xn = new Float64Array(SAMPLES);
      for (let s = 0; s < SAMPLES; s++) {
        const t = zero();
        for (const m of pool) add(t, m.kind, m.ranges.map(([a, b]) => rint(a, b)));
        xs[s] = dps(t, withRunes, qR).total;
        xq[s] = dps(t, withRunes, qTop).total;
        xn[s] = dps(t, have, qSite).total;
        if (asAfter) {
          const v = Object.assign(zero(), { as: rint(ADDED_AS[0], ADDED_AS[1]) });
          fin[s] = dps(plus(t, v), withRunes, qR).total;
          finQ[s] = dps(plus(t, v), withRunes, qTop).total;
        } else { fin[s] = xs[s]; finQ[s] = xq[s]; }
      }
      // Divine until the DPS reaches the target (one roll in TARGET_TRIES does).
      const T = quantile(xs, 1 - 1 / TARGET_TRIES), TQ = quantile(xq, 1 - 1 / TARGET_TRIES), TN = quantile(xn, 1 - 1 / TARGET_TRIES);
      let e = 0, n = 0, eq = 0, nq = 0;
      for (let s = 0; s < SAMPLES; s++) {
        if (xs[s] >= T) { e += fin[s]; n++; }
        if (xq[s] >= TQ) { eq += finQ[s]; nq++; }
      }
      const top = zero();
      for (const m of pool) add(top, m.kind, m.ranges.map(r => r[1]));
      const bestN = dps(top, have, qSite).total; // runes and quality as they are
      if (asAfter) top.as += ADDED_AS[1];
      return { xs, T, TQ, TN, p: n / SAMPLES, end: e / n, endQ: eq / nq, mean: xs.reduce((a, b) => a + b, 0) / SAMPLES,
        best: dps(top, withRunes, qR).total, bestN, bestQ: dps(top, withRunes, qTop).total };
    }

    let sim = null, simOther = null, asWhen = null;
    if (addAS) {
      const before = simulate(roll.concat([AS]), false);
      const after = roll.length ? simulate(roll, true) : null;
      if (after && after.end > before.end) { sim = after; simOther = before; asWhen = 'after'; }
      else { sim = before; simOther = after; asWhen = 'before'; }
    } else if (roll.length) sim = simulate(roll, false);
    // The DPS divining starts from, on the same footing as the target.
    const start = asWhen === 'after' ? dps(cur, withRunes, qR).total : nowR.total;
    return { key: 'w:' + itemClass.toLowerCase(), now, nowR, nowQ, sim, simOther, asWhen, start, sockets, bound, addAS, corrupted, q: qR, qTop, qNow: qSite };
  }

  // ---------- body armour ----------
  const DEFS = { ar: 'Armour', ev: 'Evasion Rating', es: 'Energy Shield' };
  const SHORT = { ar: 'AR', ev: 'EV', es: 'ES' };
  const INC = {
    'Armour': 'ar', 'Evasion Rating': 'ev', 'Energy Shield': 'es', 'Armour and Evasion': 'ar,ev',
    'Armour and Energy Shield': 'ar,es', 'Evasion and Energy Shield': 'ev,es',
    'Armour, Evasion and Energy Shield': 'ar,ev,es',
  };
  // kind "f:ar" adds flat armour; "i:ev,es" is % increased evasion and energy shield.
  function classifyDef(text) {
    let m;
    if ((m = text.match(/^\+\d+ to (Armour|Evasion Rating|maximum Energy Shield)$/))) return 'f:' + { 'Armour': 'ar', 'Evasion Rating': 'ev', 'maximum Energy Shield': 'es' }[m[1]];
    if ((m = text.match(/^\d+% increased (.+)$/)) && INC[m[1]]) return 'i:' + INC[m[1]];
    return null;
  }
  const zeroD = () => ({ far: 0, fev: 0, fes: 0, iar: 0, iev: 0, ies: 0 });
  function addD(t, kind, v) {
    const s = v.reduce((a, b) => a + b, 0);
    const [k, list] = kind.split(':');
    for (const st of list.split(',')) t[k + st] += s;
  }
  const plusD = (a, b) => { const t = zeroD(); for (const k in t) t[k] = a[k] + b[k]; return t; };

  function computeArmour(row) {
    // Body armours, helmets, gloves and boots; shields are left alone.
    const itemClass = ((row.querySelector('.item-popup .item-property') || {}).textContent || '').trim();
    if (!/^(Body Armours?|Helmets?|Gloves?|Boots?)$/i.test(itemClass)) return null;
    const shown = {};
    row.querySelectorAll('.item-popup .item-property').forEach(p => {
      const m = p.textContent.replace(/\s+/g, ' ').trim().match(/^(Armour|Evasion Rating|Energy Shield): ([\d,]+)/);
      if (m) shown[{ 'Armour': 'ar', 'Evasion Rating': 'ev', 'Energy Shield': 'es' }[m[1]]] = num(m[2]);
    });
    const stats = ['ar', 'ev', 'es'].filter(k => shown[k] > 0);
    if (!stats.length) return null; // not armour, or not rendered yet
    const q = num(propValue(row, 'quality') || '0') || 0;
    const corrupted = isCorrupted(row);
    const bound = boundRune(row);
    const sockets = freeSockets(row, corrupted, bound);
    const mods = readMods(row, classifyDef);

    const fixed = zeroD(), runes = zeroD(), cur = zeroD();
    const roll = [];
    for (const m of mods) {
      const re = !corrupted && !FIXED.has(m.type) && m.ranges.length >= 1;
      addD(re ? cur : m.type === 'rune' ? runes : fixed, m.kind, m.vals);
      if (re) roll.push(m);
    }
    const have = plusD(fixed, runes);
    // Quality is taken to multiply defences on its own, as it does weapon damage.
    const base = {};
    for (const st of stats) {
      const s = plusD(cur, have);
      base[st] = shown[st] / ((1 + s['i' + st] / 100) * (1 + q / 100)) - s['f' + st];
    }
    const def = (t, extra, qq) => {
      const s = plusD(t, extra), o = {};
      for (const st of stats) o[st] = (base[st] + s['f' + st]) * (1 + s['i' + st] / 100) * (1 + qq / 100);
      return o;
    };
    const perfect = zeroD();
    perfect.iar = perfect.iev = perfect.ies = RUNE_DEF * sockets;
    const withRunes = sockets ? plusD(fixed, perfect) : have;
    const { qSite, qR, qTop } = qualities(row, q, corrupted);
    const now = def(cur, have, qSite);
    const nowR = def(cur, withRunes, qR);
    const nowQ = def(cur, withRunes, qTop);
    // One number to divine by: the average of each defence relative to its value with Perfect runes.
    const score = o => stats.reduce((a, st) => a + o[st] / nowR[st], 0) / stats.length;
    // The item as it is (runes as they are), on the same footing as the first figure.
    const asIs = def(cur, have, qSite);
    const scoreN = o => stats.reduce((a, st) => a + o[st] / asIs[st], 0) / stats.length;

    let sim = null;
    if (roll.length) {
      const xs = new Float64Array(SAMPLES), xn = new Float64Array(SAMPLES), vals = [], valsQ = [];
      for (let s = 0; s < SAMPLES; s++) {
        const t = zeroD();
        for (const m of roll) addD(t, m.kind, m.ranges.map(([a, b]) => rint(a, b)));
        const o = def(t, withRunes, qR);
        xs[s] = score(o); xn[s] = scoreN(def(t, have, qSite)); vals.push(o); valsQ.push(def(t, withRunes, qTop));
      }
      const T = quantile(xs, 1 - 1 / TARGET_TRIES), TN = quantile(xn, 1 - 1 / TARGET_TRIES);
      const end = {}, endQ = {};
      for (const st of stats) { end[st] = 0; endQ[st] = 0; }
      let n = 0;
      for (let s = 0; s < SAMPLES; s++) if (xs[s] >= T) {
        n++;
        for (const st of stats) { end[st] += vals[s][st]; endQ[st] += valsQ[s][st]; }
      }
      for (const st of stats) { end[st] /= n; endQ[st] /= n; }
      const top = zeroD();
      for (const m of roll) addD(top, m.kind, m.ranges.map(r => r[1]));
      sim = { T, TN, p: n / SAMPLES, end, endQ, mean: xs.reduce((a, b) => a + b, 0) / SAMPLES, best: def(top, withRunes, qR), bestN: def(top, have, qSite), bestQ: def(top, withRunes, qTop) };
    }
    const slot = /^Body/i.test(itemClass) ? 'body' : /^Helmet/i.test(itemClass) ? 'helmet' : /^Glove/i.test(itemClass) ? 'gloves' : 'boots';
    return { key: `a:${slot}:${stats.join('-')}`, armour: true, stats, now, nowR, nowQ, asIs, sim, sockets, bound, corrupted, q: qR, qTop, qNow: qSite, score };
  }

  // ---------- rings: resistances and flat damage to attacks ----------
  // res: elemental resistances summed over elements (all elemental resistances adds to fire, cold
  // and lightning); chaos: chaos resistance, kept apart;
  // flat: average damage added to attacks. Other ring mods are left out.
  // A catalyst's quality (20% at most on a ring) raises every mod with its tag: Xoph's fire
  // (fire resistance, all elemental resistances, fire damage to attacks), and so on.
  const CATALYSTS = [
    ['fire', "Xoph's (огонь)"], ['cold', "Tul's (холод)"], ['lightning', "Esh's (молния)"],
    ['chaos', "Chayula's (хаос)"], ['physical', "Uul-Netol's (физ)"], ['attack', 'Reaver (атака)'],
  ];
  const RING_QUALITY = 20;
  function classifyRing(text) {
    let m;
    if (/^\+\d+% to Chaos Resistance$/.test(text)) return 'chaos:chaos';
    if ((m = text.match(/^\+\d+% to (Fire|Cold|Lightning) Resistance$/))) return 'res:' + m[1].toLowerCase();
    if (/^\+\d+% to all Elemental Resistances$/.test(text)) return 'res:fire,cold,lightning';
    if ((m = text.match(/^\+\d+% to (Fire|Cold|Lightning) and (Fire|Cold|Lightning) Resistances$/))) return 'res:' + m[1].toLowerCase() + ',' + m[2].toLowerCase();
    // The game writes "Lightning damage to Attacks" (lower case).
    if ((m = text.match(/^Adds \d+ to \d+ (Physical|Fire|Cold|Lightning|Chaos) Damage to Attacks$/i))) return 'flat:' + m[1].toLowerCase() + ',attack';
    if (/^\d+% increased Explicit Resistance Modifier magnitudes$/i.test(text)) return 'mag:';
    return null;
  }
  const ringStat = kind => kind.split(':')[0];
  const ringTags = kind => kind.split(':')[1].split(',').filter(Boolean);
  // Belts: the user adds "#% increased Explicit Resistance Modifier magnitudes" (a desecrated mod,
  // 20-30%) when the belt lacks it; it raises every explicit resistance mod, chaos included.
  const BELT_MAG = [20, 30, 25];
  const EXPLICIT = t => !['implicit', 'enchant', 'rune'].includes(t);
  const ringValue = (kind, v) => {
    const t = v.reduce((a, b) => a + b, 0);
    return ringStat(kind) === 'flat' ? t / 2 : ringStat(kind) === 'mag' ? t : t * ringTags(kind).length;
  };
  const RING_FIXED = new Set(['fractured', 'rune', 'implicit', 'enchant']);
  // Quality on the item now: its type ("Quality (Fire Modifiers): +12%") and amount.
  function ringQuality(row) {
    const el = propEl(row, 'quality');
    if (!el) return { tag: null, q: 0 };
    const t = el.textContent.replace(/\s+/g, ' ');
    const m = t.match(/\((\w+) Modifiers\)/i);
    return { tag: m ? m[1].toLowerCase() : null, q: num(t.split(':').slice(1).join(':')) || 0 };
  }
  function computeRoll(row) {
    const itemClass = ((row.querySelector('.item-popup .item-property') || {}).textContent || '').trim();
    const belt = /^Belts?$/i.test(itemClass);
    if (!belt && !/^Rings?$/i.test(itemClass)) return null;
    const key = belt ? 'belt' : 'ring';
    const corrupted = isCorrupted(row);
    const q0 = ringQuality(row);
    // tally: {res, chaos (implicit), resX, chaosX (explicit, before magnitudes), mag, flat,
    // tag: {fire: {res, chaos, flat}, ...}} of the values before quality.
    const RES = new Set(['res', 'chaos']);
    // sw: the explicit one-element resistance mods a Flux can turn into another element [{g, v}];
    // keep: the elements of the ones it cannot (fractured).
    const tally = () => ({ res: 0, resX: 0, chaos: 0, chaosX: 0, mag: 0, flat: 0, tag: {}, sw: [], keep: [] });
    const copy = f => ({ ...f, tag: Object.fromEntries(Object.entries(f.tag).map(([g, x]) => [g, { ...x }])), sw: f.sw.map(x => ({ ...x })), keep: [...f.keep] });
    const put = (t, kind, v, type) => {
      const st = ringStat(kind);
      if (st === 'mag') { t.mag += v; return; }
      if (RES.has(st) && EXPLICIT(type)) t[st + 'X'] += v; else t[st] += v;
      if (st === 'res' && EXPLICIT(type) && ringTags(kind).length === 1) (type === 'fractured' ? t.keep : t.sw).push(...(type === 'fractured' ? [ringTags(kind)[0]] : [{ g: ringTags(kind)[0], v }]));
      for (const g of ringTags(kind)) { (t.tag[g] = t.tag[g] || { res: 0, chaos: 0, flat: 0 })[st] += v; }
    };
    const withQ = (t, tag, q) => {
      const o = { res: t.res + t.resX * (1 + t.mag / 100), chaos: t.chaos + t.chaosX * (1 + t.mag / 100), flat: t.flat };
      const x = tag && t.tag[tag];
      if (x) for (const k of ['res', 'chaos', 'flat']) o[k] += x[k] * q / 100;
      return o;
    };
    const fixed = tally(), all = tally(), roll = [];
    const mods = readMods(row, classifyRing);
    const mag0 = mods.filter(m => ringStat(m.kind) === 'mag').reduce((a, m) => a + ringValue(m.kind, m.vals), 0);
    for (const m of mods) {
      // Shown values carry the quality and the magnitudes now on the item: take them off
      // (an item copied in game shows them before, marked raw).
      let boost = q0.tag && ringTags(m.kind).includes(q0.tag) ? 1 + q0.q / 100 : 1;
      if (RES.has(ringStat(m.kind)) && EXPLICIT(m.type)) boost *= 1 + mag0 / 100;
      const v = ringValue(m.kind, m.vals) / (m.raw ? 1 : boost);
      put(all, m.kind, v, m.type);
      if (!corrupted && !RING_FIXED.has(m.type) && m.ranges.length) roll.push(m);
      else put(fixed, m.kind, v, m.type);
    }
    const now = withQ(all, q0.tag, q0.q);
    const stats = ['res', 'chaos', 'flat'].filter(k => now[k] > 0);
    if (!stats.length) return { key, belt, roll: true, corrupted, stats, now };
    // A belt without the magnitudes mod: counted with it added (at 25%), and rolled by every divine.
    const addMag = belt && !corrupted && !mods.some(m => ringStat(m.kind) === 'mag') && all.resX + all.chaosX > 0;
    if (addMag) {
      roll.push({ kind: 'mag:', type: 'desecrated', vals: [BELT_MAG[2]], ranges: [[BELT_MAG[0], BELT_MAG[1]]] });
      all.mag += BELT_MAG[2];
    }
    const ref = withQ(all, q0.tag, q0.q);
    const score = o => stats.reduce((a, k) => a + o[k] / ref[k], 0) / stats.length;
    // The catalyst that does most for resistances, and the one for flat damage (one entry when
    // they are the same): [{tag, name, o}], o the mean values with it over the tallies.
    const mean = o => Object.fromEntries(['res', 'chaos', 'flat'].map(k => [k, o.reduce((a, x) => a + x[k], 0) / o.length]));
    // Fluxes (Chilling, Crackling, Blazing) turn an explicit fire, cold or lightning resistance mod
    // into one of an element the item lacks; the value stays, the catalyst it takes changes. They
    // work while the item lacks one of the three elements, picking the mod at random, so a few of
    // them reach any layout of distinct elements. Implicit and fractured mods stay.
    const ELS = ['fire', 'cold', 'lightning'], EL_RU = { fire: 'огонь', cold: 'холод', lightning: 'молния' };
    const layouts = t => {
      const n = t.sw.length, free = ELS.filter(g => !t.keep.includes(g));
      if (!n || n + t.keep.length >= 3) return [null];
      const out = [];
      const go = (acc) => {
        if (acc.length === n) { out.push(acc.every((g, j) => g === t.sw[j].g) ? null : Object.fromEntries(t.sw.map((x, j) => [x.g, acc[j]]))); return; }
        for (const g of free) if (!acc.includes(g)) go(acc.concat(g));
      };
      go([]);
      // No flux first: on a tie the ring stays as it is (a flux must gain something).
      return [null].concat(out.filter(x => x));
    };
    const fluxed = (t, lay) => {
      if (!lay) return t;
      const o = copy(t);
      o.sw.forEach(x => {
        const to = lay[x.g];
        if (!to || to === x.g) return;
        o.tag[x.g].res -= x.v;
        (o.tag[to] = o.tag[to] || { res: 0, chaos: 0, flat: 0 }).res += x.v;
      });
      return o;
    };
    const fluxTxt = (t, lay) => lay ? ' + флакс ' + Object.entries(lay).filter(([a, b]) => a !== b).map(([a, b]) => `${EL_RU[a]}→${EL_RU[b]}`).join(', ') : '';
    // One catalyst, for the resistances: the most elemental resistance, then chaos resistance, then
    // flat damage (a ring without resistances), then all stats together; a flux only when it adds
    // something. Returned as a list of one: [{tag, name, o, lay}].
    const ORDER = ['res', 'chaos', 'flat'].filter(k => stats.includes(k));
    const bestCats = ts => {
      let best = null;
      const e = 1e-9;
      const better = o => {
        for (const k of ORDER) { if (o[k] > best.o[k] + e) return true; if (o[k] < best.o[k] - e) return false; }
        return score(o) > score(best.o) + e;
      };
      for (const lay of layouts(ts[0]))
        for (const [tag, name] of CATALYSTS) {
          const o = mean(ts.map(t => withQ(fluxed(t, lay), tag, RING_QUALITY)));
          if (!best || better(o)) best = { tag, name: name + fluxTxt(ts[0], lay), o, lay };
        }
      return best ? [best] : [];
    };
    // Corrupted rings keep their quality; belts are not qualitied here.
    const nowCats = corrupted || belt ? [] : bestCats([all]);
    // The fluxes go first and the divines reroll the fluxed ring (a divine keeps each mod's element),
    // then the catalyst: the layout and catalyst picked for the ring now hold for every outcome, and
    // divines are judged by the qualitied figures. refQ: the ring now, fluxed and qualitied.
    const refQ = nowCats.length ? nowCats[0].o : ref;
    const finish = t => nowCats.length ? withQ(fluxed(t, nowCats[0].lay), nowCats[0].tag, RING_QUALITY) : withQ(t, null, 0);
    // Divines are judged by one stat, the one the catalyst is picked for: elemental resistance, else
    // chaos resistance, else flat damage. An average over stats let a divine that raised flat damage
    // pass for one that raised resistances.
    const primary = ORDER[0];
    const scoreQ = o => o[primary] / refQ[primary];
    const base = { key, belt, roll: true, corrupted, stats, now, ref, refQ, primary, addMag, nowCats };
    if (!roll.length) return { ...base, sim: null };

    // x0: the main stat before quality, for the target as read while divining (same chance).
    const xs = new Float64Array(SAMPLES), x0 = new Float64Array(SAMPLES), ts = [];
    for (let s = 0; s < SAMPLES; s++) {
      const t = copy(fixed);
      for (const m of roll) put(t, m.kind, ringValue(m.kind, m.ranges.map(([lo, hi]) => rint(lo, hi))), m.type);
      ts.push(t); xs[s] = scoreQ(finish(t)); x0[s] = withQ(t, null, 0)[primary];
    }
    const T = quantile(xs, 1 - 1 / TARGET_TRIES), T0 = quantile(x0, 1 - 1 / TARGET_TRIES);
    const hit = ts.filter((t, s) => xs[s] >= T);
    const cats = nowCats.length ? [{ ...nowCats[0], o: mean(hit.map(finish)) }] : [];
    const top = copy(fixed);
    for (const m of roll) put(top, m.kind, ringValue(m.kind, m.ranges.map(r => r[1])), m.type);
    return { ...base, sim: {
      T, T0, top0: withQ(top, null, 0), p: hit.length / SAMPLES, mean: xs.reduce((a, b) => a + b, 0) / SAMPLES, end: mean(hit.map(t => withQ(t, null, 0))), cats,
      endQ: cats.length ? cats[0].o : mean(hit.map(t => withQ(t, null, 0))),
      best: cats.length ? cats.map(c => withQ(fluxed(top, c.lay), c.tag, RING_QUALITY)) : [withQ(top, null, 0)] } };
  }

  // Rings and belts in the compact table: as it is (belts: with the magnitudes mod added) and with
  // the best catalyst; divining; the ceiling. The catalyst column is the last, as q25 is for weapons.
  function badgeRollCompact(r) {
    // Short figures keep the table narrow: resistances in %, flat damage a plain number, chaos
    // resistance marked "ch" (the tooltips name them).
    const val = (k, v) => k === 'flat' ? v.toFixed(1) : (k === 'chaos' && r.stats.length > 1 ? 'ch ' : '') + R(v) + '%';
    const show = o => r.stats.map(k => val(k, o[k])).join(' · ');
    const NAMES = { res: 'элем. резисты', chaos: 'хаос резист', flat: 'флат к атакам' };
    const legend = r.stats.map(k => NAMES[k]).join(' · ');
    // "Xoph's (огонь) + флакс холод→огонь" -> "Xoph's + холод→огонь".
    const short = n => n.replace(/\s*\([^)]*\)/g, '').replace(' + флакс ', ' + ');
    if (!r.stats.length) return table([[[r.belt ? 'пояс' : 'кольцо', '—', 'нет резистов' + (r.belt ? '' : ' и флата'), null]]]);
    const none = ['', '', '', null];
    const s = r.sim, go = s && s.T > 1;
    const catsTip = cats => cats.map(c => `${c.name}: ${show(c.o)}`).join('; ');
    const Q = `→ q${RING_QUALITY}`;
    const q = (cats, h, box) => cats && cats.length ? [[Q, show(cats[0].o), '', `${tip[h] || h}. ${catsTip(cats)}`, box]] : [];
    const hasQ = !r.belt && !r.corrupted && r.nowCats.length;
    const mid = r.addMag ? `+ mag ${BELT_MAG[2]}%` : hasQ ? r.nowCats.map(c => short(c.name)).join(' / ') : '';
    const rows = [[['now', show(r.ref), '', (r.addMag ? `С модом «Explicit Resistance magnitudes» ${BELT_MAG[2]}%: добавлять до дивайнов` : 'Как есть') + `. ${legend}`],
      { note: mid, span: 2, h: r.addMag ? null : hasQ ? `Катализатор, который даёт больше всего: ${catsTip(r.nowCats)}` : null }].concat(hasQ ? q(r.nowCats, 'Как есть, с катализатором') : [])];
    if (r.corrupted) { rows.push([['коррапт', '—', '', 'Коррапт: дивайнить и затачивать нельзя'], none, none]); return table(rows); }
    if (!s) { rows.push([['d', '—', 'нечего роллить', 'd'], none, none]); return table(rows); }
    const within = n => Math.round((1 - Math.pow(1 - s.p, n)) * 100);
    // The target is in qualitied figures (the catalyst column), as divines are judged by them.
    const target = val(r.primary, r.refQ[r.primary] * s.T);
    const one = fmt((s.mean - 1) * 100);
    rows.push(go
      // With a catalyst the target is qualitied (in brackets before quality) and the result is the
      // framed figure beside it; no d~ before quality next to a qualitied target.
      ? [['d', one, '', 'd'], ['d≥', target, hasQ ? `(${val(r.primary, s.T0)})` : '', `${tip.dT}${hasQ ? ' (с катализатором; в скобках — до заточки, пока дивайнишь)' : ''}: ${within(5)}% за 5, ${within(10)}% за 10`],
          hasQ ? none : ['d~', show(s.end), '', 'dE']]
          .concat(hasQ ? q(s.cats, 'Средний итог дивайнов, с катализатором', true) : [])
      : [['d', one, '', 'd'], ['d≥', target, 'уже выше', 'no'], none].concat(hasQ ? q(r.nowCats, 'Как есть, с катализатором', true) : []));
    rows.push(hasQ
      ? [['max', show(s.top0), '', `${tip.max}, до заточки`], none, none, [Q, show(s.best[0]), '', `${tip.max}, с катализатором. ${s.best.map(show).join(' или ')}`]]
      : [['max', show(s.best[0]), '', 'max'], none, none]);
    return table(rows, go && pct(s.endQ[r.primary], r.refQ[r.primary]) >= GOOD ? 'good' : !go ? 'bad' : '');
  }

  function badgeRoll(r) {
    if (compact) return badgeRollCompact(r);
    const d = document.createElement('div');
    d.className = 'divine-ev';
    if (!r.stats.length) { d.textContent = r.belt ? 'Пояс: нет резистов' : 'Кольцо: нет резистов и флатового урона к атакам'; return d; }
    const NAME = { res: 'элем. резисты', chaos: 'хаос резист', flat: 'флат к атакам' };
    const val = (k, v) => k === 'flat' ? v.toFixed(1) : R(v) + '%';
    const show = o => r.stats.map(k => `${NAME[k]} ${val(k, o[k])}`).join(' / ');
    const avg = o => (r.stats.reduce((a, k) => a + o[k] / r.ref[k], 0) / r.stats.length - 1) * 100;
    const FOR = { res: 'для элем. резистов', chaos: 'для хаос резиста', flat: 'для флата' };
    // Which stat a catalyst was picked for, when there are two picks.
    const forTxt = (c, cats) => cats.length < 2 ? '' : ' ' + r.stats.filter(k => cats.every(x => x === c || x.o[k] < c.o[k] || (x.o[k] === c.o[k] && cats.indexOf(x) > cats.indexOf(c)))).map(k => FOR[k]).join(', ');
    const qTxt = (c, cats) => `кв.${RING_QUALITY}% ${esc(c.name)}${forTxt(c, cats)}: <b>${show(c.o)}</b> (${fmt(avg(c.o))})`;
    const qAll = cats => cats.map(c => qTxt(c, cats)).join(' · или ');
    let head = `<b>${show(r.now)}</b>` + (r.addMag ? ` → + мод «Explicit Resistance magnitudes» ${BELT_MAG[2]}%: <b>${show(r.ref)}</b>` : '') +
      (r.nowCats.length ? ` → ${qAll(r.nowCats)}` : '');
    const mag = r.addMag ? `<br>Мод ${BELT_MAG[0]}–${BELT_MAG[1]}% добавлять до дивайнов: дивайн роллит его вместе с резистами` : '';
    if (r.corrupted) { d.innerHTML = head + ' · <b>коррапт</b>: дивайнить и затачивать нельзя'; return d; }
    if (!r.sim) { d.innerHTML = head + ' · дивайну нечего роллить'; return d; }
    head += mag;
    const s = r.sim, p = s.p;
    const within = n => Math.round((1 - Math.pow(1 - p, n)) * 100);
    const go = s.T > 1;
    const tgt = `${NAME[r.primary]} ≥ ${val(r.primary, r.refQ[r.primary] * s.T)}` + (r.nowCats.length ? ` (с кв.${RING_QUALITY}%)` : '');
    d.innerHTML = head + `<br>Дивайн 1×: <b>${fmt((s.mean - 1) * 100)}</b> · ` +
      (go ? `цель: <b>${tgt}</b> (${fmt((s.T - 1) * 100)}) — дошёл, дальше не роллить · ` +
            `шанс за 5 div ${within(5)}%, за 10 div ${within(10)}% · итог ~<b>${show(s.end)}</b> (${fmt(avg(s.end))})`
          : `<b>дивайнить не стоит</b>: уже выше цели`) +
      (s.cats.length ? `<br>После дивайнов с заточкой: ${qAll(s.cats)}` : '') +
      ` · <span style="opacity:.75">потолок ${s.best.map(show).join(' или ')}</span>`;
    if (go && pct(s.endQ[r.primary], r.refQ[r.primary]) >= GOOD) d.classList.add('good');
    else if (!go) d.classList.add('bad');
    return d;
  }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function badgeArmour(r) {
    if (compact) return badgeArmourCompact(r);
    const d = document.createElement('div');
    d.className = 'divine-ev';
    const show = o => r.stats.map(st => `${SHORT[st]} ${R(o[st])}`).join(' / ');
    const avg = (o, ref) => (r.stats.reduce((a, st) => a + o[st] / ref[st], 0) / r.stats.length - 1) * 100;
    const runeTxt = (r.sockets ? `руны ${RUNE_DEF}%×${r.sockets}` : 'руны как есть') + (r.bound ? ' + сокет-баунд' : '');
    const head = `<b>${show(r.now)}</b> → ${runeTxt}, кв.${r.q}%: <b>${show(r.nowR)}</b>` +
      (r.stats.length > 1 ? ` <span style="opacity:.75">(в среднем ${fmt(avg(r.nowR, r.now))})</span>` : ` (${fmt(avg(r.nowR, r.now))})`);
    if (r.corrupted) { d.innerHTML = head + ' · <b>коррапт</b>: можно только заменить руны'; return d; }
    if (!r.sim) { d.innerHTML = head + ` · дивайну нечего роллить · кв.${r.qTop}%: <b>${show(r.nowQ)}</b>`; return d; }
    const s = r.sim;
    const p = s.p;
    const within = n => Math.round((1 - Math.pow(1 - p, n)) * 100);
    const go = s.T > 1;
    const tgt = r.stats.map(st => `${SHORT[st]} ≥ ${R(r.nowR[st] * s.T)}`).join(' и ');
    const many = r.stats.length > 1 ? 'в среднем по защитам ' : '';
    const tgtN = r.stats.map(st => `${SHORT[st]} ≥ ${R(r.asIs[st] * s.TN)}`).join(' и ');
    const asIsTxt = tgtN !== tgt ? `<br>Дивайнишь до рун и заточки: цель для первого числа строки (руны как сейчас, кв.${r.qNow}%): <b>${tgtN}</b>` : '';
    d.innerHTML = head +
      `<br>Дивайн 1×: <b>${fmt((s.mean - 1) * 100)}</b> · ` +
      (go ? `цель: ${many}<b>${fmt((s.T - 1) * 100)}</b> (${r.stats.length > 1 ? 'например ' : ''}${tgt}) — дошёл, дальше не роллить · ` +
            `шанс за 5 div ${within(5)}%, за 10 div ${within(10)}% · итог ~<b>${show(s.end)}</b> (${fmt(avg(s.end, r.nowR))})`
          : `<b>дивайнить не стоит</b>: защита уже выше цели`) +
      (r.qTop > r.q ? (go ? ` · с кв.${r.qTop}%: ~<b>${show(s.endQ)}</b> (${fmt(avg(s.endQ, r.now))} к лоту)`
                          : ` · как есть с кв.${r.qTop}%: <b>${show(r.nowQ)}</b> (${fmt(avg(r.nowQ, r.now))} к лоту)`) : '') +
      ` · <span style="opacity:.75">потолок ${show(s.best)}${r.qTop > r.q ? ` (с кв.${r.qTop}%: ${show(s.bestQ)})` : ''}</span>` +
      (go ? asIsTxt : '');
    if (go && avg(s.end, r.nowR) >= GOOD) d.classList.add('good');
    else if (!go) d.classList.add('bad');
    return d;
  }

  const pct = (a, b) => (a / b - 1) * 100;
  const fmt = v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  const R = Math.round;
  const label = m => (m.tier ? `${m.tier} ${m.name}` : m.text) + (m.type === 'explicit' ? '' : ` (${m.type})`);

  // ---------- compact view (experimental): a small table, the explanations in tooltips ----------
  let compact = true;
  const tip = {
    r: 'Perfect руна в каждый свободный сокет (b: сокет-баунд руна остаётся; as: добавленный аттакспид)',
    q: 'То же с заточкой выше',
    qa: 'Как есть, с заточкой выше',
    d: 'Средний итог одного дивайна',
    dT: 'Цель: дивайнить, пока не дойдёшь. Шанс дойти',
    dTN: 'Цель, если дивайнишь до рун и заточки',
    maxN: 'Потолок с рунами и качеством, как сейчас на предмете',
    dE: 'Средний итог, когда остановился на цели',
    dEQ: 'Итог дивайнов с заточкой выше',
    no: 'Предмет уже выше цели: дивайнить не стоит',
    max: 'Все роллы в топе своих тиров',
    as: 'Аттакспид 12-18%: добавлять до дивайнов или после',
    c: 'Коррапт: можно только заменить руны',
  };
  // rows: each a list of segments [label, value, note, tip]; segments line up in columns.
  function table(rows, cls) {
    const d = document.createElement('div');
    d.className = 'divine-ev dev-c' + (cls ? ' ' + cls : '');
    const t = document.createElement('table');
    for (const segs of rows) {
      const tr = document.createElement('tr');
      // Three cells a segment: the label (its second part smaller), the figure (right-aligned, so
      // figures line up), the note. Segments after the first start with a dividing line.
      segs.forEach((seg, i) => {
        // {note, span, h}: one cell across `span` segments (the runes' details in the empty middle).
        if (!Array.isArray(seg)) {
          const e = tr.appendChild(document.createElement('td'));
          e.className = 'n sep'; e.setAttribute('colspan', seg.span * 3); e.textContent = seg.note;
          if (seg.h) e.title = tip[seg.h] || seg.h;
          return;
        }
        const [k, v, x, h, box] = seg;
        const td = c => { const e = tr.appendChild(document.createElement('td')); e.className = c; if (h) e.title = tip[h] || h; return e; };
        const kc = td(i ? 'k sep' : 'k');
        const [k1, k2] = Array.isArray(k) ? k : [k];
        kc.textContent = k1;
        if (k2) { const sm = document.createElement('small'); sm.textContent = ' ' + k2; kc.append(sm); }
        const b = document.createElement('b');
        b.textContent = v;
        td(box ? 'v box' : 'v').append(b);
        const xc = td('x');
        if (x) xc.textContent = x;
      });
      t.append(tr);
    }
    d.append(t);
    return d;
  }
  // The same rows for a weapon (one figure) and an armour (one figure per defence), three of them:
  // the runes, divining, the ceiling. The listing's own figure is on the site already. The last
  // column is always the 25% quality figure (after divining: the runes' one again when divining is
  // not worth it). Details go in the tooltips.
  function compactRows(r, show) {
    const s = r.sim, hiQ = r.qTop > r.q && !r.corrupted, Q = `→ q${r.qTop}`;
    const none = ['', '', '', null];
    const q = (v, h, box) => hiQ ? [[Q, v, '', h, box]] : [];
    const within = n => Math.round((1 - Math.pow(1 - s.p, n)) * 100);
    // The runes' details go in the first row's empty middle, which keeps the first column narrow.
    const rk = (r.sockets ? `${r.runePct}%×${r.sockets}` : '—') + (r.bound ? ' b' : '') + (r.addAS ? ` as ${ADDED_AS[2]}%` : '') +
      (r.q !== r.qNow ? ` q${r.q}` : '');
    const rTip = tip.r + (r.asWhen ? `. Аттакспид добавлять ${r.asWhen === 'after' ? 'после дивайнов' : 'до дивайнов'}` : '');
    const rows = [[['r', show(r.nowR), '', rTip], { note: rk, span: 2, h: rTip }].concat(q(show(r.nowQ), 'q'))];
    if (r.corrupted) { rows.push([['коррапт', '—', '', 'c'], none, none]); return rows; }
    if (!s) { rows.push([['d', '—', 'нечего роллить', 'd'], none, none].concat(q(show(r.nowQ), 'qa'))); return rows; }
    const dT = `${tip.dT}: ${within(5)}% за 5, ${within(10)}% за 10` + (r.targetN ? `. В скобках: цель, если дивайнишь до рун и заточки` : '');
    rows.push(r.go
      ? [['d', r.one, '', 'd'], ['d≥', r.target, r.targetN ? r.targetN.split('\n').map(l => `(${l})`).join('\n') : '', dT], ['d~', show(s.end), '', 'dE']].concat(q(show(s.endQ), 'dEQ', true))
      : [['d', r.one, '', 'd'], ['d≥', r.target, 'уже выше', 'no'], none].concat(q(show(r.nowQ), 'qa', true)));
    rows.push([['max', show(s.best), '', 'max'], { note: show(s.bestN).split('\n').map((l, i) => (i ? '          ' : 'тек. руны ') + l).join('\n'), span: 2, h: tip.maxN }].concat(q(show(s.bestQ), 'max')));
    return rows;
  }
  function badgeCompact(r) {
    if (r.error) return table([['ошибка', r.error, '']]);
    const s = r.sim, go = s && s.T > r.start;
    const x = Object.assign({}, r, {
      runePct: RUNE_PP, phys: `ф ${R(r.now.phys)} · э ${R(r.now.ele)}`, go,
      one: s ? fmt(pct(s.mean, r.start)) : '', target: s ? String(R(s.T)) : '',
      targetN: s && go && R(s.TN) !== R(s.T) ? String(R(s.TN)) : '' });
    const rows = compactRows(x, o => String(R(o.total !== undefined ? o.total : o)));
    return table(rows, s && !r.corrupted ? (go && pct(s.end, r.nowR.total) >= GOOD ? 'good' : !go ? 'bad' : '') : '');
  }
  function badgeArmourCompact(r) {
    const show = o => r.stats.map(st => `${SHORT[st]} ${R(o[st])}`).join('\n');
    const avg = (o, ref) => fmt((r.stats.reduce((a, st) => a + o[st] / ref[st], 0) / r.stats.length - 1) * 100);
    const s = r.sim, go = s && s.T > 1;
    const x = Object.assign({}, r, { runePct: RUNE_DEF, go, phys: '',
      one: s ? fmt((s.mean - 1) * 100) : '',
      target: s ? r.stats.map(st => `${SHORT[st]} ${R(r.nowR[st] * s.T)}`).join('\n') : '' });
    const tn = s ? r.stats.map(st => `${SHORT[st]} ${R(r.asIs[st] * s.TN)}`).join('\n') : '';
    x.targetN = s && go && tn !== x.target ? tn : '';
    const rows = compactRows(x, show);
    const goodEnd = s && go && (r.stats.reduce((a, st) => a + s.end[st] / r.nowR[st], 0) / r.stats.length - 1) * 100 >= GOOD;
    return table(rows, s && !r.corrupted ? (goodEnd ? 'good' : !go ? 'bad' : '') : '');
  }

  function badge(r) {
    if (compact) return badgeCompact(r);
    const d = document.createElement('div');
    d.className = 'divine-ev';
    if (r.error) { d.textContent = `Divine EV ${VERSION}: ошибка ${r.error}`; return d; }
    const runeTxt = (r.sockets ? `руны ${RUNE_PP}%×${r.sockets}` : 'руны как есть') + (r.bound ? ' + сокет-баунд' : '') + (r.addAS ? ` + аттакспид ${ADDED_AS[2]}%` : '');
    const head = `<b>DPS ${R(r.now.total)}</b> → ${runeTxt}, кв.${r.q}%: <b>${R(r.nowR.total)}</b> ` +
      `<span style="opacity:.75">(физ ${R(r.nowR.phys)} / элем+хаос ${R(r.nowR.ele)})</span>`;
    if (r.corrupted) { d.innerHTML = head + ' · <b>коррапт</b>: можно только заменить руны'; return d; }
    if (!r.sim) {
      d.innerHTML = head + ` · дивайну нечего роллить · кв.${r.qTop}%: <b>${R(r.nowQ.total)}</b>`;
      return d;
    }
    const s = r.sim;
    const one = pct(s.mean, r.start);
    const p = s.p;
    const within = n => Math.round((1 - Math.pow(1 - p, n)) * 100);
    const go = s.T > r.start;
    let asTxt = '';
    if (r.asWhen) {
      const gain = r.simOther ? ` (${fmt(pct(s.end, r.simOther.end))} к итогу против «${r.asWhen === 'after' ? 'до' : 'после'}»)` : '';
      asTxt = `<br>Аттакспид ${ADDED_AS[0]}–${ADDED_AS[1]}%: добавлять <b>${r.asWhen === 'after' ? 'после дивайнов' : 'до дивайнов'}</b>${gain}`;
    }
    const where = r.asWhen === 'after' ? 'без аттакспида' : 'руны, кв.' + r.q + '%';
    const asIsTxt = R(s.TN) !== R(s.T)
      ? `<br>Дивайнишь до рун и заточки: цель для первого числа строки (руны как сейчас, кв.${r.qNow}%${r.asWhen === 'before' ? ', с добавленным аттакспидом' : ''}): DPS ≥ <b>${R(s.TN)}</b>` : '';
    d.innerHTML = head + asTxt +
      `<br>Дивайн 1×: <b>${fmt(one)}</b> · ` +
      (go ? `цель: DPS ≥ <b>${R(s.T)}</b> (${where}) — дошёл, дальше не роллить · ` +
            `шанс за 5 div ${within(5)}%, за 10 div ${within(10)}% · итог ~<b>${R(s.end)}</b> (${fmt(pct(s.end, r.nowR.total))})`
          : `<b>дивайнить не стоит</b>: DPS уже выше цели (${R(s.T)})`) +
      // Not worth divining: the item as it is, at the higher quality (not a divined result).
      (r.qTop > r.q ? (go ? ` · с кв.${r.qTop}%: ~<b>${R(s.endQ)}</b> (${fmt(pct(s.endQ, r.now.total))} к DPS лота)`
                          : ` · как есть с кв.${r.qTop}%: <b>${R(r.nowQ.total)}</b> (${fmt(pct(r.nowQ.total, r.now.total))} к DPS лота)`) : '') +
      ` · <span style="opacity:.75">потолок ${R(s.best)}${r.qTop > r.q ? ` (с кв.${r.qTop}%: ${R(s.bestQ)})` : ''}</span>` +
      (go ? asIsTxt : '');
    if (go && pct(s.end, r.nowR.total) >= GOOD) d.classList.add('good');
    else if (!go) d.classList.add('bad');
    return d;
  }

  // Item kinds switched off in the popup's settings, e.g. "w:bow", "a:body:ev-es", "ring"
  // (a group's key switches off everything under it).
  let off = new Set(), side = false;
  const isOff = key => !!key && [...off].some(k => key === k || key.startsWith(k + ':'));
  const store = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync;
  function repaint() {
    document.querySelectorAll('div.row[data-id] .divine-ev').forEach(b => b.remove());
    scan();
  }

  function paint(row) {
    const id = row.getAttribute('data-id');
    if (!id) return;
    const have = row.querySelector('.divine-ev');
    if (have && have.dataset.for === id) return;
    let r = cache.get(id);
    if (!r) {
      try { r = compute(row) || computeArmour(row) || computeRoll(row); } catch (e) { console.warn(TAG, e); r = { error: String(e && e.message || e) }; }
      if (!r) return;
      cache.set(id, r);
    }
    if (have) have.remove();
    if (isOff(r.key)) return;
    let b;
    try { b = r.armour ? badgeArmour(r) : r.roll ? badgeRoll(r) : badge(r); }
    catch (e) {
      console.warn(TAG, e);
      b = document.createElement('div');
      b.className = 'divine-ev';
      b.textContent = `Divine EV ${VERSION}: ошибка ${e && e.message || e}`;
    }
    b.dataset.for = id;
    // Optionally the compact table goes in the empty space right of the item.
    if (side && b.classList.contains('dev-c')) b.classList.add('dev-side');
    (row.querySelector('.middle') || row).appendChild(b);
  }

  function addStyle() {
    if (document.getElementById('divine-ev-style')) return;
    const s = document.createElement('style');
    s.id = 'divine-ev-style';
    s.textContent = `.divine-ev{margin:4px 0 2px;padding:3px 6px;font:12px/1.4 Verdana,sans-serif;color:#ddd;
      background:rgba(60,60,90,.55);border-left:3px solid #889;border-radius:2px}
      .divine-ev.good{background:rgba(30,90,40,.6);border-left-color:#5c5}
      .divine-ev.bad{background:rgba(90,30,30,.45);border-left-color:#a44}
      .divine-ev.dev-c{display:inline-block;padding:4px 10px;font:17px/1.2 Consolas,monospace}
      .divine-ev.dev-side{position:absolute;left:calc(100% + 12px);top:0;margin:0;z-index:5}
      .middle:has(> .dev-side){position:relative}
      .dev-c table{border-collapse:collapse}
      .dev-c td{padding:0 4px;white-space:pre;vertical-align:baseline;cursor:help}
      .dev-c td.k{opacity:.7;padding-left:0}
      .dev-c tr+tr td{border-top:1px solid rgba(255,255,255,.14)}
      .dev-c td.sep{border-left:1px solid rgba(255,255,255,.18);padding-left:8px}
      .dev-c td.v{text-align:right}
      .dev-c td.x{opacity:.75;padding-right:8px}
      .dev-c td.n{opacity:.75;white-space:pre;max-width:20em}
      .dev-c td.box{outline:1px solid #d9a441;outline-offset:-1px}`;
    (document.head || document.documentElement).appendChild(s);
  }

  // With the table right of the item: the tables stand in one column right of the widest item, and
  // all rows move left together, in the results (the nearest block with room left of the rows) and
  // if that is not enough within the rows, as far as the tables need to end inside that block.
  function fit() {
    const rows = [...document.querySelectorAll('div.row[data-id]')];
    for (const row of rows) if (row.dataset.devShift) {
      row.style.transform = '';
      for (const k of row.children) k.style.transform = '';
      delete row.dataset.devShift;
    }
    document.querySelectorAll('.divine-ev.dev-side').forEach(b => b.style.removeProperty('left'));
    if (!side) return;
    const it = rows.map(row => ({ row, b: row.querySelector('.divine-ev.dev-side') })).filter(x => x.b && x.b.getBoundingClientRect().width > 0);
    if (!it.length) return;
    const r0 = it[0].row.getBoundingClientRect();
    let box = it[0].row.parentElement;
    while (box.parentElement && box !== document.body && box.getBoundingClientRect().left > r0.left - 40) box = box.parentElement;
    if (box.getBoundingClientRect().left > r0.left - 40) box = it[0].row.parentElement; // no room left of the rows: their parent bounds them
    const br = box.getBoundingClientRect();
    let X = -Infinity, W = 0, roomOut = Infinity, roomIn = Infinity;
    for (const x of it) {
      const rr = x.row.getBoundingClientRect();
      x.mid = x.b.parentElement.getBoundingClientRect();
      X = Math.max(X, x.mid.right + 12);
      W = Math.max(W, x.b.getBoundingClientRect().width);
      roomOut = Math.min(roomOut, rr.left - br.left - 8);
      // The leftmost drawn content: in the left column, its pieces narrower than the column itself.
      const lc = x.row.querySelector(':scope > .left');
      let left = Infinity;
      if (lc) {
        const w = lc.getBoundingClientRect().width;
        for (const e of lc.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.width > 0 && r.width < w * .9) left = Math.min(left, r.left); }
      }
      for (const k of x.row.children) if (k !== lc) { const r = k.getBoundingClientRect(); if (r.width > 0) left = Math.min(left, r.left); }
      roomIn = Math.min(roomIn, left < Infinity ? left - rr.left - 8 : 0);
    }
    let need = X + W - br.right + 8;
    const out = Math.round(Math.max(0, Math.min(need, roomOut)));
    need -= out;
    const inn = Math.round(Math.max(0, Math.min(need, roomIn)));
    for (const x of it) {
      x.b.style.left = Math.round(X - x.mid.left) + 'px';
      if (out) x.row.style.transform = `translateX(${-out}px)`;
      if (inn) for (const k of x.row.children) k.style.transform = `translateX(${-inn}px)`;
      if (out || inn) x.row.dataset.devShift = out + inn;
    }
  }
  window.addEventListener('resize', () => { try { fit(); } catch (e) { console.warn(TAG, e); } });

  let queued = false;
  function scan() {
    queued = false;
    addStyle();
    document.querySelectorAll('div.row[data-id]').forEach(row => { try { paint(row); } catch (e) { console.warn(TAG, e); } });
    try { fit(); } catch (e) { console.warn(TAG, e); }
  }
  if (store) {
    const settled = () => { repaint(); if (window.DivineEV && window.DivineEV.onSettings) window.DivineEV.onSettings(); };
    store.get({ off: [], compact: true, side: false }, v => { off = new Set(v.off); compact = v.compact; side = v.side; settled(); });
    chrome.storage.onChanged.addListener(ch => {
      if (ch.off) off = new Set(ch.off.newValue || []);
      if (ch.compact) compact = ch.compact.newValue;
      if (ch.side) side = ch.side.newValue;
      if (ch.off || ch.compact || ch.side) settled();
    });
  }
  // The popup (an item pasted from the game) uses the same reading and badges.
  window.DivineEV = { compute, computeArmour, computeRoll, badge, badgeArmour, badgeRoll, addStyle, VERSION };
  if (/(^|\.)pathofexile2?\.com$/.test(location.hostname))
    new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(scan); } })
      .observe(document.documentElement, { childList: true, subtree: true });

  console.log(TAG, 'loaded', VERSION);
})();
