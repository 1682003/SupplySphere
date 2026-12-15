const app=require("../src/app");

console.log("\nAPP TYPE:",typeof app);
console.log("APP STACK:");

if(app._router && app._router.stack){
  for(const layer of app._router.stack){
    console.log({
      name:layer.name,
      route:layer.route && {
        path:layer.route.path,
        methods:layer.route.methods
      },
      regexp:layer.regexp && String(layer.regexp),
      path:layer.path
    });
  }
}else if(app.router && app.router.stack){
  for(const layer of app.router.stack){
    console.log({
      name:layer.name,
      route:layer.route && {
        path:layer.route.path,
        methods:layer.route.methods
      },
      regexp:layer.regexp && String(layer.regexp),
      path:layer.path
    });
  }
}else{
  console.log("No inspectable Express router stack found.");
}