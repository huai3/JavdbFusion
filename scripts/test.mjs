import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, '.test-dist');
const testsDir = path.join(rootDir, 'tests');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const testFiles = fs
  .readdirSync(testsDir)
  .filter((f) => f.endsWith('.test.mjs') || f.endsWith('.test.ts'))
  .map((f) => path.join(testsDir, f));

const outFiles = [];
for (const tf of testFiles) {
  const out = path.join(outDir, path.basename(tf).replace(/\.ts$/, '.mjs'));
  await esbuild.build({
    entryPoints: [tf],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: ['node20'],
    packages: 'external',
    loader: { '.css': 'text' },
  });
  outFiles.push(out);
}

try {
  execFileSync(process.execPath, ['--test', '--test-force-exit', ...outFiles], { stdio: 'inherit' });
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
