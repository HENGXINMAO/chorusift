# Chorusift · 叠音筛

**Three pages changed their navigation. One changed its price. Tell your agent both things once.**

A Rust + WebAssembly line differ and an offline reader for web-monitoring agents. Turn Markdown snapshots into a compact JSON change feed. Keep every URL and line number, even when several pages share the same edit.

**[Download the repository](https://github.com/HENGXINMAO/chorusift/archive/refs/heads/main.zip)**, extract it, and open `index.html` in a recent browser. No server, API key or package installation.

![Chorusift folds ten edits into six groups and shows the three source lines for a shared navigation change](preview.png)

## Try it in a minute

The [baseline](baseline.json) and [capture](capture.json) describe a fictional documentation site. Select **Shared** to see the navigation and copyright changes across three pages. Select **/billing** to see the price rise from $12 to $16. Select **/manual** to see why missing pages stay in the next baseline.

| Sample | Result |
| --- | --- |
| 7 tracked URLs | 3 changed, 1 new, 1 explicitly removed, 1 same, 1 unobserved |
| 10 edit occurrences | 6 groups, with every original location retained |
| 2 shared groups | Each occurs on 3 pages. Neither is suppressed |

**Load snapshots** compares your own files in this tab. **Export report** saves all groups regardless of the current filter. **Save next baseline** saves a candidate for the next comparison. Both exports may contain private content.

### CLI for agents and CI

Use Node.js 22+ in the extracted directory. The command prints one JSON report. A fresh `--next` path saves the candidate baseline alongside it.

```sh
node cli.cjs baseline.json capture.json --next next.json
node cli.cjs baseline.json crawl.json --crawl
node --test tests.cjs
```

Add `--fail-on-change` for exit code 1 on a valid report with edits. Exit 0 means success otherwise. Exit 2 means an input, limit or file error. Use a fresh output path. Existing files are never replaced by `--next`. Keep your previous baseline until you have processed the report. See the [agent instructions](SKILL.md) for a review workflow.

### Bring a crawl

The baseline has a short `tag` and an array of pages. A new stream can start with `{"tag":"docs","pages":[]}`. Native captures have the same shape plus an optional list of confirmed removals. Only include URLs present in the baseline in that list.

```json
{
  "tag": "docs",
  "pages": [
    {"url": "https://docs.example.com/limits", "markdown": "# Limits\n120 calls per minute"}
  ],
  "removed": []
}
```

With `--crawl`, the second file is a [completed Firecrawl response](https://docs.firecrawl.dev/features/crawl) like [crawl.json](crawl.json). The adapter uses the baseline tag and reads `data[].metadata.sourceURL`, `statusCode` and `data[].markdown`. Only a successful, completed single response with complete 2xx bodies is accepted. Failed pages, 204, 206, pagination and inconsistent counts stop the import. Normalize incomplete crawls to the native shape yourself, including only successfully observed pages. Check that the export belongs to the right stream.

| Page state | Meaning | Next baseline |
| --- | --- | --- |
| `new` | First observed | Store |
| `changed` | Markdown differs | Replace |
| `same` | Equal after line-ending normalization | Retain |
| `unobserved` | Missing from this capture | Retain |
| `removed` | Explicitly listed as gone | Drop |

## Follow an edit back to the page

The sample's price change is represented once. Its site points to `pages[1].url`, the billing page.

```json
{
  "id": 4,
  "kind": "changed",
  "minus": ["$12 per seat."],
  "plus": ["$16 per seat."],
  "sites": [{"page": 1, "oldLine": 4, "newLine": 4}],
  "pageCount": 1
}
```

Page indices are zero-based in URL order. Group IDs are local to the report. Line starts are one-based. The range on each side spans the number of lines in `minus` or `plus`. A zero length marks an insertion point. To reconstruct a page, collect sites for that page, order by `oldLine`, and replace the indicated old ranges with the new lines, accounting for earlier length changes. For an empty page, use the page status to distinguish creation or removal.

### How it works

1. Normalize CRLF and CR to LF. Spaces, Unicode and trailing blank lines remain significant. Each page pair shares a dictionary of exact line strings.
2. The [Rust kernel](diff.rs) receives integer IDs and strips equal ends. It computes a longest common subsequence on the remaining lines, preferring a deletion on ties. Each contiguous run becomes an edit. This minimizes line insertions plus deletions. There is no unique alignment when text repeats.
3. The [JavaScript engine](engine.js) groups only equal tuples of origin, change kind, old lines and new lines. Repeated edits within a single page keep distinct sites. A group is **shared** only when at least two distinct pages contain it.

The same Wasm module runs in Node and the browser. No host imports. The test suite checks reconstruction and minimal edit counts against exhaustive subsequence search on 3,969 pairs of short two-symbol sequences. The example counts are fixture results.

### Limits and trust

- Use UTF-8 JSON up to 2 MiB per input and 128 distinct URLs combined. Each page can have 4,096 lines. The compact next baseline must also fit 2 MiB.
- Only HTTP(S) URLs without credentials, queries or fragments. Identity follows JavaScript URL serialization. Avoid secrets in paths. Tags must match and contain 1–64 ASCII letters, digits, periods, underscores or hyphens.
- The quadratic table is capped at 4.5 million cells per changed page and 24 million across a batch. At most 12,000 occurrences. Split larger inputs by origin. The decorative diagram is omitted above 48 occurrences.
- Shared text can still matter. This tool performs exact comparison only. It never fetches URLs, infers deletions, monitors a schedule, renders captured HTML, or asks a model to judge importance. Treat page text as untrusted in downstream agents.

## Rebuild

The checked-in `diff-wasm.js` is generated from `diff.rs` with Rust 1.101.0. Rebuild with a recent Rust toolchain supporting the 2024 edition. The first command below installs the target if needed.

```sh
rustup target add wasm32-unknown-unknown
node build.cjs
node bundle.cjs
node --test tests.cjs
```

`bundle.cjs` refreshes `example.js` and produces a self-contained `dist/chorusift.html`. It embeds the two example snapshots and license notices. **Keep private inputs separate from the example files.**

## Origin

Independent implementation of the per-URL Markdown comparison workflow described in [Firecrawl Change Tracking](https://docs.firecrawl.dev/features/change-tracking), with [7badcba](https://github.com/firecrawl/firecrawl/tree/7badcba56cce2daee871ed7ef6d0dadfff32e8ae) as the repository reference. Chorusift adds cross-page grouping, explicit handling of partial captures and a local review interface. Its report format is independent. It includes no Firecrawl source or assets and has no affiliation with Firecrawl.

## 中文速览

**Chorusift · 叠音筛** 取自 chorus 和 sift。网站多个页面同时改导航时，Agent 只需读一条变更，仍能追溯每页行号。下载解压后直接打开 `index.html`，点 **Shared** 看重复变动，点 **/billing** 找到单独的价格调整。未抓到的页面保留上次内容，只有明确标记删除才会移出基线。

[MIT](LICENSE) · [Bundled component notices](NOTICES)
