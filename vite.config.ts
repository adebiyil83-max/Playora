import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
const extraHosts = proc?.env?.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS
  ? proc.env.__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS.split(',').map((s: string) => s.trim()).filter(Boolean)
  : []

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: ['localhost', '127.0.0.1', ...extraHosts],
  },
})
