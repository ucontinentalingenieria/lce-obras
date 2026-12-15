import { Confirmaciones } from "@/components/app/Confirmacion";
import AppRoot from "@/components/app/AppRoot";

/*
 * PWA offline-first de seguimiento de obras (LCE Ingeniería y Construcción).
 * Aplicación de una sola página con enrutado por hash dentro de la ruta /.
 */
export default function Page() {
  return <Confirmaciones><AppRoot /></Confirmaciones>;
}
