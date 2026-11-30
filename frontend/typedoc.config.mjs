/** @type {Partial<import("typedoc").TypeDocOptions>} */
const config = {
  entryPoints: ["./app/embed-play/message.ts"],
  out: "./public/embed-play/docs",
  includeVersion: true,
  name: "Falling Nikochan / Embed-Play API",
  readme: "./app/embed-play/README.md",
};

export default config;
