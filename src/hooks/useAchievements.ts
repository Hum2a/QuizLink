import { useContext } from 'react';
import {
  AchievementContext,
  type AchievementContextType,
} from '../contexts/achievement';

export const useAchievements = (): AchievementContextType => {
  const context = useContext(AchievementContext);
  if (context === undefined) {
    throw new Error(
      'useAchievements must be used within an AchievementProvider'
    );
  }
  return context;
};
