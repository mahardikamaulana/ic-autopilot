import { createRetailFacts } from './facts.js';
import { createRetailBoard } from './board.js';

export function registerRetailDirector(cp, core) {
  const F = createRetailFacts(cp, core);
  const B = createRetailBoard(cp, core, F);

  cp.addDirector({
    name: 'retail',
    order: 45,
    defaults: core.plans.copy(F.PD.defaults),
    context: B.context,
    decide: B.decide,
    duties: () => [{ duty: 'Retail Store, shelves and the retail checkpoint (wiki 4.7)', owner: 'Core plan', done: true }],
  });

  cp._retail = {
    facts: F.facts,
    goodsOf: F.goodsOf,
    demandEvent: F.demandEvent,
    demandH: F.demandH,
    shelfHours: F.shelfHours,
    checkBoard: F.checkBoard,
    shareOf: F.shareOf,
    salesOver: B.salesOver,
    rowsOf: B.rowsOf,
    capOf: B.capOf,
    shapeOf: B.shapeOf,
  };
}
