"use strict";

const http = require("node:http");
const assert = require("node:assert/strict");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    if (!server.listening) return resolve();
    server.close(error => error ? reject(error) : resolve());
  });
}

async function probe(port) {
  return new Promise(resolve => {
    const request = http.get({
      hostname: "127.0.0.1",
      port,
      path: "/health",
      timeout: 1500
    }, response => {
      response.resume();
      resolve(response.statusCode === 200);
    });

    request.on("error", () => resolve(false));
    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });
  });
}

async function main() {
  const events = [];
  let upstream = null;
  let port;

  try {
    upstream = http.createServer((req, res) => {
      if (req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "healthy" }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    port = await listen(upstream);
    events.push("Baseline: health endpoint returned HTTP 200.");

    assert.equal(await probe(port), true);

    await close(upstream);
    events.push("Injected incident: upstream service stopped.");

    assert.equal(await probe(port), false);
    events.push("Detection: health probe failed while upstream was unavailable.");

    upstream = http.createServer((req, res) => {
      if (req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "healthy" }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const recoveredPort = await listen(upstream);
    port = recoveredPort;

    assert.equal(await probe(port), true);
    events.push("Recovery: restarted upstream returned HTTP 200.");

    console.log("SUPPLYSPHERE INCIDENT SIMULATION: PASS");
    for (const event of events) console.log(`- ${event}`);
    console.log("Failure detected: YES");
    console.log("Recovery verified: YES");
    console.log("Existing Docker containers modified: NO");
    console.log("Database or volumes modified: NO");
  } finally {
    if (upstream) await close(upstream);
  }
}

main().catch(error => {
  console.error("INCIDENT SIMULATION FAILED");
  console.error(error);
  process.exitCode = 1;
});