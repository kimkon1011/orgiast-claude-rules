type CaseCardProps = {
  number: string;
  category: string;
  title: string;
  concept: string;
  tone: "cobalt" | "amber" | "mist";
  featured?: boolean;
};

export function CaseCard({ number, category, title, concept, tone, featured = false }: CaseCardProps) {
  return (
    <article className={`case-card${featured ? " case-card-featured" : ""}`}>
      <div className={`case-visual tone-${tone}`} aria-hidden="true">
        <div className="case-structure"><i /><i /><i /></div>
        <span className="case-number">{number}</span>
      </div>
      <div className="case-content">
        <p className="case-category">{category}</p>
        <h3>{title}</h3>
        <p>{concept}</p>
      </div>
    </article>
  );
}
