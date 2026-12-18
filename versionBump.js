import fs from "node:fs";
import semver from "semver";

// 引数から更新タイプを取得 (major, minor, patch)
const updateType = process.argv[2];

// 有効な引数かチェック
const VALID_TYPES = ["major", "minor", "patch"];
if (!VALID_TYPES.includes(updateType)) {
  console.error(
    `❌ エラー: 引数には ${VALID_TYPES.join(", ")} のいずれかを指定してください。`
  );
  console.error("例: node update-version.js minor");
  process.exit(1);
}

let newVersion;

for (const filePath of [
  "frontend/package.json",
  "route/package.json",
  "src-tauri/tauri.conf.json",
  "src-electron/package.json",
]) {
  const pkgContent = fs.readFileSync(filePath, "utf8");
  const pkg = JSON.parse(pkgContent);
  const oldVersion = pkg.version;
  newVersion = semver.inc(oldVersion, updateType);
  pkg.version = newVersion;
  fs.writeFileSync(filePath, JSON.stringify(pkg, null, 2) + "\n");
  console.log(`${filePath} (${oldVersion} -> ${newVersion})`);
}

for (const filePath of ["src-tauri/Cargo.toml"]) {
  const cargoTomlContent = fs
    .readFileSync(filePath, "utf8")
    .replace(/version = ".*?"/, `version = "${newVersion}"`);
  fs.writeFileSync(filePath, cargoTomlContent);
  console.log(`${filePath} (-> ${newVersion})`);
}
