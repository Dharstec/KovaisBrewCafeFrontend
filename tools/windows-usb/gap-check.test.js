'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkGap } = require('./gap-check.js');

const ready = { name: 'POS-58-Series', port: 'USB001', status: 'Normal', jobs: 0 };
const confirm = () => 'PRINT';

// Never launch PowerShell. Capture the bytes before the kit removes the files.
function fake({ list = () => [ready], send = () => 'ok\r\n' } = {}) {
  const jobs = [];
  let reads = 0;
  function run(args) {
    if (args[0] === '-Command') return JSON.stringify(list(++reads));
    const file = args.at(-1);
    jobs.push({ args, file, bytes: fs.readFileSync(file) });
    return send(jobs.length);
  }
  return { run, jobs };
}

test('submits two tiny separate 384-dot USB jobs with no feed between A and B', async () => {
  const { run, jobs } = fake({ list: () => [ready, { ...ready, name: 'POS-80' }] });
  assert.equal(await checkGap(run, question => {
    assert.match(question, /POS-58-Series \(USB001\).*PRINT/);
    assert.equal(jobs.length, 0);
    return 'PRINT';
  }), true);
  assert.equal(jobs.length, 2);
  assert.notDeepEqual(jobs[0].bytes, jobs[1].bytes);
  for (const [i, { args, file, bytes }] of jobs.entries()) {
    assert.equal(path.basename(file), i ? 'B.bin' : 'A.bin');
    assert.equal(fs.existsSync(file), false);
    assert.ok(args[3].endsWith(path.join('print-bridge', 'windows', 'raw-print.ps1')));
    assert.deepEqual(args.slice(4), ['-PrinterName', ready.name, '-Path', file]);
    assert.deepEqual([...bytes.subarray(0, 10)], [0x1b, 0x40, 0x1d, 0x76, 0x30, 0, 48, 0, 21, 0]);
    for (let row = 0; row < 21; row++) {
      const start = 10 + row * 48;
      assert.ok(bytes.subarray(start, start + 48).some(Boolean));
    }
    assert.deepEqual([...bytes.subarray(10 + 21 * 48)], i ? [0x1b, 0x64, 3] : []);
  }
});

test('cancels unless the cashier explicitly types PRINT', async () => {
  const { run, jobs } = fake();
  for (const answer of ['', 'yes', 'PRINT AGAIN']) {
    assert.equal(await checkGap(run, () => answer), false);
  }
  assert.equal(jobs.length, 0);
});

test('refuses missing, ambiguous, offline, busy and non-USB printers before prompting', async () => {
  for (const printers of [
    [], [ready, { ...ready, name: 'HOP-H58', status: 'Offline' }],
    [{ ...ready, status: 'Error' }], [{ ...ready, status: 'Busy' }], [{ ...ready, status: '' }],
    [{ ...ready, jobs: 1 }], [{ ...ready, jobs: undefined }], [{ ...ready, port: 'IP_1' }],
    [{ ...ready, name: 'POS-580' }], [{ ...ready, name: '\\\\server\\POS-58' }]
  ]) {
    const { run, jobs } = fake({ list: () => printers });
    await assert.rejects(checkGap(run, () => assert.fail('unexpected prompt')), /POS-58/);
    assert.equal(jobs.length, 0);
  }
  await assert.rejects(checkGap(() => 'garbled', confirm), /Cannot read/);
});

test('rechecks the selected printer after confirmation and before label B', async () => {
  for (const changeAt of [2, 3]) {
    const { run, jobs } = fake({ list: n => [n < changeAt ? ready : { ...ready, port: 'USB002' }] });
    await assert.rejects(checkGap(run, confirm), /changed/);
    assert.equal(jobs.length, changeAt - 2);
  }
  const { run, jobs } = fake({ list: n => [n < 3 ? ready : { ...ready, jobs: 1 }] });
  await assert.rejects(checkGap(run, confirm, () => {}), /pending/);
  assert.equal(jobs.length, 1);
});

test('waits for A to leave the spooler and sends only B after it clears', async () => {
  const { run, jobs } = fake({ list: n => [n === 3 ? { ...ready, status: 'Printing', jobs: 1 } : ready] });
  let pauses = 0;
  assert.equal(await checkGap(run, confirm, () => {
    pauses++;
    assert.equal(jobs.length, 1);
  }), true);
  assert.equal(pauses, 1);
  assert.deepEqual(jobs.map(job => path.basename(job.file)), ['A.bin', 'B.bin']);
});

test('never retries an unconfirmed or timed out send and cleans up temporary data', async () => {
  for (const failAt of [1, 2]) {
    for (const fail of [() => 'error', () => { throw new Error('timeout'); }]) {
      const { run, jobs } = fake({ send: n => n === failAt ? fail() : 'ok' });
      await assert.rejects(checkGap(run, confirm), /did not confirm USB/);
      assert.equal(jobs.length, failAt);
      for (const job of jobs) assert.equal(fs.existsSync(job.file), false);
    }
  }
});
