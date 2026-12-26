import { z } from "zod";
import { ChoiceIndex, Nickname, Order, Pin, PlayerId, QuestionId, TeamId, TeamName, Word } from "./domain.ts";

export const PROTOCOL_VERSION = 10;

// En mode équipes, le joueur crée une équipe ou en rejoint une existante.
export const TeamChoice = z.union([z.object({ create: TeamName }), z.object({ join: TeamId })]);
export type TeamChoice = z.infer<typeof TeamChoice>;

export const Step = z.enum(["question", "reveal", "leaderboard"]);
export type Step = z.infer<typeof Step>;

export const ClientMessage = z.discriminatedUnion("type", [
  // Toute version est acceptée ici : un client périmé doit recevoir `reload`, pas une erreur de validation.
  z.object({
    type: z.literal("hello"),
    protocolVersion: z.int(),
    token: z.string().optional(),
    // Reconnexion : dernier événement reçu. Le serveur renvoie la suite, ou un snapshot si elle n'est plus dans le stream.
    lastSeq: z.int().nonnegative().optional(),
  }),
  // Synchronisation d'horloge : t est l'heure du client à l'envoi, renvoyée telle quelle dans le pong.
  z.object({ type: z.literal("ping"), t: z.number() }),
  // Avant de rejoindre : le serveur répond par la vue `visitor` (mode et équipes), puis tient la liste des équipes à jour.
  z.object({ type: z.literal("lookup"), pin: Pin }),
  // Rejoint la partie trouvée par `lookup`.
  z.object({ type: z.literal("join"), nickname: Nickname, team: TeamChoice.optional() }),
  z.object({ type: z.literal("answer"), questionId: QuestionId, choiceIndex: ChoiceIndex }),
  // Réponse à une remise dans l'ordre.
  z.object({ type: z.literal("order"), questionId: QuestionId, order: Order }),
  // Réponse à un nuage de mots.
  z.object({ type: z.literal("word"), questionId: QuestionId, text: Word }),
  // Le joueur quitte la partie : il en est retiré comme s'il était exclu, et son successeur répond pour son équipe.
  z.object({ type: z.literal("leave") }),
  z.object({ type: z.literal("start") }),
  // L'étape que l'animateur fait avancer : un `next` en retard (double-clic) ne fait pas sauter la suivante.
  z.object({ type: z.literal("next"), from: Step }),
  z.object({ type: z.literal("kick"), playerId: PlayerId }),
  // Retire de l'écran public un mot déplacé, pendant la révélation d'un nuage de mots.
  z.object({ type: z.literal("hide_word"), text: Word }),
  z.object({ type: z.literal("end") }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;
