function notFound(req, res) {
  res.status(404).json({
    success: false,
    error: {
      code: "ROUTE_NOT_FOUND",
      message: "Requested route was not found"
    },
    requestId: req.requestId
  });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  let status = error.status || 500;
  let code = error.code || "INTERNAL_SERVER_ERROR";
  let message = error.message || "Unexpected server error";

  if (error.type === "entity.parse.failed") {
    status = 400;
    code = "INVALID_JSON";
    message = "Request body contains invalid JSON";
  }

  if (status >= 500) {
    console.error(JSON.stringify({
      level: "error",
      requestId: req.requestId,
      message: error.message,
      stack: error.stack
    }));

    message = "An unexpected server error occurred";
  }

  res.status(status).json({
    success: false,
    error: {
      code,
      message,
      details: error.details || undefined
    },
    requestId: req.requestId
  });
}

module.exports = { notFound, errorHandler };