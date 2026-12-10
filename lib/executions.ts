import type { TabId } from "@/lib/tabs";

// Historial de ejecuciones leído desde la Data Table de ejecuciones de n8n (webhook de
// N8N_TEKTON_EJECUCIONES_URL). Sin copia propia: ver docs/adr/0004-pestanas-parametros-request-id-historial.md.

export type ExecutionArea = Extract<TabId, "rh" | "contabilidad">;

export const EXECUTION_AREAS: readonly ExecutionArea[] = ["rh", "contabilidad"];

export const EXECUTIONS_ENDPOINT = {
  urlEnv: "N8N_TEKTON_EJECUCIONES_URL",
  secretEnv: "N8N_TEKTON_EJECUCIONES_SECRET",
};

export type ExecutionEstado =
  | "en_proceso"
  | "ok"
  | "ok_con_alertas"
  | "bloqueado"
  | "error"
  | "sin_respuesta";

// Colores y etiquetas por estado, compartidos por el historial y el panel de progreso.
export const ESTADOS: Record<string, { label: string; className: string }> = {
  en_proceso: { label: "En proceso", className: "border-tk-tertiary/40 bg-tk-tertiary/15 text-sky-200" },
  ok: { label: "OK", className: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" },
  ok_con_alertas: {
    label: "OK con alertas",
    className: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  },
  bloqueado: { label: "Bloqueado", className: "border-red-400/30 bg-red-400/10 text-red-200" },
  error: { label: "Error", className: "border-red-400/30 bg-red-400/10 text-red-200" },
  sin_respuesta: { label: "Sin respuesta", className: "border-white/10 bg-white/5 text-tk-medium" },
};

export const ESTADO_DESCONOCIDO_CLASS = "border-white/10 bg-white/5 text-tk-medium";

// en_proceso es el único estado vivo. Un estado que n8n agregue en el futuro y no conozcamos
// también cuenta como terminal: mejor mostrar lo que haya que dejar al panel consultando 5 min
// una fila que ya no va a cambiar.
export function isTerminalEstado(estado: string): boolean {
  return estado !== "en_proceso";
}

// request_id que genera /api/trigger (crypto.randomUUID, siempre en minúsculas). Se valida
// antes de reenviarlo a n8n y al retomar una corrida guardada en el navegador.
const REQUEST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isRequestId(value: unknown): value is string {
  return typeof value === "string" && REQUEST_ID_RE.test(value);
}

export interface Execution {
  request_id: string;
  estado: ExecutionEstado | string;
  resumen: string;
  version: string | null;
  // Solo https:// — cualquier otro esquema se descarta en el servidor.
  link: string | null;
  alertas_rojas: string[];
  alertas_amarillas: string[];
  error_mensaje: string;
  creado_el: string | null;
  solicitante_email: string;
  // Paso EN CURSO del workflow (1..N), o null si n8n no lo informa: antes de arrancar, al
  // terminar sin nada que procesar, o cuando se bloqueó antes de empezar.
  paso: number | null;
}

// Lo que devuelve /api/executions/[request_id] al panel de progreso: sin el email de quien
// disparó (el panel ya sabe que es una corrida propia y no lo muestra).
export type ExecutionProgress = Omit<Execution, "solicitante_email">;

function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function strList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(str).filter(Boolean);
  // n8n guarda las alertas como texto JSON; el webhook ya las parsea, pero por las dudas.
  if (typeof value === "string" && value.trim().startsWith("[")) {
    try {
      return strList(JSON.parse(value));
    } catch {
      return [];
    }
  }
  return [];
}

// Entero >= 1, como número o como texto ("3"). Cualquier otra cosa (0, 2.5, "", "abc") es null:
// mejor no marcar pasos que marcar uno equivocado.
function paso(value: unknown): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+$/.test(value.trim())
        ? Number(value.trim())
        : NaN;
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function safeLink(value: unknown): string | null {
  const raw = str(value);
  if (!raw) return null;
  try {
    return new URL(raw).protocol === "https:" ? raw : null;
  } catch {
    return null;
  }
}

// Tolerante a lo que devuelva el webhook: acepta un array directo o { filas | data: [...] },
// y cada campo faltante cae a un valor neutro en vez de romper la tabla.
export function normalizeExecutions(data: unknown): Execution[] {
  const record = data as { filas?: unknown; data?: unknown } | null;
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(record?.filas)
      ? record.filas
      : Array.isArray(record?.data)
        ? record.data
        : [];

  return rows
    .filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null)
    .map((row) => {
      const version = str(row.version);
      return {
        request_id: str(row.request_id),
        estado: str(row.estado) || "en_proceso",
        resumen: str(row.resumen),
        version: version || null,
        link: safeLink(row.link),
        alertas_rojas: strList(row.alertas_rojas),
        alertas_amarillas: strList(row.alertas_amarillas),
        error_mensaje: str(row.error_mensaje),
        creado_el: str(row.creado_el) || str(row.createdAt) || null,
        solicitante_email: str(row.solicitante_email),
        paso: paso(row.paso),
      };
    });
}
