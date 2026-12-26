# Tokir (`.tkr`)

> **An ultra-compact, AI-first programming language that transpiles to TypeScript.**  
> *Designed for the era where humans architect systems and LLMs write the syntax.*

Traditional programming languages were designed decades ago around human typing habits and verbose keyword ceremony. **Tokir** explores a different question: *what happens when we design a language specifically around LLM tokenizers—eliminating boilerplate tokens while preserving strict static types and 1:1 TypeScript interoperability?*

---

## Why Tokir?

- **Token-dense syntax:** Single-character sigils (`@`, `#`, `?`, `*`, `~`, `!`, `^`, `<`, `>`) replace keywords and the ceremony around them. A keyword such as `function` or `return` already costs a single token, so the savings come from the rest: `throw new Error(...)`, `Promise<...>`, parentheses, braces, and the `try/catch` of a guard.
- **Zero ceremony:** Strict 2-space indentation replaces `{ }`, spaces replace `,`, and `;` disappears.
- **Automatic `async` & `const`/`let`:** Use `~` anywhere inside a function and Tokir automatically emits `async function` + `Promise<T>`. Assign a variable once and Tokir emits `const`; reassign it and Tokir upgrades it to `let`.
- **1-letter strict types:** `s` (`string`), `n` (`number`), `b` (`boolean`), `v` (`void`), `a` (`any`), `T?` (nullable/optional), `[T]` (arrays), `{K:V}` (`Record`).
- **Inline error guards:** `u = ~db.find(id) ! ^"NotFound"` replaces both the `try/catch` and the `null` check, and keeps the original error as `cause`.
- **Semantic clarity preserved:** Syntax ceremony shrinks to 1 symbol while domain identifiers stay descriptive in English.

---

## Quick Example

**Tokir (`.tkr`):**
```tokir
#User
  id:n
  name:s
  email:s?

@getUser(id:n):User
  u = ~db.find(id) ! ^"NotFound"
  <u
```

**Generated TypeScript (`.ts`):**
```ts
interface User {
  id: number;
  name: string;
  email?: string | null;
}

async function getUser(id: number): Promise<User> {
  let _g1;
  try {
    _g1 = await db.find(id);
  } catch (_e1) {
    throw new Error("NotFound", { cause: _e1 });
  }
  if (_g1 == null) {
    throw new Error("NotFound");
  }
  const u = _g1;
  return u;
}
```

---

## Install

```bash
npm install -g tokir
```

Or add it to a project with `npm install -D tokir` and call it with `npx tokir`. It needs Node.js 20 or later; `tokir run` needs 22.18 or later.

## CLI Usage

Save this as `hello.tkr`:

```tokir
@greet(name:s):s => "Hello, $name!"

>greet("Ada")
```

```bash
# Execute a .tkr script directly
tokir run hello.tkr

# Transpile .tkr to .ts (add --stdout to print it instead)
tokir build hello.tkr

# Validate syntax & 2-space indentation
tokir check hello.tkr

# Measure real BPE token savings (o200k_base & cl100k_base)
tokir stats hello.tkr
```

`build`, `check`, and `stats` take any number of files and directories.

---

## Documentation

- [Language Specification v0.0.1](./docs/SPEC.md)
- [LLM Coding Rules (System Prompt)](./docs/LLM_RULES.md)
- [What it costs to have a model write it](./tests/eval/README.md): the code is shorter, but today writing it takes about three times the tokens of TypeScript

## Programmatic API

```ts
import { compile, transpile, computeStats } from "tokir";

const tsCode = transpile(`
@add(a:n b:n):n => a + b
`);
```

## Development

```bash
git clone https://github.com/tokir-lang/tokir.git
cd tokir
pnpm install
pnpm build
node dist/cli.js run examples/order-processor.tkr
```

`pnpm test` runs the tests, `pnpm measure` repeats the token figures of the code, and `pnpm eval` shows what the models did.

## License

MIT
