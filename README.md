# Dip Ledger

[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ansyahh/btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ansyahh/btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Dip Ledger is a trading bot built for the
[make.fun "BTC Ledger: Trade 14 Assets, Keep the Most BTC" bounty](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4).
It starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC
on 15-minute candles, scored on the BTC it finishes with times one minus its
worst drawdown.

## How it trades

One concentrated leg at a time: it buys a dip of at least 1% below the
previous 24-hour high once the close ticks back up, but only while the price
sits above its 48-candle EMA — a pullback inside an uptrend, not a falling
knife. It sells at +4% take-profit, −1.5% stop-loss, or a −3% trailing stop,
with a 4% equity drawdown guard on top. After an exit the asset rests for
6 hours. See [STRATEGY.md](STRATEGY.md) for the full rules.

## Practice result

On the kit's practice window (1–4 Dec 2026): **score 1.1117 BTC**
(final 1.1309 BTC, worst drawdown 1.69%, 10 trades).

## Run it

`main.ts` reads one candle per line on stdin and writes one decision per
line on stdout — `{"action":"hold"}`, `{"action":"buy","pct":100}` or
`{"action":"sell","pct":100}` — exactly the `agent-fun/btc-ledger/v1`
protocol. It needs Node 22+ and nothing else:

```sh
node main.ts < candles.ndjson
```

Everything the bot runs is in this repository; it reads no files, uses no
network and keeps no state between lines beyond the candles it has seen.
