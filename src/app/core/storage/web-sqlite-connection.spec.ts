import { BrowserStorageLike, WEB_SQLITE_STORAGE_KEY, WebSQLiteConnection } from './web-sqlite-connection';

function createMemoryStorage(): BrowserStorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
  };
}

describe('WebSQLiteConnection', () => {
  it('handles category CRUD and case-insensitive duplicate checks', async () => {
    const db = new WebSQLiteConnection(createMemoryStorage());

    const inserted = await db.run(
      'INSERT INTO categories (id, name, created_at) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = ? COLLATE NOCASE)',
      ['c1', 'Work', '2026-12-14T10:00:00.000Z', 'Work'],
    );
    const duplicate = await db.run(
      'INSERT INTO categories (id, name, created_at) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = ? COLLATE NOCASE)',
      ['c2', 'work', '2026-12-14T10:01:00.000Z', 'work'],
    );
    await db.run(
      'INSERT INTO categories (id, name, created_at) SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = ? COLLATE NOCASE)',
      ['c3', 'Personal', '2026-12-14T10:02:00.000Z', 'Personal'],
    );

    expect(inserted.changes?.changes).toBe(1);
    expect(duplicate.changes?.changes).toBe(0);
    expect((await db.query('SELECT id, name, created_at FROM categories ORDER BY created_at DESC')).values).toEqual([
      { id: 'c3', name: 'Personal', created_at: '2026-12-14T10:02:00.000Z' },
      { id: 'c1', name: 'Work', created_at: '2026-12-14T10:00:00.000Z' },
    ]);

    const blockedRename = await db.run(
      'UPDATE categories SET name = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM categories WHERE name = ? COLLATE NOCASE AND id <> ?)',
      ['WORK', 'c3', 'WORK', 'c3'],
    );
    const validRename = await db.run(
      'UPDATE categories SET name = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM categories WHERE name = ? COLLATE NOCASE AND id <> ?)',
      ['Home', 'c3', 'Home', 'c3'],
    );

    expect(blockedRename.changes?.changes).toBe(0);
    expect(validRename.changes?.changes).toBe(1);
    expect((await db.query('SELECT id, name, created_at FROM categories WHERE id = ?', ['c3'])).values?.[0]?.['name']).toBe('Home');

    await db.run('DELETE FROM categories WHERE id = ?', ['c3']);
    expect((await db.query('SELECT COUNT(*) as count FROM categories WHERE id = ?', ['c3'])).values).toEqual([{ count: 0 }]);
  });

  it('handles task CRUD, category filtering, dynamic updates, and completion toggling', async () => {
    const db = new WebSQLiteConnection(createMemoryStorage());

    await db.run(
      'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date, reminder_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ['t1', 'First', 0, 'c1', '2026-12-14T10:00:00.000Z', 'medium', '2026-12-15', null],
    );
    await db.run(
      'INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date, reminder_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ['t2', 'Second', 0, null, '2026-12-14T10:05:00.000Z', 'high', null, null],
    );

    const allTasks = await db.query(
      'SELECT id, title, completed, category_id, created_at, priority, due_date, reminder_at FROM tasks ORDER BY created_at DESC',
    );
    const categorized = await db.query(
      'SELECT id, title, completed, category_id, created_at, priority, due_date, reminder_at FROM tasks WHERE category_id = ? ORDER BY created_at DESC',
      ['c1'],
    );
    const uncategorized = await db.query(
      'SELECT id, title, completed, category_id, created_at, priority, due_date, reminder_at FROM tasks WHERE category_id IS NULL ORDER BY created_at DESC',
    );

    expect(allTasks.values?.map((row) => row['id'])).toEqual(['t2', 't1']);
    expect(categorized.values?.map((row) => row['id'])).toEqual(['t1']);
    expect(uncategorized.values?.map((row) => row['id'])).toEqual(['t2']);

    await db.run('UPDATE tasks SET title = ?, category_id = ?, priority = ?, due_date = ? WHERE id = ?', [
      'Updated',
      null,
      'low',
      '2026-12-20',
      't1',
    ]);
    await db.run('UPDATE tasks SET completed = ? WHERE id = ?', [1, 't1']);

    const updated = (
      await db.query(
        'SELECT id, title, completed, category_id, created_at, priority, due_date, reminder_at FROM tasks WHERE id = ?',
        ['t1'],
      )
    ).values?.[0];

    expect(updated).toEqual({
      id: 't1',
      title: 'Updated',
      completed: 1,
      category_id: null,
      created_at: '2026-12-14T10:00:00.000Z',
      priority: 'low',
      due_date: '2026-12-20',
      reminder_at: null,
      steps_json: null,
    });

    const serializedSteps = JSON.stringify([{ id: 's1', title: 'Step one', completed: false }]);
    await db.run('UPDATE tasks SET steps_json = ? WHERE id = ?', [serializedSteps, 't1']);
    const withSteps = (
      await db.query(
        'SELECT id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json FROM tasks WHERE id = ?',
        ['t1'],
      )
    ).values?.[0];
    expect(withSteps?.['steps_json']).toBe(serializedSteps);

    await db.run('DELETE FROM tasks WHERE id = ?', ['t1']);
    expect((await db.query('SELECT id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json FROM tasks WHERE id = ?', ['t1'])).values).toEqual([]);
  });

  it('persists app_settings across instances and rolls back failed executeSet batches', async () => {
    const storage = createMemoryStorage();
    const db = new WebSQLiteConnection(storage);

    await db.executeSet([
      { statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', values: ['app_language', 'es'] },
      { statement: 'INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', values: ['daily_summary_time', '08:30'] },
    ]);

    await expectAsync(
      db.executeSet([
        { statement: 'DELETE FROM app_settings', values: [] },
        { statement: 'UNSUPPORTED SQL STATEMENT', values: [] },
      ]),
    ).toBeRejected();

    const reloaded = new WebSQLiteConnection(storage);
    await reloaded.open();

    expect(storage.getItem(WEB_SQLITE_STORAGE_KEY)).toBeTruthy();
    expect(
      (await reloaded.query('SELECT key, value FROM app_settings WHERE key IN (?, ?)', ['app_language', 'daily_summary_time'])).values,
    ).toEqual([
      { key: 'app_language', value: 'es' },
      { key: 'daily_summary_time', value: '08:30' },
    ]);
  });
});
