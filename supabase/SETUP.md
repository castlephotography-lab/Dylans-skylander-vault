# One-time live sync setup

The website is fully usable in device-only mode until these steps are complete. Shared mode uses Supabase Auth, database Row Level Security and Realtime. No gift or shopping data is stored.

1. Create a Supabase project for the vault.
2. In **SQL Editor**, run all of `schema.sql`.
3. In **Authentication > Users**, create one account for each person who needs access. Use an email address they can sign in with and set a strong temporary password.
4. Copy each user's UUID and grant either editor or viewer access in SQL Editor:

   ```sql
   insert into public.vault_members (user_id, role, display_name)
   values ('PASTE_USER_UUID', 'editor', 'Dylan');
   ```

   An `editor` can change statuses. A `viewer` receives live updates but cannot change them.
5. In **Project Settings > API**, copy the Project URL and the browser-safe publishable key (an older project may label this the `anon` key).
6. Put those two public values in `sync-config.js`, commit, and publish. Never place the `service_role` or secret key in this repository.
7. Sign in on Dylan's device first. If the cloud collection is empty, the app uploads the statuses already saved on that device. After that, the cloud copy is authoritative on every signed-in device.

## Security checks

- Signed-out visitors receive no database privileges.
- Signed-in users without an active `vault_members` row receive no collection rows.
- Viewers have read-only database grants and policies.
- Editors can write only valid item statuses, and every write is tied to their authenticated user ID.
- Access changes are made in Supabase, not in the public website code.

The Project URL and publishable/anon key are safe to use in a browser because they identify the project; they do not bypass the database policies. The service-role key does bypass them and must stay private.
