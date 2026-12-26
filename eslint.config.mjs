import eslint from "@eslint/js";
import security from "eslint-plugin-security";
import sonarjs from "eslint-plugin-sonarjs";
import tseslint from "typescript-eslint";

/**
 * `sonarjs` holds the SonarQube rules and `security` the insecure Node patterns.
 * Every rule that is turned off or relaxed says why.
 */

/** `security` reports warnings by default; here a security finding stops the lint. */
const securityAsError = Object.fromEntries(
  Object.keys(security.configs.recommended.rules).map((rule) => [rule, "error"]),
);

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "coverage/**", ".claude/**", "eslint.config.mjs"] },
  // Text to measure, not code of the project: samples.test.ts and eval.test.ts check it and run it.
  { ignores: ["tests/samples/**", "tests/eval/solutions/**"] },
  // The compiler of another language, downloaded to measure it: it is not in the repository.
  { ignores: ["tests/eval/downloads/**"] },
  eslint.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  sonarjs.configs.recommended,
  security.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      ...securityAsError,
      // Flags every `object[variable]`, and here those are typed keys and array positions.
      "security/detect-object-injection": "off",
      // The parser and the emitter are a switch with one case per kind of node, and
      // splitting them makes them longer, not clearer. The limit stops what goes past that.
      "sonarjs/cognitive-complexity": ["error", 30],
      // A short chain of ternaries reads as a table.
      "sonarjs/no-nested-conditional": "off",
      // Emitted code and error messages with an optional part read best in one piece.
      "sonarjs/no-nested-template-literals": "off",
      // localeCompare follows the language of the machine; the order must be the same everywhere.
      "sonarjs/no-alphabetical-sort": "off",
      // With `noUncheckedIndexedAccess`, `tokens[i]!` after a bounds check is the short form.
      // A wrong one crashes the compiler; it cannot produce wrong code in silence.
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "@typescript-eslint/no-unnecessary-condition": [
        "error",
        { allowConstantLoopConditions: "only-allowed-literals" },
      ],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    // Opening the paths the user passes is what a command line compiler does.
    files: ["src/cli.ts"],
    rules: { "security/detect-non-literal-fs-filename": "off" },
  },
  {
    files: ["tests/**/*.ts"],
    rules: {
      // The tests run compiled Tokir modules, whose exports have no types.
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      // Fake services return promises without waiting for anything.
      "@typescript-eslint/require-await": "off",
      "sonarjs/void-use": "off",
      "security/detect-non-literal-fs-filename": "off",
    },
  },
);
