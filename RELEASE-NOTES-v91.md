**Log out and back in after updating.** GNOME Shell only loads new extension code at login.

## Features

- Recent files. Files you opened recently appear in the results; `recent ` lists only those
- Text snippets. Save texts in Settings → Snippets, find them with `sn `, and Enter copies them
- Pinned favourites. Ctrl+P pins or unpins a result; pinned results come first
- Every keyword also works in the `/keyword` form, and Shift+Tab cycles the chips backwards. Chips wrap to a second row instead of being cut short

## Fixes

- The launcher could not open on GNOME 45–47. It used `St.BoxLayout.orientation`, which only exists since GNOME 48
- Pressing Enter quickly after typing could run the result of the *previous* text
- Holding Enter could confirm a shutdown or restart. Only a separate second press does now
- Running timers were lost whenever the screen locked. They are now saved, and one that ends while the screen is locked rings on unlock
- Hidden applications were listed, and searching by keyword and application actions had no effect, because of a wrong app-info lookup
- Many matches in one category could push files and web search out of the list entirely
- Delete edits the search text unless the cursor is at the end, instead of always removing the clipboard entry
- An error in one result's action no longer leaves the launcher stuck open
- Calculator: `-2^2` is −4, and `.5+1`, `2 pi`, `20% of 50` and decimal commas work. Conversions to metres work (`100 km to m`)
- `shell` commands with arguments failed in Alacritty and some other terminals
- Settings window: adding or removing a custom theme reset the active theme to Dark; names and URLs containing `&` or `<` were not shown; removing a row while editing another one saved over the wrong entry; search URLs without `{query}` were accepted; a plain letter could be set as the global shortcut

## Security

- Clipboard texts no longer end up in the usage history, where they stayed readable after being deleted. Existing ones are removed on start
- Entries that password managers mark as secret are not recorded in the clipboard history
- The temporary directory for handwriting is only used if it belongs to you and is private

## Changes

- `web …` and `search …` filter only as `/web` and `/search`, as documented. Typing `web browser` used to hide matching applications
- The clipboard is recorded when it changes instead of being polled every 3 seconds
- `install.sh` no longer needs `rsync`, keeps the installed version if something fails, and always asks for a new login. Disabling and enabling never loaded new code
- Unit tests for the pure modules: `node tests/run.mjs`

**Full Changelog**: https://github.com/greybent/katip-launcher/compare/v90...v91
