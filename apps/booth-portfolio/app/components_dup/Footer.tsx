export default function Footer() {
  return (
    <footer
      role="contentinfo"
      style={{
        background: "var(--color-ink)",
        color: "var(--color-paper)",
        padding: "var(--space-6) var(--space-6)",
        textAlign: "center",
        fontSize: "var(--text-sm)",
      }}
    >
      <p style={{ margin: 0 }}>
        株式会社オージャスト &copy; {new Date().getFullYear()}
      </p>
      <p style={{ margin: "var(--space-2) 0 0", fontSize: "var(--text-sm)", opacity: 0.7 }}>
        〒577-0808 大阪府東大阪市横小路町1-32
      </p>
    </footer>
  );
}
