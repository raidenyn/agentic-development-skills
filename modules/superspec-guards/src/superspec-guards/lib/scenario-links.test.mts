// The text side of the scenario reminder (spec "A test names its scenario", "Changed tests of a
// scenario", "An updated scenario"), without files or git.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byWords, changedLinks, isTestPath, isUpdated, scenariosOf, testBlocks, words } from './scenario-links.mts';

const SPEC = (then = 'the cart is empty') =>
  `# cart\n\n### Requirement: Clearing\nThe cart SHALL clear.\n\n#### Scenario: Cart is cleared\n- **WHEN** the user clears it\n- **THEN** ${then}\n\n#### Scenario: Subagent\n- **WHEN** x\n- **THEN** y\n`;
const SCENARIOS = byWords(scenariosOf('cart', SPEC()));
const KEY = new Set(['cart is cleared']);
const js = (title: string, body: string) => `test('${title}', () => {\n  ${body}\n});\n`;
const change = (before: string | null, after: string | null, path = 'a.test.js') => ({ path, before, after });
const changed = (...changes: ReturnType<typeof change>[]) => changedLinks(changes, SCENARIOS);

test('Title, title with a detail, and a longer sentence', () => {
  assert.equal(testBlocks(js('Cart is cleared', 'a()'), KEY).size, 1);
  assert.equal(testBlocks(js('cart is `cleared`: twice', 'a()'), KEY).size, 1);
  assert.equal(testBlocks(js('the old cart is cleared on logout', 'a()'), KEY).size, 0);
});

test('Languages: the same scenario is found in each form', () => {
  const forms = {
    python: 'def test_cart_is_cleared():\n    a()\n\ndef test_other():\n    b()\n',
    java: '  @Test\n  void cartIsCleared() {\n    a();\n  }\n\n  void other() {\n    b();\n  }\n',
    csharp: '  public void CartIsCleared()\n  {\n    a();\n  }\n  public void Other()\n  {\n    b();\n  }\n',
    go: 'func TestCartIsCleared(t *testing.T) {\n\ta()\n}\n\nfunc TestOther(t *testing.T) {\n\tb()\n}\n',
    kotlin: 'fun `cart is cleared`() {\n  a()\n}\nfun other() {\n  b()\n}\n',
    multiline: 'test(\n  "Cart is cleared",\n  async () => {\n    a();\n  },\n);\ntest("other", () => {\n  b();\n});\n',
    displayName:
      '  @Test\n  @DisplayName("Cart is cleared")\n  void clears() {\n    a();\n  }\n\n  void other() {\n    b();\n  }\n',
    annotationsOnOneLine:
      '  @Test @DisplayName("Cart is cleared") // slow\n  void clears() {\n    a();\n  }\n  void other() {\n    b();\n  }\n',
    markedAnnotation:
      '  // Scenario: Cart is cleared\n  @Test\n  void clears() {\n    a();\n  }\n  void other() {\n    b();\n  }\n',
    markedDecorator:
      '# Scenario: Cart is cleared\n@pytest.mark.slow  # reason\ndef test_x():\n    a()\n\ndef test_other():\n    b()\n',
    task: '  [Fact]\n  public async Task CartIsCleared()\n  {\n    a();\n  }\n  public async Task Other()\n  {\n    b();\n  }\n',
    typedEach: "it.each<Row>([[f(1)]])('Cart is cleared', () => {\n  a();\n});\nit('other', () => {\n  b();\n});\n",
    each: "it.each(rows)('Cart is cleared', () => {\n  a();\n});\nit('other', () => {\n  b();\n});\n",
    table: "it.each([\n  [1],\n])('Cart is cleared', () => {\n  a();\n});\nit('other', () => {\n  b();\n});\n",
    eachTitleBelow:
      "it.each(rows)(\n  'Cart is cleared',\n  () => {\n    a();\n  },\n);\nit('other', () => {\n  b();\n});\n",
    tableTitleBelow:
      "it.each([\n  [1],\n])(\n  'Cart is cleared',\n  () => {\n    a();\n  },\n);\nit('other', () => {\n  b();\n});\n",
    rspec: "it 'Cart is cleared' do\n  a()\nend\nit 'other' do\n  b()\nend\n",
    exunit: 'test "Cart is cleared", %{cart: cart} do\n  a()\nend\ntest "other" do\n  b()\nend\n',
    crlf: "it('Cart is cleared', () => {\r\n  a();\r\n});\r\nit('other', () => {\r\n  b();\r\n});\r\n",
    marker:
      '// Scenario: Cart is cleared\n// more words\ntest("clear", () => {\n  a();\n});\ntest("other", () => {\n  b();\n});\n',
    ruby: "it 'x' do\nend\n# Scenario: Cart is cleared\nit 'clears' do\n  a()\nend\nit 'other' do\n  b()\nend\n",
  };
  for (const [name, text] of Object.entries(forms)) {
    const blocks = testBlocks(text, KEY).get('cart is cleared');
    assert.equal(blocks?.length, 1, name);
    assert.match(blocks[0]!, /a\(\)/, name);
    assert.doesNotMatch(blocks[0]!, /b\(\)/, name);
  }
});

test('A sentence that only starts like a call without parentheses names no test', () => {
  assert.equal(testBlocks("it 'Cart is cleared' happens here\n", KEY).size, 0);
});

