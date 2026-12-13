export function HeroSection() {
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="hero-grid" aria-hidden="true" />
      <div className="hero-copy">
        <p className="eyebrow"><span>EXHIBITION BOOTH DESIGN</span><span>OSAKA / TOKYO</span></p>
        <h1 id="hero-title">伝えたい価値を、<br /><em>立ち止まりたくなる</em><br />空間へ。</h1>
        <p className="hero-description">企画・デザインから施工、現場運営まで。<br />ブランドの魅力が伝わる展示会ブースを、ワンストップでつくります。</p>
        <a className="text-link" href="#cases">制作実績を見る <span aria-hidden="true">↓</span></a>
      </div>
      <div className="hero-visual" aria-label="展示会ブースの抽象的な空間イメージ">
        <div className="booth-frame frame-back" />
        <div className="booth-frame frame-front" />
        <div className="booth-panel"><span>IDEA</span><strong>TO</strong><span>SPACE</span></div>
        <div className="hero-index"><span>01</span><span>2026</span></div>
      </div>
    </section>
  );
}
