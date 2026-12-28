import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './frontend/tests/browser',
  workers: 1,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  reporter: [['list'], ['json', { outputFile: 'test-results/browser-results.json' }]],
  use: { browserName: 'chromium', baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure' },
  webServer: [{
    command: 'npm run dev:test',
    url: 'http://127.0.0.1:4173/frontend/tests/browser-harness/',
    reuseExistingServer: false,
    timeout: 20_000,
  }, {
    command: 'npm run backend',
    env: { MUSCLERING_TEST: '1', OPENAI_API_KEY: '', OPENAI_MODEL: '', DEEPSEEK_API_KEY: '', DEEPSEEK_MODEL: '' },
    url: 'http://127.0.0.1:8000/api/v1/health',
    reuseExistingServer: false,
    timeout: 20_000,
  }],
});
