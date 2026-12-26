# Tokir (`.tkr`) — Language Specification v0.0.1

Tokir is an ultra-compact, AI-first programming language that transpiles 1:1 to strict, readable TypeScript.

## 1. Lexical Structure & Indentation
- **File extension:** `.tkr`
- **Encoding:** UTF-8
- **Block indentation:** Strictly **2 spaces** per indentation level. Tabs (`\t`) and odd indentation widths produce a compile-time `TokirError`.
- **No ceremonial punctuation:** No `{ }` around code blocks, no trailing `;`, and no `,` required between parameters, imports, array items, or object fields.
- **Line comments:** `// comment text`
- **Numbers:** Plain decimal digits: `1000`, `0.5`. Since a space separates items, a number that runs into letters (`2n`, `1e3`, `0x10`, `1_000`) would be read as two, so it is a compile-time error that says what to write.
- **Names:** A word that JavaScript reserves (`class`, `default`, `return`) cannot name a variable, function, parameter, import, or struct, and neither can a name already taken in the same place. Fields can use reserved words (`{ class: "a" }`), but not repeat a name. A struct cannot take the name of a built-in type, such as `s` or `string`. The generated code relies on `Error` and `console` as values and on `Promise` and `Record` as types, so those cannot be redefined either.

## 2. Type System

| Tokir | TypeScript Output | Description |
| :--- | :--- | :--- |
| `s` | `string` | String primitive |
| `n` | `number` | Number primitive |
| `b` | `boolean` | Boolean primitive |
| `v` | `void` | Void return type |
| `a` | `any` | Dynamic / escape hatch |
| `T?` | `T \| null` (plus `?` on struct fields & trailing params) | Nullable / optional type |
| `[T]` | `T[]` | Array of `T` |
| `{K:V}` | `Record<K, V>` | Key-value record |
| `T1 \| T2` | `T1 \| T2` | Union type |
| `Name<T>` | `Name<T>` | Named / generic type |

## 3. Declarations & Modules

### 3.1 Imports (`<-`)
```tokir
<- express "express"
<- { db logger } "./infra"
<- React { useState useEffect } "react"
```
Transpiles to:
```ts
import express from "express";
import { db, logger } from "./infra";
import React, { useState, useEffect } from "react";
```

`<-` is an import only at the start of a top-level line. Anywhere else it is `<` followed by `-`, so `<-1` returns `-1`.

### 3.2 Exports (`+`)
Prefix `#`, `@`, or top-level variable declarations with `+`:
```tokir
+MAX_ITEMS = 100

+#User
  id:n
  name:s

+@greet(u:User):s => "Hello ${u.name}"
```

### 3.3 Structs / Interfaces (`#`)
```tokir
#User
  id:n
  name:s
  email:s?
```
Transpiles to:
```ts
interface User {
  id: number;
  name: string;
  email?: string | null;
}
```

### 3.4 Functions (`@`) & Implicit Async (`~`)
- Syntax: `@name(param1:type1 param2:type2):returnType` (omitting `:returnType` defaults to `:v`).
- Expression shorthand: `@add(a:n b:n):n => a + b`
- **Automatic `async` / `Promise<T>` inference:** Any function whose body uses `~` (`await`) is automatically emitted as `async function` and wraps its return type in `Promise<T>`.

## 4. Variables & Automatic Mutability
Tokir eliminates `const` and `let` keywords through lexical scope analysis:
- Assigned once in scope $\rightarrow$ `const`
- Reassigned (`=`, `+=`, `-=`, `*=`, `/=`) anywhere in its scope $\rightarrow$ `let` on first declaration, bare reassignment thereafter
- Optional type annotation, on the first assignment only: `items:[s] = []`
- A variable first assigned in every branch of a conditional can be used after it; Tokir declares it before the conditional:
```tokir
? vip => rate = 0.2
: => rate = 0.1
<rate
```
- Reading a variable that may not have a value (assigned only in some branches, inside a loop, or further down) is a compile-time error. Assign it before the block.
- Inside a function, a name that is also a top-level variable works as follows:
  - `total += 1` updates the top-level variable
  - `total:n = 0` creates a local variable
  - `total = 0` is a compile-time error, because it could mean either one

## 5. Statements & Control Flow

