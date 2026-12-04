import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

import { parseDiff } from "../diff.js";
import { listFiles } from "./structure.js";
import { taskPaths } from "../task.js";
import { warning, type Check, type Finding } from "../types.js";

const MIN_LENGTH = 25;

const normalize = (line: string) => line.trim().replace(/\s+/g, " ");

export function significantLines(text: string): string[] {
  return [...new Set(text.split("\n").map(normalize))].filter(
    (line) => line.length >= MIN_LENGTH && !/^(import|from|export|const|let|def|test\(|it\(|describe\()\b/.test(line),
  );
}

export function addedLines(patch: string): string[] {
  return patch
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => normalize(line.slice(1)))
    .filter((line) => line.length >= MIN_LENGTH);
}

export function linesFoundIn(haystack: string, needles: string[]): string[] {
  const text = normalize(haystack.replace(/\n/g, " "));
  return needles.filter((needle) => text.includes(needle));
}

export const leakage: Check = {
  name: "leakage",
  executes: false,
  async run({ task }) {
    const findings: Finding[] = [];
    const paths = taskPaths(task);
    const issue = existsSync(paths.issue) ? readFileSync(paths.issue, "utf8") : "";
    const patch = existsSync(paths.patch) ? readFileSync(paths.patch, "utf8") : "";
    const hiddenFiles = listFiles(paths.hidden);
    const repoFiles = listFiles(paths.repo);

    const hiddenText = hiddenFiles.map((file) => readFileSync(join(paths.hidden, file), "utf8")).join("\n");
    const leakedTests = linesFoundIn(issue, significantLines(hiddenText));
    if (leakedTests.length) {
      findings.push(warning("ISSUE.md contains lines copied from the hidden tests", leakedTests.slice(0, 5)));
    }

    const leakedFix = linesFoundIn(issue, addedLines(patch));
    if (leakedFix.length) {
      findings.push(warning("ISSUE.md contains lines from the reference solution", leakedFix.slice(0, 5)));
    }

    const repoNames = new Set(repoFiles.map((file) => basename(file)));
    const sharedHelpers = /^(conftest\.py|__init__\.py|[\w-]*(fake|fixture|helper|mock)s?[\w-]*\.(py|[jt]s))$/i;
    const duplicated = hiddenFiles.filter((file) => repoNames.has(basename(file)) && !sharedHelpers.test(basename(file)));
    if (duplicated.length) {
      findings.push(warning("hidden test files share names with files in repo/, which can shadow or reveal them", duplicated));
    }

    const repoText = repoFiles
      .filter((file) => !/\.(png|jpe?g|gif|ico|zip|gz)$/.test(file))
      .map((file) => readFileSync(join(paths.repo, file), "utf8"))
      .join("\n");
    const hiddenInRepo = linesFoundIn(repoText, significantLines(hiddenText).filter((line) => /assert|expect|equal/.test(line)));
    if (hiddenInRepo.length >= 3) {
      findings.push(warning(`${hiddenInRepo.length} hidden assertions also appear in repo/`, hiddenInRepo.slice(0, 5)));
    }

    const changes = parseDiff(patch);
    const newFiles = changes.filter((c) => c.isNew).map((c) => c.path);
    const existing = newFiles.filter((file) => existsSync(join(paths.repo, file)));
    if (existing.length) {
      findings.push(warning("solution.patch creates files that already exist in repo/", existing));
    }

    return { findings };
  },
};
