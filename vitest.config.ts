process.env.TZ = 'Asia/Manila'

import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    env: {
      TZ: 'Asia/Manila',
    },
    include: ['src/**/*.test.ts'],
  },
})
