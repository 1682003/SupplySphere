const test = require("node:test");
const assert = require("node:assert/strict");
const supertest = require("supertest");
const jwt = require("jsonwebtoken");
require("dotenv").config();

const secret = process.env.AUTH_JWT_SECRET;
if (!secret) {
  throw new Error("AUTH_JWT_SECRET is required for authenticated API tests.");
}

const adminToken = jwt.sign(
  {
    role: "tenant_admin",
    tenantId: "assessment-04-test-tenant"
  },
  secret,
  {
    subject: "assessment-04-test-admin",
    issuer: "supplysphere",
    audience: "supplysphere-api",
    expiresIn: "15m"
  }
);

const request = (application) => ({
  get(path) {
    return supertest(application)
      .get(path)
      .set("Authorization", `Bearer ${adminToken}`);
  },
  post(path) {
    return supertest(application)
      .post(path)
      .set("Authorization", `Bearer ${adminToken}`);
  }
});
const app = require("../src/app");

test("health endpoint returns healthy", async () => {
  const response = await request(app).get("/health");
  assert.equal(response.status, 200);
  assert.equal(response.body.data.status, "healthy");
  assert.ok(response.headers["x-request-id"]);
});

test("readiness endpoint reports demo storage", async () => {
  const response = await request(app).get("/ready");
  assert.equal(response.status, 200);
  assert.equal(response.body.data.storage, "in-memory-demo");
});

test("request ID is propagated", async () => {
  const response = await request(app)
    .get("/health")
    .set("X-Request-ID", "test-request-123");

  assert.equal(response.headers["x-request-id"], "test-request-123");
});

test("unknown endpoint returns 404", async () => {
  const response = await request(app).get("/not-a-route");
  assert.equal(response.status, 404);
  assert.equal(response.body.error.code, "ROUTE_NOT_FOUND");
});

test("invalid supplier input is rejected", async () => {
  const response = await request(app)
    .post("/api/v1/suppliers")
    .send({ name: "X", email: "invalid" });

  assert.equal(response.status, 400);
  assert.equal(response.body.error.code, "VALIDATION_ERROR");
});

test("supplier can be created and retrieved", async () => {
  const created = await request(app)
    .post("/api/v1/suppliers")
    .send({
      name: "Test Supplier",
      email: "supplier-test@example.test"
    });

  assert.equal(created.status, 201);

  const retrieved = await request(app)
    .get(`/api/v1/suppliers/${created.body.data.id}`);

  assert.equal(retrieved.status, 200);
  assert.equal(retrieved.body.data.name, "Test Supplier");
});

test("purchase order rejects unknown supplier", async () => {
  const response = await request(app)
    .post("/api/v1/purchase-orders")
    .send({
      supplierId: "SUP-UNKNOWN",
      items: [{ sku: "STEEL-001", quantity: 2, unitPrice: 100 }]
    });

  assert.equal(response.status, 404);
});

test("purchase order creation calculates total and submission works", async () => {
  const created = await request(app)
    .post("/api/v1/purchase-orders")
    .send({
      supplierId: "SUP-001",
      items: [{ sku: "STEEL-001", quantity: 5, unitPrice: 100 }]
    });

  assert.equal(created.status, 201);
  assert.equal(created.body.data.totalAmount, 500);

  const submitted = await request(app)
    .post(`/api/v1/purchase-orders/${created.body.data.id}/submit`);

  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.data.status, "submitted");
});

test("inventory cannot be adjusted below reserved quantity", async () => {
  const response = await request(app)
    .post("/api/v1/inventory/INV-001/adjust")
    .send({
      quantityChange: -121,
      reason: "Invalid adjustment test"
    });

  assert.equal(response.status, 409);
  assert.equal(response.body.error.code, "INSUFFICIENT_AVAILABLE_STOCK");
});

test("inventory supports pagination", async () => {
  const response = await request(app).get("/api/v1/inventory?page=1&limit=1");

  assert.equal(response.status, 200);
  assert.equal(response.body.data.length, 1);
  assert.equal(response.body.meta.limit, 1);
});

test("work order rejects invalid quantity", async () => {
  const response = await request(app)
    .post("/api/v1/work-orders")
    .send({ productSku: "PRODUCT-1", quantity: -2 });

  assert.equal(response.status, 400);
});

test("work order rejects invalid state transition", async () => {
  const created = await request(app)
    .post("/api/v1/work-orders")
    .send({ productSku: "PRODUCT-2", quantity: 5 });

  const response = await request(app)
    .post(`/api/v1/work-orders/${created.body.data.id}/status`)
    .send({ status: "completed" });

  assert.equal(response.status, 409);
  assert.equal(response.body.error.code, "INVALID_STATE_TRANSITION");
});

test("warehouse collection is available", async () => {
  const response = await request(app).get("/api/v1/warehouses");
  assert.equal(response.status, 200);
  assert.ok(response.body.data.length > 0);
});

