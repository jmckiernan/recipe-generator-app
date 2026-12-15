// The Admin pages' titles in the root stack (src/app/_layout.tsx). Kept here so they
// stay English with the rest of Admin (scripts/i18n-scan.ts skips this folder).

export const ADMIN_SCREENS: { name: string; title: string }[] = [
  { name: 'admin/index', title: 'Admin' },
  { name: 'admin/users', title: 'People' },
  { name: 'admin/user/[id]', title: 'Account' },
  { name: 'admin/revenue', title: 'Revenue' },
  { name: 'admin/billing', title: 'Billing' },
  { name: 'admin/plans', title: 'Plans & limits' },
  { name: 'admin/features', title: 'Free & paid' },
  { name: 'admin/invites', title: 'Invites' },
  { name: 'admin/ai', title: 'AI' },
  { name: 'admin/content', title: 'Content' },
  { name: 'admin/bank', title: 'Recipe bank' },
  { name: 'admin/bank/[id]', title: 'Recipe' },
  { name: 'admin/activity', title: 'Activity log' },
  { name: 'admin/guide', title: 'Feature guide' },
];
