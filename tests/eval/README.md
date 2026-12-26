# What it costs to have a model write Tokir

Tokir is made for models to write, so the length of a file is only half of the answer. The other half is
what a model spends to write it. This folder measures both, against the same tasks in TypeScript.

**The code is shorter, and writing it costs more.** In six short tasks, the code in Tokir took 21 % fewer
tokens than in TypeScript. Counting everything the models wrote, thinking included, Tokir took 2.97 times as
many. [Aver](https://averlang.dev), another language made for models, took 3.78 times as many.

Everything here is from December 25, 2026, with Claude Haiku 5.5, Sonnet 5.6, and Opus 5.6.

## Look at the results

They are in [`results/`](results), one line per program, with every answer. Node.js 22.18 or later is needed.

```bash
pnpm install
pnpm eval aver rules 3
```

It asks no model anything. It compiles and runs the 216 programs again, which takes about a minute, and prints
the comparison and everything that went wrong. Aver's compiler is not ours, so it is not in the repository:
without it, its programs keep the grades they were saved with.

`pnpm eval low` and `pnpm eval long` show the other two measurements.

## Repeat it

```bash
pnpm eval run mine aver rules 3
```

- **It spends the Claude plan of whoever runs it**, through Claude Code, which has to be signed in with a
  subscription. API keys are taken out of the environment, so they are never charged. If your plan has paid
  extra usage turned on, going over its limit is charged, and this cannot tell.
- At API prices, the 216 programs of the main comparison add up to $2.13. It stops at $5.
- `mine` saves the results in `my-results/`, which git does not see. Without it, the command works on the
  published ones, where nothing is missing. If it stops, the same command goes on from there.
- Aver needs three files in `downloads/aver/`. The command says which ones and where they are. If the page has
  changed them, it also says that this is not the Aver that was measured.
- The options are explained in [`run.ts`](run.ts).

## What is measured

Each model gets a task in English and has to answer with a whole program. A program is right if it compiles,
passes strict `tsc`, and does what the task says in cases that the model does not see. If it fails, the model
gets the error and can correct it, up to two times.

- **Tokir** is asked for with [the rules](../../docs/LLM_RULES.md) as they are: 800 tokens.
- **TypeScript** is asked for with one line, because every model knows it.
- **TypeScript with rules** gets [a style guide](typescript-rules.md) as long as Tokir's rules, and a linter
  checks it. It tells apart what a new language costs from what it costs to have rules to obey. None of the 60
  answers in TypeScript with medium effort follows it by chance.
- **Aver** gets the rules its page has for models, 13,446 tokens, and the exact types of each function, because
  it tells an integer from a decimal and the text of the task does not.

The tasks are in [`tasks.ts`](tasks.ts) and [`long-tasks.ts`](long-tasks.ts), with a solution to each one in
[`solutions/`](solutions). The programs run in a process without files, network, or environment.

### What the model reads besides that

Claude Code adds its own text to every request, the same in every language: one sentence that says it is a Claude
agent, and a note with the folder (an empty one), the operating system, the shell, the date, the name of the
model, and two pieces of advice about downloaded files. We saw it by pointing Claude Code to a local server with a
made-up key; with a subscription it may add something more. With TypeScript, what is not ours is more than half of
what the model reads: 824 tokens per request, and ours are about 190, as `o200k_base` counts them.

The programs of December 25, 2026 were asked for with Claude Code 2.1.352, on macOS. Each program that is asked
for from now on saves its date and its version.

## The main comparison

Six short tasks, three models, three times each, with medium effort: 216 programs.

|  | Tokir | Aver | TypeScript with rules | TypeScript |
| --- | --- | --- | --- | --- |
| Right at the first attempt | 53 of 54 | 49 of 54 | 54 of 54 | 54 of 54 |
| Right in the end | 54 of 54 | 54 of 54 | 54 of 54 | 54 of 54 |
| Tokens of code, first attempt | 11,120 | 29,280 | 15,394 | 14,032 |
| Tokens of thinking, first attempt | 51,952 | 43,412 | 22,110 | 7,580 |
| Tokens of corrections | 1,122 | 9,099 | 0 | 0 |
| **All that the model writes** | **64,194** | **81,791** | **37,504** | **21,612** |
| **Against TypeScript** | **2.97 times** | **3.78 times** | **1.74 times** |  |

Drawing the six tasks again 10,000 times, 95 % of the results are from 2.5 to 3.7 for Tokir, 2.6 to 5.5 for Aver,
and 1.5 to 2.1 for TypeScript with rules. With so few tasks, that margin is optimistic.

By model, against TypeScript:

| | Tokir | Aver | TypeScript with rules |
|---|---|---|---|
| Haiku 5.5 | 3.21 | 4.33 | 2.04 |
| Sonnet 5.6 | 2.94 | 3.24 | 1.50 |
| Opus 5.6 | 2.39 | 2.99 | 1.22 |

- **Both new languages cost more**, in the three rounds and with the three models. Which of the two makes the
  models think more is not known: it was Tokir in two rounds and Aver in the other one.
- **Having rules to obey explains 37 % of what Tokir costs on top of TypeScript**, and from 35 % to 41 % depending
  on the round. Before measuring we wrote that up to 1.65 times the rules would not explain it, and that from
  2.3 times they would explain almost all of it. It ended up in between, so both things count.
- **A page of that size does not explain the rest.** Against TypeScript with rules, Tokir still takes 1.71 times
  as many tokens. That it is because the language is new is the most likely reason, and it is not proven:
  learning a syntax can be harder than following a style.
- **A style guide is paid for too.** With these tasks, the models wrote 74 % more to obey one.
- **When a model does not think, Tokir does save.** It happened with Opus in two of the six tasks.
- We publish the total and not the thinking alone. With TypeScript the models hardly think, and dividing by
  something that small gives a number that changes a lot from one round to the next.

## Less effort

Eight short tasks, once. First with medium effort, and then with low.

|  | Tokir | TypeScript |
| --- | --- | --- |
| Right at the first attempt | 24 of 24 | 24 of 24 |
| Right in the end | 24 of 24 | 24 of 24 |
| Tokens of code, first attempt | 4,645 | 6,092 |
| Tokens of thinking, first attempt | 21,327 | 3,993 |
| Tokens of corrections | 0 | 0 |
| **All that the model writes** | **25,972** | **10,085** |
| **Against TypeScript** | **2.58 times** |  |

|  | Tokir | TypeScript |
| --- | --- | --- |
| Right at the first attempt | 18 of 24 | 24 of 24 |
| Right in the end | 24 of 24 | 24 of 24 |
| Tokens of code, first attempt | 4,647 | 6,163 |
| Tokens of thinking, first attempt | 14,817 | 2,129 |
| Tokens of corrections | 5,619 | 0 |
| **All that the model writes** | **25,083** | **8,292** |
| **Against TypeScript** | **3.02 times** |  |

With less effort the models think less and fail more, so it does not help. No program compiled and did something
else: the compiler stopped every failure, and its message was enough to correct it.

## Longer programs

Three tasks about twelve times as long, once, with medium effort: the orders of a shop, the billing of
subscriptions, and a spreadsheet.

|  | Tokir | TypeScript |
| --- | --- | --- |
| Right at the first attempt | 4 of 9 | 9 of 9 |
| Right in the end | 7 of 9 | 9 of 9 |
| Tokens of code, first attempt | 29,983 | 30,167 |
| Tokens of thinking, first attempt | 164,391 | 61,518 |
| Tokens of corrections | 50,359 | 0 |
| **All that the model writes** | **244,733** | **91,685** |
| **Against TypeScript** | **2.67 times** |  |

- **What a model thinks grows with the program**, so a longer one does not pay for it.
- **The code is hardly shorter**: 13 % less in the billing, 7 % less in the orders, and 10 % more in the
  spreadsheet, where Tokir cannot read an error that a guard caught.
- **Almost every failure is TypeScript that Tokir does not accept**: `typeof x` without parentheses, `x => y`,
  regular expressions between slashes, `**`, and `new Set<string>()`.

## What this does not say

- It is six short tasks, three models of one company, and one effort. The rest was measured once. It says nothing
  about other models, or about an agent that works for hours in a project.
- It is one style guide, and we chose it, against the habits of the models. Another one would give another number.
- It does not measure what Aver is for, which is code that a person can review and check. We asked for it without
  the tests that the language requires, to compare only the code.
- Tokir is ours. The tasks, the solutions, the style guide, and the grader were written with Claude Code, and the
  models that were measured are Claude too.
- Only the tokens the model writes are compared, and not the money. By the cost that Claude Code reported, which
  also counts what the model reads, Tokir cost 1.66 times as much as TypeScript, Aver 2.98 times, and TypeScript
  with rules 1.01 times.
- These are Claude's tokens. `pnpm measure` and `tokir stats` count with `o200k_base`, so their numbers do not
  compare with these.

## What changed after asking

An answer is graded again every time, so what we fixed later also counts for the ones that were saved. It changed
five programs, all of them from fail to pass:

- **Four in Tokir**, three with medium effort and one with low. The models wrote `...`, as in TypeScript, and the
  compiler did not accept it. Now it does.
- **One in TypeScript**, with medium effort. The model forgot to open its block of code, and the grader read it
  wrong.

In the file, `attempts` has the grades of now, which are the ones of these tables. When they are not the ones the
model was told, `original` has every attempt as it was. After changing a check or the compiler, `pnpm eval
regrade` writes them again.

## The files of results

| Field | What it has |
|---|---|
| `task`, `language`, `model`, `repetition` | Which program it is |
| `asked` | A fingerprint of the rules and the task. If they change, the answer is left out; the version number in the rules does not count |
| `attempts` | Each answer, its tokens, its cost at API prices, and how far it got |
| `attempts[].stage` | `crash`, `compile`, `types`, `behavior`, or `passed` |
| `attempts[].outputTokens` | All that the model wrote; `thinkingTokens` is the part it thought |
| `original` | The attempts with the grades of then, if they were others |
| `date`, `client` | When it was asked for, and with which Claude Code. The first ones do not have it |

A test checks that the tables of this page are the ones of these files.
