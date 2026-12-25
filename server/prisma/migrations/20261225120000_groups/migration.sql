-- One app, many groups. Everybody and everything that is already here becomes
-- the first group: same people, same admins, same nights, same change log.
--
-- Who runs the whole app is settled when the server starts, because only it
-- knows ADMIN_USERNAME - see ensureAdminExists in src/bootstrap.ts.

-- DropIndex
DROP INDEX "Game_playedOn_idx";

-- DropIndex
DROP INDEX "Change_at_idx";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "managedByGroupId" TEXT;

-- AlterTable
ALTER TABLE "Game" ADD COLUMN     "groupId" TEXT;

-- AlterTable
ALTER TABLE "Change" ADD COLUMN     "groupId" TEXT;

-- CreateTable
CREATE TABLE "Group" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Group_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'PLAYER',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "invitedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- Move what exists into the first group. A brand new database has nobody in it
-- and gets no group.
INSERT INTO "Group" ("id", "name", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Our group', MIN("createdAt"), CURRENT_TIMESTAMP
FROM "User"
HAVING COUNT(*) > 0;

-- Somebody who had been deactivated has left the group. Their account stays
-- switched off as well.
INSERT INTO "Membership" ("id", "groupId", "userId", "role", "joinedAt", "leftAt")
SELECT gen_random_uuid()::text, g."id", u."id",
       CASE WHEN u."isActive" THEN u."role" ELSE 'PLAYER' END,
       u."createdAt",
       CASE WHEN u."isActive" THEN NULL ELSE u."updatedAt" END
FROM "User" u CROSS JOIN "Group" g;

-- Every login so far was handed out by this group's admins.
UPDATE "User" SET "managedByGroupId" = (SELECT "id" FROM "Group");
UPDATE "Game" SET "groupId" = (SELECT "id" FROM "Group");
UPDATE "Change" SET "groupId" = (SELECT "id" FROM "Group");

ALTER TABLE "Game" ALTER COLUMN "groupId" SET NOT NULL;
ALTER TABLE "Change" ALTER COLUMN "groupId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "Membership_userId_idx" ON "Membership"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_groupId_userId_key" ON "Membership"("groupId", "userId");

-- CreateIndex
CREATE INDEX "Invitation_userId_idx" ON "Invitation"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_groupId_userId_key" ON "Invitation"("groupId", "userId");

-- CreateIndex
CREATE INDEX "Game_groupId_playedOn_idx" ON "Game"("groupId", "playedOn");

-- CreateIndex
CREATE INDEX "Change_groupId_at_idx" ON "Change"("groupId", "at");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_managedByGroupId_fkey" FOREIGN KEY ("managedByGroupId") REFERENCES "Group"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Game" ADD CONSTRAINT "Game_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Change" ADD CONSTRAINT "Change_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

