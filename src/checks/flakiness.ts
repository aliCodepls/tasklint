import { succeeded } from "../exec.js";
import { error, info, type Check, type Finding } from "../types.js";
import { withWorkspace } from "../workspace.js";

async function countPasses(run: () => Promise<boolean>, times: number): Promise<number> {
  let passes = 0;
  for (let i = 0; i < times; i++) {
    if (await run()) passes++;
  }
  return passes;
}

export const flakiness: Check = {
  name: "flakiness",
  executes: true,
  async run({ task, runner, options }) {
    const findings: Finding[] = [];
    const times = options.repeat;
    if (times < 2) {
      return { findings: [info("skipped, needs --repeat of at least 2")] };
    }

    const results: Array<[string, number]> = [];
    for (const withSolution of [true, false]) {
      try {
        const passes = await withWorkspace(task, { withSolution }, (ws) =>
          countPasses(async () => succeeded(await ws.runHidden(runner)), times),
        );
        results.push([withSolution ? "reference" : "original", passes]);
      } catch (err) {
        findings.push(error(`could not prepare workspace: ${(err as Error).message}`));
      }
    }

    for (const [label, passes] of results) {
      if (passes !== 0 && passes !== times) {
        findings.push(error(`hidden tests are flaky on the ${label} code: passed ${passes} of ${times} runs`));
      }
    }

    const metrics = Object.fromEntries(results.map(([label, passes]) => [`${label}Passes`, passes]));
    return { findings, metrics: { ...metrics, runs: times } };
  },
};
