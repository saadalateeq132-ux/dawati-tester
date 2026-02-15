import { test, expect } from '@playwright/test';

test('Phone Authentication Screen Test', async ({ page }) => {
  await page.goto('/auth/phone');

  const countrySelector = page.locator('[data-testid="country-selector-button"]');
  await expect(countrySelector).toBeVisible();

  await page.screenshot({ path: 'phone-auth-screen.png' });
});
