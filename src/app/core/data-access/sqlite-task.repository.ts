import { Injectable, inject } from '@angular/core';

import { SQLiteService } from '../storage/sqlite.service';
import { CreateTaskInput, TaskListFilter, TaskRepository, UpdateTaskInput } from './task.repository';
import { createLocalId } from './local-id';
import { SQLITE_FALSE, SQLITE_TRUE } from './sqlite-boolean';
import { mapTaskRow, readCount } from './sqlite-row-mappers';
import { serializeTaskSteps, Task, TaskStep } from '../../tasks/models/task.model';
import { CATEGORY_ERROR_CODE } from '../../categories/models/category-error';

const TASK_SELECT_COLUMNS = 'id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json';

@Injectable({ providedIn: 'root' })
export class SQLiteTaskRepository implements TaskRepository {
  private readonly sqliteService = inject(SQLiteService);

  async list(filter?: TaskListFilter): Promise<Task[]> {
    const db = await this.sqliteService.getDatabase();
    const where = this.buildWhere(filter);
    const result = await db.query(
      `SELECT ${TASK_SELECT_COLUMNS}
       FROM tasks${where.clause}
       ORDER BY created_at DESC`,
      where.values,
    );

    return (result.values ?? []).map(mapTaskRow);
  }

  async create(input: CreateTaskInput): Promise<Task> {
    const db = await this.sqliteService.getDatabase();

    if (input.categoryId !== null) {
      await this.assertCategoryExists(input.categoryId);
    }

    const steps = input.steps ? input.steps.map((step) => ({ ...step })) : [];
    const task: Task = {
      id: createLocalId(),
      title: input.title,
      completed: false,
      categoryId: input.categoryId,
      createdAt: new Date().toISOString(),
      priority: input.priority,
      dueDate: input.dueDate ?? null,
      reminderAt: input.reminderAt ?? null,
      steps,
    };

    await db.run(
      `INSERT INTO tasks (id, title, completed, category_id, created_at, priority, due_date, reminder_at, steps_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        task.id,
        task.title,
        SQLITE_FALSE,
        task.categoryId,
        task.createdAt,
        task.priority,
        task.dueDate,
        task.reminderAt,
        serializeTaskSteps(task.steps),
      ],
    );

    return task;
  }

  async getById(id: string): Promise<Task> {
    const db = await this.sqliteService.getDatabase();
    const result = await db.query(
      `SELECT ${TASK_SELECT_COLUMNS} FROM tasks WHERE id = ?`,
      [id],
    );
    const task = result.values?.[0];

    if (!task) {
      throw new Error('task-not-found');
    }

    return mapTaskRow(task);
  }

  async update(id: string, input: UpdateTaskInput): Promise<Task> {
    const db = await this.sqliteService.getDatabase();

    if (input.categoryId !== null) {
      await this.assertCategoryExists(input.categoryId);
    }

    const updatesDueDate = Object.prototype.hasOwnProperty.call(input, 'dueDate');
    const updatesReminderAt = Object.prototype.hasOwnProperty.call(input, 'reminderAt');
    const updatesSteps = Object.prototype.hasOwnProperty.call(input, 'steps');
    const assignments = ['title = ?', 'category_id = ?', 'priority = ?'];
    const values: unknown[] = [input.title, input.categoryId, input.priority];

    if (updatesDueDate) {
      assignments.push('due_date = ?');
      values.push(input.dueDate ?? null);
    }

    if (updatesReminderAt) {
      assignments.push('reminder_at = ?');
      values.push(input.reminderAt ?? null);
    }

    if (updatesSteps) {
      assignments.push('steps_json = ?');
      values.push(serializeTaskSteps(input.steps));
    }

    values.push(id);
    await db.run(`UPDATE tasks SET ${assignments.join(', ')} WHERE id = ?`, values);

    return this.getById(id);
  }

  async updateSteps(id: string, steps: readonly TaskStep[]): Promise<Task> {
    const db = await this.sqliteService.getDatabase();
    await db.run('UPDATE tasks SET steps_json = ? WHERE id = ?', [serializeTaskSteps(steps), id]);
    return this.getById(id);
  }

  async setCompleted(id: string, completed: boolean): Promise<Task> {
    const db = await this.sqliteService.getDatabase();
    await db.run('UPDATE tasks SET completed = ? WHERE id = ?', [completed ? SQLITE_TRUE : SQLITE_FALSE, id]);
    const result = await db.query(
      `SELECT ${TASK_SELECT_COLUMNS} FROM tasks WHERE id = ?`,
      [id],
    );
    const task = result.values?.[0];

    if (!task) {
      throw new Error('task-not-found');
    }

    return mapTaskRow(task);
  }

  async delete(id: string): Promise<void> {
    const db = await this.sqliteService.getDatabase();
    await db.run('DELETE FROM tasks WHERE id = ?', [id]);
  }

  private async assertCategoryExists(categoryId: string): Promise<void> {
    const db = await this.sqliteService.getDatabase();
    const result = await db.query('SELECT COUNT(*) as count FROM categories WHERE id = ?', [categoryId]);

    if (readCount(result.values?.[0]) === 0) {
      throw new Error(CATEGORY_ERROR_CODE.NOT_FOUND);
    }
  }

  private buildWhere(filter?: TaskListFilter): { clause: string; values: string[] } {
    if (filter?.categoryId !== undefined) {
      return filter.categoryId === null
        ? { clause: ' WHERE category_id IS NULL', values: [] }
        : { clause: ' WHERE category_id = ?', values: [filter.categoryId] };
    }

    return { clause: '', values: [] };
  }
}
