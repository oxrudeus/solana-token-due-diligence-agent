#!/usr/bin/env node
import { analyze, memo } from './agent.mjs';

const args = process.argv.slice(2);
const demo = args.includes('--demo');
const json = args.includes('--json');
const query = args.filter(a => !a.startsWith('--')).join(' ');

try {
  const report = await analyze(query, { demo });
  console.log(json ? JSON.stringify(report, null, 2) : memo(report));
} catch (e) {
  console.error(`Error [${e.code || 'FAILED'}]: ${e.message}`);
  process.exit(1);
}
