# One-time password-free live sync setup

The website is fully usable in device-only mode until these steps are complete. Shared mode uses Supabase Auth, database Row Level Security and Realtime. No gift or shopping data is stored.

1. Create a Supabase project for the vault. This is the only administrator account; Dylan does not need an account.
2. In **Authentication settings**, enable anonymous sign-ins.
3. In **SQL Editor**, run all of `schema.sql`.
4. In **Project Settings > API**, copy the Project URL and the browser-safe publishable key (an older project may label this the `anon` key).
5. Put those two public values in `sync-config.js`, commit, and publish. Never place the `service_role` or secret key in this repository.
6. In SQL Editor, create a private editor invite that can connect Dylan's two devices:

   ```sql
   select public.admin_create_vault_invite(
     'editor',
     'Dylan',
     2,
     now() + interval '30 days'
   ) as token;
   ```

7. Copy the returned 64-character token into this link without committing it to GitHub:

   ```text
   https://castlephotography-lab.github.io/Dylans-skylander-vault/#invite=PASTE_TOKEN
   ```

8. Open the private link once on Dylan's phone and once on his Chromebook. Each device silently creates its own protected session and consumes one invite use. No email, username or password is requested. Afterward, use the normal site URL.
9. If the cloud collection is empty, the first editor device uploads the statuses already saved there. After that, the cloud copy is authoritative.

Create viewer links the same way with role `viewer`. Viewers receive live updates but cannot change statuses. If a device is reset or its browser storage is cleared, create or use a new invite for that device.

## Security checks

- Uninvited visitors receive no collection privileges.
- Signed-in users without an active `vault_members` row receive no collection rows.
- Viewers have read-only database grants and policies.
- Editors can write only valid item statuses, and every write is tied to their authenticated user ID.
- Invite tokens are random, stored only as hashes in the database, removed from the browser address immediately, and never committed to the public repository.
- Access changes are made in Supabase, not in the public website code.

The Project URL and publishable/anon key are safe to use in a browser because they identify the project; they do not bypass the database policies. The service-role key does bypass them and must stay private.
