import { behaviour } from "./checks/behaviour.js";
import { dependencies } from "./checks/dependencies.js";
import { flakiness } from "./checks/flakiness.js";
import { leakage } from "./checks/leakage.js";
import { mutation } from "./checks/mutation.js";
import { network } from "./checks/network.js";
import { structure } from "./checks/structure.js";
import type { Runner } from "./runner.js";
import type { Task } from "./task.js";
import type { Check, CheckResult, LintOptions, TaskReport } from "./types.js";

export const CHECKS: Check[] = [structure, dependencies, leakage, network, behaviour, flakiness, mutation];

export const DEFAULT_OPTIONS: LintOptions = { repeat: 5, maxMutants: 25, fast: false };

const PENALTY = { error: 25, warning: 7, info: 0 } as const;

export function score(results: CheckResult[]): number {
  const penalty = results.flatMap((r) => r.findings).reduce((sum, f) => sum + PENALTY[f.severity], 0);
  return Math.max(0, 100 - penalty);
}

export async function lintTask(task: Task, runner: Runner, options: LintOptions = DEFAULT_OPTIONS): Promise<TaskReport> {
  const results: CheckResult[] = [];
  let blocked = false;

  for (const check of CHECKS) {
    const started = performance.now();
    const base = { name: check.name, findings: [], metrics: {} };

    if (options.only && !options.only.includes(check.name)) continue;
    if (check.executes && options.fast) {
      results.push({ ...base, durationMs: 0, skipped: "--fast" });
      continue;
    }
    if (check.executes && blocked) {
      results.push({ ...base, durationMs: 0, skipped: "task structure has errors" });
      continue;
    }

    try {
      const output = await check.run({ task, runner, options });
      results.push({ ...base, findings: output.findings, metrics: output.metrics ?? {}, durationMs: performance.now() - started });
    } catch (err) {
      results.push({
        ...base,
        findings: [{ severity: "error", message: `check crashed: ${(err as Error).message}` }],
        durationMs: performance.now() - started,
      });
    }

    if (check.name === "structure" && results.at(-1)!.findings.some((f) => f.severity === "error")) {
      blocked = true;
    }
  }

  const passed = !results.some((r) => r.findings.some((f) => f.severity === "error"));
  return { task: task.id, path: task.root, score: score(results), passed, checks: results };
}
