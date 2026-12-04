import assert from "node:assert/strict";
import { test } from "node:test";

import { checkDockerfile, checkPackageJson, checkRequirements } from "../src/checks/dependencies.js";
import { addedLines, linesFoundIn, significantLines } from "../src/checks/leakage.js";
import { findNetworkUse } from "../src/checks/network.js";
import { checkIssueText } from "../src/checks/structure.js";

test("dockerfile base images", () => {
  assert.equal(checkDockerfile("FROM python:3.12.8-slim\n").length, 0);
  assert.equal(checkDockerfile("FROM node@sha256:abc\n").length, 0);
  assert.equal(checkDockerfile("FROM python\n")[0]!.severity, "error");
  assert.equal(checkDockerfile("FROM python:latest\n")[0]!.severity, "error");
  assert.equal(checkDockerfile("FROM node:lts-slim\n")[0]!.severity, "warning");
});

test("dockerfile package installs", () => {
  const findings = checkDockerfile("FROM python:3.12.1\nRUN pip install --no-cache-dir pytest==8.3.4 \\\n    hypothesis requests>=2\nRUN npm i -g typescript@5.6.3 tsx\n");
  assert.equal(findings.length, 1);
  assert.deepEqual(findings[0]!.details, ["hypothesis", "requests>=2", "tsx"]);
});

test("requirements files", () => {
  assert.deepEqual(checkRequirements("pytest==8.3.4\n# comment\nrequests>=2\n-r base.txt\nnumpy\n"), ["requests>=2", "numpy"]);
});

test("package.json versions", () => {
  const loose = checkPackageJson(JSON.stringify({ dependencies: { a: "1.2.3", b: "^1.0.0" }, devDependencies: { c: "latest", d: "2.0.0-beta.1" } }));
  assert.deepEqual(loose, ["b@^1.0.0", "c@latest"]);
});

test("leaked lines are found regardless of whitespace", () => {
  const hidden = "def test_x():\n    assert parse_line('a,b')   ==   ['a', 'b']\n";
  const issue = "Example:\n\nassert parse_line('a,b') == ['a', 'b']\n";
  assert.deepEqual(linesFoundIn(issue, significantLines(hidden)), ["assert parse_line('a,b') == ['a', 'b']"]);
});

test("short or boilerplate lines are not treated as leaks", () => {
  assert.deepEqual(significantLines("import pytest\nx = 1\nfrom a.b.c import something_long_name\n"), []);
});

test("added patch lines", () => {
  const patch = "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+        self._data.move_to_end(key)\n+x\n";
  assert.deepEqual(addedLines(patch), ["self._data.move_to_end(key)"]);
});

test("network detection", () => {
  assert.deepEqual(findNetworkUse("import requests\nrequests.get(url)"), ["HTTP client"]);
  assert.deepEqual(findNetworkUse("from urllib.request import urlopen"), ["urllib.request"]);
  assert.deepEqual(findNetworkUse('const r = await fetch("https://api.example.com")'), ["fetch() to a URL"]);
  assert.deepEqual(findNetworkUse('import http from "node:http";'), ["node network module"]);
  assert.deepEqual(findNetworkUse("const got = await fetchPage({ cursor });"), []);
  assert.deepEqual(findNetworkUse("pip install -r requirements.txt && pytest"), ["package install at test time"]);
});

test("issue text checks", () => {
  assert.ok(checkIssueText("fix it").some((f) => f.severity === "warning"));
  const good = `# Title\n\n${"The parser drops quoted commas. ".repeat(8)}\n\n\`\`\`py\nparse('a')\n\`\`\`\n`;
  assert.deepEqual(checkIssueText(good), []);
  assert.ok(checkIssueText(good + "\nTODO: finish").some((f) => f.message.includes("placeholder")));
});
