'use strict';

// Main process only. The renderer selects a Windows queue and supplies ESC/POS
// receipt bytes. Executables, scripts, temp files and job limits live here.
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const LIST = "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false); " +
  "Get-Printer | Select-Object Name, DriverName, PortName, @{Name='PrinterStatus';Expression={$_.PrinterStatus.ToString()}} | ConvertTo-Json -Compress";
const FAULT = /Offline|Paused|PaperOut|PaperJam|DoorOpen|Error|NotAvailable|UserIntervention|PendingDeletion|PaperProblem|OutputBinFull|NoToner|OutOfMemory/i;

function validName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 255 && name === name.trim() &&
    !/^[-/\\]/.test(name) && !/[\x00-\x1f"\\]/.test(name);
}

function receipt(job) {
  if (!validName(job?.name) || typeof job.data !== 'string' || job.data.length > 1024 * 1024 ||
      !Number.isInteger(job.copies) || job.copies < 1 || job.copies > 3) {
    throw new Error('Invalid receipt or copy count.');
  }
  const bytes = Buffer.from(job.data, 'base64');
  // All app receipts begin with ESC @, including the short test and day close.
  if (bytes.length < 3 || bytes[0] !== 0x1b || bytes[1] !== 0x40 || bytes.toString('base64') !== job.data) {
    throw new Error('Invalid receipt data.');
  }
  return bytes;
}

function createPrinter(scriptPath, execute = execFile) {
  if (!path.win32.isAbsolute(scriptPath) || path.win32.basename(scriptPath) !== 'raw-print.ps1') {
    throw new Error('The Windows printer component is missing.');
  }
  const powershell = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  if (!path.win32.isAbsolute(powershell)) throw new Error('Invalid Windows system directory.');

  function run(args, timeout) {
    return new Promise((resolve, reject) => {
      execute(powershell, ['-NoProfile', '-NonInteractive', ...args],
        { windowsHide: true, timeout, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8', shell: false },
        (error, stdout, stderr) => {
          if (!error) return resolve(stdout.trim());
          // Never send a command line, a path or a PowerShell stack trace to the till.
          const fault = /paper jam|out of paper|paper cover|offline|paused/i.exec(stderr || '');
          if (fault) return reject(new Error('Check the printer and queue. Windows reports ' + fault[0] + '.'));
          if (args[0] === '-Command') return reject(new Error('Cannot list printers. Check the Windows Print Spooler.'));
          reject(new Error('Windows did not confirm printing. Check the print queue before retrying.'));
        });
    });
  }

  async function printers() {
    const output = await run(['-Command', LIST], 15000);
    if (!output) return [];
    let rows;
    try {
      rows = JSON.parse(output);
    } catch {
      throw new Error('Windows returned an incomplete printer list.');
    }
    return (Array.isArray(rows) ? rows : [rows])
      .filter(q => validName(q?.Name) && typeof q.PortName === 'string' && q.PortName &&
        !/^(?:FILE|PORTPROMPT|NUL|XPSPORT):?$/i.test(q.PortName))
      .map(q => ({ name: q.Name, driver: String(q.DriverName || ''), port: q.PortName, status: String(q.PrinterStatus ?? '') }));
  }

  async function send(name, data, copies) {
    // Resolve each job against the current spooler, even if the till was left open.
    const queue = (await printers()).find(q => q.name === name);
    if (!queue) throw new Error('Printer no longer installed. Select a printer in Settings.');
    if (FAULT.test(queue.status)) throw new Error('Printer reports ' + queue.status + '. Check the Windows print queue.');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kbc-receipt-'));
    const file = path.join(dir, 'receipt.bin');
    try {
      await fs.writeFile(file, data, { flag: 'wx', mode: 0o600 });
      for (let i = 0; i < copies; i++) {
        const ack = await run(['-ExecutionPolicy', 'RemoteSigned', '-File', scriptPath,
          '-PrinterName', name, '-Path', file], 30000);
        if (ack !== 'ok') throw new Error('Receipt not confirmed. Check the print queue before retrying.');
      }
      return { bytes: data.length, copies };
    } finally {
      // A cleanup failure must not cause an already spooled receipt to be resent.
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
    }
  }

  let tail = Promise.resolve();
  let active = 0;

  async function print(job) {
    if (active >= 4) throw new Error('The print queue is busy. Check it before retrying.');
    const bytes = receipt(job);
    const { name, copies } = job;
    active++;
    // Keep copies and consecutive bills in order, including after an error.
    const result = tail.then(() => send(name, bytes, copies));
    tail = result.catch(() => {}).finally(() => { active--; });
    return result;
  }

  return { printers, print };
}

exports.createPrinter = createPrinter;
