#!/usr/bin/env bash
# Arma crm.zip, listo para el servidor: el CRM ya compilado y su instalador. Allí no hace falta git, Node ni compilar.
#   npm run paquete                  lo deja en esta carpeta
#   npm run paquete -- otra/carpeta
set -euo pipefail
cd "$(dirname "$0")/../.."
salida=$(cd "${1:-.}" && pwd)
[ -z "$(git status --porcelain)" ] || { echo "Hay cambios sin guardar en git. Haz commit antes, para que la versión del paquete diga la verdad." >&2; exit 1; }
[ -d node_modules ] || npm ci
BUILD_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1 npm run -s build > /dev/null
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
d=$tmp/crm; mkdir -p "$d/programa"
cp -rL .next/standalone "$d/programa/app" # con -L los enlaces quedan como archivos: así los guarda también el zip
cp -r .next/static "$d/programa/app/.next/static"
cp -r scripts "$d/programa/app/scripts"
# Next copia también los .env que encuentra, y .data es la base local: nada de eso puede salir de aquí.
rm -rf "$d"/programa/app/.env* "$d"/programa/app/.data
cp deploy/servidor/Dockerfile "$d/programa/"
cp docker-compose.yml deploy/servidor/{instalar.sh,dns.mjs,LEEME.md} "$d/"
echo "$(date -u +%Y-%m-%d) $(git rev-parse --short HEAD)" > "$d/version.txt"
(cd "$d" && find programa -type f | LC_ALL=C sort > archivos.txt)
chmod -R u=rwX,go=rX "$d"
rm -f "$salida/crm.zip"
(cd "$tmp" && python3 -m zipfile -c "$salida/crm.zip" crm)
ls -lh "$salida/crm.zip"
