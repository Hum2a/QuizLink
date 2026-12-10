import { createContext } from 'react';
import type {
  Achievement,
  AchievementRequirement,
  UserAchievement,
} from '../types/achievements';

export interface AchievementContextType {
  userAchievements: UserAchievement[];
  unlockedAchievements: UserAchievement[];
  lockedAchievements: Achievement[];
  totalPoints: number;
  unlockedCount: number;
  totalCount: number;
  checkAchievement: (
    requirement: AchievementRequirement,
    value: number
  ) => void;
  unlockAchievement: (achievementId: string) => void;
  getProgress: (achievementId: string) => number;
  isUnlocked: (achievementId: string) => boolean;
  getRecentUnlocks: (count?: number) => UserAchievement[];
  loading: boolean;
  error: string | null;
}

export const AchievementContext = createContext<
  AchievementContextType | undefined
>(undefined);
