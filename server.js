import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { MercadoPagoConfig, Preference, Payment } from 'mercadopago';

const MP_ACCESS_TOKEN = process.env.MP_ACCESS_TOKEN || 'test-token';
const MP_WEBHOOK_SECRET = process.env.MP_WEBHOOK_SECRET || 'test-secret';
const ADMIN_KEY = process.env.ADMIN_KEY || '1234';
const PORT = process.env.PORT || 3000;
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const publicHttps = /^https:\/\//i.test(APP_URL) && !/^https:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(APP_URL);
const CUR = process.env.CURRENCY_ID || 'MXN';
const STORE = process.env.STORE_NAME || 'Mi Tienda';
const PLAN = { reason: process.env.PLAN_NAME || 'Plan mensual', amount: Number(process.env.PLAN_AMOUNT) || 0 }; // 0 = sin suscripción
const MP = 'https://api.mercadopago.com';
const headers = { Authorization: `Bearer ${MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' };
const client = new MercadoPagoConfig({ accessToken: MP_ACCESS_TOKEN });

// — Base de datos en Upstash Redis (ya no se borra) —
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
let db = { products: [], orders: [], subs: [] };
async function loadDb() {
  try {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) return;
    const r = await fetch(UPSTASH_URL + '/get/db', { headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN } });
    const j = await r.json();
    if (j.result) db = { ...db, ...JSON.parse(j.result) };
  } catch {}
}
async function save() {
  try {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) return;
    await fetch(UPSTASH_URL + '/set/db/' + encodeURIComponent(JSON.stringify(db)), { headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN } });
  } catch {}
}
// NO cargar solo al inicio. Se carga en cada pedido, abajo en el middleware.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => new Intl.NumberFormat('es-MX', { style: 'currency', currency: CUR, maximumFractionDigits: 2 }).format(n);
const slugify = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'producto';
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self'; frame-ancestors 'none'" });
  next();
});
app.use(express.json({ limit: '600kb' }));
// FIX: Antes de cada pedido, leer siempre de Upstash para no usar memoria vacía
app.use(async (req, res, next) => { await loadDb(); next(); });
app.use(express.static(__dirname));

// ── Páginas para clientes (renderizadas en el servidor, ligeras) ──
const MASCOT = '<svg class="mascot" viewBox="0 0 80 90" aria-hidden="true"><path d="M16 30h48l5 52H11z" fill="#6fd01c"/><path d="M28 30c0-14 24-14 24 0" fill="none" stroke="#a6f23a" stroke-width="5"/><rect x="19" y="44" width="19" height="12" rx="5" fill="#06100b"/><rect x="42" y="44" width="19" height="12" rx="5" fill="#06100b"/><path d="M38 49h4" stroke="#06100b" stroke-width="3"/><path d="M30 67q10 9 20 0" fill="none" stroke="#06100b" stroke-width="3" stroke-linecap="round"/></svg>';
const layout = (title, body) => `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0a110e"><title>${esc(title)}</title><link rel="stylesheet" href="/app.css"><body><main class="wrap"><a class="brand" href="/">${MASCOT}<h1>${esc(STORE)}</h1></a>${body}<p id="msg" class="err" role="alert"></p><p class="foot">Pagos protegidos por Mercado Pago · Tarjetas de crédito y débito, saldo y efectivo</p></main><script src="/store.js"></script>`;
const card = p => `<a class="card" href="/p/${esc(p.slug)}"><span class="pimg">${p.img ? `<img alt="${esc(p.title)}" src="${esc(p.img)}">` : ''}</span><span class="pb"><strong>${esc(p.title)}</strong><br><span class="price">${money(p.price)}</span></span></a>`;

app.get('/', (_req, res) => {
  const ps = db.products.filter(p => p.active).reverse();
  const plan = PLAN.amount > 0 ? `<h2>Suscripción mensual</h2><div class="card"><strong>${esc(PLAN.reason)}</strong><div class="price">${money(PLAN.amount)} <small>/ mes</small></div><label for="subemail">Tu correo</label><input id="subemail" type="email" autocomplete="email"><button class="btn" data-sub>Suscribirme</button></div>` : '';
  res.send(layout(STORE, `<p class="mu">Hecho con cariño. Elige tu favorito y paga seguro.</p><section class="grid">${ps.map(card).join('') || '<p class="mu">Pronto habrá productos.</p>'}</section>${plan}`));
});
app.get('/p/:slug', (req, res) => {
  const p = db.products.find(x => x.slug === req.params.slug && x.active);
  if (!p) return res.status(404).send(layout('No encontrado', '<p>Este producto ya no está disponible.</p><a class="btn" href="/">Ver la tienda</a>'));
  p.views = (p.views || 0) + 1; save();
  res.send(layout(p.title, `<a href="/" style="display:inline-block;background:#fff;border:1px solid #ddd;padding:10px 16px;border-radius:999px;text-decoration:none;color:#111;font-weight:800">← Volver al menú principal</a><br><br>${p.img ? `<img class="hero" alt="${esc(p.title)}" src="${esc(p.img)}">` : ''}<h2>${esc(p.title)}</h2>${p.category ? `<span class="pill">${esc(p.category)}</span>` : ''}<p class="mu">${esc(p.desc)}</p><div class="price big">${money(p.price)}</div><button class="btn" data-pay="${esc(p.id)}">Pagar con Mercado Pago</button>`));
});

// ── Pago único (Checkout Pro) ──
app.post('/api/checkout', async (req, res) => {
  const p = db.products.find(x => x.id === req.body?.productId && x.active);
  if (!p) return res.status(400).json({ error: 'Producto no disponible.' });
  try {
    const ref = `order-${crypto.randomUUID()}`;
    const pref = await new Preference(client).create({ body: {
      items: [{ id: p.id, title: p.title, quantity: 1, unit_price: p.price, currency_id: CUR }],
      back_urls: { success: `${APP_URL}/resultado/exito`, failure: `${APP_URL}/resultado/fallo`, pending: `${APP_URL}/resultado/pendiente` },
      ...(publicHttps ? { auto_return: 'approved' } : {}),
      notification_url: process.env.WEBHOOK_URL || undefined,
      external_reference: ref, statement_descriptor: STORE.slice(0, 22)
    } });
    db.orders.push({ id: ref, productId: p.id, title: p.title, amount: p.price, status: 'pending', createdAt: Date.now() }); save();
    res.json({ url: pref.init_point });
  } catch (e) { console.error('checkout', e?.message); res.status(502).json({ error: 'No pudimos iniciar el pago. Intenta de nuevo.' }); }
});

// ── Suscripción mensual (sin plan, pendiente → init_point) ──
app.post('/api/subscribe', async (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (PLAN.amount <= 0 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Revisa tu correo.' });
  try {
    const ref = `sub-${crypto.randomUUID()}`;
    const r = await fetch(`${MP}/preapproval`, { method: 'POST', headers, body: JSON.stringify({
      reason: PLAN.reason, external_reference: ref, payer_email: email,
      auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: PLAN.amount, currency_id: CUR },
      back_url: `${APP_URL}/resultado/suscripcion`, status: 'pending' }) });
    const b = await r.json();
    if (!r.ok || !b.init_point) { console.error('preapproval', r.status, b.message || b.error); return res.status(502).json({ error: 'No pudimos iniciar la suscripción.' }); }
    db.subs.push({ id: ref, mpId: b.id, email, status: b.status, createdAt: Date.now() }); save();
    res.json({ url: b.init_point });
  } catch (e) { console.error('subscribe', e?.message); res.status(502).json({ error: 'No pudimos iniciar la suscripción.' }); }
});

function applyPayment(p) {
  const o = db.orders.find(x => x.id === p.external_reference);
  if (!o || Number(p.transaction_amount) !== o.amount) return;       // el monto debe coincidir con el pedido
  o.status = p.status;
  if (p.status === 'approved' && !o.paidAt) {
    o.paidAt = Date.now(); o.method = p.payment_method_id || '';
    const n = p.payer?.first_name; o.buyer = n ? `${n} ${(p.payer.last_name || '').charAt(0)}.`.trim() : 'Cliente';
    const pr = db.products.find(x => x.id === o.productId); if (pr) pr.sales = (pr.sales || 0) + 1;
  }
  save();
}
app.get('/resultado/:estado', async (req, res) => {
  const { collection_id } = req.query; let extra = '';
  if (/^\d+$/.test(String(collection_id || ''))) {
    try { const p = await new Payment(client).get({ id: collection_id }); applyPayment(p); extra = `<p>Estado verificado: <strong class="ok">${esc(p.status)}</strong></p>`; } catch {}
  }
  const t = { exito: '¡Gracias por tu compra!', fallo: 'El pago no se completó', pendiente: 'Pago pendiente', suscripcion: 'Suscripción en proceso' }[req.params.estado] || 'Resultado';
  res.send(layout(t, `<h2>${t}</h2>${extra}<p class="mu">Te confirmaremos cuando Mercado Pago notifique el pago.</p><a class="btn" href="/">Volver a la tienda</a>`));
});

// ── Webhook: valida firma → responde 200 → procesa ──
app.post('/webhooks/mp', (req, res) => {
  const { ts, v1 } = Object.fromEntries(String(req.get('x-signature') || '').split(',').map(p => p.split('=').map(s => s.trim())));
  const requestId = req.get('x-request-id') || '';
  const dataId = String(req.body?.data?.id ?? req.query['data.id'] ?? '').toLowerCase();
  if (!MP_WEBHOOK_SECRET || !ts || !v1 || !dataId || !requestId) return res.status(400).end();
  const exp = crypto.createHmac('sha256', MP_WEBHOOK_SECRET).update(`id:${dataId};request-id:${requestId};ts:${ts};`).digest('hex');
  if (exp.length !== v1.length || !crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(v1))) return res.status(401).end();
  res.status(200).end();
  queueMicrotask(async () => {
    const type = req.body?.type, key = `${type}:${dataId}:${req.body?.action || ''}:${ts}`;
    if (seen.has(key)) return; seen.add(key);
    const get = async u => (await fetch(`${MP}${u}`, { headers })).json();
    try {
      if (type === 'payment') applyPayment(await get(`/v1/payments/${dataId}`));
      else if (type === 'subscription_preapproval') { const s = await get(`/preapproval/${dataId}`); const x = db.subs.find(y => y.id === s.external_reference); if (x) { x.status = s.status; save(); } }
      else if (type === 'subscription_authorized_payment') console.log('[cobro mensual]', dataId);
    } catch (e) { console.error('webhook', e?.message); }
  });
});

