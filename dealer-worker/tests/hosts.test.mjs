import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.ts";

function intercept(t) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    calls.push(new Request(input, init));
    return new Response("ok");
  });
  return calls;
}

test("forward the exact dealer hostname and filters to the public website", async t => {
  const calls = intercept(t);
  for (const host of ["www.cars.example", "cars.example", "support.cars.example", "bloomcars.autoflowdealer.com"]) {
    const url = "https://" + host + "/inventory?condition=used&make=Kia";
    const response = await worker.fetch(new Request(url, { headers: { Cookie: "sample=1" } }));
    assert.equal(response.status, 200);
    const sent = calls.pop();
    assert.equal(sent.url, "https://autoflowdealer.com/dealer-site/inventory?condition=used&make=Kia");
    assert.equal(sent.headers.get("x-forwarded-host"), host);
    assert.equal(sent.headers.get("x-dealer-subdomain"), host.endsWith(".autoflowdealer.com") ? "bloomcars" : null);
    assert.equal(sent.headers.has("cookie"), false);
  }
});

test("platform hosts and service addresses keep their existing paths", async t => {
  const calls = intercept(t);
  for (const label of ["", "www.", "app.", "sites.", "convex.", "convex-site.", "clerk.", "accounts.", "clkmail."]) {
    const url = "https://" + label + "autoflowdealer.com/status";
    await worker.fetch(new Request(url));
    assert.equal(calls.pop().url, url);
  }
});

test("public API and asset routing on external www hosts matches platform dealer pages", async t => {
  const calls = intercept(t);
  const origin = "https://www.cars.example";
  for (const path of ["/api/build-id", "/_next/static/chunk.js"]) {
    await worker.fetch(new Request(origin + path));
    assert.equal(calls.pop().url, "https://autoflowdealer.com" + path);
  }
  const response = await worker.fetch(new Request(origin + "/api/not-a-site-page"));
  assert.equal(response.status, 404);
  assert.equal(calls.length, 0);
});
