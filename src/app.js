const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { openDb } = require('./db');
const { ROLES, can, hashPassword, verifyPassword, sha } = require('./auth');

const SESSION_MS = 8 * 3600 * 1000;
const COOKIE = 'bodi_sid';
const QUOTE_STATUSES = ['new', 'in_progress', 'quoted', 'accepted', 'rejected'];
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));

function createApp(db = openDb()) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    });
    next();
  });
  app.use(express.json({ limit: '100kb' }));
  // JSON-only mutations plus SameSite=Strict cookies protect against CSRF.
  app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.is('application/json'))
      return res.status(415).json({ error: 'JSON required' });
    next();
  });

  const audit = (userId, action, detail) =>
    db.prepare('INSERT INTO audit_log(user_id,action,detail) VALUES (?,?,?)').run(userId ?? null, action, detail ?? null);

  const parseCookie = (req) => {
    const m = /(?:^|;\s*)bodi_sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
    return m && m[1];
  };
  const requireAuth = (perm) => (req, res, next) => {
    const tok = parseCookie(req);
    const row = tok && db.prepare(
      `SELECT u.id,u.email,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id
       WHERE s.token_hash=? AND s.expires_at>? AND u.active=1`).get(sha(tok), Date.now());
    if (!row) return res.status(401).json({ error: 'Not authenticated' });
    if (perm && !can(row.role, perm)) return res.status(403).json({ error: 'Forbidden' });
    req.user = row;
    next();
  };

  // ---- public ----
  app.get('/api/public/destinations', (req, res) => {
    const show = db.prepare("SELECT value FROM settings WHERE key='show_destinations'").get().value === '1';
    if (!show) return res.json({ visible: false, regions: [] });
    const regions = db.prepare('SELECT id,name FROM regions WHERE enabled=1 ORDER BY id').all().map((r) => ({
      name: r.name,
      countries: db.prepare(
        'SELECT name, verified_route AS verified, transport_types AS transportTypes FROM countries WHERE region_id=? AND enabled=1 ORDER BY name')
        .all(r.id).map((c) => ({ ...c, verified: !!c.verified })),
    }));
    res.json({ visible: true, regions });
  });

  app.post('/api/public/quote-requests', (req, res) => {
    const b = req.body || {};
    const q = {
      company: str(b.company, 200), contact_name: str(b.contactName, 200), email: str(b.email, 200),
      phone: str(b.phone, 50), origin: str(b.origin, 300), destination: str(b.destination, 300),
      pallets: num(b.pallets), weight_kg: num(b.weightKg), loading_meters: num(b.loadingMeters),
      goods: str(b.goods, 1000), desired_date: str(b.desiredDate, 20), message: str(b.message, 4000),
    };
    const errs = [];
    if (!q.contact_name) errs.push('contactName');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.email)) errs.push('email');
    if (!q.origin) errs.push('origin');
    if (!q.destination) errs.push('destination');
    for (const k of ['pallets', 'weight_kg', 'loading_meters'])
      if (q[k] !== null && (!Number.isFinite(q[k]) || q[k] < 0)) errs.push(k);
    if (errs.length) return res.status(400).json({ error: 'Invalid fields', fields: errs });
    q.company = q.company || '-';
    const r = db.prepare(
      `INSERT INTO quote_requests(company,contact_name,email,phone,origin,destination,pallets,weight_kg,loading_meters,goods,desired_date,message)
       VALUES (:company,:contact_name,:email,:phone,:origin,:destination,:pallets,:weight_kg,:loading_meters,:goods,:desired_date,:message)`).run(q);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });

  // ---- auth ----
  const attempts = new Map();
  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip;
    const a = attempts.get(ip) || { n: 0, t: Date.now() };
    if (Date.now() - a.t > 15 * 60000) { a.n = 0; a.t = Date.now(); }
    if (a.n >= 10) return res.status(429).json({ error: 'Too many attempts' });
    const email = str(req.body?.email, 200).toLowerCase();
    const pw = str(req.body?.password, 200);
    const u = db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(email);
    if (!u || !verifyPassword(pw, u.password_hash)) {
      a.n++; attempts.set(ip, a);
      audit(u?.id, 'login_failed', email);
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const tok = crypto.randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').run(sha(tok), u.id, Date.now() + SESSION_MS);
    audit(u.id, 'login');
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.set('Set-Cookie', `${COOKIE}=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`);
    res.json({ id: u.id, email: u.email, name: u.name, role: u.role });
  });
  app.post('/api/auth/logout', requireAuth(), (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(parseCookie(req)));
    audit(req.user.id, 'logout');
    res.set('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    res.json({ ok: true });
  });
  app.get('/api/auth/me', requireAuth(), (req, res) => res.json(req.user));

  // ---- admin: destinations ----
  const flag = (v) => (v ? 1 : 0);
  app.get('/api/admin/regions', requireAuth('regions'), (req, res) => {
    const regions = db.prepare('SELECT id,name,enabled FROM regions ORDER BY id').all().map((r) => ({
      ...r, enabled: !!r.enabled,
      countries: db.prepare('SELECT id,name,enabled,verified_route AS verified,transport_types AS transportTypes FROM countries WHERE region_id=? ORDER BY name')
        .all(r.id).map((c) => ({ ...c, enabled: !!c.enabled, verified: !!c.verified })),
    }));
    const show = db.prepare("SELECT value FROM settings WHERE key='show_destinations'").get().value === '1';
    res.json({ showDestinations: show, regions });
  });
  app.put('/api/admin/settings/show-destinations', requireAuth('regions'), (req, res) => {
    const v = flag(req.body?.value === true);
    db.prepare("UPDATE settings SET value=? WHERE key='show_destinations'").run(String(v));
    audit(req.user.id, 'setting_show_destinations', String(v));
    res.json({ showDestinations: !!v });
  });
  app.post('/api/admin/regions', requireAuth('regions'), (req, res) => {
    const name = str(req.body?.name, 100);
    if (!name) return res.status(400).json({ error: 'name required' });
    try {
      const r = db.prepare('INSERT INTO regions(name) VALUES (?)').run(name);
      audit(req.user.id, 'region_add', name);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch { res.status(409).json({ error: 'exists' }); }
  });
  app.patch('/api/admin/regions/:id', requireAuth('regions'), (req, res) => {
    const r = db.prepare('UPDATE regions SET enabled=? WHERE id=?').run(flag(req.body?.enabled === true), Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'not found' });
    audit(req.user.id, 'region_toggle', `${req.params.id}:${req.body?.enabled === true}`);
    res.json({ ok: true });
  });
  app.delete('/api/admin/regions/:id', requireAuth('regions'), (req, res) => {
    const r = db.prepare('DELETE FROM regions WHERE id=?').run(Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'not found' });
    audit(req.user.id, 'region_delete', req.params.id);
    res.json({ ok: true });
  });
  app.post('/api/admin/regions/:id/countries', requireAuth('regions'), (req, res) => {
    const name = str(req.body?.name, 100);
    if (!name) return res.status(400).json({ error: 'name required' });
    if (!db.prepare('SELECT 1 FROM regions WHERE id=?').get(Number(req.params.id))) return res.status(404).json({ error: 'not found' });
    try {
      const r = db.prepare('INSERT INTO countries(region_id,name,transport_types) VALUES (?,?,?)')
        .run(Number(req.params.id), name, str(req.body?.transportTypes, 200));
      audit(req.user.id, 'country_add', name);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch { res.status(409).json({ error: 'exists' }); }
  });
  app.patch('/api/admin/countries/:id', requireAuth('regions'), (req, res) => {
    const c = db.prepare('SELECT * FROM countries WHERE id=?').get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'not found' });
    const b = req.body || {};
    db.prepare('UPDATE countries SET enabled=?, verified_route=?, transport_types=? WHERE id=?').run(
      typeof b.enabled === 'boolean' ? flag(b.enabled) : c.enabled,
      typeof b.verified === 'boolean' ? flag(b.verified) : c.verified_route,
      typeof b.transportTypes === 'string' ? str(b.transportTypes, 200) : c.transport_types, c.id);
    audit(req.user.id, 'country_update', `${c.id}:${JSON.stringify(b)}`);
    res.json({ ok: true });
  });
  app.delete('/api/admin/countries/:id', requireAuth('regions'), (req, res) => {
    const r = db.prepare('DELETE FROM countries WHERE id=?').run(Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'not found' });
    audit(req.user.id, 'country_delete', req.params.id);
    res.json({ ok: true });
  });

  // ---- admin: quotes ----
  app.get('/api/admin/quote-requests', requireAuth('quotes'), (req, res) =>
    res.json(db.prepare('SELECT * FROM quote_requests ORDER BY id DESC LIMIT 500').all()));
  app.patch('/api/admin/quote-requests/:id', requireAuth('quotes'), (req, res) => {
    const s = req.body?.status;
    if (!QUOTE_STATUSES.includes(s)) return res.status(400).json({ error: 'invalid status' });
    const r = db.prepare('UPDATE quote_requests SET status=? WHERE id=?').run(s, Number(req.params.id));
    if (!r.changes) return res.status(404).json({ error: 'not found' });
    audit(req.user.id, 'quote_status', `${req.params.id}:${s}`);
    res.json({ ok: true });
  });

  // ---- admin: users & audit ----
  app.get('/api/admin/users', requireAuth('users'), (req, res) =>
    res.json(db.prepare('SELECT id,email,name,role,active,created_at FROM users ORDER BY id').all()));
  app.post('/api/admin/users', requireAuth('users'), (req, res) => {
    const { email, name, role, password } = req.body || {};
    if (!ROLES.includes(role) || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(email) || !str(name, 200)
      || typeof password !== 'string' || password.length < 12) return res.status(400).json({ error: 'invalid input (password min 12 chars)' });
    if (role === 'owner' && req.user.role !== 'owner') return res.status(403).json({ error: 'Forbidden' });
    try {
      const r = db.prepare('INSERT INTO users(email,name,role,password_hash) VALUES (?,?,?,?)')
        .run(email.toLowerCase(), str(name, 200), role, hashPassword(password));
      audit(req.user.id, 'user_create', `${email}:${role}`);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch { res.status(409).json({ error: 'exists' }); }
  });
  app.patch('/api/admin/users/:id', requireAuth('users'), (req, res) => {
    const id = Number(req.params.id);
    const t = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    if (!t) return res.status(404).json({ error: 'not found' });
    if (t.role === 'owner' && req.user.role !== 'owner') return res.status(403).json({ error: 'Forbidden' });
    if (id === req.user.id && req.body?.active === false) return res.status(400).json({ error: 'cannot deactivate self' });
    const role = req.body?.role ?? t.role;
    if (!ROLES.includes(role) || (role === 'owner' && req.user.role !== 'owner')) return res.status(400).json({ error: 'invalid role' });
    if (id === req.user.id && role !== t.role) return res.status(400).json({ error: 'cannot change own role' });
    db.prepare('UPDATE users SET role=?, active=? WHERE id=?').run(role, typeof req.body?.active === 'boolean' ? flag(req.body.active) : t.active, id);
    if (req.body?.active === false) db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    audit(req.user.id, 'user_update', `${id}:${role}`);
    res.json({ ok: true });
  });
  app.get('/api/admin/audit', requireAuth('audit'), (req, res) =>
    res.json(db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').all()));

  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));
  return app;
}

function bootstrapOwner(db) {
  const email = process.env.BODI_OWNER_EMAIL;
  const pw = process.env.BODI_OWNER_PASSWORD;
  if (!email || !pw || db.prepare('SELECT 1 FROM users LIMIT 1').get()) return;
  if (pw.length < 12) throw new Error('BODI_OWNER_PASSWORD must be at least 12 characters');
  db.prepare('INSERT INTO users(email,name,role,password_hash) VALUES (?,?,?,?)')
    .run(email.toLowerCase(), 'Owner', 'owner', hashPassword(pw));
}

module.exports = { createApp, bootstrapOwner };
