import {
  DEFAULT_TASK_PRIORITY,
  isDailySummaryTime,
  isTaskDueDate,
  isTaskPriority,
  isTaskReminderAt,
  isTaskStep,
  normalizeTaskSteps,
  parseTaskStepsJson,
  serializeTaskSteps,
  Task,
} from './task.model';

describe('Task model', () => {
  it('represents an incomplete uncategorized local task with a nullable due date and no sync fields', () => {
    const task: Task = {
      id: 'task-1',
      title: 'Buy milk',
      completed: false,
      categoryId: null,
      createdAt: '2026-07-09T20:00:00.000Z',
      priority: DEFAULT_TASK_PRIORITY,
      dueDate: null,
    };

    expect(task).toEqual({
      id: 'task-1',
      title: 'Buy milk',
      completed: false,
      categoryId: null,
      createdAt: '2026-07-09T20:00:00.000Z',
      priority: 'medium',
      dueDate: null,
    });
    expect('syncId' in task).toBeFalse();
  });

  it('represents a task assigned to an existing category', () => {
    const task: Task = {
      id: 'task-2',
      title: 'Plan workout',
      completed: true,
      categoryId: 'category-health',
      createdAt: '2026-07-09T21:00:00.000Z',
      priority: 'high',
      dueDate: '2026-07-15',
    };

    expect(task.categoryId).toBe('category-health');
    expect(task.completed).toBeTrue();
    expect(task.priority).toBe('high');
    expect(task.dueDate).toBe('2026-07-15');
  });

  it('accepts every supported priority and rejects arbitrary persisted values', () => {
    expect(isTaskPriority('low')).toBeTrue();
    expect(isTaskPriority('medium')).toBeTrue();
    expect(isTaskPriority('high')).toBeTrue();
    expect(isTaskPriority('urgent')).toBeFalse();
    expect(isTaskPriority(undefined)).toBeFalse();
  });

  it('accepts canonical real calendar due dates, including leap days', () => {
    expect(isTaskDueDate('2026-07-15')).toBeTrue();
    expect(isTaskDueDate('2024-02-29')).toBeTrue();
  });

  it('rejects impossible or noncanonical due dates', () => {
    expect(isTaskDueDate('2026-02-29')).toBeFalse();
    expect(isTaskDueDate('2026-02-31')).toBeFalse();
    expect(isTaskDueDate('2026-7-15')).toBeFalse();
    expect(isTaskDueDate('2026-07-15T00:00:00.000Z')).toBeFalse();
  });

  it('validates canonical YYYY-MM-DDTHH:mm reminder timestamps', () => {
    expect(isTaskReminderAt('2026-12-14T09:30')).toBeTrue();
    expect(isTaskReminderAt('2024-02-29T23:59')).toBeTrue();
    expect(isTaskReminderAt('2026-02-29T09:00')).toBeFalse();
    expect(isTaskReminderAt('2026-12-14T24:00')).toBeFalse();
    expect(isTaskReminderAt('2026-12-14T09:60')).toBeFalse();
    expect(isTaskReminderAt('2026-12-14')).toBeFalse();
  });

  it('validates canonical HH:mm daily summary times', () => {
    expect(isDailySummaryTime('00:00')).toBeTrue();
    expect(isDailySummaryTime('23:59')).toBeTrue();
    expect(isDailySummaryTime('24:00')).toBeFalse();
    expect(isDailySummaryTime('9:00')).toBeFalse();
  });

  it('validates, normalizes, serializes, and parses task checklist steps', () => {
    expect(isTaskStep({ id: 's1', title: 'Buy flour', completed: false })).toBeTrue();
    expect(isTaskStep({ id: '', title: 'Buy flour', completed: false })).toBeFalse();
    expect(isTaskStep({ id: 's1', title: '   ', completed: false })).toBeFalse();

    let seq = 1;
    const normalized = normalizeTaskSteps(
      [
        { id: 's1', title: '  Draft outline  ', completed: true },
        { title: '   ', completed: false },
        { id: 's1', title: 'Duplicate id gets reassigned', completed: false },
      ],
      () => `gen-${seq++}`,
    );

    expect(normalized.length).toBe(2);
    expect(normalized[0]).toEqual({ id: 's1', title: 'Draft outline', completed: true });
    expect(normalized[1].title).toBe('Duplicate id gets reassigned');
    expect(normalized[1].id).not.toBe('s1');

    const serialized = serializeTaskSteps(normalized);
    expect(serialized).toBeTruthy();
    expect(parseTaskStepsJson(serialized)).toEqual(normalized);
    expect(serializeTaskSteps([])).toBeNull();
    expect(parseTaskStepsJson('{bad')).toEqual([]);
  });
});
