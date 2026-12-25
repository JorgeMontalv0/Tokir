#!/usr/bin/env bash
#
# UserPromptSubmit y Stop — que ningún turno termine con código que no pasa las
# comprobaciones del repositorio.
#
# Es la parte determinista del control: la skill `revisar-cambio` pide criterio y
# Claude puede no cargarla; esto corre siempre. Qué comprobar lo dice
# `.claude/comprobaciones`, una línea de shell que se corre desde la raíz.
#
# Cuándo comprueba: cuando el repositorio cambió desde la última vez que pasó.
# «Cambió» es su `HEAD` más lo que tiene sin commit, así que cuenta igual una
# edición con Edit, una hecha desde Bash, o un commit en el mismo turno. En el
# primer mensaje de la sesión se anota el punto de partida sin comprobar nada:
# el trabajo a medias que ya estaba no es de esta sesión.
#
# Si falla, sale con 2 y Claude recibe el error para corregirlo antes de terminar.
# Al tercer intento seguido deja terminar y avisa, para no quedarse en un bucle.
#
# Ante cualquier problema propio —falta `jq` o `git`, el JSON viene raro— sale con
# 0: un ayudante no tiene por qué bloquear trabajo.

set -uo pipefail

command -v jq >/dev/null 2>&1 || exit 0
command -v git >/dev/null 2>&1 || exit 0

entrada=$(cat)
evento=$(jq -r '.hook_event_name // empty' <<<"$entrada" 2>/dev/null) || exit 0
sesion=$(jq -r '.session_id // "sin-sesion"' <<<"$entrada" 2>/dev/null) || exit 0
repo=${CLAUDE_PROJECT_DIR:-$PWD}
[[ -f $repo/.claude/comprobaciones ]] || exit 0

memoria="${TMPDIR:-/tmp}/claude-verificar-${sesion//[^a-zA-Z0-9_-]/_}"
mkdir -p "$memoria" 2>/dev/null || exit 0
archivo="$memoria/$(printf '%s' "$repo" | cksum | tr -d ' ')"

estado() {
  {
    git -C "$repo" rev-parse HEAD 2>/dev/null
    git -C "$repo" status --porcelain=v1 --untracked-files=all 2>/dev/null
    git -C "$repo" diff HEAD 2>/dev/null
    # Lo nuevo sin agregar no sale en el diff: sin esto, editarlo no contaría.
    git -C "$repo" ls-files --others --exclude-standard -z 2>/dev/null |
      (cd "$repo" && xargs -0 cksum 2>/dev/null)
  } | cksum | tr -d ' '
}

if [[ $evento == "UserPromptSubmit" ]]; then
  [[ -e $archivo ]] || estado >"$archivo"
  exit 0
fi
[[ $evento == "Stop" ]] || exit 0

actual=$(estado)
# Sin punto de partida —la sesión empezó antes de instalar esto— se toma el de ahora.
if [[ ! -e $archivo ]]; then
  printf '%s\n' "$actual" >"$archivo"
  exit 0
fi
[[ $(cat "$archivo") == "$actual" ]] && exit 0

comando=$(grep -v '^[[:space:]]*#' "$repo/.claude/comprobaciones" | grep -v '^[[:space:]]*$' | head -n 1)
[[ -n $comando ]] || exit 0

# Con el Node de omisión de nvm, no con el que tenía la sesión: una sesión conserva
# el PATH con que se abrió, y si a media sesión se cambia de Node, lo que falla es el
# entorno y parece del código. Sin nvm se queda el PATH. `nvm.sh` no aguanta `set -u`.
if [[ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]]; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  set +u
  # shellcheck disable=SC1091  # es el de cada máquina, fuera del repositorio
  . "$NVM_DIR/nvm.sh" --no-use >/dev/null 2>&1 && nvm use --silent default >/dev/null 2>&1
  set -u
fi

intentos="$memoria/intentos"
if salida=$(cd "$repo" && bash -c "$comando" 2>&1); then
  printf '%s\n' "$actual" >"$archivo"
  rm -f "$intentos"
  exit 0
fi

falla="\`${comando}\` falló. Lo último que dijo:"$'\n'"$(tail -n 40 <<<"$salida")"
n=$(($(cat "$intentos" 2>/dev/null || echo 0) + 1))
if ((n >= 3)); then
  rm -f "$intentos"
  jq -nc --arg m "Las comprobaciones siguen fallando después de tres intentos; revísalas a mano antes de commitear."$'\n\n'"$falla" \
    '{systemMessage: $m}'
  exit 0
fi
printf '%s\n' "$n" >"$intentos"

printf '%s\n\n%s\n' 'El código cambiado no pasa las comprobaciones del repositorio. Corrígelo antes de terminar; si la regla está mal para este caso, apágala en su línea con su porqué, no la saltes.' "$falla" >&2
exit 2
