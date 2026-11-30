import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { artifactSetOf, readCandidate, verifyCandidate } from './candidate.mjs';
import { assertQualified, executedLedger } from './qualification.mjs';
import { sha256 } from '../../../tests/bench/lib/provenance.mjs';
import { readPerformancePlan } from './performance-plan.mjs';

function json(file) { return JSON.parse(readFileSync(file, 'utf8')); }

export function publicationOrder(packages, manifests) {
  const byName = new Map(packages.map(pkg => [pkg.name, pkg]));
  const pending = new Set(byName.keys());
  const ordered = [];
  while (pending.size) {
    let progress = false;
    for (const name of [...pending].sort()) {
      const manifest = manifests.get(name);
      if (!manifest) throw new Error(`missing package metadata: ${name}`);
      const dependencies = { ...manifest.dependencies, ...manifest.optionalDependencies };
      for (const [dependency, range] of Object.entries(dependencies)) {
        const pkg = byName.get(dependency);
        if (pkg && ![pkg.version, `^${pkg.version}`, `~${pkg.version}`].includes(range)) throw new Error(`candidate dependency mismatch: ${name} -> ${dependency}`);
      }
      if (Object.keys(dependencies).some(dependency => pending.has(dependency))) continue;
      ordered.push(byName.get(name));
      pending.delete(name);
      progress = true;
    }
    if (!progress) throw new Error('candidate publication dependency cycle');
  }
  return ordered;
}

export function verifyReleaseBundle({ candidatePath, qualificationPath, root, sourceSha }) {
  if (!/^[a-f0-9]{40}$/.test(sourceSha)) throw new Error('invalid release source');
  const candidate = readCandidate(candidatePath);
  verifyCandidate(candidate);
  const receipt = json(qualificationPath);
  const artifactSet = artifactSetOf(candidate);
  if (receipt.schemaVersion !== 1 || receipt.mode !== 'executed' || receipt.sourceSha !== sourceSha
    || candidate.sourceSha !== sourceSha || receipt.artifactSet !== artifactSet) throw new Error('release qualification identity mismatch');
  const logsDir = path.dirname(path.resolve(qualificationPath));
  for (const [file, digest] of [['ledger.json', receipt.ledgerSha256], ['results.json', receipt.resultsSha256], ['performance/qualification.json', receipt.performanceSha256]]) {
    if (sha256(readFileSync(path.join(logsDir, file))) !== digest) throw new Error(`release evidence changed: ${file}`);
  }
  const input = { ledger: json(path.join(logsDir, 'ledger.json')), results: json(path.join(logsDir, 'results.json')), logsDir, root, sourceSha, artifactSet };
  assertQualified(input);
  executedLedger(input); // also checks every mandatory command, beyond the per-topic lists
  const performance = json(path.join(logsDir, 'performance/qualification.json'));
  const planFile = path.join(root, 'scripts/ci/performance-plan.json');
  const plan = readPerformancePlan(planFile);
  if (performance.sourceSha !== sourceSha || performance.artifactSet !== artifactSet || performance.verdict !== 'pass'
    || performance.planSha256 !== sha256(readFileSync(planFile)) || !Array.isArray(performance.groups)
    || performance.groups.length !== plan.groups.length) throw new Error('release performance evidence mismatch');
  for (const [index, group] of plan.groups.entries()) {
    const measured = performance.groups[index];
    if (measured.id !== group.id || measured.baseline.sourceSha !== group.baselineSha || measured.candidate.sourceSha !== sourceSha
      || measured.verdict !== 'pass') throw new Error(`release performance group mismatch: ${group.id}`);
    const directory = path.join(logsDir, 'performance', group.id);
    if (sha256(readFileSync(path.join(directory, 'baseline.json'))) !== measured.baselineReportSha256
      || sha256(readFileSync(path.join(directory, 'candidate.json'))) !== measured.candidateReportSha256) throw new Error('release performance reports changed');
  }
  const expected = readdirSync(path.join(root, 'packages')).flatMap(directory => {
    const file = path.join(root, 'packages', directory, 'package.json');
    if (!existsSync(file)) return [];
    const pkg = json(file);
    return pkg.private === true ? [] : [`${pkg.name}@${pkg.version}`];
  }).sort();
  if (JSON.stringify(expected) !== JSON.stringify(candidate.packages.map(pkg => `${pkg.name}@${pkg.version}`).sort())) throw new Error('release package set mismatch');
  const manifests = new Map();
  const archiveRoot = realpathSync(path.join(path.dirname(path.resolve(candidatePath)), 'archives'));
  for (const pkg of candidate.packages) {
    if (!realpathSync(pkg.file).startsWith(`${archiveRoot}${path.sep}`)) throw new Error('archive outside release bundle');
    const ran = spawnSync('tar', ['-xOf', pkg.file, 'package/package.json'], { encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
    if (ran.status !== 0) throw new Error(`cannot read archive metadata: ${pkg.name}`);
    const manifest = JSON.parse(ran.stdout);
    if (manifest.name !== pkg.name || manifest.version !== pkg.version || manifest.private === true) throw new Error('archive package metadata mismatch');
    manifests.set(pkg.name, manifest);
  }
  return { sourceSha, artifactSet, packages: publicationOrder(candidate.packages, manifests) };
}

/** Preflight all versions before the first write. A retry skips only an identical published archive. */
export function publishPlan(plan, run, archivePath, tag = 'latest') {
  if (!/^[a-z][a-z0-9-]*$/.test(tag)) throw new Error('invalid npm dist-tag');
  const missing = [];
  for (const pkg of plan.packages) {
    const found = run(['view', `${pkg.name}@${pkg.version}`, 'dist.integrity', '--json']);
    if (found.status === 0) {
      if (JSON.parse(found.stdout) !== pkg.integrity) throw new Error(`npm already has different bytes: ${pkg.name}@${pkg.version}`);
    } else if (/\bE404\b/.test(`${found.stdout}\n${found.stderr}`)) missing.push(pkg);
    else throw new Error(`npm preflight failed: ${pkg.name}\n${found.stderr}`);
  }
  for (const pkg of missing) {
    const result = run(['publish', archivePath(pkg), '--access', 'public', '--provenance', '--ignore-scripts', '--tag', tag]);
    if (result.status !== 0) throw new Error(`npm publish failed: ${pkg.name}\n${result.stderr}`);
  }
  return missing.map(pkg => `${pkg.name}@${pkg.version}`);
}
