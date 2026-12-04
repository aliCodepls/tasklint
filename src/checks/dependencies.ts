import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { listFiles } from "./structure.js";
import { taskPaths, type Task } from "../task.js";
import { error, info, warning, type Check, type Finding } from "../types.js";

export function findDockerfile(task: Task, environmentsDir?: string): string | null {
  const candidates: string[] = [];
  if (environmentsDir) candidates.push(join(resolve(environmentsDir), task.environment, "Dockerfile"));
  let dir = task.root;
  for (let i = 0; i < 4; i++) {
    candidates.push(join(dir, "environments", task.environment, "Dockerfile"));
    candidates.push(join(dir, "Dockerfile"));
    dir = dirname(dir);
  }
  return candidates.find((path) => existsSync(path)) ?? null;
}

const PIP_INSTALL = /pip3?\s+install\s+([^&|;\n]+)/g;
const NPM_INSTALL = /npm\s+(?:install|i|add)\s+([^&|;\n]+)/g;

function packagesFrom(args: string): string[] {
  return args
    .split(/\s+/)
    .filter((token) => token && !token.startsWith("-") && !token.startsWith("$"));
}

export function checkDockerfile(text: string): Finding[] {
  const findings: Finding[] = [];
  const content = text.replace(/\\\n/g, " ");

  for (const match of content.matchAll(/^FROM\s+(?:--platform=\S+\s+)?(\S+)/gim)) {
    const image = match[1]!;
    if (image.includes("@sha256:")) continue;
    const tag = image.includes(":") ? image.slice(image.lastIndexOf(":") + 1) : "";
    if (!tag || tag === "latest") {
      findings.push(error(`base image "${image}" is not pinned to a version`));
    } else if (!/\d+\.\d+/.test(tag)) {
      findings.push(warning(`base image "${image}" uses a floating tag; pin a minor or patch version`));
    }
  }

  const loose: string[] = [];
  for (const match of content.matchAll(PIP_INSTALL)) {
    for (const pkg of packagesFrom(match[1]!)) {
      if (pkg === "." || pkg.endsWith(".txt") || pkg.startsWith("/")) continue;
      if (!pkg.includes("==")) loose.push(pkg);
    }
  }
  for (const match of content.matchAll(NPM_INSTALL)) {
    for (const pkg of packagesFrom(match[1]!)) {
      if (!/.+@\d/.test(pkg)) loose.push(pkg);
    }
  }
  if (loose.length) {
    findings.push(warning("Dockerfile installs packages without an exact version", loose));
  }
  return findings;
}

export function checkRequirements(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/#.*/, "").trim())
    .filter((line) => line && !line.startsWith("-"))
    .filter((line) => !/==\s*[\w.]+/.test(line));
}

export function checkPackageJson(text: string): string[] {
  const pkg = JSON.parse(text) as Record<string, Record<string, string> | undefined>;
  const loose: string[] = [];
  for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
    for (const [name, version] of Object.entries(pkg[section] ?? {})) {
      if (!/^\d+\.\d+\.\d+(?:[-+][\w.]+)?$/.test(version)) loose.push(`${name}@${version}`);
    }
  }
  return loose;
}

export const dependencies: Check = {
  name: "dependencies",
  executes: false,
  async run({ task, options }) {
    const findings: Finding[] = [];
    const dockerfile = findDockerfile(task, options.environmentsDir);
    if (!dockerfile) {
      findings.push(warning(`no Dockerfile found for environment "${task.environment}"; the task is not reproducible in a sandbox`));
    } else {
      findings.push(...checkDockerfile(readFileSync(dockerfile, "utf8")));
    }

    const repo = taskPaths(task).repo;
    for (const file of listFiles(repo)) {
      const full = join(repo, file);
      if (/(^|\/)requirements[\w.-]*\.txt$/.test(file)) {
        const loose = checkRequirements(readFileSync(full, "utf8"));
        if (loose.length) findings.push(warning(`${file} has unpinned requirements`, loose));
      }
      if (/(^|\/)package\.json$/.test(file)) {
        let loose: string[];
        try {
          loose = checkPackageJson(readFileSync(full, "utf8"));
        } catch {
          findings.push(error(`${file} is not valid JSON`));
          continue;
        }
        if (loose.length) findings.push(warning(`${file} has dependencies without exact versions`, loose));
        const lock = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"].some((name) => existsSync(join(dirname(full), name)));
        if (loose.length && !lock) findings.push(info(`${file} has dependencies but no lockfile`));
      }
    }
    return { findings };
  },
};
