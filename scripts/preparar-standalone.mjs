import { cp } from "node:fs/promises";

const standalone = new URL("../.next/standalone/", import.meta.url);

await Promise.all([
  cp(new URL("../.next/static/", import.meta.url), new URL(".next/static/", standalone), { recursive: true }),
  cp(new URL("../public/", import.meta.url), new URL("public/", standalone), { recursive: true }),
]);
