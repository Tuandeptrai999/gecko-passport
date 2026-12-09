# Gecko Passport

> **Your verified onchain reputation, stamped by real data.**
> Paste any Solana wallet address and get a passport — a 0–100 Passport Score, 10 stamps, priced holdings, and a recent-activity timeline — built entirely from live public data. No screenshots, no self-reported PnL, no API key required.

**Track:** AI Agents · **Hackathon:** CoinGecko x Superteam — Long Tail: A CoinGecko API Hackathon on Solana
**Build window:** 1–15 Dec 2026 · **Submission deadline:** 15 Dec 2026, 23:59 UTC · **Results:** 22 Dec 2026
**Live demo:** https://gecko-passport.vercel.app/ (also on GitHub Pages: https://tuandeptrai999.github.io/gecko-passport/)
**X (campaign account):** [@ericgudboy](https://x.com/ericgudboy)

## What it does

1. **Paste a Solana wallet** (or tap **Try a live wallet**, which finds a real active trader from a live trending pool's trades).
2. The app reads, live and in the browser:
   - SOL balance and SPL + Token-2022 holdings via the Solana public RPC,
   - live token prices via GeckoTerminal,
   - the live Solana trending-pools list via GeckoTerminal.
3. It issues a **passport**:
   - **Passport Score 0–100** and a rank: New Arrival → Explorer → Traveller → Scout → Legend.
   - **10 stamps**, each with its rule, its points, and the exact evidence that earned it — or the exact reason it was missed.
   - A **priced holdings list** (token, balance, price, value).
   - A **recent-activity timeline** (up to 100 recent transactions, each linked to Solscan).
   - A **Copy passport summary** button for sharing on X.
   - A **live trending board** (top 10 Solana trending pools, refreshed from the API).
4. Nothing is fabricated. If the API returns an error (for example a 429 rate limit), the page says so and offers **Retry** — it never invents a price, a balance, or a stamp.

## Demo

### Try it live (no install, no API key)

Open the live site: **https://gecko-passport.vercel.app/** (or https://tuandeptrai999.github.io/gecko-passport/ on GitHub Pages)

### Run it locally (no build step, no API key)

```bash
# 1. Clone / enter the repo
cd gecko-passport

# 2. (Optional) copy the example env file — the public tier needs no key
cp .env.example .env

# 3. Start the static server (Node 18+ only, no dependencies to install)
npm start
# or: node server/static.js

# 4. Open http://localhost:8080
```

### Try a live wallet

1. Open `https://gecko-passport.vercel.app/` (or `https://tuandeptrai999.github.io/gecko-passport/` on GitHub Pages, or `http://localhost:8080` if you are running it locally).
2. Click **Try a live wallet**. The app fetches a live trending pool, reads one of its recent trades, and uses that trader's wallet address.
3. Or paste any Solana address yourself (for example a wallet you own) and click **Issue passport**.
4. Watch the passport fill in: score, stamps, holdings, activity, trending board.

> The demo makes requests directly from your browser to the public GeckoTerminal API and the public Solana RPC. If you open the page many times in quick succession you may hit the public rate limit (~30 calls/min) — the page will show an honest error and a Retry button.

## Setup

| Requirement | Notes |
|---|---|
| Node.js 18+ | Only needed for `npm start` and `npm run poll`. The page itself is plain HTML + JS. |
| No API key | The public GeckoTerminal API and the public Solana RPC need no key. |
| No install step | `npm start` and `npm run poll` use Node built-ins only (`http`, `https`, `fs`). There are no npm dependencies. |

```bash
npm start   # serve public/ on http://localhost:8080
npm run poll  # run the 24/7 history poller (see below)
```

### Environment (optional)

See `.env.example`. All values are optional placeholders:

```bash
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
POLL_INTERVAL_MINUTES=10
# COINGECKO_API_KEY=   # not required for the public tier; never commit a real key
```

## How CoinGecko API is used

Data by CoinGecko API. Every number on the passport comes from one of these endpoints — CoinGecko data is the core of the product, not decoration.

| Endpoint | Used for |
|---|---|
| `GET https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?include=base_token,quote_token,dex` | Live trending board; checking whether a wallet holds a currently-trending token (Trending Hunter stamp); finding a live trader for "Try a live wallet". |
| `GET https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/{addresses}` | Live USD prices for the wallet's SPL / Token-2022 holdings, so holdings can be priced. |
| `GET https://api.geckoterminal.com/api/v2/simple/networks/solana/token_price/{address}` | Live SOL price (also used by `server/poll.js`). |
| `GET https://api.geckoterminal.com/api/v2/networks/{network}/pools/{pool_address}/trades` | Reading a recent real trade from a trending pool to discover a live wallet for the demo button. |

Attribution is shown in the page footer: **"Data by CoinGecko API"**.

## How Solana is used

- **Wallet lookup:** any Solana address can be pasted; the app never asks for a private key, seed, or signature.
- **Onchain data via the public Solana RPC** (`https://api.mainnet-beta.solana.com`):
  - `getBalance` — SOL balance.
  - `getSignaturesForAddress` (limit 100) — recent transaction history, used for the activity timeline and for the Seasoned Traveller / Active Trader stamps.
  - `getTokenAccountsByOwner` (Token Program + Token-2022 Program, `jsonParsed`) — SPL and Token-2022 holdings, used for the holdings list and the Diversified / Explorer stamps.
- **Solscan links:** every transaction in the timeline links to `https://solscan.io/tx/{signature}` so anyone can verify it independently.

## The 10 stamps

| Stamp | Points | Rule (evidence must come from the fetched data) |
|---|---|---|
| SOL Native | 5 | SOL balance > 0 |
| Seasoned Traveller | 15 | 100+ transactions in the fetched history |
| Active Trader | 10 | 10+ transactions in the last 7 days |
| Diamond Hands | 15 | Oldest fetched transaction is more than 90 days ago |
| Diversified | 10 | Holds 5+ distinct SPL / Token-2022 tokens |
| Trending Hunter | 15 | Holds a token that is on the live trending list right now |
| Long-Tail Scout | 10 | Holds a token with FDV below $1,000,000 (from GeckoTerminal) |
| Whale Watch | 10 | SOL balance of 10 SOL or more |
| Explorer | 5 | Holds at least one Token-2022 token |
| New Arrival | 5 | First fetched transaction is less than 30 days ago |

Passport Score = (points earned / 100) × 100. A stamp is only awarded when its rule is met by data actually returned by the APIs; otherwise the passport shows exactly why it was missed.

## 24/7 history engine (`server/poll.js`)

The browser demo is live on every load, but it has no memory when the page is closed. `server/poll.js` is the history engine that runs 24/7:

```bash
npm run poll
```

- Every 10 minutes it fetches the top 20 trending Solana pools and the SOL price (USD) and appends one run to `data/history.json`.
- `data/history.json` is git-ignored (it grows over time). `data/history.sample.json` is a small committed sample showing the exact shape of one run.
- Failed runs (for example a 429 rate limit or an RPC timeout) are logged honestly and do not fabricate rows.
- Run it on any always-on machine (a VPS, a home server, or a scheduled job) to keep history accumulating even when nobody has the page open.

## Project structure

```
gecko-passport/
├── README.md               # this file
├── package.json            # scripts: start, poll (no dependencies)
├── .env.example            # optional placeholders only — no real keys
├── .gitignore              # node_modules, .env, data/history.json
├── public/
│   ├── index.html          # single-page app (English)
│   └── app.js              # all client logic: RPC + GeckoTerminal calls,
│                           # scoring, stamps, escaping, error states
├── server/
│   ├── static.js           # zero-dependency static file server (port 8080)
│   └── poll.js             # 24/7 poller: trending pools + SOL price → data/history.json
└── data/
    └── history.sample.json # sample of one poll run (history.json itself is git-ignored)
```

## Limits of the public tier (honest)

- **Rate limits:** the public GeckoTerminal API allows roughly 30 calls/min. Rapid repeated use can return HTTP 429. The app surfaces this as an error with Retry instead of showing stale or fake data.
- **No verified wallet PnL on the public tier:** wallet PnL is a Pro/Analyst endpoint. That is why there is deliberately **no "profitable trader" stamp** in this project — a profitability claim cannot be verified from public data alone, and Gecko Passport never invents one.
- **Transaction history is capped at 100 signatures** in the browser demo (for speed and rate-limit safety), even though the RPC supports up to 1,000.
- **Token prices** come from GeckoTerminal `tokens/multi`; tokens with no pool/price data are shown with "price unavailable" rather than a guessed price.

## Submission checklist

- [x] Public GitHub repo with this README, `env.example` (no real keys), and "How CoinGecko API is used" / "How Solana is used" sections
- [x] Working demo: live at https://gecko-passport.vercel.app/ and https://tuandeptrai999.github.io/gecko-passport/ (or `npm start` → `http://localhost:8080` locally), paste a wallet or use "Try a live wallet"
- [x] CoinGecko API is core to the product; Solana wallet/onchain data is core to the product
- [x] Data attributed: "Data by CoinGecko API"
- [ ] Demo video (under 3 minutes, viewable by anyone with the link) — record the "Try a live wallet" flow
- [ ] Submit on Superteam Earn (Long Tail hackathon, AI Agents track) before **15 Dec 2026, 23:59 UTC**
- [ ] Post about it on X from **@ericgudboy**, tagging `@coingecko_api` and `@superteam`

## Licence

MIT — see `LICENSE` if added. Built during the Long Tail hackathon, 1–15 Dec 2026.
