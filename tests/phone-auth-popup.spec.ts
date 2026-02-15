import { test, expect } from '@playwright/test';

test('Phone Authentication Popup Test', async ({ page }) => {
  await page.goto('/auth/phone');

  await page.click('[data-testid="country-selector-button"]');

  const dialog = page.locator('[role="dialog"]');
  await expect(dialog).toBeVisible();

  await page.screenshot({ path: 'phone-auth-popup.png' });
});
