import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: { target: "es2022", assetsDir: "app", chunkSizeWarningLimit: 900 },
  server: { port: 5173, strictPort: true },
});
