import { readFileSync } from "node:fs";

import { changedLineCount, parseDiff } from "../diff.js";
import { succeeded, tail } from "../exec.js";
import { taskPaths } from "../task.js";
import { error, info, warning, type Check, type Finding } from "../types.js";
import { withWorkspace } from "../workspace.js";

const SIZE_LIMITS: Record<string, number> = { easy: 30, medium: 120, hard: 400 };

export const behaviour: Check = {
  name: "behaviour",
  executes: true,
  async run({ task, runner }) {
    const findings: Finding[] = [];
    const metrics: Record<string, number> = {};
    const patch = readFileSync(taskPaths(task).patch, "utf8");
    const changes = parseDiff(patch);

    const touchesProtected = changes.filter((c) => task.protected.some((p) => c.path === p || c.path.startsWith(p + "/")));
    if (touchesProtected.length) {
      findings.push(warning("solution.patch modifies protected test files", touchesProtected.map((c) => c.path)));
    }

    const lines = changedLineCount(changes);
    metrics.patchLines = lines;
    const limit = SIZE_LIMITS[task.difficulty];
    if (limit && lines > limit) {
      findings.push(info(`reference patch changes ${lines} lines, which is large for a "${task.difficulty}" task`));
    }

    await withWorkspace(task, { withSolution: false }, async (ws) => {
      const hidden = await ws.runHidden(runner);
      const visible = await ws.runVisible(runner);
      metrics.originalHiddenMs = Math.round(hidden.durationMs);
      if (succeeded(hidden)) {
        findings.push(error("hidden tests pass on the original code, so they do not detect the bug"));
      }
      if (succeeded(visible)) {
        findings.push(info("visible tests pass on the original code; there is no visible reproduction of the bug"));
      }
    });

    try {
      await withWorkspace(task, { withSolution: true }, async (ws) => {
        const visible = await ws.runVisible(runner);
        const hidden = await ws.runHidden(runner);
        metrics.referenceHiddenMs = Math.round(hidden.durationMs);
        if (!succeeded(visible)) {
          findings.push(error("visible tests fail with the reference solution", [tail(visible.output)]));
        }
        if (!succeeded(hidden)) {
          findings.push(error("hidden tests fail with the reference solution", [tail(hidden.output)]));
        }
        const slowest = Math.max(visible.durationMs, hidden.durationMs) / 1000;
        if (slowest > task.timeout * 0.5) {
          findings.push(warning(`reference run took ${slowest.toFixed(1)}s, more than half of the ${task.timeout}s timeout`));
        }
      });
    } catch (err) {
      findings.push(error((err as Error).message));
    }

    return { findings, metrics };
  },
};
