/**
 * Сборка prod-архива (без секретов и local-dev).
 * node scripts/pack-prod.mjs
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const date = new Date().toISOString().slice(0, 10);
const distDir = join(root, 'dist');
const stageName = 'polina-bot-deploy';
const stage = join(distDir, stageName);
const archiveName = `polina-bot-prod-${date}.tar.gz`;
const archivePath = join(distDir, archiveName);

const includes = [
  'bot.mjs',
  'src',
  'assets',
  'deploy',
  'polina-bot.service',
  'DEPLOY.md',
  'ADMIN_GUIDE.txt',
  'README.txt',
];

mkdirSync(distDir, { recursive: true });
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

for (const item of includes) {
  const src = join(root, item);
  if (!existsSync(src)) {
    console.error('Нет файла для архива:', item);
    process.exit(1);
  }
  cpSync(src, join(stage, item), { recursive: true });
}

const r = spawnSync('tar', ['-czf', archivePath, '-C', distDir, stageName], {
  cwd: root,
  stdio: 'inherit',
});
if (r.status !== 0) {
  console.error('tar failed');
  process.exit(1);
}

rmSync(stage, { recursive: true, force: true });

writeFileSync(
  join(distDir, `polina-bot-prod-${date}.txt`),
  [`# polina-bot prod ${date}`, 'См. DEPLOY.md в архиве'].join('\n'),
  'utf8',
);

console.log('\nГотово:', archivePath);
console.log('Залейте на сервер: scp dist/' + archiveName + ' user@server:/tmp/');
console.log('Инструкция: DEPLOY.md');