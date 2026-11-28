# Frontend plugins and playback fixes

Frontend plugins now rebuild correctly on main, frontend-only plugins show their icons in Settings, and the desktop playback handoff banner is visible again. Mobile navigation and release notes also get a few layout fixes.

![](assets/images/releases/plugin-fixes.svg)

## Frontend plugins on main

![](assets/images/releases/plugins.svg)

- Installing, updating, or removing a frontend plugin rebuilds the production frontend using the running Compose project. The backend and database can stay up while it rebuilds.
- Frontend plugin dependencies are installed as part of the production build. If one plugin fails to load, the remaining plugins can still start.
- Settings loads icons from the component that provides them, so frontend-only plugins like Lyrics and Queue show their icons.

## Reading the changelog

![](assets/images/releases/updates.svg)

- On mobile, the changelog fills the space above the bottom navigation, with its header and close controls in view.
- There’s more space above the version number at the top of the notes.
- GitHub release notes show smaller illustrations and the in-app notes keep their existing layout.

## Playback handoff on desktop

![](assets/images/releases/devices.svg)

- When another device is playing, the desktop handoff banner sits above the dashboard so you can switch devices or play separately.
- Popups cover the desktop player and its handoff banner while they’re open.

## Mobile navigation and mini-player

![](assets/images/releases/track-actions.svg)

- The Home icon turns purple whenever you’re on the Home page.
- Mobile pages have more space at the bottom so the mini-player leaves the last item or control reachable.
