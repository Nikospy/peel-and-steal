import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Link previews (chat apps, social sites) need absolute image URLs. Netlify
 * sets URL to the site's address during a build; locally the paths stay
 * relative.
 */
function absoluteSocialImages(): Plugin {
  return {
    name: "absolute-social-images",
    transformIndexHtml(html) {
      const site = process.env.URL?.replace(/\/+$/, "");
      if (!site) return html;
      return html.replace(/content="\/og-image\.jpg"/g, `content="${site}/og-image.jpg"`);
    },
  };
}

export default defineConfig({
  plugins: [react(), absoluteSocialImages()],
  server: {
    port: 5173,
    proxy: {
      "/api/ws": {
        target: "ws://127.0.0.1:8787",
        ws: true,
      },
      "/api": {
        target: "http://127.0.0.1:8787",
      },
    },
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
