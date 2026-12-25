#!/usr/bin/env bash
#
# Que ningún enlace relativo de la documentación apunte a un archivo que no existe.
#
# Mira los `.md` del repositorio y, de cada uno, los destinos `](...)` que no sean
# URL ni ancla. Los resuelve desde la carpeta del archivo que los cita, sin el
# `#fragmento`. Sale con 1 y lista los rotos; con 0 si no hay ninguno.
#
# No mira las copias de trabajo que Claude Code deja en `.claude/worktrees/`.

set -uo pipefail

raiz=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
cd "$raiz" || exit 1

rotos=0
archivos=0
while IFS= read -r archivo; do
  archivos=$((archivos + 1))
  carpeta=$(dirname "$archivo")
  while IFS= read -r destino; do
    case $destino in
      '' | http://* | https://* | mailto:* | \#*) continue ;;
    esac
    ruta=${destino%%#*}
    if [[ $ruta == /* || ! -e $carpeta/$ruta ]]; then
      echo "roto: $archivo → $destino"
      rotos=$((rotos + 1))
    fi
  done < <(grep -o '\]([^)]*)' "$archivo" | sed 's/^](//; s/)$//' | sed 's/ "[^"]*"$//')
done < <(find . -name '*.md' -not -path '*/node_modules/*' -not -path './.git/*' -not -path './.claude/worktrees/*' | sort)

if ((rotos > 0)); then
  echo "comprobar-enlaces: $rotos enlace(s) roto(s) en $archivos archivo(s)." >&2
  exit 1
fi
echo "comprobar-enlaces: $archivos archivo(s), ningún enlace roto."
