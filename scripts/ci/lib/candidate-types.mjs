export function consumerTypeCommands(candidate) {
  const fixtures = [
    ['positive', false, false], ['negative', true, false],
    ['positive-disposable', false, false], ['positive-nodom', false, false],
    ['negative-disposable', true, false], ['negative-ownership', true, false], ['negative-closed', true, false],
    ['ui-serialize/positive', false, true], ['ui-serialize/negative', true, true],
  ];
  return fixtures.flatMap(([fixture, negative, ui]) => {
    const name = ui ? '@djodjonx/neosyringe-ui' : '@djodjonx/neosyringe';
    const archive = candidate.packages.find(pkg => pkg.name === name);
    if (!archive) throw new Error(`missing candidate package ${name}`);
    return [false, true].map(packed => ['scripts/ci/consumer-types.mjs', `tests/consumer-types/${fixture}`,
      ...(ui ? ['--package', 'ui'] : []),
      ...(negative ? ['--expect-file', 'expected-diagnostic.txt'] : []), ...(packed ? ['--pack', archive.file] : [])]);
  });
}
