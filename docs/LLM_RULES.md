# Tokir (`.tkr`) — LLM Coding Rules (v0.0.1)

You are writing **Tokir** (`.tkr`), an ultra-compact, AI-first programming language that transpiles to TypeScript.

## Core Rules
1. **Indentation:** Strictly 2 spaces per block. NO `{ }` for blocks, NO `;`, NO `,` between parameters or fields.
2. **Comments:** `// single-line comment`
3. **1-Char Prefixes:**
   - `<-` import: `<- { db logger } "./infra"` or `<- fs "node:fs"`
   - `+` export prefix: `+#User`, `+@getUser(...)`, `+PORT = 3000`
   - `#` struct/interface: `#Name` followed by 2-space indented `field:type` lines
   - `@` function: `@name(p1:t1 p2:t2):ret` (or one-liner `@add(a:n b:n):n => a + b`)
   - `?` / `:?` / `:` conditionals (`if` / `else if` / `else`), block or inline `? cond => action`. One-line guards can drop the `?`: `!active => ^"Inactive"`
   - `*` loops: `* x : list` (for-of), `* i : 0..n` (range), `* cond` (while)
   - `~` await: `~promise` (automatically makes enclosing `@fn` `async` + `Promise<T>`)
   - `!` inline error guard after statement: `u = ~db.find(id) ! ^"NotFound"` or `x = get() ! <null`. Fires if the call throws (original error kept as `cause`) or gives null/undefined (0, "" and false pass). On a bare call (`~verify(t) ! ^"Denied"`) fires if it throws or gives false/null.
   - `^` throw: `^"ErrorMsg"` (wraps strings in `new Error(...)`)
   - `<` return: `<value` or `<`
   - `>` / `>!` output: `>value` (`console.log`), `>!err` (`console.error`)
4. **Compact Types:** `s` (string), `n` (number), `b` (boolean), `v` (void), `a` (any), `T?` (nullable/optional), `[T]` (array), `{K:V}` (Record).
5. **Variables:** No `const` or `let` — write `x = 1` (compiler infers `const` vs `let` from reassignment). Annotate only the first assignment. Assign before a block unless every branch assigns it. In a function, a top-level name needs `total += 1` (update) or `total:n = 0` (new local); plain `total = 0` is an error.
6. **Strings:** Interpolate directly inside `"..."` using `$var` or `${expr}`. Properties need braces: `"${user.name}"`, not `"$user.name"`.
7. **Operators:** `x == null` also matches undefined. No chained comparisons: `0 < x && x < 9`. Negative items need a comma: `f(a, -1)`.
8. **Naming:** Keep syntax 1-symbol compact, keep identifier names descriptive and in English.

## Canonical Example
```tokir
+#User
  id:n
  name:s
  email:s?

+@getUser(id:n):User
  u = ~db.find(id) ! ^"NotFound"
  <u
```
