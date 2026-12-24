(() => {
  'use strict';
  const { compute, computeArmour, computeRoll, badge, badgeArmour, badgeRoll, addStyle, VERSION } = window.DivineEV;
  const area = document.getElementById('item');
  const out = document.getElementById('out');
  document.getElementById('ver').textContent = VERSION;
  addStyle();

  function show(text) {
    out.textContent = '';
    if (!text.trim()) return;
    try {
      const { row, mods, ranged, cls } = window.DivineEVItem.itemFromText(text);
      const r = compute(row) || computeArmour(row) || computeRoll(row);
      if (!r) {
        out.append(Object.assign(document.createElement('div'), { className: 'err',
          textContent: `${cls}: считаю только оружие, броню (тело, шлем, перчатки, ботинки), кольца и пояса` }));
        return;
      }
      out.append(r.armour ? badgeArmour(r) : r.roll ? badgeRoll(r) : badge(r));
      const note = document.createElement('div');
      note.className = 'read';
      note.textContent = 'Прочитано модов: ' + mods.length +
        (ranged ? '' : ' · диапазонов нет: копируй с Ctrl+Alt+C, иначе дивайну нечего роллить');
      out.append(note);
    } catch (e) {
      out.append(Object.assign(document.createElement('div'), { className: 'err', textContent: 'Ошибка: ' + (e && e.message || e) }));
    }
  }

  // The view setting arrives after the first render: draw again with it.
  window.DivineEV.onSettings = () => show(area.value);

  // A paste replaces what is there: the popup may already hold the item it read from the clipboard.
  area.addEventListener('paste', () => { area.value = ''; });
  area.addEventListener('input', () => show(area.value));
  // Opening the popup reads what was last copied, when it is an item.
  navigator.clipboard.readText().then(t => {
    if (/^Item Class:/im.test(t)) { area.value = t; show(t); }
  }).catch(() => {}).finally(() => area.focus());
})();
