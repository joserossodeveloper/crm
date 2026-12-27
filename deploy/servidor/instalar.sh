#!/usr/bin/env bash
# CRM en tu servidor, con su propia dirección y HTTPS.
#
#   bash instalar.sh crm.tudominio.com     instala o, si ya está, actualiza a la versión de esta carpeta
#   bash instalar.sh estado                qué está funcionando
#   bash instalar.sh clave CORREO          contraseña nueva para entrar al panel
#   bash instalar.sh clave CORREO EMPRESA  contraseña nueva para alguien de una empresa
#   bash instalar.sh respaldar             copia de seguridad ahora; además se hace una cada noche
#   bash instalar.sh restaurar FECHA       vuelve a una copia de seguridad
#   bash instalar.sh borrar                quita la instalación
#
# Convive con lo demás que haya en el servidor: no toca otros contenedores, bases de datos, sitios de nginx ni puertos
# ocupados. Si al publicar el CRM cambiara lo que responde otro sitio, deshace el cambio.
set -Eeuo pipefail
cd "$(dirname "$0")"
registro=$PWD/instalacion.log
ajustes=.env                          # lo lee también docker compose
raiz_web=/var/www/crm-whatsapp        # solo para obtener el certificado
tareas=/etc/cron.d/crm-whatsapp

