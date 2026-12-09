// Gecko Passport — client logic.
// All data comes from public APIs, in the browser, with no API key:
//   * GeckoTerminal (CoinGecko onchain API): https://api.geckoterminal.com/api/v2
//   * Solana public RPC: https://api.mainnet-beta.solana.com
// Nothing is fabricated: if an API call fails (e.g. HTTP 429 rate limit),
// the UI shows an honest error and a Retry button instead of invented data.
// Every string that comes from an API is escaped before it is rendered.

'use strict';

var GECKO_BASE = 'https://api.geckoterminal.com/api/v2';
var RPC_URL = 'https://api.mainnet-beta.solana.com';
var SOL_MINT = 'So11111111111111111111111111111111111111112';
var TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
var TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
var LAMPORTS_PER_SOL = 1000000000;

var $ = function (id) { return document.getElementById(id); };
var statusEl = $('status');
var retryWrap = $('retryWrap');
var lastAddress = null;

/* ---------- safety: escape every API string before rendering ---------- */
function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function fmtUsd(n) {
  if (n == null || !isFinite(n)) return '—';
  return '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : 2 });
}
function fmtNum(n, digits) {
  if (n == null || !isFinite(n)) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: digits == null ? 2 : digits });
}
function shortAddr(a) { return a ? a.slice(0, 4) + '…' + a.slice(-4) : '—'; }
function setStatus(msg, isError) {
  statusEl.textContent = msg;
  statusEl.className = 'status' + (isError ? ' error' : '');
}

/* ---------- fetch helpers with timeout and honest errors ---------- */
async function fetchJson(url, timeoutMs) {
  var ctrl = new AbortController();
  var t = setTimeout(function () { ctrl.abort(); }, timeoutMs || 15000);
  try {
    var res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) {
      var err = new Error('Request failed: HTTP ' + res.status + ' from ' + url);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally { clearTimeout(t); }
}
async function rpc(method, params) {
  var res = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: method, params: params })
  });
  if (!res.ok) throw new Error('Solana RPC failed: HTTP ' + res.status);
  var json = await res.json();
  if (json.error) throw new Error('Solana RPC error: ' + json.error.message);
  return json.result;
}
function isSolanaAddress(a) {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a || '');
}

