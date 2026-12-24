# PoE2 Trade: Divine EV

A Chromium extension (Chrome, Vivaldi, Edge) for the Path of Exile 2 trade site
(`pathofexile2.com/trade`). Under every weapon listing it shows what Divine Orbs can do
to the weapon's total DPS (physical + elemental + chaos), under every body armour, helmet, pair of
gloves or boots what they can do to its armour, evasion and energy shield, and under every
ring what they can do to its resistances and flat damage to attacks, so you can spot badly rolled items
worth buying and divining.

The text it adds to the page is in Russian.

## What it shows

### Compact table (experimental, on by default)

The popup's **компактная таблица** checkbox switches between this table and the long text below.
Hover over a row for what it means.

```
r      805 │ 20%×1 as 15%          │ → q25  831
d    -1.2% │ d≥ 821   │ d~ 833     │ → q25 [860]
max    879 │ тек. руны 879         │ → q25  908
```

Three rows: the runes, divining, the ceiling. The listing's own DPS is on the site already.
Hover a figure for more.

- **r** (details beside it): a Perfect rune in each of the N free sockets, `20%×N` (`b`: a socket-bound rune stays; `as 15%`:
  the attack speed mod the user adds; its tooltip says whether to add it before divining or after).
- **d**: one divine on average. **d≥**: the target, and in brackets the target for the item as it is
  (divining before runes and quality; its tooltip: the chance to reach the target within 5 and 10 divines), or `уже выше` when
  divining is not worth it. **d~**: the average result when stopping at the target.
- **max**: every rerolled value at the top of its tier. Grey in the middle (weapons and armour): the same ceiling with the runes and quality the item has now.

A popup option, "таблица справа от предмета", puts the compact table in the empty space right of the item instead of under it; the tables stand in one column right of the widest item, and all rows move left together (in the results and, if that is not enough, within the rows) as far as the tables need to fit in the results panel.
- **→ q25**, always the last column: with runes; after divining (the runes' figure again when
  divining is not worth it); the ceiling. The one after divining is framed.

Armour shows the same rows with one figure per defence. Rings show their resistances (and flat damage)
the same way, the best catalyst named in the first row and `→ q20` with it as the last column;
belts count the magnitudes mod added (`+ magnitudes 25%`) and have no catalyst column.

Rings get one catalyst, picked for the resistances: the most elemental resistance first, then chaos
resistance, then flat damage (a ring without resistances). It is picked together with Flux orbs (Chilling, Crackling, Blazing). A flux turns an
explicit fire, cold or lightning resistance mod into one of an element the item lacks (implicit and
fractured mods stay), so a resistance can be moved to the element the catalyst raises: an implicit fire
resistance, all resistances and a cold one become fire with Xoph's, say. The extension tries every layout
fluxes can reach and names the flux beside the catalyst: `Xoph's (огонь) + флакс холод→огонь`. The mod a
flux turns is random, so it can take more than one.

The fluxes go first and the divines reroll the fluxed ring (a divine keeps each mod's element), then
the catalyst: the flux layout and catalyst picked for the ring now hold for every divine outcome, and
divines are judged by the qualitied figures of one stat, the one the catalyst is picked for (elemental
resistance, else chaos resistance, else flat damage): `d≥` is that stat alone. In brackets after it, the
same target before quality, as read while divining. The result is the framed figure in
the catalyst column; rings with a catalyst show no `d~`. So the ring's target (`d≥`) is in qualitied figures, like the
catalyst column, while `d~` is the result before the catalyst.

### Long text

```
DPS 918 → руны 20%×2, кв.20%: 918 (физ 758 / элем+хаос 160)
Дивайн 1×: +2.4% · цель: DPS ≥ 966 (руны, кв.20%) — дошёл, дальше не роллить ·
шанс за 5 div 54%, за 10 div 79% · итог ~977 (+6.4%) · с кв.25%: ~1010 (+10.1% к DPS лота) ·
потолок 1028
```

- **DPS**: the listing's DPS at 20% quality, the same figure as the site's DPS or "DPS at
  max Quality".
- **руны 20%×N**: the listing's DPS with a Perfect rune (+20% increased Physical Damage)
  in every rune socket. A two-handed weapon or a body armour can be given 2 rune sockets, a
  one-handed weapon (a spear, for one) 1; more count only when the item already has them. A socket-bound rune keeps its socket: one that grants a skill or a
  trigger, Aldur's conversion runes ("Forged by the Passion of Aldur"), the Warp runes (can roll
  Chronomancy and other modifiers, an extra crafted modifier, an extra suffix), and any rune line
  without a figure. Bejewelled weapons keep their sockets as they are.
