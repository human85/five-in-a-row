import { cloudflare } from '@cloudflare/vite-plugin'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  plugins: mode === 'node'
    ? [tanstackStart(), nitro(), react()]
    : [cloudflare({ viteEnvironment: { name: 'ssr' } }), tanstackStart(), react()],
}))
