# IC Autopilot

Userscript for [idlecorp.net](https://idlecorp.net/): an Autopilot that plays a plan preset (today one, **Xeraphire Plan**: the early game, then the core game up to the endgame gate, picked under Settings > Plan), CD Farm, Lab runner, Auto ship (with estimated and actual profit), Auto withdraw and Auto utilities (power and water subscriptions that follow the load), each with a panel, menu or switch in the game UI.

## Install (and auto-update)

1. Install a userscript manager (Tampermonkey, Violentmonkey).
2. Open the raw file: <https://raw.githubusercontent.com/mahardikamaulana/ic-autopilot/main/ic-autopilot.user.js>. The manager offers to install it.
3. That is all. The script's `@updateURL` / `@downloadURL` point at the same file, so the manager checks it on its own schedule (Tampermonkey: daily by default; use *Check for userscript updates* to force it) and installs it whenever `@version` is higher.

### Or install only the parts you want

Every part is also its own userscript in [`dist/`](dist/), each auto-updating from its own file (`https://raw.githubusercontent.com/mahardikamaulana/ic-autopilot/main/dist/<file>`):

| Script | Part |
|---|---|
| `autopilot.user.js` | Autopilot + Core plan. Includes CD Farm, which it needs; works best with Lab runner, Auto ship and Auto utilities too |
| `cd-farm.user.js` | CD Farm |
| `lab.user.js` | Lab runner |
| `auto-ship.user.js` | Auto ship |
| `auto-withdraw.user.js` | Auto withdraw |
| `auto-transfer.user.js` | Auto transfer |
| `auto-utilities.user.js` | Auto utilities |
| `keep-online.user.js` | Keep online |
| `module-watch.user.js` | Module watch |
| `auto-modules.user.js` | Auto modules |
| `auto-courier.user.js` | Auto courier |
| `auto-hq.user.js` | Auto HQ |

They share one core (`window.idleCore`, created by whichever loads first), so any mix works, including next to the combined script: a part loaded twice replaces its older copy instead of running twice. All carry the same `@version`; keep them updated together (the console warns when one runs on a core from another version).

If you ran an older copy of this toolkit (including the separate `cd-farm` and `early-game` scripts), remove it first, or both run side by side. The name and namespace are unchanged, so installing over an older "IC Autopilot" replaces it.

## Layout

| Path | What |
|---|---|
| `ic-autopilot.user.js` | **Built file, committed.** This is what auto-update downloads. Never edit it by hand. |
| `src/` | ES modules: `header.js` (metadata, version), `index.js` (combined entry: imports every `entries/*.js`), `entries/` (one entry per part, `boot.js` shares the core), `core/` (shared runtime, `plans.js` presets, `hq.js` HQ & buff stacking, condition library, UI shell), `features/` (`cd-farm/`, `lab/`, `autosell/`, `autowithdraw.js`, `utilities.js`, `keep-online.js`, `module-watch.js`, `auto-modules.js`, `auto-courier.js`, `auto-hq.js`), `core-plan/` (plus `directors/`), `autopilot/`, `types.d.ts`, `env.d.ts` |
| `dist/` | **Built, committed.** One standalone userscript per part, from `src/entries/<part>.js` |
| `build.js` | Bundles `src/index.js` + `src/header.js` with `Bun.build` into `ic-autopilot.user.js`, and each `src/entries/*.js` into `dist/` (their headers live in `SPLIT` in build.js) |
| `test/` | Offline sim, headless tests, browser UI harness, saved game board used by them |

## Auto utilities

On the Utilities pages the **Load** tile (power) and the **Supply** tile (water) get an **Auto** switch. While it is on, the grid service / waterworks subscription follows what the groups need (their draw, minus what you generate or have stored, plus anything stalled groups wait for). It raises at once and lowers only after the load has stayed down for a while (default 10 minutes, and only in the minute before a bill), because the game charges the extra level up front on a raise and refunds nothing on a lower. It never spends cash it does not have, and while Autopilot runs it never lowers power below what Autopilot itself subscribes. Both switches are off by default and are saved in the browser.

From the console: `autoUtil.set('power', true)`, `autoUtil.status()`, `autoUtil.conf.power.spare = 2` (extra MW above the need), `autoUtil.conf.holdMin = 15`.

## Auto withdraw

On the Inventory page every row of the Exchange table gets an **Auto** switch next to Withdraw. While it is on, each time the courier is free that item's goods at the region's Exchange are withdrawn to the same region's inventory (the same TransferStock the game's Withdraw dialog sends, one courier load per run). It takes only free units: what the game's own Auto-deliver still has to deliver is left to it, and goods listed for sale are in escrow, not in the Exchange stock. It shares the courier with Auto ship and runs until you switch it off. Jobs are saved in this browser. From the console: `autoWithdraw.start({ region: 0, item: 7, keep: 100 })`, `autoWithdraw.status()`, `autoWithdraw.stop()`.

