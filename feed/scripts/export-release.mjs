import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const data = await readFile("dist/data/feed.json");
const version = createHash("sha256").update(data).digest("hex");
const sourceRevision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const index = await readFile("dist/index.html", "utf8");
await writeFile("dist/index.html", index.replace("</head>",
  `<meta name="sourceRevision" content="${sourceRevision}"></head>`));
await writeFile("dist/feed-release.json", JSON.stringify({ format: 1, version, sourceRevision }));
