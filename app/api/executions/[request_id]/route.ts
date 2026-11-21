import { NextResponse } from "next/server";
import { guardTabRequest } from "@/lib/server/guard";
import { callN8n, logN8nFailure, n8nAuthFailedResponse } from "@/lib/server/n8n";
import {
  EXECUTIONS_ENDPOINT,
  isRequestId,
  normalizeExecutions,
  type ExecutionProgress,
} from "@/lib/executions";

// Estado de UNA corrida de contabilidad, para el panel de progreso de TektonWorkflowCard (que
// consulta cada pocos segundos). Lee la misma Data Table de n8n que el historial, filtrada por
// request_id. Solo contabilidad: es la única pestaña con panel de progreso.
export async function GET(
  req: Request,
  ctx: { params: Promise<{ request_id: string }> },
) {
  // Guard primero y validación del id después: sin sesión ni whitelist de contabilidad no se
  // puede sondear qué ids son válidos.
  const guard = await guardTabRequest(req, "contabilidad");
  if (!guard.ok) return guard.response;

  const { request_id: requestId } = await ctx.params;
  if (!isRequestId(requestId)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const log = {
    event: "execution-progress-failed",
    area: "contabilidad",
    request_id: requestId,
    user: guard.email,
  };
  const result = await callN8n(EXECUTIONS_ENDPOINT, {
    method: "GET",
    query: { area: "contabilidad", request_id: requestId, limit: "5" },
    log,
  });

  if (result.kind === "misconfigured") {
    return NextResponse.json({ error: "server misconfigured" }, { status: 500 });
  }
  if (result.kind === "auth-failed") return n8nAuthFailedResponse();
  if (result.kind === "network-error") {
    return NextResponse.json({ error: "upstream failed" }, { status: 502 });
  }
  // n8n responde 400 si el request_id o el área son inválidos. Ya validamos los dos, así que es
  // un bug nuestro (o un cambio de contrato): 500 genérico, sin reenviar el mensaje de n8n.
  if (result.status === 400) {
    logN8nFailure(log, result.status);
    return NextResponse.json({ error: "server error" }, { status: 500 });
  }
  if (result.status < 200 || result.status >= 300) {
    logN8nFailure(log, result.status);
    return NextResponse.json({ error: "upstream failed" }, { status: 502 });
  }

  // El filtro por request_id lo hace n8n, pero se vuelve a aplicar acá: si el webhook ignorara
  // el parámetro, devolvería las últimas filas del área y el panel mostraría otra corrida.
  // Lista blanca de campos: normalizeExecutions ya deja afuera error_tecnico, y acá se deja
  // afuera además el email del solicitante. Un campo nuevo en Execution no llega solo al panel.
  const row = normalizeExecutions(result.data).find((r) => r.request_id === requestId);
  const execution: ExecutionProgress | null = row
    ? {
        request_id: row.request_id,
        estado: row.estado,
        resumen: row.resumen,
        version: row.version,
        link: row.link,
        alertas_rojas: row.alertas_rojas,
        alertas_amarillas: row.alertas_amarillas,
        error_mensaje: row.error_mensaje,
        creado_el: row.creado_el,
        paso: row.paso,
      }
    : null;

  return NextResponse.json({ execution }, { headers: { "Cache-Control": "no-store" } });
}
