/**
 * Elevación esquemática del sistema que se ejecuta en EXP-2026-001: nave
 * metálica sobre zapatas, captores, bajante, pozos y malla a tierra. Las
 * cantidades y secciones salen de las partidas de la línea base. Es un
 * dibujo ilustrativo, sin escala.
 */
export function DibujoObra({ className = "" }: { className?: string }) {
  const columnas = [60, 150, 240, 330, 420];
  const captores = [60, 132, 204, 276, 348, 420];
  const pozos = [72, 140, 208, 276, 344, 412];
  const techo = (x: number) => 132 - 38 * (1 - Math.abs(x - 240) / 180);

  return (
    <svg
      viewBox="0 0 480 320"
      className={className}
      role="img"
      aria-label="Esquema del sistema de protección atmosférica: seis captores sobre la cobertura, bajante y seis pozos a tierra unidos por una malla"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
    >
      {/* cobertura y estructura metálica */}
      <path d="M48 134 L240 92 L432 134" strokeWidth="3" />
      <path d="M60 134 H420" />
      {columnas.map((x) => (
        <g key={x}>
          <path d={`M${x} ${techo(x) + 2} V236`} strokeWidth="2.4" />
          <path d={`M${x - 13} 236 H${x + 13} V248 H${x - 13} Z`} />
        </g>
      ))}
      {columnas.slice(0, -1).map((x) => (
        <path key={x} d={`M${x} 134 L${x + 45} ${techo(x + 45) + 2} L${x + 90} 134`} opacity="0.55" />
      ))}

      {/* terreno */}
      <path d="M16 236 H464" />
      {Array.from({ length: 30 }, (_, i) => (
        <path key={i} d={`M${20 + i * 15} 236 l-7 8`} opacity="0.4" />
      ))}

      {/* captores, bajante, pozos y malla: el conductor va en color de señal */}
      <g stroke="#f2b705">
        {captores.map((x) => (
          <g key={x}>
            <path d={`M${x} ${techo(x)} v-30`} strokeWidth="2" />
            <circle cx={x} cy={techo(x) - 33} r="3" />
          </g>
        ))}
        <path d="M420 132 H444 V276" strokeWidth="2.2" />
        <path d="M72 276 H444" strokeWidth="2.2" />
        {pozos.map((x) => (
          <g key={x}>
            <path d={`M${x} 236 V276`} strokeDasharray="4 3" />
            <circle cx={x} cy="276" r="4" fill="#14202e" />
          </g>
        ))}
      </g>

      {/* rótulos */}
      <g stroke="none" fill="currentColor" style={{ fontFamily: "var(--titulo)", fontSize: 13 }}>
        <text x="16" y="34">6 captores Thompson ½″ × 24″</text>
        <text x="464" y="34" textAnchor="end">Sin escala</text>
        <text x="464" y="212" textAnchor="end">Bajante Cu 70 mm²</text>
        <text x="72" y="300">6 pozos a tierra · malla 4/0 AWG</text>
      </g>
      <g opacity="0.5">
        <path d="M16 40 H196 L204 58" />
        <path d="M444 216 V222" />
      </g>
    </svg>
  );
}
