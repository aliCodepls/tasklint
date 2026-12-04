import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";

export interface Task {
  id: string;
  title: string;
  language: string;
  environment: string;
  category: string;
  difficulty: string;
  visibleTests: string;
  hiddenTests: string;
  hiddenDir: string;
  protected: string[];
  timeout: number;
  env: Record<string, string>;
  root: string;
  raw: Record<string, unknown>;
}

export class TaskError extends Error {}

const REQUIRED = ["id", "title", "language", "environment", "visible_tests", "hidden_tests", "hidden_dir"] as const;

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function loadTask(dir: string): Task {
  const root = resolve(dir);
  const metaPath = join(root, "task.json");
  if (!existsSync(metaPath)) {
    throw new TaskError(`${root}: missing task.json`);
  }

  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(metaPath, "utf8"));
  } catch (err) {
    throw new TaskError(`${metaPath}: ${(err as Error).message}`);
  }

  const missing = REQUIRED.filter((key) => typeof raw[key] !== "string" || raw[key] === "");
  if (missing.length) {
    throw new TaskError(`${metaPath}: missing or empty ${missing.join(", ")}`);
  }

  const protectedPaths = Array.isArray(raw.protected) ? raw.protected.filter((p): p is string => typeof p === "string") : [];
  const env = raw.env && typeof raw.env === "object" ? (raw.env as Record<string, string>) : {};

  return {
    id: asString(raw.id),
    title: asString(raw.title),
    language: asString(raw.language).toLowerCase(),
    environment: asString(raw.environment),
    category: asString(raw.category, "bug"),
    difficulty: asString(raw.difficulty, "medium"),
    visibleTests: asString(raw.visible_tests),
    hiddenTests: asString(raw.hidden_tests),
    hiddenDir: asString(raw.hidden_dir),
    protected: protectedPaths,
    timeout: typeof raw.timeout === "number" ? raw.timeout : 120,
    env,
    root,
    raw,
  };
}

export function findTaskDirs(paths: string[]): string[] {
  const found: string[] = [];
  for (const path of paths) {
    const full = resolve(path);
    if (!existsSync(full)) throw new TaskError(`not found: ${path}`);
    if (existsSync(join(full, "task.json"))) {
      found.push(full);
      continue;
    }
    const children = readdirSync(full)
      .map((name) => join(full, name))
      .filter((child) => statSync(child).isDirectory() && existsSync(join(child, "task.json")))
      .sort();
    if (!children.length) throw new TaskError(`no tasks found in ${path}`);
    found.push(...children);
  }
  return found;
}

export const taskPaths = (task: Task) => ({
  repo: join(task.root, "repo"),
  hidden: join(task.root, "hidden"),
  issue: join(task.root, "ISSUE.md"),
  patch: join(task.root, "solution.patch"),
  dirName: basename(task.root),
});
