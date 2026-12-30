"use strict";
const byId = (id) => document.getElementById(id);
const create = (parent, tag, text, css = "") => {
  const item = document.createElement(tag);
  item.className = css;
  item.textContent = text;
  parent.append(item);
  return item;
};
const many = (n, word) => n + " " + word + (n === 1 ? "" : "s");
const modes = [...document.querySelectorAll("[data-mode]")];
let output,
  selected = -1,
  mode = "all";

function diagram(report) {
  const box = byId("braid");
  box.replaceChildren();
  if (report.occurrences < 1 || report.occurrences > 48) return;
  const ns = "http://www.w3.org/2000/svg";
  function shape(host, name, attrs) {
    const elem = document.createElementNS(ns, name);
    for (const [k, v] of Object.entries(attrs)) elem.setAttribute(k, v);
    host.append(elem);
    return elem;
  }
  const svg = shape(box, "svg", { viewBox: "0 0 310 145" });
  const links = report.groups
    .flatMap((g, j) => g.sites.map((s) => ({ ...s, j })))
    .sort((a, b) => a.page - b.page || a.oldLine - b.oldLine);
  const center = (i, n) => (n === 1 ? 72 : 8 + (129 * i) / (n - 1));
  links.forEach(({ j }, i) => {
    const y = center(i, links.length),
      z = center(j, report.groups.length);
    const color = [
      "#5d49db",
      "#de7141",
      "#248071",
      "#9d57ad",
      "#786d65",
      "#3984a1",
    ][j % 6];
    shape(svg, "path", {
      d: "M8 " + y + " C142 " + y + " 171 " + z + " 300 " + z,
      stroke: color,
      "stroke-width": 2.5,
      fill: "none",
      opacity: 0.83,
    });
    shape(svg, "circle", { cx: 8, cy: y, r: 3.6, fill: color });
    shape(svg, "circle", { cx: 300, cy: z, r: 5.5, fill: color });
  });
}
function buildCard(g, report) {
  const card = create(byId("cards"), "article", "");
  const head = create(card, "div", "", "meta");
  const left = create(head, "div", "#" + String(g.id).padStart(2, "0"), "flag");
  create(
    left,
    "b",
    g.pageCount > 1
      ? "Shared · " + many(g.pageCount, "page")
      : g.kind === "changed"
        ? "One page"
        : g.kind,
  );
  const addr = new URL(report.pages[g.sites[0].page].url);
  create(head, "h3", g.pageCount === 1 ? addr.host + addr.pathname : addr.host);
  const diff = create(card, "div", "", "diff");
  function block(seq, name, sign) {
    if (!seq.length) return;
    const text = seq.map((s) => s || "⟨empty line⟩").join("\n");
    const pre = create(diff, "pre", text, name);
    pre.dataset.sign = sign;
  }
  block(g.minus, "minus", "−");
  block(g.plus, "plus", "+");
  if (!g.minus.length && !g.plus.length) create(diff, "pre", "Empty document");
  const evidence = create(card, "details", "");
  create(
    evidence,
    "summary",
    "Show " + many(g.sites.length, "source location"),
  );
  const loc = create(evidence, "div", "", "evidence");
  const range = (start, amount) =>
    amount === 0
      ? "–"
      : amount === 1
        ? start
        : start + "–" + (start + amount - 1);
  evidence.ontoggle = () => {
    if (!evidence.open || loc.childElementCount) return;
    for (const s of g.sites) {
      const cite = create(loc, "cite", report.pages[s.page].url + "  ");
      create(
        cite,
        "b",
        "old " +
          range(s.oldLine, g.minus.length) +
          " → new " +
          range(s.newLine, g.plus.length),
      );
    }
  };
}
function render() {
  const { report: r } = output;
  const focus = r.groups.filter(
    (g) => selected < 0 || g.sites.some((s) => s.page === selected),
  );
  let groups = [];
  modes.forEach((b, i) => {
    const list = focus.filter(
      (g) => i === 0 || (i === 1 ? g.pageCount > 1 : g.pageCount === 1),
    );
    const active = b.dataset.mode === mode;
    b.setAttribute("aria-pressed", String(active));
    b.textContent =
      ["All edits", "Shared", "One page"][i] + " · " + list.length;
    if (active) groups = list;
  });
  [...byId("pages").children].forEach((b, i) =>
    b.setAttribute("aria-pressed", String(i - 1 === selected)),
  );
  const node = byId("cards");
  node.replaceChildren();
  const page = selected < 0 ? null : r.pages[selected];
  let message = "Edits shared across pages keep every source location.";
  if (page?.status === "unobserved")
    message = "No capture. Kept the previous text in the next baseline.";
  else if (page?.status === "same") message = "No changes in this capture.";
  else if (!groups.length) message = "No edits in this view.";
  else if (page)
    message = "Groups affecting this page, including matches elsewhere.";
  byId("status").textContent = message;
  let offset = 0;
  function more() {
    for (const group of groups.slice(offset, offset + 40)) buildCard(group, r);
    offset += 40;
    if (offset < groups.length) {
      const button = create(
        node,
        "button",
        "Show more · " + (groups.length - offset) + " remaining",
      );
      button.onclick = () => {
        button.remove();
        more();
      };
    }
  }
  more();
}
function show(value, label) {
  output = value;
  const r = output.report;
  selected = -1;
  mode = "all";
  const kept = r.pages.filter((p) => p.status === "unobserved").length;
  byId("scope").textContent = label + "  /  " + r.tag;
  const h = byId("headline");
  h.textContent = many(r.occurrences, "edit") + " → ";
  create(h, "span", many(r.groups.length, "group"));
  const shared = r.groups.filter((g) => g.pageCount > 1).length;
  byId("detail").textContent =
    many(r.pages.length, "page") +
    " tracked · " +
    many(shared, "shared edit") +
    " · " +
    many(kept, "page") +
    " left unobserved";
  diagram(r);
  const nav = byId("pages");
  nav.replaceChildren();
  byId("pagesCount").textContent = r.pages.length;
  const origins = new Set(r.pages.map((p) => new URL(p.url).origin));
  function pageButton(id, name, status, description) {
    const b = create(nav, "button", "", "row");
    b.title = description;
    create(b, "strong", name);
    create(b, "span", status, status);
    b.onclick = () => {
      selected = id;
      mode = "all";
      render();
    };
  }
  pageButton(-1, "All pages", "", "Full change stream");
  r.pages.forEach((p, i) => {
    const u = new URL(p.url);
    pageButton(i, origins.size > 1 ? p.url : u.pathname, p.status, p.url);
  });
  byId("retained").textContent = kept
    ? many(kept, "unobserved page") +
      " carried forward. Only explicit removals drop a page."
    : "Every previous page was checked or explicitly removed.";
  render();
}
function toggle(isOpen) {
  byId("inputs").hidden = !isOpen;
  byId("open").setAttribute("aria-expanded", String(isOpen));
}
function loadExample() {
  byId("error").textContent = "";
  byId("load").reset();
  toggle(false);
  show(Chorusift.compare(...window.chorusiftExample), "Sample run");
}
byId("example").onclick = loadExample;
byId("open").onclick = () => toggle(byId("inputs").hidden);
modes.forEach((button) => {
  button.onclick = () => {
    mode = button.dataset.mode;
    render();
  };
});
async function readFile(id) {
  const f = byId(id).files[0];
  if (!f || f.size > Chorusift.MAX_BYTES)
    throw Error("Select JSON files up to 2 MiB each.");
  return Chorusift.readJSON(
    new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer()),
  );
}
byId("load").onsubmit = async (e) => {
  e.preventDefault();
  const controls = [...document.querySelectorAll("button,input")];
  controls.forEach((b) => (b.disabled = true));
  try {
    const before = await readFile("old"),
      after = await readFile("recent");
    const capture = byId("crawl").checked
      ? Chorusift.fromCrawl(after, before.tag)
      : after;
    const fresh = Chorusift.compare(before, capture);
    show(fresh, "File comparison");
    toggle(false);
    byId("error").textContent = "";
  } catch (err) {
    byId("error").textContent =
      err.message + " Previous results still displayed.";
  } finally {
    controls.forEach((b) => (b.disabled = false));
  }
};
for (const id of ["save", "next"])
  byId(id).onclick = () => {
    const data = id === "save" ? output.report : output.next;
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.download = id === "save" ? "changes.json" : "next.json";
    a.href = href;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
loadExample();
