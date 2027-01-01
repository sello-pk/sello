import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const r = (p) => path.resolve(__dirname, p);
// SSR build config (kept separate from the client config so the client's
// manualChunks/image plugins don't conflict with the SSR bundle).
export default defineConfig({
  define: {
    "import.meta.env.VITE_API_URL": JSON.stringify(process.env.VITE_API_URL || "https://api.sello.pk/api"),
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": r("./src"), "@components": r("./src/components"), "@pages": r("./src/pages"),
      "@utils": r("./src/utils"), "@assets": r("./src/assets"), "@hooks": r("./src/hooks"),
      "@redux": r("./src/redux"), "@contexts": r("./src/contexts"),
    },
  },
  build: { ssr: "src/entry-server.jsx", outDir: "dist-server", emptyOutDir: true },
});
