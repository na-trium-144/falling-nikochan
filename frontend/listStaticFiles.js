import { readdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { TarWriter } from "@gera2ld/tarjs";

const baseDir = join(process.cwd(), "out");
function listFilesRecursively(dir) {
  let results = [];
  for (const file of readdirSync(join(baseDir, dir), { withFileTypes: true })) {
    const filePath = join(dir, file.name);
    if (file.isDirectory()) {
      results = results.concat(listFilesRecursively(filePath));
    } else {
      results.push("/" + filePath);
    }
  }
  return results;
}

const allFiles = listFilesRecursively("");

// _next/ files: still downloaded individually by the Service Worker
const nextFiles = allFiles.filter((n) => n.startsWith("/_next"));

// Non-_next files for tar.gz archive (excluding .ttf and ogTemplate, matching entry.ts)
const archiveFiles = allFiles
  .filter((n) => !n.startsWith("/_next"))
  .filter((n) => !n.startsWith("/og-"))
  .filter((n) => !n.includes("assets/ogTemplate"))
  .filter((n) => !n.includes("assets/app-icon"))
  .filter((n) => !n.includes("assets/lp-"))
  .filter((n) => !n.includes("assets/initNoteStyle-"))
  .filter((n) => !n.includes("assets/nikochan"))
  .filter((n) => !n.includes("assets/cloud"))
  .filter((n) => !n.includes("embed-play/docs/"))
  .filter(
    (n) =>
      ![
        "/sw.js",
        "/buildVer.json",
        "/resultBuildKey.json",
        "/nextFiles.txt",
        "/staticFiles.tar.gz",
      ].includes(n)
  );

// Write nextFiles.txt with only _next/ file paths for individual download
writeFileSync("out/nextFiles.txt", nextFiles.join("\n"), "utf-8");

// Build tar archive and gzip-compress it, then write to disk
const writer = new TarWriter();
for (const filePath of archiveFiles) {
  const data = readFileSync(join(baseDir, filePath.slice(1)));
  writer.addFile(filePath.slice(1), data); // remove leading '/'
}
const blob = await writer.write();
writeFileSync(
  "out/staticFiles.tar.gz",
  gzipSync(Buffer.from(await blob.arrayBuffer()))
);
