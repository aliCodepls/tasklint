import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { lintTask, score } from "../src/lint.js";
import { main } from "../src/main.js";
import { formatMarkdown } from "../src/report.js";
import { LocalRunner } from "../src/runner.js";
import { loadTask } from "../src/task.js";
import type { LintOptions, TaskReport } from "../src/types.js";

const fixtures = fileURLToPath(new URL("../../fixtures/", import.meta.url));
const environmentsDir = join(fixtures, "environments");
const options: LintOptions = { repeat: 3, maxMutants: 20, fast: false, environmentsDir };
const runner = new LocalRunner();

const reports = new Map<string, Promise<TaskReport>>();
function lint(name: string): Promise<TaskReport> {
  if (!reports.has(name)) reports.set(name, lintTask(loadTask(join(fixtures, "tasks", name)), runner, options));
  return reports.get(name)!;
}

const findings = (report: TaskReport, check: string) => report.checks.find((c) => c.name === check)!.findings;
const messages = (report: TaskReport, check: string, severity?: string) =>
  findings(report, check).filter((f) => !severity || f.severity === severity).map((f) => f.message);

const scratch: string[] = [];
after(() => scratch.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

test("a well made task passes cleanly", async () => {
  const report = await lint("good-add");
  assert.equal(report.passed, true);
  assert.equal(report.score, 100);
  const mutation = report.checks.find((c) => c.name === "mutation")!;
  assert.equal(mutation.metrics.score, 1);
});

test("weak task: unpinned environment, leaked test, weak tests", async () => {
  const report = await lint("weak-max");
  assert.equal(report.passed, false);
  assert.ok(messages(report, "dependencies", "error").some((m) => m.includes("python:latest")));
  assert.ok(messages(report, "dependencies").some((m) => m.includes("requirements.txt")));
  assert.ok(messages(report, "leakage").some((m) => m.includes("copied from the hidden tests")));
  assert.ok(messages(report, "structure").some((m) => m.includes("very short")));

  const mutation = report.checks.find((c) => c.name === "mutation")!;
  assert.ok(mutation.metrics.score! < 0.8);
  const survivors = mutation.findings[0]!.details!.join("\n");
  assert.match(survivors, /values\[1\]/);
  assert.match(survivors, /value >= best/);
});

test("flaky hidden tests are detected", async () => {
  const report = await lint("flaky-counter");
  assert.equal(report.passed, false);
  assert.ok(messages(report, "flakiness", "error").some((m) => m.includes("reference")));
});

test("a reference solution that fails is an error", async () => {
  const report = await lint("broken-reference");
  assert.equal(report.passed, false);
  assert.ok(messages(report, "behaviour", "error").some((m) => m.includes("fail with the reference")));
});

test("hidden tests that pass on the original code are an error", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tasklint-test-"));
  scratch.push(dir);
  const task = join(dir, "good-add");
  cpSync(join(fixtures, "tasks", "good-add"), task, { recursive: true });
  writeFileSync(join(task, "hidden", "test_calc_hidden.py"), "def test_nothing():\n    assert True\n");

  const report = await lintTask(loadTask(task), runner, { ...options, only: ["behaviour"] });
  assert.ok(messages(report, "behaviour", "error").some((m) => m.includes("do not detect the bug")));
});

test("structure errors skip the checks that execute code", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tasklint-test-"));
  scratch.push(dir);
  const task = join(dir, "good-add");
  cpSync(join(fixtures, "tasks", "good-add"), task, { recursive: true });
  rmSync(join(task, "hidden"), { recursive: true });

  const report = await lintTask(loadTask(task), runner, options);
  assert.equal(report.passed, false);
  assert.equal(report.checks.find((c) => c.name === "behaviour")!.skipped, "task structure has errors");
});

test("fast mode runs nothing", async () => {
  const report = await lintTask(loadTask(join(fixtures, "tasks", "flaky-counter")), runner, { ...options, fast: true });
  assert.equal(report.passed, true);
  assert.ok(report.checks.filter((c) => c.skipped === "--fast").length === 3);
});

test("score subtracts per finding", () => {
  const check = (severities: Array<"error" | "warning" | "info">) => ({
    name: "x",
    metrics: {},
    durationMs: 0,
    findings: severities.map((severity) => ({ severity, message: "" })),
  });
  assert.equal(score([check(["info", "info"])]), 100);
  assert.equal(score([check(["warning"]), check(["error"])]), 68);
  assert.equal(score([check(Array(5).fill("error"))]), 0);
});

test("markdown report lists every task", async () => {
  const text = formatMarkdown([await lint("good-add"), await lint("weak-max")]);
  assert.match(text, /\| good-add \| 100 \| pass \|/);
  assert.match(text, /\| weak-max \| \d+ \| \*\*fail\*\* \|/);
  assert.match(text, /## weak-max/);
});

test("cli exit codes and json output", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tasklint-test-"));
  scratch.push(dir);
  const out = join(dir, "report.md");
  const logs: string[] = [];
  const original = console.log;
  console.log = (text: string) => logs.push(text);
  try {
    const ok = await main([join(fixtures, "tasks", "good-add"), "--environments", environmentsDir, "--repeat", "2", "--json", "--markdown", out]);
    const bad = await main([join(fixtures, "tasks", "weak-max"), "--fast", "--environments", environmentsDir]);
    assert.equal(ok, 0);
    assert.equal(bad, 1);
  } finally {
    console.log = original;
  }
  const parsed = JSON.parse(logs[0]!) as TaskReport[];
  assert.equal(parsed[0]!.task, "good-add");
  assert.match(readFileSync(out, "utf8"), /# TaskLint report/);
});
