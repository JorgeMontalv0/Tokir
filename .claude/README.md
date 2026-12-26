# Kit de desarrollo

Hace que el documento correcto llegue justo antes de editar, y que ningún turno ni push termine
con algo que no pasa las comprobaciones. Viene de otros proyectos del mismo autor, y se adaptó a
Tokir el 25 de diciembre de 2026.

| Pieza | Qué hace |
|---|---|
| `hooks/rutear.sh` | Antes de `Edit` o `Write`, dice qué documento cubre ese archivo, una vez por sesión. Genérico |
| `rutas.tsv` | La tabla que usa el ruteo. Es lo único que se personaliza |
| `hooks/verificar.sh` | Al terminar un turno, corre las comprobaciones si algo cambió. Genérico |
| `comprobaciones` | La línea que tiene que pasar: tipos, lint, pruebas y enlaces |
| `skills/revisar-cambio/` | La revisión con criterio, antes de commitear |
| `settings.json` | Registra los dos hooks |
| [`.githooks/pre-push`](../.githooks/pre-push) | Antes de un push: secretos, vulnerabilidades y comprobaciones |
| [`eslint.config.mjs`](../eslint.config.mjs) | SonarQube, seguridad y tipos estrictos |
| [`tests/fuzz.ts`](../tests/fuzz.ts) | Programas al azar contra una referencia aparte. Se corre a mano, con `pnpm fuzz` |
| [`tests/measure.ts`](../tests/measure.ts) | Repite las cifras de `AGENTS.md`, «La medida». Se corre a mano, con `pnpm measure` |
| [`tests/samples/`](../tests/samples/) | Las muestras que se miden, y en `by-hand/` lo mismo escrito a mano en TypeScript |
| [`tests/eval/`](../tests/eval/) | Mide si un modelo escribe bien Tokir. `pnpm eval` enseña lo publicado; `pnpm eval run mine` mide de nuevo y gasta del plan de Claude |
| [`scripts/comprobar-enlaces.sh`](../scripts/comprobar-enlaces.sh) | Que ningún enlace de la documentación esté roto |

## Activarlo en un clon nuevo

El primer `pnpm install` activa el `pre-push`; en un clon que ya estaba instalado, `pnpm run
prepare`. Los hooks de Claude Code se cargan solos al abrir la sesión en este repositorio. Hacen
falta `jq` y `gitleaks` 8.25 o más nuevo; sin gitleaks el push avisa y sigue.

`prepare` solo actúa si `.git` está en esta misma carpeta. Si alguien instala Tokir desde git como
dependencia, no toca los hooks de su proyecto.

## Probar que funciona

Los hooks nunca estorban si algo suyo falla, así que se rompen en silencio.

```bash
# Ruteo: debe imprimir un JSON con el aviso
printf '{"session_id":"p1","tool_input":{"file_path":"%s"}}' "$PWD/src/codegen.ts" | .claude/hooks/rutear.sh

# Comprobaciones: rompe algo entre los dos comandos; el segundo debe salir con 2
export CLAUDE_PROJECT_DIR=$PWD
printf '{"hook_event_name":"UserPromptSubmit","session_id":"p1"}' | .claude/hooks/verificar.sh
printf '{"hook_event_name":"Stop","session_id":"p1"}' | .claude/hooks/verificar.sh; echo $?

rm -rf "${TMPDIR:-/tmp}"/claude-rutas-p1 "${TMPDIR:-/tmp}"/claude-verificar-p1
```

El `pre-push` se prueba en un clon aparte, empujando a un repositorio vacío creado con
`git init --bare`. Para el secreto, inventa uno al azar: los de la documentación de un proveedor
están en la lista blanca de gitleaks y pasan.
