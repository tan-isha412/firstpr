// Browser tests. Locally they use the Edge that comes with Windows (no browser download);
// in CI, GitHub's runner installs Playwright's Chromium (see .github/workflows/ci.yml).
const { defineConfig, devices } = require('@playwright/test');

const API = 'http://localhost:5099';
const WEB = 'http://localhost:5174';

module.exports = defineConfig({
    workers: 1,                           // one shared test database
    fullyParallel: false,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    timeout: 30_000,
    expect: { timeout: 8_000 },
    use: {
        baseURL: WEB,
        trace: 'retain-on-failure',
        ...(process.env.CI ? {} : { channel: process.env.PW_CHANNEL || 'msedge' }),
    },
    projects: [
        { name: 'e2e', testDir: './tests', use: { ...devices['Desktop Chrome'] } },
        { name: 'shots', testDir: './shots' },
    ],
    webServer: [
        { command: 'node e2e-api.js', url: `${API}/health`, reuseExistingServer: false, timeout: 30_000 },
        {
            // The production build, served by vite preview (which uses the same /api proxy)
            command: 'npm --prefix ../client run build && npm --prefix ../client run preview -- --port 5174 --strictPort',
            url: WEB, reuseExistingServer: false, timeout: 120_000,
            env: { VITE_API_PROXY: API },
        },
    ],
});
