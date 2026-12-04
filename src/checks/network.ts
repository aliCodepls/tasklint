import { readFileSync } from "node:fs";
import { join } from "node:path";

import { listFiles } from "./structure.js";
import { taskPaths } from "../task.js";
import { info, warning, type Check, type Finding } from "../types.js";

const PATTERNS: Array<[RegExp, string]> = [
  [/^\s*(import|from)\s+(requests|httpx|aiohttp|urllib3)\b/m, "HTTP client"],
  [/\burllib\.request\b|\bfrom urllib\.request import\b/, "urllib.request"],
  [/\bhttp\.client\b/, "http.client"],
  [/\bsocket\.(create_connection|socket)\(/, "raw socket"],
  [/(?<![\w.])fetch\(\s*["'`]https?:/, "fetch() to a URL"],
  [/\bfrom\s+["'](node:)?(http|https|net)["']|require\(["'](node:)?(http|https|net)["']\)/, "node network module"],
  [/(?:from\s+|require\()["'](axios|node-fetch|got|undici)["']/, "HTTP client"],
  [/\b(pip|npm|apt-get|yarn|pnpm)\s+(install|add)\b/, "package install at test time"],
];

export function findNetworkUse(text: string): string[] {
  return PATTERNS.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);
}

export const network: Check = {
  name: "network",
  executes: false,
  async run({ task }) {
    const findings: Finding[] = [];
    const paths = taskPaths(task);

    const scan = (dir: string) =>
      listFiles(dir)
        .filter((file) => /\.(py|m?js|cjs|ts)$/.test(file))
        .map((file) => [file, findNetworkUse(readFileSync(join(dir, file), "utf8"))] as const)
        .filter(([, hits]) => hits.length)
        .map(([file, hits]) => `${file}: ${[...new Set(hits)].join(", ")}`);

    const hidden = scan(paths.hidden);
    if (hidden.length) {
      findings.push(warning("hidden tests look like they need network access; sandboxed runs have none", hidden));
    }
    const repo = scan(paths.repo);
    if (repo.length) {
      findings.push(info("repo code uses networking; make sure tests do not depend on it", repo));
    }
    const commands = findNetworkUse(`${task.visibleTests}\n${task.hiddenTests}`);
    if (commands.length) {
      findings.push(warning("test commands install packages or reach the network", commands));
    }
    return { findings };
  },
};
