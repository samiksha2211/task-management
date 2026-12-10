-- Officer portal accounts: first-login password change, session revocation,
-- last login and reset requests. Existing accounts and sessions are unchanged
-- (mustChangePassword defaults to false, sessionVersion to 0).
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN "passwordChangedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "User" ADD COLUMN "lastLoginAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "resetRequestedAt" TIMESTAMP(3);
