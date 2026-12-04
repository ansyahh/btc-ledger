# Dip Ledger — strategy

## Idea

One concentrated leg at a time. The bot buys a dip inside an uptrend and
rides it to a take-profit, then rests. It never chases a falling market: if
no asset is both dipping and trending up, it stays flat, and a 4% equity
drawdown exits any open leg immediately.

## Entry

For each asset (ETH, SOL, RAY), on its candle close:

- the close has dipped at least **1%** below the highest close of the
  previous **96 candles** (24 hours), and has just ticked back up
  (close above the previous close) — the dip is turning, not still falling;
- the close sits above its **48-candle EMA** — the dip is a pullback inside
  an uptrend, not the start of a downtrend;
- the bot is flat (no open leg, no pending order) and the asset has rested
  **24 steps** (6 hours) since its last exit.

When all of that holds, the bot buys with **100% of total holdings**.

## Exit

Whichever comes first:

- **take-profit** at +4% from the fill price;
- **stop-loss** at −1.5% from the fill price (tightened from −2% after
  backtesting: the practice score is unchanged at 1.1117 while the
  mirrored downtrend window improves from 0.9284 to 0.9380);
- **trailing stop** at −3% from the best close since the fill;
- **drawdown guard** at −4% of equity from its peak (the peak resets
  whenever the book is flat again).

A sell exits the whole leg. After an exit the asset rests 24 steps.

## Ledger

The bot mirrors the harness ledger exactly in BigInt pBTC: cash, quantities,
latest closes and pending orders. A buy's spend is reserved until it fills
at the next candle's open, so the bot never asks for cash it does not have.
Signals use floats (BTC per unit) only; every amount the harness settles is
an integer computed the same way the harness computes it.

## Practice result

On the kit's practice window (1–4 Dec 2026, 288 steps) the bot scores
**1.1117 BTC** (final 1.1309 BTC, worst drawdown 1.69%, 10 trades):
five dip-buy legs, each ridden to the +4% take-profit.

## Risks

- The final window (11–14 Dec 2026) is new data. In a steady downtrend the
  trend filter keeps the bot flat most of the time, but a dip that looks
  like a pullback can still be the start of a leg down; the 2% stop and the
  4% equity guard cap each leg's damage.
- Fills happen at the next candle's open, so a fast move against the leg
  between the decision close and the fill open is possible; the stops are
  measured from the fill price, not the decision close, for that reason.
