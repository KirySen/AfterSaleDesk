import { test, expect } from '@playwright/test';
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { randomUUID } from 'node:crypto';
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

async function resolveTenantId() {
  if (process.env.E2E_ADMIN_TENANT_ID) return process.env.E2E_ADMIN_TENANT_ID;
  const prisma = new PrismaClient();
  try {
    const tenant = await prisma.tenant.findUnique({
      where: { slug: tenantSlug },
      select: { id: true },
    });
    if (!tenant) {
      throw new Error(`Seed tenant "${tenantSlug}" was not found`);
    }
    return tenant.id;
  } finally {
    await prisma.$disconnect();
  }
}

test('storefront admin edits, deletes and surfaces business errors', async ({
  page,
  request,
}) => {
  test.skip(!adminPassword, 'SEED_ADMIN_PASSWORD is required');
  const suffix = randomUUID().slice(0, 8);
  const tenantId = await resolveTenantId();

  const loginResponse = await request.post('/api/v1/auth/login', {
    data: { tenantId, email: adminEmail, password: adminPassword },
  });
  expect(loginResponse.ok()).toBeTruthy();
  const { accessToken } = (await loginResponse.json()) as {
    accessToken: string;
  };
  const headers = { Authorization: `Bearer ${accessToken}` };

  const categorySlug = `e2e-ui-cat-${suffix}`;
  const productSlug = `e2e-ui-product-${suffix}`;
  const conflictSlug = `e2e-ui-conflict-${suffix}`;
  const productName = `UI 编辑测试商品 ${suffix}`;
  const editedProductName = `UI 已编辑商品 ${suffix}`;
  const categoryName = `UI 分类 ${suffix}`;
  const editedCategoryName = `UI 已编辑分类 ${suffix}`;
  const announcementTitle = `UI 公告 ${suffix}`;
  const editedAnnouncementTitle = `UI 已编辑公告 ${suffix}`;

  const categoryResponse = await request.post(
    '/api/v1/storefront-admin/categories',
    {
      headers,
      data: { name: categoryName, slug: categorySlug, sortOrder: 900 },
    },
  );
  expect(categoryResponse.status()).toBe(201);
  const categoryId = ((await categoryResponse.json()) as { id: string }).id;

  const productResponse = await request.post(
    '/api/v1/storefront-admin/products',
    {
      headers,
      data: {
        name: productName,
        slug: productSlug,
        categoryId,
        description: '浏览器回归测试商品',
        referencePrice: 99,
        sortOrder: 900,
      },
    },
  );
  expect(productResponse.status()).toBe(201);
  const productId = ((await productResponse.json()) as { id: string }).id;

  const conflictResponse = await request.post(
    '/api/v1/storefront-admin/products',
    {
      headers,
      data: {
        name: `UI 冲突占位商品 ${suffix}`,
        slug: conflictSlug,
        categoryId,
        description: '浏览器回归测试占位商品',
        sortOrder: 901,
      },
    },
  );
  expect(conflictResponse.status()).toBe(201);
  const conflictProductId = (
    (await conflictResponse.json()) as { id: string }
  ).id;

  const announcementResponse = await request.post(
    '/api/v1/storefront-admin/announcements',
    {
      headers,
      data: {
        title: announcementTitle,
        content: '浏览器回归测试公告内容',
        sortOrder: 900,
      },
    },
  );
  expect(announcementResponse.status()).toBe(201);
  const announcementId = (
    (await announcementResponse.json()) as { id: string }
  ).id;

  try {
    await test.step('管理员登录并进入品牌商城', async () => {
      await page.goto('/login');
      await page
        .getByPlaceholder('输入商户提供的租户 ID')
        .fill(tenantId);
      await page.getByPlaceholder('name@company.com').fill(adminEmail);
      await page.getByPlaceholder('输入登录密码').fill(adminPassword);
      await page.getByRole('button', { name: /登录工作台/ }).click();
      await page.waitForURL(/\/dashboard|\/tickets/);
      await page.goto('/storefront');
      await expect(
        page.getByRole('heading', { name: '品牌商城内容' }),
      ).toBeVisible();
    });

    async function filterProducts(keyword: string) {
      const filterInput = page.getByPlaceholder('商品名称 / slug / 品牌');
      await filterInput.fill(keyword);
      await page.locator('.filter-card').getByRole('button', { name: '查询' }).click();
    }

    await test.step('商品编辑后刷新仍然保留', async () => {
      await filterProducts(productSlug);
      const row = page.locator('.el-table__row', { hasText: productSlug });
      await expect(row).toBeVisible();
      await row.getByRole('button', { name: '编辑' }).click();
      const dialog = page.locator('.el-dialog:visible');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.el-dialog__title')).toContainText('编辑商品');
      const nameInput = dialog
        .locator('.el-form-item')
        .filter({ hasText: '商品名称' })
        .locator('input')
        .first();
      await nameInput.fill(editedProductName);
      await dialog.getByRole('button', { name: '保存' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('.el-message--success')).toContainText(
        '商品已更新',
      );

      await page.reload();
      await expect(
        page.getByRole('heading', { name: '品牌商城内容' }),
      ).toBeVisible();
      await filterProducts(productSlug);
      await expect(
        page.locator('.el-table__row', { hasText: productSlug }),
      ).toContainText(editedProductName);
    });

    await test.step('Slug 冲突时保留输入并显示靠近表单的错误提示', async () => {
      const row = page.locator('.el-table__row', { hasText: productSlug });
      await row.getByRole('button', { name: '编辑' }).click();
      const dialog = page.locator('.el-dialog:visible');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.el-dialog__title')).toContainText('编辑商品');
      const slugInput = dialog
        .locator('.el-form-item')
        .filter({ hasText: 'Slug（留空自动生成）' })
        .locator('input')
        .first();
      await slugInput.fill(conflictSlug);
      await dialog.getByRole('button', { name: '保存' }).click();
      await expect(dialog.locator('.el-alert--error')).toContainText(
        'Slug 已存在',
      );
      await expect(dialog).toBeVisible();
      await expect(slugInput).toHaveValue(conflictSlug);
      await dialog.getByRole('button', { name: '取消' }).click();
      await expect(dialog).toBeHidden();
    });

    await test.step('分类编辑持久化，分类非空删除有明确提示', async () => {
      await page.locator('.el-tabs__item', { hasText: '分类管理' }).click();
      let row = page.locator('.el-table__row', { hasText: categorySlug });
      await expect(row).toBeVisible();
      await row.getByRole('button', { name: '编辑' }).click();
      const dialog = page.locator('.el-dialog:visible');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.el-dialog__title')).toContainText('编辑分类');
      const nameInput = dialog
        .locator('.el-form-item')
        .filter({ hasText: '分类名称' })
        .locator('input')
        .first();
      await nameInput.fill(editedCategoryName);
      await dialog.getByRole('button', { name: '保存' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('.el-message--success')).toContainText(
        '分类已更新',
      );

      await page.reload();
      await page.locator('.el-tabs__item', { hasText: '分类管理' }).click();
      row = page.locator('.el-table__row', { hasText: categorySlug });
      await expect(row).toContainText(editedCategoryName);

      await row.getByRole('button', { name: '删除' }).click();
      const confirm = page.locator('.el-message-box');
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '删除' }).click();
      await expect(page.locator('.el-message--error').last()).toContainText(
        '先移走或删除',
      );
      await expect(
        page.locator('.el-table__row', { hasText: categorySlug }),
      ).toBeVisible();
    });

    await test.step('删除商品后刷新不再出现', async () => {
      await page.locator('.el-tabs__item', { hasText: '商品管理' }).click();
      await filterProducts(productSlug);
      let row = page.locator('.el-table__row', { hasText: productSlug });
      await expect(row).toBeVisible();
      await row.getByRole('button', { name: '删除' }).click();
      const confirm = page.locator('.el-message-box');
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '删除' }).click();
      await expect(page.locator('.el-message--success')).toContainText(
        '商品已删除',
      );
      await expect(
        page.locator('.el-table__row', { hasText: productSlug }),
      ).toHaveCount(0);

      await page.reload();
      await expect(
        page.getByRole('heading', { name: '品牌商城内容' }),
      ).toBeVisible();
      await filterProducts(productSlug);
      await expect(
        page.locator('.el-table__row', { hasText: productSlug }),
      ).toHaveCount(0);
      row = page.locator('.el-table__row', { hasText: productSlug });
      await expect(row).toHaveCount(0);
    });

    await test.step('公告编辑、删除与刷新一致', async () => {
      await page.locator('.el-tabs__item', { hasText: '公告管理' }).click();
      let row = page.locator('.el-table__row', { hasText: announcementTitle });
      await expect(row).toBeVisible();
      await row.getByRole('button', { name: '编辑' }).click();
      const dialog = page.locator('.el-dialog:visible');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.el-dialog__title')).toContainText('编辑公告');
      const titleInput = dialog
        .locator('.el-form-item')
        .filter({ hasText: '公告标题' })
        .locator('input')
        .first();
      await titleInput.fill(editedAnnouncementTitle);
      await dialog.getByRole('button', { name: '保存' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.locator('.el-message--success')).toContainText(
        '公告已更新',
      );

      await page.reload();
      await page.locator('.el-tabs__item', { hasText: '公告管理' }).click();
      row = page.locator('.el-table__row', {
        hasText: editedAnnouncementTitle,
      });
      await expect(row).toBeVisible();
      await row.getByRole('button', { name: '删除' }).click();
      const confirm = page.locator('.el-message-box');
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: '删除' }).click();
      await expect(page.locator('.el-message--success')).toContainText(
        '公告已删除',
      );
      await expect(
        page.locator('.el-table__row', { hasText: editedAnnouncementTitle }),
      ).toHaveCount(0);

      await page.reload();
      await page.locator('.el-tabs__item', { hasText: '公告管理' }).click();
      await expect(
        page.locator('.el-table__row', { hasText: editedAnnouncementTitle }),
      ).toHaveCount(0);
    });
  } finally {
    await request
      .delete(`/api/v1/storefront-admin/products/${conflictProductId}`, {
        headers,
      })
      .catch(() => undefined);
    await request
      .delete(`/api/v1/storefront-admin/products/${productId}`, { headers })
      .catch(() => undefined);
    await request
      .delete(
        `/api/v1/storefront-admin/announcements/${announcementId}`,
        { headers },
      )
      .catch(() => undefined);
    await request
      .delete(`/api/v1/storefront-admin/categories/${categoryId}`, {
        headers,
      })
      .catch(() => undefined);
  }
});
