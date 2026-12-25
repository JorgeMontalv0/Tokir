---
name: revisar-cambio
description: Revisa el cambio en curso de Tokir —lo que hay sin commit, o un rango de commits si se indica— contra los errores callados del compilador, la coherencia entre código, especificación y reglas para modelos, el costo en tokens y las reglas de AGENTS.md. Úsala antes de commitear un cambio de código, y cuando pidan revisar, auditar o buscar problemas de seguridad o calidad.
---

# Revisar un cambio

Lo mecánico ya lo comprueba `.claude/comprobaciones`: tipos, lint, pruebas y enlaces. **No lo
repitas aquí.** Esta revisión existe para lo que pide criterio.

## 1. Qué se revisa

- Sin argumentos: lo que hay sin commit (`git status` y `git diff HEAD`, y los archivos nuevos).
- Con un rango (`HEAD~3..HEAD`, un hash) o una ruta: solo eso.

Lee el diff completo y lo suficiente alrededor para entender qué hace. Un hallazgo del compilador se
demuestra: escribe el `.tkr` más corto que lo provoca y enseña el TypeScript que sale.

## 2. Qué ya está decidido

`AGENTS.md`, «No hagas», «Decisiones cerradas» y «Límites conocidos», y `docs/SPEC.md`. Lo que está
ahí no se levanta como hallazgo; **un cambio que lo contradice sí**, aunque funcione.

## 3. La promesa: compila lo que se escribió, o lo dice

Es lo primero, porque es el producto. Con el cambio puesto, busca un `.tkr` que compile y haga otra
cosa:

- **Dos lecturas posibles.** Una forma nueva que también se puede leer como una que ya existía:
  `-` binario o de signo, `<` como return o comparación, `:` como tipo o como else, un espacio que
  separa elementos.
- **La precedencia y los paréntesis** al emitir: operadores mezclados, un objeto al principio de un
  renglón, una flecha dentro de una llamada, un `await` dentro de un acceso.
- **Las variables**: asignadas en unas ramas y leídas después, dentro de un ciclo, desde una flecha
  que corre antes, con el nombre de una función, un parámetro o algo del nivel superior.
- **Las guardas**: cuántas veces se evalúa la expresión, si la variable cambia cuando la guarda se
  dispara, si se pierde el error original.
- **Un nombre generado** (`_g1`, `_e1`) que choque con uno del programa.
- **Los strings**: comillas, `$`, acentos graves y saltos de línea que cambian de significado al
  pasar a TypeScript.
- **Un nodo o un caso nuevo que cae en un `default`** y no se revisa.

## 4. Que todo diga lo mismo

- Un cambio al lenguaje está en `docs/SPEC.md`, en `docs/LLM_RULES.md` y, si lo enseña, en el
  `README.md` y los ejemplos.
- Los ejemplos de los documentos compilan, y el TypeScript que enseñan es el que sale.
- Un modelo que solo leyó `LLM_RULES.md` escribiría lo que ahora se acepta.

## 5. Lo que cuesta en tokens

- Una forma nueva se midió con `tokir stats`, contra la que ya había.
- Lo que creció `LLM_RULES.md` se paga en cada petición: ¿se podía decir con menos?
- Un número que se publica sale de una medida de este cambio, no de una anterior.

## 6. Los errores

- Dicen qué pasó y qué escribir, con la línea y la columna correctas, también dentro de `${...}`.
- Una entrada rota da un `TokirError`, no un `TypeError` del compilador ni un ciclo sin fin.
- Un error que se atrapa y no se dice es hallazgo: un `catch` que devuelve algo, un
  `.catch(() => undefined)`.

## 7. Seguridad y calidad

- `tokir run` ejecuta código y escribe un archivo temporal junto al original: nada de lo que se
  compila arma una ruta o un comando, y el temporal se borra también cuando falla.
- Una dependencia nueva se justifica: quien instala el paquete la hereda.
- Un secreto, o algo de otro proyecto, en un repositorio que es público.
- Un arreglo sin su prueba, o una prueba que solo compara texto cuando cambió lo que el código hace.
- Duplicación, código muerto, una regla apagada sin su porqué en la misma línea.
- Algo que no se deduce del código y no se escribió, o una ruta que `.claude/rutas.tsv` debería
  conocer.

## 8. Cómo se reporta

Una lista, de lo más grave a lo menos. En cada punto: `archivo:línea` como enlace, qué pasa y con qué
`.tkr` falla, si es de promesa, coherencia, tokens, errores, seguridad o calidad, y qué harías, en una
línea.

Si no hay nada, dilo en una frase. **No corrijas salvo que te lo pidan.** Tampoco rellenes: tres
hallazgos reales valen más que diez posibles.
