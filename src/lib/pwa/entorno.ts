/** Se cambia de entorno con una navegación completa. Todas las vistas leen el mismo origen. */
export const esCampo = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("entorno") === "real";
export function nombreBase() {
  if (!esCampo()) return "lce-obras";
  return "lce-obras-campo-" + (sessionStorage.getItem("lce-perfil-campo") || localStorage.getItem("lce-perfil-campo") || "acceso");
}
export function seleccionarCuenta(id:string, persistente:boolean) {
  sessionStorage.setItem("lce-perfil-campo",id);
  if (persistente) localStorage.setItem("lce-perfil-campo",id);
  else localStorage.removeItem("lce-perfil-campo");
}
