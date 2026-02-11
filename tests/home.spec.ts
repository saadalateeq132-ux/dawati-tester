import { test, expect } from '@playwright/test';

test('basic test', async ({ page }) => {
  await page.goto('/');
  await page.screenshot({ path: 'home-page.png' });
  await expect(page).toHaveTitle(/dawati-app/);
});
