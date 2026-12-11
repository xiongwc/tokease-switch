#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const statePath = '.github/upstream-release.json';
const versionPaths = ['package.json', 'src-tauri/tauri.conf.json', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock'];
const stable = /^(?:v)?(\d+)\.(\d+)\.(\d+)$/;
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function compareVersions(a, b) {
  const left = stable.exec(a);
  const right = stable.exec(b);
  if (!left || !right) throw new Error('Only stable X.Y.Z versions are supported');
  for (let i = 1; i <= 3; i++) {
    const delta = Number(left[i]) - Number(right[i]);
    if (delta) return Math.sign(delta);
  }
  return 0;
}

export function planRelease(state, currentVersion, release) {
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name ?? '')) return null;
  if (compareVersions(release.tag_name, state.tag) <= 0) return null;
  const greater = compareVersions(currentVersion, release.tag_name) >= 0 ? currentVersion : release.tag_name.slice(1);
  const parts = greater.split('.').map(Number);
  parts[2] += 1;
  return { tag: release.tag_name, version: parts.join('.') };
}

// Normalize only root package identity/version, then let Git merge every other change.
// In particular this never selects an entire dependency lockfile from one side.
export function rewriteVersion(path, text, version) {
  let count = 0;
  const replace = (pattern, replacement) => {
    text = text.replace(pattern, (...args) => { count++; return replacement(...args); });
  };
  if (path.endsWith('.json')) {
    const data = JSON.parse(text);
    if (!stable.test(data.version ?? '')) throw new Error(`Missing root version: ${path}`);
    replace(/^  "version": "[^"]+"/m, () => `  "version": "${version}"`);
    if (path === 'package.json') {
      if (!['cc-switch', 'cc-switch-app', 'tokease-switch'].includes(data.name)) throw new Error('Unexpected package identity');
      text = text.replace(/^  "name": "[^"]+"/m, '  "name": "tokease-switch"');
    }
  } else if (path.endsWith('Cargo.toml')) {
    replace(/(\[package\][\s\S]*?\nversion = ")[^"]+("\r?\n)/, (_, a, b) => `${a}${version}${b}`);
    text = text.replace(/(\[package\][\s\S]*?\nname = ")(?:cc-switch|tokease-switch)("\r?\n)/, '$1tokease-switch$2');
  } else if (path.endsWith('Cargo.lock')) {
    replace(/(\[\[package\]\]\r?\nname = ")(?:cc-switch|tokease-switch)("\r?\nversion = ")[^"]+("\r?\n)/, (_, a, b, c) => `${a}tokease-switch${b}${version}${c}`);
  }
  if (count !== 1) throw new Error(`Expected exactly one application version in ${path}, found ${count}`);
  return text;
}

export function mergeUpstream(root, ref, version) {
  if (git(root, 'status', '--porcelain')) throw new Error('Upstream merge requires a clean checkout');
  const merge = spawnSync('git', ['merge', '--no-ff', '--no-commit', ref], { cwd: root, encoding: 'utf8' });
  const originalConflicts = git(root, 'diff', '--name-only', '--diff-filter=U');
  if (merge.status !== 0 && !originalConflicts) throw new Error(merge.stderr || merge.stdout);
  // Release/CI workflows belong to this fork. Preserve their complete tree,
  // including deletion of newly introduced upstream workflows. This also avoids
  // requiring a broad PAT capable of editing workflows in automated pushes.
  for (const managed of ['.github/workflows', '.github/actions']) {
    if (git(root, 'ls-files', '--', managed)) git(root, 'restore', '--source=HEAD', '--staged', '--worktree', '--', managed);
  }
  const conflicts = git(root, 'diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
  const temporary = mkdtempSync(join(tmpdir(), 'tokease-merge-'));
  try {
    for (const path of conflicts) {
      if (versionPaths.includes(path)) {
        const inputs = [2, 1, 3].map(stage => rewriteVersion(path, git(root, 'show', `:${stage}:${path}`) + '\n', '0.0.0'));
        const paths = inputs.map((text, i) => { const file = join(temporary, String(i)); writeFileSync(file, text); return file; });
        const result = spawnSync('git', ['merge-file', '-p', ...paths], { encoding: 'utf8' });
        if (result.status !== 0) continue;
        writeFileSync(join(root, path), rewriteVersion(path, result.stdout, version));
        git(root, 'add', '--', path);
      } else if (/^src\/whats-new\/\d+\.\d+\.\d+\.json$/.test(path)) {
        // A fork version can collide with a later upstream summary. Preserve our
        // already-shipped summary; a new summary is generated for the new fork version.
        const base = spawnSync('git', ['show', `:1:${path}`], { cwd: root, encoding: 'utf8' });
        if (base.status === 0) continue;
        const ours = git(root, 'show', `:2:${path}`);
        const theirs = git(root, 'show', `:3:${path}`);
        const expected = path.split('/').pop().slice(0, -5);
        if (JSON.parse(ours).version !== expected || JSON.parse(theirs).version !== expected) continue;
        writeFileSync(join(root, path), `${ours}\n`);
        git(root, 'add', '--', path);
      }
    }
    const remaining = git(root, 'diff', '--name-only', '--diff-filter=U');
    if (remaining) throw new Error(`Upstream merge needs manual conflict resolution:\n${remaining}`);
    for (const path of versionPaths) {
      const target = join(root, path);
      writeFileSync(target, rewriteVersion(path, readFileSync(target, 'utf8'), version));
    }
  } catch (error) {
    if (existsSync(join(root, '.git', 'MERGE_HEAD'))) git(root, 'merge', '--abort');
    throw error;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function prepareRelease(root, release, ref) {
  const state = readJson(join(root, statePath));
  const plan = planRelease(state, readJson(join(root, 'package.json')).version, release);
  if (!plan) return null;
  const sha = git(root, 'rev-parse', `${ref}^{commit}`);
  // Require monotonic upstream history; a rewritten or unrelated upstream needs review.
  git(root, 'merge-base', '--is-ancestor', state.sha, sha);
  mergeUpstream(root, ref, plan.version);
  const writeJson = (path, data) => writeFileSync(join(root, path), `${JSON.stringify(data, null, 2)}\n`);
  writeJson(statePath, { ...state, tag: plan.tag, sha, forkVersion: plan.version, autoPublish: true });
  writeJson(`src/whats-new/${plan.version}.json`, {
    version: plan.version,
    items: [{ type: 'improve', zh: `同步 CC Switch ${plan.tag}，保留 Tokease 预设与更新通道`, 'zh-TW': `同步 CC Switch ${plan.tag}，保留 Tokease 預設與更新通道`, en: `Updated to CC Switch ${plan.tag} with Tokease presets and signed updates.`, ja: `CC Switch ${plan.tag} を同期。Tokease プリセットと署名付き更新を維持。` }],
  });
  const notesPath = join(root, `docs/release-notes/v${plan.version}-tokease.md`);
  mkdirSync(dirname(notesPath), { recursive: true });
  writeFileSync(notesPath, `# tokease-switch v${plan.version}\n\n同步上游 [CC Switch ${plan.tag}](https://github.com/${state.repository}/releases/tag/${plan.tag})（提交 \`${sha}\`）。保留 Tokease 预设、统一供应商默认配置、产品名称与独立的签名更新通道。\n\n选择 **Tokease** 并粘贴 [API Key](https://tokease.com/console/token) 即可使用。\n\n提供 macOS 通用安装包、Windows x64 / ARM64 安装及便携包、Linux x64 / ARM64 AppImage / deb / rpm。\n\n安装包通过本仓库的独立密钥签署自动更新。macOS 使用 ad-hoc 签名，未经 Apple 公证；Windows 未配置 Authenticode 证书，系统可能提示未知发布者。\n\n旧的 \`~/.cc-switch\` 配置和 \`ccswitch://\` 导入保持兼容。\n`);
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [command, releasePath, ref] = process.argv.slice(2);
    const root = process.cwd();
    const release = readJson(releasePath);
    const plan = command === 'prepare'
      ? prepareRelease(root, release, ref)
      : command === 'plan' ? planRelease(readJson(statePath), readJson('package.json').version, release) : undefined;
    if (plan === undefined) throw new Error('Usage: upstream-release.mjs <plan|prepare> <release.json> [upstream-ref]');
    const output = `changed=${Boolean(plan)}\nupstream_tag=${plan?.tag ?? ''}\nversion=${plan?.version ?? ''}\n`;
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
    console.log(output);
  } catch (error) {
    console.error(`::error title=Upstream sync stopped::${error.message.replaceAll('%', '%25').replaceAll('\n', '%0A').replaceAll('\r', '%0D')}`);
    process.exitCode = 1;
  }
}
