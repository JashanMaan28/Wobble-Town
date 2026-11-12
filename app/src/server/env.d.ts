// Secrets and optional settings. They aren't in wrangler.jsonc (secrets are set with
// `wrangler secret put NAME`, or in .dev.vars locally), so `wrangler types` doesn't know them.
interface Env {
    /** the admin panel password; admin is off until it's set */
    ADMIN_PASSWORD?: string;
    /** Google sign-in for Gmail recovery; recovery is off until it's set */
    GOOGLE_CLIENT_ID?: string;
    /** '1' lets 'test:<gmail>' stand in for a Google sign-in token (local testing only) */
    GOOGLE_TEST?: string;
    /** Cloudflare Realtime TURN key: with both set, matches can relay through TURN when a direct link fails */
    TURN_KEY_ID?: string;
    TURN_KEY_API_TOKEN?: string;
}
declare namespace Cloudflare {
    interface Env {
        ADMIN_PASSWORD?: string;
        GOOGLE_CLIENT_ID?: string;
        GOOGLE_TEST?: string;
        TURN_KEY_ID?: string;
        TURN_KEY_API_TOKEN?: string;
    }
}
