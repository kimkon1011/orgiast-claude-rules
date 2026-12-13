const navItems = [
  { label: "制作実績", href: "#cases" },
  { label: "サービス", href: "#services" },
  { label: "私たちについて", href: "#about" },
];

export function Header() {
  return (
    <header className="site-header">
      <a className="brand" href="#top" aria-label="株式会社オージャスト 展示会ブース制作 トップへ">
        <span className="brand-mark" aria-hidden="true">O</span>
        <span>ORGIAST<small>EXHIBITION DESIGN</small></span>
      </a>
      <nav aria-label="メインナビゲーション">
        <ul className="nav-list">
          {navItems.map((item) => <li key={item.href}><a href={item.href}>{item.label}</a></li>)}
        </ul>
      </nav>
      <a className="header-cta" href="#contact">相談する <span aria-hidden="true">↗</span></a>
    </header>
  );
}
