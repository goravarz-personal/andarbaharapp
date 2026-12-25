-- Takes the database back to how it was before migration 20261225120000_groups,
-- for the version of the app from before there were groups. DEPLOYMENT.md says
-- when and how to run it. Never run automatically.
--
-- KEPT:    the first group, the one everything was moved into: its players and
--          every night on its books, whether played before or since.
-- REMOVED: every other group with its games and change log, and every account
--          that was never in the first group (SuperAdmins aside). For good,
--          so take a backup first.
--
-- It all happens or none of it does.

BEGIN;

-- The migration dated the first group by its oldest account, so no group
-- started since can be older.
CREATE TEMP TABLE keep ON COMMIT DROP AS
  SELECT "id" FROM "Group" ORDER BY "createdAt", "id" LIMIT 1;

DO $$ BEGIN
  IF (SELECT COUNT(*) FROM keep) = 0 THEN
    RAISE EXCEPTION 'There is no group to keep, so nothing was changed.';
  END IF;
END $$;

-- Seats, chips and costs go with their game.
DELETE FROM "Game" WHERE "groupId" <> (SELECT "id" FROM keep);
DELETE FROM "Change" WHERE "groupId" <> (SELECT "id" FROM keep);

-- Accounts from elsewhere. Anybody with a night on the first group's books is
-- spared whatever else is true, because deleting them would alter the night.
DELETE FROM "User" u
WHERE NOT u."isSuperAdmin"
  AND NOT EXISTS (
    SELECT 1 FROM "Membership" m
    WHERE m."userId" = u."id" AND m."groupId" = (SELECT "id" FROM keep))
  AND NOT EXISTS (SELECT 1 FROM "GamePlayer" p WHERE p."userId" = u."id")
  AND NOT EXISTS (SELECT 1 FROM "Game" g WHERE g."createdById" = u."id");

-- Role is about the whole app again.
UPDATE "User" u SET "role" = CASE
  WHEN u."isSuperAdmin" OR EXISTS (
    SELECT 1 FROM "Membership" m
    WHERE m."userId" = u."id" AND m."groupId" = (SELECT "id" FROM keep)
      AND m."leftAt" IS NULL AND m."role" = 'ADMIN')
  THEN 'ADMIN' ELSE 'PLAYER' END;

-- Having left the group used to be called deactivated. Without this, people
-- who left or were removed would be able to see the ledger again.
UPDATE "User" u SET "isActive" = false, "tokenVersion" = u."tokenVersion" + 1
WHERE u."isActive" AND NOT u."isSuperAdmin"
  AND NOT EXISTS (
    SELECT 1 FROM "Membership" m
    WHERE m."userId" = u."id" AND m."groupId" = (SELECT "id" FROM keep)
      AND m."leftAt" IS NULL);

-- The indexes and foreign keys on these columns go with them.
ALTER TABLE "Game" DROP COLUMN "groupId";
ALTER TABLE "Change" DROP COLUMN "groupId";
ALTER TABLE "User" DROP COLUMN "managedByGroupId", DROP COLUMN "isSuperAdmin";
DROP TABLE "Invitation";
DROP TABLE "Membership";
DROP TABLE "Group";

CREATE INDEX "Game_playedOn_idx" ON "Game"("playedOn");
CREATE INDEX "Change_at_idx" ON "Change"("at");

-- So that merging groups again later moves everything over again.
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261225120000_groups';

COMMIT;
