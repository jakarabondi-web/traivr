-- The seed creates @traivr.demo accounts whose password is published in this
-- repository, one of them a super admin. Suspend them wherever this deploys
-- and end their sessions.
--
-- Guard: does nothing unless another active, email-verified super admin
-- outside @traivr.demo exists, so it can never lock the owner out.
-- A locally seeded database is unaffected: the seed runs after migrations.
WITH other_admin AS (
  SELECT 1
  FROM "users" u
  JOIN "user_roles" ur ON ur."userId" = u."id"
  JOIN "roles" r ON r."id" = ur."roleId"
  WHERE r."key" = 'SUPER_ADMIN'
    AND u."status" = 'ACTIVE'
    AND u."emailVerifiedAt" IS NOT NULL
    AND u."deletedAt" IS NULL
    AND lower(u."email") NOT LIKE '%@traivr.demo'
  LIMIT 1
), suspended AS (
  UPDATE "users"
  SET "status" = 'SUSPENDED',
      "sessionVersion" = "sessionVersion" + 1,
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE lower("email") LIKE '%@traivr.demo'
    AND "status" IN ('ACTIVE', 'PENDING')
    AND EXISTS (SELECT 1 FROM other_admin)
  RETURNING "id"
)
INSERT INTO "audit_logs" ("id", "action", "entityType", "entityId", "metadata")
SELECT gen_random_uuid()::text, 'user.status_changed', 'User', "id",
       '{"status":"SUSPENDED","reason":"published demo password"}'::jsonb
FROM suspended;
