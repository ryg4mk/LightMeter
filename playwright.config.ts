import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  workers: 2,
  reporter: [['list'], ['json', { outputFile: 'test-results/playwright.json' }]],
  use: { baseURL: 'http://127.0.0.1:4173/LightMeter/', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop-chromium', use: { browserName:'chromium', viewport:{ width:1440,height:1024 } } },
    { name: 'iphone-size-webkit', use: { browserName:'webkit', viewport:{ width:440,height:956 }, screen:{width:440,height:956},
      deviceScaleFactor:2, isMobile:true, hasTouch:true,
      userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1' } },
  ],
  webServer: { command: 'node scripts/serve.mjs --mount LightMeter', url: 'http://127.0.0.1:4173/LightMeter/', reuseExistingServer: false },
});

