import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newer, pickAndroid } from '../renderer/update.js';

test('newer compares numerically', () => {
  assert.equal(newer('1.10.0', '1.9.9'), true);
  assert.equal(newer('1.0.0', '1.0.0'), false);
  assert.equal(newer('1.0', '1.0.1'), false);
  assert.equal(newer('2.0.0', '10.0.0'), false);
});

const rel = (tag, assets, extra = {}) => ({ tag_name: tag, draft: false, prerelease: false, assets: assets.map((n) => ({ name: n, browser_download_url: `https://github.com/tristan202/Torrentry/releases/download/${tag}/${n}`, size: 10 })), ...extra });

test('pickAndroid finds the newest android release above the current version', () => {
  const list = [
    rel('v3.7.0', ['Torrentry_3.7.0_x64-setup.exe', 'latest.json']),
    rel('android-v1.2.0', ['Torrentry_1.2.0_android.apk'], { draft: true }),
    rel('android-v1.1.5', ['Torrentry_1.1.5_android.apk'], { prerelease: true }),
    rel('android-v1.1.0', ['Torrentry_1.1.0_android_x86_64.apk', 'Torrentry_1.1.0_android.apk']),
    rel('android-v1.0.0', ['Torrentry_1.0.0_android.apk']),
  ];
  assert.deepEqual(pickAndroid(list, '1.0.0'), { version: '1.1.0', url: 'https://github.com/tristan202/Torrentry/releases/download/android-v1.1.0/Torrentry_1.1.0_android.apk', size: 10 });
  assert.equal(pickAndroid(list, '1.1.0'), null);
  assert.equal(pickAndroid([rel('android-v2.0.0', ['notes.txt'])], '1.0.0'), null);
  assert.equal(pickAndroid({ message: 'rate limit' }, '1.0.0'), null);
});
