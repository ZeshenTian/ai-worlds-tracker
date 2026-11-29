import "./sites-env.mjs";
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { unstable_dev } from "wrangler";


const stage = await mkdtemp(path.resolve(".static-export-"));
let worker;
try {
  const names = ["worlds", "worlds-en", "embeddable-ids", "meta"];
  const files = await Promise.all(names.map(name => readFile(`data/${name}.json`)));
  const { last_updated_at } = JSON.parse(files.at(-1));
  const hash = createHash("sha256");
  for (const file of files) hash.update(file).update("\0");
  const version = hash.digest("hex");
  const sourceRevision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await cp("dist/client", stage, { recursive: true });
  worker = await unstable_dev("dist/server/index.js", {
    config: "dist/server/wrangler.json", ip: "127.0.0.1", port: 0, local: true,
    logLevel: "error", experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
  });
  async function render(route, file, status = 200) {
    const response = await worker.fetch(route);
    const html = await response.text();
    if (response.status !== status || !html.includes("</html>")) {
      throw new Error("Unable to render " + route + " (HTTP " + response.status + ")");
    }
    const dest = path.join(stage, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, html.replace("</head>",
      `<meta name="atlas-release" content="${version}"><meta name="sourceRevision" content="${sourceRevision}"></head>`));
  }
  await render("/", "index.html");
  await render("/missing", "404.html", 404);
  await writeFile(path.join(stage, "atlas-release.json"),
    JSON.stringify({ format: 1, catalogUpdatedAt: last_updated_at, version, sourceRevision }));
  await rm("out", { recursive: true, force: true });
  await rename(stage, "out");
  console.log("Static frontier catalog built.");
} finally {
  if (worker) await worker.stop();
  await rm(stage, { recursive: true, force: true });
}
