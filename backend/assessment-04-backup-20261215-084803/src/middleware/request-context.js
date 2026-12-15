const { randomUUID } = require("node:crypto");

module.exports = function requestContext(req, res, next) {
  const incoming = req.headers["x-request-id"];

  req.requestId =
    typeof incoming === "string" && incoming.length > 0 && incoming.length <= 100
      ? incoming
      : randomUUID();

  res.setHeader("X-Request-ID", req.requestId);
  next();
};