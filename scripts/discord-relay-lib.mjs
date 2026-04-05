import fs from "node:fs/promises";
import path from "node:path";

export const RELAY_ENDPOINT_PATH = "/discord-relay";

function normalizePathname(pathname) {
  const trimmed = String(pathname || "").replace(/\/+$/, "");
  return trimmed || "/";
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function buildResponse(statusCode, payload) {
  return {
    statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8"
    },
    body: JSON.stringify(payload)
  };
}

export function parseRelayPayload(rawBody, {
  receivedAt = new Date().toISOString(),
  remoteAddress = null
} = {}) {
  let parsedBody;

  try {
    parsedBody = JSON.parse(rawBody || "{}");
  } catch (_) {
    return {
      ok: false,
      response: buildResponse(400, {
        ok: false,
        error: "Relay request body must be valid JSON."
      })
    };
  }

  if (!isPlainObject(parsedBody)) {
    return {
      ok: false,
      response: buildResponse(422, {
        ok: false,
        error: "Relay request body must be a JSON object."
      })
    };
  }

  if (typeof parsedBody.username === "string" && typeof parsedBody.content === "string") {
    return {
      ok: true,
      event: {
        kind: "raw-discord-payload",
        receivedAt,
        remoteAddress,
        username: parsedBody.username,
        content: parsedBody.content
      },
      discordPayload: {
        username: parsedBody.username,
        content: parsedBody.content
      }
    };
  }

  const discordPayload = parsedBody.discordPayload;
  if (
    parsedBody.relayVersion === 1
    && isPlainObject(discordPayload)
    && typeof discordPayload.username === "string"
    && typeof discordPayload.content === "string"
  ) {
    return {
      ok: true,
      event: {
        kind: "extension-violation",
        receivedAt,
        remoteAddress,
        source: typeof parsedBody.source === "string" ? parsedBody.source : "unknown",
        violationType: typeof parsedBody.violationType === "string" ? parsedBody.violationType : "unknown",
        url: typeof parsedBody.url === "string" ? parsedBody.url : "",
        title: typeof parsedBody.title === "string" ? parsedBody.title : "",
        occurredAt: typeof parsedBody.occurredAt === "string" ? parsedBody.occurredAt : "",
        details: isPlainObject(parsedBody.details) ? parsedBody.details : null,
        discordPayload
      },
      discordPayload
    };
  }

  return {
    ok: false,
    response: buildResponse(422, {
      ok: false,
      error: "Relay request body must be a Discord payload or relay envelope."
    })
  };
}

export async function appendRelayEvent(logPath, event) {
  await fs.mkdir(path.dirname(logPath), { recursive: true });
  await fs.appendFile(logPath, `${JSON.stringify(event)}\n`, "utf8");
}

export async function forwardDiscordPayload({
  discordWebhookURL = "",
  discordPayload = null,
  fetchImpl = globalThis.fetch
} = {}) {
  if (!discordWebhookURL || !discordPayload) {
    return {
      forwarded: false,
      statusCode: null,
      error: null
    };
  }

  const response = await fetchImpl(discordWebhookURL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(discordPayload)
  });
  const errorText = await response.text().catch(() => "");

  return {
    forwarded: response.ok,
    statusCode: response.status,
    error: response.ok ? null : `Discord returned HTTP ${response.status}`,
    errorText
  };
}

export async function handleRelayRequest({
  method = "GET",
  pathname = "/",
  rawBody = "",
  logPath,
  discordWebhookURL = "",
  fetchImpl = globalThis.fetch,
  remoteAddress = null,
  receivedAt = new Date().toISOString()
} = {}) {
  if (normalizePathname(pathname) !== RELAY_ENDPOINT_PATH) {
    return buildResponse(404, {
      ok: false,
      error: "Relay endpoint not found."
    });
  }

  if (String(method).toUpperCase() !== "POST") {
    return buildResponse(405, {
      ok: false,
      error: "Relay endpoint only accepts POST."
    });
  }

  const parsed = parseRelayPayload(rawBody, {
    receivedAt,
    remoteAddress
  });
  if (!parsed.ok) {
    return parsed.response;
  }

  await appendRelayEvent(logPath, parsed.event);

  let forwardResult = {
    forwarded: false,
    statusCode: null,
    error: null
  };

  try {
    forwardResult = await forwardDiscordPayload({
      discordWebhookURL,
      discordPayload: parsed.discordPayload,
      fetchImpl
    });
  } catch (error) {
    return buildResponse(502, {
      ok: false,
      logged: true,
      forwarded: false,
      error: error?.message || String(error),
      logPath
    });
  }

  if (forwardResult.error) {
    return buildResponse(502, {
      ok: false,
      logged: true,
      forwarded: false,
      error: forwardResult.error,
      forwardStatusCode: forwardResult.statusCode,
      logPath
    });
  }

  return buildResponse(200, {
    ok: true,
    logged: true,
    forwarded: forwardResult.forwarded,
    forwardStatusCode: forwardResult.statusCode,
    logPath
  });
}
