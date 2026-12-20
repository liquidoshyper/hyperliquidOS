// Elysium mainnet. Addresses come from Uniswap's v4 deployments registry and were
// checked live on 2026-12-20 (see `npm run verify-chain`).
export const ELYSIUM = {
  chainId: 99901,
  poolManager: '0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1',
  positionManager: '0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518',
  stateView: '0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE',
  whype: '0xbA876237B0F021A6c6D852d6c26E107997cC5E81',
  usdc: '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65',
  // Uniswap v3 factory; checked live on 2026-12-20 (code present, fee 3000 = spacing 60, deployed at block 256055).
  v3Factory: '0x1707327f626496a7B5b3872e7E4D2879dF7D7a9F',
  multicall3: '0xcA11bde05977b3631167028862bE2a173976CA11',
} as const;

// Set on a pool's `fee` when the hook decides the fee on each swap.
export const DYNAMIC_FEE_FLAG = 0x800000;
