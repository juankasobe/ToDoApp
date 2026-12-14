import { Component, inject } from '@angular/core';

import { I18nService } from '../../core/i18n/i18n.service';
import { TranslationKey } from '../../core/i18n/translations';
import { Category } from '../models/category.model';
import { CATEGORY_ERROR_CODE, CategoryErrorCode } from '../models/category-error';
import { CategoryService } from '../services/category.service';

const CATEGORY_ERROR_KEYS: Record<CategoryErrorCode, TranslationKey> = {
  [CATEGORY_ERROR_CODE.EMPTY_NAME]: 'categories.error.emptyName',
  [CATEGORY_ERROR_CODE.NOT_EMPTY]: 'categories.error.notEmpty',
  [CATEGORY_ERROR_CODE.DUPLICATE_NAME]: 'categories.error.duplicateName',
  [CATEGORY_ERROR_CODE.NOT_FOUND]: 'categories.error.notFound',
};

@Component({
  selector: 'app-category-manage',
  templateUrl: './category-manage.page.html',
  styleUrls: ['./category-manage.page.scss'],
  standalone: false,
})
export class CategoryManagePage {
  categories: Category[] = [];
  name = '';
  errorMessage = '';
  canRetryCategoryLoad = false;
  editingCategoryId: string | null = null;
  editingName = '';

  private readonly categoryService = inject(CategoryService);
  readonly i18n = inject(I18nService);
  private retryCategoryLoadErrorKey: TranslationKey = 'categories.error.load';

  async ionViewWillEnter(): Promise<void> {
    this.resetEditing();
    await this.reloadCategories('categories.error.load');
  }

  async createCategory(): Promise<void> {
    this.errorMessage = '';

    try {
      await this.categoryService.create({ name: this.name });
      this.name = '';
      await this.loadCategories();
    } catch (error) {
      this.errorMessage = this.toErrorMessage(error);
    }
  }

  async deleteCategory(id: string): Promise<void> {
    this.errorMessage = '';

    try {
      await this.categoryService.delete(id);
      await this.loadCategories();
    } catch (error) {
      this.errorMessage = this.toErrorMessage(error);
    }
  }

  startEditing(category: Category): void {
    this.errorMessage = '';
    this.editingCategoryId = category.id;
    this.editingName = category.name;
  }

  cancelEditing(): void {
    this.resetEditing();
  }

  async saveEditing(): Promise<void> {
    if (!this.editingCategoryId) {
      return;
    }

    this.errorMessage = '';

    try {
      await this.categoryService.rename(this.editingCategoryId, { name: this.editingName });
      this.resetEditing();
      await this.reloadCategories('categories.error.reloadAfterSave');
    } catch (error) {
      console.error('Category rename failed.', error);
      this.errorMessage = this.toErrorMessage(error);
    }
  }

  async retryCategoryLoad(): Promise<void> {
    await this.reloadCategories(this.retryCategoryLoadErrorKey);
  }

  private async loadCategories(): Promise<void> {
    this.categories = await this.categoryService.list();
  }

  private async reloadCategories(errorKey: TranslationKey): Promise<void> {
    this.errorMessage = '';
    this.canRetryCategoryLoad = false;
    this.retryCategoryLoadErrorKey = errorKey;

    try {
      await this.loadCategories();
    } catch (error) {
      console.error('Category list load failed.', error);
      this.errorMessage = this.i18n.t(errorKey);
      this.canRetryCategoryLoad = true;
    }
  }

  private resetEditing(): void {
    this.editingCategoryId = null;
    this.editingName = '';
  }

  private toErrorMessage(error: unknown): string {
    if (error instanceof Error && this.isCategoryErrorCode(error.message)) {
      return this.i18n.t(CATEGORY_ERROR_KEYS[error.message]);
    }

    return this.i18n.t('categories.error.saveFailed');
  }

  private isCategoryErrorCode(value: string): value is CategoryErrorCode {
    return Object.values(CATEGORY_ERROR_CODE).includes(value as CategoryErrorCode);
  }
}