- **Дивайн 1×**: the average DPS change from one Divine Orb.
- **цель**: the DPS that one divine in 7 reaches on average. Once a divine reaches it, stop. With few possible outcomes (say, only a narrow mod rolls) more divines reach it: the chances shown are counted, not fixed.
- **Дивайнишь до рун и заточки**: the same target for the item as it is now (its runes as they are, the quality of the first figure), for divining before adding runes. Shown when it differs.
  The line also gives the chance to reach it within 5 and within 10 divines.
- **итог**: the average DPS you end with when you stop at the target.
- **с кв.25%**: the same, with the quality raised to 25%. When divining is not worth it, the
  line says **как есть с кв.25%** instead: the item as it is, with its quality raised to 25%.
  A base with "+N% to Maximum Quality" counts 20+N% as its usual quality and 25+N% here.
- **потолок**: every rerolled value at the top of its tier.

Talismans, bows and spears without an attack speed mod: the user adds one (12–18%). The extension compares
adding it before divining (every divine rerolls it with the other mods) and after (it rolls
once at the end), and shows which ends with more DPS on average:
`Аттакспид 12–18%: добавлять до дивайнов (+1.2% к итогу против «после»)`. With "after",
the target is the DPS before the attack speed is added. When all three suffixes are fractured there is no room for it, and none is added.

Body armours, helmets, gloves and boots (not shields) get the same line for their defences:

```
EV 1389 / ES 429 → руны 20%×2, кв.20%: EV 1410 / ES 436 (в среднем +1.5%)
Дивайн 1×: +0.1% · цель: в среднем по защитам +2.2% (например EV ≥ 1441 и ES ≥ 445) — ...
```

A Perfect rune there is +20% increased Armour, Evasion and Energy Shield. With two defences
the target is their average change, each relative to its own value. Quality is taken to
multiply defences on its own, as it does weapon damage.

Corrupted items (Twice Corrupted too) cannot be divined, qualitied or given new sockets: for them the extension
only swaps the runes in the sockets they already have.

Green: the average result is at least 5% above the DPS with Perfect runes. Red: the weapon
is already at or above the target.

## Armour and rings

Body armours, helmets, gloves and boots of any base (armour, evasion, energy shield and hybrids)
get the same figures for their defences. Body armours can be given 2 rune sockets; helmets,
gloves and boots 1. Rings count only their resistances, summed over elements (all elemental resistances adds to
fire, cold and lightning), chaos resistance apart, and flat damage added to attacks; implicit mods do not reroll. Rings
also show the result of 20% catalyst quality: the best catalyst for resistances and the best for
flat damage (Xoph's raises fire resistance, all elemental resistances, fire and cold resistances
and fire damage to attacks, and so on). Quality already on the ring is taken off the shown values
first.

Belts count their resistances. A belt without "#% increased Explicit Resistance Modifier
magnitudes" is counted with it added (a 20-30% desecrated mod, 25% shown, rerolled by every divine);
it raises every explicit resistance mod, chaos included, and not implicits.

## Items from the game

Click the extension's toolbar icon to check an item you own. In the game, hover the item and
press Ctrl+Alt+C (the advanced copy, which carries the tier ranges a divine rolls in), then open
the popup: it reads the clipboard by itself, or paste with Ctrl+V. The popup shows the same
figures as the trade listings.

## Choosing what to show

The popup's "Что показывать на трейде" section is a tree of checkboxes: weapons by class, armour
by slot (body, helmet, gloves, boots) and within each slot by base (AR, EV, ES, AR/EV, AR/ES,
EV/ES), rings and belts. Unticked kinds get no line on the trade site; the page updates at once.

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

## Update

Run `update.bat` in the extension's folder. It downloads the latest version from GitHub over the
files there (in a git clone it runs `git pull` instead). The extension checks its folder once a
minute and reloads itself when the version there changed; then reload the trade page.
