'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline/promises');
const { execFileSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');

const script = path.join(__dirname, 'print-bridge', 'windows', 'raw-print.ps1');
const query = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
  "$printers = @(Get-Printer | Where-Object { $_.Type -eq 'Local' -and $_.PortName -match '^USB\\d+:?$' } | ForEach-Object {",
  '  [pscustomobject]@{ name = $_.Name; port = $_.PortName; status = $_.PrinterStatus.ToString(); jobs = @(Get-PrintJob -PrinterObject $_).Count }',
  '})',
  'ConvertTo-Json -InputObject $printers -Compress'
].join('\n');

function powershell(args) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', ...args], {
    encoding: 'utf8', timeout: 30000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
  });
}

function findPrinter(run) {
  let printers;
  try {
    printers = JSON.parse(run(['-Command', query]));
    if (!Array.isArray(printers)) throw new Error();
  } catch {
    throw new Error('Cannot read the Windows print queues. Run Check Printer.bat.');
  }
  // Match the till's POS-58 selection. Never fall back to the Windows default.
  const matches = printers.filter(p => /^USB\d+:?$/i.test(p.port) &&
    /\b(?:(?:AT[- _]*)?POS[- _]*H?|HOP[- _]*H)58(?:BT)?\b/i.test(p.name));
  if (matches.length !== 1) {
    throw new Error('The check needs exactly one POS-58 on a USB port. Run Check Printer.bat.');
  }
  const p = matches[0];
  if (typeof p.name !== 'string' || /^-|[\\\x00-\x1f]/.test(p.name)) {
    throw new Error('Check the local POS-58 printer name in Windows.');
  }
  return p;
}

function requireIdle(p) {
  if (!/^(Normal|Idle|Ready|0)$/i.test(p.status) || p.jobs !== 0) {
    throw new Error('The POS-58 must be ready with no pending jobs. Check the Windows queue.');
  }
}

// No feed between jobs. Advance only after B so both marks can clear the blade.
// Each square in the label is three printer dots wide and three dots high.
function labelBytes(letter) {
  const usb = [
    '#   #  #### #### ', '#   # #     #   #', '#   # #     #   #',
    '#   #  ###  #### ', '#   #     # #   #', '#   #     # #   #', ' ###  ####  #### '
  ];
  const suffix = letter === 'A'
    ? [' ### ', '#   #', '#   #', '#####', '#   #', '#   #', '#   #']
    : ['#### ', '#   #', '#   #', '#### ', '#   #', '#   #', '#### '];
  const dots = Buffer.alloc(48 * 21);
  for (let y = 0; y < 21; y++) {
    const row = Math.floor(y / 3);
    const text = usb[row] + '   ' + suffix[row];
    const left = Math.floor((384 - text.length * 3) / 2);
    for (let x = 0; x < text.length * 3; x++) {
      if (text[Math.floor(x / 3)] === '#') {
        const dot = left + x;
        dots[y * 48 + (dot >> 3)] |= 0x80 >> (dot & 7);
      }
    }
  }
  return Buffer.concat([
    Buffer.from([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 48, 0, 21, 0]),
    dots, letter === 'B' ? Buffer.from([0x1b, 0x64, 3]) : Buffer.alloc(0)
  ]);
}

async function checkGap(run, confirm, pause = wait) {
  const printer = findPrinter(run);
  requireIdle(printer);
  const answer = await confirm('Print two short labels on ' + printer.name + ' (' + printer.port +
    ')? Type PRINT and press Enter to continue, or press Enter to cancel > ');
  if (answer.trim().toUpperCase() !== 'PRINT') return false;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbc-gap-'));
  try {
    // Separate spooler jobs reproduce the boundary between two consecutive bills.
    for (const letter of ['A', 'B']) {
      let current = findPrinter(run);
      if (letter === 'B' && current.name === printer.name && current.port === printer.port &&
          current.jobs === 1 && /^(Normal|Idle|Ready|Printing|Processing|0)$/i.test(current.status)) {
        // Windows may acknowledge A before it leaves the spooler. Only poll status.
        await pause(1500);
        current = findPrinter(run);
      }
      if (current.name !== printer.name || current.port !== printer.port) {
        throw new Error('The USB printer changed. Check the Windows queue.');
      }
      requireIdle(current);
      const file = path.join(dir, letter + '.bin');
      fs.writeFileSync(file, labelBytes(letter), { flag: 'wx' });
      let result;
      try {
        result = run(['-ExecutionPolicy', 'Bypass', '-File', script, '-PrinterName', printer.name, '-Path', file]);
      } catch {
        // A timeout can occur after the spooler accepts the job. Never resend.
      }
      if (result?.trim() !== 'ok') {
        throw new Error('Windows did not confirm USB ' + letter + '. Check the queue before trying again.');
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return true;
}

async function main() {
  if (process.platform !== 'win32' || !process.stdin.isTTY || !fs.existsSync(script)) {
    throw new Error('Extract the full kit on the Windows billing PC and open Check Gap.bat.');
  }
  console.log('USB A and USB B should touch. Only B advances three lines to reveal the labels.');
  const sent = await checkGap(powershell, async question => {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    try { return await prompt.question(question); }
    finally { prompt.close(); }
  });
  if (!sent) return console.log('Cancelled. No labels sent.');
  console.log('Windows accepted both jobs. Check the space between USB A and USB B.');
  console.log('Small gap? Select Use AT POS USB in Settings > Printer.');
  console.log('Large gap or missing label? Stop and check the Windows queue and START-HERE.txt.');
}

if (require.main === module) {
  main().catch(error => {
    console.error('Check stopped.', error.message);
    process.exitCode = 1;
  });
}

module.exports = { checkGap };
