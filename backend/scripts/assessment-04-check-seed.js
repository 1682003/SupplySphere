const {Pool}=require("pg");
const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
(async()=>{
  const r=await pool.query(
    `SELECT t.slug,u.email,u.role,u.status
     FROM users u JOIN tenants t ON t.id=u.tenant_id
     WHERE t.slug=$1 AND u.email=$2`,
    [process.env.BOOTSTRAP_TENANT_SLUG,process.env.BOOTSTRAP_USER_EMAIL]
  );
  if(!r.rowCount) throw new Error("Bootstrap account not found.");
  console.log("Bootstrap account:",JSON.stringify(r.rows[0]));
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>pool.end());