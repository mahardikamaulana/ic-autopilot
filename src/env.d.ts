declare module '*.css' {
  const css: string;
  export default css;
}

declare const __IC_VERSION__: string;

interface Window {
  idleCore?: import('./types.js').CoreAPI;
  cdFarm?: any;
  labRunner?: any;
  autoSell?: any;
  autoWithdraw?: any;
  autoTransfer?: any;
  autoUtil?: any;
  keepOnline?: any;
  moduleWatch?: any;
  autoModules?: any;
  corePlan?: import('./types.js').CorePlanAPI;
  earlyGame?: import('./types.js').EarlyGameAPI;
  __reactProps?: any;
}
