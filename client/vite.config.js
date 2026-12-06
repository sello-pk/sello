import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { ViteImageOptimizer } from "vite-plugin-image-optimizer";
import path from "path";
import { fileURLToPath } from "url";

// Fix for __dirname in ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname);
  // Vite env files are the source of truth. An inherited shell variable can
  // otherwise silently point this checkout at a different API.
  const apiUrl = env.VITE_API_URL?.trim() || "";
  const configuredProxyTarget = env.VITE_PROXY_TARGET?.trim();
  if (
    mode === "production" &&
    (!/^https:\/\//i.test(apiUrl) || /localhost|127\.0\.0\.1/i.test(apiUrl))
  ) {
    throw new Error(
      "Production build requires VITE_API_URL to be a public HTTPS API URL; check client/.env."
    );
  }

  return ({
  base: "/",
  define: mode === "sandbox" ? {
    "import.meta.env.VITE_API_URL": JSON.stringify("/api"),
    "import.meta.env.VITE_FEATURED_SANDBOX_CHECKOUT": JSON.stringify("true"),
    "import.meta.env.VITE_GOOGLE_CLIENT_ID": JSON.stringify(loadEnv(mode, __dirname).VITE_GOOGLE_SANDBOX_CLIENT_ID?.trim() || ""),
  } : {},
  plugins: [
    react(),

    // Copy _redirects for Netlify/Vercel
    viteStaticCopy({
      targets: [
        { src: "public/_redirects", dest: "." },
        { src: "public/_headers", dest: "." },
        { src: "src/assets/images/hero.webp", dest: "lcp" },
        { src: "src/assets/images/heroMobile.webp", dest: "lcp" },
        // Stable /logo.png for og:image, twitter:image and schema.org logo.
        // Favicon stays as public/favicon.png — do not overwrite from the wordmark logo.
        { src: "src/assets/images/logo.png", dest: ".", rename: "logo.png" },
      ],
    }),

    // Non-blocking CSS: replace <link rel="stylesheet"> with preload+onload pattern
    {
      name: "non-blocking-css",
      enforce: "post",
      transformIndexHtml: {
        enforce: "post",
        transform(html) {
          return html.replace(
            /<link rel="stylesheet" crossorigin href="([^"]+\.css)">/g,
            '<link rel="preload" as="style" crossorigin href="$1" onload="this.onload=null;this.rel=\'stylesheet\'">\n    <noscript><link rel="stylesheet" crossorigin href="$1"></noscript>'
          );
        },
      },
    },

    // Fast image optimization - minimal build time impact
    ViteImageOptimizer({
      webp: {
        quality: 60, // Reduced quality for smaller files
        method: 1, // Fastest method
      },
      jpg: {
        quality: 60, // Reduced quality for better compression
        progressive: true,
      },
      png: {
        quality: 60, // Reduced quality for better compression
        compressionLevel: 3, // Even faster compression
      },
      svg: {
        // Disable SVG optimization for speed (SVGs are already small)
        plugins: [],
      },
      cache: true,
      cacheLocation: "node_modules/.cache/vite-plugin-image-optimizer",
      include: /\.(webp|jpg|jpeg)$/i, // Exclude SVGs for speed
      exclude: /node_modules/,
      generateAVIF: false,
      // Add max file size limit to prevent overly large images
      maxSize: 1024 * 1024, // 1MB limit
    }),
  ],

  resolve: {
    // Single React instance across all deps (react-redux, RTK, router, etc.)
    dedupe: ["react", "react-dom", "react-is", "react-redux"],
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@components": path.resolve(__dirname, "./src/components"),
      "@pages": path.resolve(__dirname, "./src/pages"),
      "@utils": path.resolve(__dirname, "./src/utils"),
      "@assets": path.resolve(__dirname, "./src/assets"),
      "@hooks": path.resolve(__dirname, "./src/hooks"),
      "@redux": path.resolve(__dirname, "./src/redux"),
      "@contexts": path.resolve(__dirname, "./src/contexts"),
    },
  },

  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    cors: true,
    // Allow Google OAuth popup to use window.closed (avoids COOP console noise)
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
      "Cross-Origin-Embedder-Policy": "unsafe-none",
    },
    // Proxy target comes from client/.env (or the configured API origin).
    proxy: {
      "^/(?:api(?:/|$)|socket\\.io(?:/|$))": {
        target: mode === "sandbox"
          ? "http://127.0.0.1:4100"
          : configuredProxyTarget || (apiUrl.startsWith("http") ? new URL(apiUrl).origin : "http://127.0.0.1:4000"),
        changeOrigin: true,
        secure: true,
        ws: true,
        configure(proxy, options) {
          proxy.on("error", (error, request) => {
            console.error("[Vite /api proxy]", request.method, request.url?.split("?")[0], {
              target: options.target,
              code: error.code,
              message: error.message,
            });
          });
        },
      },
    },
  },

  build: {
    cssCodeSplit: true,
    target: "es2020",
    minify: "terser",
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    modulePreload: { polyfill: false },

    rollupOptions: {
      output: {
        manualChunks: {
          // React + Redux must share one chunk — splitting react-redux from react
          // makes Rollup wire hooks through react-router and causes a prod-only
          // "Cannot read properties of undefined (reading 'useLayoutEffect')" crash.
          "react-vendor": [
            "react",
            "react-dom",
            "react-is",
            "react-redux",
          ],
          "redux-toolkit": ["@reduxjs/toolkit"],
          "react-router": ["react-router-dom"],
          
          // UI libraries - commonly used
          "ui-libs": ["react-hot-toast", "react-icons", "lucide-react"],
          "forms": ["react-select"],
          
          // Heavy libraries - split and lazy loaded
          "maps": ["leaflet", "react-leaflet"],
          // editors removed — only used in lazy admin blog routes
          "charts": ["recharts"],
          // documents removed — only used in lazy admin routes
          "animation": ["gsap"],
          "auth": ["@react-oauth/google"],
          
          // Split heavy utilities
          "html2canvas": ["html2canvas"],
          "date-utils": ["date-fns"],
          "socket": ["socket.io-client"],
          "axios": ["axios"],
          
          // Additional optimization chunks (removed: framer-motion — only in lazy routes)
        },
      },
    },

    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
    },
  },

  optimizeDeps: {
    // Profile loads this dependency through a lazy route. Prebundle it at startup.
    include: ["date-fns"],
  },
  });
});
