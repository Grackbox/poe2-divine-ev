# PoE2 Trade: Divine EV

A Chromium extension (Chrome, Vivaldi, Edge) for the Path of Exile 2 trade site
(`pathofexile2.com/trade`). Under every weapon listing it shows what Divine Orbs can do
to the weapon's total DPS (physical + elemental + chaos), so you can spot badly rolled
weapons worth buying and divining.

The text it adds to the page is in Russian.

## What it shows

```
DPS 918 → руны 20%×2, кв.20%: 918 (физ 758 / элем 160)
Дивайн 1×: +2.5% · цель: DPS ≥ 967 (+5.3%, руны, кв.20%) — дошёл, дальше не роллить ·
шанс за 5 div 54%, за 10 div 79% · с кв.25%: ≥ 1000 (+9.0% к DPS лота) · потолок 1028
```

- **DPS**: the listing's DPS at 20% quality, the same figure as the site's DPS or "DPS at
  max Quality".
- **руны 20%×N**: the listing's DPS with a Perfect rune (+20% increased Physical Damage)
  in every rune socket. Every weapon can be given 2 rune sockets; a third counts only when
  the weapon already has it. A socket-bound rune (one that grants a skill, a trigger or an
  extra crafted modifier) keeps its socket. Bejewelled weapons keep their sockets as they are.
- **+ аттакспид 15%**: a talisman without an attack speed mod is counted with one added
  at 15%, the middle of 12–18%. It is a fixed bonus: divines do not reroll it.
- **Дивайн 1×**: the average DPS change from one Divine Orb.
- **цель**: the DPS that one divine in 7 reaches on average. Once a divine reaches it, stop.
  The line also gives the chance to reach it within 5 and within 10 divines.
- **с кв.25%**: the same target with the quality raised to 25%.
- **потолок**: every rerolled value at the top of its tier.

Green: the target is at least 5% above the DPS with Perfect runes. Red: the weapon is
already at or above the target.

## How it works

The trade site prints each mod with its tier and tier range (for example `P4 [110—134]`).
The extension reads these from the page, works the weapon's base damage and attack speed
back from the listed figures, and simulates 4000 divines: every mod with a range is
rerolled except fractured ones; runes stay. It does not send any request of its own.

Modelled stats: `% increased Physical Damage`, `Adds # to # Physical/Fire/Cold/Lightning/Chaos
Damage` and `% increased Attack Speed`. Quality multiplies physical damage on its own.
Critical strikes are not modelled.

## Install

1. Download this repository (Code → Download ZIP) and unpack it.
2. Open `chrome://extensions` (`vivaldi://extensions` in Vivaldi) and turn on Developer mode.
3. Click "Load unpacked" and pick the unpacked folder.
4. Reload the trade page.
