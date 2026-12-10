import { useContext } from 'react';
import {
  SocialContext,
  type SocialContextType,
} from '../contexts/social';

export const useSocial = (): SocialContextType => {
  const context = useContext(SocialContext);
  if (context === undefined) {
    throw new Error('useSocial must be used within a SocialProvider');
  }
  return context;
};
