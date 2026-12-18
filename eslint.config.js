import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import xo from "eslint-config-xo";

export default defineConfig(
  {
    ignores: ["package-lock.json"],
  },
  xo({
    prettier: "compat",
  }),
  prettier,
  {
    files: ["**/*.{,[cm]}[jt]s"],
    languageOptions: {
      ecmaVersion: "latest",
    },
    rules: {
      "@typescript-eslint/naming-convention": "off",
      "arrow-body-style": "error",
      "capitalized-comments": "off",
      curly: ["error", "multi-line", "consistent"],
      "jsdoc/require-asterisk-prefix": ["error", "always"],
      "max-params": ["error", 5],
      "no-await-in-loop": "off",
      "no-useless-constructor": "error",
      "node-test/prefer-equality-assertion": "off", // https://github.com/sindresorhus/eslint-node-test/issues/41
      "node-test/require-assertion": "off",
      "prefer-arrow-callback": "error",
      "prefer-destructuring": ["error", { array: true, object: false }],
      "prefer-const": "error",
      "prefer-template": "error",
      strict: "error",
      "unicorn/name-replacements": [
        "error",
        { replacements: { args: false, repo: false } },
      ],
      "unicorn/no-asterisk-prefix-in-documentation-comments": "off",
      "unicorn/no-break-in-nested-loop": "off",
      "unicorn/no-null": "off",
      "unicorn/no-process-exit": "off",
    },
  },
  {
    files: ["**/*.{,[cm]}ts"],
    rules: {
      "@typescript-eslint/no-unsafe-type-assertion": "error",
    },
  },
  {
    files: ["**/*.md"],
    rules: {
      "unicorn/filename-case": "off",
    },
  },
);
