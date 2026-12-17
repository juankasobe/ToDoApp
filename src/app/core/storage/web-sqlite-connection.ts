import { capSQLiteChanges, capSQLiteSet, DBSQLiteValues } from '@capacitor-community/sqlite';

export const WEB_SQLITE_STORAGE_KEY = 'doneday_web_sqlite_v1';

export type BrowserStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

interface WebCategoryRow {
  id: string;
  name: string;
  created_at: string;
}

interface WebTaskRow {
  id: string;
  title: string;
  completed: number;
  category_id: string | null;
  created_at: string;
  priority: string;
  due_date: string | null;
  reminder_at: string | null;
  steps_json: string | null;
}

interface WebAppSettingRow {
  key: string;
  value: string;
}

interface WebDatabaseState {
  categories: WebCategoryRow[];
  tasks: WebTaskRow[];
  app_settings: WebAppSettingRow[];
}

const TASK_TABLE_COLUMNS: ReadonlyArray<{ name: string }> = [
  { name: 'id' },
  { name: 'title' },
  { name: 'completed' },
  { name: 'category_id' },
  { name: 'created_at' },
  { name: 'priority' },
  { name: 'due_date' },
  { name: 'reminder_at' },
  { name: 'steps_json' },
];

const EMPTY_STATE: WebDatabaseState = {
  categories: [],
  tasks: [],
  app_settings: [],
};

const normalizeSql = (statement: string): string => statement.replace(/\s+/g, ' ').trim();

const toNullableString = (value: unknown): string | null =>
  value === undefined || value === null ? null : String(value);

const resolveBrowserStorage = (): BrowserStorageLike | null => {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
};

const cloneState = (state: WebDatabaseState): WebDatabaseState => ({
  categories: state.categories.map((row) => ({ ...row })),
  tasks: state.tasks.map((row) => ({ ...row })),
  app_settings: state.app_settings.map((row) => ({ ...row })),
});

const parseStoredState = (raw: string | null): WebDatabaseState => {
  if (!raw) {
    return cloneState(EMPTY_STATE);
  }

  try {
    const parsed = JSON.parse(raw) as Partial<WebDatabaseState>;
    return {
      categories: Array.isArray(parsed.categories) ? parsed.categories.map((row) => ({ ...row })) : [],
      tasks: Array.isArray(parsed.tasks)
        ? parsed.tasks.map((row) => ({ ...row, steps_json: toNullableString(row.steps_json) }))
        : [],
      app_settings: Array.isArray(parsed.app_settings) ? parsed.app_settings.map((row) => ({ ...row })) : [],
    };
  } catch {
    return cloneState(EMPTY_STATE);
  }
};

/**
 * Minimal browser-storage SQLite connection adapter for local PC web testing (`npm start`).
 * Supports the SQL statements issued by DoneDay repositories, settings, and backup services.
 */
export class WebSQLiteConnection {
  private state: WebDatabaseState;
  private inBatch = false;

  constructor(private readonly storage: BrowserStorageLike | null = resolveBrowserStorage()) {
    this.state = this.loadState();
  }

  async open(): Promise<void> {
    this.state = this.loadState();
  }

  async execute(_statement: string): Promise<capSQLiteChanges> {
    return { changes: { changes: 0 } };
  }

