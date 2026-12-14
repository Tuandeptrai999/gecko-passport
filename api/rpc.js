// Server-side Solana RPC proxy for Gecko Passport (Vercel function).
// Browser-direct getTokenAccountsByOwner is blocked/times out on public RPCs,
// so holdings reads go through here first; the client falls back to direct RPCs.
const UPSTREAMS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
  "https://public.rpc.solanavibestation.com"
];
const ALLOWED = new Set(["getTokenAccountsByOwner", "getBalance", "getSignaturesForAddress", "getHealth"]);

module.exports = async (req, res) => {
  if (req.method !== "POST") { res.status(405).json({ error: "POST only" }); return; }
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (!body || !ALLOWED.has(body.method)) { res.status(400).json({ error: "method not allowed" }); return; }
  const payload = JSON.stringify({ jsonrpc: "2.0", id: body.id || 1, method: body.method, params: body.params || [] });
  let lastError = "all upstreams failed";
  for (const url of UPSTREAMS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) { lastError = url + " HTTP " + r.status; continue; }
      const j = await r.json();
      if (j.error) { lastError = url + " " + (j.error.message || "rpc error"); continue; }
      res.status(200).json(j);
      return;
    } catch (e) { lastError = url + " " + (e.name || e.message || "failed"); }
  }
  res.status(502).json({ error: lastError });
};
