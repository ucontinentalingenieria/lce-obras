"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CircleHelp, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Pregunta {
  titulo: string;
  mensaje: string;
  accion: string;
  destructiva?: boolean;
}

const Contexto = createContext<((datos: Pregunta) => Promise<boolean>) | null>(null);

export function useConfirmar() {
  const confirmar = useContext(Contexto);
  if (!confirmar) throw new Error("Falta el proveedor de confirmación");
  return confirmar;
}

export function Confirmaciones({ children }: { children: ReactNode }) {
  const [pregunta, setPregunta] = useState<Pregunta>();
  const resolver = useRef<((aceptar: boolean) => void) | null>(null);
  const cancelar = useRef<HTMLButtonElement>(null);
  const abrir = useCallback((datos: Pregunta) => new Promise<boolean>((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setPregunta(datos);
  }), []);

  const cerrar = useCallback((aceptar: boolean) => {
    resolver.current?.(aceptar);
    resolver.current = null;
    setPregunta(undefined);
  }, []);

  useEffect(() => {
    const salir = () => cerrar(false);
    window.addEventListener("hashchange", salir);
    return () => {
      window.removeEventListener("hashchange", salir);
      resolver.current?.(false);
    };
  }, [cerrar]);

  const Icono = pregunta?.destructiva ? TriangleAlert : CircleHelp;
  return (
    <Contexto.Provider value={abrir}>
      {children}
      <Dialog open={Boolean(pregunta)} onOpenChange={(visible) => { if (!visible) cerrar(false); }}>
        <DialogContent className="sm:max-w-md" onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelar.current?.focus();
        }}>
          <Icono aria-hidden className={pregunta?.destructiva ? "text-destructive" : "text-primary"} />
          <DialogHeader>
            <DialogTitle>{pregunta?.titulo}</DialogTitle>
            <DialogDescription>{pregunta?.mensaje}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button ref={cancelar} variant="outline" onClick={() => cerrar(false)}>Cancelar</Button>
            <Button variant={pregunta?.destructiva ? "destructive" : "default"} onClick={() => cerrar(true)}>
              {pregunta?.accion}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Contexto.Provider>
  );
}
