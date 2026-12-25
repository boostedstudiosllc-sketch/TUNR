import { existsSync } from 'node:fs'
import { createApp } from './src/app.js'
import { loadConfig } from './src/config.js'
import { log } from './src/util.js'

function refuse(reason) {
  console.error(`Server did not start. ${reason}`)
  process.exit(1)
}

if (existsSync('.env')) process.loadEnvFile('.env')

let config
let app
try {
  config = loadConfig(process.env)
  app = createApp(config)
} catch (e) {
  refuse(e.message)
}

app.server.on('error', (e) => refuse(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use.` : e.message))
app.server.listen(config.port, config.host, () => {
  app.delivery.start()
  log('started', { url: config.appUrl, mode: config.production ? 'production' : 'development' })
})

let stopping = false
async function stop() {
  if (stopping) return
  stopping = true
  // Longer than the slowest send. Anything cut off here is sent again after the next start.
  setTimeout(() => process.exit(1), 20_000).unref()
  await app.close()
  log('stopped')
  process.exit(0)
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
