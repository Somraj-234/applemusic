// Swaps the placeholder site URL for the real one before deploying.
// Usage:  node scripts/set-site-url.js https://your-domain.com
const fs = require('fs');
const path = require('path');

const PLACEHOLDER = 'https://example.com';
const FILES = ['index.html', 'guide.html', 'robots.txt', 'sitemap.xml', 'llms.txt', 'llms-full.txt'];

const url = (process.argv[2] || '').replace(/\/+$/, '');
if (!/^https:\/\/[^/\s]+$/.test(url)) {
  console.error('Give the site origin, for example: node scripts/set-site-url.js https://colors.somraj.net');
  process.exit(1);
}

const root = path.join(__dirname, '..');
for (const name of FILES) {
  const file = path.join(root, name);
  const text = fs.readFileSync(file, 'utf8');
  const count = text.split(PLACEHOLDER).length - 1;
  fs.writeFileSync(file, text.replaceAll(PLACEHOLDER, url));
  console.log(`${name}: ${count} replaced`);
}
