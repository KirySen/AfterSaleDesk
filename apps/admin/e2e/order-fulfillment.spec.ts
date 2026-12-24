import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';

loadEnv({ path: resolve(__dirname, '../../../apps/api/.env') });

const tenantSlug =
  process.env.E2E_TENANT_SLUG ?? process.env.SEED_TENANT_SLUG ?? 'demo-store';
const adminEmail =
  process.env.E2E_ADMIN_EMAIL ??
  process.env.SEED_ADMIN_EMAIL ??
  'admin@example.com';
const adminPassword =
  process.env.E2E_ADMIN_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? '';
const customerPhone =
  process.env.E2E_CUSTOMER_PHONE ??
  process.env.SEED_CUSTOMER_PHONE ??
  '+15555550100';
const customerPassword =
  process.env.E2E_CUSTOMER_PASSWORD ??
  process.env.SEED_CUSTOMER_PASSWORD ??
  '';

async function resolveTenantId() {
  if (process.env.E2E_ADMIN_TENANT_ID) return process.env.E2E_ADMIN_TENANT_ID;
  const prisma = new PrismaClient();
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug },
      select: { id: true },
    });
    if (!tenant) throw new Error(`Seed tenant "${tenantSlug}" was not found`);
    return tenant.id;
  } finally {
    await prisma.$disconnect();
  }
}

