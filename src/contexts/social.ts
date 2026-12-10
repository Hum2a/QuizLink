import { createContext } from 'react';
import type {
  Friend,
  FriendRequest,
  LeaderboardEntry,
  QuizChallenge,
  SocialActivity,
  SocialNotification,
  SocialStats,
} from '../services/databaseSocialService';

export interface SocialContextType {
  friends: Friend[];
  friendRequests: FriendRequest[];
  loading: boolean;
  error: string | null;
  leaderboard: LeaderboardEntry[];
  userRank: number;
  socialFeed: SocialActivity[];
  notifications: SocialNotification[];
  unreadNotifications: number;
  quizChallenges: QuizChallenge[];
  socialStats: SocialStats | null;
  refreshFriends: () => Promise<void>;
  sendFriendRequest: (toUserId: string, message?: string) => Promise<void>;
  acceptFriendRequest: (requestId: string) => Promise<void>;
  declineFriendRequest: (requestId: string) => Promise<void>;
  removeFriend: (friendId: string) => Promise<void>;
  refreshLeaderboard: (
    timeFrame?: 'daily' | 'weekly' | 'monthly' | 'all-time'
  ) => Promise<void>;
  refreshSocialFeed: () => Promise<void>;
  addSocialActivity: (
    activity: Omit<SocialActivity, 'id' | 'createdAt'>
  ) => Promise<void>;
  refreshNotifications: () => Promise<void>;
  markNotificationAsRead: (notificationId: string) => Promise<void>;
  markAllNotificationsAsRead: () => Promise<void>;
  createQuizChallenge: (
    toUserId: string,
    quizId: string,
    quizTitle: string,
    message?: string
  ) => Promise<void>;
  refreshQuizChallenges: () => Promise<void>;
  acceptQuizChallenge: (challengeId: string) => Promise<void>;
  declineQuizChallenge: (challengeId: string) => Promise<void>;
  refreshSocialStats: () => Promise<void>;
  updateSocialStats: (stats: Partial<SocialStats>) => Promise<void>;
}

export const SocialContext = createContext<SocialContextType | undefined>(
  undefined
);
