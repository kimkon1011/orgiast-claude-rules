export default function Header() {
  return (
    <header
      role="banner"
      style={{
        position: "sticky",
        top: 0,
        zIndex: 50,
        background: "var(--color-ink)",
        color: "var(--color-paper)",
        padding: "var(--space-4) var(--space-6)",
        borderBottom: "1px solid var(--color-accent)",
      }}
    >
      <nav style={{ display: "flex", gap: "var(--space-6)", alignItems: "center" }}>
        <span style={{ fontWeight: 700, fontSize: "var(--text-lg)" }}>
          株式会社オージャスト
        </span>
        <span style={{ color: "var(--color-accent-lt)", opacity: 0.7 }}>
          Exhibition Booth Portfolio
        </span>
      </nav>
    </header>
  );
}
