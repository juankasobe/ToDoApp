import assert from 'node:assert/strict';
import test from 'node:test';

import { bumpVersionProperties, parseVersionProperties } from './bump-android-version.mjs';

test('parses valid VERSION_CODE and VERSION_NAME properties', () => {
  assert.deepEqual(
    parseVersionProperties('VERSION_CODE=4\r\nVERSION_NAME=1.2.3\r\n'),
    { versionCode: 4, versionName: '1.2.3' },
  );
});

test('increments VERSION_CODE and keeps existing VERSION_NAME when no --name is given', () => {
  assert.equal(
    bumpVersionProperties('VERSION_CODE=1\nVERSION_NAME=1.0.0\n'),
    'VERSION_CODE=2\nVERSION_NAME=1.0.0\n',
  );
});

test('increments VERSION_CODE and updates VERSION_NAME when provided', () => {
  assert.equal(
    bumpVersionProperties('VERSION_CODE=7\nVERSION_NAME=1.0.0\n', ' 1.1.0 '),
    'VERSION_CODE=8\nVERSION_NAME=1.1.0\n',
  );
});

test('rejects missing, zero, or non-integer VERSION_CODE', () => {
  assert.throws(() => parseVersionProperties('VERSION_NAME=1.0.0\n'), /VERSION_CODE/);
  assert.throws(() => parseVersionProperties('VERSION_CODE=0\nVERSION_NAME=1.0.0\n'), /VERSION_CODE/);
  assert.throws(() => parseVersionProperties('VERSION_CODE=abc\nVERSION_NAME=1.0.0\n'), /VERSION_CODE/);
  assert.throws(() => bumpVersionProperties('VERSION_CODE=1\nVERSION_NAME=1.0.0\n', '   '), /VERSION_NAME/);
});
