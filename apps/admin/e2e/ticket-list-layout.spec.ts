import { expect, test } from '@playwright/test';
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

test('ticket list keeps typography consistent and table within its card', async ({
  page,
}) => {
  test.skip(!adminPassword, 'Seed admin credentials are required');
  const tenantId = await resolveTenantId();
  await page.goto('/login');
  await page.getByPlaceholder('输入商户提供的租户 ID').fill(tenantId);
  await page.getByPlaceholder('name@company.com').fill(adminEmail);
  await page.getByPlaceholder('输入登录密码').fill(adminPassword);
  await page.getByRole('button', { name: /登录工作台/ }).click();
  await page.waitForURL(/\/dashboard|\/tickets/);
  await page.goto('/tickets');
  await expect(page.getByRole('heading', { name: '售后工单' })).toBeVisible();

  for (const width of [1280, 960]) {
    await page.setViewportSize({ width, height: 900 });
    const metrics = await page.locator('.ticket-list-page').evaluate((root) => {
      const table = root.querySelector<HTMLElement>('.el-table')!;
      const selectors = [
        '.page-heading .el-button',
        '.filter-row .el-select',
        '.filter-row .el-button',
        '.el-table th.el-table__cell',
        '.el-table td.el-table__cell',
      ];
      return {
        tableWidth: table.clientWidth,
        tableScrollWidth: table.scrollWidth,
        fontSizes: selectors.map((selector) => {
          const element = root.querySelector<HTMLElement>(selector);
          return element ? getComputedStyle(element).fontSize : null;
        }),
      };
    });
    expect(metrics.tableScrollWidth).toBeLessThanOrEqual(
      metrics.tableWidth + 1,
    );
    expect(new Set(metrics.fontSizes)).toEqual(new Set(['14px']));
  }
});
