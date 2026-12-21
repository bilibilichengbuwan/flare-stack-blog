-- One active grant per user+app. Every login used to insert a fresh
-- oauth_grant row, so the authorized-apps list stacked one entry per
-- sign-in (20:29 one, 20:32 another). Merge the duplicates first:
-- keep the newest active grant per (user_id, client_id), repoint its
-- codes/tokens at the keeper so live sessions survive, delete the
-- rest, then enforce uniqueness with a partial index (revoked rows
-- stay as history and do not block a later re-authorization).
-- A grant is a duplicate when a newer active grant exists for the
-- same user+app; the keeper is that newest row. (No TEMP table:
-- D1 refuses them.)
UPDATE `oauth_token`
SET `grant_id` = (
  SELECT k.`id`
  FROM `oauth_grant` g
  JOIN `oauth_grant` k
    ON k.`user_id` = g.`user_id`
    AND k.`client_id` = g.`client_id`
    AND k.`revoked_at` IS NULL
  WHERE g.`id` = `oauth_token`.`grant_id`
  ORDER BY k.`created_at` DESC, k.`id` DESC
  LIMIT 1
)
WHERE `grant_id` IN (
  SELECT g.`id`
  FROM `oauth_grant` g
  WHERE g.`revoked_at` IS NULL
    AND EXISTS (
      SELECT 1 FROM `oauth_grant` n
      WHERE n.`user_id` = g.`user_id`
        AND n.`client_id` = g.`client_id`
        AND n.`revoked_at` IS NULL
        AND (n.`created_at` > g.`created_at`
          OR (n.`created_at` = g.`created_at` AND n.`id` > g.`id`))
    )
);
--> statement-breakpoint
UPDATE `oauth_code`
SET `grant_id` = (
  SELECT k.`id`
  FROM `oauth_grant` g
  JOIN `oauth_grant` k
    ON k.`user_id` = g.`user_id`
    AND k.`client_id` = g.`client_id`
    AND k.`revoked_at` IS NULL
  WHERE g.`id` = `oauth_code`.`grant_id`
  ORDER BY k.`created_at` DESC, k.`id` DESC
  LIMIT 1
)
WHERE `grant_id` IN (
  SELECT g.`id`
  FROM `oauth_grant` g
  WHERE g.`revoked_at` IS NULL
    AND EXISTS (
      SELECT 1 FROM `oauth_grant` n
      WHERE n.`user_id` = g.`user_id`
        AND n.`client_id` = g.`client_id`
        AND n.`revoked_at` IS NULL
        AND (n.`created_at` > g.`created_at`
          OR (n.`created_at` = g.`created_at` AND n.`id` > g.`id`))
    )
);
--> statement-breakpoint
DELETE FROM `oauth_grant`
WHERE `revoked_at` IS NULL
  AND EXISTS (
    SELECT 1 FROM `oauth_grant` n
    WHERE n.`user_id` = `oauth_grant`.`user_id`
      AND n.`client_id` = `oauth_grant`.`client_id`
      AND n.`revoked_at` IS NULL
      AND (n.`created_at` > `oauth_grant`.`created_at`
        OR (n.`created_at` = `oauth_grant`.`created_at`
          AND n.`id` > `oauth_grant`.`id`))
  );
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_grant_user_client_active_idx`
  ON `oauth_grant` (`user_id`, `client_id`)
  WHERE `revoked_at` IS NULL;
