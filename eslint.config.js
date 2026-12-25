import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

const CONFIG_FILES = ["vitest.config.ts", "frontend/vite.config.ts"];

const TS_SOURCE_FILES = [
  "packages/*/src/**/*.ts",
  "server/src/**/*.ts",
  "patterns/*/src/**/*.ts",
  "frontend/src/**/*.{ts,tsx}",
  ...CONFIG_FILES,
];

const NODE_SOURCE_FILES = [
  "packages/*/src/**/*.ts",
  "server/src/**/*.ts",
  "patterns/*/src/**/*.ts",
  ...CONFIG_FILES,
];

const FRONTEND_SOURCE_FILES = ["frontend/src/**/*.{ts,tsx}"];

export default tseslint.config(
  {
    ignores: ["**/dist/**", "**/node_modules/**", "coverage/**"],
  },
  {
    files: TS_SOURCE_FILES,
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
    },
  },
  {
    files: NODE_SOURCE_FILES,
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: FRONTEND_SOURCE_FILES,
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
);
