import { test, expect } from '@playwright/test';

test('Phone Authentication Popup Test', async ({ page }) => {
  await page.goto('/auth/phone');

  // Use the robust testID to click the country code selector
  await page.click('[data-testid="country-selector-button"]');

  // Wait for the popup to become visible and animations to settle
  await page.waitForSelector('[role="dialog"]');
  await page.waitForTimeout(500);

  // Take a screenshot of the popup
  await page.screenshot({ path: 'phone-auth-popup.png' });
});
