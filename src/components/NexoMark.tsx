/** A marca: dois pontos ligados (o nexo). O da direita é o marca-texto. */
export function NexoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.43} viewBox="0 0 28 12" fill="none" aria-hidden="true">
      <line x1="6" y1="6" x2="22" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="5" cy="6" r="3.6" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="23" cy="6" r="3.6" fill="var(--mark)" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}
