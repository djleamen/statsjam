import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { apiKeyFromEnv, createSportradarHandler } from './server/sportradar-proxy.js'

// In development the same proxy the production server uses (server/index.js)
// runs as Vite middleware, so the API key stays on the server in both modes.
const sportradarProxy = (apiKey) => ({
  name: 'sportradar-proxy',
  configureServer(server) {
    const handler = createSportradarHandler({ apiKey })
    server.middlewares.use('/api/sportradar', (req, res, next) => {
      console.log('Sportradar:', req.method, req.url.split('?')[0])
      handler(req, res).catch(next)
    })
  },
})

export default defineConfig(({ mode }) => {
  // Prefix '' loads every variable from .env, not only VITE_ ones; this runs in
  // Node and none of it is exposed to the client.
  const apiKey = apiKeyFromEnv({ ...loadEnv(mode, process.cwd(), ''), ...process.env })
  return {
    plugins: [react(), sportradarProxy(apiKey)],
  }
})
