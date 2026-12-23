// Loaded into the Next server during the e2e test (NODE_OPTIONS=--require).
// Sends all outgoing Google/OpenAI traffic to the local fake server, so tests never touch real data.
const http = require("http");
const https = require("https");

const port = Number(process.env.FAKE_PORT);
if (port) {
  const rewrite = (o) => ({
    method: o.method, headers: { ...o.headers, "x-real-host": o.hostname || o.host }, path: o.path,
    hostname: "127.0.0.1", host: "127.0.0.1", port, protocol: "http:",
  });
  https.request = (o, cb) => http.request(rewrite(o instanceof URL ? { hostname: o.hostname, path: o.pathname + o.search } : o), cb);

  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if (["127.0.0.1", "localhost"].includes(url.hostname)) return realFetch(input, init);
    const headers = new Headers(init.headers);
    headers.set("x-real-host", url.hostname);
    return realFetch(`http://127.0.0.1:${port}${url.pathname}${url.search}`, { method: init.method, body: init.body, headers });
  };
}
