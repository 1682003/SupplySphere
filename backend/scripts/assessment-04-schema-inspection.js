const {Pool}=require("pg");
const pool=new Pool({connectionString:process.env.DATABASE_URL});

async function main(){
  for(const table of ["tenants","users","auth_sessions","authorization_audit"]){
    console.log("\nTABLE:",table);
    const cols=await pool.query(`
      SELECT column_name,data_type,is_nullable,column_default
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1
      ORDER BY ordinal_position
    `,[table]);
    console.log(JSON.stringify(cols.rows,null,2));
  }

  console.log("\nTENANT RECORDS:");
  const tenants=await pool.query("SELECT * FROM tenants LIMIT 5");
  console.log(JSON.stringify(tenants.rows,null,2));

  console.log("\nUSER RECORDS (NO PASSWORD HASH):");
  const users=await pool.query(`
    SELECT id,tenant_id,email,full_name,role,status,
           failed_login_attempts,locked_until
    FROM users
    LIMIT 10
  `);
  console.log(JSON.stringify(users.rows,null,2));

  console.log("\nMIGRATION REGISTRY:");
  const migrations=await pool.query(
    "SELECT version,applied_at FROM schema_migrations ORDER BY version"
  );
  console.log(JSON.stringify(migrations.rows,null,2));
}

main()
 .catch(e=>{console.error("DB AUDIT ERROR:",e.stack||e.message);process.exitCode=1})
 .finally(()=>pool.end());