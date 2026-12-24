// Runs the test files side by side. "node tools/test.mjs deep" uses the large random counts.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
const args = process.argv.slice(2), deep = args.includes('deep'), only = args.filter((a) => a !== 'deep');
const files = readdirSync(new URL('../test/', import.meta.url)).filter((f) => f.endsWith('.test.mjs') && (!only.length || only.some((o) => f.includes(o))));
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=6', '--test-reporter=spec', ...files.map((f) => 'test/' + f)],
  { stdio: 'inherit', cwd: new URL('..', import.meta.url), env: { ...process.env, ...(deep ? { DEEP: '1' } : {}) } });
process.exit(r.status);
