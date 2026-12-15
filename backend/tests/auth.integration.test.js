const test = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const app = require("../src/app");
const pool = require("../src/db/pool");

const tenantSlug = process.env.BOOTSTRAP_TENANT_SLUG;
const email = process.env.BOOTSTRAP_USER_EMAIL;
const password = process.env.BOOTSTRAP_USER_PASSWORD;

test("database-backed login, refresh rotation, logout and immediate access revocation", {
  skip: !tenantSlug || !email || !password
}, async () => {
  let loginResponse;
  let refreshedResponse;

  try {
    loginResponse = await request(app)
      .post("/api/v1/auth/login")
      .send({ tenantSlug, email, password });

    assert.equal(loginResponse.status, 200, JSON.stringify(loginResponse.body));
    assert.equal(loginResponse.body.success, true);

    const first = loginResponse.body.data;
    assert.ok(first.accessToken);
    assert.ok(first.refreshToken);
    assert.ok(first.user.id);

    const firstMe = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${first.accessToken}`);

    assert.equal(firstMe.status, 200);

    const firstSession = await pool.query(
      `SELECT id, revoked_at FROM auth_sessions WHERE refresh_token_hash = encode(digest($1, 'sha256'),'hex')`,
      [first.refreshToken]
    ).catch(() => null);

    const refresh = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: first.refreshToken });

    assert.equal(refresh.status, 200, JSON.stringify(refresh.body));
    refreshedResponse = refresh.body.data;

    assert.ok(refreshedResponse.accessToken);
    assert.ok(refreshedResponse.refreshToken);
    assert.notEqual(refreshedResponse.refreshToken, first.refreshToken);

    const oldAccess = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${first.accessToken}`);

    assert.equal(oldAccess.status, 401);

    const reusedRefresh = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: first.refreshToken });

    assert.equal(reusedRefresh.status, 401);

    const newAccess = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${refreshedResponse.accessToken}`);

    assert.equal(newAccess.status, 200);

    const logout = await request(app)
      .post("/api/v1/auth/logout")
      .send({ refreshToken: refreshedResponse.refreshToken });

    assert.equal(logout.status, 200);
    assert.equal(logout.body.data.revoked, true);

    const revokedAccess = await request(app)
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${refreshedResponse.accessToken}`);

    assert.equal(revokedAccess.status, 401);

    const revokedRefresh = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: refreshedResponse.refreshToken });

    assert.equal(revokedRefresh.status, 401);

    const auditRows = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM authorization_audit
       WHERE user_id = $1 AND action = 'logout' AND outcome = 'success'`,
      [first.user.id]
    );

    assert.ok(auditRows.rows[0].count >= 1);
  } finally {
    await pool.end();
  }
});