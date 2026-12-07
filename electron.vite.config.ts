import react from "@vitejs/plugin-react";
import {
  defineConfig,
  externalizeDepsPlugin,
  loadEnv,
  swcPlugin,
} from "electron-vite";
import JavaScriptObfuscator from "javascript-obfuscator";
import { randomInt } from "node:crypto";
import { resolve } from "path";
import { transformWithEsbuild, type Plugin } from "vite";
import svgr from "vite-plugin-svgr";
import { contentSecurityPolicy } from "./src/big-picture/vite-content-security-policy";
import { DEFAULT_SERVICE_ENDPOINTS } from "./src/shared/service-endpoints";
import { scopeBigPictureCss } from "./src/big-picture/vite-scope-big-picture-css";

const mangleIdentifiers = (): Plugin => ({
  name: "hydra:mangle-identifiers",
  apply: "build",
  renderChunk: async (code, chunk) => {
    const result = await transformWithEsbuild(code, chunk.fileName, {
      loader: "js",
      format: "esm",
      charset: "utf8",
      minify: true,
    });

    return { code: result.code, map: null };
  },
});

const buildSeed = randomInt(2 ** 31);

const obfuscate = (): Plugin => ({
  name: "hydra:obfuscate",
  apply: "build",
  generateBundle: (_options, bundle) => {
    for (const file of Object.values(bundle)) {
      if (file.type !== "chunk") continue;

      file.code = JavaScriptObfuscator.obfuscate(file.code, {
        target: "node",
        seed: buildSeed,
        compact: true,
        simplify: true,
        identifierNamesGenerator: "mangled",
        renameGlobals: false,
        stringArray: true,
        stringArrayThreshold: 0.8,
        stringArrayEncoding: ["base64"],
        stringArrayRotate: true,
        stringArrayShuffle: true,
        stringArrayIndexShift: true,
        splitStrings: false,
        numbersToExpressions: false,
        controlFlowFlattening: false,
        deadCodeInjection: false,
        selfDefending: false,
        debugProtection: false,
        disableConsoleOutput: false,
        sourceMap: false,
      }).getObfuscatedCode();
    }
  },
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode);
  const externalResourcesUrl =
    process.env.RENDERER_VITE_EXTERNAL_RESOURCES_URL?.trim() ||
    env.RENDERER_VITE_EXTERNAL_RESOURCES_URL?.trim() ||
    DEFAULT_SERVICE_ENDPOINTS.externalResources;
  const csp = contentSecurityPolicy(externalResourcesUrl);

  const isProduction = mode === "production";
  const minify = isProduction ? "esbuild" : false;
  const sourcemap = !isProduction;
  // A release can be produced without Save Sync at all. The constant is
  // replaced in every bundle so guards can be eliminated and, at runtime, no
  // menu entry, game panel, IPC handler or snapshot hook can be reached.
  const saveSyncShipped = process.env.GNF_SAVE_SYNC?.trim() !== "0";
  const define = {
    __GNF_SAVE_SYNC__: JSON.stringify(saveSyncShipped),
  };

  return {
    main: {
      define,
      build: {
        minify,
        sourcemap,
        rollupOptions: {
          input: {
            index: resolve("src/main/index.ts"),
            "plugin-host": resolve("src/main/plugin-host.ts"),
          },
        },
      },
      resolve: {
        alias: {
          "@main": resolve("src/main"),
          "@locales": resolve("src/locales"),
          "@resources": resolve("resources"),
          "@shared": resolve("src/shared"),
        },
      },
      plugins: [
        externalizeDepsPlugin(),
        swcPlugin(),
        ...(isProduction ? [mangleIdentifiers(), obfuscate()] : []),
      ],
    },
    preload: {
      define,
      build: {
        minify,
      },
      plugins: [
        externalizeDepsPlugin(),
        ...(isProduction ? [obfuscate()] : []),
      ],
    },
    bigPicture: {
      root: "src/big-picture",
      build: {
        outDir: "out/big-picture",
        rollupOptions: {
          input: resolve("src/big-picture/index.html"),
        },
      },
      css: {
        postcss: {
          plugins: [scopeBigPictureCss()],
        },
      },
      resolve: {
        alias: {
          "@renderer": resolve("src/renderer/src"),
          "@locales": resolve("src/locales"),
          "@shared": resolve("src/shared"),
        },
      },
      plugins: [svgr(), react(), csp],
    },
    renderer: {
      define,
      build: {
        minify,
        sourcemap,
      },
      esbuild: {
        keepNames: !isProduction,
      },
      css: {
        postcss: {
          plugins: [scopeBigPictureCss()],
        },
        preprocessorOptions: {
          scss: {
            api: "modern",
          },
        },
      },
      resolve: {
        alias: {
          "@renderer": resolve("src/renderer/src"),
          "@locales": resolve("src/locales"),
          "@shared": resolve("src/shared"),
        },
      },
      plugins: [svgr(), react(), csp],
    },
  };
});
