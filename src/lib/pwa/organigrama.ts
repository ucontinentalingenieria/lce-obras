/*
 * Organigrama de ejemplo LCE Ingeniería y Construcción S.A.C. — 2026.
 * Datos de ejemplo: nombres y teléfonos ficticios.
 * Se mantiene como dato estático: el prototipo no tiene backend de RR.HH.
 */

export interface NodoOrg {
  cargo: string;
  personas: string[];
  telefonos?: string[];
  nota?: string;
  hijos?: NodoOrg[];
}

export const ORGANIGRAMA_LCE: NodoOrg = {
  cargo: "Gerencia General",
  personas: ["Alberto Demo"],
  telefonos: ["900 000 001"],
  hijos: [
    {
      cargo: "Gerencia de Operaciones",
      personas: ["Andrea Demo"],
      telefonos: ["900 000 002"],
      hijos: [
        {
          cargo: "Especialista en Administración y Talento Humano",
          personas: ["Flavia Demo", "Bruno Demo"],
          telefonos: ["900 000 003", "900 000 004"],
          hijos: [
            {
              cargo: "Especialista en Contabilidad",
              personas: ["Ulises Demo"],
              telefonos: ["900 000 005"],
            },
          ],
        },
        {
          cargo: "Jefatura de Oficina Técnica",
          personas: ["Valeria Demo"],
          telefonos: ["900 000 006"],
          hijos: [
            {
              cargo: "Supervisor OT",
              personas: ["Walter Demo"],
              telefonos: ["900 000 007"],
            },
            {
              cargo: "Supervisor de Calidad",
              personas: ["Camila Demo"],
              telefonos: ["900 000 008"],
            },
            {
              cargo: "Taller",
              personas: ["Ximena Demo", "Yolanda Demo"],
            },
          ],
        },
        {
          cargo: "Liderazgo de Seguridad",
          personas: ["Adrián Demo"],
          hijos: [
            {
              cargo: "Supervisión de Seguridad",
              personas: ["Diego Demo"],
              telefonos: ["900 000 009"],
            },
            {
              cargo: "Asistencia de Seguridad",
              personas: ["Beatriz Demo"],
              telefonos: ["900 000 010"],
            },
          ],
        },
        {
          cargo: "Jefatura Logística",
          personas: ["Gerardo Demo"],
          telefonos: ["900 000 011"],
          hijos: [
            {
              cargo: "Supervisión Logística",
              personas: ["César Demo"],
              telefonos: ["900 000 012"],
            },
            {
              cargo: "Asistencia Logística",
              personas: ["Daniela Demo"],
              telefonos: ["900 000 013", "900 000 012"],
            },
          ],
        },
        {
          cargo: "Jefatura de Producción",
          personas: ["Elena Demo"],
          telefonos: ["900 000 014"],
          hijos: [
            {
              cargo: "Oficial de Transporte",
              personas: ["Esteban Demo", "Fiorella Demo", "Gonzalo Demo", "Helena Demo", "Iván Demo"],
            },
            {
              cargo: "Operador de Grua",
              personas: ["Hilda Demo"],
              nota: "Rigger: Emilio Demo",
            },
            {
              cargo: "Supervisión Electromecánica",
              personas: ["Julia Demo", "Kevin Demo"],
              telefonos: ["900 000 015", "900 000 016"],
              hijos: [
                {
                  cargo: "Operadores Electromecánica",
                  personas: [
                    "Lorena Demo", "Mateo Demo", "Noelia Demo",
                    "Óscar Demo", "Fabián Demo", "Patricia Demo",
                    "Renato Demo",
                  ],
                  nota: "Auxiliar de Operaciones: Tatiana Demo",
                },
              ],
            },
            {
              cargo: "Supervisión de Telecomunicaciones",
              personas: ["Silvia Demo"],
              telefonos: ["900 000 017"],
              hijos: [
                {
                  cargo: "Operadores Telecomunicaciones",
                  personas: ["Tomás Demo", "Úrsula Demo", "Gloria Demo", "Víctor Demo"],
                },
                {
                  cargo: "Oficiales de Operaciones",
                  personas: ["Hugo Demo", "Inés Demo", "Wendy Demo"],
                },
              ],
            },
            {
              cargo: "Supervisión Civil / Montaje",
              personas: ["Javier Demo", "Karina Demo"],
              telefonos: ["900 000 018", "900 000 019"],
              hijos: [
                {
                  cargo: "Civil / Montajistas",
                  personas: ["Leonardo Demo", "Alonso Demo"],
                },
                {
                  cargo: "Oficiales de Operaciones",
                  personas: ["Brenda Demo", "Marina Demo"],
                },
              ],
            },
          ],
        },
        {
          cargo: "Jefatura de Proyectos TI",
          personas: ["Nicolás Demo"],
          telefonos: ["900 000 020"],
          hijos: [
            {
              cargo: "Asistente de Oficina Técnica",
              personas: ["Olga Demo"],
              telefonos: ["900 000 021"],
            },
          ],
        },
        {
          cargo: "Proyecto Tormentas (unidad especial)",
          personas: [],
          hijos: [
            {
              cargo: "Supervisión de Proyecto",
              personas: ["Ismael Demo"],
              telefonos: ["900 000 022"],
            },
            {
              cargo: "Supervisión HSEC",
              personas: ["Ciro Demo"],
              telefonos: ["900 000 023"],
            },
            {
              cargo: "Operarios",
              personas: ["Pablo Demo", "Rocío Demo", "Delia Demo", "Sergio Demo"],
            },
          ],
        },
      ],
    },
  ],
};

export const ORGANIGRAMA_META = {
  titulo: "ORGANIGRAMA LCE INGENIERÍA Y CONSTRUCCIÓN S.A.C.",
  fechaEmision: "2023/06/24",
  area: "PROYECTOS",
  formato: "OPE PROY-002",
  version: "1",
};
