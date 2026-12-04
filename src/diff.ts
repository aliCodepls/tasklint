export interface FileChange {
  path: string;
  added: number[];
  removed: number;
  isNew: boolean;
  isDeleted: boolean;
}

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

function stripPrefix(path: string): string {
  return path.replace(/^[ab]\//, "").replace(/\t.*$/, "");
}

export function parseDiff(text: string): FileChange[] {
  const files: FileChange[] = [];
  let current: FileChange | undefined;
  let newLine = 0;
  let inHunk = false;

  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      current = undefined;
      inHunk = false;
      continue;
    }
    if (!inHunk && line.startsWith("--- ")) {
      current = { path: "", added: [], removed: 0, isNew: line === "--- /dev/null", isDeleted: false };
      continue;
    }
    if (!inHunk && line.startsWith("+++ ") && current) {
      const target = line.slice(4);
      current.isDeleted = target === "/dev/null";
      current.path = current.isDeleted ? "" : stripPrefix(target);
      files.push(current);
      continue;
    }
    const hunk = HUNK.exec(line);
    if (hunk && current) {
      newLine = Number(hunk[1]);
      inHunk = true;
      continue;
    }
    if (!inHunk || !current) continue;

    if (line.startsWith("+")) {
      current.added.push(newLine++);
    } else if (line.startsWith("-")) {
      current.removed++;
    } else if (line.startsWith(" ") || line === "") {
      newLine++;
    } else if (line.startsWith("\\")) {
      continue;
    } else {
      inHunk = false;
      if (line.startsWith("--- ")) {
        current = { path: "", added: [], removed: 0, isNew: line === "--- /dev/null", isDeleted: false };
      }
    }
  }
  return files.filter((file) => !file.isDeleted);
}

export function changedLineCount(changes: FileChange[]): number {
  return changes.reduce((sum, file) => sum + file.added.length + file.removed, 0);
}
