const $ = s => document.querySelector(s);
const h = (t, a = {}, ...c) => { const e = document.createElement(t); for (const k in a) { if (k === 'class') e.className = a[k]; else if (k.startsWith('on')) e[k] = a[k]; else e.setAttribute(k, a[k]); } e.append(...c.flat().filter(x => x != null && x !== false)); return e; };
const MASCOT = '<svg class="mascot" viewBox="0 0 80 90" aria-hidden="true"><path d="M16 30h48l5 52H11z" fill="#6fd01c"/><path d="M28 30c0-14 24-14 24 0" fill="none" stroke="#a6f23a" stroke-width="5"/><rect x="19" y="44" width="19" height="12" rx="5" fill="#06100b"/><rect x="42" y="44" width="19" height="12" rx="5" fill="#06100b"/><path d="M38 49h4" stroke="#06100b" stroke-width="3"/><path d="M30 67q10 9 20 0" fill="none" stroke="#06100b" stroke-width="3" stroke-linecap="round"/></svg>';
let KEY = ''; try { KEY = sessionStorage.getItem('k') || ''; } catch {}
const S = { tab: 'inicio', sum: null, prods: [], st: null, cur: 'MXN', img: '' };
const money = n => new Intl.NumberFormat('es-MX', { style: 'currency', currency: S.cur, maximumFractionDigits: 2 }).format(n || 0);
const when = t => new Date(t).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
const LABEL = { approved: ['Pagado', ''], pending: ['Pendiente', 'off'], in_process: ['Pendiente', 'off'], rejected: ['Rechazado', 'bad'], cancelled: ['Cancelado', 'bad'], refunded: ['Reembolsado', 'off'] };

function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'toast on' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = 'toast', 2800); }
async function api(p, o = {}) {
  const r = await fetch(p, { method: o.method || 'GET', headers: { 'Content-Type': 'application/json', 'x-admin-key': KEY }, body: o.body ? JSON.stringify(o.body) : undefined });
  if (r.status === 403) { try { sessionStorage.removeItem('k'); } catch {} KEY = ''; login(); throw new Error('Clave incorrecta'); }
  const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Error'); return j;
}
function login() {
  const i = h('input', { type: 'password', placeholder: 'Clave de administrador', 'aria-label': 'Clave de administrador', autocomplete: 'current-password' });
  const f = h('form', { class: 'card', onsubmit: e => { e.preventDefault(); KEY = i.value; try { sessionStorage.setItem('k', KEY); } catch {} load(); } }, h('h2', {}, 'Entrar al panel'), i, h('button', { class: 'btn', type: 'submit' }, 'Entrar'));
  const w = h('div', { class: 'brand' }); w.innerHTML = MASCOT; $('#app').replaceChildren(w, f);
}
async function load() {
  try { [S.sum, S.prods, S.st] = await Promise.all([api('/api/admin/summary'), api('/api/admin/products'), api('/api/admin/status')]); S.cur = S.sum.currency; draw(); }
  catch (e) { if (KEY) toast(e.message, true); }
}
function shareLink(p) {
  const text = `${p.title} — ${money(p.price)}\n${p.url}`;
  if (navigator.share) navigator.share({ title: p.title, text, url: p.url }).catch(() => {});
  else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
}
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Link copiado'); } catch { toast('No se pudo copiar', true); } }
const pill = (txt, c = '') => h('span', { class: 'pill ' + c }, txt);

