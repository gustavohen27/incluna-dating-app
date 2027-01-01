import test from "node:test";
import assert from "node:assert/strict";
import { readBoundedResponseJson } from "./bounded-response-json.ts";

test("parses valid JSON within the response limit", async () => {
  const response = new Response(JSON.stringify({ results: [1, 2] }), {
    headers: { "content-type": "application/json" },
  });
  const result = await readBoundedResponseJson(response, 128);
  assert.deepEqual(result, { ok: true, value: { results: [1, 2] } });
});

test("rejects an oversized declared Content-Length", async () => {
  const response = new Response("{}", {
    headers: { "content-length": "129" },
  });
  assert.deepEqual(await readBoundedResponseJson(response, 128), {
    ok: false,
    reason: "too_large",
  });
});

test("rejects a streamed body that exceeds the limit", async () => {
  const response = new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(80));
      controller.enqueue(new Uint8Array(80));
      controller.close();
    },
  }));
  assert.deepEqual(await readBoundedResponseJson(response, 128), {
    ok: false,
    reason: "too_large",
  });
});

test("rejects malformed JSON", async () => {
  const response = new Response("{bad");
  assert.deepEqual(await readBoundedResponseJson(response, 128), {
    ok: false,
    reason: "invalid",
  });
});

test("rejects invalid UTF-8", async () => {
  const response = new Response(new Uint8Array([0xc3, 0x28]));
  assert.deepEqual(await readBoundedResponseJson(response, 128), {
    ok: false,
    reason: "invalid",
  });
});

test("rejects an absent response body", async () => {
  const response = new Response(null);
  assert.deepEqual(await readBoundedResponseJson(response, 128), {
    ok: false,
    reason: "invalid",
  });
});
