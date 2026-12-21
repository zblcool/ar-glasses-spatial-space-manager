// Installers made from the packaged app (scripts/package.mjs):
//
//   Windows  "Viture Open Walker Setup <version>.exe", with NSIS (makensis: on Windows the NSIS
//            installer, on macOS `brew install makensis`, on Linux `apt install nsis`). Installs for
//            the user who runs it (no administrator), into %LOCALAPPDATA%\Programs, with a Start
//            menu shortcut (and a desktop one, ticked by default) and an uninstaller in Settings →
//            Apps. Installing a newer version over an older one replaces it; the trainees, settings
//            and logs (%APPDATA%\viture-open-walker) are never touched, by the uninstaller either.
//   macOS    "Viture Open Walker <version>.dmg" (hdiutil): the app and a link to Applications.
//
// The tests (tests/e2e/product.mjs) build a Windows installer from a stand-in folder with this.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const hasMakensis = () => !spawnSync('makensis', ['-VERSION'], { stdio: 'ignore' }).error;

/** NSIS wants backslashes on Windows; the Linux and macOS builds take forward ones. */
const nsisPath = (p) => (process.platform === 'win32' ? p.replace(/\//g, '\\') : p);
const q = (s) => `"${String(s).replace(/"/g, '$\\"')}"`;

/**
 * The NSIS script. `dir` is the packaged folder (the .exe named `${name}.exe` at its top),
 * `out` the installer to write, `version` dotted numbers (0.2.0).
 */
export function nsisScript({ name, version, dir, out, publisher = name }) {
  const exe = `${name}.exe`;
  const key = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\VitureOpenWalker';
  const v4 = `${version.split('-')[0].split('.').concat(['0', '0', '0']).slice(0, 4).map((x) => parseInt(x, 10) || 0).join('.')}`;
  return `; Made by app/scripts/installer.mjs — edit that, not this.
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"

Name ${q(name)}
OutFile ${q(nsisPath(out))}
InstallDir "$LOCALAPPDATA\\Programs\\${name}"
InstallDirRegKey HKCU "${key}" "InstallLocation"
RequestExecutionLevel user
ShowInstDetails nevershow
BrandingText "${name} ${version}"

VIProductVersion "${v4}"
VIAddVersionKey "ProductName" ${q(name)}
VIAddVersionKey "ProductVersion" "${version}"
VIAddVersionKey "FileVersion" "${version}"
VIAddVersionKey "FileDescription" "${name} installer"
VIAddVersionKey "LegalCopyright" ""

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "This installs ${name} ${version} for you (no administrator needed).$\\r$\\n$\\r$\\nYour trainees, settings and logs are kept in %APPDATA%\\viture-open-walker: installing over an older version, or uninstalling, leaves them as they are.$\\r$\\n$\\r$\\nClose ${name} before you go on."
!define MUI_FINISHPAGE_RUN "$INSTDIR\\${exe}"
!define MUI_FINISHPAGE_RUN_TEXT "Start ${name}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "${name}" SecApp
  SectionIn RO
  SetOutPath "$INSTDIR"
  ; An older version's app code and runtime go first, so nothing of it is left mixed in.
  RMDir /r "$INSTDIR\\resources"
  RMDir /r "$INSTDIR\\locales"
  File /r ${q(nsisPath(path.join(dir, '*')))}
  WriteUninstaller "$INSTDIR\\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\\${name}.lnk" "$INSTDIR\\${exe}"
  WriteRegStr HKCU "${key}" "DisplayName" ${q(name)}
  WriteRegStr HKCU "${key}" "DisplayVersion" "${version}"
  WriteRegStr HKCU "${key}" "Publisher" ${q(publisher)}
  WriteRegStr HKCU "${key}" "DisplayIcon" "$INSTDIR\\${exe}"
  WriteRegStr HKCU "${key}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${key}" "UninstallString" '"$INSTDIR\\Uninstall.exe"'
  WriteRegDWORD HKCU "${key}" "NoModify" 1
  WriteRegDWORD HKCU "${key}" "NoRepair" 1
SectionEnd

Section "Desktop shortcut" SecDesktop
  CreateShortcut "$DESKTOP\\${name}.lnk" "$INSTDIR\\${exe}"
SectionEnd

Section "Uninstall"
  Delete "$SMPROGRAMS\\${name}.lnk"
  Delete "$DESKTOP\\${name}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${key}"
SectionEnd
`;
}

/** Builds the Windows installer; returns its path. */
export function windowsInstaller({ name, version, dir, outDir }) {
  const out = path.join(outDir, `${name} Setup ${version}.exe`);
  const script = path.join(outDir, `.installer-${process.pid}.nsi`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(script, nsisScript({ name, version, dir, out }));
  try {
    execFileSync('makensis', ['-V2', '-NOCD', script], { stdio: 'inherit' });
  } finally {
    rmSync(script, { force: true });
  }
  return out;
}

/** Builds the macOS disk image from a self-contained .app; returns its path. */
export function macDiskImage({ name, version, app, outDir }) {
  const out = path.join(outDir, `${name} ${version}.dmg`);
  const stage = path.join(outDir, '.dmg-stage');
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  execFileSync('ditto', [app, path.join(stage, path.basename(app))], { stdio: 'inherit' });
  symlinkSync('/Applications', path.join(stage, 'Applications'));
  rmSync(out, { force: true });
  try {
    execFileSync('hdiutil', ['create', '-volname', `${name} ${version}`, '-srcfolder', stage, '-ov', '-format', 'UDZO', out], { stdio: 'inherit' });
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  return out;
}
