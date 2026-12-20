// Next.js can normalize a loopback IP to localhost in request.url.
// Compare the browser's full origin with the host it actually requested.
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true; // Non-browser API clients may omit Origin.
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  return origin === url.protocol + "//" + host.toLowerCase();
}
