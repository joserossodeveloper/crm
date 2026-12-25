# CRM con WhatsApp Business

CRM de ventas en español con bandeja de WhatsApp integrada mediante la **API oficial de WhatsApp Business (Cloud API de Meta)**.

- [Qué incluye](#qué-incluye)
- [Probarlo en tu computadora](#1-probarlo-en-tu-computadora)
- [Publicarlo en internet](#2-publicarlo-en-internet)
- [Conectar WhatsApp Business](#3-conectar-whatsapp-business)
- [Seguridad y respaldos](#seguridad-y-respaldos)
- [Problemas frecuentes](#problemas-frecuentes)
- [Para desarrolladores](#para-desarrolladores)

## Qué incluye

| Sección | Para qué sirve |
| --- | --- |
| **Inicio** | Ventas del mes, chats sin responder, tareas de hoy y embudo. |
| **Bandeja** | Chats de WhatsApp del equipo: texto, imágenes, audios, documentos, plantillas, respuestas rápidas, notas internas y estados de entrega y lectura. |
| **Negocios** | Tablero de ventas por etapas; se arrastran las tarjetas. |
| **Contactos y empresas** | Fichas con historial, etiquetas, importar y exportar CSV, unir duplicados. |
| **Tareas** | Llamadas, reuniones y pendientes por persona. |
| **Cotizaciones y productos** | Cotizaciones con impuestos y descuentos. El cliente las abre y las acepta desde su celular. |
| **Reportes** | Ventas, tasa de cierre, motivos de pérdida, resultados por vendedor y tiempo de respuesta. |
| **Ajustes** | WhatsApp, plantillas, mensajes automáticos, horario, etapas, etiquetas y equipo (administradores y vendedores). |

Mientras no conectes WhatsApp, la bandeja funciona en **modo de simulación**: puedes practicar sin que ningún mensaje le llegue a nadie.

## 1. Probarlo en tu computadora

Necesitas [Node.js](https://nodejs.org) 22 o superior y [Git](https://git-scm.com).

```bash
git clone https://github.com/joserossodeveloper/crm.git
cd crm
npm install
npm run dev
```

Abre <http://localhost:3000>. La primera pantalla te pide el nombre de tu empresa y crea tu usuario administrador. Puedes empezar con datos de ejemplo y borrarlos después en **Ajustes › Empresa**.

No hace falta instalar una base de datos: en local se guarda todo en la carpeta `.data/`.

## 2. Publicarlo en internet

WhatsApp solo puede entregar mensajes a una dirección pública con `https`, así que este paso va antes de conectarlo.

> **Crea tu usuario en cuanto publiques el CRM.** Quien abra primero la dirección verá la pantalla inicial y podrá crear la cuenta de administrador.

### Opción A: Render (la más sencilla)

1. Crea una cuenta en [render.com](https://render.com) y conéctala con tu GitHub.
2. Elige **New › Blueprint** y selecciona este repositorio. El archivo `render.yaml` crea el CRM, la base de datos y la clave de cifrado.
3. Cuando termine, abre la dirección `https://….onrender.com` y crea tu usuario.

El archivo usa los planes gratuitos para que puedas probar. **No sirven para trabajar con clientes reales**: la base de datos gratuita vence a los 30 días y después se borra, y el servicio se duerme tras 15 minutos sin visitas. Pasa los dos a un plan de pago desde el panel de Render antes de empezar en serio, y cambia también las dos líneas `plan: free` de `render.yaml` por el plan elegido, para que no se reviertan. Condiciones vigentes: [render.com/docs/free](https://render.com/docs/free).

### Opción B: tu propio servidor con Docker

Crea un archivo `.env` junto a `docker-compose.yml`:

```bash
APP_SECRET=        # genérala con: openssl rand -hex 32
POSTGRES_PASSWORD= # genérala con: openssl rand -hex 16
APP_URL=https://crm.tuempresa.com
```

```bash
docker compose up -d --build
```

El CRM queda en el puerto 3000 de ese equipo, sin salida directa a internet. Pon delante un proxy con https que envíe la cabecera `X-Forwarded-Proto`; con [Caddy](https://caddyserver.com) basta esto:

```
crm.tuempresa.com {
    reverse_proxy 127.0.0.1:3000
}
```

### Opción C: cualquier alojamiento con Node.js

Necesita PostgreSQL y estas variables: `DATABASE_URL`, `APP_SECRET` y `APP_URL`. Luego `npm ci`, `npm run build` y `npm start`. Las tablas se crean y actualizan solas al arrancar.

## 3. Conectar WhatsApp Business

Entra al CRM como administrador y abre **Ajustes › WhatsApp**. Ahí están los campos por llenar y los valores para copiar. Meta cambia los nombres de sus menús con frecuencia; pueden variar un poco.

### Antes de empezar

- Una cuenta en [Meta Business](https://business.facebook.com).
- Un número de teléfono para la API. Si ya lo usas en la app de WhatsApp, revisa antes las condiciones de Meta para pasarlo a la API. Para probar, Meta te da un número de prueba gratuito.

### Pasos

1. **Crea la app.** En [developers.facebook.com/apps](https://developers.facebook.com/apps) crea una app y agrégale **WhatsApp**.
2. **Copia los identificadores.** En **WhatsApp › Configuración de la API** están el *identificador del número de teléfono* y el *identificador de la cuenta de WhatsApp Business*.
3. **Crea un token permanente.** En **Configuración del negocio › Usuarios del sistema**, agrega un usuario administrador, asígnale la app y la cuenta de WhatsApp, y genera un token con los permisos `whatsapp_business_messaging` y `whatsapp_business_management`. El token temporal que muestra Meta caduca en horas.
4. **Copia la clave secreta** en **Configuración de la app › Básica**.
5. **Pega los cuatro datos** en **Ajustes › WhatsApp** y presiona conectar. El CRM los comprueba con Meta y te dice cuál está mal, si alguno falla.
6. **Configura el webhook.** En **WhatsApp › Configuración** de la app de Meta, pega la *URL de devolución de llamada* y el *token de verificación* que te muestra el CRM. Suscribe los campos `messages` y `message_template_status_update`.
7. **Publica la app** en Meta (modo *Activo*). Sin esto no llegan los mensajes de clientes reales.
8. **Haz la prueba.** Escríbele desde otro celular: el chat aparece en la **Bandeja** y el aviso, en **Ajustes › WhatsApp**.

Si agregaste tu propio número y Meta responde que no está registrado, usa **Registrar el número** en esa misma pantalla con un PIN de 6 dígitos. Guárdalo: es la verificación en dos pasos de ese número.

### Reglas de WhatsApp que conviene conocer

- **Ventana de 24 horas.** Puedes responder con cualquier texto durante las 24 horas posteriores al último mensaje del cliente. Después solo se puede escribir con una **plantilla aprobada** por Meta. El CRM te avisa y te ofrece las plantillas.
- **Costos.** Meta cobra por mensaje entregado, según el tipo y el país, y pide un método de pago en tu cuenta. Las plantillas se cobran, y Meta anunció que desde el 1 de octubre de 2026 también se cobran las respuestas dentro de las 24 horas, con una cantidad gratuita al mes por número. Los mensajes que recibes no cuestan. Revisa la tarifa de tu país en la [página oficial de precios](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).
- **Permiso.** Para enviar promociones el cliente tiene que haberlo aceptado. La ficha del contacto tiene una casilla para registrarlo.

## Seguridad y respaldos

- **Este repositorio es público.** No subas el archivo `.env`, tokens ni listas de clientes. `.env` y `.data/` ya están excluidos en `.gitignore`.
- Los tokens de WhatsApp se guardan cifrados con `APP_SECRET`. Si pierdes o cambias esa clave, tendrás que volver a pegarlos.
- El CRM rechaza cualquier aviso que no venga firmado por Meta.
- Haz respaldos de la base de datos. Con Docker: `docker compose exec db pg_dump -U crm crm > respaldo.sql`. En Render, revisa qué copias incluye tu plan.
- Los archivos que llegan por WhatsApp se guardan dentro de la base de datos, así que un solo respaldo lo incluye todo.

## Problemas frecuentes

| Qué pasa | Qué revisar |
| --- | --- |
| Meta no acepta la URL del webhook | Debe ser pública y con `https`. Comprueba que `https://tu-direccion/api/salud` responda `{"ok":true}`. |
| Conecté, pero no llegan mensajes | Que `messages` esté suscrito, que la app esté publicada en Meta y que la clave secreta sea la correcta. |
| Un mensaje aparece en rojo | Debajo sale el motivo que dio Meta y el botón **Reintentar**. |
| La dirección de las cotizaciones no es la mía | Define `APP_URL` con tu dominio. |
| Nadie puede entrar como administrador | Asigna otra contraseña desde el servidor: `npm run cambiar-clave -- correo@empresa.com nueva-clave`. Con Docker: `docker compose exec crm node scripts/cambiar-clave.mjs correo@empresa.com nueva-clave`. En local, detén antes el CRM. |

## Límites actuales

- No hay envíos masivos ni campañas.
- Las plantillas con imagen, video o documento en el encabezado no se pueden enviar desde el CRM.
- No hay llamadas ni grupos de WhatsApp.

## Para desarrolladores

Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, Drizzle ORM y PostgreSQL. En local usa PGlite, un PostgreSQL embebido.

```bash
npm test            # pruebas automáticas
npm run lint        # estilo
npm run typecheck   # tipos
npm run db:generate # crea una migración tras editar src/db/schema.ts
```

Las pruebas usan una base en memoria. Para correrlas en PostgreSQL usa una base **vacía**, porque borran sus datos: `DATABASE_URL=postgres://… npx vitest run --no-file-parallelism`.

| Carpeta | Contenido |
| --- | --- |
| `src/lib/whatsapp/` | Cliente de la Graph API, firma, errores y plantillas |
| `src/server/whatsapp/` | Procesamiento de avisos, envío y automatizaciones |
| `src/app/api/whatsapp/webhook/` | Dirección que recibe los avisos de Meta |
| `src/server/actions/` y `queries/` | Escritura y lectura de datos |
| `src/db/schema.ts` y `drizzle/` | Tablas y migraciones |
| `src/app/(crm)/` | Pantallas |

Las variables disponibles están en [.env.example](.env.example). La versión de la Graph API se cambia con `WHATSAPP_API_VERSION`.
