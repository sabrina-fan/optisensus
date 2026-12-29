import { DatabaseSync } from 'node:sqlite'

export function dualSource(path: string, wal = false) {
  const db = new DatabaseSync(path)
  try {
    if (wal) db.exec('PRAGMA journal_mode=WAL')
    db.exec(`CREATE TABLE [canvas_projects](id TEXT,user_id TEXT,project_data TEXT,created_at TEXT,updated_at TEXT,deleted_at TEXT);
 CREATE TABLE [creative_workflows](id TEXT,owner_user_id TEXT,name TEXT,category TEXT,description TEXT,data TEXT,created_at TEXT,updated_at TEXT);
 CREATE TABLE [user_configs](user_id TEXT,asset_data TEXT);`)
    for (const user of ['other', 'chosen']) {
      const nodes = [
        {
          id: 'node',
          type: 'text',
          title: 'synthetic',
          position: { x: 0, y: 0 },
          width: 280,
          height: 160,
          metadata: { content: user },
        },
      ]
      const assets = [
        { kind: 'text', title: 'synthetic', data: { content: 'private-' + user } },
        { kind: 'video', title: 'missing', data: { storageKey: 'absent' } },
      ]
      db.prepare("INSERT INTO [canvas_projects] VALUES ('same',?,?,NULL,NULL,NULL)").run(
        user,
        JSON.stringify({ nodes }),
      )
      db.prepare('INSERT INTO [user_configs] VALUES (?,?)').run(user, JSON.stringify({ assets }))
    }
  } finally {
    db.close()
  }
}
