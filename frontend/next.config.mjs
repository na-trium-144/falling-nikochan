/** @type {import('next').NextConfig} */

import { execFileSync } from "node:child_process";
import {
  writeFileSync,
  readFileSync,
  copyFileSync,
  existsSync,
  unlinkSync,
} from "node:fs";
import createMDX from "@next/mdx";
import createBundleAnalyzer from "@next/bundle-analyzer";
import { withSentryConfig } from "@sentry/nextjs";
import packageJson from "./package.json" with { type: "json" };
import parentPackageJson from "../package.json" with { type: "json" };
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { withLicense } from "next-license-list/config";
import gnirts from "gnirts";
import { p256 } from "@noble/curves/nist.js";
import dotenv from "dotenv";
dotenv.config({ path: join(dirname(process.cwd()), ".env") });

const coreJsVersion = parentPackageJson.devDependencies["core-js"]
  .split(".")
  .slice(0, 2)
  .join(".");
const workerBabelRc = JSON.parse(
  readFileSync(join(dirname(process.cwd()), "worker", ".babelrc"), "utf-8")
);
const workerBabelCoreJsVersion = workerBabelRc.presets[0][1].corejs;
if (coreJsVersion !== workerBabelCoreJsVersion) {
  // https://github.com/babel/babel/issues/15412
  throw new Error(
    `core-js version in worker/.babelrc (${workerBabelCoreJsVersion}) must be exactly the same as that of installed (${coreJsVersion})`
  );
}

// development時にはswcを使い、productionではcore-jsを設定したbabelを使う
if (process.env.NODE_ENV === "development") {
  if (existsSync(".babelrc")) {
    unlinkSync(".babelrc");
  }
} else {
  const babelRc = {
    "presets": [
      [
        "next/babel",
        {
          "preset-env": {
            "useBuiltIns": "usage",
            "corejs": workerBabelCoreJsVersion,
          },
        },
      ],
    ],
  };
  writeFileSync(".babelrc", JSON.stringify(babelRc), "utf8");
}

const date = new Date().toUTCString();
let commit = "";
try {
  commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
    encoding: "utf8",
  }).trim();
} catch (e) {
  console.error("Failed to get commit hash: ", e);
}

const buildVersion =
  packageJson.version.split(".").slice(0, 2).join(".") +
  (process.env.VERSION_SUFFIX ||
    (process.env.NODE_ENV === "development" ? "+dev" : ""));

const env = {
  buildDate: date,
  buildCommit: commit,
  buildVersion,
  browserslist: packageJson.browserslist.join(", "),
  TITLE_SUFFIX:
    process.env.TITLE_SUFFIX ||
    (process.env.NODE_ENV === "development" ? "Development" : ""),
  // prefix for every asset URL
  ASSET_PREFIX: process.env.ASSET_PREFIX || "",
  // prefix for every API call URL
  BACKEND_PREFIX: process.env.BACKEND_PREFIX || "",
  CROSS_ORIGIN_EDIT: process.env.NODE_ENV === "development" ? "1" : process.env.CROSS_ORIGIN_EDIT || "",
  // if not empty, disable all Next.js Link prefetch
  // use prefetch=auto instead of true dut to a bug in Next.js16: https://github.com/vercel/next.js/issues/92341
  PREFETCH: process.env.NO_PREFETCH ? false : "auto",
  // suffix for icon assets
  ASSET_QUERY_ICON: "?v=4",
  ASSET_QUERY_NIKOCHAN: "?v=2",
  ASSET_QUERY_CLOUD: "?v=2",
  ASSET_LP: "?v=1",
  ASSET_NOTE_STYLE: "?v=1",
  FORM_URL: process.env.FORM_URL || "", // https://docs.google.com/forms/d/e/xxxxxxxx/viewform
  FORM_ID_FIELD: process.env.FORM_ID_FIELD || "", // entry.xxxxxxxx
  // Sentry DSN (make available to client-side code)
  SENTRY_DSN: process.env.SENTRY_DSN || "",
  SENTRY_TUNNEL:
    process.env.NODE_ENV === "development"
      ? ""
      : process.env.SENTRY_TUNNEL || "",
  // Sentry release name: "<buildVersion>-<buildCommit>"
  SENTRY_RELEASE: commit ? `${buildVersion}-${commit}` : buildVersion,
};
console.log("NODE_ENV:", process.env.NODE_ENV);
console.log("env: ", env);
writeFileSync(
  join(process.cwd(), "public/buildVer.json"),
  JSON.stringify({ date, commit, version: env.buildVersion }),
  "utf-8"
);

copyFileSync(
  join(dirname(process.cwd()), "LICENSE"),
  join(process.cwd(), "public/LICENSE")
);

