#!/usr/bin/env node
// Verify the complete release inventory and minisign signatures before publishing.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

process.on('uncaughtException', error => {
  const message = error.message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  console.error(`::error title=Release validation failed::${message}`);
  process.exitCode = 1;
});

const [directory, tag, configPath] = process.argv.slice(2);
if (!directory || !/^v\d+\.\d+\.\d+$/.test(tag ?? '') || !configPath) {
  throw new Error('Usage: node scripts/prepare-release-assets.mjs <assets-dir> <vX.Y.Z> <tauri-config>');
}
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const version = tag.slice(1);
const repository = process.env.GITHUB_REPOSITORY ?? 'xiongwc/tokease-switch';
if (config.version !== version || config.productName !== 'tokease-switch' || config.identifier !== 'com.tokease.switch') {
  throw new Error('Release tag and application identity do not match');
}
if (JSON.stringify(config.plugins.updater.endpoints) !== JSON.stringify([`https://github.com/${repository}/releases/latest/download/latest.json`])) {
  throw new Error('Application updater must point to the publishing repository');
}
const prefix = `tokease-switch-${tag}`;
const updaterFiles = new Map([
  [`${prefix}-macOS.tar.gz`, ['darwin-aarch64', 'darwin-x86_64']],
  [`${prefix}-Windows.msi`, ['windows-x86_64']],
  [`${prefix}-Windows-arm64.msi`, ['windows-aarch64']],
]);
const expected = new Set([`${prefix}-macOS.dmg`, `${prefix}-macOS.zip`, `${prefix}-Windows-Portable.zip`, `${prefix}-Windows-arm64-Portable.zip`]);
for (const [arch, key] of [['x86_64', 'x86_64'], ['arm64', 'aarch64']]) {
  updaterFiles.set(`${prefix}-Linux-${arch}.AppImage`, [`linux-${key}`]);
  for (const extension of ['deb', 'rpm']) {
    updaterFiles.set(`${prefix}-Linux-${arch}.${extension}`, [`linux-${key}-${extension}`]);
  }
}
for (const file of updaterFiles.keys()) {
  expected.add(file);
  expected.add(`${file}.sig`);
}
const actual = new Set(readdirSync(directory));
if (actual.size !== expected.size || [...expected].some(file => !actual.has(file))) {
  throw new Error(`Unexpected release inventory. Missing: ${[...expected].filter(f => !actual.has(f))}; extra: ${[...actual].filter(f => !expected.has(f))}`);
}
for (const file of actual) {
  const stat = statSync(join(directory, file));
  if (!stat.isFile() || stat.size === 0) throw new Error(`Empty or invalid artifact: ${file}`);
}
const publicLines = Buffer.from(config.plugins.updater.pubkey, 'base64').toString().trim().split(/\r?\n/);
const publicPacket = Buffer.from(publicLines[1], 'base64');
if (publicPacket.length !== 42) throw new Error('Invalid minisign public key');
const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), publicPacket.subarray(10)]), format: 'der', type: 'spki' });
const platforms = {};
for (const [file, keys] of updaterFiles) {
  const content = readFileSync(join(directory, file));
  const signature = readFileSync(join(directory, `${file}.sig`), 'utf8').trim();
  const lines = Buffer.from(signature, 'base64').toString().trim().split(/\r?\n/);
  const packet = Buffer.from(lines[1], 'base64');
  const algorithm = packet.subarray(0, 2).toString();
  if (!['Ed', 'ED'].includes(algorithm) || packet.length !== 74 || !packet.subarray(2, 10).equals(publicPacket.subarray(2, 10))) {
    throw new Error(`Wrong signature format or signing key: ${file}`);
  }
  const payload = algorithm === 'ED' ? createHash('blake2b512').update(content).digest() : content;
  if (!verify(null, payload, key, packet.subarray(10))) throw new Error(`Invalid artifact signature: ${file}`);
  if (!lines[2]?.startsWith('trusted comment: ')) throw new Error(`Missing trusted comment: ${file}`);
  const comment = lines[2].slice('trusted comment: '.length);
  if (!verify(null, Buffer.concat([packet.subarray(10), Buffer.from(comment)]), key, Buffer.from(lines[3] ?? '', 'base64'))) {
    throw new Error(`Invalid trusted comment signature: ${file}`);
  }
  if (!comment.split('\t').includes(`version:${version}`)) throw new Error(`Wrong signed version: ${file}`);
  for (const platform of keys) {
    platforms[platform] = { signature, url: `https://github.com/${repository}/releases/download/${tag}/${file}` };
  }
  console.log(`Verified ${file}`);
}
writeFileSync(join(directory, 'latest.json'), `${JSON.stringify({ version, notes: `tokease-switch ${tag}`, pub_date: new Date().toISOString(), platforms }, null, 2)}\n`);
console.log(`Prepared ${expected.size + 1} release assets with ${Object.keys(platforms).length} updater platforms.`);
