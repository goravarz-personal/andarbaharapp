import type { Prisma } from '@prisma/client';

/**
 * Writes down what an admin just did, in the same transaction as doing it, so
 * there is never a change without a line for it or a line without a change.
 */
export async function logChange(
  tx: Prisma.TransactionClient,
  actor: { id: string; displayName: string; groupId: string },
  summary: string,
  gameId?: string,
): Promise<void> {
  await tx.change.create({
    data: {
      groupId: actor.groupId,
      actorId: actor.id,
      actorName: actor.displayName,
      summary,
      gameId: gameId ?? null,
    },
  });
}
