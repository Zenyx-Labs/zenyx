// Addresses, topics and interfaces on Robinhood Chain. No side effects, so the web app and the CLI share it.
import { parseAbi } from './vendor/viem.js';

export const CHAIN = {
  id: 4663,
  name: 'Robinhood Chain',
  rpc: 'https://rpc.mainnet.chain.robinhood.com',
  sequencer: 'https://sequencer.mainnet.chain.robinhood.com',
  feed: 'wss://feed.mainnet.chain.robinhood.com',
  explorer: 'https://robinhoodchain.blockscout.com',
  blockMs: 100,
};
export const ETH = '0x0000000000000000000000000000000000000000';
export const WETH = '0x0bd7d308f8e1639fab988df18a8011f41eacad73';
export const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
export const MANAGER = '0x8366a39cc670b4001a1121b8f6a443a643e40951';
export const POSITIONS = '0x58daec3116aae6d93017baaea7749052e8a04fa7';
export const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';

export const TOPIC = {
  v2: '0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1', // Sync
  v3: '0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67', // Swap
  v4: '0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f', // Swap
  init: '0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438', // Initialize
};

// Tokens a hunt can start from: the manager holds plenty of both, and a profit in them is real money.
export const BASES = { [ETH]: { symbol: 'ETH', decimals: 18 }, [USDG]: { symbol: 'USDG', decimals: 6 } };

const FANG = 'struct Fang { uint8 kind; address pool; address tokenIn; address tokenOut; uint24 fee; int24 tickSpacing; address hooks; }';
const PREY = 'struct Prey { Fang[] fangs; uint256 low; uint256 high; }';
const SCENT = 'struct Scent { uint8 kind; address pool; bytes32 id; uint160 low; uint160 high; }';
export const ENGINE_ABI = parseAbi([
  FANG, PREY, SCENT,
  'constructor(address owner, address treasury, uint16 feeBps)',
  'function strike(Prey[] preys, Scent scent, address start, uint256 steps, uint256 minProfit, address to, uint256 deadline) returns (uint256 share)',
  'function scout(Prey[] preys, address start, uint256 steps) returns (uint256[] sizes, int256[] profits)',
  'function owner() view returns (address)',
  'function treasury() view returns (address)',
  'function feeBps() view returns (uint16)',
  'function setTithe(address treasury, uint16 feeBps)',
  'function nameHeir(address next)',
  'function inherit()',
  'function rescue(address token, address to, uint256 amount)',
  'event Kill(address indexed hunter, address indexed start, uint256 size, uint256 profit, uint256 fee, bytes32 route)',
  'error Cold()', 'error NoPrey(int256 best)', 'error Escaped(uint256 share, uint256 minProfit)', 'error BadRoute()', 'error BadSize()',
  'error Partial(uint256 fang)', 'error Rehearsed(int256 profit)', 'error Expired()', 'error Locked()', 'error Stranger()', 'error SendFailed()', 'error BadSetting()',
]);
export const READ_ABI = parseAbi([
  'function token0() view returns (address)', 'function token1() view returns (address)', 'function fee() view returns (uint24)',
  'function symbol() view returns (string)', 'function decimals() view returns (uint8)',
  'function poolKeys(bytes25) view returns (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)',
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])',
]);
