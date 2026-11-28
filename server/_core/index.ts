import "dotenv/config";
import { createServer } from "http";
import net from "net";
import { createApiApp, attachErrorHandler } from "./app";
import { serveStatic, setupVite } from "./vite";

process.on("unhandledRejection", (reason) => {
  console.error("[Server] Unhandled promise rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[Server] Uncaught exception:", err);
});

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, "0.0.0.0", () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = createApiApp({ serveLocalUploads: true });
  const server = createServer(app);

  // Harden Node.js HTTP server against Slowloris, slow-read, header flood & keep-alive exhaustion DoS
  server.headersTimeout = 15_000;
  server.requestTimeout = 35_000;
  server.keepAliveTimeout = 10_000;
  server.maxHeadersCount = 60;
  server.maxRequestsPerSocket = 200;

  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // Final Express error handler (never leaks stack traces in production)
  attachErrorHandler(app);

  const preferredPort = parseInt(process.env.PORT || "3000", 10);
  const port = process.env.NODE_ENV === "production"
    ? preferredPort
    : await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${port}/ (LAN enabled on 0.0.0.0:${port})`);
  });

  // Graceful shutdown so rolling deploys / restarts drain active requests without dropping orders
  const shutdown = (signal: string) => {
    console.log(`[Server] Received ${signal}, draining connections cleanly...`);
    server.close(() => {
      process.exit(0);
    });
    const forceTimer = setTimeout(() => process.exit(1), 10_000);
    forceTimer.unref();
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

startServer().catch(console.error);
