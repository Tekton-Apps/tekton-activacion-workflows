import type { TabId } from "@/lib/tabs";

// Un paso del workflow tal como lo ve contabilidad en el panel de progreso. El número de paso
// es la posición en el array (1..N) y tiene que coincidir con el `paso` que escribe n8n en la
// Data Table de ejecuciones: si se agrega, quita o reordena un paso en n8n, se ajusta acá.
export interface WorkflowPaso {
  titulo: string;
  // Una o dos frases, en español de "tú" y sin tecnicismos: qué hace el paso y para qué.
  explicacion: string;
}

export interface WorkflowTrigger {
  id: string;
  // Pestaña donde se muestra la card. La whitelist del workflow es la de su pestaña
  // (lib/tabs.ts): /api/trigger la revalida contra ESA pestaña, no contra cualquiera.
  tab: TabId;
  label: string;
  confirmationQuestion: string;
  // Requerido a propósito: la card la muestra bajo el label. Estos botones escriben sobre
  // Sheets, Drive y Slack reales, así que ningún workflow debería llegar al panel sin
  // explicar qué hace. Si se agrega uno sin description, no compila.
  description: string;
  // Obligatorios: el panel de progreso los necesita para explicar qué está pasando mientras
  // corre. `duracionEstimadaSeg` es un poco más que lo que tarda normalmente; solo alimenta la
  // barra de tiempo mientras n8n todavía no informa en qué paso va.
  pasos: readonly WorkflowPaso[];
  duracionEstimadaSeg: number;
  env: {
    webhookUrl: string;
    webhookSecret: string;
  };
}

// Copia genérica compartida por los workflows que todavía no tienen un texto propio.
const GENERIC_CONFIRMATION = "Confirmo que quiero correr este workflow ahora.";

// Definición de Billable y Bench que se muestra en el paso 4 de INC. Pendiente de validar con
// finanzas: está en un solo lugar para poder cambiarla sin buscar en el resto del código.
const DEFINICION_BILLABLE_BENCH =
  "Billable es el tiempo que se le cobra a un cliente; Bench, el de quienes no tuvieron " +
  "proyecto. Repartimos los costos entre los dos.";

const PASOS_INC: readonly WorkflowPaso[] = [
  {
    titulo: "Leyendo Accounting y Management",
    explicacion:
      "Tomamos el P&L contable y la hoja de Management del mes como punto de partida.",
  },
  {
    titulo: "Leyendo la Asignación del mes",
    explicacion:
      "Vemos en qué proyecto estuvo cada persona este mes, para saber a dónde va cada costo.",
  },
  {
    titulo: "Buscando el archivo de Contractors y vacaciones",
    explicacion: "Buscamos en Drive el archivo del mes con los contractors y las vacaciones.",
  },
  {
    titulo: "Separando costos Billable y Bench",
    explicacion: DEFINICION_BILLABLE_BENCH,
  },
  {
    titulo: "Escribiendo el P&L en Management y dando formato",
    explicacion:
      "Escribimos el resultado en la hoja de Management y le damos formato para que quede " +
      "listo para revisar.",
  },
];

const PASOS_SAC: readonly WorkflowPaso[] = [
  {
    titulo: "Leyendo Accounting y Management",
    explicacion:
      "Tomamos el P&L contable y la hoja de Management, y elegimos el mes que falta procesar.",
  },
  {
    titulo: "Buscando la planilla y los días gozados del mes",
    explicacion:
      "Buscamos en Drive la planilla del mes y los días de vacaciones que tomó cada persona.",
  },
  {
    titulo: "Leyendo la Asignación del mes",
    explicacion:
      "Vemos en qué proyecto estuvo cada persona y la cruzamos con la planilla usando su DNI.",
  },
  {
    titulo: "Recalculando costos por equipo, BBSS y gastos",
    explicacion:
      "Recalculamos el costo de cada equipo, ajustamos las diferencias y sumamos los " +
      "beneficios sociales (BBSS) y los gastos.",
  },
  {
    titulo: "Escribiendo el P&L en Management y dando formato",
    explicacion:
      "Escribimos los costos y gastos en la hoja de Management, le damos formato y revisamos " +
      "que todo cuadre.",
  },
];

export const WORKFLOWS: readonly WorkflowTrigger[] = [
  {
    id: "tekton-inc",
    tab: "contabilidad",
    label: "Workflow INC",
    description:
      "Convierte el P&L contable de Tekton INC en el P&L de management: recalcula " +
      "regalías, rentings y vacaciones con el criterio que usa management, no el contable.",
    confirmationQuestion: GENERIC_CONFIRMATION,
    pasos: PASOS_INC,
    duracionEstimadaSeg: 25,
    env: {
      webhookUrl: "N8N_TEKTON_INC_WEBHOOK_URL",
      webhookSecret: "N8N_TEKTON_INC_WEBHOOK_SECRET",
    },
  },
  {
    id: "tekton-sac",
    tab: "contabilidad",
    label: "Workflow SAC",
    description:
      "Convierte el P&L contable de Tekton SAC en el P&L de management: recalcula " +
      "regalías, rentings y vacaciones con el criterio que usa management, no el contable.",
    confirmationQuestion: GENERIC_CONFIRMATION,
    pasos: PASOS_SAC,
    duracionEstimadaSeg: 20,
    env: {
      webhookUrl: "N8N_TEKTON_SAC_WEBHOOK_URL",
      webhookSecret: "N8N_TEKTON_SAC_WEBHOOK_SECRET",
    },
  },
];
