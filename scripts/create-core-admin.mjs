import { randomBytes, scryptSync } from "node:crypto";
import pg from "pg";

const url = process.env.DATABASE_URL?.trim() || "";
const username = (process.env.AIPF_ADMIN_USERNAME || "").trim();
const fullName = (process.env.AIPF_ADMIN_NAME || "").trim();
const password = process.env.AIPF_ADMIN_PASSWORD || "";

if (!url) {
  console.error("Set DATABASE_URL to the hospital Postgres database.");
  process.exit(1);
}
if (username.length < 3 || fullName.length < 2 || password.length < 8) {
  console.error("Set AIPF_ADMIN_USERNAME, AIPF_ADMIN_NAME, and AIPF_ADMIN_PASSWORD. The password must be at least 8 characters.");
  process.exit(1);
}

function hashPassword(value) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(value, salt, 32).toString("hex")}`;
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const rows = await client.query("select payload from hospital_store where id = $1", ["main"]);
  if (!rows.rows[0]) {
    console.error("Start the app once so it can create the empty hospital database, then run this again.");
    process.exit(1);
  }
  const store = typeof rows.rows[0].payload === "string" ? JSON.parse(rows.rows[0].payload) : rows.rows[0].payload;
  store.users ??= [];
  if (store.users.length > 0) {
    console.error("A staff account already exists. Create further accounts from the desk.");
    process.exit(1);
  }
  store.users.push({
    id: "U-ADMIN",
    username,
    full_name: fullName,
    title: "",
    specialty: "",
    phone: "",
    roles: ["admin"],
    active: 1,
    password_hash: hashPassword(password),
  });
  await client.query("update hospital_store set payload = $2::jsonb, updated_at = now() where id = $1", ["main", JSON.stringify(store)]);
  console.log(`Core admin ${username} saved in the hospital database.`);
} finally {
  await client.end();
}
