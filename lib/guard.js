// The request guard. Only this Mac (and a phone over Tailscale) may talk to Jarvis.
// Checking Host stops DNS rebinding (a web page pointing its own domain at 127.0.0.1);
// checking Origin stops other sites from sending requests from the user's browser. Requests
// with no Origin (the helper app, curl, Shortcuts) can only come from this machine or
// the tailnet.
export function makeGuard({ port, tailnetHost }) {
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, tailnetHost]);
  const origins = new Set([`http://localhost:${port}`, `http://127.0.0.1:${port}`, `http://[::1]:${port}`, `https://${tailnetHost}`]);
  return (req) => {
    if (!hosts.has(req.headers.host)) return false;
    const origin = req.headers.origin;
    return !origin || origins.has(origin);
  };
}