// ── API del panel (requiere cabecera x-admin-key) ──
const admin = (req, res, next) => safeEq(req.get('x-admin-key') || '', ADMIN_KEY) ? next() : res.status(403).json({ error: 'No autorizado.' });
const view = p => ({ ...p, url: `${APP_URL}/p/${p.slug}` });
app.get('/api/admin/products', admin, (_req, res) => res.json(db.products.slice().reverse().map(view)));
app.post('/api/admin/products', admin, (req, res) => {
  const { title, price, category, desc, img } = req.body || {}, pr = Number(price);
  const badImg = img && (!/^data:image\/(jpeg|png|webp);base64,/.test(img) || String(img).length > 400000);
  if (!title || String(title).length > 60 || !(pr > 0 && pr <= 1e6) || badImg) return res.status(400).json({ error: 'Revisa nombre, precio y foto.' });
  const p = { id: crypto.randomUUID(), slug: `${slugify(String(title))}-${crypto.randomBytes(2).toString('hex')}`, title: String(title).trim(), price: Math.round(pr * 100) / 100,
    category: String(category || '').slice(0, 30), desc: String(desc || '').slice(0, 200), img: img || '', active: true, sales: 0, views: 0, createdAt: Date.now() };
  db.products.push(p); save(); res.json(view(p));
});
app.patch('/api/admin/products/:id', admin, (req, res) => {
  const p = db.products.find(x => x.id === req.params.id); if (!p) return res.status(404).json({ error: 'No existe.' });
  if (typeof req.body?.active === 'boolean') p.active = req.body.active; save(); res.json(view(p));
});
app.delete('/api/admin/products/:id', admin, (req, res) => { db.products = db.products.filter(x => x.id !== req.params.id); save(); res.json({ ok: true }); });
app.get('/api/admin/status', admin, (_req, res) => res.json({ webhook: Boolean(MP_WEBHOOK_SECRET), webhookUrl: process.env.WEBHOOK_URL || null, appUrl: APP_URL, publicHttps, currency: CUR }));
app.get('/api/admin/summary', admin, (_req, res) => {
  const paid = db.orders.filter(o => o.status === 'approved' && o.paidAt);
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const t0 = d0.getTime(), y0 = t0 - 864e5;
  const today = paid.filter(o => o.paidAt >= t0), yest = paid.filter(o => o.paidAt >= y0 && o.paidAt < t0);
  const hours = Array(24).fill(0); today.forEach(o => { hours[new Date(o.paidAt).getHours()] += o.amount; });
  res.json({ currency: CUR, count: today.length, total: today.reduce((s, o) => s + o.amount, 0), hours,
    pct: yest.length ? Math.round((today.length - yest.length) / yest.length * 100) : null, recent: db.orders.slice(-15).reverse() });
});
// Suscripciones: pausar / reactivar / cancelar (operador)
const ACTIONS = { pause: 'paused', reactivate: 'authorized', cancel: 'canceled' };
app.post('/api/admin/subscriptions/:id/:action', admin, async (req, res) => {
  const status = ACTIONS[req.params.action]; if (!status) return res.status(400).json({ error: 'Acción no permitida.' });
  const r = await fetch(`${MP}/preapproval/${encodeURIComponent(req.params.id)}`, { method: 'PUT', headers, body: JSON.stringify({ status }) });
  const b = await r.json(); res.status(r.status).json({ id: b.id, status: b.status });
});
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, "admin.html")));

export default app;
