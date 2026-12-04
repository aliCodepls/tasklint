import assert from "node:assert/strict";
import { test } from "node:test";

import { applyMutant, generateMutants, mutateLine, normalizeLanguage, sample, stringSpans } from "../src/mutate.js";

const mutated = (line: string, lang: "python" | "javascript") => mutateLine(line, lang).map((m) => m.mutated);

test("flips comparisons without touching arrows", () => {
  const out = mutated("const ok = items.filter((x) => x.size >= limit);", "javascript");
  assert.ok(out.includes("const ok = items.filter((x) => x.size > limit);"));
  assert.ok(out.every((line) => line.includes("=>")));
});

test("swaps equality operators longest first", () => {
  const out = mutated("if (a === b) return;", "javascript");
  assert.ok(out.includes("if (a !== b) return;"));
  assert.ok(!out.some((line) => line.includes("!===") || line.includes("!=== ")));
});

test("python logical and boolean operators", () => {
  const out = mutated("    ok = ready and not done or False", "python");
  assert.ok(out.includes("    ok = ready or not done or False"));
  assert.ok(out.includes("    ok = ready and done or False"));
  assert.ok(out.includes("    ok = ready and not done or True"));
});

test("does not mutate inside strings or comments", () => {
  assert.deepEqual(mutated('    msg = "a < b and c == d"', "python").filter((l) => l.includes('"a <= b')), []);
  assert.deepEqual(mutated("    x = 1  # 2 > 1", "python").filter((l) => l.includes("# 3")), []);
});

test("skips imports, comments and blank lines", () => {
  assert.deepEqual(mutateLine("from x import y", "python"), []);
  assert.deepEqual(mutateLine("import { a } from './a.js';", "javascript"), []);
  assert.deepEqual(mutateLine("   ", "python"), []);
  assert.deepEqual(mutateLine("// x > 1", "javascript"), []);
});

test("number literals are bumped but not identifiers or floats", () => {
  const out = mutated("    total = item2 + values[0] * 1.5", "python");
  assert.ok(out.includes("    total = item2 + values[1] * 1.5"));
  assert.ok(!out.some((l) => l.includes("item3") || l.includes("2.5") || l.includes("1.6")));
});

test("statement deletion keeps python valid and skips block headers", () => {
  assert.ok(mutated("        self._data.move_to_end(key)", "python").includes("        pass"));
  assert.ok(!mutated("    if x:", "python").includes("    pass"));
  assert.ok(!mutated("    foo(a,", "python").includes("    pass"));
});

test("return values are replaced", () => {
  assert.ok(mutated("    return total", "python").includes("    return None"));
  assert.ok(mutated("  return total;", "javascript").includes("  return undefined;"));
  assert.ok(!mutated("    return None", "python").includes("    return None "));
});

test("string spans handle escapes", () => {
  assert.deepEqual(stringSpans(`a = "x\\"y" + 'z'`), [[4, 10], [13, 16]]);
});

test("generate and apply on specific lines", () => {
  const source = "def f(a, b):\n    return a + b\n";
  const mutants = generateMutants("f.py", source, [2], "python");
  assert.ok(mutants.length >= 2);
  const minus = mutants.find((m) => m.mutated.includes("a - b"))!;
  assert.equal(applyMutant(source, minus), "def f(a, b):\n    return a - b\n");
});

test("sampling is deterministic and bounded", () => {
  const items = Array.from({ length: 100 }, (_, i) => i);
  assert.deepEqual(sample(items, 4), [0, 25, 50, 75]);
  assert.deepEqual(sample(items.slice(0, 3), 10), [0, 1, 2]);
  assert.deepEqual(sample(items, 0), []);
});

test("language names", () => {
  assert.equal(normalizeLanguage("Python"), "python");
  assert.equal(normalizeLanguage("TypeScript"), "javascript");
  assert.equal(normalizeLanguage("rust"), null);
});
