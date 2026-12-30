import { DatabaseSync } from 'node:sqlite';
import { ensurePricePlans } from './pricePlans.js';

const DEFAULT_SETTINGS = {
  single: '1500', three: '4050', six: '7200', promo: '2000',
  personal: '5000', personalHall: '6000', personalFive: '25000', personalFiveHall: '30000',
  location: 'м. Чистые пруды, 9 минут пешком. Точный адрес уточняется.',
  link: '',
  payment: '',
  sbp_phone: '+7 (900) 000-00-00',
  sbp_banks: 'Сбербанк или Т-Банк',
  payment_link: '',
};

export function openDatabase(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
 CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT DEFAULT '',step TEXT DEFAULT '',weekly INTEGER DEFAULT 0,credits INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS classes(id INTEGER PRIMARY KEY,starts INTEGER,location TEXT,capacity INTEGER);
 CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY,uid INTEGER,cid INTEGER,plan TEXT,status TEXT,credit INTEGER DEFAULT 0,seats INTEGER DEFAULT 1,reminded INTEGER DEFAULT 0,UNIQUE(uid,cid));
 CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY,bid INTEGER,amount INTEGER,credits INTEGER,status TEXT);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);
 CREATE TABLE IF NOT EXISTS profiles(uid INTEGER PRIMARY KEY,username TEXT UNIQUE COLLATE NOCASE);
 CREATE TABLE IF NOT EXISTS promo_uses(friend_id INTEGER PRIMARY KEY,bid INTEGER);
 CREATE TABLE IF NOT EXISTS drafts(uid INTEGER PRIMARY KEY,data TEXT);
 CREATE TABLE IF NOT EXISTS inquiries(id INTEGER PRIMARY KEY,uid INTEGER,kind TEXT,details TEXT,status TEXT DEFAULT 'new',created INTEGER);
 CREATE TABLE IF NOT EXISTS inbox(message_id INTEGER PRIMARY KEY,uid INTEGER);
 `);
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  if (!cols('bookings').includes('friend_uid')) db.exec('ALTER TABLE bookings ADD COLUMN friend_uid INTEGER');
  if (!cols('bookings').includes('friend_ok')) db.exec('ALTER TABLE bookings ADD COLUMN friend_ok INTEGER DEFAULT 0');
  if (!cols('classes').includes('cancelled')) db.exec('ALTER TABLE classes ADD COLUMN cancelled INTEGER DEFAULT 0');
  if (!cols('users').includes('view_as_user')) db.exec('ALTER TABLE users ADD COLUMN view_as_user INTEGER DEFAULT 0');
  if (!cols('classes').includes('title')) db.exec("ALTER TABLE classes ADD COLUMN title TEXT DEFAULT 'High Heels'");
  ensurePricePlans(db);
  const geoKeys = { geo_lat: '', geo_lon: '', geo_label: '' };
  for (const [k, v] of Object.entries(geoKeys)) {
    if (!db.prepare('SELECT 1 FROM settings WHERE key=?').get(k)) db.prepare('INSERT INTO settings VALUES (?,?)').run(k, v);
  }
  const ins = db.prepare('INSERT OR IGNORE INTO settings VALUES (?,?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);
  const legacyPayment = 'Реквизиты пока не добавлены. Дождись сообщения преподавателя.';
  const payRow = db.prepare("SELECT value FROM settings WHERE key='payment'").get();
  if (payRow?.value === legacyPayment) db.prepare("UPDATE settings SET value=? WHERE key='payment'").run('');
  for (const [k, v] of [['sbp_phone', DEFAULT_SETTINGS.sbp_phone], ['sbp_banks', DEFAULT_SETTINGS.sbp_banks], ['payment_link', DEFAULT_SETTINGS.payment_link]]) {
    if (!db.prepare('SELECT 1 FROM settings WHERE key=?').get(k)) db.prepare('INSERT INTO settings VALUES (?,?)').run(k, v);
  }
  return db;
}