test('A signature over several lines keeps its body', () => {
  const text = 'def test_cart_is_cleared(\n    cart,\n):\n    a()\n\ndef test_other():\n    b()\n';
  assert.match(testBlocks(text, KEY).get('cart is cleared')![0]!, /a\(\)$/);
});

test('A changed row of a table over several lines is a change', () => {
  const table = (row: string) => `it.each([\n  [${row}],\n])('Cart is cleared', () => {\n  a();\n});\n`;
  assert.equal(changed(change(table('1'), table('2'))).length, 1);
});

test('A named group counts as one test', () => {
  const group = (inner: string) => `describe('Cart is cleared', () => {\n  ${inner}\n});\n`;
  assert.equal(changed(change(group('one();'), group('one();\n  two();'))).length, 1);
});

test('A title that is not closed on its line is passed over, however many escapes it has', () => {
  for (const open of ['test(`', "test('", '])("', 'test(\n  `'])
    assert.equal(testBlocks(`${open}${'a\\n'.repeat(200)}\n`, KEY).size, 0);
});

test('A line over 1000 characters names no test', () => {
  assert.equal(testBlocks(js('Cart is cleared', 'a()').replace('() =>', `(${'x'.repeat(1000)}) =>`), KEY).size, 0);
});

test('One of two equal tests removed is no change', () => {
  const was = js('Cart is cleared', 'a()');
  assert.deepEqual(changed(change(was + was, was)), []);
});

test('The digest leaves out an unchanged test of the same name in another changed file', () => {
  const edit = change(js('Cart is cleared', 'a()'), js('Cart is cleared', 'b()'));
  const same = js('Cart is cleared', 'c()');
  const other = change(same + js('other', 'x()'), same + js('other', 'y()'), 'b.test.js');
  assert.equal(changed(edit)[0]!.content, changed(edit, other)[0]!.content);
});

test('A comment that closes on its line names the scenario', () => {
  assert.equal(testBlocks('/* Scenario: Cart is cleared */\ntest("x", () => {\n  a();\n});\n', KEY).size, 1);
});

test('A one-word scenario links nothing', () => {
  assert.deepEqual([...SCENARIOS.keys()], ['cart is cleared']);
});

test('Changed, removed, renamed: the scenario is found once, with its files', () => {
  const was = js('Cart is cleared', 'a()');
  for (const now of [js('Cart is cleared', 'b()'), '', js('Cart is kept', 'a()'), null]) {
    const found = changed(change(was, now));
    assert.equal(found.length, 1);
    assert.deepEqual(found[0]!.scenarios, [{ capability: 'cart', name: 'Cart is cleared' }]);
    assert.deepEqual(found[0]!.paths, ['a.test.js']);
  }
});

test('Another test of the file, an added test, a move and new indentation are no change', () => {
  const was = js('Cart is cleared', 'a()');
  assert.deepEqual(changed(change(was + js('other', 'x()'), was + js('other', 'y()'))), []);
  assert.deepEqual(changed(change(was, was + js('Cart is cleared: again', 'c()'))), []);
  assert.deepEqual(changed(change(was, null), change(null, was, 'b.test.js')), []);
  assert.deepEqual(changed(change(was, was.replace('  a()', '      a()\n'))), []);
});

test('The digest follows the test, the key does not', () => {
  const was = js('Cart is cleared', 'a()');
  const [one] = changed(change(was, js('Cart is cleared', 'b()')));
  const [two] = changed(change(was, js('Cart is cleared', 'c()')));
  assert.equal(one!.key, two!.key);
  assert.notEqual(one!.content, two!.content);
});

test('An updated scenario: in the spec, or in a delta that modifies or removes its requirement', () => {
  const [scenario] = scenariosOf('cart', SPEC());
  const delta = (kind: string, text: string) => `## ${kind} Requirements\n\n${text.slice(text.indexOf('### '))}`;
  assert.equal(isUpdated(scenario!, SPEC(), []), false);
  assert.equal(isUpdated(scenario!, SPEC('the cart is gone'), []), true);
  assert.equal(isUpdated(scenario!, null, []), true);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('MODIFIED', SPEC())]), false);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('MODIFIED', SPEC('the cart is gone'))]), true);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('MODIFIED', '### Requirement: Clearing\nx\n')]), true);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('REMOVED', '### Requirement: Clearing\n')]), true);
  assert.equal(isUpdated(scenario!, SPEC(), [delta('MODIFIED', '### Requirement: Other\nx\n')]), false);
});

test('Test paths', () => {
  for (const path of [
    'a.test.mts',
    'x_test.go',
    'test_a.py',
    'src/test/java/A.java',
    'ATest.kt',
    'tests/a.rs',
    'b_spec.rb',
  ])
    assert.ok(isTestPath(path), path);
  for (const path of ['src/latest.ts', 'contest/a.ts', 'README.md', 'openspec/specs/test/spec.md'])
    assert.ok(!isTestPath(path), path);
});

test('Words of a name', () => {
  assert.equal(words("Owner's `verify-gate` run"), 'owners verify gate run');
  assert.equal(words("Owner\\'s run"), 'owners run');
  assert.equal(words('HTTPServer2Starts'), 'httpserver2 starts');
});
