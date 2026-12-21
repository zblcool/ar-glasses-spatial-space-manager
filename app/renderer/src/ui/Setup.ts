import type { AppInfo, SetupState } from '../../../shared/types';
import { KEY_EXIT } from '../platform';
import { APP_VERSION, vow } from '../vow';
import { newer, releaseNotes } from './notes';

const POLL_MS = 1000;

export interface SetupPrefs {
  autoEnter(): boolean;
  setAutoEnter(on: boolean): void;
  /** The version whose card was last seen (Prefs.seenVersion). */
  seenVersion(): string | undefined;
  setSeenVersion(v: string): void;
  /** No prefs were stored yet: the app's first run on this computer. */
  firstRun: boolean;
}

/** What the card says first: a welcome (first run), what's new (after an update), or nothing. */
type News = 'welcome' | 'updated' | null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Setup / permissions card. The app starts as a normal window showing it (when
 * the glasses are connected or a permission is missing); "Enter glasses view"
 * goes fullscreen on the glasses. Reopened with P, and by KEY_EXIT (⌃⌥Q; Windows: Ctrl+Alt+Shift+Q) from the glasses.
 * The permission rows are macOS-only: Windows needs no permission for either.
 */
export class Setup {
  private readonly el = document.getElementById('setup')!;
  private timer: number | null = null;
  private state: SetupState | null = null;
  /** Hide by itself once the window is fullscreen on the glasses (auto-enter at launch). */
  private autoClose = false;
  private info: AppInfo | null = null;
  private news: News;
  /** The version before this one (for "updated from"). */
  private readonly before: string | undefined;

