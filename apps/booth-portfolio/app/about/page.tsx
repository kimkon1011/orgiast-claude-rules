import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "代表者紹介 | 株式会社オージャスト",
  description: "株式会社オージャスト代表取締役のご紹介。展示会ブース制作を通じて、企業のブランド体験を創造します。",
};

export default function AboutPage() {
  return (
    <>
      <Header />
      <main className="about-page">
        <section className="hero about-hero" id="top">
          <div className="hero-copy">
            <p className="eyebrow">REPRESENTATIVE</p>
            <h1>代表者紹介</h1>
          </div>
        </section>
        <section className="section about-profile">
          <div className="about-profile-content">
            <h2>金 功勇（キム コウユウ）</h2>
            <p className="about-role">代表取締役 / Founder &amp; CEO</p>
            <p>大阪府大阪市を拠点に、展示会ブースの企画・デザインから製作・施工、運営までを一貫して手がける株式会社オージャストを設立。</p>
            <p>「伝えたい価値を、立ち止まりたくなる空間へ」をミッションに、東京ビッグサイト、幕張メッセ、インテックス大阪など国内外の展示会で、企業のブランド体験を空間デザインで支援しています。</p>
            <p>創業以来、工業技術・食品・ヘルスケア・エンターテインメントなど多岐にわたる業種のブース制作に携わり、出展者の目的達成と来場者の記憶に残る体験の両立を追求。</p>
          </div>
        </section>
        <section className="section about-company">
          <h2>会社概要</h2>
          <dl className="about-company-dl">
            <dt>社名</dt><dd>株式会社オージャスト</dd>
            <dt>所在地</dt><dd>大阪府大阪市東成区</dd>
            <dt>代表者</dt><dd>金 功勇</dd>
            <dt>事業内容</dt><dd>展示会ブースの企画・デザイン・製作・施工・運営</dd>
            <dt>URL</dt><dd><a href="https://www.orgiast.jp">https://www.orgiast.jp</a></dd>
          </dl>
        </section>
      </main>
      <Footer />
    </>
  );
}
