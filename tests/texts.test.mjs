import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const letter = "\\p{L}ʼ";
/** «ми», «наш» and verbs of the first person: «додаємо», «приберемо», «можемо». */
const firstPerson = new RegExp(`(?<![${letter}])(?!окремо)(?:[${letter}]*(?:ємо|имо|їмо|демо|жемо|ремо|шемо|чемо|вімо|ємось|ємося|имося)|ми|нам|нас|нами|наш[${letter}]*)(?![${letter}])`, 'giu');

test('тексти сайту безособові: каталог не говорить «ми»', () => {
  assert.deepEqual('Ми додаємо, приберемо, відповімо; окремо й наші ігри з друзями'.match(firstPerson), ['Ми', 'додаємо', 'приберемо', 'відповімо', 'наші']);
  const found = globSync(['src/**/*.astro', 'src/lib/**/*.ts', 'worker/*.js', 'src/data/tags.json'], { cwd: root }).sort()
    .flatMap(path => (readFileSync(new URL(path, root), 'utf8').match(firstPerson) ?? []).map(word => `${path}: ${word}`));
  assert.deepEqual(found, []);
});