### 5.1 Return (`<`), Throw (`^`), Output (`>` / `>!`)
- `<expr` $\rightarrow$ `return expr;` (bare `<` $\rightarrow$ `return;`)
- `^"Message"` $\rightarrow$ `throw new Error("Message");` (`^errObj` $\rightarrow$ `throw errObj;`). Text joined with `+`, as in `^"Missing " + id`, is a message too.
- `>expr` $\rightarrow$ `console.log(expr);`
- `>!expr` $\rightarrow$ `console.error(expr);`

### 5.2 Inline Error Guard (`!`)
Follow an assignment or expression statement with `! ^...` or `! <...`:
```tokir
u = ~db.find(id) ! ^"NotFound"
cached = cache.get(id) ! <null
~auth.verify(token) ! ^"Unauthorized"
```
The guard fires when evaluating the expression throws, or when its result means failure:
- **On an assignment**, `null` and `undefined` mean failure. `0`, `""`, and `false` are valid values. If the variable already exists, it keeps its old value when the guard fires.
- **On a bare call**, `false` and `null` mean failure. `undefined` is accepted, because functions that return nothing produce it. To check that a lookup found something, assign its result.

When the expression throws, the guard action decides what happens to the caught error:
- `^"Message"` and `^new CustomError(...)` carry it as `cause`, so a lost connection reported as `"NotFound"` can still be diagnosed. `cause` needs `lib` ES2022 or later in TypeScript.
- `^existingError` throws that error unchanged, and `<value` returns the fallback; both discard the caught error.

A rejected promise is caught only if it is awaited with `~`.

### 5.3 Conditionals (`?`, `:?`, `:`)
Inline (`=>`) or 2-space indented blocks:
```tokir
? age < 18 => ^"Minor"

? score >= 90
  <"A"
:? score >= 80
  <"B"
:
  <"C"
```

For a one-line guard, the `?` is optional:
```tokir
!active => ^"Inactive"
i == 3 => continue
```
A conditional with `:?` or `:` branches, or with an indented block, needs the `?`.

### 5.4 Loops (`*`)
- **For-of:** `* item : list` $\rightarrow$ `for (const item of list)`
- **For-of with index:** `* item idx : list` $\rightarrow$ `for (const [idx, item] of list.entries())`
- **Range:** `* i : 0..10` $\rightarrow$ `for (let i = 0; i < 10; i++)`
- **While:** `* queue.length > 0` $\rightarrow$ `while (queue.length > 0)`
- Supports inline body via `=>` (e.g. `* u : users => >u.name`).

## 6. Expressions & Strings
- **JavaScript keywords:** `typeof(x)`, `delete(o.key)`, and `void(x)` are written as calls and take one value; `typeof(x).length` is the length of the type's name. `new X(...)`, `import("./x")`, and `import.meta` work as in JavaScript. Any other keyword (`return`, `const`, `instanceof`) is a compile-time error that says how to write it in Tokir.
- **Equality:** `==` and `!=` compile to strict TypeScript `===` and `!==`. Comparisons with `null` match both `null` and `undefined`, so they also cover a missing `T?` field.
- **Comparisons cannot be chained:** write `0 < x && x < 10`, not `0 < x < 10`.
- **String interpolation:** Double-quoted strings `"..."` stay plain strings when no `$` interpolation is present, and compile to template literals `` `...` `` when `$ident` or `${expr}` appears. Escape literal `$` with `\$`. `$name` takes only the name: `"$user.name"` and `"$items[0]"` are compile-time errors; write `"${user.name}"`, or `"${file}.txt"` for literal text. Escapes are `\n`, `\t`, `\r`, `\"`, `\\`, and `\$`; write other characters directly.
- **Calls, Arrays & Objects:** Space-separated by default (`add(1 2)`, `[1 2 3]`, `{ id: 1 name }`), with optional `,`. Between items, `a -b` is a compile-time error: write `a - b` to subtract, or `a, -b` to pass a negative value. Postfix calls `fn(...)` and indexing `arr[i]` attach directly without preceding whitespace.
- **Spread:** `...value` copies the items of a list into another list or into the arguments of a call (`[...items 1]`, `Math.max(...items)`), and the fields of an object into another object (`{ ...user name: "Ada" }`), as in JavaScript. It covers the whole expression after it: `[...a ?? [] 1]` is `[...(a ?? []), 1]`. It goes nowhere else: a function cannot declare `...items` as a parameter and takes a list instead. After another item it needs a space or a comma, because `[1...n]` looks like a range.
