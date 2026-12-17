import { defineConfig } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const baseURL = 'http://127.0.0.1:5184'
const api = 'http://127.0.0.1:8014'
const python = process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python'
export default defineConfig({
  testDir: './tests/live',
  workers: 1,
  timeout: 90000,
  outputDir: 'live-results',
  use: {
    baseURL,
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    viewport: { width: 1440, height: 960 },
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: python + ' -m uvicorn app.main:app --host 127.0.0.1 --port 8014',
      cwd: '../backend',
      url: api + '/health',
      timeout: 90000,
      env: {
        KAMBAL_DATABASE: join(tmpdir(), randomUUID() + '.sqlite3'),
        KAMBAL_ENVIRONMENT: 'test',
        KAMBAL_ALLOWED_ORIGINS: JSON.stringify([baseURL]),
      },
    },
    {
      command: 'npm run dev -- --port 5184 --strictPort',
      url: baseURL,
      env: { VITE_API_URL: api },
    },
  ],
})
