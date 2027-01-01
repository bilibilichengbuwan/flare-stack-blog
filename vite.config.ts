import path from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import { paraglideVitePlugin } from "@inlang/paraglide-js";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import packageJson from "./package.json";
import { paraglideOptions } from "./scripts/paraglide-options.ts";
import { devAdminSessionPlugin } from "./scripts/vite-dev-admin-session.ts";
import { agentSkillZipPlugin } from "./scripts/vite-agent-skill-zip.ts";
import { routedFirstSegmentsPlugin } from "./scripts/vite-routed-segments.ts";
import { themeFixturePlugin } from "./scripts/vite-theme-fixture.ts";

const config = defineConfig({
  // For `bun scripts/bundle-report.ts --sources`; never set in a deploy.
  build: { sourcemap: process.env.BUNDLE_SOURCEMAP === "1" },
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
    // Unique per build, so cached pages never outlive the assets they name.
    __BUILD_ID__: JSON.stringify(
      process.env.WORKERS_CI_BUILD_UUID || Date.now().toString(36),
    ),
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              // Automatic splitting leaves a chunk for every small module that
              // two entries share. Gathering the small ones that the first load
              // reaches anyway (with their dependencies) cuts the file count
              // and compresses better as one file.
              groups: [
                {
                  name: "small",
                  minShareCount: 2,
                  maxModuleSize: 4 * 1024,
                  tags: ["$initial"],
                },
              ],
            },
          },
        },
      },
    },
  },
  resolve: {
    tsconfigPaths: true,
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      {
        // mysql2 (the TiDB driver) requires lru.min's CJS entry; the
        // bundler otherwise resolves its ESM entry for require() and
        // createLRU is undefined at Worker startup.
        find: /^lru\.min$/,
        replacement: path.resolve(
          __dirname,
          "./node_modules/lru.min/lib/index.js",
        ),
      },
      {
        // See src/lib/http/hashwx-load-stub.ts: capjs-core's wasm import
        // is emitted as an asset, not a Worker module, and breaks Cap.
        find: /^#hashwx-load$/,
        replacement: path.resolve(
          __dirname,
          "./src/lib/http/hashwx-load-stub.ts",
        ),
      },
    ],
  },
  plugins: [
    paraglideVitePlugin(paraglideOptions),
    // Dev server only; `enforce: "pre"` puts it ahead of the Worker handler.
    devAdminSessionPlugin(),
    cloudflare({
      viteEnvironment: {
        name: "ssr",
      },
      // Read the Worker from cloudflare.config.ts instead of wrangler.jsonc.
      experimental: { newConfig: true },
    }),
    routedFirstSegmentsPlugin(),
    themeFixturePlugin(),
    agentSkillZipPlugin(),
    tailwindcss(),
    devtools(),
    tanstackStart(),
    viteReact(),
  ],
});

export default config;
