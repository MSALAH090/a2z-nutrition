import http from "node:http";
import type { AddressInfo } from "node:net";
import { createApiApp, attachErrorHandler } from "../../server/_core/app";

if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "production";
}

type NetlifyContext = {
  ip?: string;
};

let serverPromise: Promise<number> | null = null;

function ensureLoopbackServer(): Promise<number> {
  if (serverPromise) return serverPromise;

  serverPromise = new Promise<number>((resolve, reject) => {
    const app = createApiApp({ serveLocalUploads: false });
    attachErrorHandler(app);

    const server = http.createServer(app);
    server.unref();
    server.on("error", (err) => {
      serverPromise = null;
      reject(err);
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo | null;
      if (!address) {
        serverPromise = null;
        reject(new Error("Failed to bind loopback server"));
        return;
      }
      resolve(address.port);
    });
  });

  return serverPromise;
}

export default async function handler(request: Request, context?: NetlifyContext): Promise<Response> {
  const port = await ensureLoopbackServer();
  const url = new URL(request.url);
  const pathWithQuery = `${url.pathname}${url.search}`;

  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    // Skip hop-by-hop headers that conflict with loopback forwarding
    if (lower === "connection" || lower === "transfer-encoding" || lower === "content-length") {
      return;
    }
    headers[lower] = value;
  });

  // Preserve original public host, protocol, and client IP for security/CSRF/cookies/sitemap
  headers.host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  headers["x-forwarded-proto"] =
    request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "") || "https";

  const clientIp =
    context?.ip ||
    request.headers.get("x-nf-client-connection-ip") ||
    request.headers.get("x-forwarded-for");
  if (clientIp) {
    headers["x-forwarded-for"] = clientIp;
  }

  let bodyBuffer: Buffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const ab = await request.arrayBuffer();
    if (ab.byteLength > 0) {
      bodyBuffer = Buffer.from(ab);
      headers["content-length"] = String(bodyBuffer.byteLength);
    }
  }

  return new Promise<Response>((resolve, reject) => {
    const proxyReq = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: pathWithQuery,
        method: request.method,
        headers,
      },
      (proxyRes) => {
        const chunks: Buffer[] = [];
        proxyRes.on("data", (chunk: Buffer | string) => {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        });
        proxyRes.on("end", () => {
          const responseHeaders = new Headers();
          for (const [key, val] of Object.entries(proxyRes.headers)) {
            if (val === undefined) continue;
            const lower = key.toLowerCase();
            if (lower === "transfer-encoding" || lower === "connection") continue;
            if (Array.isArray(val)) {
              for (const item of val) {
                responseHeaders.append(key, item);
              }
            } else {
              responseHeaders.set(key, val);
            }
          }

          const status = proxyRes.statusCode || 200;
          const body =
            status === 204 || status === 304 || request.method === "HEAD"
              ? null
              : Buffer.concat(chunks);

          resolve(new Response(body, { status, headers: responseHeaders }));
        });
      }
    );

    proxyReq.on("error", reject);
    if (bodyBuffer) {
      proxyReq.write(bodyBuffer);
    }
    proxyReq.end();
  });
}

export const config = {
  path: ["/api/*", "/manus-storage/*", "/uploads/*", "/sitemap.xml", "/healthz"],
};
