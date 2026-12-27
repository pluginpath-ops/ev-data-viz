# Cost to Drive — the plan

A new top-level tab that answers one question for a reader's own week of
driving: what would an EV cost me, and how much time would it take, against the
gas car I drive now? It started from a friend's "my work drives are often 220 mi
a day, and Michigan winters hurt range; EV is rough for me" (2026-11-07).

This file is written for the agents who build it. Every decision below is the
owner's and was settled over the mockup rounds; do not re-ask them. The
mockups are a Design canvas (private, owner's account):
https://claude.ai/artifact/4ay3LFps47wPt4e5fXaurw — boards Your Driving,
Cost & Time, Weekly Charging Plan, Charging Speeds, the shared header and the
sidebar. Its numbers come from a toy sim with made-up vehicles; the layout and
wording are what carry over.

## What the reader sets

One state, shared by every sub-tab and kept when switching between them.

| Group | Settings (default) |
|---|---|
| Home charging | charger level: 120 V · 12 A, 240 V · 16 / 24 / 32 / **48** / 80 A (no 40 or 64 A — dropped for simplicity); plugged in on driving days from **10 pm** until **7 am**, and on days off (a day marked Off) in a window of their own, **10 pm** to **7 am** by default; charge to **80**%; 100% the night before a long day (**on**) |
| Electricity rates (2026-11-17) | home: **One price** at **$0.17**/kWh (free to $1), or **Time of use** — a rate plan from `RATE_PLANS` (constants/ratePlans.js: eleven utilities' plans, each with its tiers' own names, summer and winter prices, weekday and weekend hours, an as-of date and a source) or the reader's own (24 hours, each Peak / Off-peak / Super off-peak, three prices, weekends off-peak **on**); fast price **$0.42**/kWh (free to $1.50) |
| Your week | seven days, each **Daily**, **Long day** or **Off** (default L D L D L D Off); a **planned fast charge** on any days (default Sunday); Daily: **45** mi, highway at **70** mph, city share **40**%; Long day: **220** mi, **70** mph, **15**% |
| Fast charging | detour to a charger **10** min (0–30, as miles at 40 mph, energy too); stop to charge by **25**% (10–50); charge no higher than **70**%; keep battery above **10**%; time to start and pay **5** min; fast price **$0.42**/kWh (free to $1.50) |
| Season | shown: summer / **winter**; summer **75**°F, winter **15**°F; winter lasts **4** months; elevation **800** ft |
| Your gas car | city **18** mpg, highway **24** mpg, **$4.00**/gal (one click picks an F-150, Civic, RAV4, X3 or Pilot and fills in its EPA mpg and tank; editing mpg or tank makes it the reader's own car, named in the Custom field — "Custom" while blank; the charts call the gas car by that name), tank **26** gal, fill up at **15**% left, each fill-up **5** min (about 1 to start the pump, 2–3 to fill, ½–2 to pay; the station on the way). Its mpg drops in the cold: 15% city and 7% highway at 20°F, a straight line to none at 75°F (`GAS_COLD_LOSS`; fueleconomy.gov's cold-weather figures) |
| Efficiency from | **Tested + EPA** / EPA only |

Prices default to `vehicleTable.DEFAULT_ASSUMPTIONS` (0.17 / 0.42) so the two
places agree until a reader moves one.

## The model (pure, `src/utils/costToDrive.js`)

Per vehicle, three inputs are resolved, then a week is simulated.

**Efficiency.** Highway miles are priced from EVBench's range tests: the
composite (`compositeRange`) corrected to the day's highway speed, the season's
temperature and the elevation, accessory load on auto. City miles are priced
from the EPA **city** figure (label city range ÷ usable kWh) with the same
temperature, elevation and accessory correction at the UDDS average speed, speed
itself left alone. (Until 2026-11-16 they used the highway figure, on the worry
that the city cycle flatters regen; the owner reversed that — the city cycle is
a fair stand-in for what people call city miles.) "EPA only" prices highway
miles from the EPA highway figure. A car with no range test uses EPA for both
and says so; a car with no EPA city figure prices city miles like highway ones. Winter is a floor: the correction prices denser air and
cabin heat (battery warming is priced at home, below), not cold tires, and the page says so. No new
cold knobs in the correction.

**Home charging.** Power is the lesser of the level and the car's `max_ac_kw`
(an assumed 11.5 kW when the spec is blank, said so). What reaches the pack:
η_ref is the car's own EPA certification figure (DC ÷ AC recharge, measured
or pinned; `epaRange.chargerEfficiency`, as the vehicle table uses), else
`ASSUMED_CHARGER_EFF`, taken at the car's full AC power P_ref. Below it the
car's fixed draw (`FIXED_DRAW_W`, 200 W, one value for every car) is a larger
share: η = η_ref − P₀(1/P − 1/P_ref), P₀ = 0.2 kW (owner, 2026-11-15; it
replaced a flat 0.80 on 120 V). A default car: 76.3% at 120 V/12 A, 85.0% at
16 A, 87.6% at 32 A, 88.5% at 48 A and up. Charging Speeds lists each car's
full-power figure and where it came from.
Below `PACK_WARMING_BELOW_F` (40°F) each home charge buys battery warming,
`BATTERY_WARMING_KWH` (0.002, a guess) × usable kWh × °F below, bought through
η_warm = η_ref + P₀/P_ref, the charger's conversion only, the same at every
level: the fixed draw ends up as heat in the car, which is what warming wants
(owner, 2026-11-16). Assumed parked outside. It runs first each night the charger runs, at the
charger's power, out of the plug-in window: it lengthens the night and leaves
less to add, and a night never buys more than P_home × the window (owner,
2026-11-16; until then it was billed on top, so a cold 120 V night could cost
more than the charger can deliver). A day's first fast stop buys the same
warming, at the DC fast loss and the fast price, energy and cost only (the car
warms on the way in); a later stop that day finds the battery warm (owner,
2026-11-16: without it, no home charging came out cheaper than 120 V in the
cold). DC_FAST_LOSS already holds the preconditioning of its mostly mild tests,
so this is the cold extra, as at home. The Season settings and Charging Speeds say so.
The window is the plug-in hours; a night that runs out says so.

