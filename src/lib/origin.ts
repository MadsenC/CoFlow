import type { NextRequest } from "next/server";

/**
 * The origin the browser actually used. `request.nextUrl.origin` can report `localhost` when the
 * page was opened on `127.0.0.1` (or the internal host behind a proxy), which sets the session
 * cookie on the wrong host. Prefer the forwarded or Host header.
 */
export function requestOrigin(request: NextRequest): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return request.nextUrl.origin;
  const proto = request.headers.get("x-forwarded-proto") ?? request.nextUrl.protocol.replace(":", "");
  return `${proto}://${host}`;
}
