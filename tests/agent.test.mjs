import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, assess, isMintAddress, memo } from '../src/agent.mjs';

test('demo mode is deterministic across two runs', async () => {
  const a = await analyze('BONK', { demo: true });
  const b = await analyze('BONK', { demo: true });
  assert.deepEqual(a, b);
  assert.equal(a.mode, 'demo');
  assert.match(memo(a), /SAMPLE DATA/);
});

test('mint address detection', () => {
  assert.equal(isMintAddress('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'), true);
  assert.equal(isMintAddress('BONK'), false);
  assert.equal(isMintAddress('not an address!!'), false);
});

test('empty and bad input are rejected with codes', async () => {
  await assert.rejects(analyze(''), /Empty query/);
  await assert.rejects(analyze('x'.repeat(60)), /neither a ticker nor a valid/);
});

test('missing API key fails clearly in live mode', async () => {
  await assert.rejects(analyze('BONK', { env: {} }), (e) => e.code === 'MISSING_KEY');
});

test('scoring flags active authorities and thin liquidity', () => {
  const r = assess({
    token: { liquidityUsd: 10_000, marketCapUsd: 1_000_000, volume24hUsd: 100, holders: 100 },
    solana: { mintAuthority: 'ABC', freezeAuthority: 'DEF', topHolderPct: 35 },
  });
  assert.equal(r.score, 0);
  assert.equal(r.verdict, 'EXTREME RISK');
  assert.equal(r.flags.length, 6);
});

test('clean token scores 100', () => {
  const r = assess({
    token: { liquidityUsd: 5_000_000, marketCapUsd: 100_000_000, volume24hUsd: 5_000_000, holders: 50_000 },
    solana: { mintAuthority: null, freezeAuthority: null, topHolderPct: 3 },
  });
  assert.equal(r.score, 100);
  assert.equal(r.flags.length, 0);
});
