/** A small brand-blue marker. It replaces icon tiles and bullets on the landing. */
export function Facet({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-[8px] w-[8px] shrink-0 rounded-[2px] bg-accent ${className}`}
    />
  );
}
