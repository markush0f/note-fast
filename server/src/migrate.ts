import { getMigrations } from 'better-auth/db/migration'
import { createAuth } from './auth'
import { loadConfig } from './config'
import { createDatabase } from './database'
import { migrateNotebook } from './schema'
import { backfillAllUsersNotes } from './sync-delta'

const config = loadConfig(process.env)
const database = createDatabase(config.databaseUrl)
try {
  const auth = createAuth(config, database)
  const migrations = await getMigrations(auth.options)
  console.info(`Tablas nuevas: ${migrations.toBeCreated.length}; tablas a actualizar: ${migrations.toBeAdded.length}`)
  await migrations.runMigrations()
  await migrateNotebook(database)
  const migratedNotes = await backfillAllUsersNotes(database)
  console.info(`Esquema actualizado. Notas migradas a bloques y tablas dedicadas: ${migratedNotes}.`)
} finally {
  await database.end()
}
