// ALLOWED_EMAILS="a@x.com:Anurag,b@y.com:Shantam"  (the ":Name" part is optional)
export type AllowedUser = { email: string; name: string };

export function allowedUsers(): AllowedUser[] {
  const raw = process.env.ALLOWED_EMAILS ?? "";
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [email, name] = entry.split(":");
      const clean = email.trim().toLowerCase();
      return { email: clean, name: (name ?? "").trim() || clean.split("@")[0] };
    });
}

export function allowedUser(email: string | null | undefined): AllowedUser | null {
  if (!email) return null;
  const target = email.trim().toLowerCase();
  return allowedUsers().find((u) => u.email === target) ?? null;
}

export function isAllowed(email: string | null | undefined): boolean {
  return allowedUser(email) !== null;
}
