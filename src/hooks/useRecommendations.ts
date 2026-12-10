import { useContext } from 'react';
import {
  RecommendationContext,
  type RecommendationContextType,
} from '../contexts/recommendation';

export const useRecommendations = (): RecommendationContextType => {
  const context = useContext(RecommendationContext);
  if (context === undefined) {
    throw new Error(
      'useRecommendations must be used within a RecommendationProvider'
    );
  }
  return context;
};
