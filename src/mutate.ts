export type Language = "python" | "javascript";

export interface Mutant {
  file: string;
  line: number;
  operator: string;
  original: string;
  mutated: string;
}

interface Operator {
  name: string;
  pattern: RegExp;
  replace: (match: string) => string | null;
  languages?: Language[];
}

const SWAP: Record<string, string> = {
  "===": "!==",
  "!==": "===",
  "==": "!=",
  "!=": "==",
  "<=": "<",
  ">=": ">",
  "<": "<=",
  ">": ">=",
  "&&": "||",
  "||": "&&",
  " and ": " or ",
  " or ": " and ",
  " + ": " - ",
  " - ": " + ",
  " * ": " / ",
  " / ": " * ",
  "+=": "-=",
  "-=": "+=",
  True: "False",
  False: "True",
  true: "false",
  false: "true",
};

const swap = (match: string) => SWAP[match] ?? null;

const OPERATORS: Operator[] = [
  { name: "equality", pattern: /===|!==|==|!=/g, replace: swap },
  { name: "comparison", pattern: /(?<![<>=!\-])(<=|>=|<|>)(?![<>=])/g, replace: swap },
  { name: "logical", pattern: /&&|\|\|/g, replace: swap, languages: ["javascript"] },
  { name: "logical", pattern: / and | or /g, replace: swap, languages: ["python"] },
  { name: "arithmetic", pattern: / [+\-*/] /g, replace: swap },
  { name: "assignment", pattern: /\+=|-=/g, replace: swap },
  { name: "boolean", pattern: /\b(?:True|False)\b/g, replace: swap, languages: ["python"] },
  { name: "boolean", pattern: /\b(?:true|false)\b/g, replace: swap, languages: ["javascript"] },
  { name: "negation", pattern: /\bnot /g, replace: () => "", languages: ["python"] },
  { name: "negation", pattern: /(?<![!=])!(?=[\w(])/g, replace: () => "", languages: ["javascript"] },
  { name: "number", pattern: /(?<![\w.])\d+(?![\w.])/g, replace: (m) => String(Number(m) + 1) },
];

const SKIP_LINE: Record<Language, RegExp> = {
  python: /^\s*(#|import\s|from\s+\S+\s+import\s|@|$)/,
  javascript: /^\s*(\/\/|\/\*|\*|import\s|export\s+\*|$)/,
};

export function normalizeLanguage(language: string): Language | null {
  const lang = language.toLowerCase();
  if (lang === "python" || lang === "py") return "python";
  if (["javascript", "js", "typescript", "ts", "node"].includes(lang)) return "javascript";
  return null;
}

export function stringSpans(line: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === "#" || (ch === "/" && line[i + 1] === "/")) {
      spans.push([i, line.length]);
      break;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const start = i++;
      while (i < line.length && line[i] !== ch) {
        if (line[i] === "\\") i++;
        i++;
      }
      spans.push([start, Math.min(i + 1, line.length)]);
    }
    i++;
  }
  return spans;
}

const inside = (spans: Array<[number, number]>, index: number) => spans.some(([s, e]) => index >= s && index < e);

function balanced(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if ("([{".includes(ch)) depth++;
    if (")]}".includes(ch)) depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function deletion(line: string, language: Language): string | null {
  const code = line.trim();
  const indent = line.slice(0, line.length - line.trimStart().length);
  if (!balanced(code)) return null;
  if (language === "python") {
    if (/^(def|class|if|elif|else|for|while|try|except|finally|with|async|return|pass)\b/.test(code)) return null;
    if (/[:,\\]$/.test(code)) return null;
    return `${indent}pass`;
  }
  if (!code.endsWith(";")) return null;
  if (/^(const|let|var|return|export|import)\b/.test(code)) return null;
  return `${indent};`;
}

function returnMutation(line: string, language: Language): string | null {
  const match = /^(\s*)return\s+(.+?);?\s*$/.exec(line);
  if (!match) return null;
  const value = match[2]!;
  const empty = language === "python" ? "None" : "undefined";
  if (value === empty || value === "null") return null;
  return language === "python" ? `${match[1]}return None` : `${match[1]}return undefined;`;
}

export function mutateLine(line: string, language: Language): Array<{ operator: string; mutated: string }> {
  if (SKIP_LINE[language].test(line)) return [];
  const spans = stringSpans(line);
  const results: Array<{ operator: string; mutated: string }> = [];
  const seen = new Set<string>([line]);

  const add = (operator: string, mutated: string | null) => {
    if (mutated === null || seen.has(mutated)) return;
    seen.add(mutated);
    results.push({ operator, mutated });
  };

  for (const op of OPERATORS) {
    if (op.languages && !op.languages.includes(language)) continue;
    for (const match of line.matchAll(op.pattern)) {
      const index = match.index!;
      if (inside(spans, index)) continue;
      const replacement = op.replace(match[0]);
      if (replacement === null) continue;
      add(op.name, line.slice(0, index) + replacement + line.slice(index + match[0].length));
    }
  }
  add("return", returnMutation(line, language));
  add("delete", deletion(line, language));
  return results;
}

export function generateMutants(file: string, source: string, lines: number[], language: Language): Mutant[] {
  const sourceLines = source.split("\n");
  const mutants: Mutant[] = [];
  for (const lineNumber of lines) {
    const original = sourceLines[lineNumber - 1];
    if (original === undefined) continue;
    for (const { operator, mutated } of mutateLine(original, language)) {
      mutants.push({ file, line: lineNumber, operator, original, mutated });
    }
  }
  return mutants;
}

export function applyMutant(source: string, mutant: Mutant): string {
  const lines = source.split("\n");
  lines[mutant.line - 1] = mutant.mutated;
  return lines.join("\n");
}

export function sample<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  if (max <= 0) return [];
  const step = items.length / max;
  return Array.from({ length: max }, (_, i) => items[Math.floor(i * step)]!);
}
