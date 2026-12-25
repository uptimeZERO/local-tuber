import { defineConfig } from "vite";
export default defineConfig({
  publicDir: false,
  build: {
    target: "chrome105",
    outDir: "overlay-dist",
    assetsDir: "static",
    assetsInlineLimit: 0,
    rolldownOptions: { input: "overlay.html" },
  },
});
