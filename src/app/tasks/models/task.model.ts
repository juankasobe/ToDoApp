export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;

export type TaskPriority = typeof TASK_PRIORITIES[number];

export const DEFAULT_TASK_PRIORITY: TaskPriority = 'medium';
export const DEFAULT_TASK_PRIORITY_SQL = `'${DEFAULT_TASK_PRIORITY}'`;
export const TASK_PRIORITY_SQL_VALUES = TASK_PRIORITIES.map((priority) => `'${priority}'`).join(', ');

export function isTaskPriority(value: unknown): value is TaskPriority {
  return TASK_PRIORITIES.includes(value as TaskPriority);
}

export function isTaskDueDate(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const daysInMonth = month === 2
    ? (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28)
    : [4, 6, 9, 11].includes(month) ? 30 : 31;

  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth;
}

export function isTaskReminderAt(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }

  if (!isTaskDueDate(match[1])) {
    return false;
  }

  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

export function isDailySummaryTime(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

export const MAX_TASK_STEPS = 20;
export const MAX_TASK_STEP_TITLE_LENGTH = 200;

export interface TaskStep {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskStepInput {
  id?: string;
  title: string;
  completed?: boolean;
}

export function isTaskStep(value: unknown): value is TaskStep {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  return (
    typeof record['id'] === 'string' &&
    record['id'].trim().length > 0 &&
    typeof record['title'] === 'string' &&
    record['title'].trim().length > 0 &&
    typeof record['completed'] === 'boolean'
  );
}

export function normalizeTaskSteps(
  rawSteps: readonly TaskStepInput[] | null | undefined,
  createId: () => string,
): TaskStep[] {
  if (!Array.isArray(rawSteps)) {
    return [];
  }

  const steps: TaskStep[] = [];
  const seenIds = new Set<string>();

  for (const entry of rawSteps) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const title = typeof entry.title === 'string' ? entry.title.trim().slice(0, MAX_TASK_STEP_TITLE_LENGTH) : '';
    if (!title) {
      continue;
    }

    let id = typeof entry.id === 'string' ? entry.id.trim() : '';
    if (!id || seenIds.has(id)) {
      id = createId();
    }
    seenIds.add(id);

    steps.push({
      id,
      title,
      completed: entry.completed === true,
    });

    if (steps.length >= MAX_TASK_STEPS) {
      break;
    }
  }

  return steps;
}

export function parseTaskStepsJson(raw: unknown): TaskStep[] {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    const steps: TaskStep[] = [];
    const seenIds = new Set<string>();

    for (let index = 0; index < parsed.length; index += 1) {
      const entry = parsed[index];
      if (!isTaskStep(entry)) {
        continue;
      }

      const id = entry.id.trim();
      const title = entry.title.trim().slice(0, MAX_TASK_STEP_TITLE_LENGTH);
      if (!title || seenIds.has(id)) {
        continue;
      }
      seenIds.add(id);

      steps.push({
        id,
        title,
        completed: entry.completed,
      });

      if (steps.length >= MAX_TASK_STEPS) {
        break;
      }
    }

    return steps;
  } catch {
    return [];
  }
}

export function serializeTaskSteps(steps: readonly TaskStep[] | null | undefined): string | null {
  if (!Array.isArray(steps) || steps.length === 0) {
    return null;
  }

  return JSON.stringify(steps);
}

export interface Task {
  id: string;
  title: string;
  completed: boolean;
  categoryId: string | null;
  createdAt: string;
  priority: TaskPriority;
  dueDate: string | null;
  reminderAt?: string | null;
  steps?: TaskStep[];
}
