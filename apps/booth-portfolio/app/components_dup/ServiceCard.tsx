export interface ServiceCardProps {
  title: string;
  items: string[];
}

export default function ServiceCard({ title, items }: ServiceCardProps) {
  return (
    <article
      style={{
        background: "var(--color-paper)",
        border: "1px solid var(--color-border)",
        borderRadius: "var(--radius-md)",
        padding: "var(--space-5)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-3)",
      }}
    >
      <h3 style={{ fontSize: "var(--text-base)", fontWeight: 600, margin: 0 }}>
        {title}
      </h3>
      <ul style={{ margin: 0, paddingLeft: "var(--space-4)", fontSize: "var(--text-sm)" }}>
        {items.map((item) => (
          <li key={item} style={{ marginBottom: "var(--space-2)" }}>
            {item}
          </li>
        ))}
      </ul>
    </article>
  );
}
