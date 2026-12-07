const T = {
  en: { headline: 'Connecting Your Business to the World.', sub: 'International freight brokerage and transport coordination.', world: 'From Germany to the World.', navDest: 'Destinations', navQuote: 'Request a quote', navLogin: 'Login', send: 'Send request',
    note: 'Regions list our marketing coverage. Routes marked "verified" are confirmed operational; all others are confirmed individually on request.', ok: 'Thank you, we will contact you.', bad: 'Please check your input.', verified: 'verified route' },
  de: { headline: 'Ihre Verbindung zur Welt des Transports.', sub: 'Internationale Frachtvermittlung und Transportkoordination.', world: 'Von Deutschland in die Welt.', navDest: 'Ziele', navQuote: 'Angebot anfragen', navLogin: 'Anmelden', send: 'Anfrage senden',
    note: 'Die Regionen zeigen unsere Marketing-Abdeckung. „Verifizierte“ Routen sind bestätigt; alle anderen werden individuell auf Anfrage bestätigt.', ok: 'Vielen Dank, wir melden uns.', bad: 'Bitte Eingaben prüfen.', verified: 'verifizierte Route' },
};
let lang = 'en';
const $ = (s) => document.querySelector(s);
function apply() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((e) => { e.textContent = T[lang][e.dataset.i18n]; });
  $('#lang').textContent = lang === 'en' ? 'DE' : 'EN';
}
$('#lang').onclick = () => { lang = lang === 'en' ? 'de' : 'en'; apply(); loadDest(); };
async function loadDest() {
  const d = await (await fetch('/api/public/destinations')).json();
  $('#destinations').hidden = !d.visible;
  const box = $('#regions'); box.textContent = '';
  d.regions.forEach((r) => {
    const c = document.createElement('div'); c.className = 'card';
    const h = document.createElement('h3'); h.textContent = r.name; c.append(h);
    r.countries.forEach((k) => {
      const p = document.createElement('div');
      p.textContent = k.name + (k.verified ? ` ✓ (${T[lang].verified})` : ''); c.append(p);
    });
    box.append(c);
  });
}
$('#qf').onsubmit = async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  const r = await fetch('/api/public/quote-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  $('#qmsg').textContent = r.ok ? T[lang].ok : T[lang].bad;
  $('#qmsg').className = r.ok ? 'ok' : 'err';
  if (r.ok) e.target.reset();
};
apply(); loadDest();
