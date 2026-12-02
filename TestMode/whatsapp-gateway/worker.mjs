const textResponse = (body, status) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

function constantTimeEqual(left, right) {
  const leftBytes = new TextEncoder().encode(String(left));
  const rightBytes = new TextEncoder().encode(String(right));
  if (leftBytes.length !== rightBytes.length) return false;
  let mismatch = 0;
  for (let index = 0; index < leftBytes.length; index += 1) {
    mismatch |= leftBytes[index] ^ rightBytes[index];
  }
  return mismatch === 0;
}

function decodeHex(value) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function hasValidSignature(request, body, appSecret) {
  const header = request.headers.get("x-hub-signature-256") || "";
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header);
  if (!match) return false;
  const signature = decodeHex(match[1]);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, signature, body);
}

function getGasForwardUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "script.google.com" ||
    !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname)
  ) {
    return null;
  }
  return url;
}

function getGasContentServiceUrl(location, sourceUrl) {
  let url;
  try {
    url = new URL(location, sourceUrl);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "script.googleusercontent.com" ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/macros/echo"
  ) {
    return null;
  }
  return url;
}

async function verifyMetaChallenge(request, verifyToken) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const suppliedToken = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (
    mode !== "subscribe" ||
    !challenge ||
    !constantTimeEqual(suppliedToken || "", verifyToken)
  ) {
    return textResponse("Forbidden", 403);
  }
  return textResponse(challenge, 200);
}

async function forwardVerifiedEvent(request, env) {
  if (
    !env.TEST_WHATSAPP_META_APP_SECRET ||
    !env.TEST_WHATSAPP_VERIFY_TOKEN ||
    !env.TEST_WHATSAPP_GAS_FORWARD_TOKEN ||
    !env.TEST_WHATSAPP_GAS_WEBHOOK_URL
  ) {
    return textResponse("Gateway is not configured.", 503);
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 1_000_000) {
    return textResponse("Payload too large.", 413);
  }

  const body = await request.arrayBuffer();
  if (body.byteLength > 1_000_000) {
    return textResponse("Payload too large.", 413);
  }
  let signatureValid = false;
  try {
    signatureValid = await hasValidSignature(
      request,
      body,
      env.TEST_WHATSAPP_META_APP_SECRET,
    );
  } catch {
    return textResponse("Could not validate webhook signature.", 500);
  }
  if (!signatureValid) return textResponse("Invalid signature.", 401);

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return textResponse("Invalid JSON.", 400);
  }
  if (
    !payload ||
    payload.object !== "whatsapp_business_account" ||
    !Array.isArray(payload.entry)
  ) {
    return textResponse("Invalid webhook payload.", 400);
  }

  const gasUrl = getGasForwardUrl(env.TEST_WHATSAPP_GAS_WEBHOOK_URL);
  if (!gasUrl) return textResponse("Invalid Test Mode GAS URL.", 503);

  let gasResponse;
  try {
    gasResponse = await fetch(gasUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        gateway_token: env.TEST_WHATSAPP_GAS_FORWARD_TOKEN,
        payload,
      }),
      redirect: "manual",
    });
  } catch {
    return textResponse("Test Mode webhook forwarding failed.", 502);
  }
  if (gasResponse.status >= 300 && gasResponse.status < 400) {
    const contentUrl = getGasContentServiceUrl(
      gasResponse.headers.get("location") || "",
      gasUrl,
    );
    if (
      !contentUrl ||
      ![301, 302, 303].includes(gasResponse.status)
    ) {
      return textResponse("Test Mode webhook returned an unsafe redirect.", 502);
    }
    try {
      gasResponse = await fetch(contentUrl, {
        method: "GET",
        redirect: "manual",
      });
    } catch {
      return textResponse("Test Mode webhook response could not be read.", 502);
    }
    if (gasResponse.status >= 300 && gasResponse.status < 400) {
      return textResponse("Test Mode webhook returned an unexpected redirect.", 502);
    }
  }
  if (!gasResponse.ok) {
    return textResponse("Test Mode webhook forwarding failed.", 502);
  }
  let result;
  try {
    result = await gasResponse.json();
  } catch {
    return textResponse("Test Mode returned an invalid response.", 502);
  }
  if (!result || result.success !== true) {
    return textResponse("Test Mode did not accept the webhook.", 502);
  }
  return textResponse("EVENT_RECEIVED", 200);
}

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      if (!env.TEST_WHATSAPP_VERIFY_TOKEN) {
        return textResponse("Gateway is not configured.", 503);
      }
      return verifyMetaChallenge(request, env.TEST_WHATSAPP_VERIFY_TOKEN);
    }
    if (request.method !== "POST") {
      return textResponse("Method not allowed.", 405);
    }
    return forwardVerifiedEvent(request, env);
  },
};
