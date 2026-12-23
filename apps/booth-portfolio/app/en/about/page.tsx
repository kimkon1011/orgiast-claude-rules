import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "About Our Founder | ORGIAST INC.",
  description: "Meet Kim Kouyu, Founder and CEO of ORGIAST INC., creating memorable brand experiences through exhibition booth design and construction.",
};

export default function EnAboutPage() {
  return (
    <>
      <Header lang="en" />
      <main className="about-page">
        <section className="hero about-hero" id="top">
          <div className="hero-copy">
            <p className="eyebrow">REPRESENTATIVE</p>
            <h1>About Our Founder</h1>
          </div>
        </section>
        <section className="section about-profile">
          <div className="about-profile-content">
            <h2>Kim Kouyu</h2>
            <p className="about-role">Founder &amp; CEO</p>
            <p>Based in Osaka, Japan, Kim Kouyu founded ORGIAST INC. to provide end-to-end exhibition booth planning, design, production, construction, and operations.</p>
            <p>Guided by the mission “Turn the value you want to share into a space people want to stop for,” he helps companies create brand experiences at venues including Tokyo Big Sight, Makuhari Messe, and Intex Osaka.</p>
            <p>Since founding the company, he has led booth projects across industrial technology, food, healthcare, entertainment, and other sectors, balancing exhibitors&apos; business goals with memorable visitor experiences.</p>
          </div>
        </section>
        <section className="section about-company">
          <h2>Company Overview</h2>
          <dl className="about-company-dl">
            <dt>Company</dt><dd>ORGIAST INC.</dd>
            <dt>Location</dt><dd>Higashinari-ku, Osaka, Japan</dd>
            <dt>Representative</dt><dd>Kim Kouyu</dd>
            <dt>Services</dt><dd>Exhibition booth planning, design, production, construction, and operations</dd>
            <dt>Website</dt><dd><a href="https://www.orgiast.jp">https://www.orgiast.jp</a></dd>
          </dl>
        </section>
      </main>
      <Footer />
    </>
  );
}
