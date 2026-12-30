const fs = require("node:fs");
process.chdir(__dirname);
const read = (f) => fs.readFileSync(f, "utf8");
const pair = ["baseline.json", "capture.json"].map((f) => JSON.parse(read(f)));
const demo =
  "window.chorusiftExample = " +
  JSON.stringify(pair).replaceAll("<", "\\u003c") +
  ";\n";
fs.writeFileSync("example.js", demo);
const page = read("index.html")
  .replace(
    '<link rel="stylesheet" href="reader.css" />',
    () => "<style>" + read("reader.css") + "</style>",
  )
  .replace(
    /<script src="([a-z.-]+)"><\/script>/g,
    (_, file) =>
      "<script>" +
      read(file).replace(/<\/script/gi, "<\\/script") +
      "</script>",
  );
if (/<script src=|<link rel="stylesheet"/.test(page))
  throw Error("Incomplete standalone bundle");
const notes = [read("LICENSE"), read("NOTICES")]
  .join("\n")
  .replaceAll("--", "- -");
fs.mkdirSync("dist", { recursive: true });
fs.writeFileSync("dist/chorusift.html", page + "\n<!--\n" + notes + "\n-->\n");
