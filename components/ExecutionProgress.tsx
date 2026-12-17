"use client";

import { useState } from "react";
import { Spinner } from "@/components/Spinner";
import {
  FAILURES_BEFORE_WARNING,
  NOT_FOUND_GRACE_MS,
  SLOW_WARNING_MS,
  type FatalReason,
  type ProgressTracking,
} from "@/components/useExecutionProgress";
import { ESTADO_DESCONOCIDO_CLASS, ESTADOS } from "@/lib/executions";
import { N8N_CONFIG_ERROR_MESSAGE } from "@/lib/n8n-errors";
import type { WorkflowTrigger } from "@/lib/workflows";

type StepStatus = "done" | "current" | "failed" | "pending";

const FATAL_MESSAGES: Record<FatalReason, string> = {
  config: N8N_CONFIG_ERROR_MESSAGE,
  session:
    "Tu sesión se cerró, así que dejamos de consultar. Recarga la página e inicia sesión de " +
    "nuevo: si la corrida sigue en curso, el panel la retoma.",
  forbidden: "Tu cuenta ya no tiene acceso a Contabilidad. Si es un error, avisa en el canal.",
  unknown: "No pudimos seguir esta corrida desde aquí.",
};

const TERMINAL_HEADLINES: Record<string, string> = {
  ok: "Terminó sin problemas.",
  ok_con_alertas: "Terminó, con alertas para revisar.",
  // n8n también usa bloqueado (con paso null) cuando no hay nada que procesar; el resumen
  // del workflow, debajo, explica el motivo.
  bloqueado: "No se pudo realizar el proceso.",
  error: "La corrida falló.",
  sin_respuesta: "La corrida no respondió a tiempo.",
};

// Qué mostrar en cada paso, o null si no hay que mostrar la lista. Regla general: `paso = N`
// significa que el paso N está EN CURSO (o, si la corrida falló, que se cortó ahí).
function stepStatuses(t: ProgressTracking, total: number): StepStatus[] | null {
  const raw = t.execution?.paso ?? null;
  // Un paso fuera de rango (n8n con más pasos que este panel) se trata como desconocido.
  const paso = raw !== null && raw <= total ? raw : null;
  const range = Array.from({ length: total }, (_, i) => i + 1);

  if (t.stopped === null) {
    // Consultando: sin paso conocido, todo pendiente (la barra de tiempo cuenta el avance).
    return range.map((i) =>
      paso === null ? "pending" : i < paso ? "done" : i === paso ? "current" : "pending",
    );
  }
  // Se dejó de consultar sin resultado: la lista sería una foto vieja. Se informa en texto.
  if (t.stopped.kind !== "terminal" || paso === null) return null;

  const estado = t.execution?.estado;
  if (estado === "ok" || estado === "ok_con_alertas") return range.map(() => "done");
  return range.map((i) => (i < paso ? "done" : i === paso ? "failed" : "pending"));
}

