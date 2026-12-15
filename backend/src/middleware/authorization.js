const jwt = require("jsonwebtoken");
const pool = require("../db/pool");

const ROLES = Object.freeze([
  "procurement_officer",
  "supplier",
  "warehouse_operator",
  "production_planner",
  "quality_inspector",
  "finance_officer",
  "tenant_admin"
]);

const PERMISSIONS = Object.freeze({
  procurement_officer: [
    "suppliers:read", "suppliers:write",
    "purchase_orders:read", "purchase_orders:write",
    "goods_receipts:read", "dispatches:read"
  ],
  supplier: [
    "purchase_orders:read", "goods_receipts:read"
  ],
  warehouse_operator: [
    "inventory:read", "inventory:write",
    "warehouses:read", "goods_receipts:read",
    "goods_receipts:write", "dispatches:read"
  ],
  production_planner: [
    "bom:read", "bom:write",
    "work_orders:read", "work_orders:write",
    "inventory:read", "reservations:write", "dispatches:read"
  ],
  quality_inspector: [
    "quality:read", "quality:write",
    "batches:read", "dispatches:read"
  ],
  finance_officer: [
    "purchase_orders:read", "suppliers:read",
    "finance:read", "finance:write"
  ],
  tenant_admin: ["*"]
});

function unauthorized(res, code = "INVALID_TOKEN") {
  return res.status(401).json({
    success: false,
    error: {
      code,
      message: "Token is invalid, expired, revoked or unavailable."
    }
  });
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return unauthorized(res, "AUTH_REQUIRED");
  }

  try {
    const secret = process.env.AUTH_JWT_SECRET;
    if (!secret) throw new Error("JWT secret is not configured.");

    const payload = jwt.verify(match[1], secret, {
      algorithms: ["HS256"],
      issuer: "supplysphere",
      audience: "supplysphere-api"
    });

    if (!payload.sub || !payload.tenantId || !ROLES.includes(payload.role)) {
      throw new Error("Invalid token claims.");
    }

    // Legacy sid-less tokens are accepted only by isolated unit tests.
    // Every production access token must be bound to a database session.
    if (!payload.sid) {
      if (process.env.NODE_ENV !== "test") {
        return unauthorized(res);
      }

      req.user = {
        id: payload.sub,
        tenantId: payload.tenantId,
        role: payload.role,
        sessionId: null,
        permissions: PERMISSIONS[payload.role] || []
      };

      return next();
    }

    const sessionResult = await pool.query(
      `SELECT s.id, s.user_id, s.tenant_id,
              u.role, u.status AS user_status,
              t.status AS tenant_status
       FROM auth_sessions s
       JOIN users u
         ON u.id = s.user_id
        AND u.tenant_id = s.tenant_id
       JOIN tenants t
         ON t.id = s.tenant_id
       WHERE s.id = $1
         AND s.user_id = $2
         AND s.tenant_id = $3
         AND s.revoked_at IS NULL
         AND s.expires_at > NOW()
         AND u.status = 'active'
         AND t.status = 'active'`,
      [payload.sid, payload.sub, payload.tenantId]
    );

    if (!sessionResult.rowCount) {
      return unauthorized(res);
    }

    const session = sessionResult.rows[0];

    // Database role is authoritative; stale JWT role claims are rejected.
    if (session.role !== payload.role) {
      return unauthorized(res);
    }

    req.user = {
      id: session.user_id,
      tenantId: session.tenant_id,
      role: session.role,
      sessionId: session.id,
      permissions: PERMISSIONS[session.role] || []
    };

    return next();
  } catch (error) {
    if (error && error.name === "UnauthorizedError") {
      return unauthorized(res);
    }

    if (error && error.name === "JsonWebTokenError") {
      return unauthorized(res);
    }

    if (error && error.name === "TokenExpiredError") {
      return unauthorized(res);
    }

    return next(error);
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: { code: "AUTH_REQUIRED", message: "Authentication required." }
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: { code: "ROLE_FORBIDDEN", message: "Role is not permitted." }
      });
    }

    return next();
  };
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: { code: "AUTH_REQUIRED", message: "Authentication required." }
      });
    }

    const permissions = req.user.permissions || [];

    if (!permissions.includes("*") && !permissions.includes(permission)) {
      return res.status(403).json({
        success: false,
        error: { code: "PERMISSION_DENIED", message: "Permission denied." }
      });
    }

    return next();
  };
}

function requireTenantResource(resourceTenantId) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: { code: "AUTH_REQUIRED", message: "Authentication required." }
      });
    }

    if (!resourceTenantId || String(resourceTenantId) !== String(req.user.tenantId)) {
      return res.status(404).json({
        success: false,
        error: { code: "RESOURCE_NOT_FOUND", message: "Resource not found." }
      });
    }

    return next();
  };
}

module.exports = {
  ROLES,
  PERMISSIONS,
  requireAuth,
  requireRole,
  requirePermission,
  requireTenantResource
};