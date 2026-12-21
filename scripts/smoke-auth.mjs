// Exercises the auth gate against the running dev server without sending email:
// generates a magic link with the admin API and follows the callback.
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(".env");
const base = "http://localhost:3000";
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const allowed = process.env.ALLOWED_EMAILS.split(",")[0].split(":")[0];
const stranger = "stranger-avs-test@example.com";

async function hit(path, cookie = "", method = "GET") {
  const res = await fetch(base + path, { method, redirect: "manual", headers: cookie ? { cookie } : {} });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  const jar = setCookies.map((c) => c.split(";")[0]).join("; ");
  return { status: res.status, location: res.headers.get("location"), jar, text: await res.text() };
}

async function loginVia(email) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  const { hashed_token } = data.properties;
  return hit(`/auth/callback?token_hash=${hashed_token}&type=email&next=/`);
}

const results = [];
const check = (name, ok, detail) => results.push(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);

let r = await hit("/");
check("signed-out / redirects to /login", r.status === 307 && r.location?.endsWith("/login"), `${r.status} ${r.location}`);
r = await hit("/login");
check("/login renders form", r.status === 200 && r.text.includes("Email me a sign-in link"), String(r.status));
r = await hit("/login?error=not-allowed");
check("/login shows not-allowed message", r.text.includes("not on the list"));
r = await hit("/auth/callback");
check("callback without token -> link-invalid", r.status === 307 && r.location?.includes("error=link-invalid"), `${r.status} ${r.location}`);

// Allowed user
r = await loginVia(allowed);
check("allowed callback sets session and redirects to /", r.status === 307 && r.location?.endsWith("/") && r.jar.includes("sb-"), `${r.status} ${r.location}`);
const jar = r.jar;
r = await hit("/", jar);
check("signed-in / renders Home", r.status === 200 && r.text.includes("Start a test"), String(r.status));
check("Home shows display name", r.text.includes("Anurag"));
r = await hit("/login", jar);
check("signed-in /login redirects home", r.status === 307 && r.location?.endsWith("/"), `${r.status} ${r.location}`);
r = await hit("/auth/signout", jar, "POST");
check("POST signout -> /login", r.status === 303 && r.location?.endsWith("/login"), `${r.status} ${r.location}`);

// Stranger: the callback must refuse, and even a forged session must be ejected by the proxy.
r = await loginVia(stranger);
check("stranger callback -> not-allowed", r.status === 307 && r.location?.includes("error=not-allowed"), `${r.status} ${r.location}`);
const { data: link2 } = await admin.auth.admin.generateLink({ type: "magiclink", email: stranger });
const { data: sess } = await createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } })
  .auth.verifyOtp({ token_hash: link2.properties.hashed_token, type: "email" });
if (sess?.session) {
  // Cookie format used by @supabase/ssr: base64url-encoded session JSON under sb-<ref>-auth-token.
  const ref = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
  const encoded = "base64-" + Buffer.from(JSON.stringify(sess.session)).toString("base64url");
  r = await hit("/", `sb-${ref}-auth-token=${encoded}`);
  check("stranger with a real session is ejected by proxy", r.status === 307 && r.location?.includes("/auth/signout?reason=not-allowed"), `${r.status} ${r.location}`);
}

// Clean up the stranger account.
const { data: users } = await admin.auth.admin.listUsers({ perPage: 200 });
const s = users.users.find((u) => u.email === stranger);
if (s) await admin.auth.admin.deleteUser(s.id);
check("stranger account removed", !!s);

console.log(results.join("\n"));
process.exit(results.some((l) => l.startsWith("FAIL")) ? 1 : 0);
