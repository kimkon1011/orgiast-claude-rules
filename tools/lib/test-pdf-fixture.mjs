// テスト用の最小PDFビルダ（pdf-page-check.test.mjs の構成を2段組・画像ページ対応に拡張）。
// makePdf([{ lines: [{x,y,text,size?}] } | { image: true } | { stream: '...' }]) → PDF文字列
// オブジェクト配置: 1=Catalog 2=Pages 各ページ(コンテンツ→画像(あれば)→ページ) 末尾=Font
export function makePdf(pageSpecs) {
  const fontNo = 3 + pageSpecs.reduce((n, s) => n + 2 + (s.image ? 1 : 0), 0);
  const objs = new Array(fontNo).fill(null);
  const kids = [];
  objs[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  let number = 3;
  for (const spec of pageSpecs) {
    const contentsNo = number++;
    const imageNo = spec.image ? number++ : 0;
    const pageNo = number++;
    const stream = spec.image
      ? (spec.stream ?? 'q 612 0 0 792 0 0 cm /Im1 Do Q')
      : (spec.stream ?? (spec.lines || []).map(l => `BT /F1 ${l.size || 10} Tf ${l.x} ${l.y} Td (${l.text}) Tj ET`).join('\n'));
    objs[contentsNo - 1] = { stream };
    if (imageNo) objs[imageNo - 1] = { obj: '<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 64 >>', stream: Buffer.alloc(64, 0x80) };
    const resources = spec.image
      ? `<< /Font << /F1 ${fontNo} 0 R >> /XObject << /Im1 ${imageNo} 0 R >> >>`
      : `<< /Font << /F1 ${fontNo} 0 R >> >>`;
    objs[pageNo - 1] = { obj: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources ${resources} /Contents ${contentsNo} 0 R >>` };
    kids.push(`${pageNo} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pageSpecs.length} >>`;
  objs[fontNo - 1] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${render(body)}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n `).join('\n')}\ntrailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

function render(body) {
  if (typeof body === 'string') return body;
  if (body.obj && body.stream == null) return body.obj;
  const raw = typeof body.stream === 'string' ? Buffer.from(body.stream, 'binary') : body.stream;
  if (body.obj) return `${body.obj.replace(/\/Length \d+/, `/Length ${raw.length}`)}\nstream\n${raw.toString('binary')}\nendstream`;
  return `<< /Length ${raw.length} >>\nstream\n${raw.toString('binary')}\nendstream`;
}
