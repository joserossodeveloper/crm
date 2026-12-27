# CRM con WhatsApp Business

CRM de ventas en español con bandeja de WhatsApp integrada mediante la **API oficial de WhatsApp Business (Cloud API de Meta)**.

Una sola instalación atiende a **varias empresas**. Cada una entra en su propia dirección (`crm.tudominio.com/su-empresa`), con sus datos, su equipo y su número de WhatsApp por separado.

- [Qué incluye](#qué-incluye)
- [Probarlo en tu computadora](#1-probarlo-en-tu-computadora)
- [Publicarlo en internet](#2-publicarlo-en-internet)
- [Dar de alta a las empresas](#3-dar-de-alta-a-las-empresas)
- [Conectar WhatsApp Business](#4-conectar-whatsapp-business)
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
| **Panel de la plataforma** (`/admin`) | Solo para quien ofrece el servicio: crear, editar, suspender y reactivar empresas, y entrar a dar soporte. |

Mientras no conectes WhatsApp, la bandeja funciona en **modo de simulación**: puedes practicar sin que ningún mensaje le llegue a nadie.

## 1. Probarlo en tu computadora

Necesitas [Node.js](https://nodejs.org) 22 o superior y [Git](https://git-scm.com).

```bash
git clone https://github.com/joserossodeveloper/crm.git
cd crm
npm install
npm run dev
```

Abre <http://localhost:3000>. La primera pantalla crea tu cuenta de administrador de la plataforma y te lleva al panel. Desde ahí creas una empresa, si quieres con datos de ejemplo, y presionas **Entrar**.

No hace falta instalar una base de datos: en local se guarda todo en la carpeta `.data/`.

## 2. Publicarlo en internet

WhatsApp solo puede entregar mensajes a una dirección pública con `https`, así que este paso va antes de conectarlo.

### Opción A: tu servidor, con el paquete listo

Necesitas un servidor Ubuntu o Debian con Docker y nginx, y un subdominio. Funciona junto a otros sitios del mismo servidor sin tocarlos.

**1. Apunta el subdominio.** En el panel de tu dominio crea un registro `A` con nombre `crm` y la IP de tu servidor.

**2. Arma el paquete** en tu computadora (en Windows, desde WSL). Crea `crm.zip`, con el programa ya compilado:

```bash
npm run paquete
```

**3. Súbelo e instálalo:**

```bash
scp crm.zip root@IP_DEL_SERVIDOR:/root/
ssh root@IP_DEL_SERVIDOR
```

```bash
cd /root && unzip -o crm.zip && cd crm && bash instalar.sh crm.tudominio.com
```

Pregunta tu nombre y tu correo, y al terminar muestra la dirección y tu contraseña. Prepara las claves, la base de datos, tu cuenta, el sitio de nginx, el certificado y una copia de seguridad cada noche.

**Actualizar:** repite los pasos 2 y 3 con la versión nueva. Antes guarda una copia y, si la versión nueva no arranca, vuelve la anterior.

Las demás órdenes (estado, contraseñas, copias de seguridad, quitarlo) están en [deploy/servidor/LEEME.md](deploy/servidor/LEEME.md).

### Opción B: el mismo servidor, a mano

Si prefieres compilarlo en el servidor y configurar nginx por tu cuenta. En esta opción, y en las dos siguientes, **crea tu cuenta en cuanto publiques el CRM**: quien abra primero la dirección verá la pantalla inicial y podrá quedarse con el panel. Para evitarlo, define antes `ADMIN_EMAIL` y `ADMIN_PASSWORD`.

**1. Apunta el subdominio,** como en la opción A.

**2. Descarga el CRM.**

```bash
git clone https://github.com/joserossodeveloper/crm.git
cd crm
```

**3. Crea el archivo `.env`** con las claves ya generadas. Cambia la dirección del final por la tuya:

```bash
cat > .env <<FIN
APP_SECRET=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 16)
APP_URL=https://crm.tudominio.com
FIN
chmod 600 .env
```

Guarda una copia de `APP_SECRET` fuera del servidor: sin ella no se pueden leer los tokens de WhatsApp guardados. No cambies `POSTGRES_PASSWORD` después del primer arranque.

**4. Arranca el CRM.** Queda en el puerto 3000, visible solo dentro del servidor. Si ya lo usas para otra cosa, agrega al `.env`, por ejemplo, `CRM_PORT=3005`.

```bash
docker compose up -d --build
curl http://127.0.0.1:3000/api/salud   # debe responder {"ok":true}
```

**5. Conecta nginx.** Cambia la dirección dentro de [`deploy/nginx.conf`](deploy/nginx.conf), y el puerto si usaste otro. Después:

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/crm
sudo ln -s /etc/nginx/sites-available/crm /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d crm.tudominio.com
```

**6. Abre `https://crm.tudominio.com`** y crea tu cuenta.

*Si nginx también corre en Docker*, `127.0.0.1` es el propio contenedor de nginx y no llega al CRM. Conecta los dos contenedores a la misma red:

```bash
docker network connect crm_default NOMBRE_DEL_CONTENEDOR_DE_NGINX
```

En la configuración, cambia la línea `proxy_pass` por estas tres, que vuelven a buscar al CRM cuando lo actualizas:

```nginx
resolver 127.0.0.11 valid=10s;
set $crm http://crm:3000;
proxy_pass $crm;
```

Declara también `crm_default` como red externa en el `docker-compose.yml` de nginx, para no perder la conexión si vuelves a crear ese contenedor. El certificado se activa con el método que ya uses en ese nginx.

**Actualizar a una versión nueva:** haz un [respaldo](#seguridad-y-respaldos) y ejecuta `git pull && docker compose up -d --build`. Las tablas de todas las empresas se actualizan solas al arrancar.

### Opción C: Render

1. Crea una cuenta en [render.com](https://render.com) y conéctala con tu GitHub.
2. Elige **New › Blueprint** y selecciona este repositorio. El archivo `render.yaml` crea el CRM, la base de datos y la clave de cifrado.
3. Cuando termine, abre la dirección `https://….onrender.com` y crea tu cuenta.

El archivo usa los planes gratuitos para que puedas probar. **No sirven para trabajar con clientes reales**: la base de datos gratuita vence a los 30 días y después se borra, y el servicio se duerme tras 15 minutos sin visitas. Pasa los dos a un plan de pago desde el panel de Render antes de empezar en serio, y cambia también las dos líneas `plan: free` de `render.yaml` por el plan elegido, para que no se reviertan. Condiciones vigentes: [render.com/docs/free](https://render.com/docs/free).

### Opción D: cualquier alojamiento con Node.js

Necesita PostgreSQL y estas variables: `DATABASE_URL`, `APP_SECRET` y `APP_URL`. Luego `npm ci`, `npm run build` y `npm start`. Las tablas se crean y actualizan solas al arrancar. Pon delante un proxy con https como el de la opción B.

## 3. Dar de alta a las empresas

Todo se hace en `https://crm.tudominio.com/admin`, sin tocar el servidor ni nginx.

1. Presiona **Nueva empresa** y escribe su nombre, su país, la dirección que tendrá y los datos de su administrador.
2. Envíale a esa persona su dirección, `crm.tudominio.com/su-empresa`, su correo y la contraseña inicial. Desde **Ajustes › Equipo** agrega a sus vendedores.
3. Conecta su WhatsApp con los pasos de la siguiente sección. Puede hacerlo su administrador, o tú con el botón **Entrar**.

Conviene saber:

- **Entrar a dar soporte.** Tu acceso dura 8 horas y la empresa lo ve en **Ajustes › Equipo** como *Soporte*.
- **Suspender.** Su equipo deja de poder entrar y sus enlaces de cotizaciones dejan de abrir. No se borra nada: los mensajes de WhatsApp se siguen guardando, sin respuestas automáticas, y todo vuelve al reactivarla.
- **Cambiar la dirección.** La anterior sigue funcionando y el webhook de Meta no cambia.
- **Una persona en varias empresas.** En `crm.tudominio.com/entrar` elige a cuál ir. Cada empresa guarda su propia contraseña.

## 4. Conectar WhatsApp Business

Cada empresa tiene su propia conexión: repite estos pasos en cada una, con una app de Meta para cada empresa. La dirección del webhook también es distinta en cada una.

Entra a la empresa como administrador y abre **Ajustes › WhatsApp**. Ahí están los campos por llenar y los valores para copiar. Meta cambia los nombres de sus menús con frecuencia; pueden variar un poco.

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
- **Los datos de cada empresa están en un esquema propio de PostgreSQL** (`emp_…`), con sus propios usuarios y sesiones. Cada consulta trabaja con una sola empresa, y si no hay ninguna definida, falla.
- Los tokens de WhatsApp se guardan cifrados con `APP_SECRET`. Si pierdes o cambias esa clave, tendrás que volver a pegarlos.
- El CRM rechaza cualquier aviso que no venga firmado por Meta.
- Haz respaldos de la base de datos y guárdalos fuera del servidor. Con el paquete se hace uno cada noche en `/root/crm/respaldos`. A mano, con Docker: `docker compose exec -T db pg_dump -U crm crm > respaldo.sql`. Incluye a todas las empresas. En Render, revisa qué copias incluye tu plan.
- Los archivos que llegan por WhatsApp se guardan dentro de la base de datos, así que un solo respaldo lo incluye todo.

## Problemas frecuentes

| Qué pasa | Qué revisar |
| --- | --- |
| nginx responde `502 Bad Gateway` | El CRM no está encendido o el puerto no coincide. Revisa `docker compose ps` y `docker compose logs crm`. |
| Al subir un archivo sale el error 413 | Falta `client_max_body_size 20m;` en la configuración de nginx. |
| Meta no acepta la URL del webhook | Debe ser pública y con `https`. Comprueba que `https://crm.tudominio.com/api/salud` responda `{"ok":true}`. |
| Conecté, pero no llegan mensajes | Que `messages` esté suscrito, que la app esté publicada en Meta y que la clave secreta sea la correcta. |
| Un mensaje aparece en rojo | Debajo sale el motivo que dio Meta y el botón **Reintentar**. |
| Los enlaces de cotizaciones no usan mi dominio | Define `APP_URL` con tu dominio y reinicia. |
| Olvidé la contraseña del panel | Con el paquete, en `/root/crm`: `bash instalar.sh clave correo`. A mano: `docker compose exec crm node scripts/cambiar-clave.mjs correo nueva-clave`. |
| En una empresa nadie puede entrar | Lo mismo, con su dirección al final: `bash instalar.sh clave correo su-empresa`, o `… cambiar-clave.mjs correo nueva-clave su-empresa`. Sin Docker: `npm run cambiar-clave -- correo nueva-clave su-empresa`; en local, detén antes el CRM. |

## Límites actuales

- No hay envíos masivos ni campañas.
- Las plantillas con imagen, video o documento en el encabezado no se pueden enviar desde el CRM.
- No hay llamadas ni grupos de WhatsApp.
- El panel no cobra suscripciones ni borra empresas; solo las suspende.

## Para desarrolladores

Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, Drizzle ORM y PostgreSQL. En local usa PGlite, un PostgreSQL embebido.

```bash
npm test            # pruebas automáticas
npm run lint        # estilo
npm run typecheck   # tipos
npm run db:generate # crea una migración tras editar las tablas
```

Las pruebas usan una base en memoria. Para correrlas en PostgreSQL usa una base **vacía**, porque dejan en ella empresas de prueba: `DATABASE_URL=postgres://… npx vitest run`.

| Carpeta | Contenido |
| --- | --- |
| `src/lib/whatsapp/` | Cliente de la Graph API, firma, errores y plantillas |
| `src/server/whatsapp/` | Procesamiento de avisos, envío y automatizaciones |
| `src/app/api/whatsapp/webhook/[id]/` | Dirección que recibe los avisos de Meta de cada empresa |
| `src/server/actions/` y `queries/` | Escritura y lectura de datos |
| `src/server/provision.ts` | Alta, suspensión y acceso de soporte a empresas |
| `src/db/schema.ts` y `drizzle/empresa/` | Tablas de cada empresa y sus migraciones |
| `src/db/platform.ts` y `drizzle/plataforma/` | Tablas comunes: empresas, direcciones y administradores |
| `src/app/[empresa]/` | Pantallas del CRM |
| `src/app/admin/` | Panel de la plataforma |
| `deploy/servidor/` | Instalador y paquete para el servidor |

**Cómo se separan las empresas.** `db` solo funciona dentro de una empresa. Las acciones (`action()`), las consultas (`scoped()`) y las rutas (`tenantRoute()`) la toman de la dirección; fuera de ellas se usa `runInTenant()`. Lo común a todas se consulta con `platformDb`. Los enlaces se escriben sin la empresa (`/contactos`) con el `Link` de `src/components/link.tsx`, que la añade.

Las variables disponibles están en [.env.example](.env.example). La versión de la Graph API se cambia con `WHATSAPP_API_VERSION`.
