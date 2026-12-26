# TypeScript (`.ts`) — LLM Coding Rules

You are writing **TypeScript** (`.ts`) in the style of one project. A linter checks these rules, and a program that breaks one is rejected.

## Core Rules
1. **Layout:** Strictly 2 spaces per block. NO `;` at the end of a line, also in an `interface`. `{ }` around every block, even one of a single line.
2. **Comments:** `// single-line comment`, NO `/* */`
3. **Statements:**
   - import: `import { db, logger } from './infra'` or `import fs from 'node:fs'`
   - export: declare first and export in one list at the end of the file, `export { PORT, getUser }`. NO `export` in front of a declaration. Types go in the same list
   - object types: `interface Name { ... }`, one field per line. NO `type Name = { ... }`
   - functions: `function name(p1: string, p2: number): string { ... }`, always with the type it returns. An arrow function is only an argument, `list.map((item) => item.name)`, and NO `const name = () => ...`
   - conditionals: `if` / `else if` / `else`. NO `cond ? a : b` and NO `switch`
   - loops: `for (const item of list)`, `for (let index = 0; index < 9; index += 1)`, or `while (cond)`. NO `.forEach(...)` and NO `for (... in ...)`
   - promises: `await promise` inside an `async function`. NO `.then(...)`, `.catch(...)`, or `.finally(...)`: what can fail goes in `try { ... } catch { ... }`
   - errors: `throw new Error('NotFound')`. Never throw a string
   - return: NO `else` after a block that ends in `return`
   - output: `console.log(value)`, `console.error(err)`
4. **Types:** `Array<T>`, NO `T[]`. `Record<K, V>` for an object used as a map. `T | null` for what can be missing, `field?: T` for an optional field. NO `any`, NO `value as T`, and NO `value!`.
5. **Variables:** `const`, or `let` only when it is assigned again. NO `var`. NO `++` or `--`: write `total += 1`. Each variable has its own statement: NO `let a = 1, b = 2`. An empty list needs its type: `const names: Array<string> = []`.
6. **Strings:** Single quotes, `'text'`; double quotes only around a text that has a single one. Interpolate with backticks, `${user.name}`. NO joining a text with `+`.
7. **Operators:** `===` and `!==`. Only `== null` and `!= null` compare loosely, to match undefined too.
8. **Naming:** Every variable, parameter, and function has a descriptive name in English of 3 letters or more, also in an arrow function: `(first, second) => first - second`. The fields of an object can be shorter.

## Canonical Example
```ts
interface User {
  id: number
  name: string
  email?: string
}

async function getUser(userId: number): Promise<User> {
  const user = await db.find(userId)
  if (user == null) {
    throw new Error('NotFound')
  }
  return user
}

export { User, getUser }
```
