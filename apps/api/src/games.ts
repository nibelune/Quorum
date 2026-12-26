import { randomInt } from "node:crypto";
import { games, quizzes } from "@quorum/db";
import { createGame } from "@quorum/game-engine";
import { CreatedGame, CreateGameInput, GameId, HostToken } from "@quorum/protocol";
import { signToken } from "@quorum/protocol/token";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Deps } from "./app.ts";

const GAME_TTL_SECONDS = 2 * 60 * 60;
const HOST_TOKEN_TTL_MS = 15 * 60 * 1000;
const REMOTE_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export function gameRoutes(app: FastifyInstance, { db, redis, sessionSecret }: Deps): void {
  const api = app.withTypeProvider<ZodTypeProvider>();

  api.post("/api/games", { schema: { body: CreateGameInput, response: { 201: CreatedGame, 404: z.null() } } }, async (request, reply) => {
    const [quiz] = await db
      .select({ title: quizzes.title, questions: quizzes.questions })
      .from(quizzes)
      .where(and(eq(quizzes.id, request.body.quizId), eq(quizzes.ownerId, request.userId)));
    if (!quiz) return reply.code(404).send(null);

    const { quizId, mode } = request.body;
    const gameId = GameId.parse(crypto.randomUUID());
    const pin = await reservePin(redis, gameId);
    const state = createGame(pin, quiz.questions, mode, Math.random);
    // D'abord en base : le worker y ajoutera les résultats de la partie (ADR 0014).
    await db.insert(games).values({ id: gameId, ownerId: request.userId, quizId, title: quiz.title, mode, questions: state.questions });
    await redis
      .multi()
      .set(`game:${gameId}:state`, JSON.stringify(state), "EX", GAME_TTL_SECONDS)
      .set(`game:${gameId}:owner`, request.userId, "EX", GAME_TTL_SECONDS)
      .exec();
    return reply.code(201).send({ gameId, pin });
  });

  // Les deux jetons donnent le rôle animateur. L'écran public redemande le sien quand il expire ; la télécommande, ouverte
  // sur un téléphone sans session, ne le peut pas : le sien couvre une longue soirée (ADR 0016).
  for (const [name, ttl] of [
    ["host-token", HOST_TOKEN_TTL_MS],
    ["remote-token", REMOTE_TOKEN_TTL_MS],
  ] as const) {
    api.post(
      `/api/games/:id/${name}`,
      { schema: { params: z.object({ id: GameId }), response: { 200: HostToken, 404: z.null() } } },
      async (request, reply) => {
        const gameId = request.params.id;
        if ((await redis.get(`game:${gameId}:owner`)) !== request.userId) return reply.code(404).send(null);
        return { token: signToken({ role: "host", gameId, exp: Date.now() + ttl }, sessionSecret) };
      },
    );
  }
}

// Un PIN libre est trouvé du premier coup tant que les parties en cours se comptent en milliers.
async function reservePin(redis: Redis, gameId: GameId): Promise<string> {
  for (;;) {
    const pin = String(randomInt(0, 1_000_000)).padStart(6, "0");
    if (await redis.set(`pin:${pin}`, gameId, "EX", GAME_TTL_SECONDS, "NX")) return pin;
  }
}
