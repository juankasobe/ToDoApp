import { TestBed } from '@angular/core/testing';

import { SQLiteTaskRepository } from './sqlite-task.repository';
import { SQLiteService } from '../storage/sqlite.service';
import { CATEGORY_ERROR_CODE } from '../../categories/models/category-error';

type QueryResult = { values?: Record<string, unknown>[] };

class FakeDatabase {
  readonly queries: Array<{ statement: string; values?: unknown[] }> = [];
  readonly runs: Array<{ statement: string; values?: unknown[] }> = [];
  private queryResults: QueryResult[] = [];

  queueQueryResult(result: QueryResult): void {
    this.queryResults.push(result);
  }

  async query(statement: string, values?: unknown[]): Promise<QueryResult> {
    this.queries.push({ statement, values });
    return this.queryResults.shift() ?? { values: [] };
  }

  async run(statement: string, values?: unknown[]): Promise<void> {
    this.runs.push({ statement, values });
  }
}

function createRepository(db: FakeDatabase): SQLiteTaskRepository {
  TestBed.configureTestingModule({
    providers: [
      SQLiteTaskRepository,
      { provide: SQLiteService, useValue: { getDatabase: () => Promise.resolve(db) } },
    ],
  });

  return TestBed.inject(SQLiteTaskRepository);
}

