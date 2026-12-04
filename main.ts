// Dip Ledger — a buy-the-dip bot for the BTC Ledger bounty.
//
// The bot trades ETH, SOL and RAY against BTC on 15-minute candles. It holds
// at most one concentrated leg at a time: it buys a dip and rides it to a
// take-profit, and it stays flat when the trend is not with it.
//
// Entry (per asset, once per step at most):
//   - the close has dipped at least 1% below the highest close of the
//     previous 96 candles (24 hours), and has just ticked back up;
//   - the close sits above its 48-candle exponential moving average, so the
//     dip is a pullback inside an uptrend rather than a falling knife;
//   - the whole of total holdings goes in (one leg at a time).
//
// Exit (whichever comes first):
//   - take-profit at +4% from the fill price;
//   - stop-loss at -1.5% from the fill price;
//   - trailing stop at -3% from the best close since the fill;
//   - a 4% equity drawdown guard, which exits any open leg and resets
//     whenever the book is flat again.
// After an exit the asset rests for 24 steps (6 hours) before it may enter
// again, so one bad leg cannot be re-bought immediately.
//
// The bot keeps its own exact ledger (BigInt pBTC) mirroring the harness:
// cash, quantities, latest closes and pending orders, so the size it asks
// for is the size the harness will fill. Everything is deterministic: the
// same candles always give the same answers.

const ASSETS = ["ETH", "SOL", "RAY"] as const;
type Asset = (typeof ASSETS)[number];

const PBTC = 10n ** 12n;
const START_PBTC = PBTC;

// Strategy constants.
const LOOKBACK = 96; // candles defining the dip reference (24 hours)
const SLOW_LEN = 48; // EMA length for the trend filter
const DIP = 0.01; // buy a dip of at least 1% below the 96-bar high
const SIZE_PCT = 100; // one leg uses all of total holdings
const TAKE_PROFIT = 0.04;
const STOP_LOSS = 0.015;
const TRAIL = 0.03;
const GUARD = 0.04; // equity drawdown guard
const COOLDOWN = 24; // steps to rest an asset after an exit

const value = (qty: bigint, price: bigint): bigint => (qty * price) / PBTC;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

interface Pending {
  side: "buy" | "sell";
  amount: bigint; // a buy's spend (pBTC) or a sell's quantity
}

interface AssetState {
  closes: number[]; // closes in BTC per unit (floats, for signals only)
  emaSlow: number | null; // EMA of log closes
  pos: bigint; // quantity held, in 10^-12 units
  entry: number; // fill price of the open leg, BTC per unit
  peak: number; // best close since the fill, BTC per unit
  pend: Pending | null;
  cool: number;
}

const state = new Map<Asset, AssetState>();
for (const a of ASSETS) {
  state.set(a, { closes: [], emaSlow: null, pos: 0n, entry: 0, peak: 0, pend: null, cool: 0 });
}

let cash: bigint = START_PBTC;
const qty = new Map<Asset, bigint>(ASSETS.map((a) => [a, 0n]));
const latest = new Map<Asset, bigint>(ASSETS.map((a) => [a, 0n]));
let reservedBuy = 0n; // spend of buys still waiting to fill
let equityPeak: bigint = START_PBTC;

function equity(): bigint {
  let e = cash;
  for (const a of ASSETS) {
    const q = qty.get(a)!;
    if (q > 0n) e += value(q, latest.get(a)!);
  }
  return e;
}

/** Apply this asset's pending order at this candle's open (it filled just before this step). */
function applyFill(a: Asset, open: bigint): void {
  const s = state.get(a)!;
  const p = s.pend;
  if (p === null) return;
  if (p.side === "buy") {
    const q = (afterFee(p.amount) * PBTC) / open;
    if (q > 0n) {
      cash -= p.amount;
      qty.set(a, qty.get(a)! + q);
      s.pos += q;
      s.entry = Number(open) / Number(PBTC);
      s.peak = s.entry;
    }
    reservedBuy -= p.amount;
  } else {
    const proceeds = afterFee(value(p.amount, open));
    cash += proceeds;
    qty.set(a, qty.get(a)! - p.amount);
    s.pos -= p.amount;
    if (s.pos === 0n) {
      s.entry = 0;
      s.peak = 0;
    }
  }
  s.pend = null;
}

