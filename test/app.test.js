const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth');

async function setup() {
  const db = openDb(':memory:');
  const add = (e, role) => db.prepare('INSERT INTO users(email,name,role,password_hash) VALUES (?,?,?,?)').run(e, e, role, hashPassword('correct-horse-battery'));
  add('owner@x.de', 'owner'); add('acc@x.de', 'accounting');
  const server = createApp(db).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  const call = async (m, u, b) => {
    const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json', cookie }, body: b ? JSON.stringify(b) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return { call, close: () => server.close(), logout: () => { cookie = ''; } };
}

test('auth, permissions, destinations and quotes', async () => {
  const s = await setup();
  try {
    assert.equal((await s.call('GET', '/api/admin/regions')).status, 401);
    assert.equal((await s.call('POST', '/api/auth/login', { email: 'owner@x.de', password: 'bad' })).status, 401);
    assert.equal((await s.call('POST', '/api/auth/login', { email: 'acc@x.de', password: 'correct-horse-battery' })).status, 200);
    assert.equal((await s.call('GET', '/api/admin/regions')).status, 403);
    assert.equal((await s.call('GET', '/api/admin/quote-requests')).status, 403);
    s.logout();
    await s.call('POST', '/api/auth/login', { email: 'owner@x.de', password: 'correct-horse-battery' });
    const regs = (await s.call('GET', '/api/admin/regions')).body;
    assert.equal(regs.regions.length, 7);
    const eu = regs.regions[0];
    const c = await s.call('POST', `/api/admin/regions/${eu.id}/countries`, { name: 'France' });
    assert.equal(c.status, 201);
    let pub = (await s.call('GET', '/api/public/destinations')).body;
    assert.equal(pub.regions[0].countries[0].verified, false);
    await s.call('PATCH', `/api/admin/countries/${c.body.id}`, { verified: true });
    await s.call('PATCH', `/api/admin/regions/${regs.regions[1].id}`, { enabled: false });
    pub = (await s.call('GET', '/api/public/destinations')).body;
    assert.equal(pub.regions.length, 6);
    assert.equal(pub.regions[0].countries[0].verified, true);
    await s.call('PUT', '/api/admin/settings/show-destinations', { value: false });
    assert.equal((await s.call('GET', '/api/public/destinations')).body.visible, false);
    assert.equal((await s.call('POST', '/api/public/quote-requests', { email: 'bad' })).status, 400);
    const q = await s.call('POST', '/api/public/quote-requests', { contactName: 'A', email: 'a@b.de', origin: 'Nordhorn', destination: 'Tokyo', pallets: 3 });
    assert.equal(q.status, 201);
    await s.call('PATCH', `/api/admin/quote-requests/${q.body.id}`, { status: 'quoted' });
    assert.equal((await s.call('GET', '/api/admin/quote-requests')).body[0].status, 'quoted');
    assert.ok((await s.call('GET', '/api/admin/audit')).body.length > 3);
  } finally { s.close(); }
});
