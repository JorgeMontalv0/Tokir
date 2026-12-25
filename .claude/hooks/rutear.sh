#!/usr/bin/env bash
#
# PreToolUse(Edit|Write) — dice qué documento leer antes de tocar cierta ruta.
#
# El script es genérico y no sabe nada de ningún repositorio: la tabla vive en
# <repo>/.claude/rutas.tsv y se busca hacia arriba desde el archivo que se va a
# editar. Por eso funciona sea cual sea el directorio de trabajo, y por eso el
# mismo archivo se puede copiar tal cual a cualquier repositorio.
#
# El aviso se emite UNA vez por regla, por repositorio y por sesión: recordar lo
# mismo en cada edición se vuelve ruido, y el ruido se ignora.
#
# Lo del repositorio no es un adorno. Una sesión puede editar varios repositorios
# con este mismo hook, y sus tablas comparten patrones: con la huella hecha solo
# del patrón, el primero que se edita se lleva el aviso y los demás quedan mudos.
#
# Nunca falla de forma que estorbe. Si algo no está en su sitio, sale con 0 y la
# edición sigue: un ayudante de contexto no tiene por qué bloquear trabajo.

set -uo pipefail

command -v jq >/dev/null 2>&1 || exit 0

entrada=$(cat)
ruta=$(jq -r '.tool_input.file_path // empty' <<<"$entrada" 2>/dev/null) || exit 0
sesion=$(jq -r '.session_id // "sin-sesion"' <<<"$entrada" 2>/dev/null) || exit 0
[[ -n $ruta ]] || exit 0

# --- 1. Qué repositorio es dueño del archivo -------------------------------
# El primero, subiendo, que tenga tabla. Un repo sin tabla no rutea.
raiz=""
dir=$(dirname "$ruta")
while [[ $dir != / && -n $dir ]]; do
  if [[ -f $dir/.claude/rutas.tsv ]]; then
    raiz=$dir
    break
  fi
  dir=$(dirname "$dir")
done
[[ -n $raiz ]] || exit 0

tabla="$raiz/.claude/rutas.tsv"
relativa=${ruta#"$raiz"/}

# --- 2. Qué reglas casan y no se han dicho ya ------------------------------
memoria="${TMPDIR:-/tmp}/claude-rutas-${sesion//[^a-zA-Z0-9_-]/_}"
mkdir -p "$memoria" 2>/dev/null || exit 0

avisos=()
while IFS=$'\t' read -r patron documentos nota || [[ -n ${patron:-} ]]; do
  [[ -z ${patron:-} || ${patron:0:1} == "#" ]] && continue
  # shellcheck disable=SC2053  # el glob de la derecha es intencional
  [[ $relativa == $patron ]] || continue

  huella=$(printf '%s\t%s' "$raiz" "$patron" | cksum | tr -d ' /')
  [[ -e $memoria/$huella ]] && continue
  : >"$memoria/$huella"

  avisos+=("${documentos} — ${nota:-}")
done <"$tabla"

[[ ${#avisos[@]} -gt 0 ]] || exit 0

# --- 3. Emitir -------------------------------------------------------------
texto="Vas a editar \`${relativa}\` en ${raiz##*/}. Lo que decidas aquí ya está decidido en:"
for a in "${avisos[@]}"; do
  texto+=$'\n'"  - ${a}"
done
texto+=$'\n'"Léelo antes de cambiar el comportamiento. Si lo que encuentras ahí ya no es cierto, corrige el documento en el mismo cambio."

jq -nc --arg c "$texto" \
  '{hookSpecificOutput: {hookEventName: "PreToolUse", additionalContext: $c}}'
