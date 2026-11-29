# Find your OmniPlayr server on the local network

OmniPlayr Companion can find named servers on your local network. The setup wizard now saves your server name alongside your accounts, and Settings gives you clearer information before you install an update.

![](assets/images/releases/player.svg)

## Local server discovery

![](assets/images/releases/devices.svg)

- OmniPlayr announces its name, stable server ID, and published web port over mDNS. Companion can use that information to find the server on your local network.
- Discovery detects the frontend port published by Docker Compose, including custom port mappings. It prefers port 8223 when that port is available. The frontend forwards API and WebSocket traffic on custom ports.
- Discovery runs with Docker Engine on Linux. On Docker Desktop, connect to the server using its address.
- For an existing installation that keeps its Compose file during updates, apply the new discovery service and shared volume from the release’s Compose file before starting discovery.

## Server setup

![](assets/images/releases/profiles.svg)

- Choose a server name while creating your accounts. Existing installations get a default name and a persistent server ID when the database schema updates.
- The wizard checks for an admin account, reports failed saves, and marks setup complete after the server and accounts have been saved.
- If you reload the wizard before finishing, you can authenticate again and continue with the accounts you already saved.

## Update checks and release publishing

![](assets/images/releases/updates.svg)

- Settings uses an in-app confirmation before installing an update. Update indicators clear when a new check finds that the server is up to date.
- Update checks require matching backend and frontend release channels. The installer verifies that the downloaded versions still match the check before applying the update.
- Backend and frontend version jobs can run independently and retry competing pushes. Production release manifests wait for the production version and Compose files and include the discovery service.

## Interface polish

![](assets/images/releases/track-actions.svg)

- Text and password fields now animate their border color when focused.
- On phones, the account picker puts profiles at the bottom of the screen and fades into the dashboard after sign-in. The PIN prompt also takes up less space.
- On narrow screens, configuration sections stack above their content, with room for the mini player at the bottom. The profile preview and power controls stack vertically too.

## Mini player visualizer

![](assets/images/releases/visualizer.svg)

- If a track has no cover art, the mini player now drives its visualizer from the same audio data the player already uses, avoiding a second audio connection.

## Running OmniPlayr in development

![](assets/images/releases/dev-docker.svg)

- The frontend uses the dev image and watches your local files, so you can see UI changes without rebuilding the container. File watching uses polling so it works with Docker-mounted files.
- The backend runs in dev mode with your local source and config mounted. Compose keeps the frontend running unless you stop it and retries the backend up to five times after a failure.
- Frontend and backend builds from dev carry their own version numbers and a -dev suffix.

## Working on local plugins

![](assets/images/releases/dev-local-plugins.svg)

- Set OMNIPLAYR_LOCAL_PLUGINS to use a plugin folder outside the checkout. Compose mounts it for both the frontend and backend, and the frontend watches it for changes.
- If you leave that setting empty, each service uses its own plugin folder. Compose also creates the frontend's local-plugins directory on startup.

## Inspecting the dev database

![](assets/images/releases/dev-database.svg)

- The dev stack includes pgAdmin on port 5050, so you can browse the local PostgreSQL database from your browser.
