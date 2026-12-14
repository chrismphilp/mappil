// Node 20 does not expand test globs and npm's default shell only matched one level.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const files = readdirSync('src', { recursive: true })
  .filter((path) => path.endsWith('.test.ts'))
  .map((path) => join('src', path));
if (!files.length) throw new Error('No tests found');
const tests = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], { stdio: 'inherit' });
process.exitCode = tests.status ?? 1;
