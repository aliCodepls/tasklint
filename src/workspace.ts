import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { exec, succeeded, type RunResult } from "./exec.js";
import type { Runner } from "./runner.js";
import { taskPaths, type Task } from "./task.js";

export class Workspace {
  private constructor(
    readonly task: Task,
    readonly path: string,
  ) {}

  static async create(task: Task, { withSolution = false } = {}): Promise<Workspace> {
    const path = await mkdtemp(join(tmpdir(), `tasklint-${task.id}-`));
    const ws = new Workspace(task, path);
    try {
      await cp(taskPaths(task).repo, path, { recursive: true });
      await ws.git(["init", "-q"]);
      if (withSolution) {
        await ws.applyPatch(await readFile(taskPaths(task).patch, "utf8"));
      }
      await cp(taskPaths(task).hidden, join(path, task.hiddenDir), { recursive: true });
    } catch (err) {
      await ws.dispose();
      throw err;
    }
    return ws;
  }

  private git(args: string[], input?: string): Promise<RunResult> {
    return exec("git", args, { cwd: this.path, timeoutMs: 30_000, input });
  }

  async applyPatch(patch: string): Promise<void> {
    const text = patch.endsWith("\n") ? patch : patch + "\n";
    const result = await this.git(["apply", "--whitespace=nowarn", "-"], text);
    if (!succeeded(result)) {
      throw new Error(`patch does not apply: ${result.output.trim()}`);
    }
  }

  read(relative: string): Promise<string> {
    return readFile(join(this.path, relative), "utf8");
  }

  write(relative: string, content: string): Promise<void> {
    return writeFile(join(this.path, relative), content);
  }

  runVisible(runner: Runner, timeout?: number): Promise<RunResult> {
    return runner.run(this.task, this.task.visibleTests, this.path, timeout);
  }

  runHidden(runner: Runner, timeout?: number): Promise<RunResult> {
    return runner.run(this.task, this.task.hiddenTests, this.path, timeout);
  }

  dispose(): Promise<void> {
    return rm(this.path, { recursive: true, force: true });
  }
}

export async function withWorkspace<T>(task: Task, options: { withSolution?: boolean }, fn: (ws: Workspace) => Promise<T>): Promise<T> {
  const ws = await Workspace.create(task, options);
  try {
    return await fn(ws);
  } finally {
    await ws.dispose();
  }
}
