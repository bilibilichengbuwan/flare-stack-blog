-- Per-site choice of primary free address: xyz (EdgeOne) or de5 (Cloudflare).
-- Both addresses stay reachable; existing sites keep xyz as primary.
ALTER TABLE `hosted_site` ADD `primary_domain` text DEFAULT 'xyz' NOT NULL;