**When a night charges, and what it costs** (owner, 2026-11-17). A night's
window is its day's — Days off for a day marked Off, Driving days otherwise —
from when the car is home (tomorrow's window when today's has closed), never
before the last window ended. It is cut into hour slots on the clock, each
priced by the rate plan (the weekend map on Saturday and Sunday, the season
shown's prices), and filled cheapest first, ties earliest, at the charger's
power: at One price that is one stretch from plug-in, as before; on a plan
it waits for the cheap hours, and spills into dearer ones only where the
cheap hours cannot hold the night (`chargeInCheapestHours`). The night's cost
is each slot's kWh at its price. Nothing moves charging between nights (the
optimization ledger says when to). The home ceiling prices every hour of every
window at its own price. Plans' prices leave monthly fixed charges out.

**Tiers on the charts** (owner, 2026-11-17). Each night keeps its kWh and cost
by tier (`tierKwh`, `tierCost`) and when each tier ran (`tierSpans`); the week
sums the cost (`homeTierCost`) and names the **base**, the cheapest tier the
season's hours use (`rateTiers`). The day bars and the monthly cost bar draw
the base in the car's color, as at One price, and stack each dearer tier on
it striped — red the dearest, gray the middle — named over the bar by the dearest one used ("peak",
else "off-peak") on the day bars, and in the tooltip on the monthly cost bar (its total says the sum only); the battery lines tint those hours the same
colors, and the base's charging green. A red or green car's stripes are hard to see, so the names carry it.
Charging Speeds' columns split the same way.

**The day bars' readout** (owner, 2026-11-17). Hovering a day shows the box the
Range and Charging charts have (useChartReadout, given the day's own rows by
`rowsAt`): the day's net change and cost, then each part — home by tier,
fast stops, a planned charge, the driving — with its % of the battery and its
cost, and the battery from morning to morning. A tier's % is what it added to
the pack: battery warming, taken from the first hours charged, adds nothing
(`tierPackKwh`). Click fixes it, and a fixed one goes in the PNG.

