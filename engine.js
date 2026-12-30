(function (root) {
  "use strict";
  const node = typeof module !== "undefined";
  const base64 = node ? require("./diff-wasm.js") : root.chorusiftWasm;
  const binary = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const moduleWasm = new WebAssembly.Module(binary);
  const codec = new TextEncoder();
  const MAX_BYTES = 2 * 1024 * 1024;
  const limit = 128;
  function need(ok, msg) {
    if (!ok) throw Error(msg);
  }
  function object(x) {
    return !!x && typeof x === "object" && !Array.isArray(x);
  }
  function shape(x, keys) {
    return object(x) && Object.keys(x).every((k) => keys.includes(k));
  }
  function readJSON(s) {
    need(
      typeof s === "string" && codec.encode(s).length <= MAX_BYTES,
      "Input exceeds 2 MiB.",
    );
    let result;
    try {
      result = JSON.parse(s);
    } catch {
      throw Error("Expected valid JSON.");
    }
    // JSON.parse validates syntax but silently keeps the last duplicate. Check
    // object keys separately, including keys expressed with Unicode escapes.
    const stack = [];
    for (const match of s.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
      const token = match[0];
      if (token === "{") stack.push(new Set());
      else if (token === "}") stack.pop();
      else if (token.endsWith(":")) {
        const key = JSON.parse(token.slice(0, -1));
        const names = stack.at(-1);
        need(!names.has(key), "Duplicate JSON key.");
        names.add(key);
      }
    }
    return result;
  }
  function urlKey(raw) {
    need(
      typeof raw === "string" &&
        raw.isWellFormed() &&
        raw.length <= 1024 &&
        /^https?:\/\//i.test(raw) &&
        !/[\\\s?#\u0000-\u001f\u007f]/.test(raw) &&
        !/^https?:\/\/[^/]*@/i.test(raw) &&
        /^https?:\/\/[^/]/i.test(raw),
      "Expected an HTTP(S) URL without credentials, query or fragment.",
    );
    let url;
    try {
      url = new URL(raw);
    } catch {
      throw Error("Invalid page URL.");
    }
    need(
      !url.username && !url.password && url.href.length <= 1024,
      "Invalid page URL.",
    );
    return url.href;
  }
  function lines(s) {
    return s === "" ? [] : s.split("\n");
  }
  function snapshot(input, baseline) {
    need(
      shape(input, baseline ? ["tag", "pages"] : ["tag", "pages", "removed"]) &&
        typeof input.tag === "string" &&
        /^[a-zA-Z0-9._-]{1,64}$/.test(input.tag),
      "Expected a snapshot with a short tag and pages.",
    );
    const removed = input.removed === undefined ? [] : input.removed;
    need(
      Array.isArray(input.pages) &&
        Array.isArray(removed) &&
        input.pages.length + removed.length <= limit,
      "Expected up to 128 pages including confirmed removals.",
    );
    const pages = new Map(),
      gone = new Set();
    for (const page of input.pages) {
      need(
        shape(page, ["url", "markdown"]) &&
          typeof page.markdown === "string" &&
          page.markdown.isWellFormed(),
        "Each page needs a URL and Unicode Markdown.",
      );
      const url = urlKey(page.url);
      need(!pages.has(url), "Duplicate page URL.");
      const text = page.markdown.replace(/\r\n?/g, "\n");
      need(lines(text).length <= 4096, "A page exceeds 4,096 lines.");
      pages.set(url, text);
    }
    for (const value of removed) {
      const url = urlKey(value);
      need(
        !pages.has(url) && !gone.has(url),
        "Conflicting or duplicate removal.",
      );
      gone.add(url);
    }
    return { pages, gone };
  }

  function fromCrawl(response, tag) {
    need(
      object(response) &&
        response.success === true &&
        response.status === "completed" &&
        !response.next &&
        Array.isArray(response.data),
      "Expected a completed, unpaginated crawl.",
    );
    if (response.total !== undefined)
      need(
        response.total === response.data.length,
        "Crawl total does not match the page count.",
      );
    if (response.completed !== undefined)
      need(response.completed === response.data.length, "Crawl is incomplete.");
    const pages = response.data.map((item) => {
      const m = item?.metadata;
      need(
        object(m) &&
          Number.isInteger(m.statusCode) &&
          m.statusCode >= 200 &&
          m.statusCode < 300 &&
          m.statusCode !== 204 &&
          m.statusCode !== 206 &&
          !item.error &&
          !m.error &&
          typeof item.markdown === "string",
        "Only complete successful Markdown captures are supported.",
      );
      return { url: m.sourceURL, markdown: item.markdown };
    });
    const input = { tag, pages };
    snapshot(input, false);
    return input;
  }

  function compare(before, after) {
    const left = snapshot(before, true),
      right = snapshot(after, false);
    need(
      before.tag === after.tag,
      "Tags differ. Compare snapshots from one stream.",
    );
    for (const key of right.gone)
      need(left.pages.has(key), "A confirmed removal has no baseline.");
    const urls = [
      ...new Set([...left.pages.keys(), ...right.pages.keys()]),
    ].sort();
    need(urls.length <= limit, "Combined page count exceeds 128.");
    const { exports: core } = new WebAssembly.Instance(moduleWasm);
    const pages = [],
      next = { tag: before.tag, pages: [] },
      changes = new Map();
    let remaining = 24_000_000,
      occurrences = 0;
    function record(page, origin, kind, minus, plus, oldLine, newLine) {
      need(
        ++occurrences <= 12000,
        "Too many edit occurrences. Split the snapshots.",
      );
      const key = JSON.stringify([origin, kind, minus, plus]);
      if (!changes.has(key)) changes.set(key, { kind, minus, plus, sites: [] });
      changes.get(key).sites.push({ page, oldLine, newLine });
    }
    for (const url of urls) {
      const old = left.pages.get(url),
        seen = right.pages.get(url);
      const status = right.gone.has(url)
        ? "removed"
        : seen === undefined
          ? "unobserved"
          : old === undefined
            ? "new"
            : old === seen
              ? "same"
              : "changed";
      const page = pages.length;
      pages.push({ url, status });
      if (status !== "removed") next.pages.push({ url, markdown: seen ?? old });
      if (status === "same" || status === "unobserved") continue;
      const origin = new URL(url).origin;
      const a = lines(old ?? ""),
        b = lines(seen ?? "");
      if (status !== "changed") {
        record(page, origin, status, a, b, 1, 1);
        continue;
      }
      core.reset();
      const tokens = new Map();
      for (const [side, seq] of [a, b].entries()) {
        for (const line of seq) {
          if (!tokens.has(line)) tokens.set(line, tokens.size);
          need(
            core.push(side, tokens.get(line)) === 0,
            "Kernel line limit reached.",
          );
        }
      }
      const used = core.solve(remaining);
      need(
        used >= 0,
        "Diff work limit exceeded. Split the snapshots or shorten changed sections.",
      );
      remaining -= used;
      for (let i = 0; i < core.count(); i++) {
        const [p, q, r, s] = [0, 1, 2, 3].map((j) => core.at(i, j));
        record(
          page,
          origin,
          status,
          a.slice(p, q),
          b.slice(r, s),
          p + 1,
          r + 1,
        );
      }
    }
    need(
      codec.encode(JSON.stringify(next)).length <= MAX_BYTES,
      "Next baseline exceeds 2 MiB.",
    );
    const groups = Array.from(changes.values(), (group, i) => ({
      id: i + 1,
      ...group,
      pageCount: new Set(group.sites.map((s) => s.page)).size,
    }));
    const report = { tag: before.tag, pages, groups, occurrences };
    return { report, next };
  }
  const api = { readJSON, compare, fromCrawl, MAX_BYTES };
  if (node) module.exports = api;
  else root.Chorusift = api;
})(globalThis);
