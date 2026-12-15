const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const {
  ROLES,
  PERMISSIONS,
  requireAuth,
  requireRole,
  requirePermission,
  requireTenantResource
} = require("../src/middleware/authorization");

process.env.AUTH_JWT_SECRET = process.env.AUTH_JWT_SECRET || "test-only-secret-that-is-long-enough";

function responseMock() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function makeRequest(role = "warehouse_operator", tenantId = "tenant-a") {
  const token = jwt.sign({
    role,
    tenantId
  },process.env.AUTH_JWT_SECRET,{
    subject: "user-a",
    issuer: "supplysphere",
    audience: "supplysphere-api",
    expiresIn: "5m"
  });

  return {
    headers: { authorization: `Bearer ${token}` },
    params: {},
    user: null
  };
}

test("industrial roles are explicitly enumerated", () => {
  assert.equal(ROLES.length,7);
  assert.ok(ROLES.includes("procurement_officer"));
  assert.ok(ROLES.includes("quality_inspector"));
  assert.ok(ROLES.includes("tenant_admin"));
});

test("warehouse role receives inventory permissions", () => {
  assert.ok(PERMISSIONS.warehouse_operator.includes("inventory:read"));
  assert.ok(PERMISSIONS.warehouse_operator.includes("inventory:write"));
});

test("authentication rejects missing bearer token", () => {
  const req = { headers: {} };
  const res = responseMock();
  let called = false;

  requireAuth(req,res,() => { called = true; });

  assert.equal(called,false);
  assert.equal(res.statusCode,401);
});

test("authentication accepts a valid signed token", () => {
  const req = makeRequest();
  const res = responseMock();
  let called = false;

  requireAuth(req,res,() => { called = true; });

  assert.equal(called,true);
  assert.equal(req.user.id,"user-a");
  assert.equal(req.user.tenantId,"tenant-a");
  assert.equal(req.user.role,"warehouse_operator");
});

test("role guard rejects unauthorized role", () => {
  const req = { user: { role: "supplier" } };
  const res = responseMock();
  let called = false;

  requireRole("tenant_admin")(req,res,() => { called = true; });

  assert.equal(called,false);
  assert.equal(res.statusCode,403);
});

test("role guard allows permitted role", () => {
  const req = { user: { role: "tenant_admin" } };
  const res = responseMock();
  let called = false;

  requireRole("tenant_admin")(req,res,() => { called = true; });

  assert.equal(called,true);
});

test("permission guard denies missing permission", () => {
  const req = { user: { permissions: ["inventory:read"] } };
  const res = responseMock();
  let called = false;

  requirePermission("inventory:write")(req,res,() => { called = true; });

  assert.equal(called,false);
  assert.equal(res.statusCode,403);
});

test("permission guard allows wildcard administrator", () => {
  const req = { user: { permissions: ["*"] } };
  const res = responseMock();
  let called = false;

  requirePermission("quality:write")(req,res,() => { called = true; });

  assert.equal(called,true);
});

test("tenant resource guard blocks cross-tenant access", () => {
  const req = { user: { tenantId: "tenant-a" } };
  const res = responseMock();
  let called = false;

  requireTenantResource("tenant-b")(req,res,() => { called = true; });

  assert.equal(called,false);
  assert.equal(res.statusCode,404);
});

test("tenant resource guard allows same-tenant access", () => {
  const req = { user: { tenantId: "tenant-a" } };
  const res = responseMock();
  let called = false;

  requireTenantResource("tenant-a")(req,res,() => { called = true; });

  assert.equal(called,true);
});

test("invalid token is rejected", () => {
  const req = { headers: { authorization: "Bearer invalid-token" } };
  const res = responseMock();
  let called = false;

  requireAuth(req,res,() => { called = true; });

  assert.equal(called,false);
  assert.equal(res.statusCode,401);
});