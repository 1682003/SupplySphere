"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

function startServer() {
  const server = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200);
      res.end("healthy");
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function stopServer(server) {
  return new Promise((resolve, reject) => {
    if (!server.listening) return resolve();
    server.close(error => error ? reject(error) : resolve());
  });
}

function healthProbe(port) {
  return new Promise(resolve => {
    const req = http.get({
      hostname: "127.0.0.1",
      port,
      path: "/health",
      timeout: 1000
    }, response => {
      response.resume();
      resolve(response.statusCode === 200);
    });

    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

test("service is healthy before incident injection", async () => {
  const { server, port } = await startServer();
  try {
    assert.equal(await healthProbe(port), true);
  } finally {
    await stopServer(server);
  }
});

test("health probe detects unavailable upstream", async () => {
  const { server, port } = await startServer();
  await stopServer(server);
  assert.equal(await healthProbe(port), false);
});

test("health probe succeeds after service recovery", async () => {
  const first = await startServer();
  const port = first.port;
  await stopServer(first.server);

  assert.equal(await healthProbe(port), false);

  const recovered = await startServer();
  try {
    assert.equal(await healthProbe(recovered.port), true);
  } finally {
    await stopServer(recovered.server);
  }
});

test("unknown health paths do not produce false healthy results", async () => {
  const { server, port } = await startServer();

  try {
    const status = await new Promise((resolve, reject) => {
      http.get({
        hostname: "127.0.0.1",
        port,
        path: "/unknown"
      }, response => {
        response.resume();
        resolve(response.statusCode);
      }).on("error", reject);
    });

    assert.equal(status, 404);
  } finally {
    await stopServer(server);
  }
});