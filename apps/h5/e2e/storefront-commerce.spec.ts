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

test('consumer uses cart, checks out, pays and confirms receipt in H5', async ({
  page,
  request,
}) => {
  test.skip(!adminPassword || !customerPassword, 'Seed credentials are required');
  const tenantId = await resolveTenantId();

  const adminLogin = await request.post('/api/v1/auth/login', {
    data: { tenantId, email: adminEmail, password: adminPassword },
  });
  expect(adminLogin.ok()).toBeTruthy();
  const adminToken = ((await adminLogin.json()) as { accessToken: string })
    .accessToken;
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };
  const settings = await request.patch('/api/v1/storefront-admin/settings', {
    headers: adminHeaders,
    data: {
      onlineSalesEnabled: true,
      onlineSalesApprovalRef: 'DEMO-SANDBOX-2026',
      onlineSalesMarket: '本地演示环境',
      shippingFee: 12,
      freeShippingThreshold: 199,
      shippingNotice: '下单后 48 小时内发货，发货后可在订单详情查询物流轨迹。',
    },
  });
  expect(settings.ok()).toBeTruthy();
  const categoriesResponse = await request.get(
    `/api/v1/storefront/${tenantSlug}/categories`,
  );
  expect(categoriesResponse.ok()).toBeTruthy();
  const categories = (await categoriesResponse.json()) as Array<{
    id: string;
  }>;
  expect(categories.length).toBeGreaterThan(0);
  const productSlug = `e2e-safe-item-${Date.now()}`;
  const productName = 'E2E 非烟草家居收纳盒';
  const productResponse = await request.post(
    '/api/v1/storefront-admin/products',
    {
      headers: adminHeaders,
      data: {
        name: productName,
        slug: productSlug,
        categoryId: categories[0].id,
        description: '仅供浏览器回归使用的非烟草商品',
        referencePrice: 39,
        onlineSaleEligible: true,
        stock: 20,
        isFeatured: true,
        sortOrder: 0,
      },
    },
  );
  expect(productResponse.status()).toBe(201);
  const product = (await productResponse.json()) as { id: string };

  try {
    await page.setViewportSize({ width: 375, height: 844 });
    await page.goto(`http://127.0.0.1:5173/?tenant=${tenantSlug}`);
    await expect(page.locator('.hero-card')).toBeVisible();
    await expect(
      page.locator('.bottom-nav button', { hasText: '购物车' }),
    ).toBeVisible();

    await page.locator('.bottom-nav button', { hasText: '服务' }).click();
    await expect(page.locator('.support-login')).toBeVisible();
    await page.getByPlaceholder('注册时使用的手机号').fill(customerPhone);
    await page.getByPlaceholder('输入登录密码').fill(customerPassword);
    await page.locator('.login-card .button.primary').click();
    await expect(page.locator('.workspace')).toBeVisible();
    await page.route('**/api/v1/customer/ai/faq', async (route) => {
      const requestBody = route.request().postDataJSON() as {
        question?: string;
      };
      if (requestBody.question?.includes('暂不可用')) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'AI_NOT_CONFIGURED',
            message: 'FAQ service unavailable',
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          answer: '签收后七天内可提交退货申请 [1]。',
          citations: [
            {
              index: 1,
              id: 'faq-policy-1',
              title: '退货与退款政策',
            },
          ],
          model: 'test-model',
        }),
      });
    });
    await page
      .getByLabel('您想了解什么？')
      .fill('签收后怎么申请退货？');
    await page.getByRole('button', { name: '获取自助建议' }).click();
    const faqAnswer = page.getByRole('region', { name: '自助问答结果' });
    await expect(faqAnswer).toContainText('签收后七天内可提交退货申请');
    await expect(faqAnswer).toContainText('[1] 退货与退款政策');
    await page.getByLabel('您想了解什么？').fill('暂不可用的问题');
    await page.getByRole('button', { name: '获取自助建议' }).click();
    await expect(page.locator('.faq-card').getByRole('alert')).toContainText(
      '暂时无法获取自助答案',
    );

    await page.locator('.bottom-nav button', { hasText: '首页' }).click();
    await expect(page.locator('.hero-card')).toBeVisible();
    const productCard = page
      .locator('.product-grid .product-card')
      .filter({ hasText: productName })
      .first();
    await productCard
      .getByRole('button', { name: '加入收藏' })
      .click();
    await expect(page.locator('.toast')).toContainText('已收藏');
    await page.locator('.bottom-nav button', { hasText: '收藏' }).click();
    await expect(
      page.locator('.favorites-view .product-card').filter({ hasText: productName }),
    ).toBeVisible();
    await page.reload();
    await expect(page.locator('.hero-card')).toBeVisible();
    await page.locator('.bottom-nav button', { hasText: '收藏' }).click();
    await expect(
      page.locator('.favorites-view .product-card').filter({ hasText: productName }),
    ).toBeVisible();
    await page.locator('.bottom-nav button', { hasText: '首页' }).click();
    await expect(page.locator('.hero-card')).toBeVisible();
    const addButton = page
      .locator('.product-grid .product-card')
      .filter({ hasText: productName })
      .getByRole('button', { name: '加入购物车' })
      .first();
    await addButton.scrollIntoViewIfNeeded();
    await addButton.click();
    await expect(page.locator('.toast')).toContainText('已加入购物车');

    await page.locator('.bottom-nav button', { hasText: '购物车' }).click();
    await expect(page.locator('.cart-item')).toHaveCount(1);
    await expect(page.locator('.cart-summary')).toContainText('应付总额');
    const quantityInput = page.locator('.cart-qty-input');
    await expect(quantityInput).toHaveValue('1');

    // Direct quantity input succeeds and exceeds-stock input is rejected
    // immediately, restoring the previous quantity.
    await quantityInput.fill('3');
    await quantityInput.press('Enter');
    await expect(quantityInput).toHaveValue('3');
    await quantityInput.fill('21');
    await quantityInput.press('Enter');
    await expect(page.locator('.toast')).toContainText('库存不足');
    await expect(page.locator('.toast')).toContainText('当前可用 20 件');
    await expect(quantityInput).toHaveValue('3');

    // Lower stock after the cart already holds 3 items. The over-stock item
    // must still be decrementable, while increasing is rejected immediately.
    const stockUpdate = await request.patch(
      `/api/v1/storefront-admin/products/${product.id}`,
      { headers: adminHeaders, data: { stock: 2 } },
    );
    expect(stockUpdate.ok()).toBeTruthy();
    await page.reload();
    await expect(page.locator('.hero-card')).toBeVisible();
    await page.locator('.bottom-nav button', { hasText: '购物车' }).click();
    await expect(page.locator('.cart-item')).toHaveCount(1);
    await expect(page.locator('.cart-unavailable-notice')).toContainText(
      '库存不足',
    );
    await expect(quantityInput).toHaveValue('3');
    await page.getByRole('button', { name: '减少数量' }).click();
    await expect(quantityInput).toHaveValue('2');
    await expect(page.locator('.cart-unavailable-notice')).toHaveCount(0);
    await page.getByRole('button', { name: '增加数量' }).click();
    await expect(page.locator('.toast')).toContainText('库存不足');
    await expect(page.locator('.toast')).toContainText('当前可用 2 件');
    await expect(quantityInput).toHaveValue('2');
    await quantityInput.fill('1');
    await quantityInput.press('Enter');
    await expect(quantityInput).toHaveValue('1');
    await page.screenshot({
      path: resolve(
        __dirname,
        '../../../docs/verification/screenshots/h5-cart-375.png',
      ),
    });

    await page.getByRole('button', { name: '去结算' }).click();
    await expect(page.locator('.checkout-card')).toBeVisible();
    await page.getByPlaceholder('收货人姓名').fill('浏览器验收收货人');
    await page
      .getByPlaceholder('用于配送联系的手机号')
      .fill('+15555550123');
    await page
      .getByPlaceholder('省市区、街道、门牌号')
      .fill('上海市浦东新区测试路 100 号');
    await page.screenshot({
      path: resolve(
        __dirname,
        '../../../docs/verification/screenshots/h5-checkout-375.png',
      ),
    });
    await page.getByRole('button', { name: '提交订单' }).click();
    await expect(page.locator('.order-confirm-card')).toBeVisible();
    await expect(page.locator('.order-confirm-card')).toContainText('待付款');
    await expect(page.locator('.reservation-countdown')).toContainText(
      '剩余付款时间',
    );
    await expect(
      page.getByRole('button', { name: '模拟支付成功' }),
    ).toBeVisible();
    const orderNo = (
      await page.locator('.order-confirm-card .eyebrow').innerText()
    )
      .replace('ORDER', '')
      .trim();
    expect(orderNo).toMatch(/^\d{22}$/);
    const ordersResponse = await request.get(
      `/api/v1/orders?keyword=${encodeURIComponent(orderNo)}`,
      { headers: adminHeaders },
    );
    expect(ordersResponse.ok()).toBeTruthy();
    const ordersBody = (await ordersResponse.json()) as {
      items: Array<{ id: string; orderNo: string; status: string }>;
    };
    const order = ordersBody.items.find((item) => item.orderNo === orderNo);
    expect(order).toBeTruthy();
    expect(order!.status).toBe('PENDING_PAYMENT');
    await page.getByRole('button', { name: '模拟支付成功' }).click();
    await expect(page.locator('.order-confirm-card')).toContainText(
      '支付成功，等待商家发货',
    );
    await expect(
      page.getByRole('button', { name: '模拟支付成功' }),
    ).toBeHidden();

    const shipResponse = await request.post(
      `/api/v1/storefront-admin/orders/${order!.id}/ship`,
      {
        headers: adminHeaders,
        multipart: {
          carrier: '顺丰',
          trackingNo: 'SF-UI-001',
          photos: {
            name: 'parcel.png',
            mimeType: 'image/png',
            buffer: Buffer.from(
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/JkAAAAAASUVORK5CYII=',
              'base64',
            ),
          },
        },
      },
    );
    expect(shipResponse.ok()).toBeTruthy();

    await page.locator('.bottom-nav button', { hasText: '服务' }).click();
    await expect(page.locator('.workspace')).toBeVisible();
    const orderRow = page.locator('.order-row', { hasText: orderNo });
    await expect(orderRow).toBeVisible();
    await expect(orderRow).toContainText('顺丰 SF-UI-001');
    const detailTrigger = orderRow.locator('.order-detail-trigger');
    if ((await detailTrigger.getAttribute('aria-expanded')) === 'true') {
      await detailTrigger.click();
    }
    const triggerGeometry = () =>
      detailTrigger.evaluate((button) => {
        const icon = button.querySelector('.order-detail-chevron')!;
        const buttonBox = button.getBoundingClientRect();
        const iconBox = icon.getBoundingClientRect();
        return {
          width: buttonBox.width,
          iconWidth: iconBox.width,
          iconHeight: iconBox.height,
        };
      });
    const collapsedGeometry = await triggerGeometry();
    await detailTrigger.click();
    const orderDetail = orderRow.locator('.order-detail-panel');
    await expect(orderDetail).toBeVisible();
    const expandedGeometry = await triggerGeometry();
    expect(expandedGeometry.width).toBeCloseTo(collapsedGeometry.width, 1);
    expect(expandedGeometry.iconWidth).toBeCloseTo(collapsedGeometry.iconWidth, 1);
    expect(expandedGeometry.iconHeight).toBeCloseTo(collapsedGeometry.iconHeight, 1);
    await expect(orderDetail).toContainText('订单详情');
    await expect(orderDetail).toContainText('浏览器验收收货人');
    await expect(orderDetail).toContainText('上海市浦东新区测试路 100 号');
    await expect(orderDetail).toContainText('SF-UI-001');
    await expect(orderDetail).toContainText('模拟支付');
    await page.route('**/customer/orders/*/tracking', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          carrier: '顺丰',
          trackingNo: 'SF-UI-001',
          state: '0',
          events: [
            {
              time: '2026-12-24 10:00:00',
              context: '快件已到达派送网点',
              location: '上海市',
              status: '在途',
            },
          ],
        }),
      }),
    );
    await orderDetail.getByRole('button', { name: '查询物流轨迹' }).click();
    await expect(orderDetail.locator('.tracking-events')).toContainText(
      '快件已到达派送网点',
    );
    await expect(orderDetail).toContainText('运输中');
    expect(
      await orderDetail.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).toBeTruthy();
    await page.screenshot({
      path: resolve(
        __dirname,
        '../../../docs/verification/screenshots/h5-order-detail-375.png',
      ),
    });
    await orderDetail.getByRole('button', { name: '确认收货' }).click();
    await expect(page.locator('.notice.success').last()).toContainText(
      '已确认收货',
    );
    await expect(orderDetail).toContainText('已完成');
  } finally {
    const prisma = new PrismaClient();
    try {
      const testOrders = await prisma.order.findMany({
        where: {
          tenantId,
          customerName: '浏览器验收收货人',
          shippingPhone: '+15555550123',
        },
        select: { id: true, customerId: true },
      });
      const orderIds = testOrders.map((item) => item.id);
      if (orderIds.length) {
        await prisma.auditLog.deleteMany({
          where: { tenantId, entityType: 'ORDER', entityId: { in: orderIds } },
        });
        await prisma.payment.deleteMany({
          where: { orderId: { in: orderIds } },
        });
        await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      }
      const customerIds = testOrders
        .map((item) => item.customerId)
        .filter((id): id is string => Boolean(id));
      if (customerIds.length) {
        await prisma.cartItem.deleteMany({
          where: { tenantId, customerId: { in: customerIds } },
        });
      }
      await prisma.product.deleteMany({
        where: { tenantId, slug: productSlug },
      });
    } finally {
      await prisma.$disconnect();
    }
  }
});
