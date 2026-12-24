-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "email" TEXT,
ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CustomerEmailVerification" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'REGISTER',
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "lastSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMP(3),
    "invalidatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerEmailVerification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Customer_tenantId_email_key" ON "Customer"("tenantId", "email");

-- CreateIndex
CREATE INDEX "CustomerEmailVerification_tenantId_email_purpose_createdAt_idx" ON "CustomerEmailVerification"("tenantId", "email", "purpose", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerEmailVerification_tenantId_expiresAt_idx" ON "CustomerEmailVerification"("tenantId", "expiresAt");

-- AddForeignKey
ALTER TABLE "CustomerEmailVerification" ADD CONSTRAINT "CustomerEmailVerification_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row level security for email verification challenges.
GRANT SELECT, INSERT, UPDATE, DELETE ON "CustomerEmailVerification" TO aftersale_rls_app;

ALTER TABLE "CustomerEmailVerification" ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON "CustomerEmailVerification"
  USING ("tenantId" = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenantId" = nullif(current_setting('app.tenant_id', true), ''));
