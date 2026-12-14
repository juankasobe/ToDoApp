import { Task } from '../models/task.model';
import { groupAndSortTasks } from './task-grouping';

function makeTask(overrides: Partial<Task> & Pick<Task, 'id'>): Task {
  return {
    title: overrides.id,
    completed: false,
    categoryId: null,
    createdAt: '2026-12-14T10:00:00.000Z',
    priority: 'medium',
    dueDate: null,
    ...overrides,
  };
}

describe('groupAndSortTasks', () => {
  it('groups tasks into Overdue, Today, Upcoming, No due date, and collapsible Completed while omitting empty sections', () => {
    const sections = groupAndSortTasks(
      [
        makeTask({ id: 'done', completed: true, dueDate: '2026-12-13' }),
        makeTask({ id: 'undated', dueDate: null }),
        makeTask({ id: 'today', dueDate: '2026-12-14' }),
        makeTask({ id: 'overdue', dueDate: '2026-12-12' }),
      ],
      '2026-12-14',
    );

    expect(sections.map((section) => ({
      key: section.key,
      label: section.label,
      collapsible: section.collapsible,
      ids: section.tasks.map((task) => task.id),
    }))).toEqual([
      { key: 'overdue', label: 'Overdue', collapsible: false, ids: ['overdue'] },
      { key: 'today', label: 'Today', collapsible: false, ids: ['today'] },
      { key: 'none', label: 'No due date', collapsible: false, ids: ['undated'] },
      { key: 'completed', label: 'Completed', collapsible: true, ids: ['done'] },
    ]);
  });

  it('orders open tasks by dueDate ASC, then priority DESC, then createdAt DESC', () => {
    const sections = groupAndSortTasks(
      [
        makeTask({ id: 'later-high', dueDate: '2026-12-20', priority: 'high', createdAt: '2026-12-14T12:00:00.000Z' }),
        makeTask({ id: 'sooner-low-older', dueDate: '2026-12-16', priority: 'low', createdAt: '2026-12-14T08:00:00.000Z' }),
        makeTask({ id: 'sooner-high-older', dueDate: '2026-12-16', priority: 'high', createdAt: '2026-12-14T07:00:00.000Z' }),
        makeTask({ id: 'sooner-high-newer', dueDate: '2026-12-16', priority: 'high', createdAt: '2026-12-14T09:00:00.000Z' }),
        makeTask({ id: 'sooner-medium', dueDate: '2026-12-16', priority: 'medium', createdAt: '2026-12-14T11:00:00.000Z' }),
      ],
      '2026-12-14',
    );

    expect(sections[0].tasks.map((task) => task.id)).toEqual([
      'sooner-high-newer',
      'sooner-high-older',
      'sooner-medium',
      'sooner-low-older',
      'later-high',
    ]);
  });

  it('orders completed tasks newest-first by createdAt DESC without mutating input array', () => {
    const input = [
      makeTask({ id: 'old-done', completed: true, createdAt: '2026-12-10T10:00:00.000Z' }),
      makeTask({ id: 'new-done', completed: true, createdAt: '2026-12-12T10:00:00.000Z' }),
    ];

    const sections = groupAndSortTasks(input, '2026-12-14');

    expect(sections[0].tasks.map((task) => task.id)).toEqual(['new-done', 'old-done']);
    expect(input.map((task) => task.id)).toEqual(['old-done', 'new-done']);
  });
});
