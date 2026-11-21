"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { isRequestId, isTerminalEstado, type ExecutionProgress } from "@/lib/executions";
import { isN8nConfigError } from "@/lib/n8n-errors";

// Seguimiento de una corrida de contabilidad: consulta /api/executions/[request_id] hasta que la
// fila llega a un estado terminal. Sin base propia: la fuente es la Data Table de n8n.
//
// Ritmo: cada 3 s los primeros 30 s y cada 5 s después (INC tarda ~21 s, SAC ~16 s). setTimeout
// encadenado, nunca setInterval: el siguiente pedido sale recién cuando volvió el anterior, así
// que nunca hay dos en vuelo aunque n8n tarde. A los 5 min se deja de consultar.
const FIRST_POLL_DELAY_MS = 1_000; // la fila tarda ~1 s en aparecer después del disparo
const FAST_INTERVAL_MS = 3_000;
const SLOW_INTERVAL_MS = 5_000;
const FAST_PHASE_MS = 30_000;
export const NOT_FOUND_GRACE_MS = 15_000;
export const SLOW_WARNING_MS = 2 * 60_000;
export const GIVE_UP_MS = 5 * 60_000;
export const FAILURES_BEFORE_WARNING = 3;

export interface ProgressRun {
  requestId: string;
  startedAt: number;
}

// Por qué se cortó el seguimiento sin llegar a un estado terminal.
// config: n8n rechaza el secret o falta una env var. session: la sesión venció (401).
// forbidden: el email salió de la whitelist (403). unknown: cualquier otro 4xx.
export type FatalReason = "config" | "session" | "forbidden" | "unknown";

export type ProgressStop =
  | { kind: "terminal" }
  | { kind: "gave-up" }
  | { kind: "fatal"; reason: FatalReason };

export interface ProgressTracking {
  run: ProgressRun;
  // Última fila vista. Se conserva aunque una consulta posterior falle.
  execution: ExecutionProgress | null;
  // null mientras se sigue consultando.
  stopped: ProgressStop | null;
  // Fallos seguidos (5xx o red). Se reintenta en silencio; el panel avisa a partir del tercero.
  failures: number;
  // Reloj para el tiempo transcurrido (se actualiza cada segundo mientras se consulta).
  now: number;
}

type PollOutcome =
  | { kind: "ok"; execution: ExecutionProgress | null }
  | { kind: "retry" }
  | { kind: "fatal"; reason: FatalReason };

async function pollOnce(requestId: string, signal: AbortSignal): Promise<PollOutcome> {
  try {
    const res = await fetch(`/api/executions/${encodeURIComponent(requestId)}`, {
      cache: "no-store",
      signal,
    });
    const data: unknown = await res.json().catch(() => null);
    if (res.ok) {
      const execution = (data as { execution?: ExecutionProgress | null } | null)?.execution;
      return { kind: "ok", execution: execution ?? null };
    }
    if (res.status === 401) return { kind: "fatal", reason: "session" };
    if (res.status === 403) return { kind: "fatal", reason: "forbidden" };
    // Reintentar no arregla un secret desalineado ni una env var que falta.
    if (isN8nConfigError(data) || (data as { error?: unknown } | null)?.error === "server misconfigured") {
      return { kind: "fatal", reason: "config" };
    }
    if (res.status >= 500) return { kind: "retry" };
    return { kind: "fatal", reason: "unknown" };
  } catch {
    // Red caída o pedido cancelado: el que llama decide si sigue (cancelled) o reintenta.
    return { kind: "retry" };
  }
}

// La corrida en curso se guarda por workflow para retomarla si se recarga la página. Todo el
// acceso a localStorage es tolerante a fallos: sin storage (modo privado, bloqueado) solo se
// pierde el "retomar", no el seguimiento.
function storageKey(workflowId: string) {
  return `tekton:progreso:${workflowId}`;
}

function readStoredRun(workflowId: string): ProgressRun | null {
  try {
    const raw = window.localStorage.getItem(storageKey(workflowId));
    if (!raw) return null;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Valor corrupto: se borra abajo.
    }
    const { requestId, startedAt } = (parsed ?? {}) as Record<string, unknown>;
    if (isRequestId(requestId) && typeof startedAt === "number" && Number.isFinite(startedAt)) {
      const age = Date.now() - startedAt;
      if (age >= 0 && age < GIVE_UP_MS) return { requestId, startedAt };
    }
    window.localStorage.removeItem(storageKey(workflowId));
  } catch {
    // Sin storage no hay nada que retomar.
  }
  return null;
}

function saveRun(workflowId: string, run: ProgressRun) {
  try {
    window.localStorage.setItem(storageKey(workflowId), JSON.stringify(run));
  } catch {
    // Sin storage no se podrá retomar tras recargar; el seguimiento sigue igual.
  }
}

