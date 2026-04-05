import http from "node:http";
import os from "node:os";
import { URL } from "node:url";
import { handleRelayRequest, RELAY_ENDPOINT_PATH } from "./discord-relay-lib.mjs";

const host = process.env.RELAY_HOST || "0.0.0.0";
const port = Number(process.env.RELAY_PORT || 8787);
const logPath = process.env.RELAY_LOG_PATH || "/tmp/phone-productivity/relay-events.ndjson";
const discordWebhookURL = (process.env.DISCORD_WEBHOOK_URL || "").trim();

function getLocalHints() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
    .map((entry) => `http://${entry.address}:${port}${RELAY_ENDPOINT_PATH}`);
}

const server = http.createServer(async (request, response) => {
  const chunks = [];
  request.on("data", (chunk) => {
    chunks.push(chunk);
  });

  request.on("error", (error) => {
    response.writeHead(500, {
      "content-type": "application/json; charset=utf-8"
    });
    response.end(JSON.stringify({
      ok: false,
      error: error.message
    }));
  });

  request.on("end", async () => {
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const parsedURL = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    const relayResponse = await handleRelayRequest({
      method: request.method || "GET",
      pathname: parsedURL.pathname,
      rawBody,
      logPath,
      discordWebhookURL,
      remoteAddress: request.socket.remoteAddress || null
    });

    response.writeHead(relayResponse.statusCode, relayResponse.headers);
    response.end(relayResponse.body);

    try {
      const parsedBody = JSON.parse(relayResponse.body);
      console.log(JSON.stringify({
        at: new Date().toISOString(),
        type: "relay-response",
        statusCode: relayResponse.statusCode,
        ok: parsedBody.ok,
        forwarded: parsedBody.forwarded,
        forwardStatusCode: parsedBody.forwardStatusCode || null,
        error: parsedBody.error || null
      }));
    } catch (_) {
      console.log(JSON.stringify({
        at: new Date().toISOString(),
        type: "relay-response",
        statusCode: relayResponse.statusCode
      }));
    }
  });
});

server.listen(port, host, () => {
  console.log(JSON.stringify({
    at: new Date().toISOString(),
    type: "relay-started",
    host,
    port,
    logPath,
    relayPath: RELAY_ENDPOINT_PATH,
    forwardingToDiscord: Boolean(discordWebhookURL),
    localHints: getLocalHints()
  }));
});

process.on("SIGINT", () => {
  server.close(() => {
    console.log(JSON.stringify({
      at: new Date().toISOString(),
      type: "relay-stopped"
    }));
    process.exit(0);
  });
});
