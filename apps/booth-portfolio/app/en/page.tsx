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
    category: "HUMAN RESOURCES",
    title: "Astamuse at HR EXPO Kansai",
    concept: "We designed and built the Osaka booth with a SCOPE sign above a black truss frame. Screens on the aisle counters let visitors and staff look at the same information as they talked.",
    tone: "cobalt" as const,
    featured: true,
  },
  {
    number: "02",
    category: "FINANCIAL SERVICES",
    title: "START at Asset Management Expo",
    concept: "Our design grouped four screens on the central wall, with high tables and stools in front. Slatted wood-effect panels framed both ends while keeping the interior visible from the aisle.",
    tone: "amber" as const,
  },
  {
    number: "03",
    category: "CONSTRUCTION TECHNOLOGY",
    title: "Outsourcing Technology at i-Construction Expo 2019",
    concept: "We designed and built the booth at Tokyo Big Sight. A large overhead screen gave visitors gathered around the table a shared view of the presentation.",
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
            <p>Three exhibitors, three different ways to meet visitors.<br />Compare how each booth uses signs, screens and seating.</p>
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
            <p>Where will the first conversation take place?</p>
          </div>
          <div className="service-grid">
            <ServiceCard number="01" title="Planning & Design" titleEn="PLANNING / DESIGN" description="For booths of one to three units, we start with the aisle frontage and the number of conversations you want to host at once. A corner position can require extra signs and panels on a second side. We aim to finalize the design six months before opening." items={["Site and aisle review", "Meeting areas", "Signs and graphics", "Drawings for show approval"]} />
          </div>
        </section>
        <section className="section services-section" id="service-production-build" aria-labelledby="en-service-production-build-title">
          <div className="section-header section-header-light">
            <p className="eyebrow">WHAT WE DO</p>
            <h2 id="en-service-production-build-title">Exhibition Booth Production &amp; Construction</h2>
            <p>Materials and equipment can change the cost of the same floor plan.</p>
          </div>
          <div className="service-grid">
            <ServiceCard number="02" title="Production & Construction" titleEn="PRODUCTION / BUILD" description="Our 3 × 6 m ReBooth projects at CONTENT TOKYO and the Microwave Exhibition each fell in the ¥500,000–¥1,000,000 range. Custom structures, materials, lighting and screens affect the quote. We plan delivery, setup and equipment tests for the last three days before opening, subject to venue access." items={["Fabrication and materials", "Lighting and AV installation", "Setup and dismantling", "Storage for reuse"]} />
          </div>
        </section>
        <section className="section services-section" id="service-operation-support" aria-labelledby="en-service-operation-support-title">
          <div className="section-header section-header-light">
            <p className="eyebrow">WHAT WE DO</p>
            <h2 id="en-service-operation-support-title">Exhibition Booth Operation &amp; Support</h2>
            <p>We plan reception and product demonstrations around peak traffic.</p>
          </div>
          <div className="service-grid">
            <ServiceCard number="03" title="Operation & Support" titleEn="OPERATION / SUPPORT" description="We plan staffing one to three months before opening. We price each role by headcount and days worked. Two receptionists for three days add up to six staff-days. We also compare the cost of adding a second person only during peak hours." items={["Reception and visitor guidance", "Shift planning", "Show management", "Post-show review"]} />
          </div>
        </section>

        {/* ── About ── */}
        <section className="about-section" id="about" aria-labelledby="en-about-title">
          <p className="eyebrow">OUR APPROACH</p>
          <div>
            <h2 id="en-about-title">What can visitors see<br />from the aisle?</h2>
            <p>We trace the approach from both directions. Can visitors still read the product name when a group gathers at the counter?<br /><br />Can the next visitor step inside during a presentation? Those sightlines and paths guide the height of the signs and the placement of tables.</p>
            <p className="about-stats" style={{marginTop:"1.2rem",display:"flex",gap:"1.5rem",flexWrap:"wrap"}}>
              <span><strong style={{fontSize:"1.6rem"}}>2</strong> ReBooth projects</span>
              <span><strong style={{fontSize:"1.6rem"}}>3 × 6</strong> m each</span>
              <span><strong style={{fontSize:"1.6rem"}}>18</strong> m² each</span>
              <span><strong style={{fontSize:"1.6rem"}}>¥500k–1m</strong> per project</span>
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
