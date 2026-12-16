// Replace global fetch for one test: routes maps a URL substring to a JSON body
// (or a { status, body, headers } object). Returns a restore function.
export function stubFetch(routes) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    const href = String(url);
    calls.push(href);
    const key = Object.keys(routes).find((k) => href.includes(k));
    if (!key) throw new Error(`unexpected fetch: ${href}`);
    const r = routes[key];
    const spec = r && typeof r === "object" && "status" in r ? r : { status: 200, body: r };
    const body = typeof spec.body === "string" ? spec.body : JSON.stringify(spec.body);
    return new Response(body, { status: spec.status, headers: spec.headers ?? { "content-type": "application/json" } });
  };
  return Object.assign(() => (globalThis.fetch = real), { calls });
}