**Fast stops — the rule.** A stop is on the route, not a dash at the end:
- When the day cannot stay above **keep battery above**, the car stops when it
  reaches **stop to charge by**. If the day STARTS below that, the stop waits
  until it is needed (keep-above + the detour's energy + 2%), never at mile 0.
- It charges enough, detour included, to finish the day above the floor.
- It adds at least **10%**, or **10 minutes** of charging where that comes first (owner, 2026-11-18), so no 30→33% stops.
- It stays under **charge no higher than**, but stretches to **80%** when that
  saves a second stop. A day that still needs more stops twice.
- Minutes come from the car's own charging curve (`chargeTimeSession`, the same
  pick as every chart's default curve), else the spec's 10→80% time, else a
  generic taper from `max_dc_kw`. Detour minutes and time to start and pay are
  added. Energy bought = added ÷ (1 − `DC_FAST_LOSS`).
- A **planned fast charge** tops up to the cap and is skipped when the car is
  already above it; a skipped one changes nothing about the day (the night's
  charge starts when the car is home, not at the planned hour). It happens at **5 pm** (`PLANNED_HOUR`; a
  setting until 2026-11-10, dropped as one nobody would use): at that hour on a day off, and on a driving day in the gap between
  drives nearest it — before the drive home on a Daily, after a Long day.

**The week.** Days drive in two spans (Long day 7–12 and 12–18; Daily 7–8 and
17–18) so a stop has a time and a mile. The week **closes** (owner, 2026-11-16,
"the Monday morning requirement"): it starts Monday morning at Charge to (100%
before a Long Monday; Charge no higher than with no home charging) and Sunday
night must bring it back there. Where the nights can't, the week's last fast
stop charges further, up to 100%, if every night after it ran out of window
(a night that tops off, or a later stop charging to its own target, would
absorb the extra); else a stop of its own after the latest driving day whose
charge reaches Monday, else Sunday. That can be time the week did not
otherwise need, which is realistic.

Two steps come first (owner, 2026-11-18). **Steady state:** where Sunday
night comes back short, Monday tries starting where it ended; if spare
plug-in time earlier in the week makes it up, the week repeats from there and
starts lower, with no fast charging. It counts only if it buys no more fast
charging than the week at Charge to. **Carried shortfall:** what the week still
loses, if under 10% (`MONTHLY_STOP_BELOW`), is made up by **one fast stop a
month**, sized to the month's shortfall plus its detour. It is not on the
chart (the line steps over it at the week's edge); a note under the table
says so, and 12/52 of its time, energy and cost are in each week's totals.
From 10% a week on, the week closes with a stop on the chart as above.

Closing replaced three settling weeks, which on a slow charger in the cold
left the reported week ending lower than it began, its missing fast charging
uncounted (120 V came out cheaper than 16 A). The steady state differs: it
accepts a lower Monday only when the week truly repeats, and a carried
shortfall still pays for its fast charging.

**Gas car.** Same miles, same city share, mpg blended per day; fills at the set
level; minutes per fill-up. Fill-ups per week are reported as an average, since
one sample week is lumpy.

**A year.** Monthly figures are for the season shown; the annual line blends
winter months with summer ones.

## The link

`?tab=cost&m=<sub-tab>&v=<vehicle ids>&cd=5.<key>`.

`v` stays the readable vehicle parameter every tab shares. Every setting above
is packed into ONE versioned parameter, `cd` — **the Cost to Drive key**, not
meant to be read (owner, 2026-11-07). `src/utils/costToDriveKey.js`:
- `<version>.<URL-safe base64>`; fields in a fixed order, each a small whole
  number on its slider's step (amps by level index, prices in cents, SoC in %).
  The week is two bits a day, the planned days a 7-bit mask.
- Version 1's defaults are frozen with it (like `IMPLIED_V1`): a key shared now
  opens the same week after a default moves.
- Version 2 (2026-11-07): the daily and long-day miles stored to the mile, not
  in fives (owner: "allow any value"; the spinner still moves in fives), and
  gas at $4.00 and a 5-minute fill-up by default, not $3.20 and 8 min
  (2026-11-08). Same fields and packing otherwise. Keys are written as
  version 2; version-1 keys still read, their miles in fives and their gas
  price and fill-up at version 1's defaults when they left them out.
- Version 3 (2026-11-10): the gas car picked (`gasCar`) and a custom car's
  name (`gasName`, the first text field: its UTF-8 length, then its bytes)
  were added, and the defaults moved to the Commuter week (35 mi
  weekdays half city, one 80 mi weekend day 20% city, nothing planned). Keys
  are written as version 3; version-1 and -2 keys open on the old week (long
  days between short ones, 220 mi, a planned Sunday stop) when they left it
  out.
- Version 4 (2026-11-12): "stop to charge by" now defaults to 25% (was 30)
  and the fast price to $0.42 (was $0.48), and three limits were loosened:
  home price to $0–1, fast price to $0–1.50, detour to 0–30 min. A number is
  stored as its steps above the field's MINIMUM, so a lower minimum shifts
  every index — versions 1–3 read those three fields against the minimums they
  were written with (`V3_MINS`) and their frozen defaults. The rule for the
  next change: a moved default or a lowered minimum is a new version, never an
  edit to a frozen table.
- Version 5 (2026-11-17): the rate plan (`rate`, `rateHours` — a new kind,
  24 tier letters as a base-3 number —, `rateHigh`/`rateMid`/`rateLow`,
  `rateWeekendOff`), the days-off window (`offFrom`/`offUntil`) and the gas
  comparison's on/off (`gasCompare`, off when the reader picks None) were added
  at defaults that change nothing (One price; 10 pm to 7 am; a gas car). Keys are written
  as version 5; versions 1–4 had one window, so they read the days-off window
  as their driving days'. `RATE_PLANS` is append-only: `rate` stores a plan
  by its place.
- All defaults → no `cd` at all. A key that cannot be read falls back to the
  defaults and says so.
- The short link (`k=`) carries `cd` as a string: append `cd` to `NAMES_V1`
  (and the tab's mode keys to `WORDS_V1`), never insert.
- Golden keys in the tests fail if a field moves.

## The tab

A chart category, key `cost`, label **Cost to Drive**, so it gets the chips,
the pop-out, the URL state and a help bubble like every chart tab. Mode keys
are frozen once merged (chartNav.js says why):

| Mode | Sub-tab | What it is |
|---|---|---|
| `drivesetup` | **Your Driving** | the landing: every setting on one page, week buttons after "Start from" in the Your week card (Commuter — the default —, WFH, Supercommuter, On the road, Weekend warrior; each sets every week field, the rest keep) and the gas cars after "Car" in Your gas car — both on this page only, not in the chart sidebars, a live preview of the selected cars against the gas car, links on |
| `drivecost` | **Monthly Cost & Time** ("Cost & Time" until the tab took the name, 2026-11-07; "Compare" until 2026-11-16) | cards below the charts (chart first); the selected vehicles against the gas car: everything per month (the week × 52 ÷ 12): $/month and extra minutes/month on the cards, stops a month; bars "Cost per month" (home solid, fast striped) and "Time per month"; a stop line per car |
| `driveplan` | **Weekly Charging Plan** | one vehicle (a dropdown of the selection) and a chart dropdown: **day by day** (default, mockup A3, in time order — a gray bar for the day out from the morning's battery to arriving home, each fast stop inside it at the levels it charged between, striped on the route and solid when planned, then the night at home up to the next morning, a dashed tick on its bar at the night's **home ceiling** — the most the plug-in window could have added at full power, so the gap over the bar is the charger's margin, pinned to the top edge with an arrow where it is off the plot; `utils/dayBars.js`, `utils/ceilingMark.js`), **day by day, charge in and used** (the same figures from zero: the night at home, then fast stops and a planned charge on top; no home ceiling — owner, 2026-11-17), or **the week as a line** (range left in miles, SoC on the right, each night's plug-in window, from when the car got home, a quiet shading with its last stretch, after the charger finished, a shade darker — the spare time — dashed lines at 10% and 80% — fades over 0–10% and 80–100% until the owner found them distracting — stop bands), the day-by-day table under the chart, transposed (a column a day; rows Day type, Home adds, Starts at, Ready at — the time the night filled or the window ended, asterisked and footnoted when the plug-in schedule cut it short — Spare plug-in time — the window, from when the car got home, less the hours the charger ran, "None*" where the window cut the night short — Home cost, then Fast stops, Fast time and Fast cost outlined in orange; the % in the figure, one plain line a cell), an optional comparison chart (another charger level or the other season) stacked below, and the gas car's chart collapsed by default |
| `drivecharger` | **Charging Speeds** ("Home Charger" until 2026-11-16) | each level against each selected vehicle — everything per month, as on Monthly Cost & Time (the week × 52 ÷ 12; owner, 2026-11-07, so the two tabs read in one unit) — a column a car at each level, its cost per month stacked: home underneath in the full color, fast on top striped in the full color over its desaturated shade, as on Monthly Cost & Time (the other way round, briefly, left the charts muted; the shade alone read as a faded copy, so stripes, owner 2026-11-08; `utils/stripedFill.js`, shared with the day-by-day fast stops), the total over it and the home figure on the home part where there is fast charging (owner, 2026-11-07; it drew fast minutes until then); a [Cost \| Time] switch above the plot brings the minutes back as a second chart (2026-11-13): one column a car of fast charging per month, time labels (`minutesText`), axis from zero, same level order, colors and legend; home charging is not time the reader spends, so it is not drawn, and neither is the home ceiling below; the choice is `chartConfig.homeChargerChart`, link parameter `hc` (Time only), so the link and pop-out restore it; the table transposed: a column a level (yours marked), per vehicle rows for fast charging, home cost, fast cost and total cost per month (on a time-of-use plan, home's column part and a home-cost row per tier, cheapest first, the base plain and dearer tiers striped as on Monthly Cost & Time; owner, 2026-11-17), one plain line a cell, notes as marks under the table (bold orange for "enough", ^ for capped) — where "enough" begins (the first level within `ENOUGH_MARGIN_MIN`, 5 min a week, of the best any level manages), where the car's onboard charger caps it (by more than 0.25 kW: a 48 A circuit's 11.52 kW against an 11.5 kW car is not capped); over each car's column a dashed line, its **home ceiling** — the most its home charging could cost a month (the lesser of the charger and the onboard charger, at full power through the whole plug-in window, every night, at the home price; `homeCostCeiling`; owner, 2026-11-11) — one a car, none for no home charging, drawn by a plugin so it never moves the y-axis; one above the plot is pinned to its top edge with an up-arrow, its figure in the tooltip only (a figure on each arrow read as clutter; owner, 2026-11-11) |

Your Driving is the PRIMARY place to set things. The analysis sub-tabs keep a
sidebar with EVERY setting too — the secondary way in, not a summary. Both
open with **Share this comparison** (`ShareSettingsButton`, the chart
toolbar's short link as a page button; owner, 2026-11-10), which replaced the
sidebar's button to Your Driving: the sub-tab row goes there already. Number
fields are one row each: label, a narrow box, the unit (`NumberInput`).

## Reuse, not rebuild (owner, 2026-11-07)

The charts and tables use the site's own machinery, so each affordance is
present here exactly as on every other chart tab:
- **Charts are Chart.js**, as every chart tab's are — not the canvas's
  hand-drawn SVG. That brings the PNG capture (`useChartPng` +
  `CopyPngButton` — its Image button, frame caption and source line drawn on), the Link
  button (`CopyLinkButton`, which carries the `cd` key), the readout
  (`useChartReadout` / `ChartReadout`), `PlotFrame`, `SourceLine`,
  `chartTheme` colors, series colors (`useStickyChartColors`, the vehicle's own
  color) and the pop-out (`useChartSync`, PopoutView).
- **Tables** (the day-by-day plan, Charging Speeds' grid) use `components/tables`
  (`SortHeader`, `TableCell`) and the table classes, not new markup.
- **Inputs**: `NumberInput` for every number, the existing segmented and
  slider classes (`.assumption-slider`, the sidebar's `.chart-rail` groups),
  `SectionBand` for the sidebar's collapsible groups.
- **Help**: a `CHART_HELP_DEFAULTS` entry per mode, drawn by `ChartInfoBubble`.

## Build — a stack (`gh stack`, prefix `cost-to-drive/`)

1. **model** — `costToDrive.js` (resolve a vehicle's inputs, simulate a week,
   the gas car, the summaries), `costToDriveKey.js` (the codec, golden keys),
   the 120 V constant, tests. No UI.
2. **tab + Your Driving** — the category and modes in chartNav, App render
   branch (and the ChargingView fall-through list), PopoutView branch, chart
   help defaults, the `cd` state hook in chartUrlState, the short-link names,
   the Your Driving page and the shared sidebar. The analysis sub-tabs render a
   placeholder until their layer.
3. **Cost & Time**.
4. **Weekly Charging Plan** — the chart.
5. **Charging Speeds**.

Every layer: `npm test`, `npm run lint`, `npm run drift`, `npm run vocab`,
`vite build`. New semantic classes in `index.css` from tokens; no inline color
or size.

## Open, not blocking

- A car with no usable range test is priced from the EPA labels, NOT
  re-priced for speed (re-pricing the cycle's 48 mph to 70 as if held
  double-counts the label adjustment: a Model Y read ~400 Wh/mi at 70 in
  summer). Properly it wants Modeled Efficiency's curve from the car's EPA
  test record (`buildEpaCurveFromModel`), fetched per car — a later layer.
- The detour model (minutes → miles at 40 mph) is a guess the owner is unsure
  of; it is one constant, easy to revisit.
- Merged (owner, 2026-11-12; #555): Road Trip's gas-car line is this tab's gas
  car, one picker and one set of settings shared by both tabs, named by the
  car's own name ("Your gas car" while none is picked). Road Trip draws it time
  only and stops it on its tank (`gasTripLegs`). See vocabulary, Cost to Drive.
- Road Trip / Trip Optimizer may move under this tab later; not now.
- The Weekly Charging Plan's vehicle and its "Compare with" are picked on the
  page and are not in the link. The key holds the week; adding them is a new
  key version or a separate parameter, if a shared link should open on them.
