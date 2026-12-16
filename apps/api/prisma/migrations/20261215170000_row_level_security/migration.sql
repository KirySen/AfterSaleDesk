-- Defense-in-depth tenant isolation for API transactions.
-- The owner/migration connection bypasses RLS; PrismaService switches each
-- tenant-scoped transaction to the restricted role below.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'aftersale_rls_app') THEN
    CREATE ROLE aftersale_rls_app NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO aftersale_rls_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO aftersale_rls_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO aftersale_rls_app;

DO $$
BEGIN
  EXECUTE format('GRANT aftersale_rls_app TO %I', current_user);
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Grant aftersale_rls_app to % manually before starting the API', current_user;
END
$$;

ALTER TABLE "Tenant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Customer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Order" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Ticket" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TicketMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Attachment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RefreshToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CustomerRefreshToken" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "Tenant"
  USING (id = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK (id = nullif(current_setting('app.tenant_id', true), ''));

CREATE POLICY tenant_isolation ON "User"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), ''));

CREATE POLICY tenant_isolation ON "Customer"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), ''));

CREATE POLICY tenant_isolation ON "Order"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), ''));

CREATE POLICY tenant_isolation ON "Ticket"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), ''));

CREATE POLICY tenant_isolation ON "Attachment"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), ''));

CREATE POLICY tenant_isolation ON "AuditLog"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), ''));

CREATE POLICY tenant_isolation ON "TicketMessage"
  USING (
    EXISTS (
      SELECT 1 FROM "Ticket" t
      WHERE t.id = "TicketMessage"."ticketId"
        AND t."tenantId" = nullif(current_setting('app.tenant_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "Ticket" t
      WHERE t.id = "TicketMessage"."ticketId"
        AND t."tenantId" = nullif(current_setting('app.tenant_id', true), '')
    )
  );

CREATE POLICY tenant_isolation ON "RefreshToken"
  USING (
    EXISTS (
      SELECT 1 FROM "User" u
      WHERE u.id = "RefreshToken"."userId"
        AND u."tenantId" = nullif(current_setting('app.tenant_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "User" u
      WHERE u.id = "RefreshToken"."userId"
        AND u."tenantId" = nullif(current_setting('app.tenant_id', true), '')
    )
  );

CREATE POLICY tenant_isolation ON "CustomerRefreshToken"
  USING (
    EXISTS (
      SELECT 1 FROM "Customer" c
      WHERE c.id = "CustomerRefreshToken"."customerId"
        AND c."tenantId" = nullif(current_setting('app.tenant_id', true), '')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM "Customer" c
      WHERE c.id = "CustomerRefreshToken"."customerId"
        AND c."tenantId" = nullif(current_setting('app.tenant_id', true), '')
    )
  );
