const request=require("supertest");
const app=require("../src/app");

(async()=>{
  const cases=[
    ["/api/v1/auth/me","GET"],
    ["/api/v1/auth/refresh","POST"]
  ];

  for(const [path,method] of cases){
    const r=await request(app)[method.toLowerCase()](path);
    console.log(method,path,"HTTP",r.status);
    if(![400,401,403,422].includes(r.status)){
      throw new Error("Unexpected unauthenticated response for "+path+": "+r.status);
    }
  }
  console.log("Unauthenticated auth-route guards responded as expected.");
})().catch(e=>{console.error(e.message);process.exitCode=1});