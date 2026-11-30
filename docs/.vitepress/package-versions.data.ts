import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PackageVersion {
  readonly name: string;
  readonly directory: string;
  readonly version: string;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function loadPackageVersions(directory = root): PackageVersion[] {
  const packages = path.join(directory, 'packages');
  return readdirSync(packages).sort().flatMap(name => {
    const file = path.join(packages, name, 'package.json');
    if (!existsSync(file)) return [];
    const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof manifest !== 'object' || manifest === null || !('name' in manifest) || typeof manifest.name !== 'string'
      || !('version' in manifest) || typeof manifest.version !== 'string') throw new Error(`invalid package manifest: ${file}`);
    return [{ name: manifest.name, directory: `packages/${name}`, version: manifest.version }];
  });
}

export default {
  watch: [path.join(root, 'packages/*/package.json')],
  load: () => loadPackageVersions(),
};