function StepIcon({ status }: { status: StepStatus }) {
  if (status === "current") {
    return (
      <span className="mt-0.5 text-tk-secondary">
        <Spinner />
      </span>
    );
  }
  const common = "mt-0.5 size-4 shrink-0";
  if (status === "done") {
    return (
      <svg className={`${common} text-emerald-300`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z"
          clipRule="evenodd"
        />
      </svg>
    );
  }
  if (status === "failed") {
    return (
      <svg className={`${common} text-red-300`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z"
          clipRule="evenodd"
        />
      </svg>
    );
  }
  return (
    <svg className={`${common} text-white/25`} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

const STEP_SR_LABEL: Record<StepStatus, string> = {
  done: "Hecho",
  current: "En curso",
  failed: "Se detuvo aquí",
  pending: "Pendiente",
};

const STEP_TITLE_CLASS: Record<StepStatus, string> = {
  done: "text-white/80",
  current: "font-semibold text-white",
  failed: "font-semibold text-red-200",
  pending: "text-tk-medium",
};

function Notice({ tone, children }: { tone: "amber" | "red"; children: React.ReactNode }) {
  const cls =
    tone === "amber"
      ? "border-amber-400/30 bg-amber-400/10 text-amber-200"
      : "border-red-400/30 bg-red-400/10 text-red-200";
  return <div className={`rounded-lg border p-3 text-sm leading-relaxed ${cls}`}>{children}</div>;
}

export function ExecutionProgress({
  workflow,
  tracking,
  elapsedMs,
  onDone,
}: {
  workflow: WorkflowTrigger;
  tracking: ProgressTracking;
  elapsedMs: number;
  // "Listo" (terminó) o "Volver al formulario" (ya confirmado): la card vuelve al formulario.
  onDone: () => void;
}) {
  const [reviewed, setReviewed] = useState(false);
  const { execution, stopped, failures } = tracking;
  const total = workflow.pasos.length;
  const live = stopped === null;
  const terminal = stopped?.kind === "terminal" && execution !== null;
  const paso = execution?.paso != null && execution.paso <= total ? execution.paso : null;
  const statuses = stepStatuses(tracking, total);
  const estado = execution
    ? (ESTADOS[execution.estado] ?? { label: execution.estado, className: ESTADO_DESCONOCIDO_CLASS })
    : null;
  const stoppedAtStep =
    terminal && paso !== null && statuses?.[paso - 1] === "failed" ? workflow.pasos[paso - 1] : null;

  // Barra de tiempo: solo mientras la fila está en curso sin paso informado. Es una estimación,
  // así que nunca pasa del 95 % hasta que llegue el estado terminal.
  const showTimeBar = live && execution?.estado === "en_proceso" && paso === null;
  const timePct = Math.min(95, (elapsedMs / (workflow.duracionEstimadaSeg * 1000)) * 100);

  let headline: React.ReactNode;
  if (live) {
    headline = !execution
      ? elapsedMs < NOT_FOUND_GRACE_MS
        ? "Iniciando…"
        : "Todavía no aparece el registro de esta corrida. Seguimos consultando…"
      : paso !== null
        ? `Paso ${paso} de ${total}: ${workflow.pasos[paso - 1].titulo}`
        : "En proceso…";
  } else if (stopped.kind === "gave-up") {
    headline = "Dejamos de consultar después de 5 minutos.";
  } else if (stopped.kind === "fatal") {
    headline = FATAL_MESSAGES[stopped.reason];
  } else if (stoppedAtStep) {
    headline = `Se detuvo en el paso ${paso}: ${stoppedAtStep.titulo}`;
  } else {
    headline = TERMINAL_HEADLINES[execution?.estado ?? ""] ?? "Terminó.";
  }

  return (
    <div
      aria-live="polite"
      className="space-y-4 rounded-lg border border-white/10 bg-white/[0.03] p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <p
          className={
            "flex items-start gap-2 text-sm leading-snug " +
            (stopped?.kind === "fatal"
              ? "text-red-200"
              : terminal && execution.estado === "bloqueado"
                ? "font-medium text-red-200"
                : "font-medium text-white")
          }
        >
          {live && (
            <span className="mt-0.5 text-tk-secondary">
              <Spinner />
            </span>
          )}
          <span>{headline}</span>
        </p>
        {estado && (
          <span
            className={
              "shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium " +
              estado.className
            }
          >
            {estado.label}
          </span>
        )}
      </div>

      {showTimeBar && (
        <div
          role="progressbar"
          aria-label="Tiempo transcurrido, estimado"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(timePct)}
          className="h-1.5 overflow-hidden rounded-tk-full bg-white/10"
        >
          <div
            className="h-full rounded-tk-full bg-tk-secondary transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
            style={{ width: `${timePct}%` }}
          />
        </div>
      )}

      {statuses && (
        // aria-live="off": los íconos cambian en cada paso; lo que se anuncia es el titular.
        <ol aria-live="off" className="space-y-3">
          {workflow.pasos.map((step, i) => {
            const status = statuses[i];
            return (
              <li key={i} className="flex gap-2.5">
                <StepIcon status={status} />
                <div className="min-w-0">
                  <p className={`text-sm leading-snug ${STEP_TITLE_CLASS[status]}`}>
                    <span className="sr-only">{STEP_SR_LABEL[status]}: </span>
                    {i + 1}. {step.titulo}
                  </p>
                  <p
                    className={
                      "mt-0.5 text-xs leading-relaxed " +
                      (status === "current" ? "text-tk-secondary/80" : "text-tk-medium")
                    }
                  >
                    {step.explicacion}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {live && elapsedMs >= SLOW_WARNING_MS && (
        <Notice tone="amber">
          Está tardando más de lo normal; puedes cerrar esta ventana, el resultado quedará en el
          historial.
        </Notice>
      )}
      {live && failures >= FAILURES_BEFORE_WARNING && (
        <Notice tone="amber">
          No pudimos consultar el estado en los últimos intentos. Seguimos probando; la corrida
          no se ve afectada.
        </Notice>
      )}

      {terminal && execution && (
        <div className="space-y-3 border-t border-white/10 pt-4 text-sm">
          {execution.resumen && (
            <p className="leading-relaxed text-white">{execution.resumen}</p>
          )}
          {execution.error_mensaje && (
            <p className="leading-relaxed text-red-300">{execution.error_mensaje}</p>
          )}
          {execution.link && (
            <a
              href={execution.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block font-medium text-tk-secondary underline underline-offset-2 hover:text-white"
            >
              Abrir en Drive
            </a>
          )}
          {execution.alertas_rojas.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-red-300">
                Alertas rojas
              </p>
              <ul className="mt-1 list-disc space-y-1 whitespace-pre-line break-words pl-5 text-red-200">
                {execution.alertas_rojas.map((alerta, i) => (
                  <li key={i}>{alerta}</li>
                ))}
              </ul>
            </div>
          )}
          {execution.alertas_amarillas.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-300">
                Alertas amarillas
              </p>
              <ul className="mt-1 list-disc space-y-1 whitespace-pre-line break-words pl-5 text-amber-200">
                {execution.alertas_amarillas.map((alerta, i) => (
                  <li key={i}>{alerta}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {terminal && (
        <button
          type="button"
          onClick={onDone}
          className="flex w-full items-center justify-center rounded-tk-md bg-tk-secondary px-4 py-2.5 text-sm font-semibold text-tk-primary transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tk-secondary"
        >
          Listo
        </button>
      )}

      {stopped && stopped.kind !== "terminal" && (
        // Sin resultado no sabemos si la corrida sigue viva: dos corridas de INC al mismo tiempo
        // pueden duplicar filas en Management. Por eso volver al botón pide confirmación.
        <div className="space-y-3 border-t border-white/10 pt-4">
          {paso !== null && (
            <p className="text-sm text-tk-secondary/80">
              Último paso informado: {paso}. {workflow.pasos[paso - 1].titulo}
            </p>
          )}
          <Notice tone="amber">
            Revisa el historial (más abajo) para ver cómo terminó antes de volver a correrlo: dos
            corridas al mismo tiempo pueden duplicar filas en Management.
          </Notice>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-tk-secondary/80">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-tk-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tk-secondary"
            />
            <span>Ya revisé el historial y esta corrida terminó.</span>
          </label>
          <button
            type="button"
            disabled={!reviewed}
            onClick={onDone}
            className="flex w-full items-center justify-center rounded-tk-md border border-tk-secondary/40 px-4 py-2.5 text-sm font-semibold text-tk-secondary transition hover:border-tk-secondary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tk-secondary disabled:cursor-not-allowed disabled:border-white/10 disabled:text-tk-medium"
          >
            Volver al formulario
          </button>
        </div>
      )}
    </div>
  );
}