const resultBuildPrivKeyBase64 = readFileSync(".resultBuildPrivKey").toString(
  "base64"
);
let resultBuildPrivKeyBase64Encoded;
if (process.env.NODE_ENV === "development") {
  resultBuildPrivKeyBase64Encoded = JSON.stringify(resultBuildPrivKeyBase64);
} else {
  resultBuildPrivKeyBase64Encoded = gnirts.getCode(resultBuildPrivKeyBase64);
  // gnirtsの生成するコードはtoString()やfromCharCode()などの関数の繰り返しが多いので、
  // webpackがこれらを復元せず最適化できるよう、関数に切り出したり表現を置き換える
  resultBuildPrivKeyBase64Encoded = resultBuildPrivKeyBase64Encoded
    .replace(/function\(([^)]+)\){/g, "($1)=>{")
    .replace(/(\w+)\.charCodeAt\(\)/g, "_charCodeAt0($1)")
    .replaceAll("String.fromCharCode", "_fromCharCode")
    .replaceAll("Array.prototype.slice.call", "_arraySlice")
    .replace(
      /\(([^)]+)\)\.toString\(36\)\.toLowerCase\(\)\.split\(''\)/g,
      "_toString36LowerCaseSplit($1)"
    )
    .replace(
      /\(([^)]+)\)\.toString\(36\)\.toLowerCase\(\)/g,
      "_toString36LowerCase($1)"
    );
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _charCodeAt0 = (c) => "".charCodeAt.call(c, 0);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _fromCharCode = (c) => String.fromCharCode.apply(null, [c]);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _arraySlice = (a) => Array.prototype.slice.call(a);
  const _toString = (c, r) => c.toString(r);
  const _toString36LowerCase = (c) => _toString.call(null, c, 36).toLowerCase();
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _toString36LowerCaseSplit = (c) => _toString36LowerCase(c).split("");
  if (eval(resultBuildPrivKeyBase64Encoded) !== resultBuildPrivKeyBase64) {
    throw new Error("obfuscated private key does not match with actual key");
  }

  if (
    // resultSigningAuth.ts で使っているものと同じものをチェックし、nobleのバージョンアップで仕様が変わったら検知
    Object.values(p256)[6] !== p256.sign ||
    Object.values(p256)[1] !== p256.getPublicKey ||
    Object.values(p256)[3] !== p256.utils ||
    Object.values(Object.values(p256)[3])[2] !== p256.utils.randomSecretKey
  ) {
    throw new Error("key order of p256 has been changed");
  }
}

let nextConfig = {
  typescript: {
    // !! WARN !!
    // Dangerously allow production builds to successfully complete even if
    // your project has type errors.
    // !! WARN !!
    ignoreBuildErrors: true,
  },
  assetPrefix: process.env.ASSET_PREFIX || undefined,
  output: "export",
  pageExtensions: ["js", "jsx", "md", "mdx", "ts", "tsx"],
  env,
  sassOptions: {
    // pretty-checkbox と keyboard-css が出すwarning
    silenceDeprecations: [
      "import",
      "legacy-js-api",
      "global-builtin",
      "color-functions",
      "slash-div",
    ],
  },
  async headers() {
    return [
      {
        // 開発環境でluaExecWorkerがwasmoon_glue.wasmをfetchするのに必要
        source: "/:path*",
        headers: [
          {
            key: "Access-Control-Allow-Origin",
            value: "*",
          },
        ],
      },
    ];
  },
  webpack: (config, options) => {
    return {
      ...config,
      // target: "browserslist",
      // ↑ somehow this breaks build: `unhandledRejection ReferenceError: self is not defined`
      //    but it seems like it's actually reading the browserslist config in ./package.json anyway
      plugins: [
        ...config.plugins,
        new options.webpack.DefinePlugin({
          RESULT_BUILD_PRIVATE_BASE64: resultBuildPrivKeyBase64Encoded,
        }),
      ],
      resolve: {
        ...config.resolve,
        extensionAlias: {
          ".js": [".js", ".ts", ".tsx"],
          ".jsx": [".js", ".ts", ".tsx"],
        },
        fallback: {
          path: false,
          fs: false,
          child_process: false,
          crypto: false,
          url: false,
          module: false,
          ...config.resolve?.fallback,
        },
        alias: {
          ...(options.isServer
            ? {
                // サーバーサイドでのsharpのインポートでなぜかwarningが出るので除外する (結局クライアントでしか使わない)
                "colorthief": false,
              }
            : {
                // chartのdocSchemaからimportされwarningが出るので除外
                "hono-openapi": false,
              }),
          ...(process.env.TAURI_ENV_PLATFORM !== undefined
            ? {
                // windowsにはNotoSansJPが標準搭載されており、importしなくても表示されるはずなので、削除して5MBをケチる
                "@fontsource-variable/noto-sans-jp": false,
              }
            : {}),
          ...config.resolve?.alias,
        },
      },
      module: {
        ...config.module,
        rules: (config.module?.rules || [])
          .map((r) => ({
            ...r,
            // https://github.com/vercel/next.js/issues/74743
            exclude: (r.exclude || []).concat([/core-js/]),
          }))
          .concat([
            {
              resourceQuery: /raw/,
              type: "asset/source",
            },
          ]),
      },
    };
  },
};

const withMDX = createMDX({
  // Add markdown plugins here, as desired
});
nextConfig = withMDX(nextConfig);

nextConfig = withLicense(nextConfig, {
  includeNoticeText: true,
  excludedPackageTest: (packageName /*, version*/) => {
    return packageName.startsWith("@falling-nikochan");
  },
  includePackages: () =>
    ["tailwindcss", "pretty-checkbox", "keyboard-css", "fn-commands"].map(
      (pkg) =>
        dirname(fileURLToPath(import.meta.resolve(`${pkg}/package.json`)))
    ),
});

const withBundleAnalyzer = createBundleAnalyzer({
  enabled: !!process.env.ANALYZE,
});
nextConfig = withBundleAnalyzer(nextConfig);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  sentryUrl: process.env.SENTRY_URL || undefined,
  release: { name: env.SENTRY_RELEASE },
  widenClientFileUpload: true,
});
