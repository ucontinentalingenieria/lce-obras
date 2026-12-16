"use client";

import { esCampo } from "@/lib/pwa/entorno";

import { useConfirmar } from "./Confirmacion";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Building2, GraduationCap, ChevronRight, CircleAlert, Eye, EyeOff, MapPin, UsersRound, UserRound, LockKeyhole, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { iniciarSesion } from "@/lib/pwa/auth";
import { esOriginal } from "@/lib/pwa/nube";
import * as repo from "@/lib/pwa/repository";
import { ETIQUETA_ROL, type Usuario } from "@/lib/pwa/types";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import styles from "./LoginPantalla.module.css";

const CLAVE_DEMO = "demo123";
const PERFILES_PORTADA = new Set(["sup1", "jefe1", "lider1", "gerencia", "cliente", "admin"]);

export default function LoginPantalla({ onIngresar }: { onIngresar: (u: Usuario) => void }) {
  const real = esCampo();
  const confirmar = useConfirmar();
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [mantener, setMantener] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [verClave, setVerClave] = useState(false);
  const [error, setError] = useState("");
  const enviar = useRef<HTMLButtonElement>(null);
  const [perfiles, setPerfiles] = useState(false);
  const [seleccion, setSeleccion] = useState<Usuario | null>(null);

  useEffect(() => {
    if (esCampo()) return;
    let activo = true;
    repo.getUsuarios().then((cuentas) => {
      if (!activo) return;
      setUsuarios(cuentas);
      const perfil = new URLSearchParams(window.location.search).get("perfil");
      if (!perfil || !PERFILES_PORTADA.has(perfil)) return;
      const cuenta = cuentas.find((u) => u.usuario === perfil && u.activo);
      if (cuenta) usarCredenciales(cuenta);
      else setError("Este perfil no está disponible en el equipo. Elige otro en Acceso de demostración.");
    }).catch(() => setError("No se pudieron cargar las cuentas de demostración."));
    return () => { activo = false; };
  }, []);

  async function entrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (cargando) return;
    if (!usuario.trim() || !clave) {
      setError("Ingresa tu usuario y contraseña.");
      return;
    }
    setError("");
    setCargando(true);
    try {
      const res = await iniciarSesion(usuario, clave, usuarios, mantener);
      if (!res.ok || !res.usuario) {
        setError(res.error ?? "No se pudo iniciar sesión.");
        return;
      }
      await repo.registrarBitacora(res.usuario, "sesion", res.usuario.id, "login", `Inicio de sesión de ${res.usuario.nombre}`);
      toast.success(`Bienvenido, ${res.usuario.nombre}`);
      await onIngresar(res.usuario);
    } catch {
      setError("No se pudo iniciar sesión. Inténtalo de nuevo.");
    } finally {
      setCargando(false);
    }
  }

  function usarCredenciales(cuenta: Usuario) {
    setUsuario(cuenta.usuario);
    setClave(CLAVE_DEMO);
    setError("");
    setSeleccion(cuenta);
    setPerfiles(false);
  }

  async function restablecerDemo() {
    if (!await confirmar({ titulo: "Restablecer este equipo", mensaje: "Se perderán los borradores, archivos y envíos pendientes de este navegador. Los datos de Supabase volverán a descargarse al iniciar sesión.", accion: "Restablecer", destructiva: true })) return;
    setCargando(true);
    try {
      await repo.reiniciarDatosDemo();
      toast.success("Datos de demostración restablecidos");
      window.location.reload();
    } catch {
      setCargando(false);
      toast.error("No se pudo restablecer. Vuelve a intentarlo.");
    }
  }

  return (
    <div className={styles.login}>
      <aside className={styles.story} aria-label="LCE Ingeniería y Construcción">
        <div className={styles.storyInner}>
          <img src="/assets/logo-lce-blanco.png" alt="LCE Ingeniería y Construcción" className={styles.logo} />
          <div className={styles.storyCopy}>
            <p className={styles.storyTitle}>Seguimiento<br />de obras</p>
            <p className={styles.storyDescription}>Registra el trabajo en campo, revisa los reportes y compara el avance con el cronograma.</p>
          </div>
          <p className={styles.location}><MapPin aria-hidden="true" /> Chuquibambilla, Apurímac</p>
        </div>
      </aside>

      <main className={styles.main}>
        <div className={styles.workspace}>
          <header className={styles.heading}>
            <p className={styles.product}>LCE Obras</p>
            <h1>Inicia sesión</h1>
            <nav aria-label="Entorno de trabajo" className={styles.entornos}>
              <a href="/" aria-current={!real ? "page" : undefined}><GraduationCap aria-hidden />Demostración</a>
              <a href="/?entorno=real" aria-current={real ? "page" : undefined}><Building2 aria-hidden />Datos reales</a>
            </nav>
            <p className={styles.hint}>{real
              ? "Acceso restringido. Ingresa con tu correo autorizado para consultar las obras de tu equipo."
              : "Elige un perfil o ingresa con tu usuario. Esta demo es compartida. Usa solo datos y fotos de prueba."}</p>
          </header>

          <form onSubmit={entrar} className={styles.form} aria-busy={cargando}>
            <div className={styles.field}>
              <Label htmlFor="login-usuario">{real ? "Correo electrónico" : "Usuario"}</Label>
              <div className={styles.control}>
                <UserRound aria-hidden />
                <Input
                id="login-usuario"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={usuario}
                onChange={(e) => { setSeleccion(null); setUsuario(e.target.value); setError(""); }}
                type={real ? "email" : "text"}
                placeholder={real ? "nombre@empresa.com" : "Tu usuario"}
                disabled={cargando}
                />
              </div>
            </div>

            <div className={styles.field}>
              <Label htmlFor="login-clave">Contraseña</Label>
              <div className={styles.control}>
                <LockKeyhole aria-hidden />
                <Input
                  id="login-clave"
                  type={verClave ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Tu contraseña"
                  value={clave}
                  onChange={(e) => { setClave(e.target.value); setError(""); }}
                  disabled={cargando}
                />
                <button
                  type="button"
                  className={styles.reveal}
                  onClick={() => setVerClave((valor) => !valor)}
                  aria-label={verClave ? "Ocultar contraseña" : "Mostrar contraseña"}
                  disabled={cargando}
                >
                  {verClave ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </button>
              </div>
            </div>

            <div className={styles.remember}>
              <Checkbox
                id="login-mantener"
                checked={mantener}
                onCheckedChange={(valor) => setMantener(valor === true)}
                aria-describedby="login-mantener-ayuda"
                disabled={cargando}
              />
              <div>
                <Label htmlFor="login-mantener">Mantener sesión iniciada</Label>
                <p id="login-mantener-ayuda">
                  {mantener ? "La sesión se mantiene hasta 30 días." : "Déjalo desmarcado en equipos compartidos."}
                </p>
              </div>
            </div>

            {error && <p className={styles.error} role="alert"><CircleAlert aria-hidden="true" /> {error}</p>}

            <Button ref={enviar} type="submit" className={styles.submit} disabled={cargando}>
              {cargando ? "Verificando…" : "Iniciar sesión"}
              {!cargando && <ArrowRight aria-hidden="true" />}
            </Button>
          </form>

          {!real && <div className={styles.demo}>
            <button type="button" onClick={() => setPerfiles(true)} className={styles.summary} disabled={cargando}>
              <UsersRound aria-hidden />
              <span>Acceso de demostración
                <small>{seleccion ? ETIQUETA_ROL[seleccion.rol] + " · " + seleccion.usuario : "Selecciona un perfil para probar el sistema"}</small>
              </span>
              <ChevronRight aria-hidden />
            </button>
            <Dialog open={perfiles} onOpenChange={setPerfiles}>
              <DialogContent className="sm:max-w-xl" onCloseAutoFocus={(e) => {
                if (seleccion) {
                  e.preventDefault();
                  enviar.current?.focus();
                }
              }}>
                <DialogHeader>
                  <DialogTitle>Acceso de demostración</DialogTitle>
                  <DialogDescription>Elige un perfil para completar las credenciales. Luego pulsa «Iniciar sesión».</DialogDescription>
                </DialogHeader>
                <ul className={styles.accounts}>
                  {usuarios.filter((cuenta) => cuenta.activo && esOriginal(cuenta)).map((cuenta) => (
                    <li key={cuenta.id}>
                      <button type="button" onClick={() => usarCredenciales(cuenta)}
                        aria-label={ETIQUETA_ROL[cuenta.rol] + " " + cuenta.usuario}
                        aria-pressed={seleccion?.id === cuenta.id}>
                        <span>{ETIQUETA_ROL[cuenta.rol]}</span>
                        <small>{cuenta.usuario}{cuenta.frente ? " · " + (cuenta.frente === "civil" ? "Civil y montaje" : "Electromecánico") : ""}</small>
                      </button>
                    </li>
                  ))}
                </ul>
                {!usuarios.some((u) => u.activo) && <p role="status">No hay cuentas activas disponibles.</p>}
              </DialogContent>
            </Dialog>
            <button type="button" onClick={restablecerDemo} disabled={cargando} className={styles.reset}>
              <RotateCcw aria-hidden /> Restablecer datos de este equipo
            </button>
          </div>}
        </div>
      </main>
    </div>
  );
}
