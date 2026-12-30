import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = { MUSE_API_KEY: "test-key", WIX_CLIENT_ID: "test-client", WIX_COLLECTION_ID: "dashboard_entries", WIX_SITE_ORIGIN: "https://gt.example" };

function request(path, { method = "POST", body = {}, headers = {} } = {}) {
  return new Request(`https://gt-muse.example${path}`, {
    method,
    headers: { "content-type": "application/json", authorization: "Bearer test-key", ...headers },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body),
  });
}

test("health is public and identifies the MCP service", async () => {
  const response = await worker.fetch(request("/health", { method: "GET", headers: { authorization: "" } }), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).ok, true);
});

test("MCP rejects a missing or incorrect bearer key", async () => {
  const response = await worker.fetch(request("/mcp", { headers: { authorization: "Bearer wrong" }, body: { jsonrpc: "2.0", id: 1, method: "ping" } }), env);
  assert.equal(response.status, 401);
});

test("initialize negotiates the supported MCP protocol", async () => {
  const response = await worker.fetch(request("/mcp", { body: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } } }), env);
  const body = await response.json();
  assert.equal(body.result.protocolVersion, "2025-11-25");
  assert.equal(body.result.serverInfo.name, "gt-personal-dashboard");
});

test("tools list exposes only read tools plus the explicit disconnect tool", async () => {
  const response = await worker.fetch(request("/mcp", { body: { jsonrpc: "2.0", id: 2, method: "tools/list" } }), env);
  const body = await response.json();
  const names = body.result.tools.map((tool) => tool.name);
  assert.ok(names.includes("get_tasks"));
  assert.ok(names.includes("get_financial_summary"));
  assert.ok(names.includes("get_emotion_entries"));
  assert.ok(names.includes("disconnect_gt_connection"));
  assert.equal(names.some((name) => /create|update|delete|write|complete_task/i.test(name)), false);
});

test("query strings are rejected for the MCP endpoint", async () => {
  const response = await worker.fetch(request("/mcp?token=not-allowed"), env);
  assert.equal(response.status, 400);
});

test("pairing validates and stores the rotated Wix member session encrypted", async () => {
  const values = new Map();
  const kv = {
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url) === "https://www.wixapis.com/oauth2/token") {
      return Response.json({ access_token: "fresh-access-token", refresh_token: "rotated-refresh-token", expires_in: 3600 });
    }
    if (String(url) === "https://www.wixapis.com/wix-data/v2/items/query") {
      assert.equal(options.headers.Authorization, "fresh-access-token");
      return Response.json({ dataItems: [], pagingMetadata: { hasNext: false } });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  try {
    const pairEnv = {
      ...env,
      PAIRING_CODE: "pair-code-test",
      TOKEN_ENCRYPTION_KEY: "ab".repeat(32),
      GT_TOKENS: kv,
    };
    const response = await worker.fetch(request("/pair", {
      headers: {
        origin: "https://gt.example",
        "x-gt-pair-code": "pair-code-test",
      },
      body: { refreshToken: "original-refresh-token-long-enough" },
    }), pairEnv);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://gt.example");
    assert.equal(body.session.refreshToken, "rotated-refresh-token");
    assert.ok(values.has("gt-member-v1"));
    assert.equal(values.get("gt-member-v1").includes("rotated-refresh-token"), false);
    assert.equal(values.get("gt-pairing-used"), "yes");

    const replay = await worker.fetch(request("/pair", {
      headers: {
        origin: "https://gt.example",
        "x-gt-pair-code": "pair-code-test",
      },
      body: { refreshToken: "original-refresh-token-long-enough" },
    }), pairEnv);
    assert.equal(replay.status, 409);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
