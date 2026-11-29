import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import path from "path";
import { desktopServerFns } from "./build/desktop-server-fns";

export default defineConfig({
  root: "desktop",
  base: "./",
  publicDir: path.resolve(__dirname, "public"),
  plugins: [
    desktopServerFns(),
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      routesDirectory: path.resolve(__dirname, "./src/routes"),
      generatedRouteTree: path.resolve(__dirname, "./src/routeTree.gen.ts"),
    }),
    react(),
    tsconfigPaths(),
    tailwindcss(),
  ],
  build: {
    outDir: "../dist-desktop",
    emptyOutDir: true,
  },
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      { find: "@tanstack/start-server-core", replacement: path.resolve(__dirname, "./desktop/empty-stub.ts") },
      { find: "@tanstack/start-storage-context", replacement: path.resolve(__dirname, "./desktop/empty-stub.ts") },
      { find: "node:stream/web", replacement: path.resolve(__dirname, "./desktop/node-stream-web-stub.ts") },
      { find: "node:stream", replacement: path.resolve(__dirname, "./desktop/node-stream-stub.ts") },
    ],
  },
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    // Server-function calls are relative (/_serverFn/<id>); entry-desktop.tsx
    // rewrites them to https://app.smartdev.co.ke.
    "process.env.TSS_SERVER_FN_BASE": JSON.stringify("/_serverFn/"),
  },
});
