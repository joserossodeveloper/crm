# CRM en tu servidor

Hace falta un servidor Ubuntu o Debian con Docker y nginx, y un registro DNS tipo `A` que lleve la dirección del CRM a ese servidor.

## Instalar o actualizar

Es la misma orden las dos veces. En `/root`, con `crm.zip` ya subido:

```bash
cd /root && unzip -o crm.zip && cd crm && bash instalar.sh crm.tudominio.com
```

La primera vez pregunta tu nombre y tu correo. Al terminar muestra la dirección y tu contraseña, que quedan también en `ACCESOS.txt`.

- **Qué prepara:** las claves, la base de datos, tu cuenta, el sitio de nginx, el certificado HTTPS y una copia de seguridad cada noche.
- **Si la dirección todavía no llega al servidor,** dice qué registro falta. No hay que repetir nada: cuando exista, el HTTPS se completa solo.
- **Al actualizar,** guarda antes una copia. Si la versión nueva no arranca, vuelve a poner la anterior.
- **Con lo demás del servidor:** compara lo que responden los otros sitios antes y después. Si algo cambia, deshace el cambio.

## Otras órdenes

Se ejecutan dentro de `/root/crm`.

| Orden | Para qué |
| --- | --- |
| `bash instalar.sh estado` | Qué está funcionando, cuándo vence el certificado y cuál es la última copia. |
| `bash instalar.sh clave CORREO` | Contraseña nueva para entrar al panel. |
| `bash instalar.sh clave CORREO EMPRESA` | Contraseña nueva para alguien de una empresa. `EMPRESA` es lo que va en su dirección. |
| `bash instalar.sh respaldar` | Copia de seguridad ahora. Se conservan las 14 más recientes en `respaldos/`. |
| `bash instalar.sh restaurar FECHA` | Vuelve a una copia de seguridad. |
| `bash instalar.sh borrar` | Quita el CRM. Antes guarda una última copia. |

Las copias quedan en el mismo servidor: descarga alguna de vez en cuando. Cada una lleva `ajustes.env`, con las claves; guárdala en un lugar privado.

## Mudarse a otro servidor

Instala el CRM allí con la misma dirección, copia la carpeta de la copia de seguridad dentro de `/root/crm/respaldos/` y ejecuta `bash instalar.sh restaurar FECHA`.
