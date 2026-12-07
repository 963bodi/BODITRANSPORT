const $ = (s) => document.querySelector(s);
const api = async (m, u, b) => {
  const r = await fetch(u, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  return r.json();
};
const el = (t, txt, kids = []) => { const e = document.createElement(t); if (txt) e.textContent = txt; e.append(...kids); return e; };
const btn = (txt, fn) => { const b = el('button', txt); b.onclick = () => fn().then(load).catch((e) => alert(e.message)); return b; };
async function load() {
  let me;
  try { me = await api('GET', '/api/auth/me'); } catch { $('#login').hidden = false; $('#app').hidden = true; return; }
  $('#login').hidden = true; $('#app').hidden = false; $('#out').hidden = false;
  const d = await api('GET', '/api/admin/regions');
  $('#show').checked = d.showDestinations;
  const box = $('#regs'); box.textContent = '';
  d.regions.forEach((r) => {
    const c = el('div', '', [el('h3', `${r.name} ${r.enabled ? '' : '(hidden)'}`)]); c.className = 'card';
    c.append(btn(r.enabled ? 'Disable' : 'Enable', () => api('PATCH', `/api/admin/regions/${r.id}`, { enabled: !r.enabled })),
      btn('Remove', () => api('DELETE', `/api/admin/regions/${r.id}`)));
    r.countries.forEach((k) => c.append(el('div', `${k.name} ${k.enabled ? '' : '(disabled)'} ${k.verified ? '✓ verified' : ''} `, [
      btn(k.enabled ? 'Disable' : 'Enable', () => api('PATCH', `/api/admin/countries/${k.id}`, { enabled: !k.enabled })),
      btn(k.verified ? 'Unverify' : 'Verify', () => api('PATCH', `/api/admin/countries/${k.id}`, { verified: !k.verified })),
      btn('Remove', () => api('DELETE', `/api/admin/countries/${k.id}`))])));
    const i = el('input'); i.placeholder = 'New country';
    c.append(i, btn('Add country', () => api('POST', `/api/admin/regions/${r.id}/countries`, { name: i.value })));
    box.append(c);
  });
  try {
    const q = await api('GET', '/api/admin/quote-requests');
    const t = el('table'); t.append(el('tr', '', ['#', 'Contact', 'Route', 'Status'].map((h) => el('th', h))));
    q.forEach((x) => {
      const s = el('select'); ['new', 'in_progress', 'quoted', 'accepted', 'rejected'].forEach((v) => { const o = el('option', v); o.selected = v === x.status; s.append(o); });
      s.onchange = () => api('PATCH', `/api/admin/quote-requests/${x.id}`, { status: s.value }).catch((e) => alert(e.message));
      t.append(el('tr', '', [el('td', x.id), el('td', `${x.contact_name} <${x.email}>`), el('td', `${x.origin} → ${x.destination}`), el('td', '', [s])]));
    });
    $('#quotes').textContent = ''; $('#quotes').append(t);
  } catch { $('#quotes').textContent = 'No access'; }
}
$('#show').onchange = (e) => api('PUT', '/api/admin/settings/show-destinations', { value: e.target.checked }).catch((x) => alert(x.message));
$('#rf').onsubmit = (e) => { e.preventDefault(); api('POST', '/api/admin/regions', { name: e.target.name.value }).then(load).catch((x) => alert(x.message)); };
$('#lf').onsubmit = (e) => { e.preventDefault(); api('POST', '/api/auth/login', Object.fromEntries(new FormData(e.target))).then(load).catch(() => { $('#lmsg').textContent = 'Login failed'; }); };
$('#out').onclick = () => api('POST', '/api/auth/logout', {}).then(() => location.reload());
load();