test('admin ships and refunds a storefront online order from order detail', async ({
  page,
  request,
}) => {
  test.skip(!adminPassword || !customerPassword, 'Seed credentials are required');
  const tenantId = await resolveTenantId();

  const adminLoginResponse = await request.post('/api/v1/auth/login', {
    data: { tenantId, email: adminEmail, password: adminPassword },
  });
  expect(adminLoginResponse.ok()).toBeTruthy();
  const adminToken = (
    (await adminLoginResponse.json()) as { accessToken: string }
  ).accessToken;
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };

  const settings = await request.patch('/api/v1/storefront-admin/settings', {
    headers: adminHeaders,
    data: {
      onlineSalesEnabled: true,
      onlineSalesApprovalRef: 'DEMO-SANDBOX-2026',
      onlineSalesMarket: '本地演示环境',
      shippingFee: 12,
      freeShippingThreshold: 199,
      shippingNotice: '下单后 48 小时内发货，发货后可在订单详情查看物流单号。',
    },
  });
  expect(settings.ok()).toBeTruthy();

  const customerLogin = await request.post('/api/v1/customer/auth/login', {
    data: { phone: customerPhone, password: customerPassword },
  });
  expect(customerLogin.ok()).toBeTruthy();
  const customerToken = (
    (await customerLogin.json()) as { accessToken: string }
  ).accessToken;
  const customerHeaders = { Authorization: `Bearer ${customerToken}` };

  const categoriesResponse = await request.get(
    `/api/v1/storefront/${tenantSlug}/categories`,
  );
  expect(categoriesResponse.ok()).toBeTruthy();
  const categories = (await categoriesResponse.json()) as Array<{
    id: string;
  }>;
  expect(categories.length).toBeGreaterThan(0);
  const productSlug = `e2e-order-safe-item-${Date.now()}`;
  const productResponse = await request.post(
    '/api/v1/storefront-admin/products',
    {
      headers: adminHeaders,
      data: {
        name: 'E2E 非烟草家居收纳盒',
        slug: productSlug,
        categoryId: categories[0].id,
        description: '仅供浏览器回归使用的非烟草商品',
        referencePrice: 39,
        onlineSaleEligible: true,
        isActive: true,
      },
    },
  );
  expect(productResponse.status()).toBe(201);
  const product = (await productResponse.json()) as { id: string };

  await request.delete(`/api/v1/storefront/${tenantSlug}/customer/cart`, {
    headers: customerHeaders,
  });
  const addCart = await request.post(
    `/api/v1/storefront/${tenantSlug}/customer/cart/items`,
    {
      headers: customerHeaders,
      data: { productId: product.id, quantity: 1 },
    },
  );
  expect(addCart.ok()).toBeTruthy();
  const orderResponse = await request.post(
    `/api/v1/storefront/${tenantSlug}/customer/orders`,
    {
      headers: customerHeaders,
      data: {
        shippingName: '后台验收收货人',
        shippingPhone: '+15555550124',
        shippingAddress: '上海市徐汇区验收路 88 号',
      },
    },
  );
  expect(orderResponse.status()).toBe(201);
  const order = (await orderResponse.json()) as {
    id: string;
    orderNo: string;
    status: string;
  };
  expect(order.status).toBe('PENDING_CONFIRMATION');

  try {
    await page.goto('/login');
    await page.getByPlaceholder('输入商户提供的租户 ID').fill(tenantId);
    await page.getByPlaceholder('name@company.com').fill(adminEmail);
    await page.getByPlaceholder('输入登录密码').fill(adminPassword);
    await page.getByRole('button', { name: /登录工作台/ }).click();
    await page.waitForURL(/\/dashboard|\/tickets/);

    await page.goto('/orders');
    const pendingOrderRow = page
      .locator('.el-table__row')
      .filter({ hasText: order.orderNo });
    await expect(pendingOrderRow).toContainText('待客服确认');
    await pendingOrderRow
      .getByRole('button', { name: '确认并通知付款' })
      .click();
    const listConfirmation = page.locator('.el-message-box');
    await expect(listConfirmation).toBeVisible();
    await listConfirmation
      .getByRole('button', { name: '确认并通知付款' })
      .click();
    await expect(page.locator('.el-message--success')).toContainText(
      '买家现在可以付款',
    );
    await expect(pendingOrderRow).toContainText('待付款');

    await page.goto(`/orders/${order.id}`);
    await expect(page.getByText('线上订单、支付与配送')).toBeVisible();
    await expect(page.locator('.detail-heading-actions')).toContainText(
      '待付款',
    );

    const intent = await request.post(
      `/api/v1/storefront/${tenantSlug}/customer/orders/${order.id}/payments`,
      { headers: customerHeaders },
    );
    expect(intent.ok()).toBeTruthy();
    const payment = ((await intent.json()) as { payment: { id: string } }).payment;
    const paid = await request.post(
      `/api/v1/storefront/${tenantSlug}/customer/orders/${order.id}/payments/${payment.id}/confirm`,
      { headers: customerHeaders, data: { outcome: 'SUCCESS' } },
    );
    expect(paid.ok()).toBeTruthy();
    await page.reload();
    await expect(page.locator('.detail-heading-actions')).toContainText(
      '已付款',
    );

    await page.goto('/orders');
    const paidOrderRow = page
      .locator('.el-table__row')
      .filter({ hasText: order.orderNo });
    await paidOrderRow.getByRole('button', { name: '发货', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/orders/${order.id}$`));
    await page.getByPlaceholder('物流公司，例如：顺丰').fill('中通');
    await page.getByPlaceholder('物流单号').fill('ZT-ADMIN-001');
    await page.locator('input[aria-label="上传发货照片"]').setInputFiles({
      name: 'parcel.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/JkAAAAAASUVORK5CYII=',
        'base64',
      ),
    });
    await expect(
      page.getByAltText('待上传发货照片 parcel.png'),
    ).toBeVisible();
    await page.getByAltText('待上传发货照片 parcel.png').click();
    await expect(page.locator('.el-image-viewer__wrapper')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '发货', exact: true }).click();
    await expect(page.locator('.el-message--success')).toContainText(
      '订单已发货',
    );
    await expect(page.locator('.detail-heading-actions')).toContainText(
      '已发货',
    );
    await expect(page.getByText('中通', { exact: true })).toBeVisible();
    await expect(page.getByText('ZT-ADMIN-001', { exact: true })).toBeVisible();
    await expect(page.getByAltText('发货照片 1')).toBeVisible();
    await page.getByAltText('发货照片 1').click();
    await expect(page.locator('.el-image-viewer__wrapper')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: '发起退款' }).click();
    const confirm = page.locator('.el-message-box');
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: '确认退款' }).click();
    await expect(page.locator('.el-message--success').last()).toContainText(
      '订单已退款',
    );
    await expect(page.locator('.detail-heading-actions')).toContainText(
      '已退款',
    );
    await expect(page.locator('.commerce-payment-list')).toContainText(
      '已退款',
    );
  } finally {
    const prisma = new PrismaClient();
    try {
      await prisma.auditLog.deleteMany({
        where: { tenantId, entityType: 'ORDER', entityId: order.id },
      });
      await prisma.payment.deleteMany({ where: { orderId: order.id } });
      await prisma.order.deleteMany({ where: { id: order.id } });
      await prisma.product.deleteMany({
        where: { tenantId, slug: productSlug },
      });
      await request.delete(`/api/v1/storefront/${tenantSlug}/customer/cart`, {
        headers: customerHeaders,
      });
    } finally {
      await prisma.$disconnect();
    }
  }
});
