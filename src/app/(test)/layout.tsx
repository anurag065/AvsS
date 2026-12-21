import { requireUser } from "@/lib/auth/session";

// Test screens: signed-in only, no app header. The runner draws its own bar with the timer.
export default async function TestLayout({ children }: { children: React.ReactNode }) {
  await requireUser();
  return <div className="min-h-screen bg-ground text-ink">{children}</div>;
}
