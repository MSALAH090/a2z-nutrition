import { jsxLocPlugin } from "@builder.io/vite-plugin-jsx-loc";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";
import { vitePluginManusRuntime } from "vite-plugin-manus-runtime";

// =============================================================================
// Manus Debug Collector - Vite Plugin
// Writes browser logs directly to files, trimmed when exceeding size limit
// =============================================================================

const PROJECT_ROOT = import.meta.dirname;
const LOG_DIR = path.join(PROJECT_ROOT, ".manus-logs");
const MAX_LOG_SIZE_BYTES = 1 * 1024 * 1024; // 1MB per log file
const TRIM_TARGET_BYTES = Math.floor(MAX_LOG_SIZE_BYTES * 0.6); // Trim to 60% to avoid constant re-trimming

type LogSource = "browserConsole" | "networkRequests" | "sessionReplay";

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function trimLogFile(logPath: string, maxSize: number) {
  try {
    if (!fs.existsSync(logPath) || fs.statSync(logPath).size <= maxSize) {
      return;
    }

    const lines = fs.readFileSync(logPath, "utf-8").split("\n");
    const keptLines: string[] = [];
    let keptBytes = 0;

    // Keep newest lines (from end) that fit within 60% of maxSize
    const targetSize = TRIM_TARGET_BYTES;
    for (let i = lines.length - 1; i >= 0; i--) {
      const lineBytes = Buffer.byteLength(`${lines[i]}\n`, "utf-8");
      if (keptBytes + lineBytes > targetSize) break;
      keptLines.unshift(lines[i]);
      keptBytes += lineBytes;
    }

    fs.writeFileSync(logPath, keptLines.join("\n"), "utf-8");
  } catch {
    /* ignore trim errors */
  }
}

function writeToLogFile(source: LogSource, entries: unknown[]) {
  if (entries.length === 0) return;

  ensureLogDir();
  const logPath = path.join(LOG_DIR, `${source}.log`);

  // Format entries with timestamps
  const lines = entries.map((entry) => {
    const ts = new Date().toISOString();
    return `[${ts}] ${JSON.stringify(entry)}`;
  });

  // Append to log file
  fs.appendFileSync(logPath, `${lines.join("\n")}\n`, "utf-8");

  // Trim if exceeds max size
  trimLogFile(logPath, MAX_LOG_SIZE_BYTES);
}

/**
 * Vite plugin to collect browser debug logs
 * - POST /__manus__/logs: Browser sends logs, written directly to files
 * - Files: browserConsole.log, networkRequests.log, sessionReplay.log
 * - Auto-trimmed when exceeding 1MB (keeps newest entries)
 */
function vitePluginManusDebugCollector(): Plugin {
  return {
    name: "manus-debug-collector",

    transformIndexHtml(html) {
      if (process.env.NODE_ENV === "production") {
        return html;
      }
      return {
        html,
        tags: [
          {
            tag: "script",
            attrs: {
              src: "/__manus__/debug-collector.js",
              defer: true,
            },
            injectTo: "head",
          },
        ],
      };
    },

    configureServer(server: ViteDevServer) {
      // POST /__manus__/logs: Browser sends logs (written directly to files)
      server.middlewares.use("/__manus__/logs", (req, res, next) => {
        if (req.method !== "POST") {
          return next();
        }

        const handlePayload = (payload: any) => {
          // Write logs directly to files
          if (payload.consoleLogs?.length > 0) {
            writeToLogFile("browserConsole", payload.consoleLogs);
          }
          if (payload.networkRequests?.length > 0) {
            writeToLogFile("networkRequests", payload.networkRequests);
          }
          if (payload.sessionEvents?.length > 0) {
            writeToLogFile("sessionReplay", payload.sessionEvents);
          }

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true }));
        };

        const reqBody = (req as { body?: unknown }).body;
        if (reqBody && typeof reqBody === "object") {
          try {
            handlePayload(reqBody);
          } catch (e) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: false, error: String(e) }));
          }
          return;
        }

        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });

        req.on("end", () => {
          try {
            const payload = JSON.parse(body);
            handlePayload(payload);
          } catch (e) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: false, error: String(e) }));
          }
        });
      });
    },
  };
}

/**
 * Safari < 16.2 (iPadOS 15 / 16.0–16.1) does not support CSS `color-mix()`.
 * Tailwind CSS v4 emits solid `var(--primary)` fallbacks for `bg-primary/10`, `bg-primary/15`,
 * `border-primary/30`, etc., causing solid yellow badges with invisible yellow text on older iPads.
 * This build plugin upgrades every `var(--token)` fallback before `@supports (color:color-mix(...))`
 * into universal `rgba(var(--token-rgb), alpha)` (works on every iOS/iPadOS/Android browser!).
 */
