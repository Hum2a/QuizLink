export interface Quiz {
  id: string;
  title: string;
  description?: string;
  category?: string;
  difficulty: string;
  question_count?: number;
  time_limit?: number;
  times_played?: number;
}

export interface Question {
  id: string;
  question: string;
  options: string[];
  correct_answer: string;
  explanation?: string;
}
