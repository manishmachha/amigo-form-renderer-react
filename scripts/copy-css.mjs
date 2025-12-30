import fs from "node:fs";
import path from "node:path";

const src = path.resolve("src/styles.css");
const destDir = path.resolve("dist");
const dest = path.join(destDir, "styles.css");

fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(src, dest);
console.log("Copied styles.css -> dist/styles.css");
