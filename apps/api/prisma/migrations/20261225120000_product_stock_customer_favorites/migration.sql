-- Add product inventory and account-scoped storefront favorites.
ALTER TABLE "Product" ADD COLUMN "stock" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "CustomerFavorite" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerFavorite_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CustomerFavorite_tenantId_customerId_idx" ON "CustomerFavorite"("tenantId", "customerId");

CREATE UNIQUE INDEX "CustomerFavorite_tenantId_customerId_productId_key" ON "CustomerFavorite"("tenantId", "customerId", "productId");

ALTER TABLE "CustomerFavorite" ADD CONSTRAINT "CustomerFavorite_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerFavorite" ADD CONSTRAINT "CustomerFavorite_tenantId_customerId_fkey" FOREIGN KEY ("tenantId", "customerId") REFERENCES "Customer"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerFavorite" ADD CONSTRAINT "CustomerFavorite_tenantId_productId_fkey" FOREIGN KEY ("tenantId", "productId") REFERENCES "Product"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

GRANT SELECT, INSERT, UPDATE, DELETE ON "CustomerFavorite" TO aftersale_rls_app;

ALTER TABLE "CustomerFavorite" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "CustomerFavorite"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), ''));
