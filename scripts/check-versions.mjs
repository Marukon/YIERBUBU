#!/usr/bin/env node
/**
 * Verifies that package.json, package-lock.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml,
 * src-tauri/Cargo.lock, and an optional --tag vX.Y.Z all declare the exact same version.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
assert(!args.length || (args.length === 2 && args[0] === '--tag' && args[1].trim()), 'Usage: check-versions.mjs [--tag vX.Y.Z]');
const expectedTag = args[1];
const lock = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8'));

const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
const tauriConf = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'),
);
const cargoToml = fs.readFileSync(path.join(REPO_ROOT, 'src-tauri', 'Cargo.toml'), 'utf8');
const cargoLock = fs.readFileSync(path.join(REPO_ROOT, 'src-tauri', 'Cargo.lock'), 'utf8');

const tomlMatch = cargoToml.match(/\[package\][\s\S]*?\nversion\s*=\s*"([^"]+)"/);
assert(tomlMatch, 'Failed to parse [package].version in src-tauri/Cargo.toml');

const lockMatch = cargoLock.match(/\[\[package\]\]\r?\nname\s*=\s*"yierbubu"\r?\nversion\s*=\s*"([^"]+)"/);
assert(lockMatch, 'Failed to parse yierbubu package version in src-tauri/Cargo.lock');

const tauriLockMatch = cargoLock.match(/\[\[package\]\]\r?\nname\s*=\s*"tauri"\r?\nversion\s*=\s*"([^"]+)"/);
assert(tauriLockMatch, 'Failed to parse tauri package version in src-tauri/Cargo.lock');

const versions = {
  'package.json': pkg.version,
  'package-lock.json': lock.version,
  'package-lock.json (root)': lock.packages[''].version,
  'src-tauri/tauri.conf.json': tauriConf.version,
  'src-tauri/Cargo.toml': tomlMatch[1],
  'src-tauri/Cargo.lock': lockMatch[1],
};

const canonical = versions['package.json'];
assert(canonical && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(canonical), `Invalid semver in package.json: ${canonical}`);

for (const [source, version] of Object.entries(versions)) {
  assert.equal(
    version,
    canonical,
    `Version mismatch: ${source} has "${version}", expected "${canonical}" (from package.json)`,
  );
}

const majorMinor = (source, raw) => {
  const match = typeof raw === 'string' && raw.match(/(\d+\.\d+)\.\d+/);
  assert(match, `Failed to parse major.minor version from ${source}: ${JSON.stringify(raw)}`);
  return match[1];
};

const tauriCrateVersion = tauriLockMatch[1];
const tauriMajorMinor = majorMinor('src-tauri/Cargo.lock (tauri)', tauriCrateVersion);
const tauriJsPackages = {
  'package.json (@tauri-apps/api)': pkg.dependencies?.['@tauri-apps/api'],
  'package-lock.json (@tauri-apps/api)': lock.packages['node_modules/@tauri-apps/api']?.version,
  'package.json (@tauri-apps/cli)': pkg.devDependencies?.['@tauri-apps/cli'],
  'package-lock.json (@tauri-apps/cli)': lock.packages['node_modules/@tauri-apps/cli']?.version,
};
for (const [source, version] of Object.entries(tauriJsPackages)) {
  if (version === undefined) continue;
  assert.equal(
    majorMinor(source, version),
    tauriMajorMinor,
    `Tauri major.minor mismatch: ${source} has "${version}", expected ${tauriMajorMinor}.x (matching tauri ${tauriCrateVersion} in src-tauri/Cargo.lock)`,
  );
}

if (expectedTag) {
  assert.equal(
    expectedTag,
    'v' + canonical,
    `Git tag "${expectedTag}" does not match repository version "${canonical}"`,
  );
}

console.log(`PASS version consistency: v${canonical}${expectedTag ? ` (tag=${expectedTag})` : ''}`);
