// PoE2 Trade: Divine EV.
// Reads each listing as the trade site renders it (mod lines carry their stat id, value and tier
// range, e.g. "P4 [110—134]") and shows what Divine Orbs are expected to do to the weapon's total
// DPS (physical + elemental + chaos): one divine, and up to five stopping at the best moment.
// The projection assumes every rune socket holds a Perfect rune (+20% increased Physical Damage),
// and shows the result once more with the quality raised to 25%.
(() => {
  'use strict';
  const TAG = '[divine-ev]';
  const VERSION = '2.12';
  const SAMPLES = 4000;
  const GOOD = 5;            // highlight when the target is at least this % above the current DPS
  const RUNE_PP = 20;        // Perfect Iron Rune: 20% increased Physical Damage per socket
  const TOP_QUALITY = 25;
  const ADDED_AS = [12, 18, 15]; // talisman without attack speed: range of the mod to add, and its middle
  // A Divine Orb rerolls every mod with a range except fractured ones (checked in game).
  // Runes show no range, so they stay fixed anyway.
  const FIXED = new Set(['fractured', 'rune']);

  const cache = new Map(); // data-id -> result
  // The target is the DPS that one roll in TARGET_TRIES reaches: about 7 divines on average.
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
  function readMods(row) {
    const out = [];
    row.querySelectorAll('.item-popup .item-mod').forEach(m => {
      const type = ([...m.classList].find(c => c.startsWith('item-mod--')) || '').slice(10);
      if (!type || type === 'pseudo') return;
      const textEl = m.querySelector('span.s.lc');
      if (!textEl) return;
      const text = textEl.textContent.replace(/\s+/g, ' ').trim();
      const kind = classify(text);
      if (!kind) return;
      const vals = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      const l = m.querySelector('span.lc.l');
      let ranges = [], tier = '';
      if (l) {
        tier = (l.firstChild && l.firstChild.nodeType === 3 ? l.firstChild.textContent : '').trim();
        const d = (l.querySelector('.d') || l).textContent;
        const re = /(\d+(?:\.\d+)?)(?:\s*[—–-]\s*(\d+(?:\.\d+)?))?/g;
        let x;
        while ((x = re.exec(d))) ranges.push([+x[1], x[2] !== undefined ? +x[2] : +x[1]]);
      }
      const name = (m.querySelector('span.lc.r .d') || {}).textContent || '';
      out.push({ kind, type, vals, ranges, tier, text, name: name.replace(/\s*\(.*$/, '') });
    });
    return out;
  }

  const rint = (a, b) => (Number.isInteger(a) && Number.isInteger(b))
    ? a + Math.floor(Math.random() * (b - a + 1)) : a + Math.random() * (b - a);

  const zero = () => ({ pp: 0, fmin: 0, fmax: 0, emin: 0, emax: 0, as: 0 });
  function add(t, kind, v) {
    if (kind === 'pp') t.pp += v[0];
    else if (kind === 'as') t.as += v[0];
    else if (kind === 'flat') { t.fmin += v[0]; t.fmax += v[1] ?? v[0]; }
    else { t.emin += v[0]; t.emax += v[1] ?? v[0]; }
  }
  const plus = (a, b) => { const t = zero(); for (const k in t) t[k] = a[k] + b[k]; return t; };

  // K[n-1]: expected DPS of a fresh roll when n divines remain, stopping optimally afterwards.
  function stopping(xs) {
    const K = [];
    let k = 0;
    for (const x of xs) k += x;
    k /= xs.length; K.push(k);
    for (let n = 2; n <= 5; n++) {
      let s = 0;
      for (const x of xs) s += Math.max(x, k);
      k = s / xs.length; K.push(k);
    }
    return K;
  }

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
    const bound = [...row.querySelectorAll('.item-popup .item-mod--rune')]
      .some(m => /^(Grants Skill|Trigger|Can have \d+ additional Crafted Modifier)/i.test(m.textContent.replace(/\s+/g, ' ').trim())) ? 1 : 0;
    // Any weapon can be given 2 rune sockets; a third only comes with the item.
    const sockets = bejewelled ? 0 : Math.max(2, row.querySelectorAll('.sockets .socket--rune').length) - bound;
    const mods = readMods(row);

    const fixed = zero(), runes = zero(), cur = zero();
    const roll = [];
    for (const m of mods) {
      const re = !FIXED.has(m.type) && m.ranges.length >= (m.kind === 'flat' || m.kind === 'ele' ? 2 : 1);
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
    const withRunes = sockets ? plus(fixed, perfect) : have; // no sockets: keep what is there
    const qR = Math.max(q, 20);

    // As listed, brought to 20% quality: matches the site's DPS (or its "DPS at max Quality").
    const now = dps(cur, have, Math.max(q, 20));
    // A talisman without an attack speed mod is assumed to get one rolling 12-18% (the user's rule).
    const talisman = /Talisman/i.test((row.querySelector('.item-popup .item-property') || {}).textContent || '');
    const addAS = talisman && !mods.some(m => m.kind === 'as' && m.type !== 'rune');
    let curP = cur;
    if (addAS) {
      roll.push({ kind: 'as', type: 'explicit', vals: [ADDED_AS[2]], ranges: [[ADDED_AS[0], ADDED_AS[1]]], tier: '', name: '', text: 'added attack speed' });
      curP = plus(cur, Object.assign(zero(), { as: ADDED_AS[2] }));
    }
    const nowR = dps(curP, withRunes, qR);    // same rolls, perfect runes (and the added attack speed)
    const nowQ = dps(curP, withRunes, TOP_QUALITY);

    let K = null, KQ = null, best = null, bestQ = null;
    if (roll.length) {
      const xs = new Float64Array(SAMPLES), xq = new Float64Array(SAMPLES);
      for (let s = 0; s < SAMPLES; s++) {
        const t = zero();
        for (const m of roll) add(t, m.kind, m.ranges.map(([a, b]) => rint(a, b)));
        xs[s] = dps(t, withRunes, qR).total;
        xq[s] = dps(t, withRunes, TOP_QUALITY).total;
      }
      K = stopping(xs); KQ = stopping(xq); var XS = xs, XQ = xq;
      const t = zero();
      for (const m of roll) add(t, m.kind, m.ranges.map(r => r[1]));
      best = dps(t, withRunes, qR).total;
      bestQ = dps(t, withRunes, TOP_QUALITY).total;
    }
    return { now, nowR, nowQ, K, KQ, best, bestQ, sockets, bound, addAS, mods, roll, q: qR, xs: roll.length ? XS : null, xq: roll.length ? XQ : null };
  }

  const pct = (a, b) => (a / b - 1) * 100;
  const fmt = v => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  const R = Math.round;
  const label = m => (m.tier ? `${m.tier} ${m.name}` : m.text) + (m.type === 'explicit' ? '' : ` (${m.type})`);

  function badge(r) {
    const d = document.createElement('div');
    d.className = 'divine-ev';
    if (r.error) { d.textContent = `Divine EV ${VERSION}: ошибка ${r.error}`; return d; }
    const runeTxt = (r.sockets ? `руны ${RUNE_PP}%×${r.sockets}` : 'руны как есть') + (r.bound ? ' + сокет-баунд' : '') + (r.addAS ? ` + аттакспид ${ADDED_AS[0]}–${ADDED_AS[1]}%` : '');
    const head = `<b>DPS ${R(r.now.total)}</b> → ${runeTxt}, кв.${r.q}%: <b>${R(r.nowR.total)}</b> ` +
      `<span style="opacity:.75">(физ ${R(r.nowR.phys)} / элем ${R(r.nowR.ele)})</span>`;
    if (!r.K) {
      d.innerHTML = head + ` · дивайну нечего роллить · кв.${TOP_QUALITY}%: <b>${R(r.nowQ.total)}</b>`;
      return d;
    }
    const one = pct(r.K[0], r.nowR.total);
    // Target: the DPS one roll in TARGET_TRIES reaches, i.e. ~7 divines on average to hit it.
    const T = quantile(r.xs, 1 - 1 / TARGET_TRIES);
    const TQ = quantile(r.xq, 1 - 1 / TARGET_TRIES);
    const p = 1 / TARGET_TRIES;
    const within = n => Math.round((1 - Math.pow(1 - p, n)) * 100);
    const go = T > r.nowR.total;
    d.innerHTML = head +
      `<br>Дивайн 1×: <b>${fmt(one)}</b> · ` +
      (go ? `цель: DPS ≥ <b>${R(T)}</b> (${fmt(pct(T, r.nowR.total))}, руны, кв.${r.q}%) — дошёл, дальше не роллить · ` +
            `шанс за 5 div ${within(5)}%, за 10 div ${within(10)}%`
          : `<b>дивайнить не стоит</b>: DPS уже выше цели (${R(T)})`) +
      ` · с кв.${TOP_QUALITY}%: ≥ <b>${R(TQ)}</b> (${fmt(pct(TQ, r.now.total))} к DPS лота)` +
      ` · <span style="opacity:.75">потолок ${R(r.best)}</span>`;
    if (go && pct(T, r.nowR.total) >= GOOD) d.classList.add('good');
    else if (!go) d.classList.add('bad');
    return d;
  }

  function paint(row) {
    const id = row.getAttribute('data-id');
    if (!id) return;
    const have = row.querySelector('.divine-ev');
    if (have && have.dataset.for === id) return;
    let r = cache.get(id);
    if (!r) {
      try { r = compute(row); } catch (e) { console.warn(TAG, e); r = { error: String(e && e.message || e) }; }
      if (!r) return;
      cache.set(id, r);
    }
    if (have) have.remove();
    const b = badge(r);
    b.dataset.for = id;
    (row.querySelector('.middle') || row).appendChild(b);
  }

  function addStyle() {
    if (document.getElementById('divine-ev-style')) return;
    const s = document.createElement('style');
    s.id = 'divine-ev-style';
    s.textContent = `.divine-ev{margin:4px 0 2px;padding:3px 6px;font:12px/1.4 Verdana,sans-serif;color:#ddd;
      background:rgba(60,60,90,.55);border-left:3px solid #889;border-radius:2px}
      .divine-ev.good{background:rgba(30,90,40,.6);border-left-color:#5c5}
      .divine-ev.bad{background:rgba(90,30,30,.45);border-left-color:#a44}`;
    (document.head || document.documentElement).appendChild(s);
  }

  let queued = false;
  const scan = () => {
    queued = false;
    addStyle();
    document.querySelectorAll('div.row[data-id]').forEach(paint);
  };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(scan); } })
    .observe(document.documentElement, { childList: true, subtree: true });

  console.log(TAG, 'loaded', VERSION);
})();
