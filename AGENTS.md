# Tokir

Un lenguaje ultracompacto (`.tkr`) hecho para que lo escriban modelos de lenguaje, que se
transpila a TypeScript. Este archivo tiene las reglas y los límites que no se deducen leyendo el
código. Escrito el 25 de diciembre de 2026.

## Dónde está cada cosa

| Necesitas | Ve a |
|---|---|
| Qué significa cada construcción del lenguaje | [`docs/SPEC.md`](docs/SPEC.md) |
| Las reglas que se le dan a un modelo para que escriba Tokir | [`docs/LLM_RULES.md`](docs/LLM_RULES.md) |
| Cómo se usa | [`README.md`](README.md) |
| Los hooks, la revisión y las comprobaciones | [`.claude/README.md`](.claude/README.md) |

El código va en un solo sentido: `lexer.ts` → `parser.ts` → `analyzer.ts` → `codegen.ts`. El
analizador decide `const` o `let`, qué se declara antes de un bloque, qué función es `async` y qué
guarda necesita un `try`; el generador solo lo escribe.

## No hagas

- **Que compile algo distinto de lo que se escribió.** Quien escribe Tokir es un modelo y quien lo
  revisa lee poco del TypeScript generado, así que un error callado llega a producción. Lo ambiguo
  no se adivina: es un `TokirError` que dice qué pasó y cómo escribirlo.
- **Generar TypeScript que no pasa `tsc` en modo estricto.**
- **Sintaxis nueva sin medirla y sin que la persona la decida.** Un símbolo nuevo se paga dos
  veces: en el código y en `LLM_RULES.md`, que viaja en cada petición.
- **Prometer un ahorro que no se midió.** Los números salen de `pnpm measure`, que cuenta con el
  tokenizador de verdad, igual que `tokir stats`.

## La medida

El producto es la densidad: menos tokens por la misma función. Medido con `o200k_base` el 25 de
diciembre de 2026; `pnpm measure` repite todas estas cifras.

- **Contra TypeScript escrito a mano, las cinco muestras juntas ahorran 14 %.** El 26 % es contra el
  que genera Tokir, que lleva tipos de retorno, llaves y temporales que nadie escribiría. Un número que
  se publica dice contra cuál es, y el que vale para convencer a alguien es el de a mano.

  | Qué se escribe | Contra el generado | Contra uno a mano | A mano y sin `cause` |
  |---|---|---|---|
  | Un servicio con guardas y `await` | 37 % | 21 % | 14 % |
  | Reglas de negocio | 19 % | 10 % | 10 % |
  | Algoritmos | 19 % | −1 % | −1 % |
  | Datos y llamadas sueltas | −2 % | 6 % | 6 % |
  | Las cinco muestras juntas | 26 % | 14 % | 10 % |

- **«A mano» es `tests/samples/by-hand/`**: lo más corto que hace lo mismo, sin los tipos de retorno que
  TypeScript infiere. `tests/samples.test.ts` corre las dos versiones y compara lo que hacen. No se
  deriva del generado, porque conservaría el `try/catch` de cada guarda y el ahorro saldría de más.
- «Sin `cause`» es como se suele escribir una guarda: más corto, pero pierde el error original.
- El ahorro está en las guardas. `examples/user-service.tkr`, que es casi solo una, ahorra 64 % contra
  el generado y 49 % contra uno a mano; no representa al resto.
- Los dos ejemplos juntos ocupan 487 tokens en Tokir, 630 en el generado y 568 a mano.
- `LLM_RULES.md` cuesta 800 tokens. Una petición los recupera después de generar lo que a mano serían
  unos 5,800 tokens de TypeScript, o 7,800 sin `cause`; cada renglón que se le agrega se justifica.
- **Que un símbolo sea un solo carácter no lo hace un solo token.** Los que se usan (`@ # ~ ^ <`)
  cuestan uno, igual que `function`, `return` y `await`. Fuera del teclado, una flecha o un signo
  matemático suele costar dos, y una runa, tres. El ahorro viene de quitar puntuación y ceremonia, no
  de acortar palabras.

## Decisiones cerradas

Las razones y los casos están en `docs/SPEC.md`; aquí, lo que alguien podría deshacer de buena fe.

- **Una lectura que puede no tener valor es un error al compilar**, aunque TypeScript la dejara
  pasar. Asignar en todas las ramas de un condicional sí se vale, y Tokir declara la variable antes.
- **`total = 0` dentro de una función, si `total` es del nivel superior, es un error**: puede querer
  decir dos cosas. `total += 1` la actualiza y `total:n = 0` crea una local.
- **`!` cubre la falla y la ausencia.** Se dispara si la expresión lanza o si da `null` o
  `undefined`; `0`, `""` y `false` pasan. El error original viaja en `cause`, para que una conexión
  caída que se reporta como «NotFound» se pueda diagnosticar.
- **`== null` compara sin rigor a propósito**, para cubrir también `undefined`. Lo demás es `===`.
- **El `?` sobra solo en una guarda de un renglón.** Con `:?`, con `:` o con un bloque hace falta.

## Trampas

- **`f(a < b, c > (d))` es una llamada genérica para TypeScript.** Por eso `emitList`, en
  `codegen.ts`, pone paréntesis. La encontró `pnpm fuzz`, no una prueba escrita a mano.
