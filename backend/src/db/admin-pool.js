const { Pool } = require("pg");
require("dotenv").config({ path: require("node:path").resolve(__dirname, "../../.env") });

const connectionString = process.env.DATABASE_ADMIN_URL;

if (!connectionString) {
  throw new Error("DATABASE_ADMIN_URL is required for database migrations.");
}

const pool = new Pool({
  connectionString,
  max: 3,
  connectionTimeoutMillis: 5000
});

module.exports = pool;