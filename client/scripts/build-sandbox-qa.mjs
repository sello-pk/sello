import { fileURLToPath } from "node:url";
import { build } from "vite";

// QA-only build: preview uses an ephemeral loopback origin which is not
// registered with Google. Match the password-auth browser harness's dev config.
// One minifier worker also avoids exhausting Windows commit memory.
await build({
  root: fileURLToPath(new URL("../", import.meta.url)),
  mode: "sandbox",
  define: {
    "import.meta.env.VITE_API_URL": JSON.stringify("/api"),
    "import.meta.env.VITE_GOOGLE_CLIENT_ID": JSON.stringify(""),
  },
  build: { terserOptions: { maxWorkers: 1 } },
});
