const express = require("express");
const requestContext = require("./middleware/request-context");
const { notFound, errorHandler } = require("./middleware/errors");
const api = require("./routes/api");
const auth = require("./routes/auth");

const app = express();

app.disable("x-powered-by");
app.use(requestContext);
app.use(express.json({ limit: "1mb" }));

app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      status: "healthy",
      service: "supplysphere-backend",
      timestamp: new Date().toISOString()
    },
    requestId: req.requestId
  });
});

app.get("/ready", (req, res) => {
  res.status(200).json({
    success: true,
    data: {
      status: "ready",
      storage: "in-memory-demo"
    },
    requestId: req.requestId
  });
});

app.use("/api/v1/auth", auth);
app.use("/api/v1/manufacturing", require("./routes/manufacturing"));
app.use("/api/v1", api);
app.use(notFound);
app.use(errorHandler);

module.exports = app;