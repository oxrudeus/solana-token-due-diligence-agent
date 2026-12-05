// Solana Token Due-Diligence Agent
// Core data: CoinGecko REST API. Cross-check: Solana JSON-RPC.
// Every figure in the memo carries the endpoint it came from.

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const isMintAddress = (s) => BASE58.test(String(s || '').trim());

function cgConfig(env = process.env) {
  const plan = (env.COINGECKO_API_PLAN || 'pro').toLowerCase();
  return plan === 'demo'
    ? { base: 'https://api.coingecko.com/api/v3', header: 'x-cg-demo-api-key' }
    : { base: 'https://pro-api.coingecko.com/api/v3', header: 'x-cg-pro-api-key' };
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { accept: 'application/json', ...headers } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).pathname}`);
  return res.json();
}

async function solanaRpc(method, params, env = process.env) {
  const url = env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Solana RPC error: ${body.error.message}`);
  return { result: body.result, endpoint: `Solana RPC ${method}` };
}

// ---- deterministic sample data for offline demo mode (clearly labeled) ----
function demoData(input) {
  return {
    mode: 'demo',
    query: input,
    token: {
      name: 'Bonk (SAMPLE)', symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
      priceUsd: 0.0000123, marketCapUsd: 890_000_000, fdvUsd: 910_000_000,
      volume24hUsd: 42_000_000, change24hPct: 3.4, liquidityUsd: 18_500_000,
      holders: 812_000,
    },
    solana: { mintAuthority: null, freezeAuthority: null, supply: '72,400,000,000,000', decimals: 5, topHolderPct: 4.1 },
    sources: ['SAMPLE DATA — offline demo mode, no live API call was made'],
  };
}

async function realData(input, env) {
  const key = env.COINGECKO_API_KEY;
  if (!key) {
    const e = new Error('COINGECKO_API_KEY is not set. Set it (see .env.example) or run with --demo for offline sample data.');
    e.code = 'MISSING_KEY';
    throw e;
  }
  const { base, header } = cgConfig(env);
  const headers = { [header]: key };
  const sources = [];
  let mint = isMintAddress(input) ? input.trim() : null;
  let coinId = null;

  if (!mint) {
    // ticker/name -> CoinGecko search, prefer a coin with a Solana platform address
    const url = `${base}/search?query=${encodeURIComponent(input)}`;
    const found = await getJson(url, headers);
    sources.push('CoinGecko GET /search');
    const coins = found.coins || [];
    if (!coins.length) { const e = new Error(`No CoinGecko coin matches "${input}".`); e.code = 'NOT_FOUND'; throw e; }
    coinId = coins[0].id;
    const detailUrl = `${base}/coins/${coinId}?localization=false&tickers=false&community_data=false&developer_data=false`;
    const detail = await getJson(detailUrl, headers);
    sources.push(`CoinGecko GET /coins/${coinId}`);
    mint = detail.platforms?.solana || null;
    if (!mint) { const e = new Error(`"${detail.name}" has no Solana mint on CoinGecko; this agent only audits Solana tokens.`); e.code = 'NOT_SOLANA'; throw e; }
    var market = detail.market_data || {};
    var name = detail.name, symbol = (detail.symbol || '').toUpperCase();
  }

  // Onchain token data (price, liquidity, holders) from CoinGecko
  const onchainUrl = `${base}/onchain/networks/solana/tokens/${mint}`;
  let onchain = null;
  try {
    onchain = await getJson(onchainUrl, headers);
    sources.push('CoinGecko GET /onchain/networks/solana/tokens/{mint}');
  } catch { sources.push('CoinGecko onchain token endpoint unavailable for this mint (skipped)'); }
  const attr = onchain?.data?.attributes || {};

  // Solana RPC cross-checks
  const [acct, supply, largest] = await Promise.all([
    solanaRpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }], env),
    solanaRpc('getTokenSupply', [mint], env),
    solanaRpc('getTokenLargestAccounts', [mint], env).catch(() => null),
  ]);
  sources.push(acct.endpoint, supply.endpoint);
  if (largest) sources.push(largest.endpoint);
  const info = acct.result?.value?.data?.parsed?.info || {};
  const totalSupply = Number(supply.result?.value?.uiAmount || 0);
  const top = largest?.result?.value?.[0];
  const topHolderPct = top && totalSupply ? (Number(top.uiAmount) / totalSupply) * 100 : null;

  return {
    mode: 'live',
    query: input,
    token: {
      name: name || attr.name || 'Unknown', symbol: symbol || (attr.symbol || '').toUpperCase(), mint,
      priceUsd: num(attr.price_usd) ?? num(market?.current_price?.usd),
      marketCapUsd: num(attr.market_cap_usd) ?? num(market?.market_cap?.usd),
      fdvUsd: num(attr.fdv_usd) ?? num(market?.fully_diluted_valuation?.usd),
      volume24hUsd: num(attr.volume_usd?.h24) ?? num(market?.total_volume?.usd),
      change24hPct: num(market?.price_change_percentage_24h),
      liquidityUsd: num(attr.total_reserve_in_usd),
      holders: num(attr.holders?.count),
    },
    solana: {
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      supply: supply.result?.value?.uiAmountString ?? null,
      decimals: supply.result?.value?.decimals ?? null,
      topHolderPct,
    },
    sources,
  };
}
const num = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

