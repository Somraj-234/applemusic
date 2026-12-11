// Builds llms-full.txt: the guide as plain Markdown, for AI agents and crawlers.
// Run after editing guide.html:  node scripts/build-llms-full.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'guide.html'), 'utf8');
const siteUrl = html.match(/<link rel="canonical" href="([^"]+)\/guide\.html">/)[1];

const decode = (text) =>
  text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ');

function absolute(href) {
  if (/^https?:/.test(href)) return href;
  if (href.startsWith('#')) return `${siteUrl}/guide.html${href}`;
  return `${siteUrl}/${href}`;
}

/** Inline HTML to Markdown: links, code, bold, italics, sub/superscripts. */
function inline(fragment) {
  return decode(
    fragment
      .replace(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, (_, href, text) => `[${inline(text)}](${absolute(href)})`)
      .replace(/<code>([\s\S]*?)<\/code>/g, '`$1`')
      .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/g, '**$2**')
      .replace(/<(em|var)[^>]*>([\s\S]*?)<\/\1>/g, '$2')
      .replace(/<sub>([\s\S]*?)<\/sub>/g, '_$1')
      .replace(/<sup>([\s\S]*?)<\/sup>/g, '^$1')
      .replace(/<br\s*\/?>/g, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function table(tableHtml) {
  const rows = [...tableHtml.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...row[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((cell) => inline(cell[1]).replace(/\|/g, '\\|')),
  );
  if (rows.length === 0 || rows.every((r) => r.length === 0)) return '';
  const caption = tableHtml.match(/<caption>([\s\S]*?)<\/caption>/);
  const lines = rows.filter((r) => r.length).map((r) => `| ${r.join(' | ')} |`);
  lines.splice(1, 0, `|${' --- |'.repeat(rows[0].length)}`);
  return `${caption ? `${inline(caption[1])}:\n\n` : ''}${lines.join('\n')}`;
}

const article = html.match(/<main class="article">([\s\S]*?)<\/main>/)[1]
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<figure[\s\S]*?<\/figure>/g, '') // figures are drawn from the reader's own image; text describes them
  .replace(/<p class="figure-note">[\s\S]*?<\/p>/g, '')
  .replace(/<p class="note"[\s\S]*?<\/p>/g, '');

const blocks = [];
const pattern = /<(h1|h2|h3|p|ol|ul|table)\b[^>]*>([\s\S]*?)<\/\1>/g;
for (const [, tag, body] of article.matchAll(pattern)) {
  if (tag === 'h1') blocks.push(`# ${inline(body)}`);
  else if (tag === 'h2') blocks.push(`## ${inline(body)}`);
  else if (tag === 'h3') blocks.push(`### ${inline(body)}`);
  else if (tag === 'p') blocks.push(inline(body));
  else if (tag === 'table') blocks.push(table(body));
  else {
    const items = [...body.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m, i) => `${tag === 'ol' ? `${i + 1}.` : '-'} ${inline(m[1])}`);
    blocks.push(items.join('\n'));
  }
}

const header = [
  '# Dominant Colors: how Apple Music picks background colors from album art (full guide)',
  '',
  `> Source: ${siteUrl}/guide.html · Interactive tool: ${siteUrl}/ · Author: Somraj (https://somraj.net) · Not affiliated with Apple.`,
  '> Example numbers below come from a generated sample image; the live page recomputes them for any uploaded cover.',
  '',
].join('\n');

fs.writeFileSync(path.join(root, 'llms-full.txt'), `${header}\n${blocks.filter(Boolean).join('\n\n')}\n`);
console.log(`llms-full.txt written (${blocks.length} blocks)`);
