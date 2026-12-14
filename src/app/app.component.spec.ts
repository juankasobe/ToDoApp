import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { Platform } from '@ionic/angular';
import { Subject } from 'rxjs';

import { AppComponent } from './app.component';
import { CategoryService } from './categories/services/category.service';
import { TaskRepository } from './core/data-access/task.repository';
import { NotificationService } from './core/notifications/notification.service';
import { AppSettingsService } from './core/settings/app-settings.service';
import { SQLiteService } from './core/storage/sqlite.service';

@Component({ standalone: false, template: '' })
class RouteStubComponent {}

describe('AppComponent', () => {
  let categoryService: jasmine.SpyObj<CategoryService>;
  let sqliteService: jasmine.SpyObj<SQLiteService>;
  let taskRepository: jasmine.SpyObj<TaskRepository>;
  let appSettingsService: jasmine.SpyObj<AppSettingsService>;
  let notificationService: jasmine.SpyObj<NotificationService>;
  let consoleErrorSpy: jasmine.Spy<typeof console.error>;
  let categoryChanges: Subject<void>;

  beforeEach(async () => {
    categoryService = jasmine.createSpyObj<CategoryService>('CategoryService', ['getMenuFilters']);
    categoryChanges = new Subject<void>();
    Object.defineProperty(categoryService, 'categoryChanges$', { value: categoryChanges.asObservable() });
    sqliteService = jasmine.createSpyObj<SQLiteService>('SQLiteService', ['initialize']);
    taskRepository = jasmine.createSpyObj<TaskRepository>('TaskRepository', ['list']);
    appSettingsService = jasmine.createSpyObj<AppSettingsService>('AppSettingsService', ['getDailySummarySettings']);
    notificationService = jasmine.createSpyObj<NotificationService>('NotificationService', ['resyncAll']);
    taskRepository.list.and.resolveTo([]);
    appSettingsService.getDailySummarySettings.and.resolveTo({ enabled: false, time: '09:00' });
    notificationService.resyncAll.and.resolveTo();
    consoleErrorSpy = spyOn(console, 'error');
    sqliteService.initialize.and.callFake(() => Promise.resolve({} as never));
    categoryService.getMenuFilters.and.resolveTo([
      { label: 'All Tasks', filter: { kind: 'all' } },
      { label: 'Uncategorized', filter: { kind: 'uncategorized' } },
      { label: 'Health', filter: { kind: 'category', categoryId: 'health' } },
    ]);

    await TestBed.configureTestingModule({
      declarations: [AppComponent, RouteStubComponent],
      imports: [
        RouterTestingModule.withRoutes([
          { path: 'tasks', component: RouteStubComponent },
          { path: 'tasks/uncategorized', component: RouteStubComponent },
          { path: 'tasks/category/:categoryId', component: RouteStubComponent },
          { path: 'tasks/new', component: RouteStubComponent },
          { path: 'categories', component: RouteStubComponent },
          { path: 'settings', component: RouteStubComponent },
        ]),
      ],
      providers: [
        { provide: Platform, useValue: { ready: () => Promise.resolve() } },
        { provide: SQLiteService, useValue: sqliteService },
        { provide: CategoryService, useValue: categoryService },
        { provide: TaskRepository, useValue: taskRepository },
        { provide: AppSettingsService, useValue: appSettingsService },
        { provide: NotificationService, useValue: notificationService },
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('renders DoneDay in the app shell and startup-error toolbar', async () => {
    const shellFixture = TestBed.createComponent(AppComponent);

    await shellFixture.whenStable();
    shellFixture.detectChanges();

    expect(shellFixture.nativeElement.querySelector('ion-menu ion-title').textContent.trim()).toBe('DoneDay');

    sqliteService.initialize.and.rejectWith(new Error('sqlite-failed'));
    const errorFixture = TestBed.createComponent(AppComponent);

    await errorFixture.whenStable();
    errorFixture.detectChanges();

    expect(errorFixture.nativeElement.querySelector('ion-header ion-title').textContent.trim()).toBe('DoneDay');
  });

  it('loads side-menu entries for all tasks, uncategorized tasks, and categories', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;

    await app.loadMenuItems();

    expect(app.menuItems).toEqual([
      { label: 'All Tasks', url: '/tasks' },
      { label: 'Uncategorized', url: '/tasks/uncategorized' },
      { label: 'Health', url: '/tasks/category/health' },
    ]);
  });

  it('marks each fixed destination active only for its exact route', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const router = TestBed.inject(Router);

    await renderMenuAt(fixture, router, '/tasks/new');

    expect(menuItemByLabel(fixture, 'New Task').classList).toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'Categories').classList).not.toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'All Tasks').classList).not.toContain('menu-link--active');

    await renderMenuAt(fixture, router, '/categories');

    expect(menuItemByLabel(fixture, 'Categories').classList).toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'New Task').classList).not.toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'Settings').classList).not.toContain('menu-link--active');

    await renderMenuAt(fixture, router, '/settings');

    expect(menuItemByLabel(fixture, 'Settings').classList).toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'Categories').classList).not.toContain('menu-link--active');
  });

  it('keeps dynamic category destinations and activates only the matching category route', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const router = TestBed.inject(Router);

    await renderMenuAt(fixture, router, '/categories');

    const healthLink = menuItemByLabel(fixture, 'Health');
    healthLink.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(router.url).toBe('/tasks/category/health');
    expect(healthLink.classList).toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'All Tasks').classList).not.toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'Uncategorized').classList).not.toContain('menu-link--active');
  });

  it('keeps distinct dynamic category routes mutually exclusive when the active route changes', async () => {
    categoryService.getMenuFilters.and.resolveTo([
      { label: 'All Tasks', filter: { kind: 'all' } },
      { label: 'Uncategorized', filter: { kind: 'uncategorized' } },
      { label: 'Health', filter: { kind: 'category', categoryId: 'health' } },
      { label: 'Home', filter: { kind: 'category', categoryId: 'home' } },
    ]);
    const fixture = TestBed.createComponent(AppComponent);
    const router = TestBed.inject(Router);

    await renderMenuAt(fixture, router, '/tasks/category/health');

    expect(menuItemByLabel(fixture, 'Health').classList).toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'Home').classList).not.toContain('menu-link--active');

    await renderMenuAt(fixture, router, '/tasks/category/home');

    expect(menuItemByLabel(fixture, 'Home').classList).toContain('menu-link--active');
    expect(menuItemByLabel(fixture, 'Health').classList).not.toContain('menu-link--active');
  });

  it('renders transparent Ionic list hosts so the menu shell remains visible between navigation rows', async () => {
    const fixture = TestBed.createComponent(AppComponent);

    await fixture.componentInstance.loadMenuItems();
    fixture.detectChanges();

    const menuLists = fixture.nativeElement.querySelectorAll('ion-list') as NodeListOf<HTMLElement>;

    expect(menuLists.length).toBe(2);
    expect(componentStyleRules().join('\n')).toContain('--ion-item-background: transparent');
    expect(componentStyleRules().join('\n')).toContain('--background: transparent');
  });

  it('keeps decorative menu artwork hidden and inert while navigation remains available above it', async () => {
    const fixture = TestBed.createComponent(AppComponent);

    await fixture.componentInstance.loadMenuItems();
    fixture.detectChanges();

    const decoration = fixture.nativeElement.querySelector('.menu-decoration') as HTMLElement;
    const menuLinks = fixture.nativeElement.querySelectorAll('ion-item.menu-link');

    expect(decoration.getAttribute('aria-hidden')).toBe('true');
    expect(decoration.querySelectorAll('a, button, input, [tabindex]').length).toBe(0);
    expect(componentStyleRules().join('\n')).toContain('pointer-events: none');
    expect(menuLinks.length).toBe(6);
    expect(componentStyleRules().join('\n')).toContain('z-index: 1');
  });

  it('renders the startup-error shell and exposes its existing retry action', async () => {
    sqliteService.initialize.and.rejectWith(new Error('sqlite-failed'));
    const fixture = TestBed.createComponent(AppComponent);

    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('ion-card-title').textContent).toContain('Local storage unavailable');
    expect(fixture.nativeElement.querySelector('ion-card-content').textContent).toContain('Local storage could not start');
    expect(fixture.nativeElement.querySelector('ion-button').textContent).toContain('Try Again');
    expect(fixture.nativeElement.querySelector('ion-menu')).toBeNull();
  });

  it('renders a keyboard menu link with a visible-focus style contract and unchanged destination label', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    const router = TestBed.inject(Router);

    await renderMenuAt(fixture, router, '/tasks/new');

    const newTaskLink = menuItemByLabel(fixture, 'New Task');

    expect(menuFocusStyleRule()).toContain('outline: 2px solid #ffd88a');
    expect(newTaskLink.textContent).toContain('New Task');
  });

  it('renders menu links and compiles narrow-width and reduced-motion CSS contracts', async () => {
    const fixture = TestBed.createComponent(AppComponent);

    await fixture.componentInstance.loadMenuItems();
    fixture.detectChanges();

    const compiledResponsiveStyles = compiledResponsiveMenuStyles();

    expect(fixture.nativeElement.querySelectorAll('ion-item.menu-link').length).toBe(6);
    expect(compiledResponsiveStyles).toContain('@media (max-width: 20rem)');
    expect(compiledResponsiveStyles).toContain('--width: 100vw');
    expect(compiledResponsiveStyles).toContain('@media (prefers-reduced-motion: reduce)');
    expect(compiledResponsiveStyles).toContain('transition: none');
    expect(compiledResponsiveStyles).toContain('animation: none');
  });

  it('refreshes a renamed category menu label through the category change notification', async () => {
    categoryService.getMenuFilters.and.returnValues(
      Promise.resolve([
        { label: 'All Tasks', filter: { kind: 'all' as const } },
        { label: 'Home', filter: { kind: 'category' as const, categoryId: 'home' } },
      ]),
      Promise.resolve([
        { label: 'All Tasks', filter: { kind: 'all' as const } },
        { label: 'House', filter: { kind: 'category' as const, categoryId: 'home' } },
      ]),
    );
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;

    await fixture.whenStable();
    app.ngOnInit();
    categoryChanges.next();
    await fixture.whenStable();

    expect(app.menuItems).toEqual([
      { label: 'All Tasks', url: '/tasks' },
      { label: 'House', url: '/tasks/category/home' },
    ]);
  });

  it('renders refreshed category entries while preserving fixed management links', async () => {
    categoryService.getMenuFilters.and.returnValues(
      Promise.resolve([
        { label: 'All Tasks', filter: { kind: 'all' as const } },
        { label: 'Home', filter: { kind: 'category' as const, categoryId: 'home' } },
      ]),
      Promise.resolve([
        { label: 'All Tasks', filter: { kind: 'all' as const } },
        { label: 'House', filter: { kind: 'category' as const, categoryId: 'home' } },
      ]),
    );
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;

    await fixture.whenStable();
    app.ngOnInit();
    await app.loadMenuItems();
    fixture.detectChanges();
    categoryChanges.next();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('House');
    expect(fixture.nativeElement.textContent).not.toContain('Home');
    expect(menuItemByLabel(fixture, 'New Task').textContent).toContain('New Task');
    expect(menuItemByLabel(fixture, 'Categories').textContent).toContain('Categories');
  });

  it('keeps the current menu when a category-change reload fails', async () => {
    const reloadError = new Error('menu-load-failed');
    categoryService.getMenuFilters.and.resolveTo([
      { label: 'All Tasks', filter: { kind: 'all' as const } },
      { label: 'Home', filter: { kind: 'category' as const, categoryId: 'home' } },
    ]);
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;

    await fixture.whenStable();
    await app.loadMenuItems();
    categoryService.getMenuFilters.and.rejectWith(reloadError);
    app.ngOnInit();
    const reloadSpy = spyOn(app as unknown as { reloadMenuItemsSafely: (source: string) => Promise<void> }, 'reloadMenuItemsSafely').and.callThrough();
    categoryChanges.next();
    await reloadSpy.calls.mostRecent().returnValue;

    expect(app.menuItems).toEqual([
      { label: 'All Tasks', url: '/tasks' },
      { label: 'Home', url: '/tasks/category/home' },
    ]);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Category-change menu reload failed.', reloadError);
  });

  it('keeps the current menu when a menu-open reload fails', async () => {
    const reloadError = new Error('menu-load-failed');
    categoryService.getMenuFilters.and.resolveTo([
      { label: 'All Tasks', filter: { kind: 'all' as const } },
      { label: 'Home', filter: { kind: 'category' as const, categoryId: 'home' } },
    ]);
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;

    await app.loadMenuItems();
    categoryService.getMenuFilters.and.rejectWith(reloadError);

    await app.onMenuWillOpen();

    expect(app.menuItems).toEqual([
      { label: 'All Tasks', url: '/tasks' },
      { label: 'Home', url: '/tasks/category/home' },
    ]);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Menu-open menu reload failed.', reloadError);
  });

  it('shows a retryable startup error when SQLite initialization fails', async () => {
    const error = new Error('sqlite-failed');
    sqliteService.initialize.and.rejectWith(error);
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;

    await fixture.whenStable();

    expect(app.startupErrorMessage).toContain('Local storage could not start');
    expect(app.isInitializing).toBeFalse();
    expect(consoleErrorSpy).toHaveBeenCalledWith('SQLite startup initialization failed.', error);
  });

  it('clears the startup error after a successful retry', async () => {
    sqliteService.initialize.and.rejectWith(new Error('sqlite-failed'));
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    await fixture.whenStable();
    sqliteService.initialize.and.resolveTo();

    await app.retryStartup();

    expect(sqliteService.initialize).toHaveBeenCalledTimes(2);
    expect(app.startupErrorMessage).toBe('');
    expect(app.menuItems.length).toBe(3);
  });

});

async function renderMenuAt(fixture: ReturnType<typeof TestBed.createComponent<AppComponent>>, router: Router, url: string): Promise<void> {
  await fixture.componentInstance.loadMenuItems();
  fixture.detectChanges();
  await router.navigateByUrl(url);
  await fixture.whenStable();
  fixture.detectChanges();
}

function menuItemByLabel(fixture: ReturnType<typeof TestBed.createComponent<AppComponent>>, label: string): HTMLElement {
  const items = fixture.nativeElement.querySelectorAll('ion-item') as NodeListOf<HTMLElement>;
  const item = Array.from(items).find((element) => element.textContent?.trim() === label);

  expect(item).withContext(`Expected a menu item labelled ${label}`).toBeDefined();
  return item as HTMLElement;
}

function menuFocusStyleRule(): string {
  return componentStyleRules().find((rule) => rule.includes('outline: 2px solid #ffd88a')) ?? '';
}

function compiledResponsiveMenuStyles(): string {
  return componentStyleRules().filter((rule) => rule.includes('@media')).join('\n');
}

function componentStyleRules(): string[] {
  return (AppComponent as unknown as { ɵcmp: { styles: string[] } }).ɵcmp.styles;
}
