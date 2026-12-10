import { createContext } from 'react';
import type {
  PlayHistoryEntry,
  Recommendation,
  UserPreference,
} from '../services/recommendationEngine';

export interface RecommendationContextType {
  recommendations: Recommendation[];
  userPreferences: UserPreference | null;
  loading: boolean;
  error: string | null;
  refreshRecommendations: () => Promise<void>;
  updatePreferences: (playHistory: PlayHistoryEntry) => Promise<void>;
  getCategoryRecommendations: (category: string) => Promise<Recommendation[]>;
  getDifficultyRecommendations: (
    difficulty: 'easy' | 'medium' | 'hard'
  ) => Promise<Recommendation[]>;
  getTrendingRecommendations: () => Promise<Recommendation[]>;
  getSimilarUserRecommendations: () => Promise<Recommendation[]>;
}

export const RecommendationContext = createContext<
  RecommendationContextType | undefined
>(undefined);
