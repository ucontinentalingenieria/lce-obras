"use client";

/*
 * QR de verificación (v3) — genera el código QR del código/hash de un reporte
 * firmado (qrcode → dataURL). Verificación de integridad offline-first.
 */
import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function QRVerificacion({
  texto,
  tamano = 96,
  className = "",
}: {
  texto: string;
  tamano?: number;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    QRCode.toDataURL(texto, {
      width: tamano * 2,
      margin: 1,
      color: { dark: "#020520", light: "#ffffff" },
      errorCorrectionLevel: "M",
    })
      .then((u) => {
        if (vivo) setUrl(u);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [texto, tamano]);

  if (!url) return <div style={{ width: tamano, height: tamano }} className={`rounded-md bg-secondary animate-pulse ${className}`} aria-hidden="true" />;
  return <img src={url} width={tamano} height={tamano} alt={`Código QR de verificación: ${texto}`} className={`rounded-md border border-border bg-white ${className}`} />;
}
