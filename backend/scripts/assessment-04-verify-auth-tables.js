const {Pool}=require("pg");
const pool=new Pool({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
(async()=>{
  const expected=["tenants","users","auth_sessions","authorization_audit"];
  const r=await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'"
  );
  const actual=r.rows.map(x=>x.table_name);
  const missing=expected.filter(x=>!actual.includes(x));
  console.log("Authorization tables:",expected.map(x=>`${x}=${actual.includes(x)?"PASS":"MISSING"}`).join(", "));
  if(missing.length) throw new Error("Missing tables: "+missing.join(", "));
  const m=await pool.query("SELECT version FROM schema_migrations ORDER BY version");
  console.log("Applied migrations:",m.rows.map(x=>x.version).join(", "));
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>pool.end());