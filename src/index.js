// ESM entry point for the combined IC Autopilot userscript: every part, in this order (Autopilot stays last:
// the simulator evals it to the end of the file). Each src/entries/*.js also builds alone into dist/ (build.js).
import './entries/cd-farm.js';
import './entries/lab.js';
import './entries/auto-ship.js';
import './entries/auto-withdraw.js';
import './entries/auto-transfer.js';
import './entries/auto-utilities.js';
import './entries/keep-online.js';
import './entries/module-watch.js';
import './entries/auto-modules.js';
import './entries/auto-courier.js';
import './entries/auto-hq.js';
import './entries/autopilot.js';
