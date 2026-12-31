import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const tag = 'v' + version;
const run = (script, ...args) => spawnSync(process.execPath, ['scripts/' + script + '.mjs', ...args], { encoding: 'utf8' });
assert.equal(run('check-versions', '--tag', tag).status, 0);
assert.equal(run('check-versions', '--tag', tag + '.wrong').status, 1);
assert.equal(run('check-versions', '--tag').status, 1);

// Exercise the same signed-asset discovery as CI without real signing keys.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yb-release-'));
try {
  const generate = () => run('generate-updater-manifests', '--dir', dir, '--out', dir, '--tag', tag);
  const assets = {
    'windows-x86_64': 'YIERBUBU_x64-setup.exe',
    'darwin-aarch64': 'YIERBUBU_universal.app.tar.gz',
    'darwin-x86_64': 'YIERBUBU_universal.app.tar.gz',
    'linux-x86_64': 'YIERBUBU_amd64.deb',
  };
  for (const file of new Set(Object.values(assets))) {
    fs.writeFileSync(path.join(dir, file), 'fixture');
    fs.writeFileSync(path.join(dir, file + '.sig'), 'signature-' + file);
  }
  const result = generate();
  assert.equal(result.status, 0, result.stderr);
  for (const name of ['latest.json', 'latest-gitcode.json']) {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    assert.equal(manifest.version, version);
    for (const [platform, file] of Object.entries(assets)) {
      const entry = manifest.platforms[platform];
      const url = new URL(entry.url);
      assert.equal(url.hostname, name === 'latest.json' ? 'github.com' : 'gitcode.com');
      assert(url.pathname.includes('/' + tag + '/') && url.pathname.includes('/' + file));
      assert.equal(entry.signature, 'signature-' + file);
    }
  }
  fs.unlinkSync(path.join(dir, assets['linux-x86_64'] + '.sig'));
  assert.equal(generate().status, 1, 'Missing signatures must block signed releases');
  console.log('PASS release tags, dual updater manifests and missing signatures');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
