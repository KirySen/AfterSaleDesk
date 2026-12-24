/* global require, process */
/* eslint-disable @typescript-eslint/no-require-imports */
const { chromium } = require('playwright');
const { PrismaClient } = require('@prisma/client');
const { config: loadEnv } = require('dotenv');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

loadEnv({ path: 'apps/api/.env' });

const H5_URL = process.env.H5_URL || 'http://127.0.0.1:5173';
const ADMIN_URL = process.env.ADMIN_URL || 'http://127.0.0.1:5174';
const API_URL = process.env.API_URL || 'http://127.0.0.1:3000/api/v1';
const SHOT_DIR = join('docs', 'verification', 'screenshots');
const RECORD = join('docs', 'verification', 'browser-verification.md');

async function waitFor(url, attempts = 40) {
  for (let index = 0; index < attempts; index += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // server is still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function overlaps(a, b) {
  if (!a || !b) return false;
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 1 && y > 1;
}

async function rects(page, selector) {
  return page.locator(selector).evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        text: (node.textContent || '').trim().slice(0, 60),
      };
    }),
  );
}

async function pageOverflow(page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    documentScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    overflow:
      document.documentElement.scrollWidth > window.innerWidth + 1 ||
      document.body.scrollWidth > window.innerWidth + 1,
  }));
}

