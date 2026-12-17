// Builds profile/preview.html from README.md (light and dark side by side, at GitHub's README width)
// and serves the repo at http://localhost:8080/profile/preview.html. Run: node profile/preview.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

// Pick one theme by dropping the <source> and pointing <img> at that theme's file.
const forTheme = (mode) =>
  readme
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<source[^>]*>/g, '')
    .replace(/src="profile\/cards\/([^"]+)-light\.svg"/g, `src="cards/$1-${mode}.svg"`);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Profile cards preview</title>
<meta name="claude:search" content="A preview of an animated GitHub profile README made of square-grid SVG cards, shown in light and dark themes side by side at GitHub's README width. It resembles the GitHub contribution graph. The cards loop through build, hold and clear animations.">
<style>
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;background:#e9edf2}
  header{padding:16px 24px;font-size:14px;color:#57606a}
  main{display:flex;flex-wrap:wrap;gap:24px;justify-content:center;padding:0 24px 40px}
  .readme{width:830px;box-sizing:border-box;padding:32px;border-radius:8px;border:1px solid}
  .readme p{margin:0 0 16px}
  .readme img{max-width:100%;vertical-align:middle}
  .light{background:#fff;border-color:#d0d7de}
  .dark{background:#0d1117;border-color:#30363d}
  h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;margin:0 0 16px}
  .light h2{color:#57606a}.dark h2{color:#8b949e}
</style>
</head>
<body>
<header>README preview at GitHub's content width (830px). Cards loop every 12 seconds.</header>
<main>
  <section class="readme light"><h2>Light</h2>${forTheme('light')}</section>
  <section class="readme dark"><h2>Dark</h2>${forTheme('dark')}</section>
</main>
</body>
</html>
`;
fs.writeFileSync(path.join(HERE, 'preview.html'), html);
console.log('preview: wrote profile/preview.html');

if (!process.argv.includes('--no-serve')) {
  const types = { '.html': 'text/html', '.svg': 'image/svg+xml', '.md': 'text/markdown', '.json': 'application/json' };
  const port = Number(process.env.PORT) || 8080;
  http
    .createServer((req, res) => {
      const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const file = path.join(ROOT, url === '/' ? 'profile/preview.html' : url);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404).end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    })
    .listen(port, () => console.log(`preview: http://localhost:${port}/profile/preview.html`));
}
