import { requireUser } from "@/lib/auth/session";
import { AppHeader } from "@/components/AppHeader";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="min-h-screen bg-ground text-ink">
      <AppHeader displayName={user.displayName} />
      {children}
    </div>
  );
}
