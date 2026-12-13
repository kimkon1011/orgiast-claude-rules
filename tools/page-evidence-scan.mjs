#!/usr/bin/env node
const decode = (value) => value
  .replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>');

const clean = (html) => decode(html
  .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim());

for (const url of process.argv.slice(2)) {
  try {
    const response = await fetch(url);
    const html = await response.text();
    const title = clean((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
    const headings = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
      .map((match) => clean(match[1])).filter(Boolean);
    const body = clean(html);
    console.log(JSON.stringify({
      url,
      status: response.status,
      title,
      headings,
      imageCount: [...html.matchAll(/<img\b[^>]*>/gi)].length,
      textLength: body.length,
      excerpt: body.slice(0, 2200),
    }));
  } catch (error) {
    console.log(JSON.stringify({ url, error: error.message }));
  }
}
