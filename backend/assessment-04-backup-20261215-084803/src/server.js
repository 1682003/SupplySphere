const app = require("./app");

const port = Number(process.env.PORT) || 4000;

const server = app.listen(port, () => {
  console.log(JSON.stringify({
    level: "info",
    message: "SupplySphere API started",
    port
  }));
});

function shutdown(signal) {
  console.log(`Shutdown requested: ${signal}`);

  server.close((error) => {
    if (error) {
      console.error(error);
      process.exit(1);
    }

    process.exit(0);
  });

  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));