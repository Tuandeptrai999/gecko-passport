// Gecko Passport — 24/7 history engine.
// Every POLL_INTERVAL_MINUTES (default 10) this poller fetches:
//   * the top 20 trending Solana pools from GeckoTerminal (public, no key)
//   * the live SOL price in USD from GeckoTerminal
// and appends one run to data/history.json, so history keeps accumulating
// even when nobody has the page open.
// Usage: npm run poll   (run on any always-on machine: VPS, home server, cron job)
// No npm dependencies — Node 18+ built-ins only (https, fs, path).
// Failed runs (e.g. HTTP 429 rate limit) are logged honestly and do NOT
// fabricate rows.
'use strict';

const https = require('https');
const fs = require('fs');
const path = require('path');

const INTERVAL_MIN = parseInt(process.env.POLL_INTERVAL_MINUTES || '10', 10) || 10;
const DATA_FILE = path.join(__dirname, '..', 'data', 'history.json');
const GECKO = 'https://api.geckoterminal.com/api/v2';
const SOL_MINT = 'So11111111111111111111111111111111111111112';

function getJson(url, attempt) {
  attempt = attempt || 1;
  return new Promise((resolve, reject) => {
    // Hard timeout: destroys the request after 15s no matter what, even if
    // data is trickling in slowly (the socket 'timeout' event alone does not
    // fire while a response is still streaming). One retry, then give up.
    const req = https.get(url, { headers: { Accept: 'application/json' } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        clearTimeout(hardTimer);
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error('HTTP ' + res.statusCode + ' from ' + url));
          return;
        }
        try { resolve(JSON.parse(body)); } catch (e) { reject(new Error('Invalid JSON from ' + url + ': ' + e.message)); }
      });
    });
    const hardTimer = setTimeout(() => {
      req.destroy(new Error('Timeout after 15s fetching ' + url));
    }, 15000);
    req.on('error', (err) => {
      clearTimeout(hardTimer);
      if (attempt < 2) {
        console.log('Retrying ' + url + ' after error: ' + err.message);
        setTimeout(() => { getJson(url, attempt + 1).then(resolve, reject); }, 3000);
      } else { reject(err); }
    });
  });
}

function loadHistory() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.runs)) return parsed;
  } catch (e) { /* file does not exist yet — start fresh */ }
  return { generated_by: 'server/poll.js — Gecko Passport history engine', runs: [] };
}

async function pollOnce() {
  const startedAt = new Date().toISOString();
  try {
    const [trending, solPrice] = await Promise.all([
      getJson(GECKO + '/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1'),
      getJson(GECKO + '/simple/networks/solana/token_price/' + SOL_MINT),
    ]);
    const pools = (trending.data || []).slice(0, 20).map((p) => {
      const a = p.attributes || {};
      return {
        pool_address: a.address || p.id,
        name: a.name || null,
        price_usd: a.base_token_price_usd ? parseFloat(a.base_token_price_usd) : null,
        reserve_in_usd: a.reserve_in_usd ? parseFloat(a.reserve_in_usd) : null,
        volume_h24_usd: a.volume_usd && a.volume_usd.h24 ? parseFloat(a.volume_usd.h24) : null,
        price_change_h24: a.price_change_percentage && a.price_change_percentage.h24 ? parseFloat(a.price_change_percentage.h24) : null,
        pool_created_at: a.pool_created_at || null,
      };
    });
    const sol = solPrice.data && solPrice.data.attributes && solPrice.data.attributes.token_prices
      ? parseFloat(solPrice.data.attributes.token_prices[SOL_MINT])
      : null;

    const history = loadHistory();
    history.runs.push({ timestamp: startedAt, status: 'ok', sol_price_usd: sol, pools });
    // Keep the file bounded: retain the most recent 10,000 runs (~69 days at 10-min cadence).
    if (history.runs.length > 10000) history.runs = history.runs.slice(-10000);
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(history, null, 2) + '\n');
    console.log('[' + startedAt + '] ok — ' + pools.length + ' pools stored, SOL $' + sol);
  } catch (e) {
    // Honest failure: log it, store nothing fabricated.
    console.error('[' + startedAt + '] poll failed: ' + e.message);
    const history = loadHistory();
    history.runs.push({ timestamp: startedAt, status: 'partial', error: e.message, sol_price_usd: null, pools: [] });
    try {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
      fs.writeFileSync(DATA_FILE, JSON.stringify(history, null, 2) + '\n');
    } catch (writeErr) { console.error('Could not write history file: ' + writeErr.message); }
  }
}

console.log('Gecko Passport poller started — every ' + INTERVAL_MIN + ' minute(s). Press Ctrl+C to stop.');
pollOnce();
setInterval(pollOnce, INTERVAL_MIN * 60 * 1000);