aviso() { printf '\n\033[1m%s\033[0m\n' "$*"; }
falla() { trap - ERR; printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
trap 'falla "Se detuvo en la línea $LINENO. Vuelve a ejecutar la misma orden; si se repite, envía lo último de $registro"' ERR
azar() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
dc() { docker compose -f docker-compose.yml "$@"; }
consulta() { dc exec -T db psql -qAtX -v ON_ERROR_STOP=1 -U crm crm -c "$1" < /dev/null; }
visitar() { curl -s --noproxy '*' -m 20 "$@"; }

# ---------- Ajustes: un archivo CLAVE=valor ----------

leer() {
    local linea
    while IFS= read -r linea; do
        [[ $linea =~ ^[A-Z0-9_]+= ]] && export "${linea?}"
    done < "$ajustes"
    return 0
}
guardar() { # CLAVE valor. Tiene las contraseñas: solo se reemplaza si el archivo nuevo se escribió completo
    local nuevo; nuevo=$(umask 077; mktemp "$ajustes.XXXXXX") || return 1
    if { grep -v "^$1=" "$ajustes" || [ $? = 1 ]; } > "$nuevo" && printf '%s=%s\n' "$1" "$2" >> "$nuevo"; then mv "$nuevo" "$ajustes"
    else rm -f "$nuevo"; return 1; fi
    export "$1=$2"
}
preguntar() { # VARIABLE y texto. Sin espacios alrededor ni signos que docker compose interprete
    local respuesta
    printf '%s: ' "$2"; read -r respuesta || true
    respuesta=${respuesta//[\"\'\`\\\$#]/}
    respuesta=${respuesta#"${respuesta%%[![:space:]]*}"}; respuesta=${respuesta%"${respuesta##*[![:space:]]}"}
    printf -v "$1" '%s' "$respuesta"
}

# ---------- Comprobaciones ----------

requisitos() {
    [ "$(id -u)" = 0 ] || falla "Hace falta ser administrador: sudo bash instalar.sh ${orden:-}"
    command -v docker > /dev/null || falla "Falta Docker en este servidor."
    dc version > /dev/null 2>&1 || falla "Falta el complemento «docker compose»."
    docker info > /dev/null 2>&1 || falla "Docker está instalado pero no responde."
    command -v curl > /dev/null || falla "Falta curl en este servidor: apt-get install -y curl"
}
espacio() { # memoria y disco mínimos, en MB
    local libre disco
    libre=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
    [ "$libre" -ge "$1" ] || falla "Hay $libre MB de memoria libre y se necesitan $1. No instalo nada para no afectar a lo que ya funciona."
    disco=$(df -Pm "$(docker info -f '{{.DockerRootDir}}')" | awk 'NR==2 {print $4}')
    [ "$disco" -ge "$2" ] || falla "Hay $disco MB de disco libre y se necesitan $2."
}
puerto_libre() {
    local puerto
    for puerto in 3000 3005 3010 3015 3020 3105 3205; do
        [ -n "$(ss -Hltn "sport = :$puerto")" ] || { echo "$puerto"; return; }
    done
    falla "No encontré un puerto libre para el CRM."
}
sin_restos() { # otro programa que se llama igual, o un CRM anterior cuyos ajustes no están aquí
    local donde
    donde=$(docker ps -a --filter label=com.docker.compose.project=crm --format '{{.Label "com.docker.compose.project.working_dir"}}' | sort -u | head -1)
    [ -n "$donde" ] || docker volume inspect crm_datos > /dev/null 2>&1 || return 0
    falla "En este servidor ya hay datos de un programa llamado «crm»${donde:+, instalado desde $donde}. No lo toco.
Si es este mismo CRM, copia su archivo .env a $PWD y repite la orden: seguirá con los mismos datos."
}
limpiar_carpeta() { # un paquete nuevo se descomprime sobre el anterior: se retira lo que ya no trae
    [ ! -f archivos.txt ] || find programa -type f | LC_ALL=C sort | LC_ALL=C comm -23 - archivos.txt | tr '\n' '\0' | xargs -0r rm -f
}

# ---------- El programa ----------

ajustes_nuevos() { # dominio
    local puerto
    sin_restos; espacio 1200 4000
    puerto=$(puerto_libre) || exit 1
    (umask 077; cat > "$ajustes" <<FIN
APP_SECRET=$(azar 32)
POSTGRES_PASSWORD=$(azar 16)
APP_URL=https://$1
CRM_PORT=$puerto
FIN
    )
}
pedir_cuenta() { # quien administra el panel. Se crea al arrancar, antes de que nadie pueda abrir la dirección
    local nombre='' correo=''
    preguntar nombre "Tu nombre"
    until [[ $correo =~ ^[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}$ ]]; do
        [ -z "$correo" ] || echo "Ese correo no parece completo."
        preguntar correo "Tu correo: con él entrarás al panel"
        [ -n "$correo" ] || falla "Necesito un correo para crear tu cuenta. Repite la misma orden."
    done
    guardar ADMIN_NAME "${nombre:-Administrador}"; guardar ADMIN_EMAIL "${correo,,}"; guardar ADMIN_PASSWORD "Crm-$(azar 6)"
}
hay_administrador() { [ -n "$(consulta "select to_regclass('plataforma.admins')")" ] && [ "$(consulta 'select count(*) from plataforma.admins')" != 0 ]; }
hay_datos() { [ "$(consulta "select count(*) from pg_stat_user_tables")" != 0 ]; }
base_lista() {
    local fin=$((SECONDS + 90))
    dc up -d --quiet-pull db >> "$registro" 2>&1 || { tail -15 "$registro"; falla "No se pudo encender la base de datos. Envía lo de arriba."; }
    until dc exec -T db pg_isready -q -h 127.0.0.1 -U crm < /dev/null 2> /dev/null; do
        [ $SECONDS -lt $fin ] || { dc logs --no-log-prefix --tail 30 db; falla "La base de datos no arrancó. Envía lo de arriba."; }
        sleep 1
    done
}
responde() { # hasta que el CRM contesta, como mucho los segundos que se indiquen. Si se apaga una y otra vez, no hace falta esperar
    local fin=$((SECONDS + $1)) reinicios
    until visitar -f -m 5 -o /dev/null "http://127.0.0.1:$CRM_PORT/api/salud"; do
        reinicios=$(docker inspect -f '{{.RestartCount}}' "$(dc ps -aq crm)" 2> /dev/null || echo 0)
        [ $SECONDS -lt $fin ] && [ "$reinicios" -lt 4 ] || return 1
        sleep 1
    done
}
encender() { # si la versión nueva no arranca, vuelve la que estaba funcionando
    local anterior=''
    huella_de() { docker image inspect -f '{{.Id}}' "$1" 2> /dev/null; }
    if huella_de crm-crm > /dev/null; then docker tag crm-crm crm-crm:anterior; anterior=si; fi # Docker borra la que se queda sin nombre
    dc build --quiet crm >> "$registro" 2>&1 || { tail -25 "$registro"; falla "No se pudo preparar el programa. Envía lo de arriba."; }
    dc up -d --quiet-pull >> "$registro" 2>&1 || { tail -12 "$registro"; falla "No se pudo encender. Envía lo de arriba."; }
    if ! responde 120; then
        dc logs --no-log-prefix --tail 30 crm
        if [ -n "$anterior" ] && [ "$(huella_de crm-crm:anterior)" != "$(huella_de crm-crm)" ]; then
            docker tag crm-crm:anterior crm-crm; dc up -d --no-build >> "$registro" 2>&1
            ! responde 60 || falla "La versión nueva no arrancó, así que volví a poner la anterior y sigue funcionando. Envía lo de arriba."
        fi
        falla "El CRM no arrancó. Envía lo de arriba."
    fi
    # Ya no hacen falta: la imagen anterior y lo que haya reemplazado esta actualización, solo de este programa.
    [ -z "$anterior" ] || docker image rm crm-crm:anterior >> "$registro" 2>&1 || true
    docker image prune -f --filter label=com.docker.compose.project=crm >> "$registro" 2>&1 || true
}

# ---------- nginx y HTTPS ----------

tiene_https() { [ -f "$certificado/fullchain.pem" ] && openssl x509 -checkend 0 -noout -in "$certificado/fullchain.pem" > /dev/null; }
revisar_nginx() {
    local proceso error
    proceso=$(ss -Hltnp 'sport = :80' | grep -o '"nginx",pid=[0-9]*' | head -1 | grep -o '[0-9]*$' || true)
    if [ -z "$proceso" ] || ! command -v nginx > /dev/null || [ "$(readlink "/proc/$proceso/ns/pid")" != "$(readlink /proc/self/ns/pid)" ]; then
        falla "El puerto 80 no lo atiende el nginx de este servidor, así que no toco nada. Envía lo que muestra: ss -ltnp 'sport = :80'"
    fi
    [ -z "$(ss -Hltn 'sport = :443')" ] || ss -Hltnp 'sport = :443' | grep -q '"nginx"' ||
        falla "El puerto 443 (HTTPS) ya lo usa otro programa. Envía lo que muestra: ss -ltnp 'sport = :443'"
    if ! nginx -t > /dev/null 2>&1; then
        # Si lo que falla es el sitio del CRM, se quita y más adelante se escribe otra vez.
        rm -f /etc/nginx/sites-enabled/zz-crm-whatsapp.conf /etc/nginx/conf.d/zz-crm-whatsapp.conf
        error=$(nginx -t 2>&1) || falla "Tu nginx ya tenía un error antes de empezar, así que no lo toco: $(grep -m1 emerg <<< "$error")"
    fi
    # El archivo va al final para que las visitas por IP sigan llegando a donde llegan hoy.
    if nginx -T 2> /dev/null | grep -qE 'include[[:space:]]+(/etc/nginx/)?sites-enabled/\*'; then sitio=/etc/nginx/sites-enabled/zz-crm-whatsapp.conf
    elif nginx -T 2> /dev/null | grep -qE 'include[[:space:]]+(/etc/nginx/)?conf\.d/\*'; then sitio=/etc/nginx/conf.d/zz-crm-whatsapp.conf
    else falla "Tu nginx no tiene una carpeta para agregar sitios. Envía el archivo /etc/nginx/nginx.conf"; fi
}
directiva() { # valores de una directiva en los sitios de los demás; con un archivo, solo en ese
    nginx -T 2> /dev/null | awk -v propio="$sitio" -v solo="${2:-}" -v nombre="$1" '
        /^# configuration file / { archivo = $4; sub(/:$/, "", archivo); next }
        archivo == propio || (solo != "" && archivo != solo) { next }
        { sub(/#.*/, ""); gsub(/[{};]/, " & "); for (i = 1; i <= NF; i++) if ($i == nombre) { for (i++; i <= NF && $i != ";"; i++) printf "%s ", $i; print "" } }'
}
escuchas() { # puerto: en qué direcciones lo escucha ya nginx. Una línea vacía es «en todas»
    local d direccion puerto
    directiva listen | while read -r d _; do
        case $d in
            unix:*) continue ;;
            *]:[0-9]* | *.*:[0-9]* | localhost:[0-9]* | '*:'[0-9]*) direccion=${d%:*} puerto=${d##*:} ;;
            *[!0-9]*) direccion=$d puerto=80 ;;
            *) direccion='*' puerto=$d ;;
        esac
        [ "$puerto" = "$1" ] || continue
        case $direccion in '*' | 0.0.0.0) echo ;; *) echo "$direccion:" ;; esac
    done | sort -u
}
escribir_sitio() { # con certificado, el CRM; sin él, solo lo necesario para obtenerlo
    local -a en80 en443; local d plano='' cifrado='' extra='' version unico='' reto
    mapfile -t en80 < <(escuchas 80); mapfile -t en443 < <(escuchas 443)
    [ ${#en80[@]} -gt 0 ] || en80=('')
    # Si nadie más usaba HTTPS al instalar el CRM, a quien entra con la IP le responde este sitio, aunque luego se agreguen otros.
    if [ ${#en443[@]} -eq 0 ] || grep -qs 'ssl default_server' "$sitio"; then
        unico=si; mapfile -t en443 < <(printf '%s\n' "${en443[@]}" "${en80[@]}" | sort -u)
    fi
    version=$(nginx -v 2>&1 | sed -n 's:.*nginx/\([0-9.]*\).*:\1:p')
    desde() { [ "$(printf '%s\n' "$1" "$version" | sort -V | head -1)" = "$1" ]; }
    if desde 1.25.1; then cifrado='    http2 on;'$'\n'
    elif [ -n "$unico" ]; then extra=' http2'; fi
    for d in "${en80[@]}"; do plano+="    listen ${d}80;"$'\n'; done
    for d in "${en443[@]}"; do cifrado+="    listen ${d}443 ssl$extra;"$'\n'; done
    rechazar() { printf 'server {\n%s    server_name %s;\n    ssl_protocols TLSv1.2 TLSv1.3;\n    ssl_reject_handshake on;\n}\n' "$2" "$1"; }
    reto="    location ^~ /.well-known/acme-challenge/ { root $raiz_web; default_type text/plain; }"

    echo "# CRM. Lo escribe instalar.sh ($PWD). Sin este archivo, nginx queda como estaba antes."
    if ! tiene_https; then
        printf 'server {\n%s    server_name %s;\n%s\n' "$plano" "$DOMINIO" "$reto"
        printf '    location / { default_type "text/plain; charset=utf-8"; return 503 "El CRM está casi listo.\\n"; }\n}\n'
        # Si otro programa ya tiene HTTPS, este nombre abriría ese otro mientras no tenga certificado: mejor que no abra nada.
        [ -n "$unico" ] || ! desde 1.19.4 || rechazar "$DOMINIO" "$cifrado"
        return 0
    fi
    printf 'server {\n%s    server_name %s;\n%s\n    location / { return 301 https://$host$request_uri; }\n}\n' "$plano" "$DOMINIO" "$reto"
    # Quien entre por HTTPS con la IP no recibe el CRM: antes tampoco había nada ahí.
    [ -z "$unico" ] || rechazar _ "${cifrado//ssl/ssl default_server}"
    cat <<FIN
server {
$cifrado    server_name $DOMINIO;
    ssl_certificate $certificado/fullchain.pem;
    ssl_certificate_key $certificado/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:crm-whatsapp:5m;
    add_header Strict-Transport-Security "max-age=2592000" always;
    add_header X-Robots-Tag noindex always;
    # Los archivos de WhatsApp llegan a 16 MB.
    client_max_body_size 20m;
    location / {
        proxy_pass http://127.0.0.1:$CRM_PORT;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        # La dirección real del visitante, y no la que él diga: con ella se cuentan los intentos de entrada.
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffer_size 16k;
        proxy_buffers 8 16k;
        proxy_read_timeout 120s;
    }
}
FIN
}
huella() { # qué responde nginx a los demás programas del servidor: por IP y con los otros nombres que atiende
    local cuerpo url nombre; cuerpo=$(mktemp)
    mirar() {
        printf '%s ' "$1"; visitar -k -o "$cuerpo" -w '%{http_code} %{content_type} %{redirect_url}' "$@" | sed 's/;jsessionid=[^? ]*//' || true
        printf ' %s\n' "$(sed -n 's:.*<title>\([^<]*\)</title>.*:\1:p' "$cuerpo" | head -1)"; : > "$cuerpo"
    }
    for url in "http://$ip/" "https://$ip/"; do mirar "$url"; done
    for nombre in $(directiva server_name | tr ' ' '\n' | grep -E '^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$' | grep -vxF "$DOMINIO" | sort -u | head -20 || true); do
        mirar "http://$nombre/" --resolve "$nombre:80:$ip"; mirar "https://$nombre/" --resolve "$nombre:443:$ip"
    done
    rm -f "$cuerpo"
}
hecho_a_mano() { # archivos de nginx que ya atienden este nombre, por ejemplo si antes se siguieron los pasos manuales
    local archivo nombres
    for archivo in "$(dirname "$sitio")"/*; do
        [ "$archivo" != "$sitio" ] && [ -f "$archivo" ] || continue
        nombres=$(directiva server_name "$archivo" | tr ' ' '\n' | grep . | sort -u || true)
        grep -qxF "$DOMINIO" <<< "$nombres" || continue
        [ "$nombres" = "$DOMINIO" ] || falla "El archivo $archivo de tu nginx atiende $DOMINIO junto con otros nombres, así que no lo toco. Quita ese nombre de su línea server_name y repite la misma orden."
        echo "$archivo"
    done
}
poner_sitio() { # lo pone al día o, con «nada», lo quita. Si algo cambia para los demás programas, lo deshace solo
    local antes previo nuevo salida intento archivo cambios='' distinto=0 que=${1:-todo}; local -a aparte=()
    nuevo=$(mktemp); previo=$(mktemp)
    if [ "$que" != nada ]; then escribir_sitio > "$nuevo"; salida=$(hecho_a_mano) || exit 1; [ -z "$salida" ] || mapfile -t aparte <<< "$salida"; fi
    [ ! -f "$sitio" ] || cp "$sitio" "$previo"
    if [ "$que" != nada ] && [ ${#aparte[@]} -eq 0 ] && cmp -s "$nuevo" "$sitio"; then rm -f "$nuevo" "$previo"; return 0; fi
    antes=$(LC_ALL=C comm -12 <(huella | LC_ALL=C sort) <(huella | LC_ALL=C sort))
    # Si lo que se quita es de este CRM, HTTPS con la IP vuelve a ser cosa de los demás sitios.
    if [ "$que" = nada ] || [ ${#aparte[@]} -gt 0 ]; then antes=$(grep -v "^https://$ip/ " <<< "$antes" || true); fi
    for archivo in "${aparte[@]}"; do mkdir -p nginx-anterior; mv "$archivo" nginx-anterior/; done
    if [ "$que" = nada ]; then rm -f "$sitio"; else cat "$nuevo" > "$sitio"; chmod 644 "$sitio"; fi
    if ! salida=$(nginx -t 2>&1) || grep -qF "conflicting server name \"$DOMINIO\"" <<< "$salida"; then
        volver_atras; echo "$salida" >> "$registro"
        ! grep -q conflicting <<< "$salida" || falla "Otro sitio de tu nginx ya atiende $DOMINIO, así que lo dejé como estaba. Quita ese nombre de su línea server_name y repite la misma orden:
$(nginx -T 2> /dev/null | sed -n 's/^# configuration file \(.*\):$/\1/p' | grep -vxF "$sitio" | while read -r archivo; do ! directiva server_name "$archivo" | grep -qwF "$DOMINIO" || echo "$archivo"; done)"
        falla "nginx no aceptó el sitio del CRM y lo dejé como estaba: $(grep -m1 emerg <<< "$salida")"
    fi
    nginx -s reload >> "$registro" 2>&1
    for intento in 1 1 2 3 5; do
        sleep "$intento"
        if [ "$que" = nada ] || sitio_responde; then
            cambios=$(LC_ALL=C comm -23 <(echo "$antes") <(huella | LC_ALL=C sort))
            [ -n "$cambios" ] || { rm -f "$nuevo" "$previo"; return 0; }
            # Una vez puede ser nginx terminando de recargar; dos ya no.
            distinto=$((distinto + 1)); [ $distinto -lt 2 ] || break
        fi
    done
    volver_atras
    falla "$([ -n "$cambios" ] && printf 'Con el sitio nuevo cambiaba lo que ya responde este servidor:\n%s\n' "$cambios" || echo 'nginx no llegó a usar el sitio nuevo.')
Dejé nginx como estaba. Envía esto y lo último de /var/log/nginx/error.log"
}
volver_atras() { # repone lo anterior y espera a que lo de siempre vuelva a responder igual; usa las variables de poner_sitio
    local intento archivo
    if [ -s "$previo" ]; then cat "$previo" > "$sitio"; else rm -f "$sitio"; fi
    for archivo in "${aparte[@]}"; do mv "nginx-anterior/$(basename "$archivo")" "$archivo"; done
    nginx -s reload >> "$registro" 2>&1 || true
    for intento in 1 1 2 3 5; do
        sleep "$intento"
        [ -n "$(LC_ALL=C comm -23 <(echo "$antes") <(huella | LC_ALL=C sort))" ] || return 0
    done
    echo "Aviso: después de deshacer el cambio, alguna dirección sigue respondiendo distinto. Revisa http://$ip/" >&2
}
sitio_responde() { # nginx ya usa el sitio nuevo
    local ficha respuesta
    if tiene_https; then
        [ "$(visitar -o /dev/null -w '%{http_code}' --resolve "$DOMINIO:443:$ip" "https://$DOMINIO/api/salud")" = 200 ]
    else
        ficha=crm-$(azar 8); echo "$ficha" > "$raiz_web/.well-known/acme-challenge/$ficha"
        respuesta=$(visitar --resolve "$DOMINIO:80:$ip" "http://$DOMINIO/.well-known/acme-challenge/$ficha" || true)
        rm -f "$raiz_web/.well-known/acme-challenge/$ficha"
        [ "$respuesta" = "$ficha" ]
    fi
}
olvidar_conexiones() { # una sola vez, después de publicar con HTTPS
    local viejo nuevo intento
    [ ! -e .nginx-renovado ] && tiene_https || return 0
    # Quien abrió este nombre cuando lo atendía otro sitio con HTTPS lo seguiría viendo «No seguro»: su navegador retoma por un día
    # aquella conexión, con aquel certificado, y nginx la recuerda aunque se recargue. Se enciende otro nginx y, cuando ya atiende, se
    # apaga el anterior: así ningún programa deja de responder. https://nginx.org/en/docs/control.html#upgrade
    if [ "$(escuchas 443 | wc -l)" -gt 0 ] && viejo=$(cat /run/nginx.pid 2> /dev/null) && nginx -t > /dev/null 2>&1; then
        kill -USR2 "$viejo"
        for intento in 1 1 2 3 5; do
            sleep "$intento"; nuevo=$(cat /run/nginx.pid 2> /dev/null) || continue
            if [ "$nuevo" != "$viejo" ] && pgrep -P "$nuevo" > /dev/null; then kill -QUIT "$viejo"; break; fi
        done
    fi
    touch .nginx-renovado
}
publicar() { # deja el CRM en su dirección con HTTPS. Termina mal si todavía no se puede; el motivo queda en «informe» o «problema»
    local salida; informe='' problema=''
    mkdir -p "$raiz_web/.well-known/acme-challenge"
    poner_sitio; olvidar_conexiones
    if tiene_https; then programar; return 0; fi
    programar
    if ! informe=$(dc exec -T -e DNS_PUBLICO crm node --input-type=module - "$DOMINIO" "$(hostname -I | xargs | tr ' ' ',')" < dns.mjs 2>> "$registro"); then
        informe=; [ "$orden" != completar ] || return 1
        echo "No pude consultar el DNS del dominio; sigo de todos modos."
    fi
    [ -z "$informe" ] || return 1
    if ! command -v certbot > /dev/null; then
        # Sin reiniciar otros servicios del servidor al terminar.
        export NEEDRESTART_SUSPEND=1 NEEDRESTART_MODE=l DEBIAN_FRONTEND=noninteractive
        { apt-get update -qq || true; apt-get install -y -qq --no-install-recommends certbot; } >> "$registro" 2>&1 || falla "No se pudo instalar certbot. Envía lo último de $registro"
    fi
    # Let's Encrypt: certificado gratuito que se renueva solo. Sus condiciones: https://letsencrypt.org/repository/
    if salida=$(certbot certonly --non-interactive --agree-tos --register-unsafely-without-email --webroot -w "$raiz_web" --cert-name "$DOMINIO" \
        -d "$DOMINIO" --keep-until-expiring --deploy-hook 'nginx -s reload' ${ACME_SERVIDOR:+--server "$ACME_SERVIDOR"} 2>&1) && tiene_https; then
        echo "$salida" >> "$registro"; rm -f .sin-certificado
    else
        echo "$salida" >> "$registro"; touch .sin-certificado
        problema=$(grep -A1 --no-group-separator -E 'Detail:|rror' <<< "$salida" | tail -12 || true); problema=${problema:-$(tail -3 <<< "$salida")}
        return 1
    fi
    poner_sitio; olvidar_conexiones
    if command -v ufw > /dev/null && ufw status | grep -q '^Status: active'; then ufw allow 443/tcp >> "$registro" 2>&1; fi
    programar
}
completar() { # lo llama cron mientras falte el registro del dominio: en cuanto existe, el CRM queda con HTTPS
    # Let's Encrypt admite cinco intentos fallidos por hora: después de uno, se esperan quince minutos.
    [ -z "$(find .sin-certificado -mmin -15 2> /dev/null)" ] || return 0
    revisar_nginx
    if publicar; then echo "$(date '+%F %T') $DOMINIO ya tiene HTTPS."; fi
}
explicar_dominio() { # por qué sigue sin HTTPS, según lo que averiguó publicar
    local zona corto estado nota='' servidores v6
    [ -z "$problema" ] || { aviso "Let's Encrypt todavía no entregó el certificado de $DOMINIO:"; echo "$problema"; }
    if [ -n "$informe" ]; then
        zona=$(sed -n 's/^zona //p' <<< "$informe"); corto=${DOMINIO%."$zona"}; [ "$DOMINIO" != "$zona" ] || corto=@
        estado=$(sed -n 's/^registro //p' <<< "$informe"); v6=$(sed -n 's/^ipv6 //p' <<< "$informe"); servidores=$(sed -n 's/^servidores //p' <<< "$informe")
        case $estado in
            doble) nota="   lo escribiste como $DOMINIO.$zona: en «Nombre» va solo $corto" ;;
            ajeno*) nota="   ahora lleva a ${estado#* }: cámbialo" ;;
        esac
        if [ -n "$estado" ]; then
            aviso "$([ "$estado" = falta ] && echo 'Solo falta este registro' || echo 'Corrige este registro') en el DNS de $zona:"
            printf '\n  %-6s %-12s %s\n  %-6s %-12s %s%s\n' Tipo Nombre Valor A "$corto" "$ip" "$nota"
        fi
        [ -z "$v6" ] || printf '\n  Borra el registro AAAA de %s (%s): lleva a otro servidor.\n' "$DOMINIO" "$v6"
        printf '\nHazlo en la página donde administras el dominio, sin cambiar los demás registros.%s\n' "${servidores:+ Su DNS está en: $servidores}"
        [[ $servidores != *cloudflare* ]] || echo "En Cloudflare, deja la nube en gris (solo DNS)."
    fi
    aviso "No repitas la instalación: este servidor lo revisa cada pocos minutos y completa el HTTPS solo."
}
programar() { # la copia de seguridad, a las 3:40 de Perú sea cual sea la hora del servidor
    { echo "# CRM. Lo escribe instalar.sh."
      echo "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
      echo "$(date -d 'TZ="America/Lima" 03:40' '+%-M %-H') * * * root cd '$PWD' && bash instalar.sh respaldar >> '$PWD/respaldos.log' 2>&1"
      tiene_https || echo "*/5 * * * * root cd '$PWD' && bash instalar.sh completar >> '$registro' 2>&1"
    } > "$tareas"
    chmod 644 "$tareas"
}

# ---------- Instalar ----------

instalar() { # dominio
    local nueva='' puerto
    if [ -f "$ajustes" ]; then
        leer
        [ "${APP_URL:-}" = "https://$1" ] || falla "Aquí ya está instalado ${APP_URL:-otro CRM}, así que no lo cambio a $1."
        [ -n "${APP_SECRET:-}" ] && [ -n "${POSTGRES_PASSWORD:-}" ] || falla "Al archivo $PWD/$ajustes le falta APP_SECRET o POSTGRES_PASSWORD. No sigo, para no dejar los datos sin acceso."
        [ -n "${CRM_PORT:-}" ] || guardar CRM_PORT 3000
    else nueva=si; fi
    DOMINIO=$1; certificado=/etc/letsencrypt/live/$DOMINIO
    revisar_nginx
    if [ -n "$nueva" ]; then ajustes_nuevos "$DOMINIO"; leer; pedir_cuenta; fi
    aviso "1/3 Preparando el CRM. La primera vez tarda unos minutos…"
    [ "${CRM_CODIGO:-}" = ./programa ] || guardar CRM_CODIGO ./programa
    # Con el CRM apagado, si alguien usa su puerto es otro programa: toma otro, que solo se usa dentro del servidor.
    if [ -z "$(dc ps -q --status running crm)" ] && [ -n "$(ss -Hltn "sport = :$CRM_PORT")" ]; then puerto=$(puerto_libre) || exit 1; guardar CRM_PORT "$puerto"; fi
    base_lista
    ! hay_datos || (respaldar) || falla "No actualizo sin una copia de seguridad."
    hay_administrador || [ -n "${ADMIN_EMAIL:-}" ] || pedir_cuenta # un CRM instalado a mano en el que nadie creó su cuenta
    aviso "2/3 Encendiendo…"; encender
    aviso "3/3 Publicando $DOMINIO con HTTPS…"
    if publicar; then accesos; aviso "Listo: el CRM ya funciona en https://$DOMINIO"
    else accesos; aviso "El CRM ya está instalado, pero todavía no se puede abrir desde internet."; explicar_dominio; fi
}
accesos() {
    local cuenta
    cuenta="Tu cuenta: $(consulta "select string_agg(email, ', ' order by created_at) from plataforma.admins")"
    [ -z "${ADMIN_PASSWORD:-}" ] || cuenta+=$'\n'"Contraseña inicial: $ADMIN_PASSWORD   (cámbiala al entrar, en «Mi cuenta»)"
    (umask 077; cat > ACCESOS.txt <<FIN
CRM

Tu panel, para crear y administrar empresas ... https://$DOMINIO/admin
Cada empresa entra en ......................... https://$DOMINIO/su-empresa

$cuenta
FIN
    )
    echo; cat ACCESOS.txt; echo; echo "Está guardado en $PWD/ACCESOS.txt"
}

# ---------- Contraseñas y copias de seguridad ----------

clave() { # correo y, si no es para el panel, la dirección de la empresa
    local nueva; nueva=Crm-$(azar 6)
    [ -n "${1:-}" ] || falla "Escribe también el correo: bash instalar.sh clave CORREO, o bash instalar.sh clave CORREO EMPRESA"
    dc exec -T crm node scripts/cambiar-clave.mjs "$1" "$nueva" ${2:+"$2"} < /dev/null || falla "No cambié nada."
    # La inicial deja de servir.
    [ -n "${2:-}" ] || [ "${1,,}" != "${ADMIN_EMAIL:-}" ] || { guardar ADMIN_PASSWORD "$nueva"; accesos > /dev/null; }
    aviso "Contraseña nueva: $nueva"
}
respaldar() { # cada paso comprueba su resultado: dentro de un «if», bash no se detiene solo y daría por buena una copia vacía
    local libre fecha destino mal="La copia de seguridad no se completó. Mira si todo está encendido: bash instalar.sh estado"
    fecha=$(TZ=America/Lima date +%Y-%m-%d_%H%M); destino=respaldos/$fecha
    umask 077; mkdir -p respaldos; chmod 700 respaldos
    libre=$(df -Pm respaldos | awk 'NR==2 {print $4}')
    [ "$libre" -ge 2000 ] || falla "Quedan $libre MB de disco: no hago la copia para no llenar el servidor."
    rm -rf respaldos/*.parcial; mkdir "$destino.parcial"
    dc exec -T db pg_dump -U crm -Fc crm > "$destino.parcial/crm.dump" < /dev/null || falla "$mal"
    dc exec -T db pg_restore -l < "$destino.parcial/crm.dump" > /dev/null || falla "$mal"
    # Lleva APP_SECRET: sin ella no se pueden leer las conexiones de WhatsApp guardadas.
    cp "$ajustes" "$destino.parcial/ajustes.env" || falla "$mal"
    rm -rf "$destino"; mv -T "$destino.parcial" "$destino" || falla "$mal"
    # Se conservan las 14 más recientes.
    find respaldos -mindepth 1 -maxdepth 1 -type d -name '20??-??-??_????' | sort | head -n -14 | tr '\n' '\0' | xargs -0r rm -rf
    echo "Copia de seguridad lista: $PWD/$destino ($(du -sh "$destino" | cut -f1))"
}
restaurar() {
    local origen=respaldos/${1:-} respuesta secreto
    [ -n "${1:-}" ] && [ -f "$origen/crm.dump" ] || falla "Indica una de estas copias: bash instalar.sh restaurar FECHA
$(cd respaldos 2> /dev/null && ls -d 20* 2> /dev/null || echo 'Todavía no hay ninguna.')"
    echo "Todas las empresas volverán a como estaban el ${1:0:10} a las ${1:11:2}:${1:13:2}, hora de Perú."
    echo "Lo registrado después dejará de verse. Por si acaso, antes guardo una copia de cómo está todo ahora."
    read -rp "Para confirmar escribe restaurar: " respuesta || true
    [ "$respuesta" = restaurar ] || falla "No cambié nada."
    [ "$(TZ=America/Lima date +%Y-%m-%d_%H%M)" != "$1" ] || sleep 60
    (respaldar) || falla "No cambié nada."
    # Primero se arma aparte: si la copia tuviera un problema, lo de ahora sigue intacto y funcionando.
    dc exec -T db psql -qX -U crm -d postgres -c 'drop database if exists crm_copia with (force)' -c 'create database crm_copia' < /dev/null >> "$registro" 2>&1
    dc exec -T db pg_restore -U crm -d crm_copia --no-owner --exit-on-error < "$origen/crm.dump" >> "$registro" 2>&1 || falla "Esa copia no se pudo leer. No cambié nada."
    dc stop crm >> "$registro" 2>&1
    dc exec -T db psql -qX -v ON_ERROR_STOP=1 -U crm -d postgres -c 'drop database crm with (force)' -c 'alter database crm_copia rename to crm' < /dev/null >> "$registro" 2>&1
    secreto=$(sed -n 's/^APP_SECRET=//p' "$origen/ajustes.env"); [ -z "$secreto" ] || guardar APP_SECRET "$secreto"
    dc up -d >> "$registro" 2>&1
    responde 120 || { dc logs --no-log-prefix --tail 30 crm; falla "El CRM no arrancó con esa copia. Envía lo de arriba."; }
    aviso "Restaurado. Lo que había antes quedó también en respaldos."
}

# ---------- Estado y borrar ----------

estado() {
    local nombre resto ultima
    aviso "CRM · versión $(cat version.txt 2> /dev/null || echo sin fecha)"
    dc ps -a --format '{{.Service}} {{.Status}}' | while read -r nombre resto; do printf '  %-6s %s\n' "$nombre" "$resto"; done
    printf '\n  %s   %s\n' "$APP_URL" "$(visitar -o /dev/null -w '%{http_code}' "$APP_URL/api/salud" | sed 's/^200$/bien/; s/^000$/no responde/' || true)"
    if tiene_https; then printf '  Certificado HTTPS: vence el %s y se renueva solo\n' "$(date -d "$(openssl x509 -enddate -noout -in "$certificado/fullchain.pem" | cut -d= -f2)" +%d/%m/%Y)"
    else echo "  Sin HTTPS hasta que $DOMINIO apunte a este servidor. Se completa solo."; fi
    ultima=$(find respaldos -mindepth 1 -maxdepth 1 -type d -name '20??-??-??_????' 2> /dev/null | sort | tail -1 || true)
    printf '  Última copia de seguridad: %s\n' "${ultima:-ninguna todavía}"
    printf '  Disco libre: %s · Memoria libre: %s MB\n' "$(df -Ph . | awk 'NR==2 {print $4}')" "$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)"
}
borrar() {
    local respuesta
    echo "Se quitará el CRM con todos sus datos: empresas, contactos, mensajes y cotizaciones."
    read -rp "Para confirmar escribe $DOMINIO: " respuesta || true
    [ "$respuesta" = "$DOMINIO" ] || falla "No borré nada."
    if ! (respaldar); then
        read -rp "No pude hacer una última copia de seguridad. Para borrar igual escribe sin copia: " respuesta || true
        [ "$respuesta" = "sin copia" ] || falla "No borré nada."
    fi
    revisar_nginx
    [ ! -f "$sitio" ] || poner_sitio nada
    [ ! -d "$certificado" ] || certbot delete --non-interactive --cert-name "$DOMINIO" >> "$registro" 2>&1
    rm -rf "$tareas" "$raiz_web"
    dc down --volumes --rmi local >> "$registro" 2>&1
    rm -f "$ajustes" ACCESOS.txt .sin-certificado .nginx-renovado
    aviso "El CRM quedó quitado de este servidor. Sus copias de seguridad siguen en $PWD/respaldos"
}

# ---------- Órdenes ----------

orden=${1:-}
case $orden in '' | ayuda | -h | --help) sed -n '2,/^set /p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;; esac
requisitos
ip=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
if [ "$orden" != estado ] && [ "$orden" != compose ]; then
    exec 9> .en-marcha
    if [ "$orden" = completar ]; then flock -n 9 || exit 0; else flock -w 600 9 || falla "Hay otra orden de instalar.sh en marcha."; fi
fi
if [[ $orden == *.* ]]; then
    dominio=${orden,,}; dominio=${dominio#http*://}; dominio=${dominio%%/*}
    [[ $dominio =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || falla "«$orden» no es una dirección como crm.tudominio.com"
    limpiar_carpeta; instalar "$dominio"; exit
fi

[ -f "$ajustes" ] || falla "Aquí no hay nada instalado. Empieza con: bash instalar.sh crm.tudominio.com"
leer; DOMINIO=${APP_URL#https://}; certificado=/etc/letsencrypt/live/$DOMINIO
case $orden in
    estado) estado ;;
    clave) clave "${2:-}" "${3:-}" ;;
    completar) completar ;;
    respaldar) respaldar ;;
    restaurar) restaurar "${2:-}" ;;
    borrar) borrar ;;
    compose) shift; dc "$@" ;;
    *) falla "No conozco la orden «$orden». Para ver todas: bash instalar.sh ayuda" ;;
esac
