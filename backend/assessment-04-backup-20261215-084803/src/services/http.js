function success(res, data, status = 200, meta) {
  const response = { success: true, data };

  if (meta) {
    response.meta = meta;
  }

  return res.status(status).json(response);
}

function failure(status, code, message, details) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.details = details;
  return error;
}

function paginate(items, query) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const total = items.length;

  return {
    data: items.slice((page - 1) * limit, page * limit),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit)
    }
  };
}

module.exports = { success, failure, paginate };