describe('SQLiteTaskRepository', () => {
  it('creates an uncategorized incomplete task locally', async () => {
    const db = new FakeDatabase();
    const repository = createRepository(db);

    const task = await repository.create({ title: 'Buy milk', categoryId: null, priority: 'low', dueDate: '2026-07-15' });

    expect(task.title).toBe('Buy milk');
    expect(task.completed).toBeFalse();
    expect(task.categoryId).toBeNull();
    expect(task.priority).toBe('low');
    expect(task.dueDate).toBe('2026-07-15');
    expect(task.reminderAt).toBeNull();
    expect(task.steps).toEqual([]);
    expect(db.runs[0].statement).toContain('INSERT INTO tasks');
    expect(db.runs[0].values).toEqual([task.id, 'Buy milk', 0, null, task.createdAt, 'low', '2026-07-15', null, null]);
  });

  it('rejects a non-null category id when the category is missing', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({ values: [{ count: 0 }] });
    const repository = createRepository(db);

    await expectAsync(repository.create({ title: 'Plan workout', categoryId: 'missing-category', priority: 'medium', dueDate: null }))
      .toBeRejectedWithError(CATEGORY_ERROR_CODE.NOT_FOUND);
    expect(db.runs.length).toBe(0);
  });

  it('lists category-scoped tasks ordered by creation time', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({
      values: [
        { id: 'task-1', title: 'Plan workout', completed: 1, category_id: 'health', created_at: '2026-07-09T20:00:00.000Z', priority: 'high', due_date: '2026-07-15' },
      ],
    });
    const repository = createRepository(db);

    const tasks = await repository.list({ categoryId: 'health' });

    expect(tasks).toEqual([
      { id: 'task-1', title: 'Plan workout', completed: true, categoryId: 'health', createdAt: '2026-07-09T20:00:00.000Z', priority: 'high', dueDate: '2026-07-15', reminderAt: null, steps: [] },
    ]);
    expect(db.queries[0].statement).toContain('WHERE category_id = ?');
    expect(db.queries[0].values).toEqual(['health']);
    expect(db.queries[0].statement).toContain('priority');
    expect(db.queries[0].statement).toContain('due_date');
    expect(db.queries[0].statement).toContain('ORDER BY created_at DESC');
  });

  it('keeps newest-first persisted order when tasks have mixed priorities', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({
      values: [
        { id: 'newest-high', title: 'Plan workout', completed: 0, category_id: null, created_at: '2026-07-10T20:00:00.000Z', priority: 'high', due_date: '2026-07-16' },
        { id: 'middle-low', title: 'Buy milk', completed: 1, category_id: 'home', created_at: '2026-07-09T20:00:00.000Z', priority: 'low', due_date: null },
        { id: 'oldest-medium', title: 'Inbox item', completed: 0, category_id: null, created_at: '2026-07-08T20:00:00.000Z', priority: 'medium' },
      ],
    });
    const repository = createRepository(db);

    const tasks = await repository.list();

    expect(tasks.map((task) => [task.id, task.priority, task.dueDate])).toEqual([
      ['newest-high', 'high', '2026-07-16'],
      ['middle-low', 'low', null],
      ['oldest-medium', 'medium', null],
    ]);
    expect(db.queries[0].statement).toContain('ORDER BY created_at DESC');
  });

  it('lists uncategorized tasks with an is-null filter', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({
      values: [
        { id: 'task-2', title: 'Inbox item', completed: 0, category_id: null, created_at: '2026-07-09T21:00:00.000Z', priority: 'medium' },
      ],
    });
    const repository = createRepository(db);

    const tasks = await repository.list({ categoryId: null });

    expect(tasks).toEqual([
      { id: 'task-2', title: 'Inbox item', completed: false, categoryId: null, createdAt: '2026-07-09T21:00:00.000Z', priority: 'medium', dueDate: null, reminderAt: null, steps: [] },
    ]);
    expect(db.queries[0].statement).toContain('WHERE category_id IS NULL');
    expect(db.queries[0].values).toEqual([]);
  });

  it('reads a task by id', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({
      values: [
        { id: 'task-1', title: 'Buy milk', completed: 1, category_id: 'home', created_at: '2026-07-09T20:00:00.000Z', priority: 'low' },
      ],
    });
    const repository = createRepository(db);

    const task = await repository.getById('task-1');

    expect(task).toEqual({
      id: 'task-1',
      title: 'Buy milk',
      completed: true,
      categoryId: 'home',
      createdAt: '2026-07-09T20:00:00.000Z',
      priority: 'low',
      dueDate: null,
      reminderAt: null,
      steps: [],
    });
    expect(db.queries[0].statement).toContain('WHERE id = ?');
    expect(db.queries[0].values).toEqual(['task-1']);
  });

  it('rejects a missing task by id', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({ values: [] });
    const repository = createRepository(db);

    await expectAsync(repository.getById('missing-task')).toBeRejectedWithError('task-not-found');
  });

  it('updates a task title and category while preserving identity, completion, and creation time', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({ values: [{ count: 1 }] });
    db.queueQueryResult({
      values: [
        { id: 'task-1', title: 'Buy oat milk', completed: 1, category_id: 'errands', created_at: '2026-07-09T20:00:00.000Z', priority: 'high' },
      ],
    });
    const repository = createRepository(db);

    const updated = await repository.update('task-1', { title: 'Buy oat milk', categoryId: 'errands', priority: 'high', dueDate: '2026-07-20' });

    expect(updated).toEqual({
      id: 'task-1',
      title: 'Buy oat milk',
      completed: true,
      categoryId: 'errands',
      createdAt: '2026-07-09T20:00:00.000Z',
      priority: 'high',
      dueDate: null,
      reminderAt: null,
      steps: [],
    });
    expect(db.runs[0].statement).toContain('UPDATE tasks');
    expect(db.runs[0].values).toEqual(['Buy oat milk', 'errands', 'high', '2026-07-20', 'task-1']);
  });

  it('clears the category without validating a null category id', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({
      values: [
        { id: 'task-2', title: 'Inbox item', completed: 0, category_id: null, created_at: '2026-07-09T21:00:00.000Z', priority: 'medium' },
      ],
    });
    const repository = createRepository(db);

    const updated = await repository.update('task-2', { title: 'Inbox item', categoryId: null, priority: 'medium', dueDate: null });

    expect(updated.categoryId).toBeNull();
    expect(db.queries[0].statement).toContain('SELECT id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json FROM tasks WHERE id = ?');
    expect(db.runs[0].values).toEqual(['Inbox item', null, 'medium', null, 'task-2']);
  });

  it('preserves a stored due date when an update omits it', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({
      values: [
        { id: 'task-3', title: 'Pay bill', completed: 0, category_id: null, created_at: '2026-07-09T21:00:00.000Z', priority: 'high', due_date: '2026-07-20' },
      ],
    });
    const repository = createRepository(db);

    const updated = await repository.update('task-3', { title: 'Pay bill', categoryId: null, priority: 'high' });

    expect(updated.dueDate).toBe('2026-07-20');
    expect(db.runs[0].statement).not.toContain('due_date');
    expect(db.runs[0].values).toEqual(['Pay bill', null, 'high', 'task-3']);
  });

  it('rejects a missing category before mutating a task', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({ values: [{ count: 0 }] });
    const repository = createRepository(db);

    await expectAsync(repository.update('task-1', { title: 'Plan workout', categoryId: 'missing-category', priority: 'medium', dueDate: null }))
      .toBeRejectedWithError(CATEGORY_ERROR_CODE.NOT_FOUND);

    expect(db.runs.length).toBe(0);
  });

  it('rejects an update when the task does not exist', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({ values: [] });
    const repository = createRepository(db);

    await expectAsync(repository.update('missing-task', { title: 'Missing', categoryId: null, priority: 'medium', dueDate: null }))
      .toBeRejectedWithError('task-not-found');

    expect(db.runs[0].statement).toContain('UPDATE tasks');
  });

  it('toggles completion and deletes tasks without changing categories', async () => {
    const db = new FakeDatabase();
    db.queueQueryResult({
      values: [{ id: 'task-1', title: 'Buy milk', completed: 0, category_id: null, created_at: '2026-07-09T20:00:00.000Z', priority: 'medium' }],
    });
    const repository = createRepository(db);

    const toggled = await repository.setCompleted('task-1', false);
    await repository.delete('task-1');

    expect(toggled.completed).toBeFalse();
    expect(db.runs[0].statement).toContain('UPDATE tasks');
    expect(db.runs[1].statement).toContain('DELETE FROM tasks');
  });

  it('persists and updates serialized task steps in steps_json', async () => {
    const db = new FakeDatabase();
    const initialSteps = [{ id: 'step-1', title: 'Draft outline', completed: false }];
    const updatedSteps = [
      { id: 'step-1', title: 'Draft outline', completed: true },
      { id: 'step-2', title: 'Review draft', completed: false },
    ];
    db.queueQueryResult({
      values: [
        {
          id: 'task-1',
          title: 'Write report',
          completed: 0,
          category_id: null,
          created_at: '2026-07-09T20:00:00.000Z',
          priority: 'medium',
          due_date: null,
          reminder_at: null,
          steps_json: JSON.stringify(updatedSteps),
        },
      ],
    });
    const repository = createRepository(db);

    const created = await repository.create({
      title: 'Write report',
      categoryId: null,
      priority: 'medium',
      dueDate: null,
      steps: initialSteps,
    });

    expect(created.steps).toEqual(initialSteps);
    expect(db.runs[0].values?.[8]).toBe(JSON.stringify(initialSteps));

    const updated = await repository.updateSteps('task-1', updatedSteps);
    expect(updated.steps).toEqual(updatedSteps);
    expect(db.runs[1].statement).toContain('UPDATE tasks SET steps_json = ? WHERE id = ?');
    expect(db.runs[1].values).toEqual([JSON.stringify(updatedSteps), 'task-1']);
  });
});