/* ---------- stamps: rule, points, and evidence from real data only ---------- */
var STAMPS = [
  { id: 'sol-native', name: 'SOL Native', points: 5, desc: 'SOL balance above 0.',
    check: function (c) { return c.solBalance > 0 ? 'SOL balance is ' + c.solBalance.toFixed(4) + ' SOL.' : 'SOL balance is 0.'; } },
  { id: 'seasoned', name: 'Seasoned Traveller', points: 15, desc: '100+ transactions in the fetched history.',
    check: function (c) { return c.txCount >= 100 ? c.txCount + ' transactions fetched.' : 'Only ' + c.txCount + ' transactions fetched (need 100).'; } },
  { id: 'active', name: 'Active Trader', points: 10, desc: '10+ transactions in the last 7 days.',
    check: function (c) { return c.recent7d >= 10 ? c.recent7d + ' transactions in the last 7 days.' : 'Only ' + c.recent7d + ' transactions in the last 7 days (need 10).'; } },
  { id: 'diamond', name: 'Diamond Hands', points: 15, desc: 'Oldest fetched transaction is more than 90 days old.',
    check: function (c) { return c.oldestDays != null && c.oldestDays > 90 ? 'Oldest fetched transaction is ' + c.oldestDays + ' days old.' : 'Oldest fetched transaction is ' + (c.oldestDays == null ? 'unknown' : c.oldestDays + ' days old') + ' (need more than 90 days).'; } },
  { id: 'diversified', name: 'Diversified', points: 10, desc: 'Holds 5+ distinct SPL / Token-2022 tokens.',
    check: function (c) { return c.distinctTokens >= 5 ? 'Holds ' + c.distinctTokens + ' distinct tokens.' : 'Holds ' + c.distinctTokens + ' distinct tokens (need 5).'; } },
  { id: 'trending', name: 'Trending Hunter', points: 15, desc: 'Holds a token that is on the live trending list right now.',
    check: function (c) { return c.trendingHeld.length ? 'Holds trending token(s): ' + c.trendingHeld.join(', ') + '.' : 'None of the held tokens are on the live trending list right now.'; } },
  { id: 'longtail', name: 'Long-Tail Scout', points: 10, desc: 'Holds a token with FDV below $1,000,000.',
    check: function (c) { return c.lowFdv.length ? 'Low-FDV holding(s): ' + c.lowFdv.join(', ') + '.' : 'No held token with a known FDV below $1,000,000 was found.'; } },
  { id: 'whale', name: 'Whale Watch', points: 10, desc: 'SOL balance of 10 SOL or more.',
    check: function (c) { return c.solBalance >= 10 ? 'SOL balance is ' + c.solBalance.toFixed(4) + ' SOL.' : 'SOL balance is ' + c.solBalance.toFixed(4) + ' SOL (need 10).'; } },
  { id: 'explorer', name: 'Explorer', points: 5, desc: 'Holds at least one Token-2022 token.',
    check: function (c) { return c.token2022Count > 0 ? 'Holds ' + c.token2022Count + ' Token-2022 account(s).' : 'No Token-2022 holdings found.'; } },
  { id: 'new-arrival', name: 'New Arrival', points: 5, desc: 'First fetched transaction is less than 30 days ago.',
    check: function (c) { return c.oldestDays != null && c.oldestDays < 30 ? 'First fetched transaction is ' + c.oldestDays + ' days old.' : 'First fetched transaction is ' + (c.oldestDays == null ? 'unknown' : c.oldestDays + ' days old') + ' (need less than 30 days).'; } }
];
function rankFor(score) {
  if (score >= 80) return 'Legend';
  if (score >= 60) return 'Scout';
  if (score >= 40) return 'Traveller';
  if (score >= 20) return 'Explorer';
  return 'New Arrival';
}
function renderCatalogue() {
  $('catalogue').innerHTML = STAMPS.map(function (s) {
    return '<div class="stamp"><div class="t">' + esc(s.name) + '</div>' +
      '<div class="p">' + s.points + ' points</div><div class="e">' + esc(s.desc) + '</div></div>';
  }).join('');
}

/* ---------- trending board ---------- */
async function loadTrending() {
  try {
    var json = await fetchJson(GECKO_BASE + '/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1');
    var pools = (json.data || []).slice(0, 10);
    if (!pools.length) { $('trending').innerHTML = '<p class="muted">No trending pools returned.</p>'; return []; }
    $('trendUpdated').textContent = 'Updated ' + new Date().toLocaleTimeString() + '.';
    $('trending').innerHTML = '<table><thead><tr><th>Pool</th><th>Price (USD)</th><th>24h</th><th>Liquidity</th><th>Volume 24h</th></tr></thead><tbody>' +
      pools.map(function (p) {
        var a = p.attributes || {};
        var inc = (p.relationships && p.relationships.base_token && p.relationships.base_token.data) || {};
        return '<tr><td>' + esc(a.name || p.id) + '</td><td>' + fmtUsd(a.base_token_price_usd) + '</td><td>' +
          esc(a.price_change_percentage ? a.price_change_percentage.h24 : '—') + '%</td><td>' +
          fmtUsd(a.reserve_in_usd) + '</td><td>' + fmtUsd(a.volume_usd ? a.volume_usd.h24 : null) + '</td></tr>';
      }).join('') + '</tbody></table>';
    // Return base token ids (solana_<mint>) for the Trending Hunter stamp.
    return pools.map(function (p) {
      var rel = p.relationships && p.relationships.base_token && p.relationships.base_token.data;
      return rel && rel.id ? String(rel.id).replace(/^solana_/, '') : null;
    }).filter(Boolean);
  } catch (e) {
    $('trending').innerHTML = '<p class="status error">Could not load trending pools: ' + esc(e.message) +
      '. This is usually a public rate limit (HTTP 429) — please retry in a minute.</p>';
    return [];
  }
}

