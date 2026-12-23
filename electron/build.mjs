import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import bytenode from "bytenode";

const require = createRequire(import.meta.url);
const electronPath = require("electron");

const rootDir = import.meta.dirname;
const distDir = path.join(rootDir, "dist");
const bundlePath = path.join(distDir, "main.bundle.cjs");
const compiledPath = path.join(distDir, "main.jsc");
const loaderPath = path.join(distDir, "main.js");

const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const execOptions = {
  cwd: rootDir,
  stdio: "inherit",
  shell: process.platform === "win32",
};

fs.rmSync(distDir, { recursive: true, force: true });

execFileSync(pnpmCmd, ["exec", "tsc"], execOptions);
execFileSync(pnpmCmd, ["exec", "webpack"], execOptions);

await bytenode.compileFile({
  filename: bundlePath,
  output: compiledPath,
  electron: true,
  electronPath,
});

for (const entry of fs.readdirSync(distDir)) {
  if (
    entry.endsWith(".js") ||
    entry.endsWith(".js.map") ||
    entry.startsWith("main.bundle.cjs")
  ) {
    fs.rmSync(path.join(distDir, entry), { force: true });
  }
}

fs.writeFileSync(
  loaderPath,
  [
    'import { createRequire } from "node:module";',
    "const require = createRequire(import.meta.url);",
    'require("bytenode");',
    'require("./main.jsc");',
    "",
  ].join("\n")
);
