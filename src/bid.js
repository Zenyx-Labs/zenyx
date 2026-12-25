// What a strike costs and what to offer for a place in the block.
export const GAS = { base: 100_000, swap: 110_000, cold: 45_000 }; // measured in test/engine.test.mjs, with room for hooks and data fees
export const gasFor = (hops) => GAS.base + GAS.swap * hops;

/**
 * The tip to offer. The block is sorted by tip per gas, and a lost race still pays for the gas it burned.
 * `share` is the part of the expected profit to give away, `maxLossUsd` caps the
 * gas and tip of one strike even when it fails at the very last swap. Most lost races stop at the scent and cost far less.
 */
export function bid({ profitUsd, hops, baseFee, ethUsd, share, maxLossUsd, feeBps = 0 }) {
  const gas = gasFor(hops), usdPerWei = ethUsd / 1e18, mine = profitUsd * (1 - feeBps / 1e4), burn = gas * baseFee * usdPerWei;
  const spare = mine - burn; if (!(spare > 0)) return null;
  const tip = Math.min((spare * share) / (gas * usdPerWei), Math.max(0, maxLossUsd / usdPerWei / gas - baseFee));
  if (burn > maxLossUsd) return null; const cost = gas * (baseFee + tip) * usdPerWei;
  return { gas, tipWei: Math.floor(tip), costUsd: cost, netUsd: mine - cost, lossUsd: GAS.cold * (baseFee + tip) * usdPerWei };
}
