// "What to show on the trade site": item kinds as a tree of checkboxes. Unticked leaf keys are
// kept in chrome.storage.sync as "off"; page.js hides those badges.
(() => {
  'use strict';
  const BASES = [['ar', 'AR'], ['ev', 'EV'], ['es', 'ES'], ['ar-ev', 'AR/EV'], ['ar-es', 'AR/ES'], ['ev-es', 'EV/ES']];
  const WEAPONS = ['Two Hand Sword', 'Two Hand Axe', 'Two Hand Mace', 'Quarterstaff', 'Spear', 'Bow', 'Crossbow',
    'Talisman', 'One Hand Sword', 'One Hand Axe', 'One Hand Mace', 'Claw', 'Dagger', 'Flail', 'Trap'];
  const TREE = [
    { key: 'w', label: 'Weapons', kids: WEAPONS.map(w => ({ key: 'w:' + w.toLowerCase(), label: w })) },
    { key: 'a', label: 'Armour', kids: [['body', 'Body Armours'], ['helmet', 'Helmets'], ['gloves', 'Gloves'], ['boots', 'Boots']]
      .map(([k, l]) => ({ key: 'a:' + k, label: l, kids: BASES.map(([b, bl]) => ({ key: `a:${k}:${b}`, label: bl })) })) },
    { key: 'ring', label: 'Rings' },
    { key: 'belt', label: 'Belts' },
  ];
  const leaves = n => n.kids ? n.kids.flatMap(leaves) : [n.key];
  let off = new Set();
  const boxes = []; // [input, node]

  function update() {
    for (const [box, n] of boxes) {
      const l = leaves(n), k = l.filter(x => !off.has(x)).length;
      box.checked = k === l.length;
      box.indeterminate = k > 0 && k < l.length;
    }
  }
  function build(n, parent, top) {
    const wrap = document.createElement('div');
    wrap.className = top ? 'grp' : 'slot';
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => {
      for (const x of leaves(n)) box.checked ? off.delete(x) : off.add(x);
      update();
      chrome.storage.sync.set({ off: [...off] });
    });
    boxes.push([box, n]);
    label.append(box, ' ' + n.label);
    wrap.append(label);
    if (n.kids) {
      const kids = document.createElement('div');
      kids.className = top ? 'sub' : 'bases';
      // Bases sit in one row of small checkboxes under their slot.
      for (const c of n.kids) {
        if (c.kids) build(c, kids, false);
        else {
          const l = document.createElement('label'), b = document.createElement('input');
          b.type = 'checkbox';
          b.addEventListener('change', () => {
            b.checked ? off.delete(c.key) : off.add(c.key);
            update();
            chrome.storage.sync.set({ off: [...off] });
          });
          boxes.push([b, c]);
          l.append(b, n.key.startsWith('a:') ? c.label : ' ' + c.label);
          kids.append(l);
        }
      }
      wrap.append(kids);
    }
    parent.append(wrap);
  }

  const tree = document.getElementById('tree');
  // No storage: the extension was updated on disk but not reloaded, so the new permission is not on yet.
  if (!(chrome.storage && chrome.storage.sync)) {
    tree.textContent = 'Настройкам нужен перезапуск расширения: нажми ↻ у Divine EV на странице расширений.';
    return;
  }
  TREE.forEach(n => build(n, tree, true));
  // The compact table (experimental) or the long text.
  const cb = document.getElementById('compact');
  chrome.storage.sync.get({ compact: true }, v => { cb.checked = v.compact; });
  cb.addEventListener('change', () => chrome.storage.sync.set({ compact: cb.checked }));
  // The compact table right of the item on the trade site, in the empty space.
  const sd = document.getElementById('side');
  chrome.storage.sync.get({ side: false }, v => { sd.checked = v.side; });
  sd.addEventListener('change', () => chrome.storage.sync.set({ side: sd.checked }));
  chrome.storage.sync.get({ off: [] }, v => { off = new Set(v.off); update(); });
})();
