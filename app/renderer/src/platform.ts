/** Which desktop the app runs on, for key names in help text. */
const ua = navigator.userAgent;
export const IS_MAC = /Mac OS X|Macintosh/.test(ua);
export const IS_WINDOWS = /Windows/.test(ua);

/** The global shortcuts (registered by the main process): bring the mouse back, leave the glasses view. */
export const KEY_RETURN = IS_MAC ? '⌃⌥⎋' : 'Ctrl+Alt+Esc';
/** Windows adds Shift (AltGr = Ctrl+Alt, and AltGr+Q types "@" on many layouts); see EXIT_SHORTCUT in main. */
export const KEY_EXIT = IS_MAC ? '⌃⌥Q' : IS_WINDOWS ? 'Ctrl+Alt+Shift+Q' : 'Ctrl+Alt+Q';
