import { createApiApp, attachErrorHandler } from "./app";

if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "production";
}

const app = createApiApp({ serveLocalUploads: false });
attachErrorHandler(app);

export default app;
