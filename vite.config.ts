import { defineConfig } from "vite";

// Relative paths let the site work under https://<user>.github.io/<repo>/
export default defineConfig({
  base: "./",
  // Always the same address, because the browser keeps a saved game per address.
  server: { host: "127.0.0.1", port: 5199, strictPort: true },
});
