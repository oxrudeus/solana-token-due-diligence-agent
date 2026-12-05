#!/usr/bin/env node
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { analyze, memo } from './agent.mjs';

const port = Number(process.env.PORT || 4173);
const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(html);
  }
  if (url.pathname === '/api/analyze') {
    try {
      const report = await analyze(url.searchParams.get('q') || '', {
        demo: url.searchParams.get('demo') === '1',
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ...report, memo: memo(report) }));
    } catch (e) {
      res.writeHead(e.code === 'MISSING_KEY' ? 503 : 400, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: e.message, code: e.code || 'FAILED' }));
    }
  }
  res.writeHead(404); res.end('not found');
}).listen(port, () => console.log(`Due-diligence agent UI: http://localhost:${port}`));
