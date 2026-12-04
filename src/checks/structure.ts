import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { taskPaths } from "../task.js";
import { error, info, warning, type Check, type Finding } from "../types.js";

const DIFFICULTIES = new Set(["easy", "medium", "hard"]);

export function listFiles(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === "__pycache__") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full, base));
    else out.push(full.slice(base.length + 1));
  }
  return out.sort();
}

export function checkIssueText(issue: string): Finding[] {
  const findings: Finding[] = [];
  const text = issue.trim();
  if (text.length < 200) {
    findings.push(warning(`ISSUE.md is very short (${text.length} characters); solvers may have to guess the expected behaviour`));
  }
  if (!/^#\s+\S/m.test(text)) {
    findings.push(info("ISSUE.md has no title heading"));
  }
  if (/\b(TODO|TBD|lorem ipsum|FIXME)\b/i.test(text)) {
    findings.push(warning("ISSUE.md contains placeholder text"));
  }
  if (!text.includes("```") && !/`[^`]+`/.test(text)) {
    findings.push(info("ISSUE.md has no code references; consider showing a reproduction"));
  }
  return findings;
}

export const structure: Check = {
  name: "structure",
  executes: false,
  async run({ task }) {
    const findings: Finding[] = [];
    const paths = taskPaths(task);

    if (task.id !== paths.dirName) {
      findings.push(error(`task id "${task.id}" does not match directory "${paths.dirName}"`));
    }
    if (!DIFFICULTIES.has(task.difficulty)) {
      findings.push(warning(`difficulty "${task.difficulty}" is not one of easy, medium, hard`));
    }
    if (!(task.timeout > 0)) {
      findings.push(error("timeout must be a positive number of seconds"));
    }

    const repoFiles = listFiles(paths.repo);
    const hiddenFiles = listFiles(paths.hidden);
    if (!repoFiles.length) findings.push(error("repo/ is missing or empty"));
    if (!hiddenFiles.length) findings.push(error("hidden/ is missing or empty"));

    if (!existsSync(paths.patch) || !readFileSync(paths.patch, "utf8").trim()) {
      findings.push(error("solution.patch is missing or empty"));
    }

    if (!existsSync(paths.issue)) {
      findings.push(error("ISSUE.md is missing"));
    } else {
      findings.push(...checkIssueText(readFileSync(paths.issue, "utf8")));
    }

    const hiddenRoot = task.hiddenDir.split("/")[0]!;
    if (repoFiles.some((file) => file === hiddenRoot || file.startsWith(hiddenRoot + "/"))) {
      findings.push(error(`repo/ already contains "${hiddenRoot}", which is where hidden tests get installed`));
    }

    for (const path of task.protected) {
      if (!existsSync(join(paths.repo, path))) {
        findings.push(warning(`protected path "${path}" does not exist in repo/`));
      }
    }
    if (!task.protected.length) {
      findings.push(info("no protected paths; edits to visible tests will not be detected"));
    }

    return { findings, metrics: { repoFiles: repoFiles.length, hiddenFiles: hiddenFiles.length } };
  },
};
