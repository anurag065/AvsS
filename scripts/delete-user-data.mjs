// Deletes one user's own data: attempts (with their responses), question notes and difficulty
// ratings. Papers, questions and the profile row stay. Usage:
//   node scripts/delete-user-data.mjs <email>
import pg from "pg";

process.loadEnvFile(".env");
const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!email) {
  console.error("Usage: node scripts/delete-user-data.mjs <email>");
  process.exit(1);
}
const client = new pg.Client({ connectionString: process.env.SUPABASE_DB_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  const { rows } = await client.query("select id, display_name from public.profiles where lower(email) = $1", [email]);
  if (!rows.length) throw new Error(`No profile for ${email}`);
  const { id, display_name } = rows[0];
  await client.query("begin");
  const r = await client.query("delete from public.responses where attempt_id in (select id from public.attempts where user_id = $1)", [id]);
  const a = await client.query("delete from public.attempts where user_id = $1", [id]);
  const n = await client.query("delete from public.question_notes where user_id = $1", [id]);
  const t = await client.query("delete from public.test_ratings where user_id = $1", [id]);
  await client.query("commit");
  console.log(`${display_name}: deleted ${a.rowCount} attempts, ${r.rowCount} responses, ${n.rowCount} notes, ${t.rowCount} ratings`);
  const left = await client.query("select (select count(*) from public.attempts) as attempts, (select count(*) from public.tests) as tests, (select count(*) from public.questions) as questions");
  console.log("remaining:", JSON.stringify(left.rows[0]));
} catch (err) {
  await client.query("rollback").catch(() => undefined);
  console.error("Failed:", err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