function header() {
  const d = S.sum, pct = d.pct == null ? '—' : (d.pct > 0 ? '+' : '') + d.pct + '%';
  return h('div', { class: 'hdr' }, h('div', { class: 'hl' }, h('small', {}, 'Hoy'), h('strong', {}, d.count + (d.count === 1 ? ' venta' : ' ventas')), h('small', {}, money(d.total))), h('div', { class: 'pill up' }, pct, h('small', {}, 'vs. ayer')));
}
function viewInicio() {
  const d = S.sum, max = Math.max(...d.hours, 1);
  const bars = h('div', { class: 'bars', 'aria-hidden': 'true' }, d.hours.map(v => { const i = h('i'); i.style.height = Math.max(4, v / max * 100) + '%'; return i; }));
  const hero = h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, 'Tus ventas hoy'), h('div', { class: 'big' }, money(d.total)), h('small', {}, d.count + ' pedidos')), (() => { const m = h('div'); m.innerHTML = MASCOT; return m; })()), bars);
  const link = h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('small', {}, 'MÁS VENTAS, MÁS CLIENTES'), h('div', {}, h('strong', {}, 'Comparte el link de tu tienda'))), h('button', { class: 'btn sm', onclick: () => copy(S.st.appUrl + '/') }, 'Copiar'));
  return [hero, link, formCrear()];
}
function formCrear() {
  const file = h('input', { type: 'file', accept: 'image/*', hidden: '' });
  const drop = h('label', { class: 'drop' }, 'Toca para subir una foto', file);
  const title = h('input', { placeholder: 'Nombre (Ej: Pulsera de cuentas)', maxlength: 60, 'aria-label': 'Nombre' });
  const price = h('input', { type: 'number', min: 1, step: 'any', placeholder: 'Precio ' + S.cur, 'aria-label': 'Precio' });
  const cat = h('input', { placeholder: 'Categoría (Ej: Accesorios)', maxlength: 30, 'aria-label': 'Categoría' });
  const desc = h('input', { placeholder: 'Descripción corta', maxlength: 200, 'aria-label': 'Descripción' });
  file.onchange = () => {
    const f = file.files[0]; if (!f) return; const rd = new FileReader();
    rd.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'), s = Math.min(1, 640 / Math.max(im.width, im.height)); c.width = im.width * s; c.height = im.height * s; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); S.img = c.toDataURL('image/jpeg', .72); const pv = h('img', { alt: 'Vista previa', src: S.img }); drop.replaceChildren(pv, file); }; im.src = rd.result; };
    rd.readAsDataURL(f);
  };
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Crear y compartir');
  return h('form', { class: 'card', onsubmit: async e => {
    e.preventDefault(); btn.disabled = true;
    try { const p = await api('/api/admin/products', { method: 'POST', body: { title: title.value, price: price.value, category: cat.value, desc: desc.value, img: S.img } }); S.img = ''; toast('Producto creado'); await load(); shareLink(p); }
    catch (er) { toast(er.message, true); btn.disabled = false; }
  } }, h('h2', {}, 'Crear producto'), h('small', {}, 'Toma una foto, agrega el precio y comparte tu tarjeta de venta.'), drop, title, price, cat, desc, btn);
}
function viewProductos() {
  if (!S.prods.length) return [h('p', { class: 'mu' }, 'Aún no tienes productos. Crea el primero desde Inicio.')];
  return S.prods.map(p => h('div', { class: 'card' },
    h('div', { class: 'row' }, p.img ? h('img', { class: 'thumb', alt: '', src: p.img }) : h('div', { class: 'thumb' }), h('div', { class: 'grow' }, h('strong', {}, p.title), h('div', { class: 'price' }, money(p.price)), pill(p.active ? 'Activo' : 'Pausado', p.active ? '' : 'off'), ' ', h('small', {}, `${p.sales || 0} ventas · ${p.views || 0} vistas`))),
    h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => shareLink(p) }, 'Compartir'), h('button', { class: 'btn sm ghost', onclick: () => copy(p.url) }, 'Copiar link'),
      h('button', { class: 'btn sm ghost', onclick: async () => { try { await api('/api/admin/products/' + p.id, { method: 'PATCH', body: { active: !p.active } }); load(); } catch (e) { toast(e.message, true); } } }, p.active ? 'Pausar' : 'Activar'),
      h('button', { class: 'btn sm ghost bad', onclick: async () => { if (!confirm('¿Eliminar "' + p.title + '"?')) return; try { await api('/api/admin/products/' + p.id, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, true); } } }, 'Eliminar'))));
}
function viewPagos() {
  const st = S.st, row = (ok, t, hint) => h('div', { class: 'row' }, pill(ok ? 'Listo' : 'Pendiente', ok ? '' : 'off'), h('div', { class: 'grow' }, t, hint && !ok ? h('small', {}, ' · ' + hint) : null));
  return [
    h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('strong', {}, 'Mercado Pago'), h('div', {}, h('small', {}, 'Recibe pagos con tarjetas de crédito y débito, saldo Mercado Pago y más según tu país.'))), pill('Conectado'))),
    h('div', { class: 'card' }, h('strong', {}, 'Métodos que verán tus clientes'), h('div', {}, ['Visa', 'Mastercard', 'Amex', 'Saldo MP', 'Efectivo'].map(x => h('span', { class: 'chip' }, x))), h('small', {}, 'Mercado Pago muestra los métodos disponibles en su página de pago.')),
    h('div', { class: 'card' }, h('strong', {}, 'Lista de verificación'),
      row(st.webhook, 'Firma del webhook (MP_WEBHOOK_SECRET)', 'agrégala en .env'),
      row(Boolean(st.webhookUrl), 'URL de notificaciones (WEBHOOK_URL)', 'usa tu dominio HTTPS'),
      row(st.publicHttps, 'Dominio público HTTPS (APP_URL)', 'necesario en producción'),
      h('small', {}, 'Moneda: ' + st.currency))];
}
function viewVentas() {
  const r = S.sum.recent; if (!r.length) return [h('p', { class: 'mu' }, 'Todavía no hay pedidos.')];
  return r.map(o => { const [t, c] = LABEL[o.status] || [o.status, 'off']; return h('div', { class: 'card row' }, h('div', { class: 'grow' }, h('strong', {}, o.title), h('div', {}, h('small', {}, (o.buyer || 'Cliente') + ' · ' + when(o.paidAt || o.createdAt))), pill(t, c)), h('strong', {}, money(o.amount))); });
}
const TABS = [['inicio', '⌂', 'Inicio'], ['productos', '▣', 'Productos'], ['pagos', '◫', 'Pagos'], ['ventas', '▥', 'Ventas']];
function draw() {
  const v = { inicio: viewInicio, productos: viewProductos, pagos: viewPagos, ventas: viewVentas }[S.tab]();
  const nav = h('nav', { class: 'tabs', 'aria-label': 'Secciones' }, TABS.map(([k, ic, t]) => h('button', { 'aria-current': S.tab === k ? 'page' : 'false', onclick: () => { S.tab = k; draw(); window.scrollTo(0, 0); } }, h('span', {}, ic), t)));
  $('#app').replaceChildren(header(), ...v, nav);
}
KEY ? load() : login();
