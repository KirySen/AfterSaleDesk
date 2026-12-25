import { expect, test } from '@playwright/test';

test('selecting a catalog category reveals and applies its brand filter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://127.0.0.1:5173/?tenant=demo-store');
  await expect(page.locator('.hero-card')).toBeVisible();
  await page.locator('.bottom-nav button', { hasText: '分类' }).click();
  await expect(
    page.getByRole('heading', { name: '全部商品' }),
  ).toBeVisible();

  const categoryChips = page.locator('.catalog-view > .chip-row').first();
  await categoryChips.getByRole('button', { name: '手卷烟丝' }).click();

  const brandFilter = page.getByRole('region', { name: '品牌筛选' });
  await expect(brandFilter).toBeVisible();
  await expect(brandFilter.getByRole('button').nth(1)).toBeVisible();
  const brandChipRow = brandFilter.locator('.brand-chip-row');
  const brandLayout = await brandChipRow.evaluate((element) => {
    const firstChip = element.querySelector<HTMLElement>('.chip');
    return {
      scrollsHorizontally: element.scrollWidth > element.clientWidth + 1,
      wrapsToMultipleRows:
        Boolean(firstChip) && element.clientHeight > firstChip!.offsetHeight + 4,
    };
  });
  expect(brandLayout.scrollsHorizontally).toBeFalsy();
  expect(brandLayout.wrapsToMultipleRows).toBeTruthy();
  const selectedBrand = (
    await brandFilter.getByRole('button').nth(1).innerText()
  ).trim();
  const filteredProductsResponse = page.waitForResponse((response) =>
    response.url().includes('/storefront/demo-store/products?') &&
    response.url().includes('brand='),
  );
  await brandFilter.getByRole('button').nth(1).click();
  const response = await filteredProductsResponse;
  expect(response.ok()).toBeTruthy();

  await expect(
    brandFilter.getByRole('button', { name: selectedBrand }),
  ).toHaveClass(/active/);
  await expect(page.locator('.catalog-view .product-grid .product-card').first())
    .toContainText(selectedBrand);

  await brandFilter.getByRole('button', { name: '全部品牌' }).click();
  await expect(
    page.locator('.catalog-view .product-purchase-hint').first(),
  ).toContainText('当前仅支持咨询');

  await categoryChips
    .getByRole('button', { name: '购物车测试商品' })
    .click();
  const demoCartCard = page
    .locator('.catalog-view .product-card')
    .filter({ hasText: '测试商品 · 帆布收纳袋' });
  await expect(
    demoCartCard.getByRole('button', { name: '加入购物车' }),
  ).toBeVisible();
});
