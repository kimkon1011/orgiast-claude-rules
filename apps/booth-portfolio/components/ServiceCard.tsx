type ServiceCardProps = {
  number: string;
  title: string;
  titleEn: string;
  description: string;
  items: string[];
};

export function ServiceCard({ number, title, titleEn, description, items }: ServiceCardProps) {
  return (
    <article className="service-card">
      <div className="service-heading"><span>{number}</span><p>{titleEn}</p></div>
      <h3>{title}</h3>
      <p className="service-description">{description}</p>
      <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </article>
  );
}
