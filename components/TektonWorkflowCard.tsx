"use client";

import { useState } from "react";
import { ExecutionProgress } from "@/components/ExecutionProgress";
import { Spinner } from "@/components/Spinner";
import { useExecutionProgress } from "@/components/useExecutionProgress";
import { isRequestId } from "@/lib/executions";
import { isN8nConfigError, N8N_CONFIG_ERROR_MESSAGE } from "@/lib/n8n-errors";
import type { WorkflowTrigger } from "@/lib/workflows";

// `configured` lo calcula el Server Component (page.tsx) leyendo process.env server-side:
// si al workflow le faltan sus env vars de webhook, la card se renderiza deshabilitada en vez
// de un botón que dispararía un 500. Es el fail-closed también en el render, no solo en la API.
// Después de disparar, la card sigue la corrida con el panel de progreso (ExecutionProgress)
// hasta que n8n la cierra; recién ahí vuelve al formulario.
export function TektonWorkflowCard({
  workflow,
  configured,
  onStarted,
  onFinished,
}: {
  workflow: WorkflowTrigger;
  configured: boolean;
  // La fila de la corrida ya existe en n8n: el historial puede mostrarla "En proceso".
  onStarted?: () => void;
  // Se dejó de seguir la corrida (terminó, o se dejó de consultar): refrescar el historial.
  onFinished?: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // "untracked": n8n recibió el disparo pero la respuesta no trajo un request_id con el que
  // seguirlo. No debería pasar (/api/trigger siempre lo devuelve); queda el aviso de antes.
  const [result, setResult] = useState<"untracked" | "error" | "config-error" | null>(null);
  const progress = useExecutionProgress(workflow.id, {
    onRowAppeared: onStarted,
    onStopped: onFinished,
  });

  function backToForm() {
    progress.reset();
    setConfirmed(false);
    setResult(null);
  }

  async function handleClick() {
    // Limpiar el error anterior antes de reintentar. Sin esto el panel rojo sigue en
    // pantalla durante el reintento, contradiciendo al spinner que dice que está andando.
    setResult(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workflowId: workflow.id, confirmed: true }),
      });
      if (res.ok) {
        const data: unknown = await res.json().catch(() => null);
        const requestId = (data as { request_id?: unknown } | null)?.request_id;
        // El checkbox se desmarca ya: al volver al formulario hay que confirmar de nuevo.
        setConfirmed(false);
        if (isRequestId(requestId)) progress.start(requestId);
        else setResult("untracked");
      } else {
        const data: unknown = await res.json().catch(() => null);
        // config-error: n8n rechazó el secret (ver lib/n8n-errors.ts) — reintentar no lo arregla.
        setResult(isN8nConfigError(data) ? "config-error" : "error");
      }
    } catch {
      setResult("error");
    } finally {
      setSubmitting(false);
    }
  }

  // Cada card mide lo que pide su contenido: sin `h-full`, para que cuando una muestra el panel
  // de progreso (pasos, alertas) la otra no se estire a su altura (el grid usa `items-start`).
  return (
    <article
      className={
        "flex flex-col overflow-hidden rounded-tk-lg border bg-tk-primary shadow-sm " +
        (configured
          ? "border-white/10 transition-shadow hover:border-tk-secondary hover:shadow-md"
          : "border-white/10")
      }
    >
      {/* Barra de acento: mismo rol que en WorkflowCard, con el cian de marca Tekton. */}
      <div className={configured ? "h-1 bg-tk-secondary" : "h-1 bg-white/10"} />

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <h2
            className={
              "text-base font-semibold leading-snug " +
              (configured ? "text-white" : "text-tk-medium")
            }
          >
            {workflow.label}
          </h2>
          {!configured && (
            <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs font-medium text-tk-medium">
              No configurado
            </span>
          )}
        </div>

        <p
          className={
            "mt-2 text-sm leading-relaxed " +
            (configured ? "text-tk-secondary/80" : "text-tk-medium")
          }
        >
          {workflow.description}
        </p>

        <div className="mt-auto pt-5">
          {progress.tracking ? (
            <ExecutionProgress
              workflow={workflow}
              tracking={progress.tracking}
              elapsedMs={progress.elapsedMs}
              onDone={backToForm}
            />
          ) : !configured ? (
            <p className="border-t border-white/10 pt-4 text-sm text-tk-medium">
              Falta cargar el webhook de este workflow en n8n. Cuando esté, la card se
              habilita sola.
            </p>
          ) : result === "untracked" ? (
            <div className="space-y-3">
              <div
                role="status"
                className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm leading-relaxed text-emerald-200"
              >
                <span className="font-semibold">Solicitud enviada. </span>
                Revisa el historial para ver cómo termina.
              </div>
              <button
                type="button"
                onClick={backToForm}
                className="flex w-full items-center justify-center rounded-tk-md border border-tk-secondary/40 px-4 py-2.5 text-sm font-semibold text-tk-secondary transition hover:border-tk-secondary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tk-secondary"
              >
                Listo
              </button>
            </div>
          ) : (
            <>
              {result === "config-error" && (
                <div
                  role="alert"
                  className="mb-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm leading-relaxed text-red-200"
                >
                  {N8N_CONFIG_ERROR_MESSAGE}
                </div>
              )}
              {result === "error" && (
                <div
                  role="alert"
                  className="mb-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-sm leading-relaxed text-red-200"
                >
                  <span className="font-semibold">No se pudo correr el workflow. </span>
                  Prueba de nuevo; si vuelve a fallar, avisa en el canal.
                </div>
              )}

              <label
                className={
                  "flex items-start gap-2.5 border-t border-white/10 pt-4 text-sm " +
                  (submitting
                    ? "cursor-default text-tk-medium"
                    : "cursor-pointer text-tk-secondary/80")
                }
              >
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={submitting}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-tk-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tk-secondary"
                />
                <span>{workflow.confirmationQuestion}</span>
              </label>

              <button
                type="button"
                disabled={!confirmed || submitting}
                aria-busy={submitting}
                aria-label={`Ejecutar workflow: ${workflow.label}`}
                onClick={handleClick}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-tk-md bg-tk-secondary px-4 py-2.5 text-sm font-semibold text-tk-primary transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tk-secondary disabled:cursor-not-allowed disabled:bg-white/5 disabled:text-tk-medium"
              >
                {submitting ? (
                  <>
                    <Spinner />
                    Enviando…
                  </>
                ) : (
                  "Ejecutar workflow"
                )}
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
