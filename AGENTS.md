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

### Con un modelo de verdad

**Hoy Tokir no ahorra tokens cuando lo escribe un modelo.** El código sale 21 % más corto, pero contando lo que
piensa gasta 2.97 veces lo de TypeScript en tareas cortas y 2.67 en largas, donde además resuelve 7 de 9 contra
9 de 9. Aver, otro [lenguaje hecho para modelos](https://averlang.dev), gasta 3.78 veces. En dinero, Tokir costó 1.66. De lo que Tokir cuesta
de más, 37 % es de tener reglas que obedecer. Las cifras, el método y sus límites están en
[`tests/eval/README.md`](tests/eval/README.md); aquí va lo que se puede romper de buena fe.

- **`pnpm eval` no llama a nadie; `pnpm eval run` sí, y gasta del plan de Claude de quien lo corre.** Si la
  persona activó el uso adicional pagado, pasar el límite del plan se cobra, y eso no lo detecta.
- **`tests/eval/results/` es lo publicado.** Una medición nueva va con `mine`, que la guarda aparte.
- **Después de tocar el compilador o las comprobaciones de una tarea, `pnpm eval regrade`**, para que el archivo
  diga lo mismo que el reporte. Con `low` y `long` también.
- **Cambiar `LLM_RULES.md` o un enunciado deja fuera lo medido**, porque cada respuesta lleva la huella de lo que
  se pidió. Hay que volver a pedirlo, y eso gasta. El número de versión de su título no cuenta.
- **`typescript-rules.md` mide lo mismo que `LLM_RULES.md`**, con 2 % de margen; una prueba lo cuida. Obliga a
  escribir distinto a propósito: si describiera lo que el modelo ya escribe, lo podría ignorar.
- **El modelo recibe solo las reglas y la tarea**, sin herramientas ni `CLAUDE.md`, más una nota que Claude Code
  siempre agrega. Con agentes de una sesión de este repositorio no sale la misma medida: ven el compilador.
- **Una tarea dice todo lo que se le va a revisar**, no enseña código y no nombra ningún lenguaje. Lleva su
  solución en cada lenguaje: es la prueba de que se puede resolver.
- **Lo que a Tokir le cuesta no se quita de una tarea.** La hoja de cálculo sale más larga en Tokir porque pide el
  mensaje de un error atrapado; sin eso, la medición saldría a su favor.
- **El mundo simulado contesta después de un momento.** Si contesta al instante, un programa que no espera una
  llamada pasa como bueno. Las comprobaciones de una tarea se prueban cambiando uno por uno los operadores, los
  números y los `await` de su solución: lo que no se nota es un hueco.
- **Una falla de fuera —un límite, una sesión vencida, otro modelo que contesta— no cuenta como error del
  modelo**: detiene todo. Un programa que se cicla o llena la memoria sí es error suyo.
- **Claude Code anota 0 cuando no sabe cuánto pensó el modelo**, y eso se sumaría al código. Se detiene si la
  respuesta gastó más tokens que letras tiene; una omisión pequeña no la nota.
- **Un programa que se califica corre sin archivos, sin entorno y sin red.** Lo guardado viene de un archivo que
  cualquiera puede proponer cambiar.
- **Los tokens de `pnpm eval` son los de Claude**, no los de `o200k_base`: no se comparan con la tabla de arriba.
- **La cifra que se publica es la del total, no la de pensar**: con TypeScript casi no piensan, y dividir entre algo
  tan chico da una razón que cambia mucho de una vuelta a otra.
- **Aver tiene seis de las ocho tareas cortas**: no tiene `await` ni excepciones. Sus casos se traducen de
  `tasks.ts` con `hiddenChecks`, no se escriben dos veces. Su compilador va en `tests/eval/downloads/aver/`, y sin
  él sus pruebas se saltan.

## Decisiones cerradas

Las razones y los casos están en `docs/SPEC.md`; aquí, lo que alguien podría deshacer de buena fe.

- **Una lectura que puede no tener valor es un error al compilar**, aunque TypeScript la dejara
  pasar. Asignar en todas las ramas de un condicional sí se vale, y Tokir declara la variable antes.
- **`total = 0` dentro de una función, si `total` es del nivel superior, es un error**: puede querer
  decir dos cosas. `total += 1` la actualiza y `total:n = 0` crea una local.
- **`!` cubre la falla y la ausencia.** Se dispara si la expresión lanza o si da `null` o
  `undefined`; `0`, `""` y `false` pasan. El error original viaja en `cause`, para que una conexión
  caída que se reporta como «NotFound» se pueda diagnosticar.
- **`...` copia en una lista, un objeto o una llamada, y no declara parámetros.** Se aceptó el 25 de
  diciembre de 2026 porque los modelos lo escribían sin que nadie se lo dijera. Por eso no está en
  `LLM_RULES.md`: decirlo costaría tokens en cada petición y no cambiaría lo que escriben.
- **`== null` compara sin rigor a propósito**, para cubrir también `undefined`. Lo demás es `===`.
- **El `?` sobra solo en una guarda de un renglón.** Con `:?`, con `:` o con un bloque hace falta.

## Trampas

- **`f(a < b, c > (d))` es una llamada genérica para TypeScript.** Por eso `emitList`, en
  `codegen.ts`, pone paréntesis. La encontró `pnpm fuzz`, no una prueba escrita a mano.
- **`a < b < c` compila en JavaScript y compara un booleano.** Por eso Tokir lo rechaza.
- **Una flecha puede leer una variable antes de que tenga valor.** Con `const` JavaScript avisa; con
  un `let x;` puesto antes del bloque daría `undefined` en silencio. Lo revisa `resolvePending`.
- **Lo que va dentro de una lista, una llamada o un objeto no siempre es una expresión**: puede ser un
  `Spread`, que tiene su propio tipo para que el compilador señale dónde falta. En `analyzer.ts`,
  `valueOf` da la expresión de adentro.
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

- **Una guarda no deja leer el error que atrapa**: `! <valor` lo descarta, y no hay `catch`. Con una
  promesa sirve `~f().catch((e) => e.message)`; sin promesa, hay que guardar el error en vez de
  lanzarlo, como hace `tests/eval/solutions/spreadsheet.tkr`.
- No hay expresiones regulares entre diagonales, ni `**`, ni funciones con `@` dentro de otra: se
  escribe `new RegExp("...")` y `Math.pow(...)`, y lo que comparten va en un parámetro.
- `tokir run` no puede ejecutar un `.tkr` que importa otro `.tkr`: solo transpila el que recibe.
- `tokir run` le pasa el `.mts` a Node tal cual, y Node quita los tipos solo desde la 22.18 y la
  23.6. `engines` dice `>=20`, que alcanza para `build`, `check` y `stats`.

## Pendiente

En el orden en que conviene, al 25 de diciembre de 2026. Solo el primero está empezado.

1. **Decidir para qué sirve Tokir, porque hoy no ahorra tokens en total.** Pasaba si resolvía casi lo
   mismo que TypeScript, a no más de 10 puntos, y gastaba menos tokens en total. Con programas cortos
   y largos gasta más del doble, y con los largos resuelve 7 de 9 contra 9 de 9. La medición completa,
   24 tareas tres veces, no se corre mientras no cambie algo que baje lo que el modelo piensa. Aver
   pierde igual, así que rediseñar Tokir no quitaría todo el costo: 37 % de lo que cuesta de más es de
   tener reglas que obedecer, y del resto una parte parece ser de ser nuevo.
2. **Que `^mensaje` no lance un texto suelto.** Con un texto guardado en una variable, compila a
   `throw mensaje`, pasa `tsc`, y quien lo atrapa lee `undefined` en `.message`. Solo se envuelve en
   `Error` un texto escrito ahí mismo o unido con `+`.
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
