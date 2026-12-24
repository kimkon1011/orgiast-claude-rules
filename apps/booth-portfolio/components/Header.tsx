interface HeaderProps {
  lang?: "ja" | "en";
}

const navItemsJa = [
  { label: "制作実績", href: "#cases" },
  { label: "サービス", href: "#services" },
  { label: "私たちについて", href: "#about" },
  { label: "代表者紹介", href: "/about" },
];

const navItemsEn = [
  { label: "Portfolio", href: "#cases" },
  { label: "Services", href: "#services" },
  { label: "About", href: "#about" },
  { label: "About Us", href: "/en/about" },
];

export function Header({ lang = "ja" }: HeaderProps) {
  const isEn = lang === "en";
  const navItems = isEn ? navItemsEn : navItemsJa;

  return (
    <header className="site-header">
      <a className="brand" href={isEn ? "/en#top" : "#top"} aria-label={isEn ? "ORGIAST INC. Exhibition Booth Design" : "株式会社オージャスト 展示会ブース制作 トップへ"}>
        <span className="brand-mark" aria-hidden="true">O</span>
        <span>ORGIAST<small>EXHIBITION DESIGN</small></span>
      </a>
      <nav aria-label={isEn ? "Main navigation" : "メインナビゲーション"}>
        <ul className="nav-list">
          {navItems.map((item) => (
            <li key={item.href}>
              <a href={isEn && item.href.startsWith("#") ? `/en${item.href}` : item.href}>{item.label}</a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="header-controls">
        <a className="lang-switch" href={isEn ? "/" : "/en"} lang={isEn ? "ja" : "en"} aria-label={isEn ? "日本語に切り替え" : "Switch to English"}>
          {isEn ? "日本語" : "EN"}
        </a>
        <a className="header-cta" href={isEn ? "/en#contact" : "#contact"}>{isEn ? "Contact us" : "相談する"} <span aria-hidden="true">↗</span></a>
      </div>
    </header>
  );
}
