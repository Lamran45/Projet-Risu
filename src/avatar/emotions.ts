export const AVATAR_EMOTIONS = [
  'neutral',
  'happy',
  'sad',
  'surprised',
  'angry',
  'relaxed',
  'shy',
] as const;

export type AvatarEmotion = (typeof AVATAR_EMOTIONS)[number];

export const AVATAR_GESTURES = [
  'none',
  'wave',
  'nod',
  'shake',
  'cheer',
  'think',
  'motivated',
] as const;

export type AvatarGesture = (typeof AVATAR_GESTURES)[number];

export interface AvatarExpressionCommand {
  emotion?: AvatarEmotion;
  gesture?: AvatarGesture;
}

export const GESTURE_DURATIONS_SEC: Record<Exclude<AvatarGesture, 'none'>, number> = {
  wave: 1.0,
  nod: 1.4,
  shake: 1.5,
  cheer: 2.1,
  think: 2.6,
  motivated: 2.3,
};

export const EMOTION_LABELS: Record<AvatarEmotion, string> = {
  neutral: 'Neutre',
  happy: 'Joyeux',
  sad: 'Triste',
  surprised: 'Surpris',
  angry: 'Fâché',
  relaxed: 'Détendu',
  shy: 'Timide',
};

export const GESTURE_LABELS: Record<Exclude<AvatarGesture, 'none'>, string> = {
  wave: 'Coucou',
  nod: 'Oui (hoche)',
  shake: 'Non',
  cheer: 'Bravo',
  think: 'Réfléchit',
  motivated: 'Motivé',
};
