import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Adds a fingerprint of all the art to every picture and model address, so nobody sees last week's art after an update. */
function freshArt(): Plugin {
  const dir = join(import.meta.dirname, "public/assets");
  const sum = createHash("sha1");
  for (const f of readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort()) sum.update(readFileSync(f));
  const v = sum.digest("hex").slice(0, 8);
  return {
    name: "fresh-art",
    apply: "build",
    enforce: "pre",
    transform: (code, id) => (/[\\/]src[\\/].*\.(tsx?|css)$/.test(id) ? code.replace(/\.(webp|glb|hdr|png)(?=["'`)])/g, `.$1?v=${v}`) : undefined),
  };
}

export default defineConfig({
  plugins: [freshArt(), react()],
  build: { target: "es2022", assetsDir: "app", chunkSizeWarningLimit: 900 },
  server: { port: 5173, strictPort: true },
});
