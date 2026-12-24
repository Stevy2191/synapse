import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAddress, mayUse, signInCode } from '../lib.js';

test('addresses are cleaned up', () => {
  assert.equal(cleanAddress(' notes.example.com/ '), 'https://notes.example.com');
  assert.equal(cleanAddress('192.168.1.5:3000'), 'http://192.168.1.5:3000');
  assert.equal(cleanAddress('nas.local:3000/x'), 'http://nas.local:3000');
  assert.equal(cleanAddress('https://a.b/path?q'), 'https://a.b');
  for (const bad of ['', 'file:///etc/passwd', 'javascript:alert(1)', 'app://synapse', 'a b']) assert.equal(cleanAddress(bad), null, bad);
});
test('only the own pages and the chosen server get the microphone', () => {
  const s = 'https://notes.example.com';
  assert.ok(mayUse('media', s + '/', s));
  assert.ok(mayUse('display-capture', 'app://synapse/test.html', s));
  assert.ok(!mayUse('media', 'https://evil.example', s));
  assert.ok(!mayUse('media', 'http://notes.example.com', s));
  assert.ok(!mayUse('geolocation', s, s));
  assert.ok(!mayUse('media', '', null));
  assert.ok(!mayUse('media', 'data:text/html,x', null));
});
test('only real sign-in links are accepted', () => {
  assert.equal(signInCode('synapse://signin?code=abcdefghijklmnop_-1234'), 'abcdefghijklmnop_-1234');
  for (const bad of ['synapse://other?code=abcdefghijklmnop', 'https://signin?code=abcdefghijklmnop', 'synapse://signin', 'synapse://signin?code=a/../b&x', '']) assert.equal(signInCode(bad), null, bad);
});
