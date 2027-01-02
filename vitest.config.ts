import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // Tests use an in-memory Postgres. This address goes nowhere, so a test can
    // never reach the database in .env. Without Bird's keys, no test can send a text.
    env: {
      DATABASE_URL: 'postgresql://test@127.0.0.1:1/test',
      BLOB_READ_WRITE_TOKEN: '',
      VERCEL: '',
      VERCEL_ENV: '',
      SITE_STAGE: '',
      APP_URL: '',
      BIRD_API_KEY: '',
      BIRD_WEBHOOK_SECRET: '',
      LIVE_SMS_ENABLED: '',
      TEXTING_TEST_NUMBERS: '',
      CRON_SECRET: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      CONNECTION_ENCRYPTION_KEY: '',
      SITE_OWNER_EMAIL: '',
      RESEND_API_KEY: '',
      MAIL_FROM: '',
    },
  },
})
