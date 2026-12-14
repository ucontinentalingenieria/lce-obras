/* Permite probar la lógica en TypeScript directamente con Node (>= 22.18). */
import { register } from "node:module";
register("./resolver.mjs", import.meta.url);
