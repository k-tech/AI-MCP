import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { ApiClient } from "../src/http.js";

const config = { apiBase: "https://example.test", key: "key", secret: "secret" };

test("YouAppi report reads get a longer timeout without changing other reads or writes", async () => {
  const timeouts: number[] = [];
  const timeout = mock.method(AbortSignal, "timeout", (ms: number) => {
    timeouts.push(ms);
    return new AbortController().signal;
  });
  try {
    const api = new ApiClient(config, async () => Response.json([]));
    await api.get("/ai/api/youappi_reports");
    await api.get("/ai/api/youappi_reports/geo");
    await api.get("/ai/api/clients");
    await api.post("/ai/api/youappi_reports", {});
    assert.deepEqual(timeouts, [90_000, 90_000, 30_000, 30_000]);
  } finally {
    timeout.mock.restore();
  }
});

test("YouAppi timeouts and rate limits are reported without automatic repeat requests", async () => {
  let calls = 0;
  const timedOut = new ApiClient(config, async () => {
    calls++;
    throw new DOMException("timed out", "TimeoutError");
  });
  await assert.rejects(timedOut.get("/ai/api/youappi_reports"), /90 秒后超时/);
  assert.equal(calls, 1);

  const bodyTimeout = new ApiClient(
    config,
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new DOMException("timed out", "TimeoutError"));
          },
        }),
      ),
  );
  await assert.rejects(bodyTimeout.get("/ai/api/youappi_reports"), /90 秒后超时/);

  calls = 0;
  const limited = new ApiClient(config, async () => {
    calls++;
    return Response.json({ error: "provider rate limit reached" }, { status: 429, headers: { "Retry-After": "45" } });
  });
  await assert.rejects(limited.get("/ai/api/youappi_reports"), /上游限流.*Retry-After：45/);
  assert.equal(calls, 1);
  const limitedWithoutHeader = new ApiClient(config, async () =>
    Response.json({ error: "provider rate limit reached" }, { status: 429 }),
  );
  await assert.rejects(limitedWithoutHeader.get("/ai/api/youappi_reports"), /请稍后再试/);
});
