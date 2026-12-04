import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { CHECKS, DEFAULT_OPTIONS, lintTask } from "./lint.js";
import { formatMarkdown, formatSummary, formatText } from "./report.js";
import { makeRunner } from "./runner.js";
import { findTaskDirs, loadTask, TaskError } from "./task.js";
import type { LintOptions, TaskReport } from "./types.js";

const HELP = `Usage: tasklint [options] <task-dir | tasks-dir>...

Checks AI coding-evaluation tasks for problems that make them unreliable.

Options:
  --backend <local|docker>   where to run tests (default: local)
  --image-prefix <name>      docker image prefix, images are <prefix>-<environment>:latest (default: bugbench)
  --environments <dir>       directory with <environment>/Dockerfile (default: searched near the task)
  --repeat <n>               runs per flakiness check (default: ${DEFAULT_OPTIONS.repeat})
  --max-mutants <n>          mutants per task, 0 disables mutation testing (default: ${DEFAULT_OPTIONS.maxMutants})
  --only <checks>            comma separated: ${CHECKS.map((c) => c.name).join(", ")}
  --fast                     static checks only, nothing is executed
  --json                     print JSON instead of text
  --markdown <file>          also write a markdown report
  -v, --verbose              show informational findings
  -h, --help                 show this help
`;

function positiveInt(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new TaskError(`--${name} must be a non-negative integer`);
  return n;
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      backend: { type: "string", default: "local" },
      "image-prefix": { type: "string" },
      environments: { type: "string" },
      repeat: { type: "string" },
      "max-mutants": { type: "string" },
      only: { type: "string" },
      fast: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      markdown: { type: "string" },
      verbose: { type: "boolean", short: "v", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help || !positionals.length) {
    process.stdout.write(HELP);
    return values.help ? 0 : 2;
  }

  const only = values.only?.split(",").map((s) => s.trim()).filter(Boolean);
  const unknown = only?.filter((name) => !CHECKS.some((c) => c.name === name));
  if (unknown?.length) throw new TaskError(`unknown check(s): ${unknown.join(", ")}`);

  const options: LintOptions = {
    repeat: positiveInt(values.repeat, "repeat", DEFAULT_OPTIONS.repeat),
    maxMutants: positiveInt(values["max-mutants"], "max-mutants", DEFAULT_OPTIONS.maxMutants),
    fast: values.fast ?? false,
    only,
    environmentsDir: values.environments,
  };
  const runner = makeRunner(values.backend ?? "local", values["image-prefix"]);

  const reports: TaskReport[] = [];
  for (const dir of findTaskDirs(positionals)) {
    let report: TaskReport;
    try {
      report = await lintTask(loadTask(dir), runner, options);
    } catch (err) {
      if (!(err instanceof TaskError)) throw err;
      report = {
        task: dir,
        path: dir,
        score: 0,
        passed: false,
        checks: [{ name: "structure", findings: [{ severity: "error", message: err.message }], metrics: {}, durationMs: 0 }],
      };
    }
    reports.push(report);
    if (!values.json) console.log(formatText(report, values.verbose) + "\n");
  }

  if (values.json) console.log(JSON.stringify(reports, null, 2));
  else if (reports.length > 1) console.log(formatSummary(reports));

  if (values.markdown) writeFileSync(values.markdown, formatMarkdown(reports));
  return reports.every((r) => r.passed) ? 0 : 1;
}
