// initAssets.js のうち、Tauri appのビルドに必要なものだけ
import {
  copyFileSync,
  existsSync,
  writeFileSync,
} from "node:fs";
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
