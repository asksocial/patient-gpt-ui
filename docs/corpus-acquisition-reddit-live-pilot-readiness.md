# Gate 2D — live Reddit pilot remains blocked

Developer spending for Gate 2C is $0. The configuration below requires separate approval for any funded, live request.

## Conditional first live pilot

Use Actor `socialscrapers/reddit-scraper` with Actor ID `GN42ibsBemoEnaqmD` and build `0.1.102` / `KOjBBzXHJeqguoCVw`. Use a single approved workspace, one plan, and five sequential attempts for `GLP-1`, `semaglutide`, `tirzepatide`, `Ozempic`, and `Mounjaro`. Each uses 10 posts, one comment per retrieved post, 20 total rows, and a $0.20 reserved and requested spend ceiling. The full plan caps at 100 rows and $1. No unused authorization redistributes. The existing five-keyword saved task is a configuration reference. Use authenticated, audited AskSocial operations for any authorized execution.

The internal date slice is `[2026-12-01T00:00:00Z, 2026-12-08T00:00:00Z)`. The generated first Actor input is:

```json
{
  "commentSort": "new",
  "commentsPublishedAfter": "2026-12-01",
  "commentsPublishedBefore": "2026-12-07",
  "includeComments": true,
  "includeNsfw": false,
  "maxCommentsPerPost": 1,
  "maxItems": 20,
  "maxItemsPerSource": 10,
  "onlyNew": false,
  "proxyConfiguration": {"useApifyProxy": true, "apifyProxyGroups": ["RESIDENTIAL"]},
  "publishedAfter": "2026-12-01",
  "publishedBefore": "2026-12-07",
  "searchIncludePostDetails": true,
  "searchMatchAllWords": true,
  "searchFor": "posts",
  "searchSort": "new",
  "searchTime": "all",
  "searches": ["GLP-1"],
  "skipModeratorPosts": false,
  "skipPinnedPosts": false,
  "useFeeds": false
}
```

The other four inputs change only `searches`. Run options use `build=0.1.102`, `memory=1024`, `timeout=300`, `maxTotalChargeUsd=0.20`, `waitForFinish=0`, `restartOnError=false`, and limited permissions. Confirm coverage of all charges against the designated account at the time of approval. The five-start planning estimate is $0.111 if full-text replaces standard post charges and $0.158 if both events are billed. This is an engineering pilot and does not establish a representative GLP-1 corpus.

## Required operator and governance decisions

1. In Vercel team `asksocial-2711s-projects`, project `patient-gpt-ui`, the team’s Pro plan and a one-slot custom-environment allowance were visible. The branch query listed no custom environment and no branch-scoped environment variable records. After approval, verify slot availability, create `corpus-acquisition-staging`, and configure exact branch tracking for `codex/corpus-acquisition-retention`. If the slot is unavailable, obtain approval for a protected branch-only Preview or separate staging project. Verify deployment protection, non-production Supabase and Clerk, test identities, and isolated queues, launchers, and notifications. [Vercel environments](https://vercel.com/docs/deployments/environments)
2. After isolation is verified, add `APIFY_API_TOKEN` as a server-only Secret scoped exclusively to the verified staging target. Do not configure global Preview, Production, or a production-token fallback. Keep acquisition flags off until separately authorized. Confirm the dedicated provider account and restricted dataset ownership with independently authorized metadata. No production transport or scheduler is registered by Gate 2C. [Vercel environment variables](https://vercel.com/docs/environment-variables)
3. Obtain Provider and Security acceptance for the payable event schedule, price ceiling scope, run cost reconciliation, output shapes, storage expiry, restricted account ownership, and independent ambiguous-run disposition. Require sanitized build-specific output or equivalent provider confirmation before spending. Resolve Gate 1A and the tracked provisioning integration before wiring hosted execution.
4. Obtain Legal and Privacy approval for Reddit access and commercial use rights, Apify processing terms, data transfers, minimum output fields, 30-day raw and 90-day operational schedules, audit and billing schedules, takedown and hold ownership, and downstream use constraints. No author identifiers or inferred health status are collected by the pilot projection. [Reddit User Agreement](https://redditinc.com/policies/user-agreement) · [Reddit Public Content Policy](https://redditinc.com/policies/public-content-policy)

Revisit Gate 2D after these conditions are satisfied and a separate live authorization names the target, account, scope and spend.
