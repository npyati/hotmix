/**
 * The frame every Instruments page shares, static or rendered by the Worker:
 * the head, the running header (the HOT MIX wordmark, linking home, and
 * Section 2, Instruments) and the foot with the licence published
 * instruments carry.
 */

export const escapeHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const LICENCE = 'https://creativecommons.org/licenses/by/4.0/';

export const head = (title, description, url) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="https://play.hotmix.studio/og.png">
  <meta property="og:url" content="${escapeHtml(url)}">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="icon" type="image/png" href="/favicon.png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="preload" as="font" type="font/woff2" crossorigin href="/fonts/inter-latin-400-normal.woff2">
  <link rel="preload" as="font" type="font/woff2" crossorigin href="/fonts/inter-latin-700-normal.woff2">
  <link rel="stylesheet" href="/site.css">
</head>
<body>
  <div class="page">`;

export const running = (no) => `
    <header class="running rule-heavy">
      <a class="mark" href="/"><img src="/hotmix.svg" alt="HOT MIX" width="122" height="24"></a>
      <span class="muted">Section 2, Instruments</span>
      <span class="mono">${escapeHtml(no)}</span>
    </header>`;

export const foot = `
    <footer class="running rule-heavy foot">
      <a class="mono" href="/i/">hotmix.studio/i</a>
      <span>Published instruments are shared under <a class="under" href="${LICENCE}">CC BY 4.0</a>: copy and change them; credit travels in the <span class="mono">#&nbsp;from</span> line.</span>
      <a class="mono" href="/publish">publish</a>
    </footer>
  </div>
</body>
</html>
`;
