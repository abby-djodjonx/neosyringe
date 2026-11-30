#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPerformancePlan, groupEnvironment, assertMeasuredGroup } from './lib/performance-plan.mjs';
import { artifactSetOf, readCandidate, sourceShaOf, verifyCandidate } from './lib/candidate.mjs';
import { assertTarballFromBuild } from './lib/tarball-proof.mjs';
import { unionReports } from '../../tests/bench/lib/union-k.mjs';
import { buildIdentity, sha256 } from '../../tests/bench/lib/provenance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function option(name) {
  const at = process.argv.indexOf(name);
  if (at < 0 || !process.argv[at + 1]) throw new Error(`missing ${name}`);
  return path.resolve(process.argv[at + 1]);
}
function json(file) { return JSON.parse(readFileSync(file, 'utf8')); }
function execute(command, args, env, log) {
  const ran = spawnSync(command, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  writeFileSync(log, `${JSON.stringify({ command, args })}\n${ran.stdout ?? ''}\n${ran.stderr ?? ''}`);
  if (ran.error) throw ran.error;
  if (ran.status !== 0) throw new Error(`${path.basename(log)}: exit ${ran.status}; see ${log}`);
  return ran.stdout;
}

try {
  const manifestPath = option('--candidate');
  const out = option('--out');
  const baselines = process.env.NEOSYRINGE_BASELINES;
  if (!baselines) throw new Error('set NEOSYRINGE_BASELINES to the prepared baseline worktrees directory');
  mkdirSync(out, { recursive: true });
  const planFile = path.join(root, 'scripts/ci/performance-plan.json');
  const plan = readPerformancePlan(planFile);
  const candidate = readCandidate(manifestPath);
  verifyCandidate(candidate);
  if (sourceShaOf(root) !== candidate.sourceSha) throw new Error('candidate source mismatch');
  const packageDirs = readdirSync(path.join(root, 'packages')).map(name => path.join(root, 'packages', name));
  for (const pkg of candidate.packages) {
    const directory = packageDirs.find(dir => json(path.join(dir, 'package.json')).name === pkg.name);
    if (!directory) throw new Error(`unknown candidate package ${pkg.name}`);
    assertTarballFromBuild(pkg.file, directory);
  }
  const current = buildIdentity(root);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NEOSYRINGE_BENCH_')));
  const groups = [];
  for (const group of plan.groups) {
    const baseRoot = path.join(path.resolve(baselines), group.baselineSha);
    if (sourceShaOf(baseRoot) !== group.baselineSha) throw new Error('baseline revision mismatch');
    const baseline = buildIdentity(baseRoot);
    const groupDir = path.join(out, group.id);
    mkdirSync(groupDir, { recursive: true });
    const run = (name, compilerRoot, extra = {}) => {
      const report = path.join(groupDir, `${name}.json`);
      execute(process.execPath, ['--expose-gc', 'tests/bench/runtime-cost.mjs'], {
        ...env, ...groupEnvironment(plan, group), ...extra,
        NEOSYRINGE_BENCH_CORE_ROOT: compilerRoot, NEOSYRINGE_BENCH_REPORT: report,
      }, path.join(groupDir, `${name}.log`));
      return report;
    };
    const baseCalibration = run('baseline-calibration', baseRoot, { NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1' });
    const nextCalibration = run('candidate-calibration', root, { NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1' });
    const kFile = path.join(groupDir, 'batch-k.json');
    writeFileSync(kFile, JSON.stringify({ params: { k: unionReports([json(baseCalibration), json(nextCalibration)]) } }, null, 2));
    const left = run('baseline', baseRoot, { NEOSYRINGE_BENCH_K_FROM: kFile });
    const right = run('candidate', root, { NEOSYRINGE_BENCH_K_FROM: kFile });
    assertMeasuredGroup(json(left), plan, group, baseline);
    assertMeasuredGroup(json(right), plan, group, current);
    if (JSON.stringify(buildIdentity(baseRoot)) !== JSON.stringify(baseline) || JSON.stringify(buildIdentity(root)) !== JSON.stringify(current)) {
      throw new Error('build changed during performance qualification');
    }
    const comparison = execute(process.execPath,
      ['scripts/ci/performance-budget.mjs', '--baseline', left, '--candidate', right, '--strict'], env, path.join(groupDir, 'budget.log'));
    if (comparison.trimEnd().split(/\r?\n/).at(-1) !== 'verdict pass') throw new Error('performance verdict is not pass');
    groups.push({ id: group.id, baseline, candidate: current, baselineReportSha256: sha256(readFileSync(left)), candidateReportSha256: sha256(readFileSync(right)), verdict: 'pass' });
    console.log(`performance group ${group.id}: pass`);
  }
  writeFileSync(path.join(out, 'qualification.json'), JSON.stringify({ schemaVersion: 1, sourceSha: current.sourceSha,
    artifactSet: artifactSetOf(candidate), planSha256: sha256(readFileSync(planFile)), groups, verdict: 'pass' }, null, 2));
  console.log('verdict pass');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
