const DEFAULT_PLANS = [
  { name: 'Разовое', visits: 1, price: 1500, kind: 'single', seats: 1, sort_order: 1 },
  { name: '3 занятия', visits: 3, price: 4050, kind: 'pack', seats: 1, sort_order: 2 },
  { name: '6 занятий', visits: 6, price: 7200, kind: 'pack', seats: 1, sort_order: 3 },
  { name: 'С подругой', visits: 1, price: 2000, kind: 'promo', seats: 2, sort_order: 4 },
];

export function ensurePricePlans(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS price_plans(
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      visits INTEGER NOT NULL DEFAULT 1,
      price INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'pack',
      sort_order INTEGER NOT NULL DEFAULT 0,
      seats INTEGER NOT NULL DEFAULT 1
    )`);
  const cols = db.prepare('PRAGMA table_info(price_plans)').all().map((c) => c.name);
  if (!cols.includes('seats')) db.exec('ALTER TABLE price_plans ADD COLUMN seats INTEGER NOT NULL DEFAULT 1');
  db.prepare("UPDATE price_plans SET seats=2 WHERE kind='promo' AND (seats IS NULL OR seats < 2)").run();
  const singles = db.prepare("SELECT id FROM price_plans WHERE kind='single' ORDER BY sort_order, id").all();
  if (singles.length > 1) {
    for (const s of singles.slice(1)) {
      db.prepare("UPDATE price_plans SET kind='once' WHERE id=?").run(s.id);
    }
  }
  db.prepare("UPDATE price_plans SET sort_order=900+id WHERE kind='promo' AND sort_order<100").run();
  const n = db.prepare('SELECT count(*) c FROM price_plans').get().c;
  if (n > 0) return;
  const ins = db.prepare('INSERT INTO price_plans(name,visits,price,kind,sort_order,seats) VALUES (?,?,?,?,?,?)');
  for (const p of DEFAULT_PLANS) ins.run(p.name, p.visits, p.price, p.kind, p.sort_order, p.seats);
}

export function createPricePlanRepos(db) {
  const listPricePlans = () => db.prepare(`
    SELECT * FROM price_plans
    ORDER BY CASE WHEN kind='promo' THEN 1 ELSE 0 END, sort_order, id
  `).all();
  const getPricePlan = (id) => db.prepare('SELECT * FROM price_plans WHERE id=?').get(id);
  const getPricePlanByName = (name) => db.prepare('SELECT * FROM price_plans WHERE name=?').get(name);
  const nextSortOrder = (kind) => {
    if (kind === 'promo') {
      const m = db.prepare("SELECT coalesce(max(sort_order),899) m FROM price_plans WHERE kind='promo'").get().m;
      return Math.max(m + 1, 900);
    }
    const m = db.prepare("SELECT coalesce(max(sort_order),0) m FROM price_plans WHERE kind!='promo'").get().m;
    return m + 1;
  };
  const addPricePlan = (name, visits, price, kind = 'pack', seats = 1) => {
    const order = nextSortOrder(kind);
    const r = db.prepare('INSERT INTO price_plans(name,visits,price,kind,sort_order,seats) VALUES (?,?,?,?,?,?)')
      .run(name, visits, price, kind, order, seats);
    return Number(r.lastInsertRowid);
  };
  const updatePricePlan = (id, fields) => {
    const cur = getPricePlan(id);
    if (!cur) return false;
    let kind = fields.kind ?? cur.kind;
    if (kind === 'single' && cur.kind !== 'single') {
      const other = db.prepare("SELECT id FROM price_plans WHERE kind='single' AND id!=?").get(id);
      if (other) kind = fields.visits === 1 ? 'once' : 'pack';
    }
    let sort_order = cur.sort_order;
    const newKind = kind;
    if (newKind === 'promo' && cur.kind !== 'promo') sort_order = nextSortOrder('promo');
    else if (newKind !== 'promo' && cur.kind === 'promo') sort_order = nextSortOrder('pack');
    db.prepare('UPDATE price_plans SET name=?,visits=?,price=?,kind=?,seats=?,sort_order=? WHERE id=?').run(
      fields.name ?? cur.name,
      fields.visits ?? cur.visits,
      fields.price ?? cur.price,
      kind,
      fields.seats ?? cur.seats ?? 1,
      sort_order,
      id,
    );
    return true;
  };
  const deletePricePlan = (id) => {
    const cur = getPricePlan(id);
    if (!cur || cur.kind === 'single') return false;
    db.prepare('DELETE FROM price_plans WHERE id=?').run(id);
    return true;
  };
  const singlePlan = () => db.prepare("SELECT * FROM price_plans WHERE kind='single' LIMIT 1").get();
  return { listPricePlans, getPricePlan, getPricePlanByName, addPricePlan, updatePricePlan, deletePricePlan, singlePlan };
}

export function planSeatsForRow(row, friendId = 0) {
  if (!row) return friendId ? 2 : 1;
  const s = Number(row.seats) || 1;
  if (friendId) return Math.max(s, 2);
  return s;
}