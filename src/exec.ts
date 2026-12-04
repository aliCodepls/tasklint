import { spawn } from "node:child_process";

export interface RunResult {
  code: number | null;
  output: string;
  timedOut: boolean;
  durationMs: number;
}

export interface ExecOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  input?: string;
  onTimeout?: () => void;
}

const MAX_OUTPUT = 64 * 1024;

export const succeeded = (result: RunResult) => result.code === 0 && !result.timedOut;

export function exec(command: string, args: string[] | null, options: ExecOptions): Promise<RunResult> {
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const child = args
      ? spawn(command, args, { cwd: options.cwd, env: options.env, detached: true })
      : spawn(command, { cwd: options.cwd, env: options.env, detached: true, shell: true });

    let output = "";
    let timedOut = false;
    const collect = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.length > MAX_OUTPUT * 2) output = output.slice(-MAX_OUTPUT);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);

    const timer = setTimeout(() => {
      timedOut = true;
      options.onTimeout?.();
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, options.timeoutMs);

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        code: timedOut ? null : code,
        output: output.slice(-MAX_OUTPUT),
        timedOut,
        durationMs: performance.now() - started,
      });
    });

    if (options.input !== undefined) child.stdin.end(options.input);
    else child.stdin.end();
  });
}

export function tail(text: string, lines = 25): string {
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}