  async query(statement: string, values: unknown[] = []): Promise<DBSQLiteValues> {
    const normalized = normalizeSql(statement);
    const lower = normalized.toLowerCase();

    if (lower === 'pragma table_info(tasks)') {
      return { values: TASK_TABLE_COLUMNS.map((column) => ({ ...column })) };
    }

    if (lower === 'select id, name, created_at from categories order by created_at desc') {
      return {
        values: [...this.state.categories]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((row) => ({ ...row })),
      };
    }

    if (lower === 'select id, name, created_at from categories where id = ?') {
      const id = String(values[0] ?? '');
      const match = this.state.categories.find((row) => row.id === id);
      return { values: match ? [{ ...match }] : [] };
    }

    if (lower === 'select count(*) as count from categories where id = ?') {
      const id = String(values[0] ?? '');
      const count = this.state.categories.filter((row) => row.id === id).length;
      return { values: [{ count }] };
    }

    if (lower === 'select count(*) as count from tasks where category_id = ?') {
      const categoryId = String(values[0] ?? '');
      const count = this.state.tasks.filter((row) => row.category_id === categoryId).length;
      return { values: [{ count }] };
    }

    if (
      lower === 'select id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json from tasks where id = ?' ||
      lower === 'select id, title, completed, category_id, created_at, priority, due_date, reminder_at from tasks where id = ?'
    ) {
      const id = String(values[0] ?? '');
      const match = this.state.tasks.find((row) => row.id === id);
      return { values: match ? [{ ...match }] : [] };
    }

    if (
      (lower.startsWith('select id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json from tasks') ||
        lower.startsWith('select id, title, completed, category_id, created_at, priority, due_date, reminder_at from tasks')) &&
      lower.endsWith('order by created_at desc')
    ) {
      return { values: this.queryTasksList(lower, values) };
    }

    if (lower.startsWith('select key, value from app_settings where key in (')) {
      const requestedKeys = new Set(values.map((value) => String(value)));
      return {
        values: this.state.app_settings
          .filter((row) => requestedKeys.has(row.key))
          .map((row) => ({ ...row })),
      };
    }

    throw new Error(`Unsupported web SQLite query: ${normalized}`);
  }

  async run(statement: string, values: unknown[] = []): Promise<capSQLiteChanges> {
    const changes = this.applyRunStatement(statement, values);
    if (!this.inBatch && changes > 0) {
      this.persistState();
    }

    return { changes: { changes } };
  }

  async executeSet(set: capSQLiteSet[], _transaction = true): Promise<capSQLiteChanges> {
    const snapshot = cloneState(this.state);
    this.inBatch = true;
    let totalChanges = 0;

    try {
      for (const entry of set) {
        if (!entry.statement) {
          throw new Error('Missing statement in web SQLite batch');
        }
        totalChanges += this.applyRunStatement(entry.statement, entry.values ?? []);
      }
      this.persistState();
      return { changes: { changes: totalChanges } };
    } catch (error) {
      this.state = snapshot;
      throw error;
    } finally {
      this.inBatch = false;
    }
  }

  private queryTasksList(lowerSql: string, values: unknown[]): WebTaskRow[] {
    let filtered = this.state.tasks;

    if (lowerSql.includes('where category_id is null')) {
      filtered = filtered.filter((row) => row.category_id === null);
    } else if (lowerSql.includes('where category_id = ?')) {
      const categoryId = String(values[0] ?? '');
      filtered = filtered.filter((row) => row.category_id === categoryId);
    }

    return [...filtered]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((row) => ({ ...row }));
  }

