-- OAuth apps are reclaimed when the owner's Plus/Pro lapses (after the
-- 7-day grace) or a downgrade leaves more apps than the plan allows.
-- plan_suspended is that state, synced daily and in real time at
-- authorize/token/Bearer time; renewal clears it. The admin/owner
-- `disabled` switch stays separate and is never auto-cleared.
ALTER TABLE `oauth_app` ADD `plan_suspended` integer DEFAULT false NOT NULL;
