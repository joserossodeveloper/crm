# Cómo trabajamos en este proyecto

Para cualquier chat que siga con el CRM. Qué hace el programa y cómo está organizado el código está en [README.md](README.md).

## La entrega es siempre un paquete listo

Nadie clona, compila ni edita archivos en el servidor. Cada entrega es **un solo `crm.zip`**, con el programa ya compilado, y estas tres órdenes. Las mismas sirven para instalar y para actualizar:

```bash
scp $HOME\Downloads\crm.zip root@IP_DEL_SERVIDOR:/root/
```

```bash
ssh root@IP_DEL_SERVIDOR
```

```bash
cd /root && unzip -o crm.zip && cd crm && bash instalar.sh crm.tudominio.com
```

Cómo prepararla:

1. `npm run lint && npm run typecheck && npm test`
2. Commit y push. El paquete se arma solo con cambios ya guardados en git, y lleva el número del commit en `version.txt`.
3. `npm run paquete` crea `crm.zip` en la raíz. No se sube a git.
4. Envía el zip en el chat como archivo para descargar, con las tres órdenes, cada una en su propio bloque y con la IP y la dirección reales. Di en una o dos líneas qué cambia para quien lo usa.

Si algo que pide la persona exige tocar el servidor (nginx, certificados, claves, respaldos, contraseñas), **va dentro de `deploy/servidor/instalar.sh`** y sale en el siguiente paquete. No des bloques de nginx ni pasos sueltos para pegar: el instalador reescribe su sitio en cada actualización y se perderían.

## Qué hace `deploy/servidor/instalar.sh`

- Crea las claves en `/root/crm/.env` una sola vez y nunca las cambia. `APP_SECRET` cifra los tokens de WhatsApp.
- Elige un puerto libre, solo visible dentro del servidor.
- Crea la cuenta del panel antes de publicar la dirección. Pregunta nombre y correo la primera vez; la contraseña inicial queda en `ACCESOS.txt`.
- Escribe su propio sitio de nginx, `zz-crm-whatsapp.conf`, y pide su certificado. Si alguien había creado uno a mano solo para esa dirección, lo aparta en `nginx-anterior/`.
- Compara lo que responden los demás sitios del servidor antes y después. Si algo cambia, deshace el cambio y lo dice.
- Si falta el registro DNS, dice cuál y completa el HTTPS solo cuando exista.
- Al actualizar, guarda una copia; si la versión nueva no arranca, vuelve a la anterior. También toma una instalación hecha a mano en `/root/crm`, con sus datos.
- Otras órdenes: `estado`, `clave`, `respaldar`, `restaurar` y `borrar`. Están explicadas en [deploy/servidor/LEEME.md](deploy/servidor/LEEME.md).

Si cambias el instalador, pruébalo en un nginx y un Docker de verdad antes de entregarlo: instalación nueva, actualización y una versión que no arranca.

## El servidor es compartido

Tiene otros sistemas en producción que no son de este proyecto. Por eso:

- No propongas editar, renombrar ni borrar sitios de nginx, contenedores, bases de datos o tareas que no sean del CRM.
- En nginx, nada de `default_server`, y `reload` en lugar de `restart`.
- `certbot`, siempre con `-d` y solo para la dirección del CRM.
- Nada de `docker system prune`, `docker volume prune` ni `docker compose down` fuera de `/root/crm`.
- El CRM nunca escucha en una IP pública: siempre `127.0.0.1`.

## El repositorio es público

No escribas aquí, ni en commits, la IP del servidor, la dirección real del CRM, correos, contraseñas, tokens, datos de clientes ni los nombres de los otros sistemas del servidor. Usa `crm.tudominio.com`. Lo real se dice solo en el chat.

## Base de datos

- Las migraciones se aplican solas al arrancar, en todas las empresas. Se crean con `npm run db:generate` y deben conservar los datos que ya existen.
- Una migración ya entregada no se edita ni se borra: se agrega otra. Las dos `0000_inicial` ya están entregadas.
- La primera versión, de una sola empresa, guardaba todo en el esquema `public`. La actual no lee esos datos ni los borra.

## Al responder

En español, breve y sin tecnicismos. Decide lo que tenga una opción razonable y dilo, en lugar de preguntar. Di también qué no se pudo probar; la conexión con el WhatsApp real de Meta, por ejemplo, solo se comprueba con un número verdadero.
