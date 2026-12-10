import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
      },
      manifest: {
        name: "SplitLocal",
        short_name: "SplitLocal",
        display: "standalone",
        background_color: "#FAF9F6",
        theme_color: "#C83E28",
        start_url: "/",
        scope: "/",
      },
    }),
  ],
});
