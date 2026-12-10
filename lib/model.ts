// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// pre-token protocols below the floor: the early rows the radar exists to find. A protocol is
// pre-token when its record carries no token (no market cap, no CoinGecko id, no symbol). Protocols
// whose token already trades are kept apart as the Live set: the market's own values, and the
// calibration sample for this model. They are never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures:
//
//   multiple   = the median market-cap / TVL ratio of the snapshot's own live-token protocols in
//                the same category (shrunk toward the global median when a category has few
//                live peers, clamped to [0.04, 1.25]); a category with no live peers takes the
//                global median. No protocol name is ever special-cased.
//   base       = tvl_usd x multiple
//   growth     = clamp(change_7d, -25, 40) per cent;  growthMult = 1 + (growth / 100) x 0.8
//   maturity   = 0.85 + 0.35 x ln(1 + age_days) / ln(1 + 1825)   (age unknown: 540 days)
//   implied    = max(1, round(base x growthMult x maturityMult))
//
// A wrapped, staked or bridged product of a token that already trades, an exchange, or a versioned
// pool of another protocol is not a launch candidate and is never ranked; the watchlist's own
// slugs are always ranked, exactly as the house's rule kept them.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_log_days: number;
  unknown_age_days: number;
  multiple_floor: number;
  multiple_cap: number;
  peer_shrink_k: number;
  peer_min_n: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.8,
  growth_floor: -25,
  growth_cap: 40,
  maturity_floor: 0.85,
  maturity_range: 0.35,
  maturity_log_days: 1825,
  unknown_age_days: 540,
  multiple_floor: 0.04,
  multiple_cap: 1.25,
  peer_shrink_k: 4,
  peer_min_n: 3,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by implied value. */
export const EARLY_ROWS = 240;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 36;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    category_peers: number;
    global_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: the figures, the model's working, and the farm plan. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  category_peers: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** One category's calibration: the live peers behind a multiple. */
export interface CategoryStat {
  category: string;
  peers: number;
  median_multiple: number;
  used_multiple: number;
}

/** Everything the dashboard needs: the board, the live set, the calibration, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  categories: CategoryStat[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  pre_token_tvl_usd: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The calibration: what the snapshot's own live-token protocols say a unit of TVL is worth. */
export interface Calibration {
  global: number;
  byCategory: Map<string, { peers: number; median: number; used: number }>;
  stats: CategoryStat[];
}

