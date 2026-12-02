const assert = require("node:assert/strict");
const test = require("node:test");
const worker = require("../TestMode/whatsapp-gateway/worker.mjs").default;

const appSecret = "test-meta-app-secret";
const env = {
  TEST_WHATSAPP_META_APP_SECRET: appSecret,
  TEST_WHATSAPP_VERIFY_TOKEN: "test-verify-token",
  TEST_WHATSAPP_GAS_FORWARD_TOKEN: "test-gateway-secret",
  TEST_WHATSAPP_GAS_WEBHOOK_URL:
    "https://script.google.com/macros/s/test-deployment/exec",
};
const payload = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ id: "test-account", changes: [] }],
});

async function signBody(body, secret = appSecret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)),
  );
  return `sha256=${Array.from(signature, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")}`;
}

test("Meta webhook verification returns the challenge only for the configured token", async () => {
  const valid = await worker.fetch(
    new Request(
      "https://test.example/?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=12345",
    ),
    env,
  );
  assert.equal(valid.status, 200);
  assert.equal(await valid.text(), "12345");

  const invalid = await worker.fetch(
    new Request(
      "https://test.example/?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345",
    ),
    env,
  );
  assert.equal(invalid.status, 403);
});

test("only a valid Meta HMAC event is forwarded with the separate gateway token", async () => {
  const signature = await signBody(payload);
  const originalFetch = global.fetch;
  let forwarded;
  global.fetch = async (url, options) => {
    forwarded = { url: String(url), options };
    return new Response(JSON.stringify({ success: true, saved: 1 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const response = await worker.fetch(
      new Request("https://test.example/", {
        method: "POST",
        headers: { "x-hub-signature-256": signature },
        body: payload,
      }),
      env,
    );
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "EVENT_RECEIVED");
    const forwardedUrl = new URL(forwarded.url);
    assert.equal(forwardedUrl.search, "");
    const forwardedBody = JSON.parse(forwarded.options.body);
    assert.equal(forwardedBody.gateway_token, "test-gateway-secret");
    assert.deepEqual(forwardedBody.payload, JSON.parse(payload));
    assert.equal(
      forwardedBody.payload.object,
      "whatsapp_business_account",
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("GAS redirects are revalidated before the forwarding envelope can be sent elsewhere", async () => {
  const signature = await signBody(payload);
  const originalFetch = global.fetch;
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url: String(url), options });
    if (requests.length === 1) {
      return new Response(null, {
        status: 302,
        headers: { location: "https://attacker.example/collect" },
      });
    }
    return new Response('{"success":true}', { status: 200 });
  };
  try {
    const unsafe = await worker.fetch(
      new Request("https://test.example/", {
        method: "POST",
        headers: { "x-hub-signature-256": signature },
        body: payload,
      }),
      env,
    );
    assert.equal(unsafe.status, 502);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].options.redirect, "manual");
  } finally {
    global.fetch = originalFetch;
  }

  const allowedRequests = [];
  global.fetch = async (url, options) => {
    allowedRequests.push({ url: String(url), options });
    if (allowedRequests.length === 1) {
      return new Response(null, {
        status: 302,
        headers: {
          location:
            "https://script.googleusercontent.com/macros/echo?test=response",
        },
      });
    }
    return new Response('{"success":true}', { status: 200 });
  };
  try {
    const allowed = await worker.fetch(
      new Request("https://test.example/", {
        method: "POST",
        headers: { "x-hub-signature-256": signature },
        body: payload,
      }),
      env,
    );
    assert.equal(allowed.status, 200);
    assert.equal(allowedRequests.length, 2);
    assert.equal(
      new URL(allowedRequests[1].url).hostname,
      "script.googleusercontent.com",
    );
    assert.equal(allowedRequests[1].options.method, "GET");
    assert.equal(allowedRequests[1].options.body, undefined);
  } finally {
    global.fetch = originalFetch;
  }
});

test("method-preserving GAS redirects fail closed", async () => {
  const signature = await signBody(payload);
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response(null, {
      status: 307,
      headers: {
        location:
          "https://script.googleusercontent.com/macros/echo?test=response",
      },
    });
  };
  try {
    const response = await worker.fetch(
      new Request("https://test.example/", {
        method: "POST",
        headers: { "x-hub-signature-256": signature },
        body: payload,
      }),
      env,
    );
    assert.equal(response.status, 502);
    assert.equal(calls, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test("invalid signatures and non-Google Apps Script destinations are not forwarded", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return new Response('{"success":true}', { status: 200 });
  };
  try {
    const invalidSignature = await worker.fetch(
      new Request("https://test.example/", {
        method: "POST",
        headers: { "x-hub-signature-256": `sha256=${"0".repeat(64)}` },
        body: payload,
      }),
      env,
    );
    assert.equal(invalidSignature.status, 401);

    const validSignature = await signBody(payload);
    const invalidDestination = await worker.fetch(
      new Request("https://test.example/", {
        method: "POST",
        headers: { "x-hub-signature-256": validSignature },
        body: payload,
      }),
      {
        ...env,
        TEST_WHATSAPP_GAS_WEBHOOK_URL: "https://attacker.example/collect",
      },
    );
    assert.equal(invalidDestination.status, 503);
    assert.equal(calls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("invalid payloads, oversized events, and failed GAS acknowledgements are rejected", async () => {
  const invalidPayload = await worker.fetch(
    new Request("https://test.example/", {
      method: "POST",
      headers: { "x-hub-signature-256": await signBody("{}") },
      body: "{}",
    }),
    env,
  );
  assert.equal(invalidPayload.status, 400);

  const oversized = await worker.fetch(
    new Request("https://test.example/", {
      method: "POST",
      headers: {
        "x-hub-signature-256": await signBody(payload),
        "content-length": "1000001",
      },
      body: payload,
    }),
    env,
  );
  assert.equal(oversized.status, 413);

  const originalFetch = global.fetch;
  global.fetch = async () =>
    new Response('{"success":false}', {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  try {
    const response = await worker.fetch(
      new Request("https://test.example/", {
        method: "POST",
        headers: { "x-hub-signature-256": await signBody(payload) },
        body: payload,
      }),
      env,
    );
    assert.equal(response.status, 502);
  } finally {
    global.fetch = originalFetch;
  }
});
