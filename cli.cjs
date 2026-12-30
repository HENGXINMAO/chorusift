"use strict";
const { readJSON, compare, fromCrawl, MAX_BYTES } = require("./engine.js");
const fs = require("node:fs");
const { TextDecoder } = require("node:util");

function read(file) {
  const fd = fs.openSync(file, "r");
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_BYTES)
      throw Error("Expected a regular file up to 2 MiB.");
    const raw = fs.readFileSync(fd);
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    } catch {
      throw Error("Invalid UTF-8.");
    }
    return readJSON(text);
  } finally {
    fs.closeSync(fd);
  }
}
function run(args) {
  const [base, capture, ...opts] = args;
  if (!base || !capture)
    throw Error(
      "Usage: node cli.cjs BASE.json CAPTURE.json [--crawl] [--next NEW.json] [--fail-on-change]",
    );
  let target,
    crawl = false,
    gate = false;
  while (opts.length) {
    const key = opts.shift();
    if (key === "--next" && !target && opts[0] && !opts[0].startsWith("--"))
      target = opts.shift();
    else if (key === "--crawl" && !crawl) crawl = true;
    else if (key === "--fail-on-change" && !gate) gate = true;
    else throw Error("Invalid or duplicate option.");
  }
  const before = read(base),
    raw = read(capture);
  const { report, next } = compare(
    before,
    crawl ? fromCrawl(raw, before.tag) : raw,
  );
  if (target)
    fs.writeFileSync(target, JSON.stringify(next), { flag: "wx", mode: 0o600 });
  process.stdout.write(JSON.stringify(report) + "\n");
  return gate && report.groups.length ? 1 : 0;
}
try {
  process.exitCode = run(process.argv.slice(2));
} catch (error) {
  console.error(
    "Chorusift:",
    error.code ? "File operation failed (" + error.code + ")." : error.message,
  );
  process.exitCode = 2;
}
