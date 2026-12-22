'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createPrinter } = require('./printer.cjs');

const script = String.raw`C:\Program Files\Kovais Brew POS\resources\raw-print.ps1`;
const queue = { Name: 'POS-58-Series (Copy 1)', PortName: 'USB001', DriverName: 'POS-58', PrinterStatus: 'Normal' };
const data = Buffer.from([0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 1, 0, 1, 0, 0xff]);
const job = { name: queue.Name, data: data.toString('base64'), copies: 1 };

// Isolate Windows responses on all platforms. Never call the real spooler.
function setup(rows = [queue], respond = () => 'ok') {
  const calls = [];
  const sent = [];
  const printer = createPrinter(script, (exe, args, opts, done) => {
    calls.push({ exe, args, opts });
    if (args.includes('-Command')) {
      const result = typeof rows === 'string' ? rows : JSON.stringify(rows);
      done(null, result);
      return;
    }
    const file = args[args.indexOf('-Path') + 1];
    sent.push({ file, bytes: fs.readFileSync(file), args });
    const response = respond(sent.length);
    if (response instanceof Error) done(response, '', response.message);
    else done(null, response);
  });
  return { printer, calls, sent };
}

test('lists installed printers, including the single object returned by Get-Printer', async () => {
  assert.deepEqual(await setup(queue).printer.printers(), [
    { name: queue.Name, port: queue.PortName, driver: queue.DriverName, status: queue.PrinterStatus },
  ]);
  const { printer } = setup([queue, { ...queue, Name: 'Print to PDF', PortName: 'PORTPROMPT:' }, null, {}]);
  assert.equal((await printer.printers()).length, 1);
  assert.deepEqual(await setup('').printer.printers(), []);
  await assert.rejects(setup('<html>').printer.printers(), /incomplete/);
});

test('rejects unsafe queues, invalid ESC/POS, malformed or oversized base64 and invalid copy counts before any process', async () => {
  const { printer, calls } = setup();
  for (const name of ['-Type', '\\\\remote\\queue', 'with\nline', '', undefined, 1234]) {
    await assert.rejects(printer.print({ ...job, name }));
  }
  for (const copies of [0, 4, -1, 1.5, null, '1']) {
    await assert.rejects(printer.print({ ...job, copies }));
  }
  for (const data of ['', undefined, 'SGVsbG8=', job.data + '?', 'A'.repeat(1024 * 1024 + 1)]) {
    await assert.rejects(printer.print({ ...job, data }));
  }
  assert.equal(calls.length, 0);
  assert.throws(() => createPrinter('raw-print.ps1'), /component/);
});

test('only sends to a listed, usable Windows printer and does not redirect missing printers', async () => {
  for (const rows of [[], [{ ...queue, Name: 'Another device' }], [{ ...queue, PrinterStatus: 'Offline' }],
    [{ ...queue, PrinterStatus: 'Paused, PaperOut' }], [{ ...queue, PortName: 'FILE:' }]]) {
    const { printer, sent } = setup(rows);
    await assert.rejects(printer.print(job), /queue|installed/);
    assert.equal(sent.length, 0);
  }
});

test('two receipts preserve the last raster byte and have no additional feed or browser step', async () => {
  const { printer, calls, sent } = setup();
  const results = await Promise.all([printer.print(job), printer.print({ ...job, copies: 2 })]);
  assert.deepEqual(results, [{ bytes: data.length, copies: 1 }, { bytes: data.length, copies: 2 }]);
  assert.equal(calls.length, 5);
  assert.equal(sent.length, 3);
  assert.notEqual(sent[0].file, sent[1].file);
  assert.equal(sent[1].file, sent[2].file);
  for (const { exe, opts, args } of calls) {
    assert.match(exe, /^[a-z]:\\.+\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
    assert.equal(opts.shell, false);
    assert.ok(opts.timeout > 0);
    assert.ok(!args.some(arg => arg.includes('Get-Printer') && arg.includes(queue.Name)));
  }
  for (const { file, bytes, args } of sent) {
    assert.deepEqual(bytes, data);
    assert.deepEqual(args.slice(-6), ['-File', script, '-PrinterName', queue.Name, '-Path', file]);
    assert.equal(fs.existsSync(file), false);
  }
});

test('a missing acknowledgement stops the remaining copies, clears temp data and permits a later, independent job', async () => {
  const { printer, sent } = setup([queue], i => i === 2 ? 'unknown' : 'ok');
  await assert.rejects(printer.print({ ...job, copies: 3 }), /queue/);
  assert.equal(sent.length, 2);
  assert.equal(fs.existsSync(sent[0].file), false);
  assert.deepEqual(await printer.print(job), { bytes: data.length, copies: 1 });
  assert.equal(sent.length, 3);
});

test('reveals useful faults without exposing paths or retrying a failed job', async () => {
  const { printer, sent } = setup(queue, () => new Error('C:\\Private\\scripts\\run.ps1: printer is out of paper'));
  await assert.rejects(printer.print(job), error => /out of paper/.test(error.message) && !error.message.includes('Private'));
  assert.equal(sent.length, 1);
  assert.equal(fs.existsSync(sent[0].file), false);
});