## Module watch

On the Module Exchange page a **Watch** button opens a list of filters in the game's own words (`overclock`, `refiner`, `mythic`, `twinned >= 10`, `price <= 500`). A listing that matches a filter alerts you once: a toast while the tab is visible, a desktop notification while it is hidden, and a tab-title badge until you open the Module Exchange. It never buys. With the page closed, it asks the server for the watched listings itself, one filter at a time. Watches are saved in this browser: `moduleWatch.add('overclock mythic price <= 500')`, `moduleWatch.status()`.

## Auto modules

On the Modules page an **Auto modules** switch (on by default) arranges your modules, free and installed, over the group sockets (and the two Logistics Fleet sockets when a Dispatch Office is owned and **Include fleet** is checked) for the most value per hour: the best set on each group, in the best socket order, the strongest modules where they are worth the most. It scores each layout with the game engine's own module report (every quirk, neighbor bonus and coupling included) at catalog prices, and only changes the setup when that adds at least 2%. Each move is one Remove then one Install, confirmed in the game state before the next. Efficiency counts the power and water it saves (Auto utilities lowers the subscription to match), Calibrator the retail price its quality adds (including HQ **Calibration** + **Quality Control**), Assembly Lines HQ speed, and Instrumented (Manufacturing Data) and Insightful (Lab success, so less MD per result) count in MD, which only breaks ties: dollars always win. In Fleet sockets, Refiner cuts truck fuel up to 50% (accounting for HQ **Fleet Fuel** + **Full Throttle**) and Overclock raises fleet speed, scored against active truck shipments. An opt-in **Tune Resonator** checkbox (off by default) runs `TuneModule` on a tunable **Harmonic Resonator** (spending 1,500 Inspiration + 1 Manifest Seal) when switching its coupling color increases adjacent matches. Only modules of an unknown kind stay put; fleet sockets (when **Include fleet** is unchecked) and paused groups are left alone. From the console: `autoModules.status()`, `autoModules.plan()`, `autoModules.set(false)`, `autoModules.setFleet(false)`, `autoModules.setTuneResonator(true)`.

## Auto courier

On the Logistics Dispatch Upgrades panel an **Auto courier** switch (off by default) evaluates `UpgradeCourier` for both **capacity** (+5,000 CU per level up to 50,000 CU) and **turnaround** (-2 ticks per level down to 4 ticks) against active Auto ship profit jobs, accounting for HQ **Courier Capacity** / **Quick Turnaround** and achievement bonuses (**Branch Office**, **Heavy Courier**). When a track's estimated Fuel payback time is within **Max payback** (default 24 h) and Heartland Fuel stays above the configured + reserved floor, it buys the upgrade and confirms the level increase. From the console: `autoCourier.status()`, `autoCourier.plan()`, `autoCourier.set(true)`.

## Auto HQ

On the Headquarters panel an **Auto HQ** switch (off by default) buys Headquarters levels (`BuyHqLevel`) and allocates points (`PickHqNode`) along a chosen path preset (**Autopilot**, **Manual**, or **Pure Retail**) up to **Max Lv** (default 91), respecting active module cash reserves. It never resets points (`RespecHq` stays manual). All Core plan directors, Autopilot, Auto utilities, Auto modules, and Auto courier dynamically read HQ bonuses (**Land Rights**, **Brand Office**, **Shelf Space**, **Assembly Lines**, **Calibration**, **Power Reserve**, **Research Queue**, **Fleet Fuel**, **Fleet Speed**, **Courier Capacity**, **Quick Turnaround**) alongside achievement buffs. From the console: `autoHq.status()`, `autoHq.plan()`, `autoHq.set(true)`, `autoHq.setPreset('autopilot')`.

## Develop

