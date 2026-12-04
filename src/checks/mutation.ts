import { readFileSync } from "node:fs";

import { parseDiff } from "../diff.js";
import { succeeded } from "../exec.js";
import { applyMutant, generateMutants, normalizeLanguage, sample, type Mutant } from "../mutate.js";
import { taskPaths } from "../task.js";
import { error, info, warning, type Check, type Finding } from "../types.js";
import { withWorkspace } from "../workspace.js";

const WARN_BELOW = 0.8;
const FAIL_BELOW = 0.5;

const describe = (m: Mutant) => `${m.file}:${m.line} [${m.operator}]  ${m.original.trim()}  ->  ${m.mutated.trim() || "(deleted)"}`;

export const mutation: Check = {
  name: "mutation",
  executes: true,
  async run({ task, runner, options }) {
    const findings: Finding[] = [];
    const language = normalizeLanguage(task.language);
    if (!language) {
      return { findings: [info(`mutation testing does not support "${task.language}" yet`)] };
    }
    if (options.maxMutants <= 0) {
      return { findings: [info("skipped, --max-mutants is 0")] };
    }

    const changes = parseDiff(readFileSync(taskPaths(task).patch, "utf8"));

    return withWorkspace(task, { withSolution: true }, async (ws) => {
      const baseline = await ws.runHidden(runner);
      if (!succeeded(baseline)) {
        return { findings: [info("skipped, hidden tests do not pass with the reference solution")] };
      }

      const all: Mutant[] = [];
      for (const change of changes) {
        if (!change.added.length) continue;
        const source = await ws.read(change.path);
        all.push(...generateMutants(change.path, source, change.added, language));
      }
      if (!all.length) {
        return { findings: [info("the reference patch adds no lines that can be mutated")] };
      }

      const mutants = sample(all, options.maxMutants);
      const timeout = Math.min(task.timeout, Math.max(10, Math.ceil((baseline.durationMs / 1000) * 3)));
      const survivors: Mutant[] = [];

      for (const mutant of mutants) {
        const original = await ws.read(mutant.file);
        await ws.write(mutant.file, applyMutant(original, mutant));
        try {
          const result = await ws.runHidden(runner, timeout);
          if (succeeded(result)) survivors.push(mutant);
        } finally {
          await ws.write(mutant.file, original);
        }
      }

      const killed = mutants.length - survivors.length;
      const score = killed / mutants.length;
      const summary = `mutation score ${(score * 100).toFixed(0)}% (${killed}/${mutants.length} mutants killed${all.length > mutants.length ? `, sampled from ${all.length}` : ""})`;
      const details = survivors.slice(0, 8).map(describe);
      if (survivors.length > details.length) details.push(`... and ${survivors.length - details.length} more`);

      if (score < FAIL_BELOW) findings.push(error(`${summary}; hidden tests miss most changes to the fix`, details));
      else if (score < WARN_BELOW) findings.push(warning(summary, details));
      else findings.push(info(summary, details.length ? details : undefined));

      return { findings, metrics: { mutants: mutants.length, killed, score: Math.round(score * 100) / 100 } };
    });
  },
};
