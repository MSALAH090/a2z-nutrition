const DEFAULT_ADMIN_ROUTE_PATH = "/sole-hq-panel";

function normalizeAdminPath(raw?: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return DEFAULT_ADMIN_ROUTE_PATH;
  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  const withoutTrailingSlashes = withLeadingSlash.replace(/\/+$/, "");
  return withoutTrailingSlashes || DEFAULT_ADMIN_ROUTE_PATH;
}

/**
 * Private admin dashboard route path.
 * Can be customized at build time via VITE_ADMIN_PATH (e.g. /my-secret-portal).
 * The default public /admin path intentionally returns 404 NotFound.
 */
export const ADMIN_ROUTE_PATH = normalizeAdminPath(
  import.meta.env.VITE_ADMIN_PATH as string | undefined
);

export function isAdminPathname(pathname: string): boolean {
  return (
    pathname === ADMIN_ROUTE_PATH ||
    pathname.startsWith(`${ADMIN_ROUTE_PATH}/`)
  );
}
