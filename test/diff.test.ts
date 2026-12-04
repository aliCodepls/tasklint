import assert from "node:assert/strict";
import { test } from "node:test";

import { changedLineCount, parseDiff } from "../src/diff.js";

const PATCH = `diff --git a/pkg/a.py b/pkg/a.py
index 111..222 100644
--- a/pkg/a.py
+++ b/pkg/a.py
@@ -1,4 +1,5 @@
 def f(x):
-    return x
+    if x < 0:
+        return 0
+    return x

@@ -10,3 +11,3 @@ def g():
     a = 1
-    b = 2
+    b = 3
     return a + b
diff --git a/new.js b/new.js
new file mode 100644
--- /dev/null
+++ b/new.js
@@ -0,0 +1,2 @@
+export const x = 1;
+export const y = 2;
\\ No newline at end of file
diff --git a/gone.py b/gone.py
deleted file mode 100644
--- a/gone.py
+++ /dev/null
@@ -1 +0,0 @@
-print("bye")
`;

test("tracks added line numbers in the new file", () => {
  const files = parseDiff(PATCH);
  assert.deepEqual(files.map((f) => f.path), ["pkg/a.py", "new.js"]);
  assert.deepEqual(files[0]!.added, [2, 3, 4, 12]);
  assert.equal(files[0]!.removed, 2);
});

test("new files start at line one", () => {
  const file = parseDiff(PATCH).find((f) => f.path === "new.js")!;
  assert.equal(file.isNew, true);
  assert.deepEqual(file.added, [1, 2]);
});

test("deleted files are dropped", () => {
  assert.equal(parseDiff(PATCH).some((f) => f.path.includes("gone")), false);
});

test("counts changed lines", () => {
  assert.equal(changedLineCount(parseDiff(PATCH)), 8);
});

test("empty input", () => {
  assert.deepEqual(parseDiff(""), []);
});
