const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Client } = require("pg");

const envPath = path.resolve(__dirname, "../.env");
require("dotenv").config({ path: envPath });

const runtimeRole = "supplysphere_runtime";

function qi(value) {
  return '"' + value.replace(/"/g, '""') + '"';
}

function ql(value) {
  return "'" + value.replace(/'/g, "''") + "'";
}

function setEnv(source, key, value) {
  const escaped = String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const line = `${key}="${escaped}"`;
  const re = new RegExp(`^${key}\\s*=.*$`, "m");
  return re.test(source) ? source.replace(re, line) : source.trimEnd() + "\n" + line + "\n";
}

async function main() {
  let adminConnection = process.env.DATABASE_ADMIN_URL;

  if (!adminConnection) {
    const existing = process.env.DATABASE_URL;
    const username = process.env.POSTGRES_USER;
    const password = process.env.POSTGRES_PASSWORD;

    if (!existing || !username || !password) {
      throw new Error("Cannot reconstruct admin connection. DATABASE_ADMIN_URL or POSTGRES_USER/POSTGRES_PASSWORD is required.");
    }

    const url = new URL(existing);
    url.username = username;
    url.password = password;
    adminConnection = url.toString();
  }

  const admin = new Client({ connectionString: adminConnection });
  await admin.connect();

  try {
    const identity = await admin.query(`
      SELECT current_user AS username, rolsuper
      FROM pg_roles WHERE rolname = current_user
    `);

    if (!identity.rows[0] || !identity.rows[0].rolsuper) {
      throw new Error("Reconstructed admin connection is not a superuser. No changes made.");
    }

    if (identity.rows[0].username === runtimeRole) {
      throw new Error("Admin role conflicts with runtime role name.");
    }

    const password = crypto.randomBytes(48).toString("base64url");
    const existingRole = await admin.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [runtimeRole]
    );

    if (existingRole.rowCount) {
      await admin.query(
        `ALTER ROLE ${qi(runtimeRole)}
         WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
         NOREPLICATION NOBYPASSRLS PASSWORD ${ql(password)}`
      );
    } else {
      await admin.query(
        `CREATE ROLE ${qi(runtimeRole)}
         WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
         NOREPLICATION NOBYPASSRLS PASSWORD ${ql(password)}`
      );
    }

    const adminUrl = new URL(adminConnection);
    const dbName = decodeURIComponent(adminUrl.pathname.replace(/^\//, ""));
    const adminName = identity.rows[0].username;

    await admin.query(`GRANT CONNECT ON DATABASE ${qi(dbName)} TO ${qi(runtimeRole)}`);
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${qi(runtimeRole)}`);
    await admin.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${qi(runtimeRole)}`);
    await admin.query(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${qi(runtimeRole)}`);

    await admin.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${qi(adminName)}
       IN SCHEMA public
       GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${qi(runtimeRole)}`
    );

    await admin.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${qi(adminName)}
       IN SCHEMA public
       GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${qi(runtimeRole)}`
    );

    const runtimeUrl = new URL(adminConnection);
    runtimeUrl.username = runtimeRole;
    runtimeUrl.password = password;

    let envText = fs.readFileSync(envPath, "utf8");
    envText = setEnv(envText, "DATABASE_ADMIN_URL", adminConnection);
    envText = setEnv(envText, "DATABASE_URL", runtimeUrl.toString());
    fs.writeFileSync(envPath, envText, { encoding: "utf8", mode: 0o600 });

    const runtime = new Client({ connectionString: runtimeUrl.toString() });
    await runtime.connect();

    try {
      const result = await runtime.query(`
        SELECT current_user, r.rolsuper, r.rolbypassrls
        FROM pg_roles r WHERE r.rolname = current_user
      `);

      const role = result.rows[0];
      if (!role || role.rolsuper || role.rolbypassrls) {
        throw new Error("Runtime role failed the non-superuser / NOBYPASSRLS check.");
      }

      console.log("Runtime database role configured and independently connected.");
      console.log("Role: supplysphere_runtime");
      console.log("Superuser: false");
      console.log("BYPASSRLS: false");
      console.log("Admin connection retained separately.");
      console.log("No credentials displayed.");
    } finally {
      await runtime.end();
    }
  } finally {
    await admin.end();
  }
}

main().catch(error => {
  console.error("Role configuration failed:", error.message);
  process.exitCode = 1;
});