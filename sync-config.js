// This file is public because it is downloaded by every browser that opens the site.
// Supabase publishable/anon keys are designed for browser use; database access is
// protected by the Row Level Security policies in supabase/schema.sql.
export const SUPABASE_CONFIG = Object.freeze({
  url: "https://qhrcoqavvepumsqhmmzs.supabase.co",
  publishableKey: "sb_publishable_lLS4EihV27WIwbzV_Xgh7w_cGUzTPHV",
});

export function isSupabaseConfigured(config = SUPABASE_CONFIG) {
  const key = config?.publishableKey || "";
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(config?.url || "")
    && (key.startsWith("sb_publishable_") || key.startsWith("eyJ"));
}
