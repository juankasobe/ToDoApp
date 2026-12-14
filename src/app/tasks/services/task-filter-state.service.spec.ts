import { TestBed } from '@angular/core/testing';

import { TaskFilterStateService } from './task-filter-state.service';

describe('TaskFilterStateService', () => {
  let service: TaskFilterStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(TaskFilterStateService);
  });

  it('defaults to all and preserves selected due-date filter across reads', () => {
    expect(service.getDueDateFilter()).toBe('all');

    service.setDueDateFilter('today');
    expect(service.getDueDateFilter()).toBe('today');

    service.setDueDateFilter('overdue');
    expect(service.getDueDateFilter()).toBe('overdue');

    service.reset();
    expect(service.getDueDateFilter()).toBe('all');
  });
});