/**
 * Medians of market-cap / TVL over the live-token protocols, per category and overall. A category
 * median is shrunk toward the global median by n / (n + k): three live peers move the multiple a
 * little, thirty move it most of the way. Every figure comes out of the snapshot itself.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.tvl_usd > 0);
  const global = live.length > 0 ? median(live.map((p) => p.mcap_usd! / p.tvl_usd)) : 0.2;
  const groups = new Map<string, number[]>();
  for (const p of live) {
    const key = p.category ?? 'Uncategorised';
    const list = groups.get(key) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    groups.set(key, list);
  }
  const clampMult = (v: number): number => Math.min(model.multiple_cap, Math.max(model.multiple_floor, v));
  const byCategory = new Map<string, { peers: number; median: number; used: number }>();
  const stats: CategoryStat[] = [];
  for (const [category, values] of groups) {
    const med = median(values);
    const used = values.length >= model.peer_min_n
      ? clampMult((med * values.length + global * model.peer_shrink_k) / (values.length + model.peer_shrink_k))
      : clampMult(global);
    byCategory.set(category, { peers: values.length, median: med, used });
    stats.push({ category, peers: values.length, median_multiple: round4(med), used_multiple: round4(used) });
  }
  stats.sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  return { global, byCategory, stats };
}

/** The multiple one protocol is scored with, and how many live peers stand behind it. */
function multipleFor(p: SnapshotProtocol, cal: Calibration, model: ModelConstants): { multiple: number; peers: number } {
  const entry = cal.byCategory.get(p.category ?? 'Uncategorised');
  if (entry !== undefined && entry.peers >= model.peer_min_n) return { multiple: entry.used, peers: entry.peers };
  return { multiple: Math.min(model.multiple_cap, Math.max(model.multiple_floor, cal.global)), peers: entry?.peers ?? 0 };
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  cal: Calibration,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; peers: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor
    + model.maturity_range * (Math.log(1 + Math.max(0, ageForModel)) / Math.log(1 + model.maturity_log_days));
  const { multiple, peers } = multipleFor(protocol, cal, model);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, multiple, peers, growthPct, growthMult, maturityMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are products of a token that already trades, or an exchange itself. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Names that mark a wrapped or staked product of another asset. */
const PRODUCT_NAME = /\b(wrapped|staked|staking)\b/i;

/** Exchange names a product may begin with. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank: pre-token, and a protocol in its own right, not an
 * exchange, a versioned pool, or a wrapped, staked or bridged product of a token that trades.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p)
    && !(p.category !== null && PRODUCT_CATEGORIES.has(p.category))
    && !VERSIONED.test(p.name)
    && !PRODUCT_NAME.test(p.name)
    && !EXCHANGE_PREFIX.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const cal = calibrate(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug is ranked, even if the rankable filter would skip it.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, scored, strongest first, capped.
  const earlyScored = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .map((p) => ({ p, v: impliedValue(p, snapshot.as_of, cal, model) }))
    .sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const s of earlyScored) chosen.set(s.p.slug, s.p);

  const scored = [...chosen.values()].map((p) => ({ p, v: impliedValue(p, snapshot.as_of, cal, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      category_multiple: round4(s.v.multiple),
      category_peers: s.v.peers,
      global_multiple: round4(cal.global),
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A second chain to spread activity over, when the protocol names one. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** What one transaction costs on a chain, in the ranges those chains actually charge. */
function gasFor(chain: string): { label: string; usd: number } {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return { label: '$6 to $18 of ETH gas on Ethereum mainnet', usd: 12 };
  if (c === 'solana') return { label: 'under $0.10 of SOL fees on Solana', usd: 1 };
  if (['base', 'arbitrum', 'optimism', 'zksync era', 'linea', 'scroll', 'mantle', 'mode', 'blast'].includes(c)) {
    return { label: `about $0.10 to $0.60 of gas on ${chain}`, usd: 1 };
  }
  if (['bsc', 'polygon', 'avalanche', 'gnosis', 'fantom', 'sonic', 'berachain', 'monad'].includes(c)) {
    return { label: `about $0.05 to $0.50 of gas on ${chain}`, usd: 1 };
  }
  return { label: `about $1 to $3 of gas on ${chain}`, usd: 2 };
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's primary and secondary actions, in words a farmer can follow. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { primary: string; secondary: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const half = Math.max(25, Math.round(capital / 2));
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      primary: `Supply $${capital} of USDC to ${name} on ${chain}; if it offers borrowing, borrow $${half} against it once and repay within a week, so the wallet shows both sides of the market.`,
      secondary: `Move $${half} of the position to a second market ${name} lists (a different asset or chain) so activity is not one deposit in one pool.`,
    };
  }
  if (c.includes('dex') || c.includes('swap')) {
    return {
      primary: `Swap $${capital} of volume through ${name} on ${chain} across at least four separate days, in trades of $${Math.max(10, Math.round(capital / 5))} or more, rather than one large trade.`,
      secondary: `Add $${half} of two-sided liquidity to ${name}'s busiest pool and leave it for the full hold period.`,
    };
  }
  if (c.includes('yield') || c.includes('farm') || c.includes('curator') || c.includes('allocator')) {
    return {
      primary: `Deposit $${capital} into the ${name} vault on ${chain} with the largest TVL and hold the vault shares in the same wallet.`,
      secondary: `Split a second $${half} into a different ${name} vault or strategy, so the wallet carries two distinct positions.`,
    };
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) {
    return {
      primary: `Deposit $${capital} of USDC margin on ${name}, open one small hedged position (long one asset, short another of equal size) and close it after a day.`,
      secondary: `Repeat one small trade a week for four weeks; steady volume over time is what these protocols record, not one large trade.`,
    };
  }
  if (c.includes('rwa') || c.includes('real world')) {
    return {
      primary: `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it; RWA distributions and holder snapshots are taken from wallets that simply hold.`,
      secondary: `Hold through at least one full distribution or reporting cycle before moving the position.`,
    };
  }
  if (c.includes('stable')) {
    return {
      primary: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold the minted balance.`,
      secondary: `Use $${half} of the stable asset in one of the venues ${name} lists as a partner, so the wallet shows the asset in circulation.`,
    };
  }
  if (c.includes('privacy')) {
    return {
      primary: `Deposit $${capital} through ${name} on ${chain} in two separate transactions on different days, and withdraw to the same wallet later.`,
      secondary: `Repeat the deposit cycle once more after two weeks; consistent use, not size, is the visible signal.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      primary: `Buy $${capital} of cover from ${name} on ${chain} for the longest term offered and keep the policy to expiry.`,
      secondary: `Renew or extend the cover once before it lapses, so the wallet shows a continuing customer.`,
    };
  }
  if (c.includes('nft') || c.includes('gaming') || c.includes('game')) {
    return {
      primary: `Spend about $${half} inside ${name} on ${chain} on the items or entries it sells, across at least three separate days.`,
      secondary: `Complete the free starter tasks ${name} lists in its app before spending more; early-task completion is the cheapest signal it records.`,
    };
  }
  return {
    primary: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`,
    secondary: `Make a second, smaller deposit of $${half} two weeks later, so the wallet shows returning use rather than one visit.`,
  };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names: set up, the primary position, a second surface, a weekly cadence, the hold, the claim
 * check, and the exit.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const gas = gasFor(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(4, Math.round(hold / 7));
  const { primary, secondary } = actionsFor(p, capital, chain);
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet funded only with the $${capital + 25} this farm needs, and keep its seed phrase offline; never farm from a wallet that holds your main funds.`,
      cost: 'nothing to create, one funding transfer',
      time: '10 minutes',
    },
    {
      text: primary,
      cost: `$${capital} of capital, plus ${gas.label}`,
      time: '20 minutes to set up',
    },
    {
      text: second !== null
        ? `${secondary} ${p.name} also runs on ${second}: repeat the smaller position there if the gas is cheap, so the wallet is active on two chains.`
        : secondary,
      cost: `about $${Math.max(25, Math.round(capital / 2))} of capital, plus gas on that chain`,
      time: '15 minutes',
    },
    {
      text: `Keep a weekly cadence for ${weeks} weeks: one qualifying action a week on ${p.name} (a deposit, a swap, a borrow, a claim of rewards), each on a different day of the week.`,
      cost: `about $${gas.usd * 2} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the main position for at least ${hold} days without withdrawing, so the wallet appears in more than one weekly snapshot of ${p.name}'s users.`,
      cost: `the $${capital} stays in the position for the whole hold`,
      time: `${hold} days`,
    },
    {
      text: `Every Friday, check ${p.name}'s own announcements and points or rewards page, and claim only through links the protocol itself publishes; never pay a fee to claim an airdrop.`,
      cost: 'no fee to check',
      time: '5 minutes a week',
    },
    {
      text: `Log the wallet address, every transaction hash and the dates in a farm log; when you decide to exit, withdraw in two steps a week apart and keep the log, so the history stays provable.`,
      cost: `${gas.label} to withdraw`,
      time: '15 minutes to unwind',
    },
  ];
  return steps;
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's form for data.js: everything the page renders, farm plan included. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    category_peers: row.model.category_peers,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    watchlist: watchlist.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const cal = calibrate(snapshot, model);
  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watchlist.has(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: round4(cal.global),
    categories: cal.stats,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    pre_token_tvl_usd: board.reduce((sum, r) => sum + r.tvl_usd, 0),
    rows: board.map((r) => radarRow(r, watchlist)),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
