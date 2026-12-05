# Solana Token Due-Diligence Agent

An AI agent that audits any Solana token in seconds: give it a ticker or a
mint address, and it produces a grounded due-diligence memo — market,
liquidity and holder data from **CoinGecko**, cross-checked against
**Solana** on-chain state (mint/freeze authority, supply, holder
concentration). Every figure in the memo cites the endpoint it came from;
nothing is invented.

Built for the Superteam Earn **CoinGecko Long Tail — AI Agents** track
(hackathon period from 1 Dec 2026).

![Landing](docs/assets/screenshot-1-landing.png)
![Demo report](docs/assets/screenshot-2-demo-report.png)

## Run it (30 seconds, no key needed)

Requires Node.js ≥ 18. Zero dependencies — nothing to install.

```bash
# Offline demo with clearly-labeled sample data:
node src/cli.mjs --demo BONK

# Web UI (then open http://localhost:4173 and click "Offline demo"):
npm start
```

## Run it live with CoinGecko data

```bash
cp .env.example .env   # then put your key in .env, or export it:
export COINGECKO_API_KEY=<your key>        # never commit this
export COINGECKO_API_PLAN=pro              # pro = Analyst/Lite keys; demo = free demo keys

node src/cli.mjs BONK                                   # by ticker
node src/cli.mjs DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263   # by mint
node src/cli.mjs --json BONK                            # machine-readable
npm start                                               # web UI on :4173
```

## How CoinGecko API is used

CoinGecko data is the core of the product — the memo and the risk score are
driven by it:

- `GET /search` — resolves a ticker/name to a CoinGecko coin id.
- `GET /coins/{id}` — market data (price, market cap, FDV, 24h volume/change)
  and the token's Solana mint address from `platforms.solana`.
- `GET /onchain/networks/solana/tokens/{mint}` — onchain price, FDV, DEX
  liquidity (`total_reserve_in_usd`), 24h volume and holder count.

Auth: `x-cg-pro-api-key` against `pro-api.coingecko.com` (Analyst/Lite), or
`x-cg-demo-api-key` against `api.coingecko.com` when `COINGECKO_API_PLAN=demo`.
The key is read from the `COINGECKO_API_KEY` environment variable only.

Data by CoinGecko (attribution shown in the UI and every memo).

## How Solana is used

The agent cross-checks CoinGecko's picture against Solana mainnet state via
JSON-RPC (`SOLANA_RPC_URL`, default `https://api.mainnet-beta.solana.com`):

- `getAccountInfo` (jsonParsed) — is mint authority / freeze authority revoked?
- `getTokenSupply` — total supply and decimals.
- `getTokenLargestAccounts` — top-holder concentration as % of supply.

These on-chain facts feed the risk score directly: an active mint authority
(-25), active freeze authority (-20), or a top holder above 20% (-20) are
flags no price chart can show you.

## Risk score

Starts at 100; deterministic deductions for: active mint/freeze authority,
holder concentration, thin DEX liquidity, volume under 1% of market cap, and
fewer than 500 holders. Each flag prints its evidence and source endpoint.
Verdict bands: ≥80 LOW, ≥55 MEDIUM, ≥30 HIGH, else EXTREME.

## Tests

```bash
npm test
```

Covers demo-mode determinism (two runs byte-identical), mint-address
validation, empty/bad input, missing API key, and the scoring rules.

## Layout

- `src/agent.mjs` — agent core (CoinGecko + Solana RPC + scoring + memo)
- `src/cli.mjs` — command-line interface
- `src/server.mjs` + `public/index.html` — zero-dependency web UI
- `tests/agent.test.mjs` — test suite
- `docs/assets/` — screenshots and demo video

## License

MIT. Research tooling, not financial advice.
