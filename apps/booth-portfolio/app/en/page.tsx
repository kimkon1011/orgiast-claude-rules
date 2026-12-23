import type { Metadata } from "next";
import { CaseCard } from "@/components/CaseCard";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { ServiceCard } from "@/components/ServiceCard";
import { siteMetadata } from "./metadata";

export const metadata: Metadata = siteMetadata;

const enCases = [
  {
    number: "01",
    category: "INDUSTRIAL TECHNOLOGY",
    title: "Where precision meets spatial design.",
    concept: "ORGIAST turned the client's precision engineering into an immersive experience—structural lines and LED lighting framing every product detail.",
    tone: "cobalt" as const,
    featured: true,
  },
  {
    number: "02",
    category: "FOOD & LIFESTYLE",
    title: "Warmth you can feel through the materials.",
    concept: "Natural textures and an open floor plan that invites conversation. A booth designed for engagement, not just display.",
    tone: "amber" as const,
  },
  {
    number: "03",
    category: "HEALTHCARE",
    title: "Trust, communicated through quiet space.",
    concept: "Clean palettes and clear signage guide visitors naturally. ORGIAST designed every detail for clarity and calm.",
    tone: "mist" as const,
  },
];

export default function EnHomePage() {
  return (
    <>
      <Header lang="en" />
      <main>
        {/* ── Hero ── */}
        <section className="hero" id="top" aria-labelledby="en-hero-title">
          <div className="hero-grid" aria-hidden="true" />
          <div className="hero-copy">
            <p className="eyebrow">
              <span>EXHIBITION BOOTH DESIGN</span>
              <span>OSAKA / TOKYO</span>
            </p>
            <h1 id="en-hero-title">Exhibition Booth Design &amp; Construction Tokyo &amp; Osaka | ORGIAST INC.</h1>
            <p className="hero-description">
              Exhibition booth design, construction, and on-site operations.
              <br />
              One team, end-to-end—from concept to show floor.
            </p>
            <a className="text-link" href="#cases">
              View our work <span aria-hidden="true">↓</span>
            </a>
          </div>
          <div className="hero-visual" aria-label="Abstract exhibition booth spatial visualization">
            <div className="booth-frame frame-back" />
            <div className="booth-frame frame-front" />
            <div className="booth-panel">
              <span>IDEA</span>
              <strong>TO</strong>
              <span>SPACE</span>
            </div>
            <div className="hero-index">
              <span>01</span>
              <span>2026</span>
            </div>
          </div>
        </section>

        {/* ── Cases (selected works) ── */}
        <section className="section cases-section" id="cases" aria-labelledby="en-cases-title">
          <div className="section-header">
            <p className="eyebrow">SELECTED WORKS</p>
            <h2 id="en-cases-title">Our Booth Portfolio</h2>
            <p>Every exhibition has a different goal, venue, and story to tell.<br />We engineer the right answer for each one.</p>
          </div>
          <div className="case-grid">
            {enCases.map((item) => <CaseCard key={item.number} {...item} />)}
          </div>
        </section>

        {/* ── Services ── */}
        <span id="services" aria-hidden="true" />
        <section className="section services-section" id="service-planning-design" aria-labelledby="en-service-planning-design-title">
          <div className="section-header section-header-light">
            <p className="eyebrow">WHAT WE DO</p>
            <h2 id="en-service-planning-design-title">Exhibition Booth Planning &amp; Design</h2>
            <p>We clarify your exhibition goals and visitor profile, then design an experience that drives results.</p>
          </div>
          <div className="service-grid">
            <ServiceCard number="01" title="Planning & Design" titleEn="PLANNING / DESIGN" description="We clarify your exhibition goals and visitor profile, then design an experience that drives results." items={["Concept Design", "Spatial & Graphic Design", "Traffic Flow & Signage Planning"]} />
          </div>
        </section>
        <section className="section services-section" id="service-production-build" aria-labelledby="en-service-production-build-title">
          <div className="section-header section-header-light">
            <p className="eyebrow">WHAT WE DO</p>
            <h2 id="en-service-production-build-title">Exhibition Booth Production &amp; Construction</h2>
            <p>From blueprints to materials to on-site build. Quality, safety, and cost managed end-to-end.</p>
          </div>
          <div className="service-grid">
            <ServiceCard number="02" title="Production & Construction" titleEn="PRODUCTION / BUILD" description="From blueprints to materials to on-site build. Quality, safety, and cost managed end-to-end." items={["Design & Production Management", "On-Site Setup & Dismantling", "Electrical, AV & Equipment Coordination"]} />
          </div>
        </section>
        <section className="section services-section" id="service-operation-support" aria-labelledby="en-service-operation-support-title">
          <div className="section-header section-header-light">
            <p className="eyebrow">WHAT WE DO</p>
            <h2 id="en-service-operation-support-title">Exhibition Booth Operation &amp; Support</h2>
            <p>From show-floor operations to post-event review—we stay with you through the entire exhibition lifecycle.</p>
          </div>
          <div className="service-grid">
            <ServiceCard number="03" title="Operation & Support" titleEn="OPERATION / SUPPORT" description="From show-floor operations to post-event review—we stay with you through the entire exhibition lifecycle." items={["On-Site Staff Coordination", "Daily Operations & Troubleshooting", "Post-Event Analysis & Improvement"]} />
          </div>
        </section>

        {/* ── About ── */}
        <section className="about-section" id="about" aria-labelledby="en-about-title">
          <p className="eyebrow">OUR APPROACH</p>
          <div>
            <h2 id="en-about-title">We don&apos;t just build booths.<br />We build experiences.</h2>
            <p>
              ORGIAST INC. is a Japan-based exhibition booth design and construction company
              serving clients at Tokyo Big Sight, Makuhari Messe, Intex Osaka, and beyond.
              We integrate spatial design, graphic communication, and on-site operations
              to create booths that stop visitors, start conversations, and build brand memory.
              <br /><br />
              Founded in Osaka. Active across Japan. Ready for your next exhibition.
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
