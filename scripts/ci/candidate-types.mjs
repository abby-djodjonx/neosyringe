#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCandidate, verifyCandidate } from './lib/candidate.mjs';
import { consumerTypeCommands } from './lib/candidate-types.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const at = process.argv.indexOf('--candidate');
if (at < 0 || !process.argv[at + 1]) throw new Error('usage: candidate-types.mjs --candidate <manifest>');
const candidate = readCandidate(path.resolve(process.argv[at + 1]));
verifyCandidate(candidate);
for (const args of consumerTypeCommands(candidate)) {
    const ran = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
    if (ran.error) throw ran.error;
    if (ran.status !== 0) throw new Error(`consumer types failed: ${args.join(' ')}`);
}
console.log('candidate consumer types: source and exact archives passed');
