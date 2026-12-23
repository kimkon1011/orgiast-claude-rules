import { company } from "./content";

export const documents = [
  { title: "トップページ", url: "/", description: "東京・大阪の展示会ブース制作サービスと制作実績" },
  { title: "代表者紹介", url: "/about", description: `${company.representative}代表取締役の経歴と会社概要` },
  { title: "English Home", url: "/en", description: "Exhibition booth design and construction services in Tokyo and Osaka" },
  { title: "About Our Founder", url: "/en/about", description: `${company.representativeEn}, Founder & CEO, and company overview` },
] as const;

export function renderLlms(): string {
  const links = documents.map(({ title, url, description }) => `- [${title}](${url}): ${description}`).join("\n");

  return `# ${company.name} / ${company.nameEn}\n\n${company.services}\n\n## Documents\n\n${links}\n`;
}