Needs [bun](https://bun.sh).

```sh
bun build.js                     # build ic-autopilot.user.js from src/
bun build.js --check             # fails if the built file is out of date
bun run typecheck                # JSDoc type check via tsc + jsconfig.json
bun run test                     # full parallel suite (headless tests + browser UI checks)
bun run test:fast                # headless tests only (no Chrome/Playwright)
bun test/toolkit-test.js         # headless checks (core, Lab, Auto ship, Auto utilities, Autopilot guards)
bun test/early-game-sim.js all 44   # offline early-game simulation, every scenario
bun test/ui-harness.js check     # browser checks (Playwright + local Chrome; set PLAYWRIGHT_PATH / CHROME_PATH if needed)
IC_BASE=<old ic-autopilot.user.js> bun test/drift.js   # diffs every decision of two builds (sims, Core plan runs, defaults): a refactor that should change nothing
```

## Plan presets

A plan is data, in `src/core/plans.js`: what to unlock, build, assign and sell, in what order, with which numbers and conditions. Autopilot plays a preset's `early` part (unlock order, phases, plan-done condition, target rows, assignment, its ordered rule list, sell and booster settings, defaults). Core plan plays its `core` part (start conditions, stages, end conditions, unlocks, land rule, director order, director settings and tables). Both evaluate conditions with one library (`core.plans.check`). A new plan is one more entry in `PLAN_LIST`; it shows up under Settings > Plan. Available presets:

- **Xeraphire Plan** (`xeraphire`, default): Early game (Phases 1-5), core game (Stages A-D), and achievement-focused lategame (Stages E-G): auto multi-region expansion after `E1`-`E5`, Drafting Bureau CD acceleration, Refinery & lategame infrastructure, Car Vertical Integration (`#26`), Master Refiner (`#13`), Quality Control (`#27`), Heavy Courier (`#9`), All Points (`#24`), Off the Grid (`#22`) & Night Shift (`#23`), self-craft Collector (`#18`-`#20`), and module socket solvers (`#21`, `#29`) (`lategameGoal: 'achievements'`, also supports `'supplyChain'`, `'maxCash'`, and `'allTech'`).
- **Truck Chain** (`truck-chain`): Ground up (0) to maximum self-sufficient Truck production — skips unnecessary early unlocks (Paper Mill), drives the furniture cash/CD engine through Chemical Plant and Refinery, then scales the full 31-recipe floor-upgraded Truck production chain bottom-up to Heartland's full capacity (reclaiming surplus furniture/cotton slots at the 360-acre cap).
- **Power Grid** (`power-grid`): Ground up (0) to self-sufficient 24/7 power production and contract selling — unlocks the minimal path to Kiln & Power Plant (`930 CD` total), upgrades `Burn Coal` to `Power x2` (50 MW/plant) and `Mine Coal` to `x3` (3:2 Mine-to-Plant ratio, 8.33 MW/acre), scales to Heartland capacity, and posts `PostGridOffer` contracts from surplus generation once Coal stock buffer is safe.

A preset change applies fully after a reload.

Browser UI checks (`bun test/ui-harness.js`) load the built `ic-autopilot.user.js`, so run `bun build.js` after source edits; headless tests import `src/` directly.

## Release

Userscript managers only update when `@version` goes up, so every release is:

```sh
bun build.js --bump              # patch; or: --bump minor / --bump major. Raises @version in src/header.js and rebuilds
bun run test
git commit -am "Release x.y.z" && git push
```

GitHub serves raw files through a cache of a few minutes, so an update can take that long to become visible. CI (`.github/workflows/check.yml`) fails when the committed built file does not match `src/`.

## Notes

- It talks to the game through the page's own WebSocket and only works while the tab is open. Everything runs live by default: Autopilot, Core plan, Lab and CD Farm resume live after a reload (Core plan after its 60 s cancel window); Dry run is still available through its switch.
- **Keep online** (always on): the game's socket watchdog only runs while the tab reports itself visible, so the script always makes the page report visible. Nothing is sent to the server.
- Connection problems pause a feature instead of stopping it: unconfirmed commands while the socket is resyncing are not counted; after repeated real rejections Lab, Auto utilities and Auto ship retry every 10 minutes, and CD Farm's Auto cooldown retries after its wait. Only Alt+Shift+X and each feature's own Stop stay stopped.
- If the repository is renamed or moved, update the four URLs in `src/header.js` (`@homepageURL`, `@supportURL`, `@updateURL`, `@downloadURL`) and rebuild.