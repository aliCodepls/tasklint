#!/usr/bin/env node
import { main } from "./main.js";
import { TaskError } from "./task.js";

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof TaskError ? `error: ${err.message}` : err);
    process.exit(2);
  },
);
