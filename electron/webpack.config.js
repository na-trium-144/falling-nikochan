import path from "node:path";
import webpack from "webpack";
import LicensePlugin from "webpack-license-plugin";
import WebpackObfuscator from "webpack-obfuscator";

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
          }
        }
      }
    ],
  },
  plugins: [
    new webpack.DefinePlugin({
      "import.meta.dirname": "__dirname",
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
    path: path.resolve(import.meta.dirname, "dist"),
    filename: "main.bundle.cjs",
    library: {
      type: "commonjs2",
    },
  },
};

export default config;
