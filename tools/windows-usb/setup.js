'use strict';

const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');

// Only grant access to the cashier's POS website. Never persist a pasted
// path, query or fragment, or pass anything typed here to a shell.
function posOrigin(input) {
  const value = input.trim();
  if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\s\\]/.test(value)) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.username || url.password || /[*,]|^\.|\.\./.test(url.hostname)) return null;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  return url.protocol === 'https:' || local ? url.origin : null;
}

const cafeSite = 'https://kovaisbrewcafe.com';

async function start() {
  const file = path.join(__dirname, 'POS-site.txt');
  let origin;
  if (fs.existsSync(file)) {
    origin = posOrigin(fs.readFileSync(file, 'utf8'));
    if (!origin) throw new Error('Invalid site. Delete POS-site.txt and open Start Printer.bat again.');
  } else {
    console.log('Your billing site must match the address in Chrome or Edge.');
    console.log('Only allow the billing site you trust to use this printer.');
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      while (!origin) {
        const answer = await prompt.question('Press Enter for ' + cafeSite + ' or paste your billing address > ');
        origin = answer.trim() ? posOrigin(answer) : cafeSite;
        if (!origin) console.log('Paste one complete HTTPS address from your billing site.');
      }
    } finally {
      prompt.close();
    }
    fs.writeFileSync(file, origin + '\r\n', { flag: 'wx' });
  }
  console.log('Allowed POS site', origin);
  console.log('Leave this window open while billing. Close it to stop the printer service.');
  console.log('In the same Chrome or Edge profile you use for billing, open', origin + '/settings?tab=printer');
  console.log('Click Use AT POS USB. Allow local network access if asked. Look for Direct USB.');
  console.log('If a bill is waiting, Print directly sends that one receipt.');
  console.log('Older app? Use Set up POS-58 USB, select Match browser receipt and Save.');
  console.log('BROWSER TEST or a Chrome print dialog means the app is still using browser printing.');
  process.env.ALLOWED_ORIGINS = origin;
  process.env.PORT = '9123';
  require('./print-bridge/bridge.js');
}

if (require.main === module) {
  start().catch(error => {
    console.error('Cannot start the printer service.', error.message);
    console.error('Extract the entire ZIP to a folder you can write to, then open Start Printer.bat.');
    process.exitCode = 1;
  });
}

module.exports = { posOrigin };
