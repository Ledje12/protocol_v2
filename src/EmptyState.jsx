/* État vide commun à toute l'app : un cadre discret, le losange de
   marque, une phrase en italique et une ligne d'explication. */
export default function EmptyState({ title, children, className = "" }) {
  return (
    <div className={`empty-state ${className}`.trim()}>
      <span className="protocol-diamond" aria-hidden="true" />
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}
