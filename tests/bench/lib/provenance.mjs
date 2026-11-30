import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function treeDigest(directory) {
  const rows = [];
  function visit(relative) {
    for (const entry of readdirSync(path.join(directory, relative), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const name = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) visit(name);
      else if (entry.isFile()) rows.push(`${name}\0${sha256(readFileSync(path.join(directory, name)))}`);
      else throw new Error(`unsupported build entry: ${name}`);
    }
  }
  visit('');
  if (rows.length === 0) throw new Error(`empty build: ${directory}`);
  return sha256(rows.join('\n'));
}

export function buildIdentity(root) {
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  return {
    sourceSha: git(['rev-parse', 'HEAD']),
    dirty: git(['status', '--porcelain']).length !== 0,
    lockfileSha256: sha256(readFileSync(path.join(root, 'pnpm-lock.yaml'))),
    coreDistSha256: treeDigest(path.join(root, 'packages/core/dist')),
  };
}
