import { randomBytes } from "node:crypto";
import { userInfo } from "node:os";

import { exec, type RunResult } from "./exec.js";
import type { Task } from "./task.js";

export interface Runner {
  name: string;
  run(task: Task, command: string, cwd: string, timeoutSeconds?: number): Promise<RunResult>;
}

const BASE_ENV = { PYTHONDONTWRITEBYTECODE: "1", NO_COLOR: "1" };

export class LocalRunner implements Runner {
  name = "local";

  run(task: Task, command: string, cwd: string, timeoutSeconds = task.timeout): Promise<RunResult> {
    return exec(command, null, {
      cwd,
      env: { ...process.env, ...BASE_ENV, ...task.env },
      timeoutMs: timeoutSeconds * 1000,
    });
  }
}

export class DockerRunner implements Runner {
  name = "docker";

  constructor(private readonly prefix = "bugbench") {}

  image(task: Task): string {
    return `${this.prefix}-${task.environment}:latest`;
  }

  run(task: Task, command: string, cwd: string, timeoutSeconds = task.timeout): Promise<RunResult> {
    const container = `tasklint-${randomBytes(6).toString("hex")}`;
    const { uid, gid } = userInfo();
    const args = [
      "run", "--rm",
      "--name", container,
      "--network", "none",
      "--memory", "2g",
      "--user", `${uid}:${gid}`,
      "-v", `${cwd}:/workspace`,
      "-w", "/workspace",
      "-e", "HOME=/tmp",
    ];
    for (const [key, value] of Object.entries({ ...BASE_ENV, ...task.env })) {
      args.push("-e", `${key}=${value}`);
    }
    args.push(this.image(task), "sh", "-c", command);

    return exec("docker", args, {
      timeoutMs: timeoutSeconds * 1000,
      onTimeout: () => {
        exec("docker", ["kill", container], { timeoutMs: 10_000 }).catch(() => {});
      },
    });
  }
}

export function makeRunner(backend: string, prefix?: string): Runner {
  if (backend === "local") return new LocalRunner();
  if (backend === "docker") return new DockerRunner(prefix);
  throw new Error(`unknown backend: ${backend}`);
}
