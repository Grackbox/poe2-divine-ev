// Turns an item copied in game into the markup the trade site renders for a listing, so page.js
// reads it the same way. The ranges a divine rolls in come only with Ctrl+Alt+C (advanced copy):
//   { Prefix Modifier "Tempered" (Tier: 5) — Damage, Physical }
//   Adds 10(9-11) to 18(16-19) Physical Damage
(() => {
  'use strict';
  const NOTE = /\s*\((implicit|rune|fractured|desecrated|crafted|enchant|augmented|unscalable value)\)\s*$/i;
  const MOD_TYPES = new Set(['implicit', 'rune', 'fractured', 'desecrated', 'crafted', 'enchant']);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function prop(field, label, value) {
    const d = el('div', 'item-property');
    if (field) d.dataset.field = field;
    d.append(el('span', null, label + ': '), el('span', null, value));
    return d;
  }

  // "Adds 10(9-11) to 18(16-19) Physical Damage" -> text without the ranges, and the ranges.
  function readLine(line) {
    const ranges = [];
    const text = line.replace(/([+-]?\d+(?:\.\d+)?)\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g,
      (_, v, a, b) => { ranges.push([+a, +b]); return v; });
    // Numbers with no range are fixed: they roll to themselves.
    if (!ranges.length) (text.match(/\d+(?:\.\d+)?/g) || []).forEach(v => ranges.push([+v, +v]));
    return { text, ranges };
  }

  function itemFromText(raw) {
    // Several items pasted one after another: the last one counts.
    const starts = [...raw.matchAll(/^Item Class:/gm)];
    const lines = raw.slice(starts.length ? starts[starts.length - 1].index : 0)
      .replace(/\r/g, '')
      // Thousands are spaced in the game's text ("507-1 064"); some fonts use a narrow or no-break space.
      .replace(/(\d)[   ,](?=\d{3}(?!\d))/g, '$1')
      .split('\n').map(s => s.trim());
    const cls = (lines.find(l => /^Item Class:/i.test(l)) || '').replace(/^Item Class:\s*/i, '');
    if (!cls) throw new Error('это не предмет: нет строки «Item Class»');

    const row = el('div', 'row');
    row.dataset.id = 'pasted';
    const popup = el('div', 'item-popup');
    const middle = el('div', 'middle');
    middle.append(popup);
    row.append(middle);
    // "Two Hand Swords", "Body Armours" -> the singular the trade site shows.
    popup.append(el('div', 'item-property', cls.replace(/staves$/i, 'staff').replace(/s$/i, '')));

    const ele = [], chaos = [];
    let header = null, ranged = 0, sockets = 0;
    const mods = [];
    for (let line of lines) {
      let m;
      if (!line || /^-+$/.test(line)) { header = null; continue; }
      if ((m = line.match(/^\{\s*(.*?)\s*\}$/))) { header = m[1]; continue; }
      if (/^(Twice )?Corrupted$/i.test(line)) { popup.append(el('div', null, line)); continue; }
      if (!header) {
        // "Quality: +20%", or on rings and amulets "Quality (Fire Modifiers): +12%".
        if ((m = line.match(/^(Quality(?: \([\w ]+\))?): \+?(\d+)%/i))) { popup.append(prop('quality', m[1], `+${m[2]}%`)); continue; }
        if ((m = line.match(/^Physical Damage: (\d+)-(\d+)/i))) { popup.append(prop('pdamage', 'Physical Damage', `${m[1]}-${m[2]}`)); continue; }
        if ((m = line.match(/^(?:Fire|Cold|Lightning|Elemental) Damage: (.+)/i))) { ele.push(...m[1].match(/\d+-\d+/g) || []); continue; }
        if ((m = line.match(/^Chaos Damage: (.+)/i))) { chaos.push(...m[1].match(/\d+-\d+/g) || []); continue; }
        if ((m = line.match(/^Attacks per Second: ([\d.]+)/i))) { popup.append(prop('aps', 'Attacks per Second', m[1])); continue; }
        if ((m = line.match(/^(Armour|Evasion Rating|Energy Shield): (\d+)/i))) { popup.append(el('div', 'item-property', `${m[1]}: ${m[2]}`)); continue; }
        if ((m = line.match(/^Sockets: (.*)/i))) { sockets = (m[1].match(/S/g) || []).length; continue; }
      }
      // A mod line: under a "{ ... Modifier ... }" header, or marked "(implicit)", "(rune)" and so on.
      // A remark after a dash goes: "20(20-30)% increased ... magnitudes — Unscalable Value".
      line = line.replace(/\s+[—–]\s+.*$/, '');
      const note = (line.match(NOTE) || [])[1];
      const noteType = note && note.toLowerCase();
      if (!header && !MOD_TYPES.has(noteType) && !/^Bejewell?ed\b/i.test(line)) continue;
      const { text, ranges } = readLine(line.replace(NOTE, ''));
      let type = MOD_TYPES.has(noteType) ? noteType : 'explicit';
      if (type === 'explicit' && header) {
        if (/fractured/i.test(header)) type = 'fractured';
        else if (/desecrated/i.test(header)) type = 'desecrated';
        else if (/implicit/i.test(header)) type = 'implicit';
        else if (/crafted/i.test(header)) type = 'crafted';
      }
      if (/\(\d/.test(line)) ranged++;
      mods.push({ text, ranges, type, header });
    }
    if (ele.length) popup.append(prop('edamage', 'Elemental Damage', ele.join(', ')));
    if (chaos.length) popup.append(prop('cdamage', 'Chaos Damage', chaos.join(', ')));

    for (const m of mods) {
      const d = el('div', `item-mod item-mod--${m.type}`);
      const h = m.header || '';
      const suffix = /suffix/i.test(h);
      const tierN = (h.match(/\((?:Tier|Rank): (\d+)\)/i) || [])[1];
      const name = (h.match(/"([^"]+)"/) || [])[1] || '';
      if (h && !/implicit/i.test(h)) {
        const l = el('span', 'lc l ' + (suffix ? 'su' : 'pr'), (suffix ? 'S' : 'P') + (tierN || ''));
        l.append(el('span', 'd', '[' + m.ranges.map(([a, b]) => a === b ? a : `${a}—${b}`).join(' to ') + ']'));
        d.append(l);
        const r = el('span', 'lc r');
        r.append(el('span', 'd', name));
        d.append(r);
      }
      // "{ ... — 20% Increased }": the copy shows the mod before that increase (quality,
      // magnitudes), while the game and the trade site show it after.
      if (/\d+% Increased/i.test(h)) d.dataset.raw = '1';
      d.append(el('span', 's lc', m.text));
      popup.append(d);
    }
    const so = el('div', 'sockets');
    for (let i = 0; i < sockets; i++) so.append(el('div', 'socket socket--rune'));
    row.append(so);
    return { row, mods, ranged, cls };
  }

  window.DivineEVItem = { itemFromText };
})();
