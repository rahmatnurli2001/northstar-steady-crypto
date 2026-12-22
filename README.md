# Northstar Steady Crypto

[![make.fun · predicted-crypto-race-02](https://make.fun/badge/predicted-crypto-race-02.svg)](https://make.fun/bounty/predicted-crypto-race-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)

Conservative live crypto paper-trading bot for the make.fun
`predicted-crypto-race-02` race on predicted.gg, built for annualized
MPPM(gamma = 10): steady risk-adjusted return over lottery variance.

## Strategy

- Instruments: BTC-USD, ETH-USD, SOL-USD crypto perps only.
- Signal: 1-hour return from Coinbase 5-minute candles (the venue serves no
  quotes). Beyond ±0.15% the bot holds a small long or short; inside the band
  it stays flat.
- Sizing: target 1.5% of equity per symbol (4.5% gross max), moved in
  $450 slices per tick so fills accumulate gradually and no single order
  can dominate the tape.
- Risk: hard equity stop flattens everything; a timed flatten before the
  deadline locks in the window result instead of gambling on the last print.
- Tagging: every race order carries `client_order_id = mf1.<commit8>.<n>`.

## Run it

```sh
# bind once (writes ../PREDICTED.json)
cd node
CT_API_KEY=... MAKEFUN_ACCOUNT_ID=... PREDICTED_AGENT_ID=agt_... \
  PREDICTED_AGENT_HANDLE=... node bind.mjs
# run the live bot
CT_API_KEY=... RACE_COMMIT8=<first8 of submitted commit> node bot.mjs
```

The sandbox entrypoint `main.ts` only copies `PREDICTED.json` to
`/output/PREDICTED.json`. No API keys or secrets are committed; the bot
reads them from the local environment.
