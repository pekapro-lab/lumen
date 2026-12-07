#!/usr/bin/env node
/**
 * Local checks for the private-hosting gate and daily cap.
 * Starts a mock xAI server (no real credit) and the built Nitro server.
 */
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { toJSON } from "seroval";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const PASSWORD = "test-lumen-gate";
function waitPort(port, { host = "127.0.0.1", timeoutMs = 20000 } = {}) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const sock = createConnection({ host, port }, () => {
        sock.end();
        resolve();
      });
      sock.on("error", () => {
        if (Date.now() - start > timeoutMs) reject(new Error(`timeout waiting for ${port}`));
        else setTimeout(tryOnce, 150);
      });
    };
    tryOnce();
  });
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function fetchText(url, opts = {}) {
  const res = await fetch(url, opts);
  const body = await res.text();
  return { res, body, status: res.status };
}

import { readdirSync, readFileSync } from "node:fs";

function serverFnId(name) {
  const dir = join(root, ".output/server/_ssr");
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".mjs")) continue;
    const text = readFileSync(join(dir, file), "utf8");
    const re = new RegExp(
      `var ${name}_createServerFn_handler = createServerRpc\\(\\{\\s*id: "([a-f0-9]+)"`,
    );
    const m = text.match(re);
    if (m) return m[1];
  }
  throw new Error(`server fn id not found: ${name}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const mockPort = await freePort();
  const appPort = await freePort();
  let mockHits = 0;
  const mock = createServer((req, res) => {
    mockHits += 1;
    res.setHeader("content-type", "application/json");
    if ((req.url ?? "").includes("/images/")) {
      res.end(
        JSON.stringify({
          data: [{ b64_json: Buffer.from("fake-jpeg").toString("base64") }],
        }),
      );
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "not mocked" }));
  });
  await new Promise((resolve) => mock.listen(mockPort, "127.0.0.1", resolve));

  const env = {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(appPort),
    NODE_ENV: "production",
    SITE_PASSWORD: PASSWORD,
    DAILY_GENERATION_LIMIT: "2",
    DAILY_VIDEO_LIMIT: "2",
    XAI_API_KEY: "test-not-real",
    XAI_API_BASE: `http://127.0.0.1:${mockPort}`,
    VITE_AUTH_ENABLED: "false",
  };
  const child = spawn("node", [".output/server/index.mjs"], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (d) => {
    output += d;
  });
  child.stderr.on("data", (d) => {
    output += d;
  });
  const stop = () =>
    new Promise((resolve) => {
      child.once("exit", resolve);
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 2000);
    });
  try {
    await waitPort(appPort);
    const base = `http://127.0.0.1:${appPort}`;
    const origin = base;
    const statusId = serverFnId("getAiStatus");
    const imageId = serverFnId("generateImage");

    const noCookie = await fetchText(`${base}/_serverFn/${statusId}`, {
      method: "POST",
      headers: { Origin: origin, "x-tsr-serverFn": "true" },
    });
    assert(
      noCookie.status === 401,
      `expected 401 without cookie, got ${noCookie.status} ${noCookie.body}`,
    );

    const login = await fetchText(`${base}/acceso`, {
      method: "POST",
      headers: {
        Origin: origin,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ password: PASSWORD, next: "/" }),
      redirect: "manual",
    });
    assert(login.status === 302, `login should 302, got ${login.status} ${login.body}`);
    const setCookie = login.res.headers.getSetCookie?.() ?? [login.res.headers.get("set-cookie")];
    const cookie = setCookie.filter(Boolean).join("; ");
    assert(/lumen_site=/.test(cookie), `missing lumen_site cookie: ${cookie}`);

    const withCookie = await fetchText(`${base}/_serverFn/${statusId}`, {
      method: "POST",
      headers: { Origin: origin, "x-tsr-serverFn": "true", cookie },
    });
    assert(
      withCookie.status === 200,
      `expected 200 with password, got ${withCookie.status} ${withCookie.body}`,
    );

    const payload = JSON.stringify(
      toJSON({
        data: {
          prompt: "una luna sobre el mar",
          aspectRatio: "1:1",
          quality: "fast",
          resolution: "1080",
          pass: null,
        },
      }),
    );
    const results = [];
    for (let i = 0; i < 3; i += 1) {
      const gen = await fetchText(`${base}/_serverFn/${imageId}`, {
        method: "POST",
        headers: {
          Origin: origin,
          "x-tsr-serverFn": "true",
          cookie,
          "content-type": "application/json",
        },
        body: payload,
      });
      results.push(gen);
    }
    assert(results[0].status === 200, `gen 1 status ${results[0].status} ${results[0].body}`);
    assert(results[1].status === 200, `gen 2 status ${results[1].status} ${results[1].body}`);
    assert(
      results[0].body.includes("dataUrl") || results[0].body.includes("ok"),
      `gen 1 unexpected body ${results[0].body}`,
    );
    assert(
      results[2].body.includes("límite diario") || results[2].body.includes("limite diario"),
      `third generation should be blocked, got ${results[2].status} ${results[2].body}`,
    );
    assert(mockHits === 2, `mock xAI should be called twice, was ${mockHits}`);
    console.log("verify-private-host: ok");
    console.log(`  no cookie -> ${noCookie.status}`);
    console.log(`  with password -> ${withCookie.status}`);
    console.log(`  generations: 200, 200, blocked (${results[2].status})`);
    console.log(`  mock xAI hits: ${mockHits}`);
  } catch (err) {
    console.error("verify-private-host failed:", err?.message || err);
    console.error(output.slice(-4000));
    process.exitCode = 1;
  } finally {
    await stop();
    await new Promise((resolve) => mock.close(resolve));
  }
}

await main();
