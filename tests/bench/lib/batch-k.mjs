import { readFileSync } from 'node:fs';
import path from 'node:path';

export function readBatchK(file) {
  if (!file) return undefined;
  const raw = JSON.parse(readFileSync(path.resolve(file), 'utf8'));
  const table = raw?.params?.k;
  if (!table || typeof table !== 'object' || Array.isArray(table)) throw new Error('missing batch k');
  for (const row of Object.values(table)) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('missing batch k');
    for (const name of ['create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve']) {
      if (!Number.isSafeInteger(row[name]) || row[name] < 1) throw new Error('positive sizes required');
    }
  }
  return table;
}
