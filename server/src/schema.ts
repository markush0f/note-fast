import type { Pool } from 'pg'

export async function migrateNotebook(database: Pick<Pool, 'query'>) {
  await database.query(`
    CREATE TABLE IF NOT EXISTS user_workspace (
      user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE user_workspace ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 0;

    CREATE TABLE IF NOT EXISTS user_notebook (
      user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      icon TEXT,
      deleted_at TIMESTAMPTZ,
      revision INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_notebook_user_rev
      ON user_notebook (user_id, revision);

    CREATE TABLE IF NOT EXISTS user_note (
      user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      notebook_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      content_md TEXT NOT NULL DEFAULT '',
      favorite BOOLEAN NOT NULL DEFAULT FALSE,
      icon TEXT,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      deleted_at TIMESTAMPTZ,
      revision INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (user_id, id)
    );
    ALTER TABLE user_note ADD COLUMN IF NOT EXISTS content_md TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS idx_user_note_user_rev
      ON user_note (user_id, revision);
    CREATE INDEX IF NOT EXISTS idx_user_note_active_notebook
      ON user_note (user_id, notebook_id) WHERE deleted_at IS NULL;

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      theme TEXT,
      editor_spacing TEXT,
      toolbar_position TEXT,
      revision INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_file (
      user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      media_type TEXT NOT NULL,
      content BYTEA,
      PRIMARY KEY (user_id, id)
    );
    ALTER TABLE user_file ADD COLUMN IF NOT EXISTS unreferenced_since TIMESTAMPTZ;
    ALTER TABLE user_file ADD COLUMN IF NOT EXISTS size_bytes INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE user_file ADD COLUMN IF NOT EXISTS storage_key TEXT;
    ALTER TABLE user_file ALTER COLUMN content DROP NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_user_file_unreferenced
      ON user_file (user_id, unreferenced_since) WHERE unreferenced_since IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_user_file_user_lower_id
      ON user_file (user_id, lower(id));

    CREATE TABLE IF NOT EXISTS user_chatgpt (
      user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      credential TEXT NOT NULL
    );
  `)
}