  constructor(private readonly prefs: SetupPrefs) {
    const seen = prefs.seenVersion();
    this.before = seen;
    // No version seen but prefs kept: an update from a version before 0.2 (which kept none).
    this.news = prefs.firstRun ? 'welcome' : !seen || newer(APP_VERSION, seen) ? 'updated' : null;
    this.el.addEventListener('click', (e) => {
      const action = (e.target as HTMLElement).closest('[data-action]')?.getAttribute('data-action');
      if (action) this.act(action);
    });
    this.el.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.pref === 'autoEnter') this.prefs.setAutoEnter(t.checked);
    });
    vow.onShowSetup(() => {
      this.autoClose = false;
      void this.show();
    });
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  /** Show if anything is missing, on the first run and after an update; returns whether it was shown. */
  async showIfNeeded(): Promise<boolean> {
    const s = await vow.getSetup();
    const needed = s.screen !== 'granted' || (s.glassesConnected && (!s.accessibility || !s.immersive)) || this.news !== null;
    if (this.news === null && this.prefs.seenVersion() !== APP_VERSION) this.prefs.setSeenVersion(APP_VERSION);
    if (needed) {
      this.autoClose = this.prefs.autoEnter();
      await this.show();
    }
    return needed;
  }

  async show(): Promise<void> {
    this.info ??= await vow.getAppInfo().catch(() => null);
    this.el.hidden = false;
    document.body.classList.add('setup-open');
    await this.refresh();
    if (this.timer === null) this.timer = window.setInterval(() => void this.refresh(), POLL_MS);
  }

  hide(): void {
    // Seen: the welcome or the notes don't come back (P still shows the version and the folders).
    if (this.news !== null) {
      this.news = null;
      this.prefs.setSeenVersion(APP_VERSION);
      this.state = null;
    }
    this.el.hidden = true;
    document.body.classList.remove('setup-open');
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private act(action: string): void {
    switch (action) {
      case 'grant-screen':
        vow.requestScreenRecording();
        break;
      case 'grant-ax':
        vow.requestAccessibility();
        break;
      case 'relaunch':
        vow.relaunch();
        break;
      case 'enter':
        this.hide();
        if (this.state?.glassesConnected) vow.enterImmersive();
        break;
      case 'close':
        this.hide();
        break;
      case 'folder-data':
        vow.showFolder('data');
        break;
      case 'folder-logs':
        vow.showFolder('logs');
        break;
    }
  }

  private async refresh(): Promise<void> {
    const s = await vow.getSetup();
    if (this.autoClose && s.immersive) {
      this.hide();
      return;
    }
    const key = JSON.stringify(s);
    if (this.state && JSON.stringify(this.state) === key) return;
    this.state = s;

    const screenOk = s.screen === 'granted';
    // macOS gates screen capture and window moving; Windows (and Linux) have no such prompts.
    const mac = s.platform !== 'win32' && s.platform !== 'linux';
    const row = (ok: boolean, title: string, zh: string, why: string, button: string | null, pending = false) => `
      <div class="setup-row">
        <span class="setup-dot ${ok ? 'ok' : pending ? 'wait' : 'bad'}"></span>
        <div class="setup-text"><b>${title}</b> <span class="zh">${zh}</span><small>${why}</small></div>
        ${button ? `<button class="setup-btn" data-action="${button}">${ok ? 'Settings' : 'Grant…'}</button>` : ''}
      </div>`;

    const info = this.info;
    const notes = releaseNotes().find((n) => n.version === APP_VERSION) ?? null;
    const news =
      this.news === 'welcome'
        ? `<div class="setup-news" data-news="welcome">
          <b>Welcome</b> <span class="zh">歡迎</span>
          <small>${
            info?.dataDir
              ? `Your trainees, layouts and settings are kept on this computer, in <code>${esc(info.dataDir)}</code>; problems go to a crash log in <code>${esc(info.logsDir ?? '')}</code>. Nothing is uploaded. · 學員資料與設定都存在這台電腦，不會上傳。`
              : 'In a browser, your trainees and settings are kept in this browser only: back the trainees up from the instructor console. · 在瀏覽器裡，資料只存在這個瀏覽器。'
          }</small>
        </div>`
        : this.news === 'updated' && notes
          ? `<div class="setup-news" data-news="updated">
          <b>Updated to ${esc(APP_VERSION)}</b> <span class="zh">已更新</span>${this.before ? ` <small class="inline">from ${esc(this.before)}</small>` : ''}
          <ul>${notes.points.slice(0, 8).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
          <small>All the update notes: CHANGELOG.md · 完整更新說明見 CHANGELOG.md</small>
        </div>`
          : '';
    const folders = info?.dataDir
      ? `<div class="setup-folders">
          <button class="setup-btn small" data-action="folder-data" title="${esc(info.dataDir)}">Data folder · 資料夾</button>
          <button class="setup-btn small" data-action="folder-logs" title="${esc(info.logsDir ?? '')}">Crash log · 錯誤記錄</button>
        </div>`
      : '';

    this.el.innerHTML = `
      <div class="setup-card">
        <h1>Viture Open Walker <span class="setup-ver">v${esc(APP_VERSION)}</span></h1>
        <p class="setup-sub">Before entering the glasses view · 進入眼鏡畫面之前</p>
        ${news}
        ${mac ? row(
          screenOk,
          'Screen Recording',
          '螢幕錄製',
          screenOk ? 'Granted — your displays will show in 3D.' : 'Needed to show your displays inside the 3D space. After granting, press Restart.',
          'grant-screen',
        ) : ''}
        ${mac ? row(
          s.accessibility,
          'Accessibility',
          '輔助使用',
          s.accessibility ? 'Granted — windows are kept off the glasses.' : 'Lets the app move windows that open on the glasses onto a virtual display.',
          'grant-ax',
        ) : ''}
        ${row(
          s.glassesConnected,
          'VITURE glasses',
          '眼鏡',
          s.glassesConnected ? 'Connected.' : 'Not connected — you can still use the app with the mouse.',
          null,
          true,
        )}
        ${
          mac
            ? `<p class="setup-note">
          macOS applies a new permission only after the app restarts. If System Settings already shows it on but this
          page doesn't, press Restart · 權限要重開 App 才會生效。
        </p>`
            : s.platform !== 'win32'
              ? `<p class="setup-note">No permissions needed on this system · 不需要權限。</p>`
              : `<p class="setup-note">
          No permissions needed on Windows. Your monitors are mirrored into the 3D space; extra virtual displays are
          macOS-only · Windows 不需要權限；虛擬螢幕僅支援 macOS。
        </p>`
        }
        <label class="setup-check">
          <input type="checkbox" data-pref="autoEnter" ${this.prefs.autoEnter() ? 'checked' : ''} />
          Enter the glasses view automatically next time (skip this card) · 下次自動進入
        </label>
        ${folders}
        <div class="setup-actions">
          <button class="setup-btn" data-action="relaunch">Restart app · 重新開啟</button>
          <button class="setup-btn primary" data-action="enter">
            ${s.glassesConnected ? (screenOk ? 'Enter glasses view · 進入' : 'Enter anyway (displays stay blank)') : 'Continue · 繼續'}
          </button>
        </div>
        <p class="setup-hint">In the glasses, <kbd>${KEY_EXIT}</kbd> always brings you back here · 在眼鏡裡隨時按 ${KEY_EXIT} 回到這裡</p>
      </div>`;
  }
}
