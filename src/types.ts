import type { Runner } from "./runner.js";
import type { Task } from "./task.js";

export type Severity = "error" | "warning" | "info";

export interface Finding {
  severity: Severity;
  message: string;
  details?: string[];
}

export interface CheckResult {
  name: string;
  findings: Finding[];
  metrics: Record<string, number>;
  durationMs: number;
  skipped?: string;
}

export interface LintOptions {
  repeat: number;
  maxMutants: number;
  fast: boolean;
  only?: string[];
  environmentsDir?: string;
}

export interface CheckContext {
  task: Task;
  runner: Runner;
  options: LintOptions;
}

export interface CheckOutput {
  findings: Finding[];
  metrics?: Record<string, number>;
}

export interface Check {
  name: string;
  executes: boolean;
  run(ctx: CheckContext): Promise<CheckOutput>;
}

export interface TaskReport {
  task: string;
  path: string;
  score: number;
  passed: boolean;
  checks: CheckResult[];
}

export const error = (message: string, details?: string[]): Finding => ({ severity: "error", message, details });
export const warning = (message: string, details?: string[]): Finding => ({ severity: "warning", message, details });
export const info = (message: string, details?: string[]): Finding => ({ severity: "info", message, details });
