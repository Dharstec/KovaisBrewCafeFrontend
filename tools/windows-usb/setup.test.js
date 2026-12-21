'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { posOrigin } = require('./setup.js');

test('keeps only the POS origin from a browser URL', () => {
  assert.equal(posOrigin(' https://Cafe.example:443/settings?tab=printer#secret '), 'https://cafe.example');
  assert.equal(posOrigin('https://cafe.example:8443/'), 'https://cafe.example:8443');
  assert.equal(posOrigin('http://localhost:4200/'), 'http://localhost:4200');
  assert.equal(posOrigin('http://127.0.0.1:4268'), 'http://127.0.0.1:4268');
});

test('rejects wildcards, extra origins, credentials and insecure remote sites', () => {
  for (const input of [
    '', '*', 'https://*', 'https://*.example', 'https://...', 'https://cafe.example,other.example',
    'https://foo.example\nhttps://bar.example', 'https://user:password@cafe.example',
    'http://cafe.example', 'http://localhost.example', 'file:///printer', 'javascript:void(0)'
  ]) assert.equal(posOrigin(input), null, input);
});
