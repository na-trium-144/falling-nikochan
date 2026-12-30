import crypto from "node:crypto";
import {
  copyFileSync,
  globSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import webpack from "webpack";
import LicensePlugin from "webpack-license-plugin";
import WebpackObfuscator from "webpack-obfuscator";

mkdirSync(resolve(import.meta.dirname, "dist", "oss-licenses"), {
  recursive: true,
});
copyFileSync(
  globSync(
    join(
      dirname(dirname(fileURLToPath(import.meta.resolve("next-license-list")))),
      "generated",
      "*.json"
    )
  )[0],
  resolve(import.meta.dirname, "dist", "oss-licenses", "frontend.json")
);

const resultBuildKeyPath = resolve(
  import.meta.dirname,
  "../frontend/out/resultBuildKey.json"
);
const resultBuildKey = JSON.parse(readFileSync(resultBuildKeyPath, "utf8"));

let appBuildSecretKey = process.env.APP_BUILD_SECRET_KEY;
let appBuildKid = process.env.APP_BUILD_KID;
if (Boolean(appBuildSecretKey) !== Boolean(appBuildKid)) {
  throw new Error(
    "APP_BUILD_SECRET_KEY and APP_BUILD_KID must both be set or both be unset"
  );
}
if (!appBuildSecretKey || !appBuildKid) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  appBuildKid = crypto.randomUUID();
  appBuildSecretKey = JSON.stringify(privateKey.export({ format: "jwk" }));
  const pubJwk = {
    ...publicKey.export({ format: "jwk" }),
    kid: appBuildKid,
  };
  writeFileSync(
    resolve(import.meta.dirname, ".appBuildPrivKey"),
    appBuildSecretKey,
    "utf8"
  );
  writeFileSync(
    resolve(import.meta.dirname, "appBuildKey.json"),
    JSON.stringify(pubJwk),
    "utf8"
  );
  console.log(
    `electron/webpack.config.js: Generated new key (kid=${appBuildKid}), public key = ${JSON.stringify(pubJwk)}`
  );
} else {
  console.log(
    `electron/webpack.config.js: Using existing key (kid=${appBuildKid})`
  );
}

const config = {
  entry: "./dist/main.js",
  target: "electron-main",
  mode: "production",
  module: {
    rules: [
      {
        test: /\.js$/,
        enforce: "post",
        use: {
          loader: WebpackObfuscator.loader,
          options: {
            target: "node",
            controlFlowFlattening: true,
            ignoreImports: true,
            splitStrings: true,
            stringArray: true,
            stringArrayCallsTransform: true,
            stringArrayEncoding: ["rc4"],
            stringArrayThreshold: 1,
          },
        },
      },
    ],
  },
  plugins: [
    new webpack.DefinePlugin({
      "import.meta.dirname": "__dirname",
      "process.env.RESULT_BUILD_KEY": JSON.stringify(resultBuildKey),
      "process.env.APP_BUILD_SECRET_KEY": JSON.stringify(appBuildSecretKey),
      "process.env.APP_BUILD_KID": JSON.stringify(appBuildKid),
      "process.env.BACKEND_PREFIX": JSON.stringify(
        process.env.BACKEND_PREFIX || "https://nikochan.utcode.net"
      ),
      "process.env.BACKEND_ALT_PREFIX": JSON.stringify(
        process.env.BACKEND_ALT_PREFIX || "https://nikochan-v.utcode.net"
      ),
    }),
    new LicensePlugin({
      outputFilename: "oss-licenses/electron.json",
      includeNoticeText: true,
      excludedPackageTest: (packageName) => {
        return packageName.startsWith("@falling-nikochan");
      },
    }),
  ],
  resolve: {
    alias: {
      dotenv: false,
      mongodb: false,
      "discord.js": false,
      wasmoon: false,
      "hono-openapi": false,
      "./api/app.js": false,
      "./api/brief.js": false,
      "./cron/app.js": false,
      "./cron/latest.js": false,
      "./cron/popular.js": false,
      "./cron/discord.js": false,
      "./sitemap.js": false,
      "./rss.js": false,
    },
  },
  externals: {
    sharp: "commonjs sharp",
    "@vercel/og": "commonjs @vercel/og",
  },
  output: {
    path: resolve(import.meta.dirname, "dist"),
    filename: "main.bundle.cjs",
    library: {
      type: "commonjs2",
    },
  },
};

export default config;
