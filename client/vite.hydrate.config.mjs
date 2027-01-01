import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
const r = (p) => path.resolve(process.cwd(), p);
export default defineConfig({
  plugins: [react()],
  resolve: { alias: {
    "@": r("src"), "@components": r("src/components"), "@pages": r("src/pages"),
    "@utils": r("src/utils"), "@assets": r("src/assets"), "@hooks": r("src/hooks"),
    "@redux": r("src/redux"), "@contexts": r("src/contexts"),
  }},
  define: { "import.meta.env.VITE_API_URL": JSON.stringify(process.env.VITE_API_URL || "https://api.sello.pk/api") },
  build: { outDir: "dist-hydrate", manifest: true, emptyOutDir: true,
    rollupOptions: { input: r("src/entry-client.jsx") } },
});
