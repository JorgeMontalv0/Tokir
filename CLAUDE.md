@AGENTS.md

## Claude Code

`AGENTS.md` es la base y lo único que entra en cada sesión. Aquí solo va lo que cambia por
trabajar desde Claude Code; el kit está explicado en `.claude/README.md`.

- **`docs/` no se carga: llega por el ruteo.** Un hook avisa, antes de cada edición, qué
  documento cubre ese archivo. Es un anzuelo de una línea: si se contradice con el documento,
  gana el documento y se corrigen los dos.
- **El hook de `Stop` corre solo.** Si algo cambió en el turno, corre `.claude/comprobaciones` y
  no deja terminar si falla. No lo esquives: si una regla está mal para un caso, se apaga en su
  línea con su porqué.
- **La skill `revisar-cambio` la corres tú, antes de commitear.** Reporta; no corrige sin que se
  lo pidan.
