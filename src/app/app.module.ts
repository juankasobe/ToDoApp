import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { RouteReuseStrategy } from '@angular/router';

import { IonicModule, IonicRouteStrategy } from '@ionic/angular';

import { AppComponent } from './app.component';
import { AppRoutingModule } from './app-routing.module';
import { CategoryManagePage } from './categories/pages/category-manage.page';
import { AiProviderPort } from './core/ai/ai-provider.port';
import { CapacitorSecretStoreService } from './core/ai/capacitor-secret-store.service';
import { GeminiAiProvider } from './core/ai/gemini-ai.provider';
import { SecretStorePort } from './core/ai/secret-store.port';
import { SQLiteCategoryRepository } from './core/data-access/sqlite-category.repository';
import { SQLiteTaskRepository } from './core/data-access/sqlite-task.repository';
import { CategoryRepository } from './core/data-access/category.repository';
import { TaskRepository } from './core/data-access/task.repository';
import { SQLiteService } from './core/storage/sqlite.service';
import { AiSettingsCardComponent } from './settings/components/ai-settings-card.component';
import { SettingsPage } from './settings/pages/settings.page';
import { AiOverdueReviewModalComponent } from './tasks/components/ai-overdue-review-modal.component';
import { AiQuickCaptureModalComponent } from './tasks/components/ai-quick-capture-modal.component';
import { AiTaskBreakdownModalComponent } from './tasks/components/ai-task-breakdown-modal.component';
import { TaskCreatePage } from './tasks/pages/task-create.page';
import { TaskListPage } from './tasks/pages/task-list.page';

@NgModule({
  declarations: [
    AppComponent,
    TaskListPage,
    TaskCreatePage,
    CategoryManagePage,
    SettingsPage,
    AiSettingsCardComponent,
    AiQuickCaptureModalComponent,
    AiOverdueReviewModalComponent,
    AiTaskBreakdownModalComponent,
  ],
  imports: [BrowserModule, FormsModule, IonicModule.forRoot(), AppRoutingModule],
  providers: [
    SQLiteService,
    { provide: TaskRepository, useClass: SQLiteTaskRepository },
    { provide: CategoryRepository, useClass: SQLiteCategoryRepository },
    { provide: SecretStorePort, useClass: CapacitorSecretStoreService },
    { provide: AiProviderPort, useClass: GeminiAiProvider },
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
  ],
  bootstrap: [AppComponent],
})
export class AppModule {}
