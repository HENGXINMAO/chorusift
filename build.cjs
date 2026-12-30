const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
process.chdir(__dirname);
fs.mkdirSync("dist", { recursive: true });
execFileSync(
  "rustc",
  [
    "--edition=2024",
    "--target",
    "wasm32-unknown-unknown",
    "--crate-type",
    "cdylib",
    "-C",
    "opt-level=s",
    "-C",
    "panic=abort",
    "-C",
    "strip=symbols",
    "diff.rs",
    "-o",
    "dist/diff.wasm",
  ],
  { stdio: "inherit" },
);
const bytes = fs.readFileSync("dist/diff.wasm");
const mod = new WebAssembly.Module(bytes);
if (WebAssembly.Module.imports(mod).length)
  throw Error("Unexpected host imports");
const code =
  '// Generated from diff.rs by build.cjs. See NOTICES.\n(function(root){\n  const data="' +
  bytes.toString("base64") +
  '";\n  if(typeof module!=="undefined") module.exports=data;\n  else root.chorusiftWasm=data;\n})(globalThis);\n';
fs.writeFileSync("diff-wasm.js", code);
console.log(bytes.length, "Wasm bytes");
