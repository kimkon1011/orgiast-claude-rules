import { CaseCard } from "@/components/CaseCard";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { HeroSection } from "@/components/HeroSection";
import { ServiceCard } from "@/components/ServiceCard";

const cases = [
  {
    number: "01",
    category: "人事・採用",
    title: "アスタミューゼ様｜関西HR EXPO",
    concept: "大阪での出展に向け、デザインから設営まで担当しました。黒いトラスの上に「SCOPE」の看板を掲げ、通路に面したカウンターには、来場者と画面を見ながら話せるように端末を配置しました。",
    tone: "cobalt" as const,
    featured: true,
  },
  {
    number: "02",
    category: "資産運用",
    title: "START様｜資産運用EXPO",
    concept: "正面のデザインでは、中央の壁に4面のモニターを組み合わせ、その前にハイテーブルとスツールを並べました。両端の木目調の格子越しにも、通路から中の様子が見えます。",
    tone: "amber" as const,
  },
  {
    number: "03",
    category: "建設技術",
    title: "アウトソーシングテクノロジー様｜i-Construction推進展2019",
    concept: "東京ビッグサイトでブースのデザインと設営を担当しました。頭上の大型モニターを囲む配置で、テーブルを挟んだ複数の来場者が同じ映像を見ながら説明を聞ける空間にしました。",
    tone: "mist" as const,
  },
];

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <HeroSection />
        <section className="section cases-section" id="cases" aria-labelledby="cases-title">
          <div className="section-header"><p className="eyebrow">SELECTED WORKS</p><h2 id="cases-title">制作実績</h2><p>関西HR EXPO、資産運用EXPO、i-Construction推進展。<br />3社のブースで、看板・映像・接客スペースの配置を比較できます。</p></div>
          <div className="case-grid">{cases.map((item) => <CaseCard key={item.number} {...item} />)}</div>
        </section>
        <span id="services" aria-hidden="true" />
        <section className="section services-section" id="service-planning-design" aria-labelledby="service-planning-design-title">
          <div className="section-header section-header-light"><p className="eyebrow">WHAT WE DO</p><h2 id="service-planning-design-title">展示会ブースの企画・デザイン</h2><p>最初に決めるのは、来場者とどこで話すかです。</p></div>
          <div className="service-grid"><ServiceCard number="01" title="企画・デザイン" titleEn="PLANNING / DESIGN" description="1〜3小間のブースでは、通路に面した幅と、同時に接客したい組数から配置を決めます。角小間は通路側に見せる面が増えるため、看板やパネルの点数も見積もりに反映します。設計確定の目安は開幕の6か月前です。" items={["小間位置と通路幅の確認", "接客スペースの配置", "看板・パネルのデザイン", "申請図面の作成"]} /></div>
        </section>
        <section className="section services-section" id="service-production-build" aria-labelledby="service-production-build-title">
          <div className="section-header section-header-light"><p className="eyebrow">WHAT WE DO</p><h2 id="service-production-build-title">展示会ブースの製作・施工</h2><p>同じ面積でも、造作と機材の選び方で費用が変わります。</p></div>
          <div className="service-grid"><ServiceCard number="02" title="製作・施工" titleEn="PRODUCTION / BUILD" description="当社のReブースでは、コンテンツ東京とマイクロウェーブ展の2件が、いずれも3m×6m（2小間相当）で50万〜100万円でした。造作の形状、素材、照明、映像機器で金額は変わります。搬入・設営・機材テストは、会場規定に合わせて開幕3日前から前日までが目安です。" items={["造作・資材の手配", "照明・映像機器の設置", "会場での設営・撤去", "再利用する部材の保管"]} /></div>
        </section>
        <section className="section services-section" id="service-operation-support" aria-labelledby="service-operation-support-title">
          <div className="section-header section-header-light"><p className="eyebrow">WHAT WE DO</p><h2 id="service-operation-support-title">展示会ブースの運営・サポート</h2><p>来場が集中する時間に合わせて、受付と説明の人員を組みます。</p></div>
          <div className="service-grid"><ServiceCard number="03" title="運営・サポート" titleEn="OPERATION / SUPPORT" description="開幕の1〜3か月前を目安に、受付・説明・商談の担当を決めます。運営費は役割ごとの人数と稼働日数から見積もります。例えば受付2名を3日間配置する場合は延べ6人日。来場が集中する時間だけ増員する案も比較します。" items={["受付・案内スタッフの手配", "交代時間の調整", "当日の進行管理", "会期後の振り返り"]} /></div>
        </section>
        <section className="about-section" id="about" aria-labelledby="about-title">
          <p className="eyebrow">OUR APPROACH</p><div><h2 id="about-title">担当者が見るのは、<br />通路からの見え方です。</h2><p>図面を読むときは、来場者が通路のどちらから来るかをたどります。人がカウンターの前に立っても商品名が読めるか。説明を聞く人が増えても、次の人が入れるか。看板の高さとテーブルの位置を決める手がかりです。</p><p className="about-stats" style={{marginTop:"1.2rem",display:"flex",gap:"1.5rem",flexWrap:"wrap"}}><span>自社施工例 <strong style={{fontSize:"1.6rem"}}>2</strong>件</span><span>間口・奥行き <strong style={{fontSize:"1.6rem"}}>3×6</strong>m</span><span>面積 <strong style={{fontSize:"1.6rem"}}>18</strong>㎡</span><span>各事例の価格帯 <strong style={{fontSize:"1.6rem"}}>50〜100</strong>万円</span></p></div>
        </section>
      </main>
      <Footer />
    </>
  );
}