function sellAll(a: Asset, e: bigint): string {
  const s = state.get(a)!;
  const want = e; // SIZE is 100% of total holdings
  let q = (want * PBTC) / latest.get(a)!;
  if (q > qty.get(a)!) q = qty.get(a)!;
  s.pend = { side: "sell", amount: q };
  return `{"action":"sell","pct":100}`;
}

function decide(line: string): string {
  let cd: { asset: string; t: number; open: string; high: string; low: string; close: string; volume: string };
  try {
    cd = JSON.parse(line);
  } catch {
    return `{"action":"hold"}`;
  }
  if (!ASSETS.includes(cd.asset as Asset)) return `{"action":"hold"}`;
  const a = cd.asset as Asset;
  const s = state.get(a)!;
  const open = BigInt(cd.open);
  const close = BigInt(cd.close);

  applyFill(a, open);
  latest.set(a, close);
  const c = Number(close) / Number(PBTC);
  const prev = s.closes.length > 0 ? s.closes[s.closes.length - 1] : c;
  s.closes.push(c);
  if (s.cool > 0) s.cool -= 1;

  // Trend filter: EMA of log closes.
  const lc = Math.log(c);
  const alpha = 2 / (SLOW_LEN + 1);
  s.emaSlow = s.emaSlow === null ? lc : s.emaSlow + alpha * (lc - s.emaSlow);
  if (s.pos > 0n && c > s.peak) s.peak = c;

  const e = equity();
  const flat = ASSETS.every((x) => state.get(x)!.pos === 0n && state.get(x)!.pend === null);
  if (flat) equityPeak = e;
  else if (e > equityPeak) equityPeak = e;
  const drawdown = Number(equityPeak - e) / Number(equityPeak);

  // Drawdown guard: exit any open leg, then rest flat until the peak resets.
  if (s.pos > 0n && drawdown >= GUARD) return sellAll(a, e);

  // Entry: flat, rested, enough history, one leg at a time.
  if (s.pos === 0n && s.pend === null && s.cool === 0) {
    if (s.closes.length >= Math.max(SLOW_LEN, LOOKBACK) + 2) {
      const openLegs = ASSETS.filter((x) => state.get(x)!.pos > 0n).length;
      if (openLegs < 1) {
        const window = s.closes.slice(-LOOKBACK - 1, -1);
        const high = Math.max(...window);
        const dipped = c <= high * (1 - DIP);
        const uptrend = c >= Math.exp(s.emaSlow!);
        const bounced = c > prev;
        if (dipped && uptrend && bounced) {
          const spend = (e * BigInt(SIZE_PCT)) / 100n;
          if (spend > 0n && spend <= cash - reservedBuy) {
            s.pend = { side: "buy", amount: spend };
            reservedBuy += spend;
            return `{"action":"buy","pct":${SIZE_PCT}}`;
          }
        }
      }
    }
    return `{"action":"hold"}`;
  }

  // Exit: take-profit, stop-loss or trailing stop.
  if (s.pos > 0n && s.pend === null) {
    const stopped = c < s.entry * (1 - STOP_LOSS);
    const trailed = c < s.peak * (1 - TRAIL);
    const taken = c >= s.entry * (1 + TAKE_PROFIT);
    if (stopped || trailed || taken) {
      s.cool = COOLDOWN;
      return sellAll(a, e);
    }
  }

  return `{"action":"hold"}`;
}

// Read lines until stdin closes, answering each one before the next.
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buffer += chunk;
  let idx: number;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (line.length > 0) process.stdout.write(decide(line) + "\n");
  }
});
process.stdin.on("end", () => {
  const line = buffer.trim();
  if (line.length > 0) process.stdout.write(decide(line) + "\n");
});