// Con requestId, borra solo si lo guardado es ESA corrida: si otra pestaña del navegador ya
// guardó una más nueva, no se la pisa.
function clearRun(workflowId: string, requestId?: string) {
  try {
    const key = storageKey(workflowId);
    if (requestId) {
      const raw = window.localStorage.getItem(key);
      if (raw && !raw.includes(requestId)) return;
    }
    window.localStorage.removeItem(key);
  } catch {
    // Nada que limpiar.
  }
}

// Sigue consultando aunque el usuario cambie de pestaña del panel: la card queda montada (ver
// CompanyTabs) y el resultado tiene que estar listo cuando vuelva.
export function useExecutionProgress(
  workflowId: string,
  callbacks: {
    // La fila apareció en n8n (la primera vez): buen momento para refrescar el historial.
    onRowAppeared?: () => void;
    // Se dejó de consultar, por el motivo que sea.
    onStopped?: () => void;
  } = {},
) {
  const [tracking, setTracking] = useState<ProgressTracking | null>(null);
  const run = tracking?.run ?? null;
  const ticking = tracking !== null && tracking.stopped === null;

  // Retomar una corrida guardada (menos de 5 min). Las más viejas se borran al leerlas.
  useEffect(() => {
    const stored = readStoredRun(workflowId);
    if (!stored) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- retomar desde localStorage al montar
    setTracking({ run: stored, execution: null, stopped: null, failures: 0, now: Date.now() });
  }, [workflowId]);

  // Reloj de un segundo para la barra de tiempo y los avisos de 15 s y 2 min.
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => {
      setTracking((t) => (t && t.stopped === null ? { ...t, now: Date.now() } : t));
    }, 1_000);
    return () => clearInterval(id);
  }, [ticking]);

  const notifyRowAppeared = useEffectEvent(() => callbacks.onRowAppeared?.());
  const notifyStopped = useEffectEvent(() => callbacks.onStopped?.());

  useEffect(() => {
    if (!run) return;
    const current = run;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let failures = 0;
    let sawRow = false;

    // Solo aplica si sigue siendo la misma corrida (no una que se reseteó o reemplazó).
    const update = (patch: Partial<ProgressTracking>) =>
      setTracking((t) => (t && t.run === current ? { ...t, ...patch, now: Date.now() } : t));

    const stop = (reason: ProgressStop, forget: boolean) => {
      if (forget) clearRun(workflowId, current.requestId);
      update({ stopped: reason });
      notifyStopped();
    };

    async function tick() {
      if (Date.now() - current.startedAt >= GIVE_UP_MS) {
        stop({ kind: "gave-up" }, true);
        return;
      }
      controller = new AbortController();
      const outcome = await pollOnce(current.requestId, controller.signal);
      if (cancelled) return;

      if (outcome.kind === "fatal") {
        // Sesión vencida o config: se conserva la corrida guardada, así al recargar (o cuando
        // se arregle la config) el panel la retoma si todavía no pasaron 5 min.
        stop(
          { kind: "fatal", reason: outcome.reason },
          outcome.reason === "forbidden" || outcome.reason === "unknown",
        );
        return;
      }

      if (outcome.kind === "retry") {
        failures += 1;
        update({ failures });
      } else {
        failures = 0;
        const { execution } = outcome;
        // Vacío = la fila todavía no existe ("iniciando"), no es un error.
        update(execution ? { failures, execution } : { failures });
        if (execution && !sawRow) {
          sawRow = true;
          notifyRowAppeared();
        }
        if (execution && isTerminalEstado(execution.estado)) {
          stop({ kind: "terminal" }, true);
          return;
        }
      }

      const elapsed = Date.now() - current.startedAt;
      timer = setTimeout(tick, elapsed < FAST_PHASE_MS ? FAST_INTERVAL_MS : SLOW_INTERVAL_MS);
    }

    timer = setTimeout(tick, Math.max(0, FIRST_POLL_DELAY_MS - (Date.now() - current.startedAt)));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [run, workflowId]);

  return {
    tracking,
    elapsedMs: tracking ? Math.max(0, tracking.now - tracking.run.startedAt) : 0,
    // Después de un disparo exitoso: empieza a seguir esa corrida y la guarda para retomarla.
    start(requestId: string) {
      const started: ProgressRun = { requestId, startedAt: Date.now() };
      saveRun(workflowId, started);
      setTracking({ run: started, execution: null, stopped: null, failures: 0, now: started.startedAt });
    },
    // Vuelve al formulario: deja de seguir la corrida y la olvida.
    reset() {
      clearRun(workflowId);
      setTracking(null);
    },
  };
}