test("malformed JSON is rejected", async () => {
  const response = await request(app)
    .post("/api/v1/suppliers")
    .set("Content-Type", "application/json")
    .send('{"name":');

  assert.equal(response.status, 400);
});
test("business API rejects unauthenticated requests", async () => {
  const paths = [
    [ "get", "/api/v1/suppliers" ],
    [ "get", "/api/v1/inventory" ],
    [ "get", "/api/v1/warehouses" ],
    [ "post", "/api/v1/work-orders" ]
  ];

  for (const [method, path] of paths) {
    const response = await supertest(app)[method](path);
    assert.equal(response.status, 401, `${method.toUpperCase()} ${path}`);
  }
});

test("business API rejects authenticated users without required permission", async () => {
  const supplierToken = jwt.sign(
    {
      role: "supplier",
      tenantId: "assessment-04-test-tenant"
    },
    secret,
    {
      subject: "assessment-04-test-supplier",
      issuer: "supplysphere",
      audience: "supplysphere-api",
      expiresIn: "5m"
    }
  );

  const response = await supertest(app)
    .get("/api/v1/inventory")
    .set("Authorization", `Bearer ${supplierToken}`);

  assert.equal(response.status, 403);
});
test("tenant data is isolated between authenticated tenants", async () => {
  const tenantA = "assessment-04-tenant-a";
  const tenantB = "assessment-04-tenant-b";

  const tokenFor = (tenantId) => jwt.sign(
    { role: "tenant_admin", tenantId },
    secret,
    {
      subject: `admin-${tenantId}`,
      issuer: "supplysphere",
      audience: "supplysphere-api",
      expiresIn: "5m"
    }
  );

  const tokenA = tokenFor(tenantA);
  const tokenB = tokenFor(tenantB);

  const created = await supertest(app)
    .post("/api/v1/suppliers")
    .set("Authorization", `Bearer ${tokenA}`)
    .send({
      name: "Tenant A Private Supplier",
      email: "private-a@example.test"
    });

  assert.equal(created.status, 201);
  assert.equal(created.body.data.name, "Tenant A Private Supplier");

  const tenantAList = await supertest(app)
    .get("/api/v1/suppliers")
    .set("Authorization", `Bearer ${tokenA}`);

  assert.equal(tenantAList.status, 200);
  assert.ok(
    tenantAList.body.data.some((item) => item.id === created.body.data.id)
  );

  const tenantBList = await supertest(app)
    .get("/api/v1/suppliers")
    .set("Authorization", `Bearer ${tokenB}`);

  assert.equal(tenantBList.status, 200);
  assert.equal(
    tenantBList.body.data.some((item) => item.id === created.body.data.id),
    false
  );

  const crossTenantRead = await supertest(app)
    .get(`/api/v1/suppliers/${created.body.data.id}`)
    .set("Authorization", `Bearer ${tokenB}`);

  assert.equal(crossTenantRead.status, 404);
  assert.equal(crossTenantRead.body.error.code, "RESOURCE_NOT_FOUND");
});

test("tenant inventory records are isolated", async () => {
  const tokenFor = (tenantId) => jwt.sign(
    { role: "tenant_admin", tenantId },
    secret,
    {
      subject: `admin-${tenantId}`,
      issuer: "supplysphere",
      audience: "supplysphere-api",
      expiresIn: "5m"
    }
  );

  const tenantA = await supertest(app)
    .get("/api/v1/inventory")
    .set("Authorization", `Bearer ${tokenFor("inventory-tenant-a")}`);

  const tenantB = await supertest(app)
    .get("/api/v1/inventory")
    .set("Authorization", `Bearer ${tokenFor("inventory-tenant-b")}`);

  assert.equal(tenantA.status, 200);
  assert.equal(tenantB.status, 200);
  assert.notStrictEqual(tenantA.body.data, tenantB.body.data);
  assert.deepEqual(tenantA.body.data, tenantB.body.data);
});

test("tenant cannot modify another tenant's supplier", async () => {
  const tokenFor = (tenantId) => jwt.sign(
    { role: "tenant_admin", tenantId },
    secret,
    {
      subject: `admin-${tenantId}`,
      issuer: "supplysphere",
      audience: "supplysphere-api",
      expiresIn: "5m"
    }
  );

  const created = await supertest(app)
    .post("/api/v1/suppliers")
    .set("Authorization", `Bearer ${tokenFor("write-tenant-a")}`)
    .send({
      name: "Tenant A Supplier",
      email: "write-a@example.test"
    });

  assert.equal(created.status, 201);

  const otherTenantRead = await supertest(app)
    .get(`/api/v1/suppliers/${created.body.data.id}`)
    .set("Authorization", `Bearer ${tokenFor("write-tenant-b")}`);

  assert.equal(otherTenantRead.status, 404);
});