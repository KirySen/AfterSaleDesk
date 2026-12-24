# 浏览器布局核验记录

由 `node scripts/browser-visual-check.cjs` 在本地 API + H5 + Admin 运行时生成。
浏览器：系统 Google Chrome（Playwright `channel: chrome`，headless）。

核验工单：`cmy09pfgs000zkn01puhuma6x`（验收：订单关联售后流程）

| 场景 | 视口宽度 | 结果 | 核验项 |
| --- | --- | --- | --- |
| H5 home | 320px | 通过 | 通过=noPageOverflow<br>通过=headerWithinViewport<br>通过=brandServiceNoOverlap<br>通过=serviceCardWithinViewport<br>通过=serviceHoursTextButtonNoOverlap<br>通过=productCardsWithinViewport<br>通过=productCardContentNoOverflow<br>通过=brandNameVisible<br>通过=serviceHoursVisible |
| H5 product detail | 320px | 通过 | 通过=noPageOverflow<br>通过=sheetWithinViewport<br>通过=sheetNoHorizontalScroll<br>通过=detailContentWithinSheet<br>通过=titleVisible<br>通过=priceVisible |
| H5 registration | 320px | 通过 | 通过=noPageOverflow<br>通过=cardWithinViewport<br>通过=codeRowChildrenWithinViewport<br>通过=emailFieldErrorVisible<br>通过=emailFieldErrorWithinViewport<br>通过=sendButtonVisible<br>通过=noMerchantIdPrompt |
| H5 cart | 320px | 通过 | 通过=noPageOverflow<br>通过=cartItemWithinViewport<br>通过=cartItemContentWithinCard<br>通过=cartSummaryWithinViewport<br>通过=summaryVisible<br>通过=checkoutButtonVisible |
| H5 checkout | 320px | 通过 | 通过=noPageOverflow<br>通过=checkoutCardWithinViewport<br>通过=shippingFieldsVisible<br>通过=submitVisible<br>通过=noHorizontalScrollInCard |
| H5 home | 375px | 通过 | 通过=noPageOverflow<br>通过=headerWithinViewport<br>通过=brandServiceNoOverlap<br>通过=serviceCardWithinViewport<br>通过=serviceHoursTextButtonNoOverlap<br>通过=productCardsWithinViewport<br>通过=productCardContentNoOverflow<br>通过=brandNameVisible<br>通过=serviceHoursVisible |
| H5 product detail | 375px | 通过 | 通过=noPageOverflow<br>通过=sheetWithinViewport<br>通过=sheetNoHorizontalScroll<br>通过=detailContentWithinSheet<br>通过=titleVisible<br>通过=priceVisible |
| H5 registration | 375px | 通过 | 通过=noPageOverflow<br>通过=cardWithinViewport<br>通过=codeRowChildrenWithinViewport<br>通过=emailFieldErrorVisible<br>通过=emailFieldErrorWithinViewport<br>通过=sendButtonVisible<br>通过=noMerchantIdPrompt |
| H5 cart | 375px | 通过 | 通过=noPageOverflow<br>通过=cartItemWithinViewport<br>通过=cartItemContentWithinCard<br>通过=cartSummaryWithinViewport<br>通过=summaryVisible<br>通过=checkoutButtonVisible |
| H5 checkout | 375px | 通过 | 通过=noPageOverflow<br>通过=checkoutCardWithinViewport<br>通过=shippingFieldsVisible<br>通过=submitVisible<br>通过=noHorizontalScrollInCard |
| H5 home | 430px | 通过 | 通过=noPageOverflow<br>通过=headerWithinViewport<br>通过=brandServiceNoOverlap<br>通过=serviceCardWithinViewport<br>通过=serviceHoursTextButtonNoOverlap<br>通过=productCardsWithinViewport<br>通过=productCardContentNoOverflow<br>通过=brandNameVisible<br>通过=serviceHoursVisible |
| H5 product detail | 430px | 通过 | 通过=noPageOverflow<br>通过=sheetWithinViewport<br>通过=sheetNoHorizontalScroll<br>通过=detailContentWithinSheet<br>通过=titleVisible<br>通过=priceVisible |
| H5 registration | 430px | 通过 | 通过=noPageOverflow<br>通过=cardWithinViewport<br>通过=codeRowChildrenWithinViewport<br>通过=emailFieldErrorVisible<br>通过=emailFieldErrorWithinViewport<br>通过=sendButtonVisible<br>通过=noMerchantIdPrompt |
| H5 cart | 430px | 通过 | 通过=noPageOverflow<br>通过=cartItemWithinViewport<br>通过=cartItemContentWithinCard<br>通过=cartSummaryWithinViewport<br>通过=summaryVisible<br>通过=checkoutButtonVisible |
| H5 checkout | 430px | 通过 | 通过=noPageOverflow<br>通过=checkoutCardWithinViewport<br>通过=shippingFieldsVisible<br>通过=submitVisible<br>通过=noHorizontalScrollInCard |
| Admin storefront | 1280px | 通过 | 通过=noPageOverflow<br>通过=tableCardWithinViewport<br>通过=editActionVisibleInViewport<br>通过=headingVisible |
| Admin storefront dialog | 1280px | 通过 | 通过=dialogWithinViewport<br>通过=footerSaveVisibleInViewport<br>通过=bodyScrollableWhenNeeded |
| Admin ticket detail | 1280px | 通过 | 通过=noPageOverflow<br>通过=headingActionsNoOverlap<br>通过=headingVisible<br>通过=statusAndPriorityVisible<br>通过=priorityIncludesLabel<br>通过=factsWithinCard<br>通过=factsNoHorizontalScroll<br>通过=pickRowsWithinCard<br>通过=ticketScopedFactsClassUsed |
| Admin storefront | 768px | 通过 | 通过=noPageOverflow<br>通过=tableCardWithinViewport<br>通过=editActionVisibleInViewport<br>通过=headingVisible |
| Admin storefront dialog | 768px | 通过 | 通过=dialogWithinViewport<br>通过=footerSaveVisibleInViewport<br>通过=bodyScrollableWhenNeeded |
| Admin ticket detail | 768px | 通过 | 通过=noPageOverflow<br>通过=headingActionsNoOverlap<br>通过=headingVisible<br>通过=statusAndPriorityVisible<br>通过=priorityIncludesLabel<br>通过=factsWithinCard<br>通过=factsNoHorizontalScroll<br>通过=pickRowsWithinCard<br>通过=ticketScopedFactsClassUsed |
| Admin storefront | 375px | 通过 | 通过=noPageOverflow<br>通过=tableCardWithinViewport<br>通过=editActionVisibleInViewport<br>通过=headingVisible |
| Admin storefront dialog | 375px | 通过 | 通过=dialogWithinViewport<br>通过=footerSaveVisibleInViewport<br>通过=bodyScrollableWhenNeeded |
| Admin ticket detail | 375px | 通过 | 通过=noPageOverflow<br>通过=headingActionsNoOverlap<br>通过=headingVisible<br>通过=statusAndPriorityVisible<br>通过=priorityIncludesLabel<br>通过=factsWithinCard<br>通过=factsNoHorizontalScroll<br>通过=pickRowsWithinCard<br>通过=ticketScopedFactsClassUsed |

截图位于 `docs/verification/screenshots/`。
