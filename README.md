# Mini Tienda · Mercado Pago

Tienda ligera para vender por WhatsApp, Instagram y TikTok: subes una foto, pones el precio y compartes un link con botón de pago. Panel de administración oscuro con acentos verdes, sin base de datos externa y con un solo servidor Node.js.

> Estado: **MVP funcional**. Probado solo a nivel de sintaxis; haz las pruebas de la sección [Pruebas](#pruebas) con credenciales de prueba antes de cobrar.

## Diseño de referencia
Las capturas del prototipo original están en [`docs/referencia/`](docs/referencia): Inicio, Productos, Pagos y Crear producto. La app sigue su estilo: fondo oscuro, verde lima `#a6f23a`, mascota de bolsa con lentes y navegación inferior de 4 pestañas.

## Características
- **Panel `/admin`** (móvil primero): Inicio (ventas de hoy, gráfica por hora, crear producto), Productos, Pagos y Ventas.
- **Tienda pública `/`** y **página por producto `/p/<slug>`**, con botón "Pagar con Mercado Pago".
- **Pago único con Checkout Pro**: el cliente paga en la página segura de Mercado Pago; tú no manejas datos de tarjeta.
- **Suscripción mensual opcional** (`PLAN_AMOUNT`), con redirección al `init_point`.
- **Webhooks con firma HMAC-SHA256**, deduplicación y verificación del monto.
- **Compartir** por WhatsApp o menú del teléfono, y copiar link.
- **Seguridad básica**: precios solo en el servidor, clave de administrador, CSP estricta, sin dependencias de front.
- **Ligera**: 3 dependencias (`express`, `mercadopago`, `dotenv`), datos en `data/db.json`.

## Estructura
```
mp-mini-tienda/
├── server.js            # API, tienda pública, webhook y pagos
├── public/
│   ├── admin.html       # panel (SPA ligera)
│   ├── admin.js
│   ├── store.js         # botones de pago de la tienda
│   └── app.css          # tema oscuro/verde compartido
├── data/                # db.json se crea solo (ignorado por git)
├── docs/
│   ├── MVP.md           # formato MVP completo
│   ├── COMANDOS.md      # todos los comandos (npm, git, ngrok, pruebas, deploy)
│   └── referencia/      # capturas del diseño
├── .env.example · Dockerfile · LICENSE · package.json
```

## Inicio rápido
```bash
cp .env.example .env              # edita MP_ACCESS_TOKEN y ADMIN_KEY
npm install express mercadopago dotenv
npm start
```
Abre `http://localhost:3000/admin` (clave = `ADMIN_KEY`) y crea tu primer producto. Tienda pública: `http://localhost:3000/`.

## Variables de entorno
| Variable | Obligatoria | Descripción |
|---|---|---|
| `MP_ACCESS_TOKEN` | Sí | Access Token de la pestaña **Prueba** (luego **Producción**) |
| `ADMIN_KEY` | Sí | Clave del panel, mínimo 8 caracteres |
| `MP_WEBHOOK_SECRET` | Recomendada | Clave secreta de la firma del webhook |
| `WEBHOOK_URL` | Recomendada | URL HTTPS pública de `/webhooks/mp` |
| `APP_URL` | Producción | Dominio HTTPS (activa el regreso automático tras pagar) |
| `STORE_NAME` | No | Nombre de la tienda |
| `CURRENCY_ID` | No | `MXN` por defecto |
| `TZ` | No | Zona horaria para "ventas de hoy" |
| `PLAN_NAME` / `PLAN_AMOUNT` | No | Suscripción mensual (0 = desactivada) |
| `PORT`, `DB_FILE` | No | Puerto y ruta de la base JSON |

## Integración con Mercado Pago (México)
1. Crea una aplicación en el panel de desarrolladores de `mercadopago.com.mx`.
2. Copia el Access Token de la pestaña **Prueba** a `MP_ACCESS_TOKEN`. No existe sandbox aparte: la API es la misma y solo cambian las credenciales.
3. Crea un usuario de prueba **vendedor** y otro **comprador** desde el panel. El comprador solo sirve para iniciar sesión en el checkout; sus datos **no** van en `.env`.
4. Expón tu servidor: `ngrok http 3000`.
5. En el panel, Webhooks: URL `https://TU-URL/webhooks/mp` y eventos `payment`, `subscription_preapproval`, `subscription_authorized_payment`. Copia la clave de firma a `MP_WEBHOOK_SECRET` y la URL a `WEBHOOK_URL`.
6. Para producción cambia a credenciales de **Producción** y define `APP_URL` con HTTPS.

Tarjetas de prueba de México (nombre del titular `APRO` para aprobar; el resto de datos y otros escenarios están en la [documentación oficial](https://www.mercadopago.com.mx/developers/en/docs/your-integrations/test/cards)):

| Tipo | Marca | Número |
|---|---|---|
| Crédito | Mastercard | 5474 9254 3267 0366 |
| Crédito | Visa | 4075 5957 1648 3764 |
| Crédito | Amex | 3711 803032 57522 |
| Débito | Mastercard | 5579 0534 6148 2647 |
| Débito | Visa | 4189 1412 2126 7633 |

## Pruebas
1. `npm run check` valida la sintaxis.
2. Crea un producto, abre su link y paga con el comprador de prueba.
3. Verifica que llega el webhook (log `webhook`) y que Ventas muestra el pedido como **Pagado**.
4. Si usas suscripción, define `PLAN_AMOUNT`, suscríbete con el correo del comprador de prueba y confirma el estado `authorized`.

## API del panel (cabecera `x-admin-key`)
| Método | Ruta | Uso |
|---|---|---|
| GET/POST | `/api/admin/products` | Listar / crear |
| PATCH/DELETE | `/api/admin/products/:id` | Pausar-activar / eliminar |
| GET | `/api/admin/summary` | Ventas de hoy y pedidos recientes |
| GET | `/api/admin/status` | Estado de la configuración de pagos |
| POST | `/api/admin/subscriptions/:id/:action` | `pause`, `reactivate`, `cancel` |

Rutas públicas: `GET /`, `GET /p/:slug`, `POST /api/checkout`, `POST /api/subscribe`, `POST /webhooks/mp`.

## Despliegue
Cualquier servicio con Node 18+ o Docker (Render, Railway, Fly.io, VPS). Define las variables de entorno, **un volumen persistente para `data/`** y HTTPS. Ver [`docs/COMANDOS.md`](docs/COMANDOS.md).

## Límites conocidos y siguientes pasos
- Base JSON de un solo servidor: migra a SQLite/Postgres si tienes mucho tráfico.
- Las fotos se guardan comprimidas (≤ 400 KB) dentro del JSON; usa almacenamiento de archivos o CDN al crecer.
- Un solo administrador con clave compartida; añade usuarios y roles si hay equipo.
- Sin carrito (un producto por pago), inventario ni envíos: están en el plan de la versión 2 (`docs/MVP.md`).
- Cumple con la normativa de comercio electrónico y de cancelación de suscripciones de tu país.

## Licencia
MIT. Ver [LICENSE](LICENSE).
