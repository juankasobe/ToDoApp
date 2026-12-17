import { mapTaskRow } from './sqlite-row-mappers';

describe('mapTaskRow', () => {
  it('maps a valid persisted priority without masking it', () => {
    expect(mapTaskRow({
      id: 'task-1', title: 'Buy milk', completed: 0, category_id: null,
      created_at: '2026-07-09T20:00:00.000Z', priority: 'low',
    }).priority).toBe('low');
  });

  it('falls back to medium for missing, null, or corrupt persisted priorities', () => {
    const legacyRow = { id: 'task-1', title: 'Buy milk', completed: 0, category_id: null, created_at: '2026-07-09T20:00:00.000Z' };
    const corruptRow = { ...legacyRow, priority: 'urgent' };
    const nullRow = { ...legacyRow, priority: null };

    expect(mapTaskRow(legacyRow).priority).toBe('medium');
    expect(mapTaskRow(corruptRow).priority).toBe('medium');
    expect(mapTaskRow(nullRow).priority).toBe('medium');
  });

  it('preserves a persisted canonical due date', () => {
    const task = mapTaskRow({
      id: 'task-1', title: 'Buy milk', completed: 0, category_id: null,
      created_at: '2026-07-09T20:00:00.000Z', priority: 'low', due_date: '2026-07-15',
    });

    expect(task.dueDate).toBe('2026-07-15');
  });

  it('normalizes missing and null persisted due dates to null', () => {
    const legacyRow = { id: 'legacy', title: 'Buy milk', completed: 0, category_id: null, created_at: '2026-07-09T20:00:00.000Z', priority: 'medium' };
    const nullRow = { ...legacyRow, due_date: null };

    expect(mapTaskRow(legacyRow).dueDate).toBeNull();
    expect(mapTaskRow(nullRow).dueDate).toBeNull();
  });

  it('maps reminder_at when present and normalizes missing/null to null', () => {
    const legacyRow = { id: 'legacy', title: 'Buy milk', completed: 0, category_id: null, created_at: '2026-07-09T20:00:00.000Z', priority: 'medium' };
    const remindedRow = { ...legacyRow, reminder_at: '2026-12-14T09:00' };

    expect(mapTaskRow(legacyRow).reminderAt).toBeNull();
    expect(mapTaskRow({ ...legacyRow, reminder_at: null }).reminderAt).toBeNull();
    expect(mapTaskRow(remindedRow).reminderAt).toBe('2026-12-14T09:00');
  });

  it('maps steps_json when valid and falls back to an empty array for missing, null, or corrupt JSON', () => {
    const legacyRow = { id: 'legacy', title: 'Plan trip', completed: 0, category_id: null, created_at: '2026-07-09T20:00:00.000Z', priority: 'medium' };
    const stepsJson = JSON.stringify([
      { id: 's1', title: 'Book flight', completed: true },
      { id: 's2', title: 'Pack bag', completed: false },
    ]);

    expect(mapTaskRow(legacyRow).steps).toEqual([]);
    expect(mapTaskRow({ ...legacyRow, steps_json: null }).steps).toEqual([]);
    expect(mapTaskRow({ ...legacyRow, steps_json: '{bad-json' }).steps).toEqual([]);
    expect(mapTaskRow({ ...legacyRow, steps_json: stepsJson }).steps).toEqual([
      { id: 's1', title: 'Book flight', completed: true },
      { id: 's2', title: 'Pack bag', completed: false },
    ]);
  });
});