const RGB_BACKED_TOKENS: Record<string, number> = {
  "--primary": 1,
  "--primary-foreground": 1,
  "--background": 1,
  "--foreground": 1,
  "--card": 1,
  "--secondary": 1,
  "--muted": 1,
  "--muted-foreground": 1,
  "--accent": 1,
  "--destructive": 1,
  "--ring": 1,
  "--border": 0.22,
  "--input": 0.26,
  "--basalt-accent": 1,
  "--sidebar": 1,
  "--sidebar-foreground": 1,
};

function patchLegacyColorMixFallbacks(css: string): string {
  const pairRe =
    /([^{}@;]+)\{([^{}]+)\}@supports\s*\(color:\s*color-mix\(in lab,\s*red,\s*red\)\)\{([^{}]+)\{([^{}]+)\}\}/g;

  return css.replace(pairRe, (fullMatch, sel1: string, fallbackBody: string, sel2: string, modernBody: string) => {
    const trimmedSel1 = sel1.trim();
    const trimmedSel2 = sel2.trim();
    const isExactMatch = trimmedSel1 === trimmedSel2;
    const isGroupedSelector =
      !isExactMatch &&
      trimmedSel1
        .split(",")
        .map((s) => s.trim())
        .includes(trimmedSel2);

    if (!isExactMatch && !isGroupedSelector) return fullMatch;
    if (!fallbackBody.includes("var(--")) return fullMatch;

    let updatedFallback = fallbackBody;
    const mixRe =
      /([a-zA-Z0-9_-]+)\s*:\s*color-mix\(in oklab,\s*var\((--[a-zA-Z0-9_-]+)\)\s*([0-9.]+)%\s*,\s*transparent\)/g;
    let m: RegExpExecArray | null;
    while ((m = mixRe.exec(modernBody)) !== null) {
      const prop = m[1];
      const token = m[2];
      const pct = Number(m[3]);
      const baseAlpha = RGB_BACKED_TOKENS[token];
      if (!baseAlpha || !Number.isFinite(pct)) continue;

      const alpha = Math.round((pct / 100) * baseAlpha * 1000) / 1000;
      const escapedProp = prop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const propRe = new RegExp(`(${escapedProp}\\s*:\\s*)var\\(${escapedToken}\\)`, "g");
      updatedFallback = updatedFallback.replace(
        propRe,
        `$1rgba(var(${token}-rgb),${alpha})`
      );
    }

    if (updatedFallback === fallbackBody) return fullMatch;
    if (isGroupedSelector) {
      return `${sel1}{${fallbackBody}}${sel2}{${updatedFallback}}@supports (color:color-mix(in lab,red,red)){${sel2}{${modernBody}}}`;
    }
    return `${sel1}{${updatedFallback}}@supports (color:color-mix(in lab,red,red)){${sel2}{${modernBody}}}`;
  });
}

function vitePluginSafariColorMixFallback(): Plugin {
  return {
    name: "safari-color-mix-fallback",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === "asset" && chunk.fileName.endsWith(".css") && typeof chunk.source === "string") {
          chunk.source = patchLegacyColorMixFallbacks(chunk.source);
        }
      }
    },
  };
}

const enableManusTools = process.env.ENABLE_MANUS_TOOLS === "1";

const plugins = [
  react({
    babel: {
      configFile: false,
      babelrc: false,
    },
  }),
  tailwindcss(),
  vitePluginSafariColorMixFallback(),
  ...(enableManusTools
    ? [jsxLocPlugin(), vitePluginManusRuntime(), vitePluginManusDebugCollector()]
    : []),
];

export default defineConfig({
  plugins,
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, "client"),
  publicDir: path.resolve(import.meta.dirname, "client", "public"),
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "wouter",
      "lucide-react",
      "@tanstack/react-query",
      "@trpc/client",
      "@trpc/react-query",
      "superjson",
      "sonner",
    ],
  },
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (
              id.includes("/react/") ||
              id.includes("/react-dom/") ||
              id.includes("/scheduler/") ||
              id.includes("/wouter/")
            ) {
              return "react-vendor";
            }
            if (
              id.includes("@trpc/") ||
              id.includes("@tanstack/react-query") ||
              id.includes("/superjson/")
            ) {
              return "trpc-vendor";
            }
            if (id.includes("@radix-ui/")) {
              return "radix-vendor";
            }
            if (id.includes("lucide-react")) {
              return "icons-vendor";
            }
          }
        },
      },
    },
  },
  server: {
    host: true,
    allowedHosts: [
      ".manuspre.computer",
      ".manus.computer",
      ".manus-asia.computer",
      ".manuscomputer.ai",
      ".manusvm.computer",
      "localhost",
      "127.0.0.1",
    ],
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
