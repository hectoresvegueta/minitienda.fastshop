import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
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
const PLAN = { reason: process.env.PLAN_NAME || 'Plan mensual', amount: Number(process.env.PLAN_AMOUNT) || 0 };
const MP = 'https://api.mercadopago.com';
const headers = { Authorization: `Bearer ${MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' };
const client = new MercadoPagoConfig({ accessToken: MP_ACCESS_TOKEN });

// — Upstash SIN memoria global, con fila para que no se pisen —
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
let seen = new Set();
let writeLock = Promise.resolve();

async function getDb() {
  try {
    if (!UPSTASH_URL || !UPSTASH_TOKEN) return { products: [], orders: [], subs: [], coupons: [] };
    const r = await fetch(UPSTASH_URL + '/get/db', { headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN }, cache: 'no-store' });
    const j = await r.json();
    if (j.result) {
      const d = JSON.parse(j.result);
      return { products: d.products || [], orders: d.orders || [], subs: d.subs || [], coupons: d.coupons || [{ code: 'BIENVENIDA10', pct: 10, active: true, uses: 0 }] };
    }
    return { products: [], orders: [], subs: [], coupons: [{ code: 'BIENVENIDA10', pct: 10, active: true, uses: 0 }] };
  } catch { return { products: [], orders: [], subs: [], coupons: [] }; }
}
async function setDb(newDb) {
  if (!UPSTASH_URL || !UPSTASH_TOKEN) return;
  await fetch(UPSTASH_URL + '/set/db/' + encodeURIComponent(JSON.stringify(newDb)), { headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN } });
}
async function withLock(fn) {
  let release;
  const next = new Promise(r => release = r);
  const prev = writeLock;
  writeLock = next;
  await prev;
  try { return await fn(); } finally { release(); }
}
async function updateDb(fn) {
  return withLock(async () => {
    const db = await getDb();
    const out = await fn(db);
    await setDb(db);
    return out;
  });
}
function finalPrice(p) {
  if (p.onOffer && p.offerPrice && Number(p.offerPrice) > 0) return Number(p.offerPrice);
  return Number(p.price);
}
function priceWithCoupon(p, coupon) {
  let pr = finalPrice(p);
  if (coupon && coupon.active) pr = Math.round(pr * (100 - Number(coupon.pct)) / 100 * 100) / 100;
  return pr;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => new Intl.NumberFormat('es-MX', { style: 'currency', currency: CUR, maximumFractionDigits: 2 }).format(n);
const slugify = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'producto';
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest(); return crypto.timingSafeEqual(x, y); };

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:[STRIPPED] script-src 'self'; style-src 'self'; frame-ancestors 'none'", 'Cache-Control': 'no-store' });
  next();
});
app.use(express.json({ limit: '600kb' }));
app.use(express.static(__dirname, { maxAge: 0 }));

const MASCOT = '<svg class="mascot" viewBox="0 0 80 90" aria-hidden="true"><path d="M16 30h48l5 52H11z" fill="#6fd01c"/><path d="M28 30c0-14 24-14 24 0" fill="none" stroke="#a6f23a" stroke-width="5"/><rect x="19" y="44" width="19" height="12" rx="5" fill="#06100b"/><rect x="42" y="44" width="19" height="12" rx="5" fill="#06100b"/><path d="M38 49h4" stroke="#06100b" stroke-width="3"/><path d="M30 67q10 9 20 0" fill="none" stroke="#06100b" stroke-width="3" stroke-linecap="round"/></svg>';
const layout = (title, body) => `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0a110e"><title>${esc(title)}</title><link rel="stylesheet" href="/app.css"><body><main class="wrap"><a class="brand" href="/">${MASCOT}<h1>${esc(STORE)}</h1></a>${body}<p id="msg" class="err" role="alert"></p><p class="foot">Pagos protegidos por 【entity-Mercado Pago¦canonical_name=Mercado Pago】 · Tarjetas de crédito y débito, saldo y efectivo</p></main><script src="/store.js"></script>`;
const card = p => {
  const fp = finalPrice(p);
  const isOffer = p.onOffer && p.offerPrice;
  const off = isOffer ? Math.round((1 - fp / Number(p.price)) * 100) : 0;
  return `<a class="card" href="/p/${esc(p.slug)}"><span class="pimg">${p.img ? `<img alt="${esc(p.title)}" src="${esc(p.img)}">` : ''}</span><span class="pb"><strong>${esc(p.title)}</strong><br>${isOffer ? `<span style="text-decoration:line-through;opacity:.6">${money(p.price)}</span> <span class="price">${money(fp)}</span> <span class="pill" style="background:#ff2d55;color:#fff">-${off}% OFERTA</span>` : `<span class="price">${money(fp)}</span>`}${p.stock !== undefined ? `<br><small>Stock: ${p.stock}</small>` : ''}</span></a>`;
};

app.get('/', async (req, res) => {
  const db = await getDb();
  const q = String(req.query.q || '').toLowerCase().trim();
  const cat = String(req.query.cat || '').trim();
  const onlyOffer = req.query.oferta === '1';
  const onlyModa = req.query.moda === '1';
  let ps = db.products.filter(p => p.active);
  if (q) ps = ps.filter(p => p.title.toLowerCase().includes(q) || String(p.desc || '').toLowerCase().includes(q));
  if (cat) ps = ps.filter(p => p.category === cat);
  if (onlyOffer) ps = ps.filter(p => p.onOffer);
  if (onlyModa) ps = ps.filter(p => String(p.category || '').toLowerCase().includes('moda') || p.isFashion);
  const all = db.products.filter(p => p.active);
  const cats = [...new Set(all.filter(p => p.category).map(p => p.category))];
  const ofertas = all.filter(p => p.onOffer);
  const moda = all.filter(p => String(p.category || '').toLowerCase().includes('moda') || p.isFashion);
  const plan = PLAN.amount > 0 ? `<h2>Suscripción mensual</h2><div class="card"><strong>${esc(PLAN.reason)}</strong><div class="price">${money(PLAN.amount)} <small>/ mes</small></div><label>Tu correo</label><input id="subemail" type="email"><button class="btn" data-sub>Suscribirme</button></div>` : '';
  const menu = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0"><a href="/" class="pill" style="background:#111;color:#fff;text-decoration:none;padding:10px 14px">Todos</a>${cats.map(c => `<a href="/?cat=${encodeURIComponent(c)}" class="pill" style="background:#eee;text-decoration:none;padding:10px 14px;color:#111">${esc(c)}</a>`).join('')}<a href="/?oferta=1" class="pill" style="background:#ff2d55;color:#fff;text-decoration:none;padding:10px 14px">🔥 Ofertas</a><a href="/?moda=1" class="pill" style="background:#111;color:#fff;text-decoration:none;padding:10px 14px">👗 Moda</a></div>`;
  const cupon = `<div style="background:#fff3cd;border:1px dashed #ff9800;padding:14px;border-radius:14px;margin:12px 0"><strong>🎟️ Cupón BIENVENIDA10:</strong> 10% de descuento en tu primer pedido. Escríbelo al pagar.</div>`;
  const searchBar = `<form method="get" action="/" style="display:flex;gap:8px;margin:12px 0;flex-wrap:wrap"><input name="q" value="${esc(req.query.q || '')}" placeholder="Buscar producto..." style="flex:1;padding:12px;border-radius:12px;border:1px solid #ddd"><select name="cat" style="padding:12px;border-radius:12px;border:1px solid #ddd"><option value="">Todas las categorias</option>${cats.map(c => `<option value="${esc(c)}" ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><button class="btn" type="submit">Buscar</button></form>`;
  const ofertasHtml = !q && !cat && !onlyOffer && !onlyModa && ofertas.length ? `<h2>🔥 Ofertas de hoy</h2><section class="grid">${ofertas.slice().reverse().map(card).join('')}</section>` : '';
  const modaHtml = !q && !cat && !onlyOffer && !onlyModa && moda.length ? `<h2>👗 Moda destacada</h2><section class="grid">${moda.slice().reverse().map(card).join('')}</section>` : '';
  ps = ps.reverse();
  res.send(layout(STORE, `<p class="mu">Hecho con cariño. Elige tu favorito y paga seguro.</p>${menu}${cupon}${searchBar}${ofertasHtml}${modaHtml}<h2>${onlyOffer ? 'Ofertas' : onlyModa ? 'Moda' : cat ? esc(cat) : 'Todos los productos'}</h2><section class="grid">${ps.map(card).join('') || '<p class="mu">Pronto habrá productos.</p>'}</section>${plan}`));
});

app.get('/p/:slug', async (req, res) => {
  const db = await getDb();
  const p = db.products.find(x => x.slug === req.params.slug && x.active);
  if (!p) return res.status(404).send(layout('No encontrado', '<p>Este producto ya no está disponible.</p><a class="btn" href="/">Ver productos</a>'));
  updateDb(async (fresh) => { const fp = fresh.products.find(x => x.slug === req.params.slug); if (fp) fp.views = (fp.views || 0) + 1; }).catch(()=>{});
  const fp = finalPrice(p);
  res.send(layout(p.title, `<a href="/" style="display:inline-block;background:#fff;border:1px solid #ddd;padding:10px 16px;border-radius:999px;text-decoration:none;color:#111;font-weight:800">← Volver al menú principal</a><br><br>${p.img ? `<img class="hero" alt="${esc(p.title)}" src="${esc(p.img)}">` : ''}<h2>${esc(p.title)}</h2>${p.category ? `<span class="pill">${esc(p.category)}</span>` : ''}${p.onOffer ? `<span class="pill" style="background:#ff2d55;color:#fff">OFERTA</span>` : ''}${p.isFashion ? `<span class="pill">👗 MODA</span>` : ''}<p class="mu">${esc(p.desc)}</p>${p.stock !== undefined ? `<p class="mu">Stock disponible: <strong>${p.stock}</strong></p>` : ''}<div>${p.onOffer ? `<span style="text-decoration:line-through;opacity:.6">${money(p.price)}</span> ` : ''}<span class="price big">${money(fp)}</span></div><label>Cupón (opcional)</label><input id="cupon" placeholder="Ej: BIENVENIDA10" style="padding:12px;border-radius:12px;border:1px solid #ddd;width:100%;margin:8px 0"><button class="btn" data-pay="${esc(p.id)}">Pagar con 【entity-Mercado Pago¦canonical_name=Mercado Pago】</button><p class="mu">Si tienes cupón, escríbelo antes de pagar. Se aplica el descuento.</p>`));
});

app.get('/api/products', async (_req, res) => {
  const db = await getDb();
  const q = String(_req.query.q || '').toLowerCase().trim();
  const cat = String(_req.query.cat || '').trim();
  let ps = db.products.filter(p => p.active);
  if (q) ps = ps.filter(p => p.title.toLowerCase().includes(q));
  if (cat) ps = ps.filter(p => p.category === cat);
  if (_req.query.oferta === '1') ps = ps.filter(p => p.onOffer);
  if (_req.query.moda === '1') ps = ps.filter(p => String(p.category || '').toLowerCase().includes('moda') || p.isFashion);
  res.json(ps.reverse());
});
app.get('/api/categories', async (_req, res) => {
  const db = await getDb();
  res.json([...new Set(db.products.filter(p => p.active && p.category).map(p => p.category))]);
});
app.get('/api/coupons', async (_req, res) => {
  const db = await getDb();
  res.json((db.coupons || []).filter(c => c.active).map(c => ({ code: c.code, pct: c.pct })));
});
app.post('/api/validate-coupon', async (req, res) => {
  const db = await getDb();
  const code = String(req.body?.code || '').trim().toUpperCase();
  const c = (db.coupons || []).find(x => x.code.toUpperCase() === code && x.active);
  if (!c) return res.status(400).json({ error: 'Cupón no válido.' });
  res.json({ code: c.code, pct: c.pct });
});
app.get('/api/health', async (_req, res) => {
  const db = await getDb();
  res.json({ ok: true, products: db.products.length, orders: db.orders.length, coupons: (db.coupons || []).length });
});

// — Pago único —
app.post('/api/checkout', async (req, res) => {
  const db = await getDb();
  const p = db.products.find(x => x.id === req.body?.productId && x.active);
  if (!p) return res.status(400).json({ error: 'Producto no disponible.' });
  if (p.stock !== undefined && p.stock <= 0) return res.status(400).json({ error: 'Sin stock.' });
  let coupon = null;
  const code = String(req.body?.coupon || req.body?.cupon || '').trim().toUpperCase();
  if (code) coupon = (db.coupons || []).find(x => x.code.toUpperCase() === code && x.active);
  const amount = priceWithCoupon(p, coupon);
  try {
    const ref = `order-${crypto.randomUUID()}`;
    const pref = await new Preference(client).create({ body: {
      items: [{ id: p.id, title: p.title + (coupon ? ` (Cupón ${coupon.code})` : ''), quantity: 1, unit_price: amount, currency_id: CUR }],
      back_urls: { success: `${APP_URL}/resultado/exito`, failure: `${APP_URL}/resultado/fallo`, pending: `${APP_URL}/resultado/pendiente` },
      ...(publicHttps ? { auto_return: 'approved' } : {}),
      notification_url: process.env.WEBHOOK_URL || undefined,
      external_reference: ref, statement_descriptor: STORE.slice(0, 22)
    } });
    await updateDb(async (fresh) => { fresh.orders.push({ id: ref, productId: p.id, title: p.title, amount, originalAmount: Number(p.price), coupon: coupon ? coupon.code : null, status: 'pending', createdAt: Date.now() }); if (coupon) { const cc = fresh.coupons.find(x => x.code === coupon.code); if (cc) cc.uses = (cc.uses || 0) + 1; } });
    res.json({ url: pref.init_point, amount });
  } catch (e) { console.error('checkout', e?.message); res.status(502).json({ error: 'No pudimos iniciar el pago. Intenta de nuevo.' }); }
});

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
    if (!r.ok || !b.init_point) return res.status(502).json({ error: 'No pudimos iniciar la suscripción.' });
    await updateDb(async (fresh) => { fresh.subs.push({ id: ref, mpId: b.id, email, status: b.status, createdAt: Date.now() }); });
    res.json({ url: b.init_point });
  } catch (e) { console.error('subscribe', e?.message); res.status(502).json({ error: 'No pudimos iniciar la suscripción.' }); }
});

async function applyPayment(p) {
  await updateDb(async (db) => {
    const o = db.orders.find(x => x.id === p.external_reference);
    if (!o || Number(p.transaction_amount) !== o.amount) return;
    o.status = p.status;
    if (p.status === 'approved' && !o.paidAt) {
      o.paidAt = Date.now(); o.method = p.payment_method_id || '';
      const n = p.payer?.first_name; o.buyer = n ? `${n} ${(p.payer.last_name || '').charAt(0)}.`.trim() : 'Cliente';
      const pr = db.products.find(x => x.id === o.productId);
      if (pr) { pr.sales = (pr.sales || 0) + 1; if (pr.stock !== undefined && pr.stock > 0) pr.stock -= 1; }
    }
  });
}
app.get('/resultado/:estado', async (req, res) => {
  const { collection_id } = req.query; let extra = '';
  if (/^\d+$/.test(String(collection_id || ''))) {
    try { const p = await new Payment(client).get({ id: collection_id }); await applyPayment(p); extra = `<p>Estado verificado: <strong class="ok">${esc(p.status)}</strong></p>`; } catch {}
  }
  const t = { exito: '¡Gracias por tu compra!', fallo: 'El pago no se completó', pendiente: 'Pago pendiente', suscripcion: 'Suscripción en proceso' }[req.params.estado] || 'Resultado';
  res.send(layout(t, `<h2>${t}</h2>${extra}<p class="mu">Te confirmaremos cuando Mercado Pago notifique el pago.</p><a class="btn" href="/">Volver a la tienda</a>`));
});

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
    if (seen.size > 1000) seen.clear();
    const get = async u => (await fetch(`${MP}${u}`, { headers })).json();
    try {
      if (type === 'payment') await applyPayment(await get(`/v1/payments/${dataId}`));
      else if (type === 'subscription_preapproval') { const s = await get(`/preapproval/${dataId}`); await updateDb(async (db) => { const x = db.subs.find(y => y.id === s.external_reference); if (x) x.status = s.status; }); }
    } catch (e) { console.error('webhook', e?.message); }
  });
});

// — Panel Admin —
const admin = (req, res, next) => safeEq(req.get('x-admin-key') || '', ADMIN_KEY) ? next() : res.status(403).json({ error: 'No autorizado.' });
const view = p => ({ ...p, finalPrice: finalPrice(p), url: `${APP_URL}/p/${p.slug}` });
app.get('/api/admin/products', admin, async (_req, res) => {
  const db = await getDb();
  res.json(db.products.slice().reverse().map(view));
});
app.post('/api/admin/products', admin, async (req, res) => {
  const { title, price, category, desc, img, stock, offerPrice, onOffer, isFashion } = req.body || {}, pr = Number(price);
  const badImg = img && (!/^data:image\/(jpeg|png|webp);base64,[STRIPPED].test(img) || String(img).length > 400000);
  if (!title || String(title).length > 60 || !(pr > 0 && pr <= 1e6) || badImg) return res.status(400).json({ error: 'Revisa nombre, precio y foto.' });
  const p = { id: crypto.randomUUID(), slug: `${slugify(String(title))}-${crypto.randomBytes(2).toString('hex')}`, title: String(title).trim(), price: Math.round(pr * 100) / 100,
    category: String(category || 'Moda').slice(0, 30), desc: String(desc || '').slice(0, 200), img: img || '', stock: stock === undefined || stock === '' ? 100 : Number(stock),
    offerPrice: offerPrice ? Number(offerPrice) : null, onOffer: Boolean(onOffer), isFashion: Boolean(isFashion) || String(category || '').toLowerCase().includes('moda'), active: true, sales: 0, views: 0, createdAt: Date.now() };
  await updateDb(async (fresh) => { fresh.products.push(p); });
  res.json(view(p));
});
app.patch('/api/admin/products/:id', admin, async (req, res) => {
  const b = req.body || {};
  let found = null;
  await updateDb(async (fresh) => {
    const p = fresh.products.find(x => x.id === req.params.id);
    if (!p) return;
    found = p;
    if (typeof b.active === 'boolean') p.active = b.active;
    if (b.title) p.title = String(b.title).slice(0, 60);
    if (b.price !== undefined && Number(b.price) > 0) p.price = Math.round(Number(b.price) * 100) / 100;
    if (b.category !== undefined) p.category = String(b.category).slice(0, 30);
    if (b.desc !== undefined) p.desc = String(b.desc).slice(0, 200);
    if (b.img !== undefined) p.img = b.img;
    if (b.stock !== undefined && Number(b.stock) >= 0) p.stock = Number(b.stock);
    if (b.offerPrice !== undefined) p.offerPrice = b.offerPrice ? Number(b.offerPrice) : null;
    if (b.onOffer !== undefined) p.onOffer = Boolean(b.onOffer);
    if (b.isFashion !== undefined) p.isFashion = Boolean(b.isFashion);
  });
  if (!found) return res.status(404).json({ error: 'No existe.' });
  res.json(view(found));
});
app.delete('/api/admin/products/:id', admin, async (req, res) => {
  await updateDb(async (fresh) => { fresh.products = fresh.products.filter(x => x.id !== req.params.id); });
  res.json({ ok: true });
});
app.get('/api/admin/coupons', admin, async (_req, res) => {
  const db = await getDb();
  res.json(db.coupons || []);
});
app.post('/api/admin/coupons', admin, async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const pct = Number(req.body?.pct);
  if (!code || !(pct > 0 && pct < 90)) return res.status(400).json({ error: 'Código o % no válido.' });
  let out = null;
  await updateDb(async (fresh) => {
    if (!fresh.coupons) fresh.coupons = [];
    if (fresh.coupons.find(c => c.code === code)) return;
    out = { code, pct, active: true, uses: 0 };
    fresh.coupons.push(out);
  });
  res.json(out || { error: 'Ya existe' });
});
app.patch('/api/admin/coupons/:code', admin, async (req, res) => {
  await updateDb(async (fresh) => {
    const c = (fresh.coupons || []).find(x => x.code === req.params.code.toUpperCase());
    if (c && typeof req.body?.active === 'boolean') c.active = req.body.active;
  });
  res.json({ ok: true });
});
app.get('/api/admin/orders', admin, async (_req, res) => {
  const db = await getDb();
  res.json(db.orders.slice().reverse());
});
app.get('/api/admin/status', admin, (_req, res) => res.json({ webhook: Boolean(MP_WEBHOOK_SECRET), webhookUrl: process.env.WEBHOOK_URL || null, appUrl: APP_URL, publicHttps, currency: CUR }));
app.get('/api/admin/summary', admin, async (_req, res) => {
  const db = await getDb();
  const paid = db.orders.filter(o => o.status === 'approved' && o.paidAt);
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const t0 = d0.getTime(), y0 = t0 - 864e5;
  const today = paid.filter(o => o.paidAt >= t0), yest = paid.filter(o => o.paidAt >= y0 && o.paidAt < t0);
  const hours = Array(24).fill(0); today.forEach(o => { hours[new Date(o.paidAt).getHours()] += o.amount; });
  res.json({ currency: CUR, count: today.length, total: today.reduce((s, o) => s + o.amount, 0), hours,
    pct: yest.length ? Math.round((today.length - yest.length) / yest.length * 100) : null, recent: db.orders.slice(-15).reverse() });
});
const ACTIONS = { pause: 'paused', reactivate: 'authorized', cancel: 'canceled' };
app.post('/api/admin/subscriptions/:id/:action', admin, async (req, res) => {
  const status = ACTIONS[req.params.action]; if (!status) return res.status(400).json({ error: 'Acción no permitida.' });
  const r = await fetch(`${MP}/preapproval/${encodeURIComponent(req.params.id)}`, { method: 'PUT', headers, body: JSON.stringify({ status }) });
  const b = await r.json(); res.status(r.status).json({ id: b.id, status: b.status });
});
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, "admin.html")));

export default app;
