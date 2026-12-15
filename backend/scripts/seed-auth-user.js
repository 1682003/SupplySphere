const bcrypt = require("bcryptjs");
const pool = require("../src/db/pool");

async function main() {
  const {
    BOOTSTRAP_TENANT_SLUG,
    BOOTSTRAP_TENANT_NAME,
    BOOTSTRAP_USER_EMAIL,
    BOOTSTRAP_USER_PASSWORD,
    BOOTSTRAP_USER_ROLE
  } = process.env;

  if (
    !BOOTSTRAP_TENANT_SLUG ||
    !BOOTSTRAP_TENANT_NAME ||
    !BOOTSTRAP_USER_EMAIL ||
    !BOOTSTRAP_USER_PASSWORD
  ) {
    throw new Error("Bootstrap environment variables are incomplete.");
  }

  if (BOOTSTRAP_USER_PASSWORD.length < 12) {
    throw new Error("Bootstrap password must contain at least 12 characters.");
  }

  const role = BOOTSTRAP_USER_ROLE || "tenant_admin";
  const allowed = [
    "procurement_officer",
    "supplier",
    "warehouse_operator",
    "production_planner",
    "quality_inspector",
    "finance_officer",
    "tenant_admin"
  ];

  if (!allowed.includes(role)) throw new Error("Invalid bootstrap role.");

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const tenant = await client.query(
      `INSERT INTO tenants(tenant_slug,name)
       VALUES ($1,$2)
       ON CONFLICT (tenant_slug)
       DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [BOOTSTRAP_TENANT_SLUG,BOOTSTRAP_TENANT_NAME]
    );

    const passwordHash = await bcrypt.hash(BOOTSTRAP_USER_PASSWORD,12);

    const user = await client.query(
      `INSERT INTO users(tenant_id,email,password_hash,full_name,role)
       VALUES ($1,lower($2),$3,'SupplySphere Administrator',$4)
       ON CONFLICT (tenant_id,email)
       DO UPDATE SET
         password_hash = EXCLUDED.password_hash,
         role = EXCLUDED.role,
         status = 'active',
         failed_login_attempts = 0,
         locked_until = NULL,
         updated_at = NOW()
       RETURNING id,email,role`,
      [tenant.rows[0].id,BOOTSTRAP_USER_EMAIL,passwordHash,role]
    );

    await client.query("COMMIT");

    console.log("Bootstrap identity ready.");
    console.log("Tenant:",BOOTSTRAP_TENANT_SLUG);
    console.log("User:",user.rows[0].email);
    console.log("Role:",user.rows[0].role);
    console.log("Password is stored only in backend/.env.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(error => {
  console.error("Bootstrap failed:",error.message);
  process.exitCode = 1;
});