import { test, expect } from '@playwright/test';

test('Phone Authentication Screen Test', async ({ page }) => {
  await page.goto('/auth/phone');
  // Wait for animations to settle
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'phone-auth-screen.png' });
});
