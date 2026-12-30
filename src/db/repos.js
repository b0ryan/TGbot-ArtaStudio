import { createPricePlanRepos } from './pricePlans.js';

export function createRepos(db) {
  const run = (s, ...a) => db.prepare(s).run(...a);
  const one = (s, ...a) => db.prepare(s).get(...a);
  const all = (s, ...a) => db.prepare(s).all(...a);
  const setting = (k) => one('SELECT value FROM settings WHERE key=?', k)?.value;
  const setSetting = (k, v) => run('UPDATE settings SET value=? WHERE key=?', v, k);
  const setStep = (id, s) => run('UPDATE users SET step=? WHERE id=?', s, id);
  const draft = (uid, data) => run('INSERT OR REPLACE INTO drafts VALUES (?,?)', uid, JSON.stringify(data));
  const readDraft = (uid) => {
    const d = one('SELECT data FROM drafts WHERE uid=?', uid);
    return d ? JSON.parse(d.data) : {};
  };
  const plans = createPricePlanRepos(db);
  return { db, run, one, all, setting, setSetting, setStep, draft, readDraft, ...plans };
}