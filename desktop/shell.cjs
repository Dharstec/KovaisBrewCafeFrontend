'use strict';
const path = require('node:path');
const { readFile } = require('node:fs/promises');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.ico': 'image/x-icon'
};
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:", "font-src 'self'",
  "connect-src 'self' https://kovaisbrewcafe.dharstec.com http://127.0.0.1:9123 http://localhost:9123",
  "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'none'"
].join('; ');

function appPath(input) {
  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.protocol !== 'kbc:' || url.host !== 'app' || url.username || url.password) return null;
  // A route refresh must load the SPA, never an SSR snapshot or a file outside the UI.
  if (/^\/(?:[a-z-]+\/?)?$/.test(url.pathname)) return 'index.html';
  if (!/^\/(?:[\w-]+\/)*[\w-]+\.[a-z0-9]+$/.test(url.pathname)) return null;
  return TYPES[path.extname(url.pathname)] ? url.pathname.slice(1) : null;
}

function serve(root) {
  return async ({ url, method }) => {
    const file = appPath(url);
    if (!file || method !== 'GET') return new Response(null, { status: 404 });
    try {
      const content = await readFile(path.join(root, file));
      return new Response(content, { headers: {
        'Content-Type': TYPES[path.extname(file)], 'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store'
      } });
    } catch { return new Response(null, { status: 404 }); }
  };
}

function trusted(event, win) {
  return !!win && !win.isDestroyed() && event.sender === win.webContents &&
    !!event.senderFrame && event.senderFrame === win.webContents.mainFrame &&
    appPath(event.senderFrame.url) === 'index.html';
}

module.exports = { appPath, serve, trusted };
