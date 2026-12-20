# Planner and Google Calendar

Planner combines personal Synq events with dated tasks from boards the signed-in user can access. Personal event changes are sent to Google Calendar immediately when connected. Use **Sync Google** to import Google events and reconcile changes to connected board tasks for the visible calendar range.

## Database setup

Run the new migration from `Backend`:

```sh
npx prisma migrate deploy --schema Database/prisma/schema.prisma
```

The migration adds personal events, encrypted Google connection tokens, one-time OAuth state, and per-user task-to-event mappings.

## Google Cloud setup

1. Create a Google Cloud project, enable the Google Calendar API, and create an OAuth client ID for a web application.
2. Add the backend callback URL to its authorized redirect URIs. For local development this is `http://localhost:5000/planner/google/callback`.
3. Add these values to `Backend/.env`:

```dotenv
GOOGLE_CLIENT_ID=your-client-id
GOOGLE_CLIENT_SECRET=your-client-secret
GOOGLE_REDIRECT_URI=http://localhost:5000/planner/google/callback
GOOGLE_TOKEN_ENCRYPTION_KEY=base64-encoded-32-byte-key
```

Generate the encryption key with `openssl rand -base64 32`. Keep the same key across restarts and backend instances; changing it makes existing stored refresh tokens unreadable. Do not commit these values.

The OAuth request asks for `calendar.events.owned`, which allows Synq to read and edit events in calendars owned by the user. It also asks for `openid email` to identify the selected Google account when an account is switched. Offline access lets the backend refresh access tokens during later syncs. Google OAuth consent screen settings may limit sign-in to configured test users until the app is published/verified.

## Sync behavior

- Google Calendar connection is per Synq user.
- Personal events created or edited in Synq are pushed to the connected primary Google calendar.
- **Sync Google** imports Google events and mirrors dated board tasks for the selected workspace and visible date range.
- Edits to mirrored task title, description, or dates flow back to Synq when the user has edit access to that board. The user's own Google calendar is never shared with other workspace members.
- Deleting a Google event linked to a board task disables that calendar mirror; it does not delete the shared Synq task. Deleting a personal event in Synq deletes its Google event when connected.
- Sync is user-triggered. Background/push sync via Google Calendar watch channels is not configured.
- Recurring Google events are imported as occurrences in the selected date range; Synq does not edit the recurrence series as a whole.
