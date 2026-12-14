import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Platform } from '@ionic/angular';
import { Subscription, skip } from 'rxjs';

import { CategoryService, MenuFilter } from './categories/services/category.service';
import { TaskRepository } from './core/data-access/task.repository';
import { I18nService } from './core/i18n/i18n.service';
import { NotificationService } from './core/notifications/notification.service';
import { AppSettingsService } from './core/settings/app-settings.service';
import { SQLiteService } from './core/storage/sqlite.service';

export type MenuItem = {
  label: string;
  url: string;
};

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  standalone: false,
})
export class AppComponent implements OnInit, OnDestroy {
  menuItems: MenuItem[] = [];
  startupErrorMessage = '';
  isInitializing = true;

  private readonly platform = inject(Platform);
  private readonly sqliteService = inject(SQLiteService);
  private readonly categoryService = inject(CategoryService);
  private readonly taskRepository = inject(TaskRepository);
  private readonly appSettingsService = inject(AppSettingsService);
  private readonly notificationService = inject(NotificationService);
  readonly i18n = inject(I18nService);
  private categoryChangesSubscription?: Subscription;
  private languageChangesSubscription?: Subscription;

  constructor() {
    void this.initializeApp();
  }

  ngOnInit(): void {
    this.categoryChangesSubscription = this.categoryService.categoryChanges$.subscribe(() => {
      void this.reloadMenuItemsSafely('Category-change');
    });
    this.languageChangesSubscription = this.i18n.language$.pipe(skip(1)).subscribe(() => {
      void this.reloadMenuItemsSafely('Category-change');
    });
  }

  ngOnDestroy(): void {
    this.categoryChangesSubscription?.unsubscribe();
    this.languageChangesSubscription?.unsubscribe();
  }

  retryStartup(): Promise<void> {
    return this.initializeApp();
  }

  private async initializeApp(): Promise<void> {
    this.isInitializing = true;
    this.startupErrorMessage = '';

    try {
      await this.platform.ready();
      await this.sqliteService.initialize();
      await this.initializeLanguageBestEffort();
      await this.loadMenuItems();
      void this.resyncNotificationsBestEffort();
    } catch (error) {
      console.error('SQLite startup initialization failed.', error);
      this.startupErrorMessage = this.i18n.t('app.startupError');
    } finally {
      this.isInitializing = false;
    }
  }

  async loadMenuItems(): Promise<void> {
    const filters = await this.categoryService.getMenuFilters();
    this.menuItems = filters.map((item) => ({ label: this.toMenuLabel(item), url: this.toUrl(item) }));
  }

  onMenuWillOpen(): Promise<void> {
    return this.reloadMenuItemsSafely('Menu-open');
  }

  private async initializeLanguageBestEffort(): Promise<void> {
    try {
      const saved = typeof this.appSettingsService.getAppLanguage === 'function'
        ? await this.appSettingsService.getAppLanguage()
        : null;
      this.i18n.setLanguage(saved ?? this.i18n.detectInitialLanguage());
    } catch {
      this.i18n.setLanguage(this.i18n.detectInitialLanguage());
    }
  }

  private toMenuLabel(item: MenuFilter): string {
    if (item.filter.kind === 'all') {
      return this.i18n.t('menu.allTasks');
    }

    if (item.filter.kind === 'uncategorized') {
      return this.i18n.t('menu.uncategorized');
    }

    return item.label;
  }

  private async reloadMenuItemsSafely(source: 'Category-change' | 'Menu-open'): Promise<void> {
    try {
      await this.loadMenuItems();
    } catch (error) {
      console.error(`${source} menu reload failed.`, error);
    }
  }

  private async resyncNotificationsBestEffort(): Promise<void> {
    try {
      const [tasks, settings] = await Promise.all([
        this.taskRepository.list(),
        this.appSettingsService.getDailySummarySettings(),
      ]);
      await this.notificationService.resyncAll(tasks, settings);
    } catch (error) {
      console.error('Startup notification resync failed.', error);
    }
  }

  private toUrl(item: MenuFilter): string {
    if (item.filter.kind === 'uncategorized') {
      return '/tasks/uncategorized';
    }

    if (item.filter.kind === 'category') {
      return `/tasks/category/${item.filter.categoryId}`;
    }

    return '/tasks';
  }
}
