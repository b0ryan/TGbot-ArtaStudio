/**
 * LOCAL DEV ONLY — не копировать на прод и не подключать в systemd.
 * Запуск: POLINA_LOCAL=1 node bot.mjs  (или scripts/run-local.ps1)
 *
 * Подгружает .env и .env.local с ПК; включает NODE_USE_ENV_PROXY для Hiddify и т.п.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function loadEnvFile(path,{overwriteEmpty=true}={}){
 if(!existsSync(path)) return;
 for(let line of readFileSync(path,'utf8').split(/\n/)){
  line=line.replace(/^\uFEFF/,'').replace(/\r$/,'');
  const m=line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
  if(!m) continue;
  const cur=process.env[m[1]];
  if(cur!==undefined&&cur!==''&&!overwriteEmpty) continue;
  let v=m[2].trim().replace(/\r$/,'');
  if((v.startsWith("'")&&v.endsWith("'"))||(v.startsWith('"')&&v.endsWith('"'))) v=v.slice(1,-1);
  if(v===''&&cur!==undefined&&cur!=='') continue;
  process.env[m[1]]=v;
 }
}

export function applyLocalDev(baseDir){
 for(const name of ['.env','.env.test','.env_test','.env.local']){
  loadEnvFile(join(baseDir,name));
 }
 if(!process.env.BOT_DB) process.env.BOT_DB=join(baseDir,'polina.local.sqlite3');
 if(process.env.HTTP_PROXY||process.env.HTTPS_PROXY){
  process.env.NODE_USE_ENV_PROXY='1';
  console.error('[LOCAL DEV] Telegram через прокси:', process.env.HTTPS_PROXY||process.env.HTTP_PROXY);
 }
}