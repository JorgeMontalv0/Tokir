![Tokir logo](./assets/logo.svg)

# Tokir (`.tkr`)

[![npm version](https://img.shields.io/npm/v/tokir)](https://www.npmjs.com/package/tokir)

> **An ultra-compact, AI-first programming language that transpiles to TypeScript.**

Tokir started from a question: *if the code takes fewer tokens, is it cheaper for a model to write?* We measured it, and today the answer is no:

| Against TypeScript | Tokir |
|---|---|
| Tokens of code | 21 % fewer |
| All the tokens the model writes, thinking included | 2.97 times as many |
| Cost that Claude Code reported | 1.66 times as much |

These are six short tasks, written three times each by Claude Haiku 5.5, Sonnet 5.6, and Opus 5.6 on December 25, 2026. The models know TypeScript well, and Tokir only from a page of rules, so they think much more before writing it. That is our explanation, not something we proved. [The method, every answer, and what this does not say](./tests/eval/README.md) are in this repository, and anyone can repeat it.

**Take Tokir as an experiment.** The compiler works, and when something is ambiguous it stops and says how to write it instead of guessing. If you are making a language for models, we hope the measurement is useful to you too.

---

## What it looks like

- **Short syntax:** Single-character sigils (`@`, `#`, `?`, `*`, `~`, `!`, `^`, `<`, `>`) replace keywords and the ceremony around them. A keyword such as `function` or `return` already costs a single token, so what makes the code shorter is the rest: `throw new Error(...)`, `Promise<...>`, parentheses, braces, and the `try/catch` of a guard.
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

# Compare its tokens with those of the TypeScript it generates,
# which is longer than what a person would write
tokir stats hello.tkr
```

`build`, `check`, and `stats` take any number of files and directories.

---

## Documentation

- [Language Specification v0.0.2](./docs/SPEC.md)
- [LLM Coding Rules (System Prompt)](./docs/LLM_RULES.md)
- [What it costs to have a model write it](./tests/eval/README.md)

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
