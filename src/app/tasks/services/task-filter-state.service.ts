import { Injectable } from '@angular/core';

export type DueDateFilter = 'all' | 'overdue' | 'today' | 'upcoming' | 'none';

@Injectable({ providedIn: 'root' })
export class TaskFilterStateService {
  private dueDateFilter: DueDateFilter = 'all';

  getDueDateFilter(): DueDateFilter {
    return this.dueDateFilter;
  }

  setDueDateFilter(filter: DueDateFilter): void {
    this.dueDateFilter = filter;
  }

  reset(): void {
    this.dueDateFilter = 'all';
  }
}
