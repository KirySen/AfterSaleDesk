ALTER TYPE "PaymentProvider" ADD VALUE 'ALIPAY';

ALTER TABLE "Product"
ADD COLUMN "onlineSaleEligible" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "OrderItem"
ADD COLUMN "productId" TEXT;
