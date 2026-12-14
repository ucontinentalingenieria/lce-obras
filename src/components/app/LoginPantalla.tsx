"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ChevronDown, CircleAlert, Eye, EyeOff, MapPin, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { iniciarSesion } from "@/lib/pwa/auth";
import * as repo from "@/lib/pwa/repository";
import { ETIQUETA_ROL, type Usuario } from "@/lib/pwa/types";
import { DibujoObra } from "./DibujoObra";
import styles from "./LoginPantalla.module.css";

const CLAVE_DEMO = "demo123";

export default function LoginPantalla({ onIngresar }: { onIngresar: (u: Usuario) => void }) {
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [mantener, setMantener] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [verClave, setVerClave] = useState(false);
  const [error, setError] = useState("");
  const enviar = useRef<HTMLButtonElement>(null);
  const perfiles = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    repo.getUsuarios().then(setUsuarios).catch(() => setError("No se pudieron cargar las cuentas de demostración."));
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
      onIngresar(res.usuario);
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
    if (perfiles.current) perfiles.current.open = false;
    enviar.current?.focus();
  }

  async function restablecerDemo() {
    if (!window.confirm("Esto borrará los datos locales del prototipo y recargará la semilla de demostración. ¿Continuar?")) return;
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
            <p className={styles.storyTitle}>Del trabajo en campo al control de obra</p>
            <p className={styles.storyDescription}>Registra el avance del turno y sus evidencias, incluso cuando no hay señal.</p>
          </div>
          <figure className={styles.hero}>
            <div className={styles.visual} aria-hidden="true">
              <DibujoObra className={styles.drawing} />
            </div>
            <figcaption>Ilustración de obra electromecánica</figcaption>
          </figure>
          <p className={styles.location}><MapPin aria-hidden="true" /> Sede en Chuquibambilla, Apurímac</p>
        </div>
      </aside>

      <main className={styles.main}>
        <div className={styles.workspace}>
          <header className={styles.heading}>
            <p className={styles.product}>LCE Obras</p>
            <h1>Inicia sesión</h1>
          </header>

          <form onSubmit={entrar} className={styles.form} aria-busy={cargando}>
            <div className={styles.field}>
              <Label htmlFor="login-usuario">Usuario</Label>
              <Input
                id="login-usuario"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={usuario}
                onChange={(e) => { setUsuario(e.target.value); setError(""); }}
                placeholder="Ej. jefe1"
                disabled={cargando}
              />
            </div>

            <div className={styles.field}>
              <Label htmlFor="login-clave">Contraseña</Label>
              <div className={styles.password}>
                <Input
                  id="login-clave"
                  type={verClave ? "text" : "password"}
                  autoComplete="current-password"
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

          <div className={styles.demo}>
            <details ref={perfiles} className={styles.profiles}>
              <summary className={styles.summary}>
                <span className={styles.demoIcon}><UsersRound aria-hidden="true" /></span>
                <span>Acceso de demostración</span>
                <ChevronDown className={styles.chevron} aria-hidden="true" />
              </summary>
              <div className={styles.demoBody}>
                <p>Elige una cuenta de prueba para completar el formulario.</p>
                <ul className={styles.accounts}>
                  {usuarios.filter((cuenta) => cuenta.activo).map((cuenta) => (
                    <li key={cuenta.id}>
                      <button type="button" onClick={() => usarCredenciales(cuenta)} disabled={cargando}>
                        <span>{ETIQUETA_ROL[cuenta.rol]}</span>
                        <code>{cuenta.usuario}</code>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
            <button type="button" onClick={restablecerDemo} disabled={cargando} className={styles.reset}>
              Restablecer datos de demostración
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
