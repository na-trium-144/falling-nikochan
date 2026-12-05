/** @type {import('typedoc').TypeDocOptions & import('typedoc-plugin-markdown').PluginOptions} */
const config = {
  plugin: ["typedoc-plugin-markdown"],
  entryPoints: ["./app/embed-play/message.ts"],
  out: "./public/embed-play/docs",
  includeVersion: true,
  name: "Falling Nikochan / Embed-Play API",
  readme: "./app/embed-play/README.md",

  router: "module",
  entryFileName: "docs",
  mergeReadme: true,
  useCodeBlocks: true,
};

export default config;
