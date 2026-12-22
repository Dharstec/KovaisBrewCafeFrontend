'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const extract = require('extract-zip');

// Build from the same production assets as the site. Use a fresh directory to
// keep obsolete lazy chunks and previous deployments out of the installer.
async function prepare() {
  const dist = path.resolve(__dirname, '../dist/kovais-brew-frontend');
  const web = path.join(dist, 'browser');
  const target = path.join(__dirname, 'bundle');
  const index = await fs.readFile(path.join(web, 'index.html'), 'utf8');
  if (!index.includes('<app-root') || !index.includes('main-')) {
    throw new Error('Run the production frontend build before packaging.');
  }
  await fs.rm(target, { recursive: true, force: true });
  const ui = path.join(target, 'ui');
  await fs.mkdir(ui, { recursive: true });
  for (const name of await fs.readdir(web)) {
    if (!/^(?:assets|media|favicon\.ico|(?:main|chunk|polyfills|styles)-[\w-]+\.(?:js|css))$/.test(name)) continue;
    await fs.cp(path.join(web, name), path.join(ui, name), { recursive: true });
  }
  await fs.copyFile(path.join(dist, '3rdpartylicenses.txt'), path.join(target, '3rdpartylicenses.txt'));
  // No inline JavaScript, service worker or browser installation prompt in Electron.
  const html = index.replace(/<link rel="manifest"[^>]*>/, '')
    .replace(/ media="print" onload="this.media='all'"/g, '')
    .replace(/<script>([\s\S]*?)<\/script>/, '<script src="theme.js"></script>');
  const theme = index.match(/<script>([\s\S]*?)<\/script>/);
  if (!theme || /<script>|\sonload=/i.test(html)) throw new Error('Check the desktop startup template.');
  await fs.writeFile(path.join(ui, 'theme.js'), theme[1]);
  await fs.writeFile(path.join(ui, 'index.html'), html);

  // Reuse the raw spooler shipped in the checked-in Windows kit, including on
  // a clean checkout without the backend repository.
  const kit = path.join(ui, 'assets', 'Windows-USB.zip');
  const temp = path.join(target, 'kit');
  await extract(kit, { dir: temp });
  await fs.copyFile(path.join(temp, 'print-bridge/windows/raw-print.ps1'), path.join(target, 'raw-print.ps1'));
  await fs.rm(temp, { recursive: true, force: true });
  await fs.unlink(kit);
}
prepare().catch(err => { console.error(err); process.exitCode = 1; });
