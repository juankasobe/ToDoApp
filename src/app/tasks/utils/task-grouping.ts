import { Task, TaskPriority } from '../models/task.model';

export type TaskSectionKey = 'overdue' | 'today' | 'upcoming' | 'none' | 'completed';

export interface TaskSection {
  key: TaskSectionKey;
  label: string;
  tasks: Task[];
  collapsible: boolean;
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

const SECTION_CONFIG: ReadonlyArray<{ key: TaskSectionKey; label: string; collapsible: boolean }> = [
  { key: 'overdue', label: 'Overdue', collapsible: false },
  { key: 'today', label: 'Today', collapsible: false },
  { key: 'upcoming', label: 'Upcoming', collapsible: false },
  { key: 'none', label: 'No due date', collapsible: false },
  { key: 'completed', label: 'Completed', collapsible: true },
];

function classifyTask(task: Task, today: string): TaskSectionKey {
  if (task.completed) {
    return 'completed';
  }

  if (task.dueDate === null) {
    return 'none';
  }

  if (task.dueDate < today) {
    return 'overdue';
  }

  if (task.dueDate === today) {
    return 'today';
  }

  return 'upcoming';
}

function compareOpenTasks(a: Task, b: Task): number {
  if (a.dueDate !== null && b.dueDate !== null && a.dueDate !== b.dueDate) {
    return a.dueDate.localeCompare(b.dueDate);
  }

  const priorityDelta = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
  if (priorityDelta !== 0) {
    return priorityDelta;
  }

  return b.createdAt.localeCompare(a.createdAt);
}

function compareCompletedTasks(a: Task, b: Task): number {
  return b.createdAt.localeCompare(a.createdAt);
}

/**
 * Groups tasks into non-empty lifecycle/due-date sections and orders open tasks
 * by dueDate ASC, priority DESC, and createdAt DESC.
 */
export function groupAndSortTasks(tasks: readonly Task[], today: string): TaskSection[] {
  const buckets: Record<TaskSectionKey, Task[]> = {
    overdue: [],
    today: [],
    upcoming: [],
    none: [],
    completed: [],
  };

  for (const task of tasks) {
    buckets[classifyTask(task, today)].push(task);
  }

  const sections: TaskSection[] = [];

  for (const config of SECTION_CONFIG) {
    const bucket = buckets[config.key];
    if (bucket.length === 0) {
      continue;
    }

    bucket.sort(config.key === 'completed' ? compareCompletedTasks : compareOpenTasks);
    sections.push({
      key: config.key,
      label: config.label,
      tasks: bucket,
      collapsible: config.collapsible,
    });
  }

  return sections;
}
