import { BACKUP_APP_ID, BACKUP_ERROR_CODE, BACKUP_SCHEMA_VERSION, parseBackupJson } from './backup.model';

function createValidPayload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_ID,
    exportedAt: '2026-12-14T10:00:00.000Z',
    categories: [
      { id: 'cat-work', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z', extraSecret: 'should-be-stripped' },
    ],
    tasks: [
      {
        id: 'task-1',
        title: 'Finish report',
        completed: false,
        categoryId: 'cat-work',
        createdAt: '2026-12-14T09:00:00.000Z',
        priority: 'high',
        dueDate: '2026-12-20',
        reminderAt: '2026-12-20T09:00',
        unknownField: 'drop-me',
      },
      {
        id: 'task-2',
        title: 'Buy milk',
        completed: true,
        categoryId: null,
        createdAt: '2026-12-14T09:30:00.000Z',
        priority: 'low',
        dueDate: null,
      },
    ],
    preferences: {
      dueDateFilter: 'today',
      dailySummaryEnabled: true,
      dailySummaryTime: '08:30',
      apiKey: 'never-allow-secrets',
    },
    unexpectedTopLevelSecret: 'sk-1234',
    ...overrides,
  });
}

describe('parseBackupJson', () => {
  it('parses valid backup JSON and strips unknown fields at every level', () => {
    const parsed = parseBackupJson(createValidPayload());

    expect(parsed).toEqual({
      schemaVersion: 1,
      app: 'DoneDay',
      exportedAt: '2026-12-14T10:00:00.000Z',
      categories: [
        { id: 'cat-work', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' },
      ],
      tasks: [
        {
          id: 'task-1',
          title: 'Finish report',
          completed: false,
          categoryId: 'cat-work',
          createdAt: '2026-12-14T09:00:00.000Z',
          priority: 'high',
          dueDate: '2026-12-20',
          reminderAt: '2026-12-20T09:00',
        },
        {
          id: 'task-2',
          title: 'Buy milk',
          completed: true,
          categoryId: null,
          createdAt: '2026-12-14T09:30:00.000Z',
          priority: 'low',
          dueDate: null,
          reminderAt: null,
        },
      ],
      preferences: { dueDateFilter: 'today', dailySummaryEnabled: true, dailySummaryTime: '08:30' },
    });
  });

  it('rejects malformed JSON', () => {
    expect(() => parseBackupJson('{not-json')).toThrowError(BACKUP_ERROR_CODE.INVALID_JSON);
  });

  it('rejects non-object root and unsupported schema versions', () => {
    expect(() => parseBackupJson('[]')).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    expect(() => parseBackupJson(createValidPayload({ schemaVersion: '1' }))).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);
    expect(() => parseBackupJson(createValidPayload({ schemaVersion: 2 }))).toThrowError(BACKUP_ERROR_CODE.UNSUPPORTED_VERSION);
    expect(() => parseBackupJson(createValidPayload({ app: 'OtherApp' }))).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  });

  it('rejects duplicate category or task IDs and case-insensitive duplicate category names', () => {
    expect(() =>
      parseBackupJson(
        createValidPayload({
          categories: [
            { id: 'dup', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' },
            { id: 'dup', name: 'Home', createdAt: '2026-12-14T08:01:00.000Z' },
          ],
          tasks: [],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.DUPLICATE_ID);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          categories: [
            { id: 'c1', name: 'Work', createdAt: '2026-12-14T08:00:00.000Z' },
            { id: 'c2', name: 'work', createdAt: '2026-12-14T08:01:00.000Z' },
          ],
          tasks: [],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.DUPLICATE_CATEGORY_NAME);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          tasks: [
            {
              id: 't1',
              title: 'First',
              completed: false,
              categoryId: null,
              createdAt: '2026-12-14T09:00:00.000Z',
              priority: 'medium',
              dueDate: null,
            },
            {
              id: 't1',
              title: 'Second',
              completed: false,
              categoryId: null,
              createdAt: '2026-12-14T09:01:00.000Z',
              priority: 'medium',
              dueDate: null,
            },
          ],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.DUPLICATE_ID);
  });

  it('rejects dangling category references, invalid priority, invalid dueDate, and invalid completed flags', () => {
    expect(() =>
      parseBackupJson(
        createValidPayload({
          tasks: [
            {
              id: 't1',
              title: 'Orphan',
              completed: false,
              categoryId: 'missing-cat',
              createdAt: '2026-12-14T09:00:00.000Z',
              priority: 'medium',
              dueDate: null,
            },
          ],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.INVALID_CATEGORY_REF);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          tasks: [
            {
              id: 't1',
              title: 'Bad priority',
              completed: false,
              categoryId: null,
              createdAt: '2026-12-14T09:00:00.000Z',
              priority: 'urgent',
              dueDate: null,
            },
          ],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          tasks: [
            {
              id: 't1',
              title: 'Bad leap day',
              completed: false,
              categoryId: null,
              createdAt: '2026-12-14T09:00:00.000Z',
              priority: 'medium',
              dueDate: '2026-02-29',
            },
          ],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          tasks: [
            {
              id: 't1',
              title: 'Bad completed',
              completed: 1,
              categoryId: null,
              createdAt: '2026-12-14T09:00:00.000Z',
              priority: 'medium',
              dueDate: null,
            },
          ],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          tasks: [
            {
              id: 't1',
              title: 'Bad reminder',
              completed: false,
              categoryId: null,
              createdAt: '2026-12-14T09:00:00.000Z',
              priority: 'medium',
              dueDate: null,
              reminderAt: '2026-12-14T25:00',
            },
          ],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          preferences: { dailySummaryTime: '99:00' },
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  });

  it('parses valid optional task steps, strips unknown step fields, and rejects invalid step schemas', () => {
    const parsed = parseBackupJson(
      createValidPayload({
        tasks: [
          {
            id: 'task-1',
            title: 'Plan trip',
            completed: false,
            categoryId: 'cat-work',
            createdAt: '2026-12-14T09:00:00.000Z',
            priority: 'high',
            dueDate: '2026-12-20',
            steps: [
              { id: 's1', title: 'Book flight', completed: true, extra: 'drop-me' },
              { id: 's2', title: 'Reserve hotel', completed: false },
            ],
          },
        ],
      }),
    );

    expect(parsed.tasks[0].steps).toEqual([
      { id: 's1', title: 'Book flight', completed: true },
      { id: 's2', title: 'Reserve hotel', completed: false },
    ]);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          tasks: [
            {
              id: 'task-1',
              title: 'Duplicate step IDs',
              completed: false,
              categoryId: null,
              createdAt: '2026-12-14T09:00:00.000Z',
              priority: 'medium',
              dueDate: null,
              steps: [
                { id: 's1', title: 'First', completed: false },
                { id: 's1', title: 'Second', completed: false },
              ],
            },
          ],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);

    expect(() =>
      parseBackupJson(
        createValidPayload({
          tasks: [
            {
              id: 'task-1',
              title: 'Invalid steps',
              completed: false,
              categoryId: null,
              createdAt: '2026-12-14T09:00:00.000Z',
              priority: 'medium',
              dueDate: null,
              steps: 'not-an-array',
            },
          ],
        }),
      ),
    ).toThrowError(BACKUP_ERROR_CODE.INVALID_SCHEMA);
  });
});
