/*
 * Organigrama oficial LCE Ingeniería y Construcción S.A.C. — 2026.
 * Fuente: ORGANIGRAMA_EMPRESA.xlsx (hoja «Org 2026», formato OPE PROY-002 v1).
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
  personas: ["Erick William Paccara Mamani"],
  telefonos: ["984 233 619"],
  hijos: [
    {
      cargo: "Gerencia de Operaciones",
      personas: ["Carlos Antonio Marreros Davila"],
      telefonos: ["957 208 506"],
      hijos: [
        {
          cargo: "Especialista en Administración y Talento Humano",
          personas: ["Grecia Paccara", "Mamani Jihuallanca Luz Marina"],
          telefonos: ["953 742 185", "957 767 282"],
          hijos: [
            {
              cargo: "Especialista en Contabilidad",
              personas: ["Romulo Alejo Huaraca"],
              telefonos: ["979 718 100"],
            },
          ],
        },
        {
          cargo: "Jefatura de Oficina Técnica",
          personas: ["Max Gallegos Quilla"],
          telefonos: ["957 878 075"],
          hijos: [
            {
              cargo: "Supervisor OT",
              personas: ["Jesús Quispe Choquepuri"],
              telefonos: ["973 036 883"],
            },
            {
              cargo: "Supervisor de Calidad",
              personas: ["Gabriel Gonzalo Barreda Zegarra"],
              telefonos: ["953 732 644"],
            },
            {
              cargo: "Taller",
              personas: ["Romario Cansaya Fernandez", "Jose Antonio Huillca"],
            },
          ],
        },
        {
          cargo: "Liderazgo de Seguridad",
          personas: ["Ana Lopez Castro"],
          hijos: [
            {
              cargo: "Supervisión de Seguridad",
              personas: ["Jean Carlos Villafuerte Antezana"],
              telefonos: ["959 279 372"],
            },
            {
              cargo: "Asistencia de Seguridad",
              personas: ["Mary Chaparro Arce"],
              telefonos: ["981 472 908"],
            },
          ],
        },
        {
          cargo: "Jefatura Logística",
          personas: ["Huarcaya Daniel"],
          telefonos: ["934 184 520"],
          hijos: [
            {
              cargo: "Supervisión Logística",
              personas: ["Noe Suca Tunquipa"],
              telefonos: ["964 172 590"],
            },
            {
              cargo: "Asistencia Logística",
              personas: ["Raul Incapuño Ramirez"],
              telefonos: ["998 517 629", "964 172 590"],
            },
          ],
        },
        {
          cargo: "Jefatura de Producción",
          personas: ["Dennis Orlando Yucra Machuca"],
          telefonos: ["964 310 887"],
          hijos: [
            {
              cargo: "Oficial de Transporte",
              personas: ["Albert Alarcon Challco", "Rosalio Sanchez Caceres", "Antonio Torres Quispe", "Edgar Peña Vera", "Frans Borja Arca"],
            },
            {
              cargo: "Operador de Grua",
              personas: ["Fredy Holguino"],
              nota: "Rigger: Nazario Carpio Tenorio",
            },
            {
              cargo: "Supervisión Electromecánica",
              personas: ["Juvenal Checcori Iberos", "Beltrán Barreto Inca"],
              telefonos: ["969 321 263", "931 481 780"],
              hijos: [
                {
                  cargo: "Operadores Electromecánica",
                  personas: [
                    "Ramiro Pancorbo Urquizo", "Vidal Condori Mormontoy", "Wilber Paredes Cuti",
                    "Smitch Choccllo Guillen", "Dany Basilio Mina Flores", "Placido Huamani Vargas",
                    "Waldir Bondia Leon",
                  ],
                  nota: "Auxiliar de Operaciones: Jaime Richard Paniura Huanca",
                },
              ],
            },
            {
              cargo: "Supervisión de Telecomunicaciones",
              personas: ["Boris Portugal Quito"],
              telefonos: ["931 286 309"],
              hijos: [
                {
                  cargo: "Operadores Telecomunicaciones",
                  personas: ["Javier Mandura Quispe", "Tribi Mamani Quispe", "Alex Mike Cespedes Gutierrez", "Alan Asto Muñoz"],
                },
                {
                  cargo: "Oficiales de Operaciones",
                  personas: ["Henry Yimy Fuentes Choque", "Diego Armando Guillen Umeres", "Ramiro Huarcapuma Ccotohuanca"],
                },
              ],
            },
            {
              cargo: "Supervisión Civil / Montaje",
              personas: ["Orlando Vidal Otazu Hallasi", "Heber Dario Vasquez Yslado"],
              telefonos: ["952 725 271", "932 451 261"],
              hijos: [
                {
                  cargo: "Civil / Montajistas",
                  personas: ["Jhonatan Rolando Huacho Huamani", "Wildor Inga Cahuana"],
                },
                {
                  cargo: "Oficiales de Operaciones",
                  personas: ["Joel Huanca Soto", "Antony Brayan Sanchez Pila"],
                },
              ],
            },
          ],
        },
        {
          cargo: "Jefatura de Proyectos TI",
          personas: ["Jaime Alexis Ramos Carrasco"],
          telefonos: ["993 370 825"],
          hijos: [
            {
              cargo: "Asistente de Oficina Técnica",
              personas: ["Deyanira Andrea Meza Cardenas"],
              telefonos: ["949 777 731"],
            },
          ],
        },
        {
          cargo: "Proyecto Tormentas (unidad especial)",
          personas: [],
          hijos: [
            {
              cargo: "Supervisión de Proyecto",
              personas: ["Saul Aquino"],
              telefonos: ["994 718 236"],
            },
            {
              cargo: "Supervisión HSEC",
              personas: ["Rayssa Gamboa Gonzales"],
              telefonos: ["966 339 116"],
            },
            {
              cargo: "Operarios",
              personas: ["Marcio David Pacompia Muñoz", "Julio Virgilio Taipe Cutire", "Joel Mesa Quispe", "Jose Alberto Cahuana Morochara"],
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
