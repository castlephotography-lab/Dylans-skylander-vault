import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, sync, schema] = await Promise.all([
  readFile(new URL("../index.html", import.meta.url), "utf8"),
  readFile(new URL("../sync.js", import.meta.url), "utf8"),
  readFile(new URL("../supabase/schema.sql", import.meta.url), "utf8"),
]);

assert(!/type=["']password["']/i.test(html), "the vault must not ask Dylan for a password");
assert(!/signInWithPassword/.test(sync), "the browser flow must not use password sign-in");
assert(/signInAnonymously\(\)/.test(sync), "private links must create a password-free device session");
assert(/history\.replaceState/.test(sync), "invite secrets must be removed from the browser address");

for (const table of ["vault_members", "collection_statuses", "vault_invites"]) {
  assert(schema.includes(`alter table public.${table} enable row level security;`), `${table} must use Row Level Security`);
  assert(schema.includes(`revoke all on table public.${table} from anon, authenticated;`), `${table} must revoke default browser grants`);
}

assert(/create or replace function public\.claim_vault_invite[\s\S]+?security definer/.test(schema), "invite claiming must run through a controlled database function");
assert(schema.includes("grant execute on function public.claim_vault_invite(text) to authenticated;"));
assert(schema.includes("revoke all on function public.admin_create_vault_invite(text, text, integer, timestamptz) from public, anon, authenticated;"), "browser users must not create invites");
assert(/token_hash = encode\(extensions\.digest/.test(schema), "only a hash of each invite may be stored");

console.log("Password-free invite security gates OK.");
