# Google Agenda

Apply migration `149_workspace_calendar_events.sql` before deploying this change. The existing connection table comes from migration `141_google_calendar_deadlines.sql`.

Configure `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET` and the existing `EMAIL_TOKEN_SECRET` used to encrypt OAuth tokens. Enable the Google Calendar API in the OAuth client's Google Cloud project and register `<app-origin>/api/oauth/google-calendar/callback` as an authorized redirect URI.

The OAuth consent screen needs `openid`, `email`, `https://www.googleapis.com/auth/calendar.app.created` and `https://www.googleapis.com/auth/calendar.events.readonly`. Existing connections must reconnect once to grant read access. Google may require verification of the consent screen for public use of the read scope.

The workspace owner connects Google Agenda from **Intégrations**. Mohasib creates or reuses its dedicated Google calendar and exports custom calendar events and upcoming deadlines. New events and deletions are synchronized after saving; **Synchroniser le calendrier** retries failed exports and applies changes to saved deadlines.

The Mohasib calendar reads events from the connected Google account's primary calendar and the dedicated Mohasib calendar when the calendar is opened, its visible date range changes, or the window regains focus. Month, week, four-day and year views request the corresponding date range; the upcoming cards also load the next 90 days. Recurring events are expanded by Google. All-day and multi-day events retain their dates; timed events use `Africa/Casablanca`. Exported Mohasib events are excluded from imports to prevent duplicates. Events created in Google are opened and managed through their Google link. Mohasib remains the source of truth for its exported events.

Workspace custom events are shared within the active company and require accounting create permission to add or remove. Google event reads and connection management are limited to the owner. A failed Google operation leaves saved local events intact and provides a retry message. Disconnecting removes the encrypted token; events already exported to Google remain there.

Google scope reference: https://developers.google.com/workspace/calendar/api/auth
