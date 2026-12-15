// Admin → Overview: how the app is doing, and a way into every section. Only
// accounts in app_admins see any of it (src/components/admin/AdminPage.tsx); the
// database and server refuse everyone else on their own.

import { AdminStatsSection } from '../../components/AdminStats';
import { ADMIN_SECTIONS, AdminPage } from '../../components/admin/AdminPage';
import { Grid, LinkCard, useGridColumns } from '../../components/layout';

export default function AdminOverview() {
  const columns = useGridColumns(1, 2);
  return (
    <AdminPage title="Admin">
      <AdminStatsSection />
      <Grid columns={columns} gap={12}>
        {ADMIN_SECTIONS.filter((s) => s.path !== '/admin').map((s) => (
          <LinkCard key={s.path} href={s.href} title={s.label} body={s.what} style={{ flex: 1 }} />
        ))}
      </Grid>
    </AdminPage>
  );
}
