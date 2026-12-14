import { AiModelId } from './ai-provider.port';
import { TranslationKey } from '../i18n/translations';

export const AI_MODEL_LABEL_KEYS: Record<AiModelId, TranslationKey> = {
  'gemini-3.8-flash': 'aiSettings.model.flash38',
  'gemini-3.6-flash': 'aiSettings.model.flash36',
  'gemini-3.5-flash-lite': 'aiSettings.model.flashLite',
};
