# Comandos

## Instalar y ejecutar
```bash
cp .env.example .env
npm install express mercadopago dotenv
npm start                 # producción
npm run dev               # recarga automática
npm run check             # valida sintaxis
```

## Exponer el servidor para webhooks
```bash
ngrok http 3000           # copia la URL https y úsala en WEBHOOK_URL y en el panel de Mercado Pago
```

## Probar la API
```bash
export KEY=tu-ADMIN_KEY
curl -H "x-admin-key: $KEY" http://localhost:3000/api/admin/summary
curl -H "x-admin-key: $KEY" http://localhost:3000/api/admin/products
curl -X PATCH -H "x-admin-key: $KEY" -H "Content-Type: application/json" \
  -d '{"active":false}' http://localhost:3000/api/admin/products/ID
curl -X POST -H "x-admin-key: $KEY" http://localhost:3000/api/admin/subscriptions/ID_MP/cancel
```

## Git y GitHub
```bash
git init
git add .
git status                # confirma que .env NO aparece
git commit -m "feat: mini tienda con Mercado Pago"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/mini-tienda-mercadopago.git
git push -u origin main
```
Con GitHub CLI: `gh repo create mini-tienda-mercadopago --private --source=. --push`

Si subiste `.env` por error: revoca las credenciales en Mercado Pago de inmediato y genera nuevas.

## Docker
```bash
docker build -t mini-tienda .
docker run -d --name mini-tienda -p 3000:3000 --env-file .env -v $(pwd)/data:/app/data mini-tienda
docker logs -f mini-tienda
```

## Despliegue (Render, Railway, Fly.io)
- Comando de arranque: `node server.js`
- Comando de instalación: `npm install express mercadopago dotenv`
- Variables: las de `.env.example`, con `APP_URL` en HTTPS
- Volumen persistente montado en `/app/data`

## Pasar a producción
1. Cambia `MP_ACCESS_TOKEN` por el de **Producción** y actualiza `MP_WEBHOOK_SECRET`.
2. Define `APP_URL=https://tudominio.com` y `WEBHOOK_URL=https://tudominio.com/webhooks/mp`.
3. Haz una compra real de bajo monto y verifica el pedido en Ventas.
4. Haz respaldos de `data/db.json`.
