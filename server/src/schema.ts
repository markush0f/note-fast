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

    -- Normalized note blocks (ordered top-level document blocks with stable IDs)
    CREATE TABLE IF NOT EXISTS user_note_block (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      note_id TEXT NOT NULL,
      parent_id TEXT,
      position INTEGER NOT NULL CHECK (position >= 0),
      block_type TEXT NOT NULL CHECK (block_type IN (
        'paragraph', 'heading', 'bullet_list', 'ordered_list', 'task_list',
        'blockquote', 'code_block', 'horizontal_rule', 'table',
        'attachment', 'spreadsheet', 'chart'
      )),
      props JSONB NOT NULL DEFAULT '{}'::jsonb,
      content JSONB,
      plain_text TEXT NOT NULL DEFAULT '',
      revision INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, note_id) REFERENCES user_note(user_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_note_block_note_pos
      ON user_note_block (user_id, note_id, position);
    CREATE INDEX IF NOT EXISTS idx_user_note_block_user_rev
      ON user_note_block (user_id, revision);
    CREATE INDEX IF NOT EXISTS idx_user_note_block_type
      ON user_note_block (user_id, block_type);

    -- Dedicated spreadsheets table (Univer workbook + preview in native JSONB)
    CREATE TABLE IF NOT EXISTS user_spreadsheet (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      note_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      engine TEXT NOT NULL DEFAULT 'univer',
      engine_version TEXT NOT NULL DEFAULT '1.4.0',
      workbook JSONB NOT NULL,
      preview JSONB NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, note_id) REFERENCES user_note(user_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_spreadsheet_note
      ON user_spreadsheet (user_id, note_id);
    CREATE INDEX IF NOT EXISTS idx_user_spreadsheet_user_rev
      ON user_spreadsheet (user_id, revision);

    -- Dedicated charts table
    CREATE TABLE IF NOT EXISTS user_chart (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      note_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      chart_type TEXT NOT NULL CHECK (chart_type IN ('bar', 'line', 'pie')),
      series JSONB NOT NULL,
      rows JSONB NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, note_id) REFERENCES user_note(user_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_chart_note
      ON user_chart (user_id, note_id);
    CREATE INDEX IF NOT EXISTS idx_user_chart_user_rev
      ON user_chart (user_id, revision);

    -- Dedicated normalized tasks table (derived atomically from note blocks)
    CREATE TABLE IF NOT EXISTS user_task (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      note_id TEXT NOT NULL,
      block_id TEXT,
      position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
      text TEXT NOT NULL,
      checked BOOLEAN NOT NULL DEFAULT FALSE,
      revision INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, id),
      FOREIGN KEY (user_id, note_id) REFERENCES user_note(user_id, id) ON DELETE CASCADE,
      FOREIGN KEY (user_id, block_id) REFERENCES user_note_block(user_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_user_task_note_pos
      ON user_task (user_id, note_id, position);
    CREATE INDEX IF NOT EXISTS idx_user_task_block
      ON user_task (user_id, block_id) WHERE block_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_user_task_open
      ON user_task (user_id, note_id) WHERE checked = FALSE;

    -- Dedicated internal note links table (supports fast backlinks lookup)
    CREATE TABLE IF NOT EXISTS user_note_link (
      user_id TEXT NOT NULL,
      source_note_id TEXT NOT NULL,
      target_note_id TEXT NOT NULL,
      block_id TEXT,
      label TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, source_note_id, target_note_id),
      FOREIGN KEY (user_id, source_note_id) REFERENCES user_note(user_id, id) ON DELETE CASCADE,
      FOREIGN KEY (user_id, block_id) REFERENCES user_note_block(user_id, id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_user_note_link_target
      ON user_note_link (user_id, target_note_id);
    CREATE INDEX IF NOT EXISTS idx_user_note_link_block
      ON user_note_link (user_id, block_id) WHERE block_id IS NOT NULL;

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      theme TEXT,
      editor_spacing TEXT,
      toolbar_position TEXT,
      language TEXT,
      revision INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS language TEXT;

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
