// Spinner decorativo (aria-hidden): el texto de al lado es el que dice qué está pasando. Con
// "reducir movimiento" activado queda quieto.
export function Spinner({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      className={`${className} shrink-0 motion-safe:animate-spin`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle className="opacity-30" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}
