import type { CheckResult, Severity, TaskReport } from "./types.js";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number) => (text: string) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const red = paint(31);
const yellow = paint(33);
const green = paint(32);
const dim = paint(2);
const bold = paint(1);

const RANK: Record<Severity, number> = { error: 3, warning: 2, info: 1 };

function worst(check: CheckResult): Severity | "ok" {
  let top: Severity | "ok" = "ok";
  for (const finding of check.findings) {
    if (top === "ok" || RANK[finding.severity] > RANK[top]) top = finding.severity;
  }
  return top;
}

const ICON = {
  error: () => red("✗"),
  warning: () => yellow("!"),
  info: () => green("✓"),
  ok: () => green("✓"),
};

export function formatText(report: TaskReport, verbose = false): string {
  const status = report.passed ? green("PASS") : red("FAIL");
  const lines = [`${bold(report.task)}  ${status}  score ${report.score}`];

  for (const check of report.checks) {
    const name = check.name.padEnd(13);
    if (check.skipped) {
      lines.push(`  ${dim("-")} ${dim(name)} ${dim(`skipped (${check.skipped})`)}`);
      continue;
    }
    const state = worst(check);
    const shown = check.findings.filter((f) => verbose || f.severity !== "info" || check.name === "mutation");
    const time = dim(`${(check.durationMs / 1000).toFixed(1)}s`);
    if (!shown.length) {
      lines.push(`  ${ICON[state]()} ${name} ${time}`);
      continue;
    }
    shown.forEach((finding, i) => {
      const prefix = i === 0 ? `  ${ICON[state]()} ${name} ` : `    ${" ".repeat(13)} `;
      const mark = finding.severity === "error" ? red(finding.message) : finding.severity === "warning" ? yellow(finding.message) : finding.message;
      lines.push(prefix + mark + (i === 0 ? `  ${time}` : ""));
      for (const detail of finding.details ?? []) {
        for (const line of detail.split("\n")) lines.push(`${" ".repeat(20)}${dim(line)}`);
      }
    });
  }
  return lines.join("\n");
}

export function formatSummary(reports: TaskReport[]): string {
  const failed = reports.filter((r) => !r.passed).length;
  const average = reports.length ? Math.round(reports.reduce((s, r) => s + r.score, 0) / reports.length) : 0;
  const text = `${reports.length - failed}/${reports.length} tasks passed, average score ${average}`;
  return failed ? red(text) : green(text);
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

export function formatMarkdown(reports: TaskReport[]): string {
  const names = [...new Set(reports.flatMap((r) => r.checks.map((c) => c.name)))];
  const symbol = (check: CheckResult | undefined) => {
    if (!check) return "";
    if (check.skipped) return "skipped";
    const state = worst(check);
    if (check.name === "mutation" && check.metrics.score !== undefined) {
      return `${state === "error" ? "✗" : state === "warning" ? "!" : "✓"} ${Math.round(check.metrics.score * 100)}%`;
    }
    return state === "error" ? "✗" : state === "warning" ? "!" : "✓";
  };

  const out = [
    "# TaskLint report",
    "",
    `| Task | Score | Status | ${names.join(" | ")} |`,
    `|---|---|---|${names.map(() => "---").join("|")}|`,
    ...reports.map((r) => `| ${r.task} | ${r.score} | ${r.passed ? "pass" : "**fail**"} | ${names.map((n) => symbol(r.checks.find((c) => c.name === n))).join(" | ")} |`),
    "",
  ];

  for (const report of reports) {
    const findings = report.checks.flatMap((c) => c.findings.filter((f) => f.severity !== "info").map((f) => ({ check: c.name, ...f })));
    if (!findings.length) continue;
    out.push(`## ${report.task}`, "");
    for (const f of findings) {
      out.push(`- **${f.severity}** (${f.check}): ${cell(f.message)}`);
      for (const detail of f.details ?? []) out.push(`  - \`${cell(detail).slice(0, 200)}\``);
    }
    out.push("");
  }
  return out.join("\n");
}
