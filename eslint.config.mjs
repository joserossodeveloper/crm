import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  {
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.name=/^use(Layout)?Effect$/] > ArrowFunctionExpression:not([body.type='BlockStatement']):not([body.type='ArrowFunctionExpression'])",
          message: "Usa llaves: lo que devuelve un efecto debe ser una función de limpieza.",
        },
      ],
      "@typescript-eslint/no-unused-vars": ["warn", { varsIgnorePattern: "^_", argsIgnorePattern: "^_" }],
      // Al entrar o salir se recarga la página completa para no dejar datos de otra sesión en memoria.
      "@next/next/no-location-assign-relative-destination": "off",
    },
  },
  { ignores: [".next/**", "drizzle/**", ".data/**", "next-env.d.ts"] },
];

export default config;
