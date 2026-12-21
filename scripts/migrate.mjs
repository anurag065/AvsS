// Applies supabase/migrations/*.sql in filename order, once each, recording them in public._migrations.
// Usage: pnpm migrate            (reads SUPABASE_DB_URL from .env)
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional, e.g. in CI
}

const url = process.env.SUPABASE_DB_URL;
if (!url) {
  console.error(
    "SUPABASE_DB_URL is not set. Supabase dashboard -> Connect -> Session pooler URI, with the DB password.",
  );
  process.exit(1);
}

const dir = path.resolve("supabase/migrations");
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query(`create table if not exists public._migrations (
    name text primary key, applied_at timestamptz not null default now())`);
  const { rows } = await client.query("select name from public._migrations");
  const done = new Set(rows.map((r) => r.name));
  for (const file of files) {
    if (done.has(file)) {
      console.log(`skip    ${file}`);
      continue;
    }
    const sql = await readFile(path.join(dir, file), "utf8");
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query("insert into public._migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`applied ${file}`);
    } catch (err) {
      await client.query("rollback");
      console.error(`failed  ${file}:`, err.message);
      process.exit(1);
    }
  }
} finally {
  await client.end();
}
