export default function HeroSection() {
  return (
    <section
      style={{
        padding: "var(--space-10) var(--space-6)",
        textAlign: "center",
        background: "linear-gradient(135deg, var(--color-ink), var(--color-accent))",
        color: "var(--color-paper)",
      }}
    >
      <h1
        style={{
          fontSize: "var(--text-2xl)",
          fontWeight: 700,
          margin: 0,
          lineHeight: 1.2,
        }}
      >
        展示会ブース制作実績
      </h1>
      <p
        style={{
          fontSize: "var(--text-lg)",
          marginTop: "var(--space-4)",
          maxWidth: "640px",
          marginInline: "auto",
        }}
      >
        企画・デザインから施工、運営まで。伝えたい価値を立ち止まりたくなる空間へ。
      </p>
    </section>
  );
}
