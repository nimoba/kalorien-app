import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { createSession, isValidSession } from "../lib/session";
import { baseSheets, startApp } from "./helpers/app";

let app: Awaited<ReturnType<typeof startApp>>;
before(async () => { app = await startApp(baseSheets()); });
after(() => app.stop());

const apiDir = path.resolve(__dirname, "../pages/api");
const routes = (fs.readdirSync(apiDir, { recursive: true }) as string[])
  .filter((f) => f.endsWith(".ts"))
  .map((f) => "/api/" + f.replace(/\.ts$/, "").replace(/\\/g, "/").replace(/\[\w+\]/g, "1"));

test("Sitzungen: gültig, abgelaufen, gefälscht, falsches Passwort", async () => {
  const t = await createSession("a");
  assert.equal(await isValidSession(t, "a"), true);
  assert.equal(await isValidSession(t, "b"), false);
  assert.equal(await isValidSession(t, undefined), false);
  assert.equal(await isValidSession(t, "a", Date.now() + 31 * 86_400_000), false);
  assert.equal(await isValidSession(t.replace(/^\d/, "9"), "a"), false);
  assert.equal(await isValidSession("authenticated", "a"), false);
});

test("jede Route außer Login und Widget verlangt den Login", async () => {
  const closed = routes.filter((r) => r !== "/api/auth" && !r.startsWith("/api/widget/"));
  assert.ok(closed.length > 35);
  for (const r of closed) {
    for (const method of ["GET", "POST", "PUT", "DELETE"]) {
      const res = await fetch(app.url + r, { method, headers: { cookie: "app_access_token=authenticated; app_logged_in=1; app_session=1.2" } });
      assert.equal(res.status, 401, `${method} ${r}`);
    }
  }
  // Tricks around the /api/widget/ exception
  for (const p of ["/api/widget/../settings", "/api/widget/%2e%2e/settings", "/api/widget/..%2fsettings", "//api/settings", "/api//settings", "/api/settings/"]) {
    const res = await fetch(app.url + p);
    assert.ok(!(await res.text()).includes("2200"), p);
  }
});

test("Login: falsches Passwort abgelehnt, richtiges öffnet die Routen, nichts landet im Log", async () => {
  const bad = await fetch(`${app.url}/api/auth`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: "fallback123" }) });
  assert.equal(bad.status, 401);
  const cookie = await app.login();
  assert.equal((await fetch(`${app.url}/api/dashboard`, { headers: { cookie } })).status, 200);
  assert.equal((await fetch(`${app.url}/api/favoriten`, { headers: { cookie } })).status, 200);
  assert.ok(!app.log().includes("test-passwort") && !app.log().includes("fallback123"));
});