  private applyRunStatement(statement: string, values: unknown[]): number {
    const normalized = normalizeSql(statement);
    const lower = normalized.toLowerCase();

    if (
      lower ===
      'insert into categories (id, name, created_at) select ?, ?, ? where not exists (select 1 from categories where name = ? collate nocase)'
    ) {
      const id = String(values[0]);
      const name = String(values[1]);
      const createdAt = String(values[2]);
      const checkName = String(values[3]).toLowerCase();

      if (this.state.categories.some((row) => row.name.toLowerCase() === checkName)) {
        return 0;
      }

      this.state.categories.push({ id, name, created_at: createdAt });
      return 1;
    }

    if (lower === 'insert into categories (id, name, created_at) values (?, ?, ?)') {
      this.state.categories.push({
        id: String(values[0]),
        name: String(values[1]),
        created_at: String(values[2]),
      });
      return 1;
    }

    if (
      lower ===
      'update categories set name = ? where id = ? and not exists (select 1 from categories where name = ? collate nocase and id <> ?)'
    ) {
      const name = String(values[0]);
      const id = String(values[1]);
      const checkName = String(values[2]).toLowerCase();
      const excludeId = String(values[3]);

      const target = this.state.categories.find((row) => row.id === id);
      if (!target) {
        return 0;
      }

      const hasDuplicate = this.state.categories.some(
        (row) => row.id !== excludeId && row.name.toLowerCase() === checkName,
      );
      if (hasDuplicate) {
        return 0;
      }

      target.name = name;
      return 1;
    }

    if (lower === 'delete from categories where id = ?') {
      const id = String(values[0] ?? '');
      const before = this.state.categories.length;
      this.state.categories = this.state.categories.filter((row) => row.id !== id);
      return before - this.state.categories.length;
    }

    if (lower === 'delete from categories') {
      const removed = this.state.categories.length;
      this.state.categories = [];
      return removed;
    }

    if (
      lower ===
        'insert into tasks (id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json) values (?, ?, ?, ?, ?, ?, ?, ?, ?)' ||
      lower ===
        'insert into tasks (id, title, completed, category_id, created_at, priority, due_date, reminder_at) values (?, ?, ?, ?, ?, ?, ?, ?)'
    ) {
      this.state.tasks.push({
        id: String(values[0]),
        title: String(values[1]),
        completed: Number(values[2] ?? 0),
        category_id: toNullableString(values[3]),
        created_at: String(values[4]),
        priority: String(values[5]),
        due_date: toNullableString(values[6]),
        reminder_at: toNullableString(values[7]),
        steps_json: toNullableString(values[8]),
      });
      return 1;
    }

    const updateTaskMatch = /^update tasks set (.+) where id = \?$/i.exec(normalized);
    if (updateTaskMatch) {
      return this.updateTaskColumns(updateTaskMatch[1], values);
    }

    if (lower === 'delete from tasks where id = ?') {
      const id = String(values[0] ?? '');
      const before = this.state.tasks.length;
      this.state.tasks = this.state.tasks.filter((row) => row.id !== id);
      return before - this.state.tasks.length;
    }

    if (lower === 'delete from tasks') {
      const removed = this.state.tasks.length;
      this.state.tasks = [];
      return removed;
    }

    if (
      lower === 'insert or replace into app_settings (key, value) values (?, ?)' ||
      lower === 'insert into app_settings (key, value) values (?, ?)'
    ) {
      const key = String(values[0]);
      const value = String(values[1]);
      const existing = this.state.app_settings.find((row) => row.key === key);
      if (existing) {
        existing.value = value;
      } else {
        this.state.app_settings.push({ key, value });
      }
      return 1;
    }

    if (lower === 'delete from app_settings') {
      const removed = this.state.app_settings.length;
      this.state.app_settings = [];
      return removed;
    }

    throw new Error(`Unsupported web SQLite statement: ${normalized}`);
  }

  private updateTaskColumns(assignmentClause: string, values: unknown[]): number {
    const assignments = assignmentClause.split(',').map((part) => part.trim());
    const id = String(values[assignments.length] ?? '');
    const target = this.state.tasks.find((row) => row.id === id);

    if (!target) {
      return 0;
    }

    assignments.forEach((assignment, index) => {
      const columnMatch = /^([a-z_]+)\s*=\s*\?$/i.exec(assignment);
      if (!columnMatch) {
        throw new Error(`Unsupported task update assignment: ${assignment}`);
      }

      const column = columnMatch[1].toLowerCase();
      const value = values[index];

      switch (column) {
        case 'title':
          target.title = String(value);
          break;
        case 'completed':
          target.completed = Number(value ?? 0);
          break;
        case 'category_id':
          target.category_id = toNullableString(value);
          break;
        case 'priority':
          target.priority = String(value);
          break;
        case 'due_date':
          target.due_date = toNullableString(value);
          break;
        case 'reminder_at':
          target.reminder_at = toNullableString(value);
          break;
        case 'steps_json':
          target.steps_json = toNullableString(value);
          break;
        default:
          throw new Error(`Unsupported task update column: ${column}`);
      }
    });

    return 1;
  }

  private loadState(): WebDatabaseState {
    if (!this.storage) {
      return cloneState(EMPTY_STATE);
    }

    try {
      return parseStoredState(this.storage.getItem(WEB_SQLITE_STORAGE_KEY));
    } catch {
      return cloneState(EMPTY_STATE);
    }
  }

  private persistState(): void {
    if (!this.storage) {
      return;
    }

    try {
      this.storage.setItem(WEB_SQLITE_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota or private-mode failures; in-memory state remains usable.
    }
  }
}
