const jwt = require("jsonwebtoken");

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
    "goods_receipts:read"
  ],
  supplier: [
    "purchase_orders:read", "goods_receipts:read"
  ],
  warehouse_operator: [
    "inventory:read", "inventory:write",
    "warehouses:read", "goods_receipts:read",
    "goods_receipts:write"
  ],
  production_planner: [
    "bom:read", "bom:write",
    "work_orders:read", "work_orders:write",
    "inventory:read", "reservations:write"
  ],
  quality_inspector: [
    "quality:read", "quality:write",
    "batches:read"
  ],
  finance_officer: [
    "purchase_orders:read", "suppliers:read",
    "finance:read", "finance:write"
  ],
  tenant_admin: ["*"]
});

function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const match = header.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return res.status(401).json({
      success: false,
      error: { code: "AUTH_REQUIRED", message: "Bearer token required." }
    });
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

    req.user = {
      id: payload.sub,
      tenantId: payload.tenantId,
      role: payload.role,
      permissions: PERMISSIONS[payload.role] || []
    };

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      error: { code: "INVALID_TOKEN", message: "Token is invalid or expired." }
    });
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

    next();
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

    next();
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

    next();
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