/* ---------- issue a passport ---------- */
async function issuePassport(address) {
  if (!isSolanaAddress(address)) {
    setStatus('That does not look like a Solana address (32–44 base58 characters).', true);
    return;
  }
  lastAddress = address;
  $('issueBtn').disabled = true; $('demoBtn').disabled = true;
  retryWrap.classList.add('hidden');
  $('passport').classList.add('hidden');
  setStatus('Fetching SOL balance from the Solana RPC…');
  try {
    // 1. SOL balance
    var balance = await rpc('getBalance', [address]);
    var solBalance = (balance.value || 0) / LAMPORTS_PER_SOL;

    // 2. Recent signatures (capped at 100 for speed / rate-limit safety)
    setStatus('Fetching recent transactions (up to 100)…');
    var sigs = await rpc('getSignaturesForAddress', [address, { limit: 100 }]);
    var nowSec = Math.floor(Date.now() / 1000);
    var recent7d = sigs.filter(function (s) { return s.blockTime && (nowSec - s.blockTime) < 7 * 86400; }).length;
    var oldestDays = null;
    if (sigs.length) {
      var oldest = sigs[sigs.length - 1];
      if (oldest.blockTime) oldestDays = Math.floor((nowSec - oldest.blockTime) / 86400);
    }

    // 3. Token accounts: SPL + Token-2022, jsonParsed
    setStatus('Fetching SPL and Token-2022 holdings…');
    var holdings = [];
    var token2022Count = 0;
    for (var k = 0; k < 2; k++) {
      var program = k === 0 ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM;
      var accs = await rpc('getTokenAccountsByOwner', [address, { programId: program }, { encoding: 'jsonParsed' }]);
      (accs.value || []).forEach(function (acc) {
        var info = acc.account && acc.account.data && acc.account.data.parsed && acc.account.data.parsed.info;
        if (!info || !info.tokenAmount) return;
        var amt = parseFloat(info.tokenAmount.uiAmount);
        if (!amt || amt <= 0) return;
        if (k === 1) token2022Count++;
        holdings.push({ mint: info.mint, amount: amt, decimals: info.tokenAmount.decimals, is2022: k === 1 });
      });
    }
    // De-duplicate by mint (a wallet can hold the same mint in several accounts).
    var byMint = {};
    holdings.forEach(function (h) {
      if (!byMint[h.mint]) byMint[h.mint] = { mint: h.mint, amount: 0, is2022: h.is2022 };
      byMint[h.mint].amount += h.amount;
      byMint[h.mint].is2022 = byMint[h.mint].is2022 || h.is2022;
    });
    holdings = Object.keys(byMint).map(function (m) { return byMint[m]; });

    // 4. Live prices + FDV for holdings (first 20 mints, to respect rate limits)
    setStatus('Pricing holdings live via GeckoTerminal…');
    var priceMap = {}, fdvMap = {}, nameMap = {};
    var mints = holdings.slice(0, 20).map(function (h) { return h.mint; });
    if (mints.length) {
      var multi = await fetchJson(GECKO_BASE + '/networks/solana/tokens/multi/' + mints.join(','));
      (multi.data || []).forEach(function (t) {
        var a = t.attributes || {};
        var id = String(t.id || '').replace(/^solana_/, '');
        priceMap[id] = parseFloat(a.price_usd);
        if (a.fdv_usd != null) fdvMap[id] = parseFloat(a.fdv_usd);
        if (a.name) nameMap[id] = a.name;
      });
    }
    holdings.forEach(function (h) {
      h.priceUsd = priceMap[h.mint];
      h.valueUsd = h.priceUsd ? h.amount * h.priceUsd : null;
      h.fdvUsd = fdvMap[h.mint];
      h.name = nameMap[h.mint];
    });

    // 5. Live trending list, for the Trending Hunter stamp
    setStatus('Checking the live trending list…');
    var trendingMints = await loadTrending();
    var trendingSet = {};
    trendingMints.forEach(function (m) { trendingSet[m] = true; });

    // 6. Score the stamps from the real data only
    var ctx = {
      solBalance: solBalance, txCount: sigs.length, recent7d: recent7d, oldestDays: oldestDays,
      distinctTokens: holdings.length, token2022Count: token2022Count,
      trendingHeld: holdings.filter(function (h) { return trendingSet[h.mint]; }).map(function (h) { return h.name || shortAddr(h.mint); }),
      lowFdv: holdings.filter(function (h) { return h.fdvUsd != null && h.fdvUsd < 1000000; }).map(function (h) { return (h.name || shortAddr(h.mint)) + ' (FDV ' + fmtUsd(h.fdvUsd) + ')'; })
    };
    var results = STAMPS.map(function (s) {
      var evidence = s.check(ctx);
      // A stamp is earned only when its check function reports a passing fact.
      // The check strings above are written so a passing result starts with a
      // positive statement; to stay explicit we re-evaluate the rule here.
      var earned = false;
      if (s.id === 'sol-native') earned = ctx.solBalance > 0;
      if (s.id === 'seasoned') earned = ctx.txCount >= 100;
      if (s.id === 'active') earned = ctx.recent7d >= 10;
      if (s.id === 'diamond') earned = ctx.oldestDays != null && ctx.oldestDays > 90;
      if (s.id === 'diversified') earned = ctx.distinctTokens >= 5;
      if (s.id === 'trending') earned = ctx.trendingHeld.length > 0;
      if (s.id === 'longtail') earned = ctx.lowFdv.length > 0;
      if (s.id === 'whale') earned = ctx.solBalance >= 10;
      if (s.id === 'explorer') earned = ctx.token2022Count > 0;
      if (s.id === 'new-arrival') earned = ctx.oldestDays != null && ctx.oldestDays < 30;
      return { stamp: s, earned: earned, evidence: evidence };
    });
    var points = results.reduce(function (sum, r) { return sum + (r.earned ? r.stamp.points : 0); }, 0);
    var score = Math.round(points); // total possible points = 100

    // 7. Render
    $('passportAddr').textContent = address;
    $('scoreNum').textContent = score;
    $('rank').textContent = rankFor(score);
    $('scoreDetail').textContent = points + ' / 100 stamp points';
    $('solBal').textContent = solBalance.toFixed(4) + ' SOL';
    $('txCount').textContent = String(sigs.length);
    $('stamps').innerHTML = results.map(function (r) {
      return '<div class="stamp' + (r.earned ? ' earned' : '') + '"><div class="t">' + (r.earned ? '✅ ' : '○ ') + esc(r.stamp.name) + '</div>' +
        '<div class="p">' + r.stamp.points + ' points' + (r.earned ? ' — earned' : ' — missed') + '</div>' +
        '<div class="e">' + esc(r.evidence) + '</div></div>';
    }).join('');
    $('holdings').innerHTML = holdings.length
      ? '<table><thead><tr><th>Token</th><th>Balance</th><th>Price</th><th>Value</th></tr></thead><tbody>' +
        holdings.slice(0, 20).map(function (h) {
          return '<tr><td>' + esc(h.name || shortAddr(h.mint)) + '<br><span class="mono">' + esc(h.mint) + '</span>' + (h.is2022 ? '<br><span class="muted">Token-2022</span>' : '') + '</td><td>' + fmtNum(h.amount, 4) + '</td><td>' + fmtUsd(h.priceUsd) + '</td><td>' + fmtUsd(h.valueUsd) + '</td></tr>';
        }).join('') + '</tbody></table><p class="muted">Showing up to 20 holdings. Tokens with no price data show “—” instead of a guessed price.</p>'
      : '<p class="muted">No SPL / Token-2022 holdings with a balance above 0 were found for this wallet.</p>';
    $('activity').innerHTML = sigs.length
      ? '<table><thead><tr><th>Signature</th><th>Date</th></tr></thead><tbody>' +
        sigs.slice(0, 20).map(function (s) {
          var d = s.blockTime ? new Date(s.blockTime * 1000).toLocaleString() : 'Unknown time';
          return '<tr><td class="mono"><a href="https://solscan.io/tx/' + esc(s.signature) + '" target="_blank" rel="noopener">' + esc(shortAddr(s.signature)) + '</a></td><td>' + esc(d) + '</td></tr>';
        }).join('') + '</tbody></table><p class="muted">Showing the 20 most recent of ' + sigs.length + ' fetched transactions. Verify any of them on Solscan.</p>'
      : '<p class="muted">No transactions were returned for this wallet.</p>';

    $('passport').classList.remove('hidden');
    $('copyBtn').classList.remove('hidden');
    setStatus('Passport issued from live data — ' + score + ' / 100, rank ' + rankFor(score) + '.');
    window.__passportSummary = 'Gecko Passport for ' + address + ': ' + score + '/100 (' + rankFor(score) + '). ' +
      'SOL ' + solBalance.toFixed(4) + ', ' + holdings.length + ' token holding(s), ' + sigs.length + ' tx fetched. ' +
      'Stamps earned: ' + results.filter(function (r) { return r.earned; }).map(function (r) { return r.stamp.name; }).join(', ') + '. Data by CoinGecko API.';
  } catch (e) {
    setStatus('Could not issue a passport: ' + e.message + ' — please wait a minute and retry. No data was fabricated.', true);
    retryWrap.classList.remove('hidden');
  } finally {
    $('issueBtn').disabled = false; $('demoBtn').disabled = false;
  }
}

