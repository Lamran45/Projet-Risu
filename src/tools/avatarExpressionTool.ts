import {
  AVATAR_EMOTIONS,
  AVATAR_GESTURES,
  type AvatarEmotion,
  type AvatarExpressionCommand,
  type AvatarGesture,
} from '../avatar/emotions';
import type { ToolDefinition } from './toolRegistry';

export const AVATAR_EXPRESSION_TOOL_NAME = 'set_avatar_expression';

function isValidEmotion(value: unknown): value is AvatarEmotion {
  return (
    typeof value === 'string' &&
    (AVATAR_EMOTIONS as readonly string[]).includes(value)
  );
}

function isValidGesture(value: unknown): value is AvatarGesture {
  return (
    typeof value === 'string' &&
    (AVATAR_GESTURES as readonly string[]).includes(value)
  );
}

export function createAvatarExpressionTool(
  onExpression: (command: AvatarExpressionCommand) => void,
): ToolDefinition {
  return {
    name: AVATAR_EXPRESSION_TOOL_NAME,
    description:
      "Anime l'avatar 3D avec une émotion faciale et/ou un geste corporel. Utilise-le naturellement pour accompagner tes réponses (ex: wave quand tu dis bonjour/au revoir, happy quand tu es content, surprised quand une info t'étonne, sad pour une mauvaise nouvelle, nod pour approuver, shake pour dire non, cheer pour féliciter, think quand tu réfléchis).",
    parameters: {
      type: 'object',
      properties: {
        emotion: {
          type: 'string',
          description: 'Émotion faciale à afficher sur l’avatar.',
          enum: [...AVATAR_EMOTIONS],
        },
        gesture: {
          type: 'string',
          description: 'Geste corporel ponctuel à jouer sur l’avatar.',
          enum: [...AVATAR_GESTURES],
        },
      },
    },
    async execute(args) {
      const emotion = isValidEmotion(args.emotion) ? args.emotion : undefined;
      const gesture = isValidGesture(args.gesture) ? args.gesture : undefined;

      if (!emotion && !gesture) {
        return { ok: false, error: 'Aucune émotion ou geste valide fourni.' };
      }

      onExpression({ emotion, gesture });
      return {
        ok: true,
        applied: {
          ...(emotion ? { emotion } : {}),
          ...(gesture ? { gesture } : {}),
        },
      };
    },
  };
}
