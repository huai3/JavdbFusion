/*
 * JavdbFusion v8.0 静态体检与安全门禁（零外部依赖）：
 *   node tools/pw/lint-userscript.js [JavdbFusion.user.js]
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const cliFiles = process.argv.slice(2);
const targets = cliFiles.length
  ? cliFiles.map((f) => path.resolve(process.cwd(), f))
  : [path.join(repoRoot, 'JavdbFusion.user.js')];

let failures = 0;
function fail(fileLabel, msg) {
  failures++;
  console.error(`  [FAIL] ${fileLabel}: ${msg}`);
}

function checkFile(filePath) {
  const label = path.basename(filePath);
  console.log(`\n=== Checking ${label} ===`);
  if (!fs.existsSync(filePath)) {
    fail(label, `file not found: ${filePath}`);
    return;
  }
  const src = fs.readFileSync(filePath, 'utf8');
  const lines = src.split('\n');

  // 1. Syntax check
  try {
    new vm.Script(src, { filename: label });
    console.log('  [OK] syntax compile');
  } catch (e) {
    fail(label, `SyntaxError: ${e.message}`);
    return;
  }

  // 2. Metadata header check
  const headerMatch = src.match(/\/\/ ==UserScript==([\s\S]*?)\/\/ ==\/UserScript==/);
  if (!headerMatch) {
    fail(label, 'missing ==UserScript== metadata block');
    return;
  }
  const header = headerMatch[1];
  const reqTags = ['@name', '@namespace', '@version', '@downloadURL', '@updateURL', '@match', '@require'];
  const missing = reqTags.filter((t) => !new RegExp(`^//\\s*${t}\\s+\\S+`, 'm').test(header));
  if (missing.length) fail(label, `missing metadata tag(s): ${missing.join(', ')}`);
  else console.log('  [OK] metadata header complete');

  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const verMatch = header.match(/^\/\/\s*@version\s+(\S+)/m);
  if (verMatch && verMatch[1] !== pkg.version) {
    fail(label, `@version (${verMatch[1]}) !== package.json version (${pkg.version})`);
  } else {
    console.log(`  [OK] version synced (${verMatch?.[1]})`);
  }

  // 3. Minimal @connect sanity (should stay compact vs legacy 84 entries)
  const connectCount = (header.match(/^\/\/\s*@connect\s+/gm) || []).length;
  if (connectCount > 35) {
    fail(label, `excessive @connect count (${connectCount} > 35)`);
  } else {
    console.log(`  [OK] @connect count minimized (${connectCount})`);
  }

  // 4. Security & hygiene guardrails
  const badSecretLs = [];
  lines.forEach((ln, idx) => {
    if (/localStorage\.setItem\s*\([^)]*(?:jf_companion_token|javdb_git_token|javdb_webdav_pass|jhs_appAuthorization|cookie115)/.test(ln)) {
      badSecretLs.push(`L${idx + 1}`);
    }
  });
  if (badSecretLs.length) fail(label, `secret written to localStorage at ${badSecretLs.join(', ')}`);

  if (/unsafeWindow\.(?:FAV|CompanionClient|Pan115)\s*=/.test(src)) {
    fail(label, 'exposing internal modules onto unsafeWindow is forbidden');
  }
  if (/backdrop-filter\s*:/i.test(src)) {
    fail(label, 'legacy backdrop-filter found; v8.0 Cinema × Linear Hybrid forbids backdrop-filter');
  }
  const unsafeOpen = [];
  lines.forEach((ln, idx) => {
    if (/\bwindow\.open\s*\([^)]*,\s*['"]_blank['"]\s*\)/.test(ln)) {
      unsafeOpen.push(`L${idx + 1}`);
    }
  });
  if (unsafeOpen.length) fail(label, `window.open(..., '_blank') without 'noopener' at ${unsafeOpen.join(', ')}`);

  // 5. Ensure deleted bloat modules did not sneak back in
  const forbidden = ['whatslink.info', 'sukebei.nyaa.si', 'bt4gprx.com', 'qBittorrent', 'GfriendsAvatarService', 'PurityFilter'];
  const leaked = forbidden.filter((tok) => src.includes(tok));
  if (leaked.length) fail(label, `removed module residue detected: ${leaked.join(', ')}`);
  else console.log('  [OK] zero removed-module residue & security guardrails');
}

targets.forEach(checkFile);

if (failures > 0) {
  console.error(`\nStatic check FAILED with ${failures} issue(s).`);
  process.exit(1);
}
console.log(`\nAll static checks PASSED (${targets.length} file(s)).`);
