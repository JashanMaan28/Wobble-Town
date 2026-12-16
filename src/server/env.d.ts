// Secrets and optional settings. They aren't in wrangler.jsonc (secrets are set with
// `wrangler secret put NAME`, or in .dev.vars locally), so `wrangler types` doesn't know them.
interface Env {
    /** the admin panel password; admin is off until it's set */
    ADMIN_PASSWORD?: string;
    /** usernames (split by commas or spaces) that are admin as soon as they log in, without the password */
    ADMIN_USERS?: string;
    /** Google sign-in for Gmail recovery; recovery is off until it's set */
    GOOGLE_CLIENT_ID?: string;
    /** '1' lets 'test:<gmail>' stand in for a Google sign-in token (local testing only) */
    GOOGLE_TEST?: string;
    /** Cloudflare Realtime TURN key: with both set, matches can relay through TURN when a direct link fails */
    TURN_KEY_ID?: string;
    TURN_KEY_API_TOKEN?: string;
    /**
     * A monthly limit on TURN, so it never goes past the free 1,000 GB: the Cloudflare account ID and an API
     * token with "Account Analytics: Read". With both set, TURN switches off for the rest of the month at the limit.
     */
    CF_ACCOUNT_ID?: string;
    CF_ANALYTICS_TOKEN?: string;
    /** the limit in GB (default 950) */
    TURN_MONTHLY_GB_LIMIT?: string;
    /** 'off' approves new usernames at once instead of waiting for an admin (names.ts) */
    NAME_REVIEW?: string;
    /** the PostHog project key (analytics.ts): analytics is off until it's set. deploy.yml passes it with --var. */
    POSTHOG_KEY?: string;
    /** PostHog's ingestion address (default https://us.i.posthog.com) */
    POSTHOG_HOST?: string;
}
declare namespace Cloudflare {
    interface Env {
        ADMIN_PASSWORD?: string;
        ADMIN_USERS?: string;
        GOOGLE_CLIENT_ID?: string;
        GOOGLE_TEST?: string;
        TURN_KEY_ID?: string;
        TURN_KEY_API_TOKEN?: string;
        CF_ACCOUNT_ID?: string;
        CF_ANALYTICS_TOKEN?: string;
        TURN_MONTHLY_GB_LIMIT?: string;
        NAME_REVIEW?: string;
        POSTHOG_KEY?: string;
        POSTHOG_HOST?: string;
    }
}
