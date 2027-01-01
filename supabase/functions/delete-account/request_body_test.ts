import { readBoundedJson } from "./request_body.ts";

Deno.test("reads valid JSON within the configured byte limit", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ confirmation: "delete" }),
  });
  const result = await readBoundedJson(request, 128);
  if (!result.ok) throw new Error("expected valid JSON");
  if ((result.value as { confirmation?: string }).confirmation !== "delete") {
    throw new Error("parsed confirmation did not match");
  }
});

Deno.test("rejects a declared body larger than the limit before reading", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    headers: { "content-length": "129" },
    body: "{}",
  });
  const result = await readBoundedJson(request, 128);
  if (result.ok || result.status !== 413) throw new Error("expected 413");
});

Deno.test("rejects a body larger than the limit when Content-Length is absent", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(80));
        controller.enqueue(new Uint8Array(80));
        controller.close();
      },
    }),
  });
  const result = await readBoundedJson(request, 128);
  if (result.ok || result.status !== 413) throw new Error("expected 413");
});

Deno.test("rejects malformed Content-Length", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    headers: { "content-length": "12x" },
    body: "{}",
  });
  const result = await readBoundedJson(request, 128);
  if (result.ok || result.status !== 400) throw new Error("expected 400");
});

Deno.test("rejects malformed JSON", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    body: "{invalid",
  });
  const result = await readBoundedJson(request, 128);
  if (result.ok || result.status !== 400) throw new Error("expected 400");
});

Deno.test("rejects invalid UTF-8", async () => {
  const request = new Request("https://example.test", {
    method: "POST",
    body: new Uint8Array([0xc3, 0x28]),
  });
  const result = await readBoundedJson(request, 128);
  if (result.ok || result.status !== 400) throw new Error("expected 400");
});

Deno.test("rejects an absent request body", async () => {
  const request = new Request("https://example.test", { method: "POST" });
  const result = await readBoundedJson(request, 128);
  if (result.ok || result.status !== 400) throw new Error("expected 400");
});
