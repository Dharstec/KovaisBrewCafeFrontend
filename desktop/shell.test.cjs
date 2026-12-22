'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appPath, serve, trusted } = require('./shell.cjs');

test('cold starts, settings tabs and deep links use the same desktop app', () => {
  for (const route of ['/', '/billing', '/day-close', '/reports/', '/settings?tab=printer', '/reset-password?token=sample']) {
    assert.equal(appPath('kbc://app' + route), 'index.html');
  }
  assert.equal(appPath('kbc://app/assets/menu/coffee.svg'), 'assets/menu/coffee.svg');
  assert.equal(appPath('kbc://app/styles-123.css?v=2'), 'styles-123.css');
});

test('the desktop protocol serves only app resources and refuses writes', async () => {
  const handler = serve(__dirname);
  for (const path of ['file:///tmp/a', 'kbc://other/', 'https://app/', 'kbc://app:123/', 'kbc://u:p@app/',
    'kbc://app/%2Ffoo.js', 'kbc://app/..%5Cmain.cjs', 'kbc://app/.env', 'kbc://app/raw-print.ps1',
    'kbc://app/extra/../main.cjs', 'kbc://app/package.json', 'kbc://app/unknown/not-here.png']) {
    assert.equal((await handler({ url: path, method: 'GET' })).status, 404);
  }
  const url = 'kbc://app/icon.png';
  assert.equal((await handler({ url, method: 'POST' })).status, 404);
  const icon = await handler({ url, method: 'GET' });
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('Content-Type'), 'image/png');
  assert.match(icon.headers.get('Content-Security-Policy'), /script-src 'self';/);
});

test('only the current till main frame may submit a USB job', () => {
  const senderFrame = { url: 'kbc://app/completed' };
  const sender = { mainFrame: senderFrame };
  const win = { webContents: sender, isDestroyed: () => false };
  const event = { sender, senderFrame };
  assert.equal(trusted(event, win), true);
  assert.equal(trusted({ sender, senderFrame: { ...senderFrame } }, win), false);
  assert.equal(trusted({ sender: {}, senderFrame }, win), false);
  assert.equal(trusted(event, null), false);
  assert.equal(trusted(event, { ...win, isDestroyed: () => true }), false);
  senderFrame.url = 'https://example.org/';
  assert.equal(trusted(event, win), false);
});
