export interface CaseCardProps {
  title: string;
  industry: string;
  description: string;
}

export default function CaseCard({ title, industry, description }: CaseCardProps) {
  return (
    <article
      style={{
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: "var(--radius-md)",
        boxShadow: "var(--shadow-card)",
        padding: "var(--space-5)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-3)",
      }}
    >
      <span
        style={{
          fontSize: "var(--text-sm)",
          color: "var(--color-ink-muted)",
          textTransform: "uppercase",
          letterSpacing: "0.05em",
        }}
      >
        {industry}
      </span>
      <h3 style={{ fontSize: "var(--text-base)", fontWeight: 600, margin: 0 }}>
        {title}
      </h3>
      <p style={{ fontSize: "var(--text-sm)", margin: 0, color: "var(--color-ink-muted)" }}>
        {description}
      </p>
    </article>
  );
}
