// Which coachings can be picked for a new paper. Keyed by the slug in the coachings table.
// Unlocking a coaching is a one-line change here; unknown slugs are locked.
const COACHING_CONFIG: Record<string, { enabled: boolean }> = {
  "forum-ias": { enabled: true },
  "vision-ias": { enabled: false },
  "vajiram-ravi": { enabled: false },
};

export function isCoachingEnabled(slug: string | null | undefined): boolean {
  if (!slug) return false;
  return COACHING_CONFIG[slug]?.enabled === true;
}