async function main() {
  await waitFor(`${API_URL}/health`);
  await waitFor(H5_URL);
  await waitFor(`${ADMIN_URL}/login`);
  await mkdir(SHOT_DIR, { recursive: true });

  loadEnv({ path: 'apps/api/.env' });
  const prisma = new PrismaClient();
  const tenant = await prisma.tenant.findUnique({
    where: {
      slug: process.env.E2E_TENANT_SLUG || process.env.SEED_TENANT_SLUG || 'demo-store',
    },
  });
  if (!tenant) throw new Error('Demo tenant not found');
  const tenantId = tenant.id;
  const email = process.env.SEED_ADMIN_EMAIL || 'admin@example.com';
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) throw new Error('SEED_ADMIN_PASSWORD is required');
  const loginResponse = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenantId, email, password }),
  });
  const loginBody = await loginResponse.json();
  const token = loginBody.accessToken;
  const headers = { Authorization: `Bearer ${token}` };
  const customerPhone = process.env.SEED_CUSTOMER_PHONE || '+15555550100';
  const customerPassword = process.env.SEED_CUSTOMER_PASSWORD;
  let customerTokens = null;
  let cartProduct = null;
  if (customerPassword) {
    const customerLogin = await fetch(`${API_URL}/customer/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: customerPhone, password: customerPassword }),
    });
    if (customerLogin.ok) {
      const customerBody = await customerLogin.json();
      customerTokens = {
        accessToken: customerBody.accessToken,
        refreshToken: customerBody.refreshToken,
      };
      const productsResponse = await fetch(
        `${API_URL}/storefront/${tenant.slug}/products?pageSize=50`,
      );
      if (productsResponse.ok) {
        const productBody = await productsResponse.json();
        cartProduct = (productBody.items || []).find(
          (item) =>
            item.id &&
            item.referencePrice !== null &&
            item.referencePrice !== undefined &&
            !['SOLD_OUT', 'INQUIRY'].includes(item.availability),
        );
      }
    }
  }
  const ticketsResponse = await fetch(`${API_URL}/tickets?page=1&pageSize=20`, {
    headers,
  });
  const ticketsBody = await ticketsResponse.json();
  const ticketList = Array.isArray(ticketsBody.items) ? ticketsBody.items : ticketsBody;
  const ticketWithOrder =
    ticketList.find((item) => item.orderId) || ticketList[0];
  if (!ticketWithOrder) throw new Error('No ticket available for detail check');
  await prisma.$disconnect();

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const results = [];
  const failures = [];

  function record(group, viewport, checks) {
    const failed = Object.entries(checks).filter(([, value]) => value === false);
    if (failed.length) {
      failures.push(`${group} @${viewport}: ${failed.map(([key]) => key).join(', ')}`);
    }
    results.push({ group, viewport, checks });
  }

  // H5 checks
  for (const width of [320, 375, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await page.goto(`${H5_URL}/?tenant=demo-store`);
    await page.locator('.hero-card').waitFor({ state: 'visible' });
    await page.waitForTimeout(300);

    const overflow = await pageOverflow(page);
    const header = await page.locator('.mobile-header').boundingBox();
    const brand = await page.locator('.brand-lockup').boundingBox();
    const serviceButton = await page.locator('.header-service').boundingBox();
    const serviceCard = await page.locator('.service-hours-card').boundingBox();
    const cardText = await page
      .locator('.service-hours-card > div')
      .boundingBox();
    const cardButton = await page
      .locator('.service-hours-card .button')
      .boundingBox();
    const productCards = await rects(page, '.product-grid .product-card');
    const productCardOverflow = productCards.some(
      (item) => item.x < -1 || item.x + item.width > width + 1,
    );
    const cardTextOverflow = await page
      .locator('.product-grid .product-card')
      .evaluateAll((cards) =>
        cards.some((card) => {
          const box = card.getBoundingClientRect();
          return Array.from(card.querySelectorAll('*')).some((child) => {
            if (child.closest('.product-visual')) return false;
            const childBox = child.getBoundingClientRect();
            return (
              childBox.width > 0 &&
              childBox.height > 0 &&
              (childBox.left < box.left - 1 || childBox.right > box.right + 1)
            );
          });
        }),
      );

    const homeChecks = {
      noPageOverflow: !overflow.overflow,
      headerWithinViewport:
        Boolean(header) && header.x >= -1 && header.x + header.width <= width + 1,
      brandServiceNoOverlap: !overlaps(brand, serviceButton),
      serviceCardWithinViewport:
        Boolean(serviceCard) &&
        serviceCard.x >= -1 &&
        serviceCard.x + serviceCard.width <= width + 1,
      serviceHoursTextButtonNoOverlap: !overlaps(cardText, cardButton) ||
        (cardButton && cardText && cardButton.y >= cardText.y + cardText.height - 1),
      productCardsWithinViewport: !productCardOverflow,
      productCardContentNoOverflow: !cardTextOverflow,
      brandNameVisible: await page.locator('.brand-copy strong').isVisible(),
      serviceHoursVisible: await page.locator('.service-hours-card > div > p:not(.eyebrow)').isVisible(),
    };
    record('H5 home', width, homeChecks);
    await page.screenshot({
      path: join(SHOT_DIR, `h5-home-${width}.png`),
      fullPage: true,
    });

    // Product detail sheet
    await page.locator('.product-card .inline-title').first().click();
    await page.locator('.product-sheet').waitFor({ state: 'visible' });
    await page.waitForTimeout(200);
    const detailOverflow = await pageOverflow(page);
    const sheetBox = await page.locator('.product-sheet').boundingBox();
    const sheetScroll = await page.locator('.product-sheet-scroll').evaluate((node) => ({
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
    }));
    const detailContentOverflow = await page
      .locator('.product-sheet-scroll')
      .evaluate((scroll) => {
        const bounds = scroll.getBoundingClientRect();
        return Array.from(
          scroll.querySelectorAll(
            '.detail-price-row, .detail-facts dl, .detail-block h1, .detail-tags, .detail-compliance, .product-grid',
          ),
        ).some((node) => {
          const box = node.getBoundingClientRect();
          return box.width > 0 && (box.left < bounds.left - 1 || box.right > bounds.right + 1);
        });
      });
    record('H5 product detail', width, {
      noPageOverflow: !detailOverflow.overflow,
      sheetWithinViewport:
        Boolean(sheetBox) &&
        sheetBox.x >= -1 &&
        sheetBox.x + sheetBox.width <= width + 1,
      sheetNoHorizontalScroll: sheetScroll.scrollWidth <= sheetScroll.clientWidth + 1,
      detailContentWithinSheet: !detailContentOverflow,
      titleVisible: await page.locator('.detail-block h1').isVisible(),
      priceVisible: await page.locator('.detail-price-row strong').isVisible(),
    });
    await page.screenshot({
      path: join(SHOT_DIR, `h5-product-detail-${width}.png`),
    });
    await page.locator('.sheet-header .icon-button').first().click();
    await page.locator('.product-sheet').waitFor({ state: 'hidden' });

    // Service registration form
    await page.locator('.bottom-nav button', { hasText: '服务' }).click();
    await page.locator('.support-login').waitFor({ state: 'visible' });
    await page.getByRole('tab', { name: '邮箱注册' }).click();
    await page.locator('.register-card').waitFor({ state: 'visible' });
    const registerOverflow = await pageOverflow(page);
    const cardBox = await page.locator('.register-card').boundingBox();
    const codeRowChildren = await page
      .locator('.code-row > *')
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return { x: box.x, width: box.width };
        }),
      );
    await page.locator('.code-button').click();
    await page.locator('.field-error').first().waitFor({ state: 'visible' });
    const fieldErrorVisible = await page.locator('.field-error').first().isVisible();
    const fieldErrorBox = await page.locator('.field-error').first().boundingBox();
    record('H5 registration', width, {
      noPageOverflow: !registerOverflow.overflow,
      cardWithinViewport:
        Boolean(cardBox) &&
        cardBox.x >= -1 &&
        cardBox.x + cardBox.width <= width + 1,
      codeRowChildrenWithinViewport: codeRowChildren.every(
        (item) => item.x >= -1 && item.x + item.width <= width + 1,
      ),
      emailFieldErrorVisible: fieldErrorVisible,
      emailFieldErrorWithinViewport:
        Boolean(fieldErrorBox) &&
        fieldErrorBox.x + fieldErrorBox.width <= width + 1,
      sendButtonVisible: await page.locator('.code-button').isVisible(),
      noMerchantIdPrompt: !(await page.locator('body').innerText()).includes('商户 ID'),
    });
    await page.screenshot({
      path: join(SHOT_DIR, `h5-register-${width}.png`),
    });

    if (customerTokens && cartProduct) {
      await fetch(`${API_URL}/storefront/${tenant.slug}/customer/cart`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${customerTokens.accessToken}` },
      });
      await fetch(`${API_URL}/storefront/${tenant.slug}/customer/cart/items`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerTokens.accessToken}`,
        },
        body: JSON.stringify({ productId: cartProduct.id, quantity: 1 }),
      });
      await page.evaluate((tokens) => {
        sessionStorage.setItem(
          'aftersale.customer.access-token',
          tokens.accessToken,
        );
        sessionStorage.setItem(
          'aftersale.customer.refresh-token',
          tokens.refreshToken,
        );
      }, customerTokens);
      await page.goto(`${H5_URL}/?tenant=${tenant.slug}`);
      await page.locator('.hero-card').waitFor({ state: 'visible' });
      await page.locator('.bottom-nav button', { hasText: '购物车' }).click();
      await page.locator('.cart-item').first().waitFor({ state: 'visible' });
      const cartOverflow = await pageOverflow(page);
      const cartItemBox = await page.locator('.cart-item').first().boundingBox();
      const cartSummaryBox = await page.locator('.cart-summary').boundingBox();
      const cartItemWithin = await page
        .locator('.cart-item')
        .evaluateAll((items) =>
          items.every((item) => {
            const box = item.getBoundingClientRect();
            const bounds = item.closest('.cart-view').getBoundingClientRect();
            return box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
          }),
        );
      record('H5 cart', width, {
        noPageOverflow: !cartOverflow.overflow,
        cartItemWithinViewport:
          Boolean(cartItemBox) &&
          cartItemBox.x >= -1 &&
          cartItemBox.x + cartItemBox.width <= width + 1,
        cartItemContentWithinCard: cartItemWithin,
        cartSummaryWithinViewport:
          Boolean(cartSummaryBox) &&
          cartSummaryBox.x >= -1 &&
          cartSummaryBox.x + cartSummaryBox.width <= width + 1,
        summaryVisible: await page.locator('.cart-summary').isVisible(),
        checkoutButtonVisible: await page
          .getByRole('button', { name: '去结算' })
          .isVisible(),
      });
      await page.screenshot({
        path: join(SHOT_DIR, `h5-cart-${width}.png`),
      });
      await page.getByRole('button', { name: '去结算' }).click();
      await page.locator('.checkout-card').waitFor({ state: 'visible' });
      const checkoutOverflow = await pageOverflow(page);
      const checkoutBox = await page.locator('.checkout-card').boundingBox();
      record('H5 checkout', width, {
        noPageOverflow: !checkoutOverflow.overflow,
        checkoutCardWithinViewport:
          Boolean(checkoutBox) &&
          checkoutBox.x >= -1 &&
          checkoutBox.x + checkoutBox.width <= width + 1,
        shippingFieldsVisible: await page
          .getByPlaceholder('收货人姓名')
          .isVisible(),
        submitVisible: await page
          .getByRole('button', { name: '提交订单' })
          .isVisible(),
        noHorizontalScrollInCard: await page
          .locator('.checkout-card')
          .evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
      });
      await page.screenshot({
        path: join(SHOT_DIR, `h5-checkout-${width}.png`),
      });
      await fetch(`${API_URL}/storefront/${tenant.slug}/customer/cart`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${customerTokens.accessToken}` },
      });
    }
    await context.close();
  }

  // Admin checks
  const adminContext = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const adminPage = await adminContext.newPage();
  await adminPage.goto(`${ADMIN_URL}/login`);
  await adminPage
    .getByPlaceholder('输入商户提供的租户 ID')
    .fill(tenantId);
  await adminPage.getByPlaceholder('name@company.com').fill(email);
  await adminPage.getByPlaceholder('输入登录密码').fill(password);
  await adminPage.getByRole('button', { name: /登录工作台/ }).click();
  await adminPage.waitForURL(/\/dashboard|\/tickets/);

  for (const width of [1280, 768, 375]) {
    await adminPage.setViewportSize({ width, height: 900 });
    await adminPage.goto(`${ADMIN_URL}/storefront`);
    await adminPage
      .getByRole('heading', { name: '品牌商城内容' })
      .waitFor({ state: 'visible' });
    await adminPage.waitForTimeout(500);
    const overflow = await pageOverflow(adminPage);
    const fixedButton = await adminPage
      .locator('.el-table__row')
      .first()
      .getByRole('button', { name: '编辑' })
      .boundingBox()
      .catch(() => null);
    const tableCard = await adminPage.locator('.table-card').first().boundingBox();
    record('Admin storefront', width, {
      noPageOverflow: !overflow.overflow,
      tableCardWithinViewport:
        Boolean(tableCard) &&
        tableCard.x >= -1 &&
        tableCard.x + tableCard.width <= width + 1,
      editActionVisibleInViewport:
        Boolean(fixedButton) &&
        fixedButton.x >= -1 &&
        fixedButton.x + fixedButton.width <= width + 1,
      headingVisible: await adminPage
        .getByRole('heading', { name: '品牌商城内容' })
        .isVisible(),
    });
    await adminPage.screenshot({
      path: join(SHOT_DIR, `admin-storefront-${width}.png`),
      fullPage: false,
    });

    await adminPage
      .locator('.el-table__row')
      .first()
      .getByRole('button', { name: '编辑' })
      .click();
    const dialog = adminPage.locator('.el-dialog:visible');
    await dialog.waitFor({ state: 'visible' });
    await adminPage.waitForTimeout(300);
    const dialogBox = await dialog.boundingBox();
    const footerSave = await dialog
      .getByRole('button', { name: '保存' })
      .boundingBox();
    const footerSaveInViewport =
      Boolean(footerSave) &&
      footerSave.x >= -1 &&
      footerSave.x + footerSave.width <= width + 1 &&
      footerSave.y >= -1 &&
      footerSave.y + footerSave.height <= 901;
    const dialogBody = await dialog.locator('.el-dialog__body').evaluate((node) => ({
      scrollHeight: node.scrollHeight,
      clientHeight: node.clientHeight,
      scrollable: node.scrollHeight <= node.clientHeight || getComputedStyle(node).overflowY === 'auto',
    }));
    record('Admin storefront dialog', width, {
      dialogWithinViewport:
        Boolean(dialogBox) &&
        dialogBox.x >= -1 &&
        dialogBox.x + dialogBox.width <= width + 1 &&
        dialogBox.y >= -1 &&
        dialogBox.y + dialogBox.height <= 901,
      footerSaveVisibleInViewport: footerSaveInViewport,
      bodyScrollableWhenNeeded: dialogBody.scrollable,
    });
    await adminPage.screenshot({
      path: join(SHOT_DIR, `admin-storefront-dialog-${width}.png`),
    });
    await dialog.getByRole('button', { name: '取消' }).click();
    await dialog.waitFor({ state: 'hidden' });

    await adminPage.goto(`${ADMIN_URL}/tickets/${ticketWithOrder.id}`);
    await adminPage.locator('.ticket-detail-page').waitFor({ state: 'visible' });
    await adminPage.waitForTimeout(600);
    const ticketOverflow = await pageOverflow(adminPage);
    const heading = await adminPage
      .locator('.ticket-detail-page .page-heading h1')
      .boundingBox();
    const actions = await adminPage
      .locator('.ticket-heading-actions')
      .boundingBox();
    const factsLayout = await adminPage
      .locator('.ticket-detail-facts')
      .evaluate((node) => {
        const bounds = node.getBoundingClientRect();
        const items = Array.from(node.children).map((child) => {
          const box = child.getBoundingClientRect();
          return {
            tag: child.tagName,
            text: (child.textContent || '').trim().slice(0, 40),
            left: box.left,
            right: box.right,
          };
        });
        return {
          boundsLeft: bounds.left,
          boundsRight: bounds.right,
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          items,
        };
      });
    const factsWithinCard = factsLayout.items.every(
      (item) =>
        item.left >= factsLayout.boundsLeft - 1 &&
        item.right <= factsLayout.boundsRight + 1,
    );
    const pickRowIssues = await adminPage
      .locator('.ticket-pick-row')
      .evaluateAll((rows) => {
        return rows.some((row) => {
          const parent = row.closest('.el-card__body');
          if (!parent) return false;
          const bounds = parent.getBoundingClientRect();
          return Array.from(row.children).some((child) => {
            const box = child.getBoundingClientRect();
            return (
              box.width > 0 &&
              box.height > 0 &&
              (box.left < bounds.left - 1 || box.right > bounds.right + 1)
            );
          });
        });
      });
    const tagsVisible = await adminPage
      .locator('.ticket-heading-actions .el-tag')
      .evaluateAll((tags) =>
        tags.every((tag) => {
          const box = tag.getBoundingClientRect();
          return box.width > 0 && box.height > 0;
        }),
      );
    const legacyFactsCount = await adminPage.locator('.detail-facts').count();
    const priorityTag = await adminPage
      .locator('.ticket-heading-actions .el-tag')
      .last()
      .innerText();
    record('Admin ticket detail', width, {
      noPageOverflow: !ticketOverflow.overflow,
      headingActionsNoOverlap: !overlaps(heading, actions),
      headingVisible: Boolean(heading),
      statusAndPriorityVisible: tagsVisible,
      priorityIncludesLabel: /优先级/.test(priorityTag),
      factsWithinCard: factsWithinCard,
      factsNoHorizontalScroll:
        factsLayout.scrollWidth <= factsLayout.clientWidth + 1,
      pickRowsWithinCard: !pickRowIssues,
      ticketScopedFactsClassUsed: legacyFactsCount === 0,
    });
    await adminPage.screenshot({
      path: join(SHOT_DIR, `admin-ticket-detail-${width}.png`),
      fullPage: false,
    });
  }

  await adminContext.close();
  await browser.close();

  const summary = [
    '# 浏览器布局核验记录',
    '',
    '由 `node scripts/browser-visual-check.cjs` 在本地 API + H5 + Admin 运行时生成。',
    '浏览器：系统 Google Chrome（Playwright `channel: chrome`，headless）。',
    '',
    `核验工单：\`${ticketWithOrder.id}\`（${ticketWithOrder.subject}）`,
    '',
    '| 场景 | 视口宽度 | 结果 | 核验项 |',
    '| --- | --- | --- | --- |',
    ...results.map((item) => {
      const checks = Object.entries(item.checks)
        .map(([key, value]) => `${value ? '通过' : '失败'}=${key}`)
        .join('<br>');
      const passed = Object.values(item.checks).every(Boolean);
      return `| ${item.group} | ${item.viewport}px | ${passed ? '通过' : '失败'} | ${checks} |`;
    }),
    '',
    '截图位于 `docs/verification/screenshots/`。',
    '',
  ].join('\n');
  await writeFile(RECORD, summary, 'utf8');

  console.log(
    JSON.stringify(
      {
        results,
        failures,
        screenshots: SHOT_DIR,
        record: RECORD,
      },
      null,
      2,
    ),
  );
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