/* ---------- demo: discover a real live wallet from a trending pool ---------- */
async function tryLiveWallet() {
  setStatus('Finding a live trader from a trending pool…');
  $('demoBtn').disabled = true;
  try {
    var json = await fetchJson(GECKO_BASE + '/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1');
    var pool = json.data && json.data[0];
    if (!pool) throw new Error('No trending pools were returned.');
    var poolAddress = pool.attributes.address;
    var trades = await fetchJson(GECKO_BASE + '/networks/solana/pools/' + poolAddress + '/trades?page=1');
    var trade = (trades.data || []).find(function (t) { return t.attributes && t.attributes.tx_from_address; });
    if (!trade) throw new Error('No trades with a wallet address were returned for that pool.');
    var wallet = trade.attributes.tx_from_address;
    $('wallet').value = wallet;
    setStatus('Found a live trader from pool ' + (pool.attributes.name || poolAddress) + ' — issuing their passport…');
    await issuePassport(wallet);
  } catch (e) {
    setStatus('Could not find a live wallet: ' + e.message + ' — please paste a wallet address yourself.', true);
    retryWrap.classList.remove('hidden');
  } finally { $('demoBtn').disabled = false; }
}

/* ---------- wiring ---------- */
$('issueBtn').addEventListener('click', function () { issuePassport($('wallet').value.trim()); });
$('demoBtn').addEventListener('click', tryLiveWallet);
$('retryBtn').addEventListener('click', function () {
  retryWrap.classList.add('hidden');
  if (lastAddress) issuePassport(lastAddress); else loadTrending();
});
$('copyBtn').addEventListener('click', function () {
  var text = window.__passportSummary || '';
  function done() { setStatus('Passport summary copied.'); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () { setStatus('Copy failed — select the summary text manually.', true); });
  } else { setStatus('Clipboard is not available in this browser.', true); }
});
$('wallet').addEventListener('keydown', function (e) { if (e.key === 'Enter') issuePassport($('wallet').value.trim()); });

renderCatalogue();
loadTrending();
