import { Category } from '../../categories/models/category.model';
import {
  MAX_TASK_STEPS,
  MAX_TASK_STEP_TITLE_LENGTH,
  Task,
  TaskStep,
  isDailySummaryTime,
  isTaskDueDate,
  isTaskPriority,
  isTaskReminderAt,
} from '../../tasks/models/task.model';

export const BACKUP_SCHEMA_VERSION = 1;
export const BACKUP_APP_ID = 'DoneDay';

export const BACKUP_ERROR_CODE = {
  INVALID_JSON: 'backup-invalid-json',
  UNSUPPORTED_VERSION: 'backup-unsupported-version',
  INVALID_SCHEMA: 'backup-invalid-schema',
  INVALID_CATEGORY_REF: 'backup-invalid-category-ref',
  DUPLICATE_ID: 'backup-duplicate-id',
  DUPLICATE_CATEGORY_NAME: 'backup-duplicate-category-name',
} as const;

export interface BackupPreferences {
  dueDateFilter?: string;
  dailySummaryEnabled?: boolean;
  dailySummaryTime?: string;
}

export interface BackupPayload {
  schemaVersion: number;
  app: string;
  exportedAt: string;
  categories: Category[];
  tasks: Task[];
  preferences: BackupPreferences;
}

export interface BackupRestoreSummary {
  categoriesCount: number;
  tasksCount: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  return trimmed;
}

function parseTaskSteps(rawSteps: unknown): TaskStep[] | undefined {
  if (rawSteps === undefined) {
    return undefined;
  }

  if (!Array.isArray(rawSteps) || rawSteps.length > MAX_TASK_STEPS) {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  const steps: TaskStep[] = [];
  const stepIds = new Set<string>();

  for (const rawStep of rawSteps) {
    if (!isPlainRecord(rawStep)) {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }

    const id = readNonEmptyString(rawStep['id']);
    if (stepIds.has(id)) {
      throw new Error(BACKUP_ERROR_CODE.DUPLICATE_ID);
    }

    const title = readNonEmptyString(rawStep['title']).slice(0, MAX_TASK_STEP_TITLE_LENGTH);
    if (typeof rawStep['completed'] !== 'boolean') {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }

    stepIds.add(id);
    steps.push({ id, title, completed: rawStep['completed'] });
  }

  return steps;
}

function parseCategories(rawCategories: unknown): { categories: Category[]; categoryIds: Set<string> } {
  if (!Array.isArray(rawCategories)) {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  const categories: Category[] = [];
  const categoryIds = new Set<string>();
  const normalizedNames = new Set<string>();

  for (const rawCategory of rawCategories) {
    if (!isPlainRecord(rawCategory)) {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }

    const id = readNonEmptyString(rawCategory['id']);
    if (categoryIds.has(id)) {
      throw new Error(BACKUP_ERROR_CODE.DUPLICATE_ID);
    }

    const name = readNonEmptyString(rawCategory['name']);
    const normalizedName = name.toLowerCase();
    if (normalizedNames.has(normalizedName)) {
      throw new Error(BACKUP_ERROR_CODE.DUPLICATE_CATEGORY_NAME);
    }

    const createdAt = readNonEmptyString(rawCategory['createdAt']);

    categoryIds.add(id);
    normalizedNames.add(normalizedName);
    categories.push({ id, name, createdAt });
  }

  return { categories, categoryIds };
}

function parseTasks(rawTasks: unknown, categoryIds: ReadonlySet<string>): Task[] {
  if (!Array.isArray(rawTasks)) {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  const tasks: Task[] = [];
  const taskIds = new Set<string>();

  for (const rawTask of rawTasks) {
    if (!isPlainRecord(rawTask)) {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }

    const id = readNonEmptyString(rawTask['id']);
    if (taskIds.has(id)) {
      throw new Error(BACKUP_ERROR_CODE.DUPLICATE_ID);
    }

    const title = readNonEmptyString(rawTask['title']);

    if (typeof rawTask['completed'] !== 'boolean') {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }

    const rawCategoryId = rawTask['categoryId'];
    let categoryId: string | null;
    if (rawCategoryId === null) {
      categoryId = null;
    } else {
      categoryId = readNonEmptyString(rawCategoryId);
      if (!categoryIds.has(categoryId)) {
        throw new Error(BACKUP_ERROR_CODE.INVALID_CATEGORY_REF);
      }
    }

    const createdAt = readNonEmptyString(rawTask['createdAt']);

    if (!isTaskPriority(rawTask['priority'])) {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }

    const rawDueDate = rawTask['dueDate'];
    if (rawDueDate !== null && !isTaskDueDate(rawDueDate)) {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }

    const rawReminderAt = rawTask['reminderAt'];
    let reminderAt: string | null = null;
    if (rawReminderAt !== undefined && rawReminderAt !== null) {
      if (!isTaskReminderAt(rawReminderAt)) {
        throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
      }
      reminderAt = rawReminderAt;
    }

    const steps = parseTaskSteps(rawTask['steps']);

    taskIds.add(id);
    const parsedTask: Task = {
      id,
      title,
      completed: rawTask['completed'],
      categoryId,
      createdAt,
      priority: rawTask['priority'],
      dueDate: rawDueDate,
      reminderAt,
    };
    if (steps !== undefined) {
      parsedTask.steps = steps;
    }
    tasks.push(parsedTask);
  }

  return tasks;
}

function parsePreferences(rawPreferences: unknown): BackupPreferences {
  if (rawPreferences === undefined) {
    return {};
  }

  if (!isPlainRecord(rawPreferences)) {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  const preferences: BackupPreferences = {};

  if (rawPreferences['dueDateFilter'] !== undefined) {
    if (typeof rawPreferences['dueDateFilter'] !== 'string') {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }
    preferences.dueDateFilter = rawPreferences['dueDateFilter'];
  }

  if (rawPreferences['dailySummaryEnabled'] !== undefined) {
    if (typeof rawPreferences['dailySummaryEnabled'] !== 'boolean') {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }
    preferences.dailySummaryEnabled = rawPreferences['dailySummaryEnabled'];
  }

  if (rawPreferences['dailySummaryTime'] !== undefined) {
    if (!isDailySummaryTime(rawPreferences['dailySummaryTime'])) {
      throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    }
    preferences.dailySummaryTime = rawPreferences['dailySummaryTime'];
  }

  return preferences;
}

/**
 * Validates and normalizes a raw JSON string into a whitelisted DoneDay backup payload.
 */
export function parseBackupJson(rawJson: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error(BACKUP_ERROR_CODE.INVALID_JSON);
  }

  if (!isPlainRecord(parsed)) {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  if (typeof parsed['schemaVersion'] !== 'number' || !Number.isInteger(parsed['schemaVersion'])) {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  if (parsed['schemaVersion'] !== BACKUP_SCHEMA_VERSION) {
    throw new Error(BACKUP_ERROR_CODE.UNSUPPORTED_VERSION);
  }

  const app = parsed['app'] === undefined ? BACKUP_APP_ID : readNonEmptyString(parsed['app']);
  if (app !== BACKUP_APP_ID) {
    throw new Error(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  }

  const exportedAt = readNonEmptyString(parsed['exportedAt']);
  const { categories, categoryIds } = parseCategories(parsed['categories']);
  const tasks = parseTasks(parsed['tasks'], categoryIds);
  const preferences = parsePreferences(parsed['preferences']);

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_ID,
    exportedAt,
    categories,
    tasks,
    preferences,
  };
}
