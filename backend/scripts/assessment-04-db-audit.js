const { Pool } = require("pg");
const fs = require("node:fs");
const path = require("node:path");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000
});

const report = [];

function add(name,status,details) {
  report.push({name,status,details});
}

async function run(name,fn) {
  try {
    const result = await fn();
    add(name,"PASS",JSON.stringify(result));
  } catch (error) {
    add(name,"FAIL",error.message);
  }
}

async function main() {
  await run("Database connection",async () => {
    const r = await pool.query(
      "SELECT current_database() AS database, current_user AS user, version() AS version"
    );
    return r.rows[0];
  });

  await run("Migration registry structure",async () => {
    const r = await pool.query(`
      SELECT column_name,data_type,is_nullable,column_default
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name='schema_migrations'
      ORDER BY ordinal_position
    `);
    return r.rows;
  });

  await run("Migration registry records",async () => {
    const exists = await pool.query(`
      SELECT to_regclass('public.schema_migrations') AS table_name
    `);
    if (!exists.rows[0].table_name) return "schema_migrations table missing";
    const r = await pool.query("SELECT * FROM schema_migrations ORDER BY 1");
    return r.rows;
  });

  await run("Current public tables",async () => {
    const r = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema='public' AND table_type='BASE TABLE'
      ORDER BY table_name
    `);
    return r.rows.map(x => x.table_name);
  });

  await run("Authorization tables",async () => {
    const r = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema='public'
        AND table_name IN (
          'tenants','users','auth_sessions','authorization_audit'
        )
      ORDER BY table_name
    `);
    return r.rows.map(x => x.table_name);
  });

  await run("Initial schema migration filename",async () => {
    const dir = path.join(process.cwd(),"db","migrations");
    return fs.readdirSync(dir).filter(x => x.endsWith(".sql")).sort();
  });

  await run("Schema migration constraints",async () => {
    const r = await pool.query(`
      SELECT conname,pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c
      JOIN pg_class t ON t.oid=c.conrelid
      JOIN pg_namespace n ON n.oid=t.relnamespace
      WHERE n.nspname='public' AND t.relname='schema_migrations'
    `);
    return r.rows;
  });

  await run("Existing auth migration status",async () => {
    const r = await pool.query(`
      SELECT to_regclass('public.tenants') AS tenants,
             to_regclass('public.users') AS users,
             to_regclass('public.auth_sessions') AS sessions,
             to_regclass('public.authorization_audit') AS audit
    `);
    return r.rows[0];
  });

  await run("Auth route module load",async () => {
    const route = require(path.join(process.cwd(),"src","routes","auth.js"));
    return {
      routerType: typeof route,
      stackLength: route.stack ? route.stack.length : null
    };
  });

  await run("Authorization middleware module load",async () => {
    const auth = require(path.join(process.cwd(),"src","middleware","authorization.js"));
    return Object.keys(auth);
  });

  await run("Seed script syntax",async () => {
    const { execFileSync } = require("node:child_process");
    execFileSync(process.execPath,["--check","scripts/seed-auth-user.js"]);
    return "Syntax valid";
  });

  await run("Migration runner syntax",async () => {
    const { execFileSync } = require("node:child_process");
    execFileSync(process.execPath,["--check","scripts/migrate.js"]);
    return "Syntax valid";
  });

  console.log("\n========== DATABASE AUDIT RESULTS ==========");
  for (const item of report) {
    console.log(`[${item.status}] ${item.name}`);
    console.log(`       ${item.details}`);
  }

  console.log("\n========== SUMMARY ==========");
  console.log("Passed:",report.filter(x => x.status === "PASS").length);
  console.log("Failed:",report.filter(x => x.status === "FAIL").length);
  console.log("Total:",report.length);

  const out = path.join(process.cwd(),"assessment-04-database-audit.json");
  fs.writeFileSync(out,JSON.stringify(report,null,2));
  console.log("Report:",out);
}

main()
  .catch(error => {
    console.error("Audit fatal error:",error.stack || error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });