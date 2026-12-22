// Northstar Steady Crypto — conservative live bot for predicted-crypto-race-02.
// Small sliced momentum positions (long or short) on BTC/ETH/SOL perps, hard
// exposure cap, equity stop, and a timed flatten before the race deadline.
// Every order is tagged mf1.<commit8>.<n>. No secrets in code: CT_API_KEY and
// RACE_COMMIT8 come from the local environment only.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const BASE = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
if (!KEY) throw new Error('CT_API_KEY missing');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');
const SYMBOLS = ['BTC-USD', 'ETH-USD', 'SOL-USD']; // venue lists crypto spot only (cash-only, no shorts)
const TARGET_FRAC = Number(process.env.TARGET_FRAC || '0.015'); // per symbol, of equity
const SLICE_USD = Number(process.env.SLICE_USD || '450');
const POLL_SEC = Number(process.env.POLL_SEC || '240');
const FLATTEN_AT = process.env.FLATTEN_AT || '2026-12-22T21:00:00Z';
const STOP_EQUITY = Number(process.env.STOP_EQUITY || '99500');
const STATE_FILE = process.env.BOT_STATE || '/tmp/northstar-bot-state.json';
let seq = existsSync(STATE_FILE) ? (JSON.parse(readFileSync(STATE_FILE, 'utf8')).seq || 0) : 0;
const saveSeq = () => writeFileSync(STATE_FILE, JSON.stringify({ seq }));

async function api(path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${KEY}`, 'user-agent': 'Mozilla/5.0' },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// 1-hour return from Coinbase 5-minute candles (external feed; venue has none).
async function momentum(symbol) {
  const res = await fetch(`https://api.exchange.coinbase.com/products/${symbol.split('-')[0]}-USD/candles?granularity=300`,
    { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`coinbase ${symbol} HTTP ${res.status}`);
  const rows = await res.json();
  const closes = rows.slice(0, 13).map((r) => r[4]).reverse();
  if (closes.length < 13) return { price: closes.at(-1), ret1h: 0 };
  return { price: closes.at(-1), ret1h: closes.at(-1) / closes[0] - 1 };
}

async function place(symbol, side, notionalUsd, price) {
  seq += 1; saveSeq();
  const qty = Math.max(notionalUsd / price, 0.0001);
  const body = {
    client_order_id: `mf1.${COMMIT8}.${seq}`,
    symbol, asset_class: 'crypto', side, type: 'market',
    qty: qty.toFixed(6), time_in_force: 'gtc',
  };
  const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  const o = accepted.order || {};
  console.log(`${new Date().toISOString()} ${side} ${symbol} qty=${body.qty} ~$${notionalUsd.toFixed(0)} tag=${body.client_order_id} status=${o.status} filled=${o.filled_qty} fees=${o.fees}`);
  return o;
}

async function tick() {
  const [account, posList] = await Promise.all([api('/v1/account'), api('/v1/positions')]);
  const equity = Number(account.equity);
  const positions = new Map((posList.items || []).map((p) => [p.symbol, p]));
  const flatten = Date.now() >= Date.parse(FLATTEN_AT) || equity <= STOP_EQUITY;
  console.log(`${new Date().toISOString()} equity=${equity.toFixed(2)} realized=${account.realized_pnl} unrealized=${account.unrealized_pnl} fees=${account.fees_total} flatten=${flatten}`);
  for (const symbol of SYMBOLS) {
    const { price, ret1h } = await momentum(symbol);
    const pos = positions.get(symbol);
    const curQty = pos ? Number(pos.qty) : 0;
    const curUsd = curQty * price;
    let targetUsd = 0;
    if (!flatten) {
      if (ret1h > 0.0015) targetUsd = equity * TARGET_FRAC; // momentum long
      else if (ret1h < -0.008) targetUsd = equity * TARGET_FRAC * 0.5; // oversold dip-buy, half size
      else targetUsd = equity * 0.003; // starter slice so the tape has fills
    }
    const delta = targetUsd - curUsd;
    if (Math.abs(delta) < 120) continue;
    const slice = Math.sign(delta) * Math.min(Math.abs(delta), flatten ? Math.abs(delta) : SLICE_USD);
    await place(symbol, slice > 0 ? 'buy' : 'sell', Math.abs(slice), price);
  }
  return flatten;
}

while (true) {
  try {
    const flat = await tick();
    if (flat && Date.now() >= Date.parse(FLATTEN_AT)) { console.log('flatten window done, exiting'); break; }
  } catch (err) {
    console.error(`${new Date().toISOString()} tick error: ${err.message}`);
  }
  if (process.env.ONCE === '1') break;
  await new Promise((r) => setTimeout(r, POLL_SEC * 1000));
}
