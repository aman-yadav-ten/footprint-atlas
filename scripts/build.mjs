import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const shared = await readFile(new URL("shared/public-profiles.js", root), "utf8");
const files = await Promise.all([
  ["/", "index.html", "text/html"],
  ["/app.js", "app.js", "text/javascript"],
  ["/style.css", "style.css", "text/css"]
].map(async ([path, name, type]) => {
  const content = await readFile(new URL("public/" + name, root), "utf8");
  return [path, [name === "app.js" ? shared + "\n" + content : content, type + "; charset=utf-8"]];
}));
const assets = "const assets = new Map(" + JSON.stringify(files) + ");\n";
const worker = await readFile(new URL("server/worker.mjs", root), "utf8");
await mkdir(new URL("dist/server/", root), { recursive: true });
await mkdir(new URL("dist/.openai/", root), { recursive: true });
await copyFile(new URL(".openai/hosting.json", root), new URL("dist/.openai/hosting.json", root));
await writeFile(new URL("dist/server/index.js", root), assets + shared + "\n" + worker);
