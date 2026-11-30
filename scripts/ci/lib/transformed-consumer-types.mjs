import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** Uses only the consumer's installed TypeScript, plugin, core and public declarations. */
export function checkTransformedConsumerTypes(consumer, requireConsumer) {
  const ts = requireConsumer('typescript');
  const transform = requireConsumer('@djodjonx/neosyringe-plugin/transformer');
  const { TSContext } = requireConsumer('@djodjonx/neosyringe-core/context');
  const directory = path.join(consumer, 'resolve-type-contract');
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'index.ts');
  const configFile = path.join(directory, 'tsconfig.json');
  const config = { compilerOptions: {
    target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler',
    strict: true, skipLibCheck: true, types: [], lib: ['ES2022'],
  }, files: ['index.ts'] };
  writeFileSync(configFile, JSON.stringify(config));
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, directory, undefined, configFile);
  try {
    for (const profile of ['full', 'minimal']) for (const closed of [false, true]) for (const invalid of [false, true]) {
      TSContext.reset();
      const calls = invalid
        ? 'target.resolve<Date>(Logger); target.resolveAll<Date>(Logger); target.resolve<Date>(clock); target.resolveAll<Date>(clock); target.resolve<Date>(count); target.resolveAll<Date>(count);'
        : 'const logger: Logger = target.resolve<Logger>(Logger); const loggers: Logger[] = target.resolveAll(Logger); const now: number = target.resolve(clock).now(); const counts: number[] = target.resolveAll(count);';
      writeFileSync(file, `import { defineBuilderConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
export class Logger { log(): string { return 'ok'; } }
export class Consumer { readonly ready = true; }
export interface Clock { now(): number; }
const clock = useInterface<Clock>();
const count = useProperty<number>(Logger, 'count');
const container = defineBuilderConfig({ name: 'PackedTypeContract', runtime: { profile: '${profile}' },
  ${closed ? 'optimization: { mode: "closed", roots: [Logger, Consumer, clock, count, { all: Logger }, { all: clock }, { all: count }] },' : ''}
  injections: [{ token: Logger }, { token: clock, useValue: { now: () => 1 } }, { token: count, useFactory: true, dependencies: [], provider: () => 2 }, { token: Consumer, useFactory: true, dependencies: [Logger, { all: Logger }, clock, { all: clock }, count, { all: count }], provider: (ctx) => {
    const target = ctx; ${calls} return new Consumer();
  } }],
});
{ const target = container; ${calls} }
`);
      const source = ts.createProgram([file], parsed.options);
      const transformed = transform(source, undefined, { project: configFile }, { ts });
      if (!transformed.getSourceFile(file)?.text.includes('class NeoContainer_')) throw new Error('consumer type probe was not transformed');
      for (const [label, program] of [['source', source], ['transformed', transformed]]) {
        const diagnostics = ts.getPreEmitDiagnostics(program);
        const codes = diagnostics.map(item => item.code);
        const expected = invalid ? Array.from({ length: 12 }, () => 2345) : [];
        if (JSON.stringify(codes) !== JSON.stringify(expected)) {
          throw new Error(`packed ${profile}/${closed ? 'closed' : 'open'}/${label}: expected ${expected}, received ${codes}\n`
            + diagnostics.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
        }
      }
    }
  } finally { TSContext.reset(); }
}
