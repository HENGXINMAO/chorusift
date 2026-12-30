const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { spawnSync } = require("node:child_process");
const { compare, readJSON, fromCrawl, MAX_BYTES } = require("./engine.js");
const base = require("./baseline.json"),
  capture = require("./capture.json");
const url = "https://manual.example.org/pages";
const one = (markdown, address = url) => ({
  tag: "demo",
  pages: [{ url: address, markdown }],
});
const blank = { tag: "demo", pages: [] };
const diff = (a, b) => compare(one(a), one(b)).report;
const allLines = (t) => (t === "" ? [] : t.split("\n"));
function reconstruct(report, page, old) {
  const edits = report.groups
    .flatMap((g) =>
      g.sites
        .filter((s) => s.page === page)
        .map((s) => ({ ...s, minus: g.minus, plus: g.plus })),
    )
    .sort((a, b) => a.oldLine - b.oldLine);
  const out = [];
  let at = 0;
  for (const e of edits) {
    assert.ok(at <= e.oldLine - 1);
    out.push(...old.slice(at, e.oldLine - 1));
    assert.equal(out.length, e.newLine - 1);
    assert.deepEqual(
      old.slice(e.oldLine - 1, e.oldLine - 1 + e.minus.length),
      e.minus,
    );
    out.push(...e.plus);
    at = e.oldLine - 1 + e.minus.length;
  }
  return [...out, ...old.slice(at)];
}
function minOps(a, b) {
  // Exhaustively enumerate subsequences, independent of the Wasm LCS table.
  let best = 0;
  for (let mask = 0; mask < 1 << a.length; mask++) {
    let matched = 0,
      pos = 0;
    for (let i = 0; i < a.length; i++)
      if (mask & (1 << i)) {
        const at = b.indexOf(a[i], pos);
        if (at === -1) {
          matched = -1;
          break;
        }
        pos = at + 1;
        matched++;
      }
    best = Math.max(best, matched);
  }
  return a.length + b.length - 2 * best;
}
test("all 3,969 pairs of binary sequences up to five lines reconstruct optimally", () => {
  const seq = [[]];
  for (let n = 1; n <= 5; n++)
    for (let mask = 0; mask < 2 ** n; mask++)
      seq.push(
        Array.from({ length: n }, (_, i) => (mask & (1 << i) ? "A" : "B")),
      );
  assert.equal(seq.length, 63);
  for (const a of seq)
    for (const b of seq) {
      const r = diff(a.join("\n"), b.join("\n"));
      assert.deepEqual(reconstruct(r, 0, a), b);
      assert.equal(
        r.groups.reduce(
          (sum, g) => sum + g.sites.length * (g.minus.length + g.plus.length),
          0,
        ),
        minOps(a, b),
      );
    }
});
test("all sample states and exact provenance", () => {
  const { report, next } = compare(base, capture);
  assert.deepEqual(
    report.pages.map((p) => p.status),
    ["changed", "changed", "changed", "removed", "unobserved", "new", "same"],
  );
  assert.equal(report.groups.length, 6);
  assert.equal(report.occurrences, 10);
  assert.deepEqual(
    report.groups.map((g) => g.pageCount),
    [3, 1, 3, 1, 1, 1],
  );
  report.pages.forEach(({ url }, page) => {
    const get = (s) =>
      allLines(s.pages.find((p) => p.url === url)?.markdown ?? "");
    assert.deepEqual(reconstruct(report, page, get(base)), get(next));
  });
});
test("a partial pass keeps the missing page, the following pass is quiet", () => {
  const { next } = compare(base, capture);
  assert.deepEqual(
    next.pages.find((p) => p.url.endsWith("/manual")),
    base.pages[4],
  );
  const { report } = compare(next, { tag: capture.tag, pages: capture.pages });
  assert.equal(report.groups.length, 0);
  assert.equal(report.pages.filter((p) => p.status === "unobserved").length, 1);
});
test("explicit removal of an empty page is visible", () => {
  const first = compare(blank, one(""));
  assert.equal(first.report.groups[0].kind, "new");
  assert.equal(
    compare(first.next, { ...blank, removed: [url] }).report.groups[0].kind,
    "removed",
  );
});
test("page reordering leaves output stable", () => {
  const rev = (x) => ({ ...x, pages: [...x.pages].reverse() });
  assert.deepEqual(compare(base, capture), compare(rev(base), rev(capture)));
});
test("same text across origins is separate", () => {
  const many = (s) => ({
    tag: "demo",
    pages: [one(s).pages[0], one(s, "https://other.example.org/a").pages[0]],
  });
  assert.equal(compare(many("a"), many("b")).report.groups.length, 2);
});
test("repeated change on one page keeps both positions without inflating page count", () => {
  const r = diff("old\nkeep\nold", "new\nkeep\nnew");
  assert.equal(r.groups.length, 1);
  assert.equal(r.groups[0].pageCount, 1);
  assert.deepEqual(
    r.groups[0].sites.map((s) => s.newLine),
    [1, 3],
  );
});
test("line ending normalization preserves trailing empty lines and spaces", () => {
  assert.equal(diff("水\r\n🌿\r", "水\n🌿\n").groups.length, 0);
  assert.deepEqual(diff("x", "x\n").groups[0].plus, [""]);
  assert.deepEqual(diff("x", "x ").groups[0].plus, ["x "]);
});
test("private URLs and non-web schemes are not accepted", () => {
  for (const address of [
    "https://a:pw@host/path",
    "data:text/plain,test",
    "http://h?x=1",
    "https://h#x",
    "https:///a",
    "http://x\\y",
    "https://a\nb",
    "https://a/\udfff",
  ])
    assert.throws(() => compare(blank, one("text", address)), /URL/);
});
test("duplicate canonical URLs and contradictory deletions are rejected", () => {
  assert.throws(
    () =>
      compare(blank, {
        ...blank,
        pages: [
          one("a").pages[0],
          one("b", "https://MANUAL.example.org:443/pages").pages[0],
        ],
      }),
    /Duplicate/,
  );
  assert.throws(
    () => compare(one("x"), { ...one("same"), removed: [url] }),
    /removal/,
  );
  assert.throws(() => compare(blank, { ...blank, removed: [url] }), /baseline/);
});
test("stream tags, shapes, text and duplicate keys", () => {
  assert.throws(() => compare(one("a"), { ...blank, tag: "private" }), /Tags/);
  assert.throws(() => compare(blank, { ...blank, oops: true }), /snapshot/);
  assert.throws(() => compare(blank, one("\udfff")), /Unicode/);
  assert.throws(() => readJSON('{"a":1,"\\u0061":2}'), /Duplicate/);
  assert.deepEqual(readJSON('[{"a":"{}"},{"a":":"}]'), [
    { a: "{}" },
    { a: ":" },
  ]);
  assert.throws(() => readJSON("a".repeat(MAX_BYTES + 1)), /MiB/);
});
test("long equal ends are trimmed before charging the work budget", () => {
  const both = "a\n".repeat(4095);
  assert.equal(diff(both + "x", both + "y").groups[0].sites[0].newLine, 4096);
  assert.throws(() => diff(both + "x\n", "new"), /lines/);
  assert.throws(
    () => diff("a\n".repeat(2200), "b\n".repeat(2200)),
    /work limit/,
  );
});
test("batch work is bounded", () => {
  const batch = (c) => ({
    tag: "t",
    pages: Array.from({ length: 7 }, (_, i) => ({
      url: url + i,
      markdown: (c + "\n").repeat(2000),
    })),
  });
  assert.throws(() => compare(batch("a"), batch("b")), /work limit/);
  assert.throws(
    () => compare(blank, { ...blank, pages: Array(129).fill(null) }),
    /128/,
  );
});
const response = {
  success: true,
  status: "completed",
  data: [{ metadata: { sourceURL: url, statusCode: 200 }, markdown: "text" }],
};
test("crawl conversion uses the requested source URL", () => {
  assert.deepEqual(fromCrawl(response, "demo"), one("text"));
});
test("failed or incomplete captures never become removal signals", () => {
  for (const change of [
    { success: false },
    { status: "scraping" },
    { next: "page2" },
    { total: 2 },
    { completed: 0 },
    {
      data: [
        { metadata: { sourceURL: url, statusCode: 404 }, markdown: "Gone" },
      ],
    },
    {
      data: [
        {
          metadata: { statusCode: 200, sourceURL: url },
          error: "failed",
          markdown: "",
        },
      ],
    },
  ])
    assert.throws(() => fromCrawl({ ...response, ...change }, "demo"));
});
function run(...args) {
  return spawnSync(process.execPath, ["cli.cjs", ...args], {
    encoding: "utf8",
  });
}
test("CLI exit codes and exclusive next baseline", (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "chorusift-"));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const f = path.join(d, "saved.json");
  const args = ["baseline.json", "capture.json", "--next", f];
  const r = run(...args, "--fail-on-change");
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout), compare(base, capture).report);
  const before = fs.readFileSync(f, "utf8");
  assert.deepEqual(JSON.parse(before), compare(base, capture).next);
  assert.equal(run(...args).status, 2);
  assert.equal(fs.readFileSync(f, "utf8"), before);
  assert.equal(run(f, f, "--fail-on-change").status, 0);
  assert.equal(run("baseline.json", "capture.json", "--unsupported").status, 2);
});
test("sample file and CLI crawl path", () => {
  const result = run("baseline.json", "crawl.json", "--crawl");
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).pages[0].status, "changed");
});
test("Wasm module has no host imports", () => {
  const mod = new WebAssembly.Module(
    Buffer.from(require("./diff-wasm.js"), "base64"),
  );
  assert.deepEqual(WebAssembly.Module.imports(mod), []);
});
