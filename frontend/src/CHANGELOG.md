# A player that follows you

You can pick up playback on another device, change tracks with a swipe on your phone, and open lyrics or the queue from the same player. This release also makes it easier to share a server, manage plugins, and see what went wrong when playback or an update fails.

![](assets/images/releases/player.svg)

## Playback and devices

![](assets/images/releases/devices.svg)

Playback follows your account by default. When music is playing on another device, the player shows where it’s playing and lets you move playback here or play separately. The settings include controls for how often devices sync and how much drift to allow.

- Playback updates and transfers reach other devices through the existing notification connection. The player also reports when it can’t sync with the server or play a track.
- Queue entries can carry their track details, so the player can use the supplied title, artist, and artwork without making another metadata request.
- Pausing can fade out the audio. The fade and its duration are configurable.
- Fixed cases where the player could reload or crash the page, and where progress could draw past the end of the seek bar.

## The same player tools on desktop and mobile

![](assets/images/releases/track-actions.svg)

The desktop InfoBar and expanded mobile player now share the same track information and actions. Open the three-dot menu for track actions. On desktop it opens a dropdown, and on mobile it opens a sheet with the cover, title, and artist.

- Swipe left for the next track, right for the previous one, or down to close the expanded mobile player. The artwork and background move with your finger and the adjacent cover appears as you drag.
- Lyrics, queue, and device controls appear in that order when the corresponding plugins are available. Shortcuts can stay accessible while playback is idle.
- Lyrics can use the full screen on mobile. The queue uses a shorter sheet so the player stays in view. Swipe down to close either, and reopen a panel where you left it.
- The InfoBar can show the active playlist name when the Playlists plugin supplies it. Otherwise the heading says Current Song.
- A few keyboard shortcuts are available now, with more planned. Press Ctrl+H to go Home or Ctrl+, to open Settings. On Mac, use Command in place of Ctrl. Your keyboard’s media keys can also play, pause, and skip tracks.

## An inbox you can actually read

![](assets/images/releases/inbox.svg)

Select a notification to read the full message in a scrollable view, follow its links, or use its original action. Opening the inbox leaves unread messages marked. The two buttons at the top mark all messages as read or clear the inbox.

- Bulk changes apply to the active account and update its other open sessions. Switching profiles loads the new account’s notifications.
- The desktop panel opens without sending a stream of read requests. Older notifications load in batches in the dropdown.
- Swiping away a mobile notification follows your finger more smoothly, and the unread count updates when the server confirms the deletion.

## Profiles and PINs

![](assets/images/releases/profiles.svg)

The sidebar and account picker use the same PIN prompt. Switching profiles reloads the app with the selected account so settings and plugins see the right account data.

- Profiles support four- and six-digit PINs. To change a credential, enter the current one, choose the new PIN, and confirm it in separate prompts. Existing passwords still work when verifying an account that hasn’t moved to a PIN.
- You can remove a PIN from your profile after confirming the current PIN. Two-factor authentication must be turned off before removing the PIN.
- Account management surfaces refresh after changes, and the new prompts and actions have English, Dutch, Pirate English, and LOLCAT labels.

## Plugin management and extensions

![](assets/images/releases/plugins.svg)

You can uninstall a plugin and keep its saved data, uninstall it together with its data, or erase the data while leaving the plugin installed. When a plugin has both frontend and backend components, you can choose which components to uninstall.

- The frontend SDK adds registerInfobar for panels and registerPlayerAction for labelled actions with an icon and a handler. Actions can appear in the track menu or opt into a desktop player shortcut. Panels can choose a partial or fullscreen layout on mobile.
- Plugins that used the old player toolbar should move those actions to registerPlayerAction. Use a current version of the official Lyrics, Queue, Devices, and Playlists plugins for their updated player integrations.
- Fixed duplicate plugin loading and repeated entries in Settings. Plugin events now work across separate imports of the SDK.
- Backend plugins can use the shared Python SDK to expose and call plugin functions. Dev setups can load split frontend and backend plugins from a shared checkout.

## Developer tools and troubleshooting

![](assets/images/releases/developer.svg)

Developer Options includes draggable windows for audio levels and frequencies, network activity, console output, and playback data. The playback tool can simulate a track and add queue entries so you can check player and plugin behavior without starting a stream.

- Server logging can be disabled from configuration. Dev installs also skip startup checks that would otherwise try to repair local source edits.
- Setup waits for the backend API before handing off to the player. If the build, database, or backend fails to start, the app shows the stage and an error code when they’re available.
- Improved shell, proxy, and player handling around backend availability, navigation, and duplicate startup work.

## Updates and version information

![](assets/images/releases/updates.svg)

About puts the installed frontend and backend versions, update controls, and release notes together. On main, the notes open once when you start a new version. You can reopen them any time from About.

- The updater checks release manifests before applying files and can restore altered or missing files from the matching release. It can enter safe mode if the installation can’t be repaired automatically.
- The release workflow publishes the source archive, file manifest, and these notes together. The app looks up the notes for its installed release and can show its bundled copy offline.
