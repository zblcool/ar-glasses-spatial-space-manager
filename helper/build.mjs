// `npm run helper`: build the native helpers into helper/build/ for this platform.
//
//   macOS    make -C helper: pose, display (virtual displays) and camera helpers (arm64).
//   Windows  CMake (Visual Studio 2022 Build Tools, or MinGW-w64): viture-pose-helper.exe
//            plus the SDK DLLs next to it. The display and camera helpers are macOS-only.
//   --win    On macOS/Linux: cross-compile the Windows helper with MinGW-w64
//            (x86_64-w64-mingw32-gcc), e.g. to package the Windows build from a Mac.
//
// SDK_DIR (environment variable) points at the VITURE glasses SDK for that platform;
// by default vendor/viture-sdk, else the repository root. See helper/CMakeLists.txt for
// the Windows SDK layout.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELPER = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HELPER, 'build');
const cross = process.argv.includes('--win') && process.platform !== 'win32';
const target = cross ? 'win32' : process.platform;

const run = (cmd, args) => {
  console.log(`[helper] ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: HELPER });
  if (r.error?.code === 'ENOENT') fail(`${cmd} not found`);
  if (r.status !== 0) process.exit(r.status ?? 1);
};
const has = (cmd) => !spawnSync(cmd, ['--version'], { stdio: 'ignore' }).error;
function fail(msg) {
  console.error(`[helper] ${msg}`);
  process.exit(1);
}

if (target === 'darwin') {
  run('make', ['-C', HELPER]);
} else if (target === 'win32') {
  if (!has('cmake')) {
    fail(
      'cmake not found. Install Visual Studio 2022 Build Tools ("Desktop development with C++", which includes CMake) ' +
        'or CMake itself (winget install Kitware.CMake), then run this again from a new terminal.',
    );
  }
  const dir = path.join(HELPER, cross ? 'build-mingw' : 'build-cmake');
  const configure = ['-S', HELPER, '-B', dir];
  if (process.env.SDK_DIR) configure.push(`-DSDK_DIR=${path.resolve(process.env.SDK_DIR)}`);
  if (cross) {
    const cc = 'x86_64-w64-mingw32-gcc';
    if (!has(cc)) fail(`${cc} not found (macOS: brew install mingw-w64; Debian/Ubuntu: apt install gcc-mingw-w64-x86-64)`);
    configure.push('-DCMAKE_SYSTEM_NAME=Windows', '-DCMAKE_SYSTEM_PROCESSOR=x86_64', `-DCMAKE_C_COMPILER=${cc}`, '-DCMAKE_BUILD_TYPE=Release');
  } else if (!process.env.CMAKE_GENERATOR) {
    // Without Visual Studio CMake picks whatever it finds (e.g. MinGW Makefiles): fine either way.
    configure.push('-A', 'x64');
    if (!hasVisualStudio()) configure.splice(-2, 2, '-DCMAKE_BUILD_TYPE=Release');
  }
  run('cmake', configure);
  run('cmake', ['--build', dir, '--config', 'Release']);
  const files = existsSync(OUT) ? readdirSync(OUT).filter((f) => /\.(exe|dll)$/i.test(f)) : [];
  console.log(`[helper] done: helper/build/ (${files.join(', ')})`);
} else {
  fail(`no native helper for ${process.platform}: the app runs here with a simulated head (mock mode). Use --win to cross-compile the Windows helper.`);
}

/** cmake -A only works with a Visual Studio generator. */
function hasVisualStudio() {
  const vswhere = path.join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Microsoft Visual Studio/Installer/vswhere.exe');
  if (!existsSync(vswhere)) return false;
  const r = spawnSync(vswhere, ['-latest', '-products', '*', '-property', 'installationPath'], { encoding: 'utf8' });
  return !!r.stdout?.trim();
}