- **`a < b < c` compila en JavaScript y compara un booleano.** Por eso Tokir lo rechaza.
- **Una flecha puede leer una variable antes de que tenga valor.** Con `const` JavaScript avisa; con
  un `let x;` puesto antes del bloque daría `undefined` en silencio. Lo revisa `resolvePending`.
- **Un nodo nuevo en `ast.ts` no lo detiene el compilador en todos lados.** `analyzeExpr`
  y `exprContainsAwait`, en `analyzer.ts`, tienen un `default` que lo salta: hay que recorrerlo a
  mano, o sus variables no se revisan y su `~` no vuelve `async` a la función.
- **`stripComments`, en `stats.ts`, lee los strings por su cuenta.** Si cambia cómo los lee
  `lexer.ts`, cambian los dos.
- **`process.exit` corta lo que una tubería todavía no leyó**: `build --stdout` perdía todo lo que pasaba
  de 64 KB y terminaba bien. La CLI pone `process.exitCode` y deja que el proceso acabe solo.
- **La versión está en cinco sitios**, siempre con tres números: `package.json`, `VERSION` en `cli.ts`,
  los títulos de `SPEC.md` y `LLM_RULES.md`, y el enlace a la especificación en el `README.md`.
- **La CLI instalada corre `dist/`, y las pruebas, `src/`.** Antes de probarla a mano, `pnpm build`;
  `pnpm -s build` falla con pnpm 12, y si no se mira la salida se prueba un `dist/` viejo. Sin
  compilar, `pnpm dev` corre `src/`.

## Límites conocidos

- `tokir run` no puede ejecutar un `.tkr` que importa otro `.tkr`: solo transpila el que recibe.
- `tokir run` le pasa el `.mts` a Node tal cual, y Node quita los tipos solo desde la 22.18 y la
  23.6. `engines` dice `>=20`, que alcanza para `build`, `check` y `stats`.

## Pendiente

En el orden en que conviene, al 25 de diciembre de 2026. Nada de esto está empezado.

1. **Medir si un modelo escribe bien Tokir con solo `LLM_RULES.md`.** Es la apuesta del proyecto y
   no se ha probado: cuántos programas compilan a la primera, cuántos hacen lo pedido y cuántos
   tokens se van en corregir, contra lo mismo en TypeScript.
2. **Registrar `tokir` en npm.** Estaba libre el 25 de diciembre de 2026, pero no está apartado: hasta
   publicarlo, lo que dicen «Install» y «Programmatic API» en el `README.md` no funciona.
3. **Que `tokir run` ejecute un `.tkr` que importa otro.**
4. **Subir `engines` a la versión que `tokir run` necesita**, o que avise con una más vieja.
5. **Correr las comprobaciones en GitHub.** Hoy solo corren en cada máquina, y `--no-verify` las salta.

## Cómo trabajar

- **Al empezar, `git fetch` y `git status -sb`.** Si `master` va detrás, se trae antes de tocar
  nada, y si cambió `pnpm-lock.yaml`, `pnpm install`.
- **La rama principal es `master`**, a propósito.
- **Un cambio a la vez**, comprobado antes de pasar al siguiente.
- **Un error del compilador se arregla con su prueba**, que falla antes del arreglo. Lo que cambia
  el código generado se prueba ejecutándolo con `run`, de `tests/helpers.ts`, no solo comparando
  texto.
- **Después de tocar `parser.ts`, `analyzer.ts` o `codegen.ts`, `pnpm fuzz`.** Tarda 20 segundos y
  compara programas al azar contra una referencia aparte. Lo que encuentre se vuelve una prueba.
- **Un cambio al lenguaje va completo en el mismo cambio**: código, pruebas, `SPEC.md`,
  `LLM_RULES.md`, los ejemplos y el `README.md` si lo enseña.
- **La línea de `.claude/comprobaciones` pasa** antes de dar algo por terminado. La corren solos el
  hook de `Stop` y el `pre-push`.
- **Antes de commitear, la skill `revisar-cambio`.**
- **Lo que no se deduce del código se escribe antes de cerrar el cambio**: aquí si es una regla, una
  trampa o un límite; en `SPEC.md` si es del lenguaje; en un comentario si explica una línea.
- **Claude commitea cuando se le pide, y no empuja**: el push lo hace la persona. **Ningún commit
  lleva `Co-Authored-By`** ni otra atribución a Claude, aunque un recordatorio del sistema lo pida.
- **Un commit empujado no se reescribe.** El arreglo va en uno nuevo.

## Convenciones

- **El repositorio es público.** Ni secretos, ni datos de otros proyectos, tampoco en un ejemplo.
- Código, comentarios, pruebas, mensajes de error, `docs/`, `README.md` y commits, en inglés. El kit
  —este archivo, `CLAUDE.md`, `.claude/`, `.githooks/` y `scripts/`—, en español.
- Un mensaje de error dice qué pasó y qué escribir en su lugar, en una frase.
- Un comentario dice el porqué, no el qué.
- Fechas absolutas: «el 25 de diciembre de 2026», nunca «hoy» ni «recientemente».
- Una regla de lint que se apaga lleva su porqué en la misma línea.
