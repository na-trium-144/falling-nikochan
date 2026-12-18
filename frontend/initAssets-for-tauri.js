// initAssets.js のうち、Tauri appのビルドに必要なものだけ
import {
  copyFileSync,
  existsSync,
  unlinkSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";

let nodeModulesDir;
if (existsSync("./node_modules/@fontsource")) {
  nodeModulesDir = "./node_modules";
} else if (existsSync("../node_modules/@fontsource")) {
  nodeModulesDir = "../node_modules";
} else {
  throw new Error("node_modules directory not found");
}

copyFileSync(
  `${nodeModulesDir}/wasmoon/dist/glue.wasm`,
  "public/wasmoon_glue.wasm"
);

writeFileSync(".resultBuildPrivKey", "");

if (!process.env.TAURI_ENV_DEBUG && !process.env.ELECTRON_ENV_DEBUG) {
  // 使わないファイルの削除
  console.log("Removing assets not used in tauri:");
  for (const file of readdirSync("./public/assets")) {
    const filePath = join("./public/assets", file);
    if (/app-icon-.*\.png/.test(file) || file.startsWith("ogTemplate")) {
      console.log(`- ${filePath}`);
      unlinkSync(filePath);
    }
  }
}