// ---- grounded scoring: flags only from figures above ----
export function assess(data) {
  const t = data.token, s = data.solana, flags = [];
  let score = 100;
  const add = (points, label, evidence) => { score -= points; flags.push({ points, label, evidence }); };
  if (s.mintAuthority) add(25, 'Mint authority still active — supply can be inflated', `mintAuthority=${s.mintAuthority} (Solana RPC getAccountInfo)`);
  if (s.freezeAuthority) add(20, 'Freeze authority still active — holder accounts can be frozen', `freezeAuthority=${s.freezeAuthority} (Solana RPC getAccountInfo)`);
  if (s.topHolderPct !== null && s.topHolderPct > 20) add(20, 'Top holder concentration above 20%', `top holder ${s.topHolderPct.toFixed(1)}% of supply (Solana RPC getTokenLargestAccounts)`);
  else if (s.topHolderPct !== null && s.topHolderPct > 10) add(10, 'Top holder concentration above 10%', `top holder ${s.topHolderPct.toFixed(1)}% of supply (Solana RPC getTokenLargestAccounts)`);
  if (t.liquidityUsd !== null && t.liquidityUsd < 50_000) add(20, 'Very thin DEX liquidity (< $50k)', `liquidity $${fmt(t.liquidityUsd)} (CoinGecko onchain token endpoint)`);
  else if (t.liquidityUsd !== null && t.liquidityUsd < 250_000) add(10, 'Thin DEX liquidity (< $250k)', `liquidity $${fmt(t.liquidityUsd)} (CoinGecko onchain token endpoint)`);
  if (t.marketCapUsd && t.volume24hUsd !== null && t.volume24hUsd / t.marketCapUsd < 0.01)
    add(10, '24h volume under 1% of market cap — illiquid or inactive', `volume/mcap ${(100 * t.volume24hUsd / t.marketCapUsd).toFixed(2)}% (CoinGecko)`);
  if (t.holders !== null && t.holders < 500) add(10, 'Fewer than 500 holders', `${fmt(t.holders)} holders (CoinGecko onchain token endpoint)`);
  score = Math.max(0, score);
  const verdict = score >= 80 ? 'LOW RISK' : score >= 55 ? 'MEDIUM RISK' : score >= 30 ? 'HIGH RISK' : 'EXTREME RISK';
  return { score, verdict, flags };
}

export const fmt = (n) => n === null || n === undefined ? 'n/a'
  : Math.abs(n) >= 1e9 ? (n / 1e9).toFixed(2) + 'B'
  : Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(2) + 'M'
  : Math.abs(n) >= 1e3 ? (n / 1e3).toFixed(2) + 'K'
  : Number(n).toLocaleString('en-US', { maximumFractionDigits: 6 });

export async function analyze(input, { demo = false, env = process.env } = {}) {
  const q = String(input || '').trim();
  if (!q) { const e = new Error('Empty query: pass a ticker (e.g. BONK) or a Solana mint address.'); e.code = 'EMPTY'; throw e; }
  if (q.length > 44 && !isMintAddress(q)) { const e = new Error('Input is neither a ticker nor a valid Solana mint address (base58, 32–44 chars).'); e.code = 'BAD_ADDRESS'; throw e; }
  const data = demo ? demoData(q) : await realData(q, env);
  return { ...data, ...assess(data), generatedAt: demo ? 'demo (deterministic)' : new Date().toISOString() };
}

export function memo(r) {
  const t = r.token, s = r.solana;
  const lines = [
    `# Due-diligence memo: ${t.name} (${t.symbol})`,
    r.mode === 'demo' ? '> ⚠️ SAMPLE DATA — offline demo mode. Figures below are illustrative, not live.' : '',
    '',
    `**Verdict: ${r.verdict} — score ${r.score}/100**`,
    '',
    '## Market (CoinGecko)',
    `- Price: $${fmt(t.priceUsd)} · 24h change: ${t.change24hPct === null ? 'n/a' : t.change24hPct.toFixed(2) + '%'}`,
    `- Market cap: $${fmt(t.marketCapUsd)} · FDV: $${fmt(t.fdvUsd)} · 24h volume: $${fmt(t.volume24hUsd)}`,
    `- DEX liquidity: $${fmt(t.liquidityUsd)} · Holders: ${fmt(t.holders)}`,
    '',
    '## Solana cross-check (JSON-RPC)',
    `- Mint: \`${t.mint}\``,
    `- Mint authority: ${s.mintAuthority ?? 'revoked (null)'} · Freeze authority: ${s.freezeAuthority ?? 'revoked (null)'}`,
    `- Supply: ${s.supply ?? 'n/a'} · Decimals: ${s.decimals ?? 'n/a'} · Top holder: ${s.topHolderPct === null ? 'n/a' : s.topHolderPct.toFixed(1) + '% of supply'}`,
    '',
    '## Risk flags',
    ...(r.flags.length ? r.flags.map(f => `- [-${f.points}] ${f.label} — evidence: ${f.evidence}`) : ['- None triggered by the checks above.']),
    '',
    '## Sources',
    ...r.sources.map(x => `- ${x}`),
    '',
    '_Data by CoinGecko. This memo is research tooling, not financial advice._',
  ];
  return lines.filter(l => l !== '').join('\n');
}
