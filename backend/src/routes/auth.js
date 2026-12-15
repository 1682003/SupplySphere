const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const pool = require("../db/pool");
const { requireAuth } = require("../middleware/authorization");

const router = express.Router();

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function createAccessToken(user, sessionId) {
  return jwt.sign({
    role: user.role,
    tenantId: user.tenant_id,
    sid: sessionId
  }, process.env.AUTH_JWT_SECRET, {
    subject: user.id,
    issuer: "supplysphere",
    audience: "supplysphere-api",
    algorithm: "HS256",
    expiresIn: ACCESS_TTL_SECONDS
  });
}

function randomRefreshToken() {
  return crypto.randomBytes(48).toString("base64url");
}

async function audit(client, req, user, action, outcome) {
  try {
    await client.query(
      `INSERT INTO authorization_audit
       (tenant_id,user_id,action,outcome,request_id,ip_address)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        user ? (user.tenant_id || user.tenantId || null) : null,
        user ? (user.id || user.user_id || null) : null,
        action,
        outcome,
        req.id || req.requestId || null,
        req.ip || null
      ]
    );
  } catch (error) {
    console.error("Authorization audit write failed:", error.message);
  }
}

function validationError(res, message) {
  return res.status(400).json({
    success: false,
    error: { code: "VALIDATION_ERROR", message }
  });
}

router.post("/login", async (req, res, next) => {
  let client;

  try {
    const { tenantSlug, email, password } = req.body || {};

    if (
      typeof tenantSlug !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !tenantSlug.trim() ||
      !email.trim() ||
      !password ||
      password.length > 200
    ) {
      return validationError(res, "Valid tenantSlug, email and password are required.");
    }

    client = await pool.connect();

    const result = await client.query(
      `SELECT u.id,u.tenant_id,u.email,u.password_hash,u.full_name,u.role,u.status,
              u.failed_login_attempts,u.locked_until,t.tenant_slug,t.status AS tenant_status
       FROM users u
       JOIN tenants t ON t.id = u.tenant_id
       WHERE t.tenant_slug = $1 AND lower(u.email) = lower($2)`,
      [tenantSlug.trim(), email.trim()]
    );

    const user = result.rows[0];

    if (!user || user.status !== "active" || user.tenant_status !== "active") {
      await audit(client, req, null, "login", "denied");
      return res.status(401).json({
        success: false,
        error: { code: "INVALID_CREDENTIALS", message: "Invalid credentials." }
      });
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      await audit(client, req, user, "login_locked", "denied");
      return res.status(423).json({
        success: false,
        error: { code: "ACCOUNT_LOCKED", message: "Account is temporarily locked." }
      });
    }

    const validPassword = await bcrypt.compare(password, user.password_hash);

    if (!validPassword) {
      const attempts = Number(user.failed_login_attempts || 0) + 1;
      const lockedUntil = attempts >= 5
        ? new Date(Date.now() + 15 * 60 * 1000)
        : null;

      await client.query(
        `UPDATE users
         SET failed_login_attempts = $2,
             locked_until = $3,
             updated_at = NOW()
         WHERE id = $1`,
        [user.id, attempts, lockedUntil]
      );

      await audit(client, req, user, "login", "denied");

      return res.status(401).json({
        success: false,
        error: { code: "INVALID_CREDENTIALS", message: "Invalid credentials." }
      });
    }

    await client.query(
      `UPDATE users
       SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
       WHERE id = $1`,
      [user.id]
    );

    const refreshToken = randomRefreshToken();
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);

    const inserted = await client.query(
      `INSERT INTO auth_sessions
       (user_id,tenant_id,refresh_token_hash,expires_at,user_agent,ip_address)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id`,
      [
        user.id,
        user.tenant_id,
        hashToken(refreshToken),
        expiresAt,
        req.headers["user-agent"] || null,
        req.ip || null
      ]
    );

    const sessionId = inserted.rows[0].id;

    await audit(client, req, user, "login", "success");

    return res.json({
      success: true,
      data: {
        accessToken: createAccessToken(user, sessionId),
        tokenType: "Bearer",
        expiresIn: ACCESS_TTL_SECONDS,
        refreshToken,
        refreshExpiresAt: expiresAt,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
          tenantId: user.tenant_id,
          tenantSlug: user.tenant_slug
        }
      }
    });
  } catch (error) {
    return next(error);
  } finally {
    if (client) client.release();
  }
});

router.post("/refresh", async (req, res, next) => {
  let client;
  let transactionStarted = false;

  try {
    const token = req.body && req.body.refreshToken;

    if (typeof token !== "string" || token.length < 40 || token.length > 200) {
      return validationError(res, "Valid refreshToken is required.");
    }

    client = await pool.connect();
    await client.query("BEGIN");
    transactionStarted = true;

    const current = await client.query(
      `SELECT s.id AS session_id,s.user_id,s.tenant_id,s.expires_at,s.revoked_at,
              u.email,u.full_name,u.role,u.status,
              t.status AS tenant_status
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id AND u.tenant_id = s.tenant_id
       JOIN tenants t ON t.id = s.tenant_id
       WHERE s.refresh_token_hash = $1
       FOR UPDATE OF s, u, t`,
      [hashToken(token)]
    );

    const session = current.rows[0];

    if (
      !session ||
      session.revoked_at ||
      new Date(session.expires_at) <= new Date() ||
      session.status !== "active" ||
      session.tenant_status !== "active"
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(401).json({
        success: false,
        error: { code: "REFRESH_REJECTED", message: "Refresh token is invalid, expired or revoked." }
      });
    }

    const nextToken = randomRefreshToken();
    const nextExpiry = new Date(Date.now() + REFRESH_TTL_MS);

    const inserted = await client.query(
      `INSERT INTO auth_sessions
       (user_id,tenant_id,refresh_token_hash,expires_at,user_agent,ip_address)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id`,
      [
        session.user_id,
        session.tenant_id,
        hashToken(nextToken),
        nextExpiry,
        req.headers["user-agent"] || null,
        req.ip || null
      ]
    );

    await client.query(
      `UPDATE auth_sessions
       SET revoked_at = NOW(), replaced_by = $2
       WHERE id = $1 AND revoked_at IS NULL`,
      [session.session_id, inserted.rows[0].id]
    );

    await audit(client, req, session, "refresh", "success");

    await client.query("COMMIT");
    transactionStarted = false;

    return res.json({
      success: true,
      data: {
        accessToken: createAccessToken({
          id: session.user_id,
          tenant_id: session.tenant_id,
          role: session.role
        }, inserted.rows[0].id),
        tokenType: "Bearer",
        expiresIn: ACCESS_TTL_SECONDS,
        refreshToken: nextToken,
        refreshExpiresAt: nextExpiry
      }
    });
  } catch (error) {
    if (client && transactionStarted) {
      try { await client.query("ROLLBACK"); } catch (_) {}
    }
    return next(error);
  } finally {
    if (client) client.release();
  }
});

router.post("/logout", async (req, res, next) => {
  let client;

  try {
    const token = req.body && req.body.refreshToken;

    if (typeof token !== "string" || token.length < 40 || token.length > 200) {
      return validationError(res, "Valid refreshToken is required.");
    }

    client = await pool.connect();

    const result = await client.query(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at,NOW())
       WHERE refresh_token_hash = $1
       RETURNING user_id,tenant_id`,
      [hashToken(token)]
    );

    if (result.rowCount > 0) {
      await audit(client, req, result.rows[0], "logout", "success");
    }

    return res.json({
      success: true,
      data: { revoked: result.rowCount > 0 }
    });
  } catch (error) {
    return next(error);
  } finally {
    if (client) client.release();
  }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id,email,full_name,role,tenant_id,status,created_at
       FROM users
       WHERE id = $1 AND tenant_id = $2 AND status = 'active'`,
      [req.user.id, req.user.tenantId]
    );

    if (!result.rowCount) {
      return res.status(401).json({
        success: false,
        error: { code: "USER_INACTIVE", message: "User is unavailable." }
      });
    }

    return res.json({
      success: true,
      data: {
        ...result.rows[0],
        permissions: req.user.permissions
      }
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;