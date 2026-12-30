# Deleting accounts and leftover data

Firebase Authentication and Firestore aren't linked: deleting a user in the
Authentication console leaves their data in Firestore.

## Users delete their own account

Settings → Account → **Delete account**. The user types their email and signs in
again (Google popup, or their password). `DELETE /api/account` then deletes
`users/{uid}` with everything under it, their `agentUsage` and `agentWaitlist`
docs, their passkeys and connected apps, and finally the Auth user. The server refuses a sign-in older than five
minutes, so a leaked session token can't delete an account.

## Cleaning up after console deletions

`/api/cleanup-orphans` finds uids that have data but no Auth user. It needs
`CRON_SECRET` (the same one the reminders sender uses).

See what would be deleted (changes nothing):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://oplanner-one.vercel.app/api/cleanup-orphans
```

Delete it (up to 25 users per call; repeat while `remaining` is above 0):

```bash
curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://oplanner-one.vercel.app/api/cleanup-orphans
```

## Passkeys

Settings → Security → **Add a passkey** lets someone sign in with a
fingerprint, face or device PIN. `api/passkeys.ts` checks the device's
signature with SimpleWebAuthn, then hands the app a Firebase custom token.

- Only the public key is stored, at `passkeys/{sha256 of its id}`. No Firestore
  rule matches that collection, so clients can't read or write it.
- Adding one needs a sign-in from the last five minutes.
- A passkey belongs to one address. If the app moves to a new domain, people
  sign in another way once and add a new passkey there.
- Nothing to configure: challenges are signed with a key made from
  `FIREBASE_SERVICE_ACCOUNT`.
- `vite dev` doesn't run `api/`, so test passkeys on a Vercel deployment.

## Signing out

- Signing out deletes this device's offline copy. If changes haven't reached the
  server yet, the app asks before losing them.
- Settings → Security → **Sign out everywhere** revokes every session. Other
  devices notice within the hour. [Connected apps](connected-apps.md) are
  disconnected at once; passkeys stay until they're removed.
- A device that hasn't opened the app for 90 days signs itself out.
