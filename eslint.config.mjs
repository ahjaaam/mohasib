import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  {
    ignores: ["dist/**"],
  },
  ...nextVitals,
  ...nextTypescript,
  {
    files: ["src/themes/mohasib/mohasib.d.ts"],
    rules: {
      // Astryx generates this reference to the theme variant declarations.
      "@typescript-eslint/triple-slash-reference": "off",
    },
  },
  {
    files: ["next.config.js"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    rules: {
      // The existing app predates these stricter React Compiler rules. Keep
      // them visible without blocking deployments while they are paid down.
      "react-hooks/immutability": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/static-components": "warn",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": "warn",
      "react/no-unescaped-entities": "off",
    },
  },
];

export default config;
