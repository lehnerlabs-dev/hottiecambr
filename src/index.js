import 'dotenv/config'
import { buildApp } from './app.js'

// TODO: wire up db in Task 2 (openDb + runMigrations from src/db/index.js)

const app = buildApp({ logger: true })

app.listen({ port: Number(process.env.PORT || 3000), host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exit(1)
})
