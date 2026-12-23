import { CaseCard } from "@/components/CaseCard";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { HeroSection } from "@/components/HeroSection";
import { ServiceCard } from "@/components/ServiceCard";

const cases = [
  { number: "01", category: "INDUSTRIAL TECHNOLOGY", title: "技術の精度を、空間の輪郭に。", concept: "構造体と光のラインで、製品が持つ精密さと先進性を可視化。", tone: "cobalt" as const, featured: true },
  { number: "02", category: "FOOD & LIFESTYLE", title: "素材の温度が伝わる、ひらかれた場。", concept: "自然な質感と回遊しやすい動線で、会話が生まれるブースへ。", tone: "amber" as const },
  { number: "03", category: "HEALTHCARE", title: "安心を、静かな余白で伝える。", concept: "清潔感のある色彩とサイン計画で、情報をわかりやすく整理。", tone: "mist" as const },
];

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <HeroSection />
        <section className="section cases-section" id="cases" aria-labelledby="cases-title">
          <div className="section-header"><p className="eyebrow">SELECTED WORKS</p><h2 id="cases-title">制作実績</h2><p>目的も、会場も、伝えるべき価値も違う。<br />一つひとつに、最適な答えを設計します。</p></div>
          <div className="case-grid">{cases.map((item) => <CaseCard key={item.number} {...item} />)}</div>
        </section>
        <span id="services" aria-hidden="true" />
        <section className="section services-section" id="service-planning-design" aria-labelledby="service-planning-design-title">
          <div className="section-header section-header-light"><p className="eyebrow">WHAT WE DO</p><h2 id="service-planning-design-title">展示会ブースの企画・デザイン</h2><p>出展目的と来場者像を整理し、成果につながる空間体験を設計します。</p></div>
          <div className="service-grid"><ServiceCard number="01" title="企画・デザイン" titleEn="PLANNING / DESIGN" description="出展目的と来場者像を整理し、成果につながる空間体験を設計します。" items={["コンセプト設計", "空間・グラフィックデザイン", "導線・サイン計画"]} /></div>
        </section>
        <section className="section services-section" id="service-production-build" aria-labelledby="service-production-build-title">
          <div className="section-header section-header-light"><p className="eyebrow">WHAT WE DO</p><h2 id="service-production-build-title">展示会ブースの製作・施工</h2><p>図面から資材、会場施工まで。品質・安全・コストを一貫して管理します。</p></div>
          <div className="service-grid"><ServiceCard number="02" title="製作・施工" titleEn="PRODUCTION / BUILD" description="図面から資材、会場施工まで。品質・安全・コストを一貫して管理します。" items={["設計・製作管理", "会場施工・撤去", "電気・映像・備品手配"]} /></div>
        </section>
        <section className="section services-section" id="service-operation-support" aria-labelledby="service-operation-support-title">
          <div className="section-header section-header-light"><p className="eyebrow">WHAT WE DO</p><h2 id="service-operation-support-title">展示会ブースの運営・サポート</h2><p>会期中の運営から終了後の振り返りまで、現場に寄り添って支えます。</p></div>
          <div className="service-grid"><ServiceCard number="03" title="運営・サポート" titleEn="OPERATION / SUPPORT" description="会期中の運営から終了後の振り返りまで、現場に寄り添って支えます。" items={["運営スタッフ手配", "当日進行・現場対応", "次回出展への改善提案"]} /></div>
        </section>
        <section className="about-section" id="about" aria-labelledby="about-title">
          <p className="eyebrow">OUR APPROACH</p><div><h2 id="about-title">つくるのは、<br />ブースだけではありません。</h2><p>来場者が足を止め、会話が始まり、ブランドを記憶する。その一連の体験を、空間・グラフィック・運営のすべてから設計します。</p></div>
        </section>
      </main>
      <Footer />
    </>
  );
}
