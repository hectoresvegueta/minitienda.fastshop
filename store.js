const msg = document.getElementById('msg');
async function go(url, body, btn) {
  const label = btn.textContent; btn.disabled = true; btn.textContent = 'Redirigiendo…'; msg.textContent = '';
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok || !j.url) throw new Error(j.error || 'Error');
    location.href = j.url;
  } catch (e) { msg.textContent = e.message; btn.disabled = false; btn.textContent = label; }
}
document.addEventListener('click', e => {
  const p = e.target.closest('[data-pay]'); if (p) go('/api/checkout', { productId: p.dataset.pay }, p);
  const s = e.target.closest('[data-sub]'); if (s) go('/api/subscribe', { email: document.getElementById('subemail').value }, s);
});
