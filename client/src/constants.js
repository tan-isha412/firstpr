// Must match FEED_LANGUAGES in server/services/githubService.js
export const LANGUAGES = [
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'go', label: 'Go' },
];

// Must match the status enum in server/models/Contribution.js
export const STATUSES = [
  { value: 'saved', label: 'Saved' },
  { value: 'working', label: 'Working' },
  { value: 'pr_opened', label: 'PR opened' },
  { value: 'merged', label: 'Merged' },
];

export const SKILL_LEVELS = ['Beginner', 'Intermediate', 'Advanced'];

// The three hints, in order
export const RUNGS = ['Where to look.', 'What to look for there.', 'A short plan. Still no code.'];
