# Viture Open Walker

An MVP spatial desktop for macOS (Apple Silicon) and Windows (x64) with **VITURE Luma Ultra** glasses. It shows a 360° panorama rendered with three.js. Several virtual screens float in that space, and you can freely move and resize each one. The camera follows your head through the glasses' pose tracking.

**Every display is in the room.** The laptop panel, external monitors, and (on macOS) two **real virtual displays** the app creates each become a screen. The only exception is the glasses themselves, since that's what you're looking at.

While the app is on the glasses, VOW Virtual 1 becomes the macOS **main display**, so the menu bar, the Dock and new windows land inside the 3D space. Windows on the glasses display are moved off it.

Click any screen to put the real mouse on that display and use its apps directly. The UI follows VITURE's own spatial UI: glass panels, icon pills, corner resize arcs with inch readout, a 3D dot pointer, a control center with Head-Locked / Smooth Follow / Spatial Anchor, 3D (SBS stereo) and 6DoF toggles, animated scenery and a glowing wireframe floor for depth, a **Cinema** mode that sends a screen far away and makes it huge, and an optional **hand pointer** (point with your index finger, tap it to click, push / pull to move a screen in depth) through the glasses' camera or the Mac's.

> **使用說明（中文）：[使用說明.md](使用說明.md)** — setup, daily use, virtual displays, mouse and keyboard controls, FAQ.

```
.
├── helper/                 native helpers (macOS arm64; the pose helper also Windows x64)
│   ├── build.mjs           npm run helper: make on macOS, CMake on Windows (--win: MinGW cross-build)
│   ├── Makefile, CMakeLists.txt
│   └── src/
│       ├── main.c, usb_enum.*      viture-pose-helper (Viture SDK → JSON poses)
│       ├── compat.h, usb_enum_win.c  its POSIX / Win32 layer (threads, clocks, USB enumeration)
│       └── display_helper.m        viture-display-helper (virtual displays, main-display
│                                   switch + restore, cursor warp, keep-glasses-clear)
│       └── camera_helper.m         viture-camera-helper (all three cameras → binary stream)
├── tools/camera-viewer/    web page showing what the glasses' cameras see (not part of the app)
├── tools/recon/            live 3D reconstruction from the tracking cameras, RGB recorder (Python, not part of the app)
├── tools/capture/          object-capture: photos → textured model with Apple's Object Capture (Swift)
├── app/                    Electron + Vite + TypeScript
│   ├── electron/           main process (helper supervisor, IPC) + preload
│   ├── renderer/           three.js scene
│   │   └── src/
│   │       ├── pose/       HeadTracker (smoothing, recenter, stats), MockHead
│   │       ├── scene/      Panorama, Ambient (clouds, birds, motes), Grid, Passthrough
│   │       │   └── mine/   Dozer Cab: open-pit mine, drivable dozer and articulated truck, a wheel loader, deformable ground, trucks, excavator (all procedural),
│   │       │       │       ground materials, AR guidance, workers, assessed runs and replay
│   │       │       └── site/   survey import: GeoTIFF, point clouds (XYZ / PLY), LandXML
│   │       ├── instructor/ the instructor's console (a second window: map, injections, runs)
│   │       ├── screens/    ScreenSource (test pattern / display capture), VirtualScreen, ScreenManager
│   │       ├── models/     3D model viewer: ModelGallery, ModelObject, Exploder (exploded view), loadModel, demoModel
│   │       ├── interaction/ mouse + keyboard + hand pointer (HandTracker, OneEuro)
│   │       └── ui/         ControlCenter, Cursor3D, Hud (stereo), Overlay, canvasKit
│   ├── shared/types.ts     PoseSample / HelperStatus / preload API
│   ├── assets/             drop panorama.jpg here; models/ = 3D model library; public/mediapipe/ = hand-tracking runtime (generated);
│   │                       public/sites/ = sample site surveys (make-sample-sites.mjs)
│   ├── scripts/            dev / build / package scripts (no extra deps)
│   ├── tests/e2e/          end-to-end tests in headless Chromium (npm run test:e2e)
│   └── release/            packaged .app / Windows folder + .zip (generated, git-ignored)
└── include/, aarch64/      Viture SDK 2.4.1 (see "SDK location")
```

## Prerequisites

- An Apple Silicon Mac running macOS 13 or later, or a Windows 10/11 x64 PC (see [Windows](#windows)).
- Xcode Command Line Tools recent enough to build arm64 (Apple clang 15 or later; tested with clang 21 / macOS SDK 26.5). Very old tools, such as clang 12 with the 10.15 SDK, can't link arm64 binaries. If yours are that old, update them with `softwareupdate --list`.
- Node.js ≥ 22.12 (Electron 44 requires it).
- The Viture glasses SDK 2.4.1 (headers + `libglasses.dylib` + `libcarina_vio.dylib`).

### SDK location

The Makefile looks for the SDK in `vendor/viture-sdk/` first (`include/` and `aarch64/` inside it). If that isn't there, it uses the repository root, which is where the SDK is unpacked right now. You can override this:

```bash
SDK_DIR=/path/to/sdk npm run helper        # or: make -C helper SDK_DIR=/path/to/sdk
```

On Windows the same `SDK_DIR` (or `vendor\viture-sdk\`) holds the Windows SDK: `include\` and the x64 libraries (see [Windows](#windows)).

## Install

```bash
npm install          # installs app/ deps and downloads the Electron binary
```

## Build the helper

```bash
npm run helper       # macOS: make -C helper → helper/build/viture-pose-helper (+ copies of the two SDK dylibs)
                     # Windows: CMake → helper/build/viture-pose-helper.exe (+ the SDK DLLs); see "Windows"
```

The two SDK dylibs are copied next to the binary. `libglasses` loads `libcarina_vio.dylib` from **its own directory** using `dladdr` + `dlopen`, so both files must stay together.

**Code signature fix.** SDK 2.4.1 ships `libglasses.dylib` with an **invalid** ad-hoc signature (`codesign -v` reports "code or signature have been modified"). The copy inside VITURE's own `glasses-demo.app` is byte-identical and broken the same way. On Apple Silicon the kernel SIGKILLs any process that loads it: the helper dies with exit status 137 and prints nothing. The Makefile therefore ad-hoc re-signs **the copy in `helper/build/` only** (`codesign --force --sign -`) and leaves the SDK files untouched. A distributed build would need the dylibs properly signed, by you or by VITURE.

Useful helper commands:

```bash
helper/build/viture-pose-helper --list
```

```bash
helper/build/viture-pose-helper --dof 3 --max-hz 250
```

`--list` shows the connected VITURE devices. The second command streams JSON to stdout, and you stop it with Ctrl-C.

Helper flags: `--dof 3|6` (default 3), `--max-hz N` (default 250, 0 = no cap), `--predict-ms F` (passed through to `get_gl_pose_carina`), `--log-level 0-3`, `--pid 0xNNNN`, `--no-imu-wake`.

### Helper output protocol (stdout, one JSON object per line)

```json
{"t": 1761494400123.456, "q": [x, y, z, w]}
{"t": 1761494400123.456, "q": [x, y, z, w], "p": [x, y, z]}
{"status": "searching" | "tracking" | "lost" | "error", "t": ..., ...}
```

- `"p"` is only included in 6DoF mode (`--dof 6`).
- `t` is the wall-clock time (epoch ms; `CLOCK_REALTIME`, on Windows `GetSystemTimePreciseAsFileTime`) when the pose was read from the SDK.
- Coordinates are the SDK's OpenGL frame (x right, y up, z backward), which is the same frame three.js uses.
- Everything else goes to stderr. The helper also points fd 1 at stderr, so any stray SDK `printf` can't corrupt the stream.
- On SIGTERM/SIGINT the helper calls `stop → shutdown → destroy`, then exits 0. A `quit` line on stdin (or stdin closing, on Windows) does the same: Windows has no catchable SIGTERM, so that is how the app stops it there.

## Run

### Mock mode (no glasses)

```bash
npm run dev          # mock automatically if helper/build/viture-pose-helper doesn't exist
npm run dev:mock     # force mock (--mock, i.e. MOCK_HEAD=1) even if the helper is built
```

In mock mode, dragging empty space turns your head, and so do the arrow keys when no screen is selected. Poses are generated at 120 Hz and have the same `PoseSample` shape the helper produces.

### Real mode (glasses)

1. `npm run helper`
2. Plug in the Luma Ultra.
3. Run `npm run dev`.

The status badge (top right) shows `Waiting for glasses…` and then `Luma Ultra · 3DoF`. If the helper crashes, the badge shows the countdown to the next restart. Restarts back off 1 → 2 → 4 … 30 s, and the backoff resets after a run lasting 30 s or more. If you unplug the glasses, the helper tears down the SDK and waits for them to come back.

Use **F** for fullscreen and **M** to move the window to the next display (the glasses show up as an external display).

### Double-clickable app

```bash
npm run package
```

This builds everything and makes sure `app/release/Viture Open Walker.app` exists.

The bundle is a **linked launcher**: Electron's runtime plus a constant `loader.cjs` that runs the code from this repository (`app/dist*`, `helper/build`, `app/assets`).

Why linked: an ad-hoc signed app's code identity *is* its cdhash (`codesign -d -r-` shows `designated => cdhash H"…"`). macOS stores Screen Recording and Accessibility grants against that identity. A self-contained bundle gets a new cdhash on every rebuild, so System Settings keeps showing a stale "granted" entry under the same name while the new build is denied and keeps asking.

With the linked bundle, rebuilding never touches the signed bundle, so the identity and the grants survive. Verified: two builds with a code change in between both have cdhash `d3542711…`.

The script prints the cdhash and says whether permissions need re-granting. That's only needed when the loader or the Electron version changes. Keep the repository where it is. The bundle is for this Mac only.

**Startup.** The app always starts as a normal window, placed on the glasses if they're connected. A setup card is shown when the glasses are connected or a permission is missing; it can also be opened with **P**. The card has live permission status, Grant buttons that trigger the system prompts, Restart, and "Enter glasses view".

"Enter glasses view" uses native macOS fullscreen on the glasses (`setFullScreen`), as the first version did. The opt-in `prefs.autoEnter` skips the card.

The main-display switch and window sweep run only while fullscreen on the glasses *and* Screen Recording is granted. Otherwise the glasses would show blank screens, and system prompts would open behind the app. **⌃⌥Q** (global) or **F** leaves fullscreen.

**Log file.** Main-process and helper output is mirrored to `~/Library/Logs/viture-open-walker/main.log`. The packaged app has no terminal, so read this when something goes wrong. Crashes and errors also go to `errors.log` beside it (see *Your data, backups and the crash log*).

**To hand out on another Mac.** `npm run package -- --dmg` also makes a self-contained copy, `app/release/dist/Viture Open Walker.app` (the code inside the bundle, the version in its Info.plist), and a disk image, `app/release/Viture Open Walker <version>.dmg`, with the app and a link to Applications. It is ad-hoc signed and not notarized, so on another Mac the first start is right-click → Open. Each new version is a new identity to macOS, so Screen Recording and Accessibility are granted again after updating: that is why your own Mac keeps the linked bundle. The disk image is built with `hdiutil` and has not been made on a Mac yet (the scripts were written and checked on Linux).

`npm run build && npm start` still runs the built bundles unpackaged.

### Windows

The app also runs on Windows 10/11 (x64). What differs from macOS:

- **No permissions to grant.** Windows has no Screen Recording or Accessibility prompts, so the setup card only shows the glasses.
- **No virtual displays.** VOW Virtual 1/2, the main-display switch and keeping windows off the glasses use macOS APIs (`CGVirtualDisplay`). Your real monitors are still mirrored into the 3D space (view only: clicking one doesn't move the mouse there).
- **Global shortcuts:** **Ctrl+Alt+Esc** (bring the window back) and **Ctrl+Alt+Shift+Q** (leave the glasses view). Shift is added because AltGr is Ctrl+Alt on Windows, and AltGr+Q types `@` on German and other layouts.
- Everything else (the panorama, screens, the Dozer Cab, the 3D model viewer, Hands with a webcam) is the same code.
- Logs: `%APPDATA%\viture-open-walker\logs\main.log`; settings and runs in `%APPDATA%\viture-open-walker\`.

**Build on Windows.** Install Node.js ≥ 22.12, then either *Visual Studio 2022 Build Tools* with "Desktop development with C++" (includes CMake) or CMake + MinGW-w64. Put the **Windows** VITURE SDK in `vendor\viture-sdk\` (`include\` and the x64 libraries: `glasses.lib` + `glasses.dll` and the DLLs it loads, in `x64\`, `lib\` / `bin\` or similar; `helper/CMakeLists.txt` lists the folders it searches) or point `SDK_DIR` at it.

```powershell
npm install
npm run helper       # helper\build\viture-pose-helper.exe + the SDK DLLs
npm run dev          # or: npm run dev:mock
npm run package      # app\release\Viture Open Walker-win32-x64\ (+ .zip) and "Viture Open Walker Setup <version>.exe"
```

**Package for Windows from a Mac (or Linux).** `npm run package -- --win` downloads Electron for Windows (cached by Electron's own downloader), cross-compiles the helper with MinGW-w64 (`brew install mingw-w64`; it needs the Windows SDK DLLs in `SDK_DIR`) and writes the same folder and .zip. `--no-helper` packages without the helper: mouse only, simulated head.

The Windows package is a self-contained folder: `Viture Open Walker.exe` (Electron, renamed), `resources\app\` (the built code and assets) and `resources\helper\` (the helper and the SDK DLLs; check the SDK's licence before sharing it). It isn't signed, so SmartScreen asks once (More info → Run anyway). It still has Electron's icon.

**The installer.** When NSIS's `makensis` is installed (Windows: the NSIS installer; macOS: `brew install makensis`; Linux: `apt install nsis`), the same run also writes `app/release/Viture Open Walker Setup <version>.exe` (about 150 MB). It installs for the user who runs it, with no administrator, into `%LOCALAPPDATA%\Programs\Viture Open Walker`, adds a Start menu shortcut (and a desktop one, ticked by default) and an uninstaller in Settings → Apps, and can start the app at the end. Installing a newer version over an older one replaces the old code. Neither installing nor uninstalling touches your data in `%APPDATA%\viture-open-walker`. `--installer` stops with an error if `makensis` is missing; `--no-installer` skips it. The installer was built on Linux and its contents checked; it has not yet been run on a Windows PC.

**Status.** The Windows pose helper and the package are built and checked here by cross-compiling (MinGW, against a stand-in SDK) and by running the packaged app code; they have **not yet been run on a real Windows PC with the glasses**. The VITURE SDK for Windows has to come from VITURE.

### Your data, backups and the crash log

Everything the app keeps is in its data folder: `~/Library/Application Support/viture-open-walker` on a Mac, `%APPDATA%\viture-open-walker` on Windows. The setup card names it on the first run and has buttons to open it and the log folder.

![The setup card on a first run: the version, where the data is kept, the data and log folders](docs/product/setup-welcome.png)

- `trainees.json`: the trainees, their logs and sign-offs, and the training record's details. Before 0.2 these were kept in the window's browser storage, which a cleared cache or a new computer lost; the first start of 0.2 moves them into this file by itself.
- `store/`: the instructor's scenario library, the mine's view and its rule switches.
- `backups/trainees-<date>.json`: the trainees as they were at the first change of each day, the newest 30 days. To undo a bad day, copy yesterday's over `trainees.json` with the app closed.
- `prefs.json`, `layout.json`, `settings.json`: the workspace. `runs/`, `training/`, `scenarios/`, `clips/`: what you saved.

**Back up and move trainees.** On the instructor's console, under the trainee card, **Back up trainees…** writes every trainee and their log to one file in `backups/` and shows it in the file manager. Copy it to a USB stick, a share, or another computer. **Import…** reads such a file, or another computer's `trainees.json`, and merges it, so nothing is lost on either side. A trainee who is already here gets only the sessions and sign-offs they don't have. The match is by id, else by employee number, else by name when neither has a number. Everyone else is added. The record details fill in only empty fields, and the trainee in the seat stays. Importing the same file twice changes nothing. In a browser, Back up downloads the file.

**The crash log.** `errors.log` in the log folder (`~/Library/Logs/viture-open-walker`, `%APPDATA%\viture-open-walker\logs`) gets one entry per problem: when, which part, the version and the platform, and the message with its stack. It records:
- uncaught errors in the main process, the app's window and the console;
- a window that crashed;
- a GPU or helper process that went away;
- the glasses' helper stopping.

A page throwing every frame is cut off at 30 entries a minute, and the file is rotated at 2 MB. A window that crashes is loaded again by itself, up to three times in five minutes. Native crashes also leave a minidump in Electron's `Crashpad` folder. Nothing is uploaded: send the file when you report a problem.

**Version and update notes.** The version is `app/package.json`'s. It is shown on the setup card and in the console's title. The update notes are [app/CHANGELOG.md](app/CHANGELOG.md), newest first. After an update, the setup card shows the new version's points once ("What's new").

### End-to-end tests

```bash
cd app
npx playwright install chromium   # once (Playwright itself is a dev dependency)
npm run test:e2e                  # starts Vite, runs everything, stops Vite (about 115 min, 436 checks)
npm run test:e2e -- keys          # one part: keys · journey · haul
npm run test:e2e -- pad site      # or journey sections: rules · realism · drills · excavator · hydraulics · statics · weighing · monitor · bucket · earth · grade · walkaround · aar · trainees · quiz · scenario · live · workspace · android · product · truck · mix · pad · assess · tipped · site · menu · tour · haulreset
VOW_HAUL_CYCLES=1 npm run test:e2e -- haul   # one load instead of three
```

The tests drive the renderer in headless Chromium against the Vite dev server (the dev-only `window.__vow` hooks), not the glasses; only the **product** section also starts the real app (Electron). WebGL runs in software (SwiftShader) so they behave the same on any machine; `VOW_TEST_GPU=1` uses the GPU. They wait on rendered frames and on the mine's state, not on clock time, because software WebGL runs the sim several times slower than real time. `--url=http://localhost:5173/` uses a dev server that is already running.

- **keys:** every machine key parked and driving, in the dozer and the truck. VOW keeps Tab and Esc (parked), and no key means two things.
- **journey:** first **rules**: each rule of the assessed run fed made-up observations (`assessment.ts` and `zones.ts` straight from the dev server: horn signals, both pedals, coasting in N, the selector, the retarder, the speed zones, a group switched off), then the same through the keys in the truck's cab and the console's switches. Then **trainees**, training management: the book on its own (stages, gates, a drill under its mark, releases, time in the simulator, the trend, the training record's fields, the JSON kept), the cab (G and the drills held back until the theory is signed off, drills and runs logged, the haul drill to the truck course, a minute in the seat, free practice with no trainee), and the console in a tab beside a cab (add a trainee, sign off, the details, the chart, the export downloaded). Then **quiz**, the theory quiz: the banks on their own (five questions a course, three options, each with why; four right passes, three is not yet; theory done by a pass, that course only), then in the cab (T opens on the quiz, ↑ ↓ and Enter, a wrong answer shown, the other keys held, 4 / 5 passed and kept, the drills open; the truck's quiz failed; Esc mid-way logs nothing; not while moving; the gamepad's D-pad, A and Back), and the console's Quiz button following it to a pass. Then **scenario**: the file on its own (the samples read back as they are, a bad file checked field by field, the clock firing each event once), then in the cab (the conditions at the start, rain wetting the ground and cutting the dozer's push, events on the clock, brake fade, dust, night, the ground drying, a light vehicle head-on stopping short on the machine's level and labelled, Clear, Stop, a bad file refused, the run's record), and the console (a ready-made scenario edited and run in the truck, Save to the list and a file, Open a hand-written file, the new injects, Stop). Then **aar**, the after-action review: a made-up 60 s run with three deductions, its marks, jumps, speeds, notes and CSV, then in the cab Space, ← →, ↑ ↓ and R on the replay, the console's notes and controls, the free camera flying (W, E) while the machine stays put, saving with the notes, and ⇧G leaving it. Then the ways a trainee could get stuck. Switching machines while moving, from a drill, rolled over or on an imported site. Starting the drills from the keyboard and the gamepad (every pad button parked and driving). An assessed run and its replay (keys that would move a machine are held back). ⌫ in a drill and mid-haul. ⇧P back from a site.
- **drills** (a journey section): the dozer drills 5–7 chosen from the menu (seven drills, more rows than it shows, scrolling down to the last), each laid out well off grade with its own check on the display (the berm's lowest point against half the truck's wheel, the slot's walls, the ramp's grade), a berm on grade with one low spot not done and built up all along done, the slot's walls cut into not done, a ramp at 1:7 not done and at 1:10 done, and the dozer pushing a load onto the berm and down the slot (the cut left falling, the walls still standing).
- **excavator** (a journey section): the 30 t excavator — ⇧M into it (its controls said), M back to the dozer, the training menu's row into it again; each ISO key moving its own joint the right way and nothing else; the joints stopping at the ends of their travel, the swing at about 10 rpm, the teeth biting into the ground with the boom held down and stopping there (pressing alone puts no more than 0.3 m³ in); R for travel (W along the tracks at the class's low-range speed with the upper still, D turning right, and with the cab swung round W still the tracks' way and the card saying so); driven at the dozer it stops short and says so, and the dozer stops against it; the cab view swinging with the upper at the eye's height; its card; the pumps heard and the engine up with a lever. Then digging: boom down, stick in and curl fill the bucket (the load in it and on the card), the ground going down by what went in (less the swell), full it takes no more and the card says so, curled up it carries the load round a quarter turn, tipped out over the ground it lands in a heap of about the same volume, and over the articulated truck's body the truck's payload goes up by the bucket's weight and the load shows in it.
- **monitor** (a journey section): the excavator's cab monitor. HOME with the cameras over the left of the screen and the gauges (engine speed, work mode, fuel, coolant, hydraulic oil, the hour meter, what it burns); **Y** to LOAD (the scale's figures, the cameras off the screen and not drawn), CAMERA (larger, in the middle), DATA (the boom cylinder's pressure, the boom's angle and the teeth's height as the state has them; the pumps, pitch, roll, the load chart); round to HOME, **⇧Y** back, a pad's **A** on, the key guide's page; the gauges worked three minutes (more fuel working than idling, the coolant from cold into its range, the hour meter); the lamps: none when all is well; a cooling fault's COOLANT with the alarm and a toast, out again cooled; FUEL LOW, HYD OIL, OVERLOAD with the slow beep and TIPPING first with the fast one, NOT WEIGHED, LOCK; run dry, the engine dying with NO FUEL and the screen off, the starter refused, **⌫** refuelling it and it starting.
- **bucket** (a journey section): the load in the excavator's bucket. Its rating (struck, and heaped with a 1:1 heap, from the bucket's own section); each soil's fill factor; held level and loaded by hand, the load drawn level up to the struck volume and heaped above it, none spilling; shot and blasted rock as lumps of their sizes, earth none; curled in and tucked, a heaped bucket of earth swung a quarter turn and keeping its load; held out and not curled in, heaped sand running off over the lip onto the ground, on the card and in a toast; swung and stopped hard, sand losing more than swung gently; wet clay tipped out leaving some stuck, on the card and in a toast, shaken loose and knocked out on the stop; the swing's acceleration tucked in and empty against the arm out and the bucket full.
- **earth** (a journey section): how the ground answers the excavator. 12 m³ tipped in one place heaping into a cone at its angle of repose (earth about 34°, sand about 30°), round rather than square, holding what was tipped (loose, and as it was in place); a pit cut 2 m straight down in earth falling in within seconds to under the angle it stands at, then ravelling down towards its angle of repose over a minute, sand running in at once, a face not cut by the work (as the pit's own benches) standing, what falls the same soil (loose) and a toast; a face undercut at its foot falling faster than the same face whole; with the machine: what is dug in place, swollen in the bucket, heaped where it is tipped, and pressed into compacted soil by the tracks all the same as it was in place.
- **grade** (a journey section): the excavator's grade guidance. **X** with the teeth in the air sets no benchmark; on the ground it does, the target flat 1.00 m below it, the monitor on GRADE with *CUT 1.00*, the top lamp, no tone yet; staked out: the hub and its lath, four offset stakes 1 m off the pad's corners marked with their cut (checked against the ground and the target) and *O/S 1.0*, the offset line painted round the pad on the ground; **]** five times 1.50 m, **[** back to 0.00 with the teeth on the benchmark: *ON GRADE*, the light bar's green lamp and only it, the steady tone, the card's line; each of the light bar's bands from far above to far below with its colour, the beeps faster near the target, fast below, none from 0.5 m up; the reading against where the teeth truly are (within 3 cm, with a little noise); **'** and **⇧]** to SLOPE +2.0 %: the teeth further out read less to dig by the slope; **⇧'** off and on; **'** to TRENCH 1.0 m deep: its stakes along the left side with their cut and offset to the centre line, the offset line along them, its sides at the batter; tracked 1.5 m back onto higher ground: *MOVED*, the light bar and tone dark (the reading would be 0.25 m out), **X** away from the hub refused, on it carried over and within 3 cm again; **⇧X** clears it all; in the dozer **]** says it is the excavator's key.
- **face** (a journey section): the excavator's work face. From the training menu: the excavator at its stand square to the face, a toast and the card; the muckpile (over 250 m³ of shot rock lying loose on rock, its front under its angle of repose, about 3 m high 4.5 m in), its three big rocks the teeth ride on, the trench's hub and stakes, the spoil area's four cones and board, the hold point's board; truck 31 waiting at the hold point, 32 coming up, 33 away, the scale set for 38 t; one blast with the bucket to the west calls truck 31 to the west bay, said; it backs in, its body's middle within 0.8 m of the bay's mark and within about 11° of square, straight, on the card; a bucket of shot rock dug from the muck, lifted with the stick crowding in (little off the heap), weighed, swung round and tipped: most of it into truck 31 and the scale's total; two blasts send it off with its load (said), the scale cleared; it pulls out, turns along the bench and is gone; one blast with the bucket to the east calls truck 32 to the east bay, and, while it is loaded, truck 33 (back from its haul) to the west bay; with both bays full one blast calls no one (said), the card listing both trucks; the teeth by the trench's hub, **X** takes its design (a trench 1.5 m deep) into the guidance, its stakes the guidance's; **⇧X** clears it and the design's stakes come back; free driving packs the face up.
- **shift** (a journey section): the excavator's shift, stage by stage. The scoring on its own, frames fed by hand: the walk-around stage scored as the walk-around scores itself; the start-up's points off (the lock lever lowered before 30 s of idling, full lever on cold oil, working unbelted); the travel's (moving off without the horn, and each share of the way with the sprockets leading, in high range, the bucket carried high); the set-up's (scored on where it stopped; the wrong way round it isn't set up and the hint says so); the shift's mean, said, on the card and in the console's data. Then a whole shift in the cab from the training menu: parked on the bench east of the face, engine off, the lever up, the bucket on the ground, the oil at 17 °C; the walk-around round the machine (the planted fault found: 100); **U**, **C**, **Enter**, the idle counted down, **Q**; the oil warmed over the relief to 20 °C; each motion tried; the horn (no truck called), **R**, the bucket raised to carry, the tracks driven along the bench, turned to the face and up to the mark, the marker green; the stages so far near 100 on the card, the menu and the console's data. The shift carries on into loading the trucks (stage 5 of 9): the marker put away, the card says to zero the scale and call a truck, and one blast now calls one in; then the shift is ended from the menu. Last the instructor's console in a second tab: its **Start shift** puts the trainee on it, and the card shows the nine stages, the one on, its goals and the hint; **End shift** ends it in the cab (said).
- **loading** (a journey section): loading the trucks. The stage fed frames by hand: a clean job (zeroed; three trucks of 15 full buckets, each weighed, 25 s apart; 37.6, 38.4 and 38.0 t; the floor clean: 100) with its hints in turn (zero the scale and call a truck, the next one coming, load it, the last pass, send it off); the horn calls the trucks in this stage, not in the set-up before it; a job with everything wrong (part buckets 40 s apart, one unweighed, the bucket over two cabs, two knocks, 1.1 m³ spilled, a truck short and one overloaded, the floor left dirty, then cleaned), each point off as it should be (26), what was already on the clock as it began left out, the card and the hint saying so as it goes. Then the loading drill from the menu: set up at the face, the scale zeroed on the empty bucket lifted (**,**), one blast and truck 31 backs in, a bucket dug from the muck, weighed on the lift and tipped into it (counted, weighed), the bucket swung out over its cab (−10, said), rock spilled beside it, 31 sent off, 32 and 33 called in, loaded (33 overloaded) and sent off; the stage waits on the bays' floor until it is cleaned, then the drill's score and its points off.
- **batter** (a journey section): trimming the batter, shutting down, the shift's report. The two stages fed frames by hand: a clean drill (set up, the design from the hub, trimmed, the trimmings at the toe cleared, the bucket lifted: 100; then the horn, travel to the parking mark, the bucket down, the lever up, 30 s at idle, the key: 100), with the card's hint at each step; a batter done badly (no design from the hub, cut under at its toe, left high at its top, slow: 67) and a shutdown done badly (no horn, 10 m off the mark, the bucket up, the lever down, 12 s at idle: 56), each point off as it should be; the report (each stage's score, time and points off) as a spreadsheet and a page; a whole shift's nine stages on the done card, three to a line. Then the drill in the cab from the menu: the bank proud of its batter all over, its stakes; up to its mark, the teeth by the hub, **X** (its design in the guidance, its stakes put away); trimmed (by hand) with its trimmings at the toe (the card says so), the toe cleared, the bucket lifted (100); the horn, on the parking mark, the bucket lowered to the ground, **Q**, 30 s at idle, **⇧Enter** (engine off); the drill done, 100, its report kept. The key again (off already, said), **Enter** starts it, a pad's **Start** held turns it off. Then its replay (**⇧G**): the drill's record (the excavator's tape, both stages), paused on a moment of the trim the excavator where the tape has it, its joints and the gaze; ↓ to the next stage; ⇧G stops it, the excavator back as it was; with a drill on, ⇧G says to end it first. The record of the drill done badly is checked too: its stages' starts and ends, each point off at the time it was taken and as a deduction of its size, the timeline (the stages' starts with the points off), a jump to the second stage, and the swing taken the short way round between two samples. Last the instructor's console in a second tab: the drill done, each stage's score and time, **Save report**, **Replay** (played in the cab, its stage on the review card's timeline; again, stopped).
- **trench** (a journey section): the trench to grade and its backfill. The survey on a ground made by hand: a stretch dug a bucket wide to grade reads on grade at all 30 readings, its walls in line; over-dug, left high, a wall out of line, spoil by the edge and a filled trench each read as they are. The two stages fed frames by hand: dug clean, 100; the backfill with two loads dropped on the bare pipe, filled, tracked over, 90; a trench over-dug, spoil by its edge, a load tipped outside the area, a wall fallen in, no design from the hub, two minutes over par: each point off as it should be (51). Cohesion in the mine: a 1.5 m trench in earth and a 2.2 m one in wet clay still standing a minute later; 2.5 m in earth, 1.5 m in sand, and 1.5 m in earth with spoil heaped by its edge falling in. Then the trench drill from the menu: set up on the line, the teeth on the hub and **X**, the stretch dug (laid out by hand), a load tipped outside the area (−4), the bucket lifted out: the pipe laid; a load dropped on it (−5), filled back, one track along it, stopped: the drill 96.
- **weighing** (a journey section): the excavator's payload scale. The empty bucket lifted reads under the empty mark (the calibration bucket's difference) and **,** zeroes it; lifted steadily, buckets of 0.6 to 3.4 t each weigh within 5 % (under 3 % on average), at full and half lever and swinging as they lift; the boom jerked while it weighs, the weighing thrown out with a toast and on the card; **,** with a load in it says to empty it and keeps the zero; in the loading drill's truck, three buckets weighed and tipped in, the scale's total against the truck's own payload within 3 % and each within 5 %, on the card with what is still to go; a weighed bucket tipped on the ground not added; one lifted in jerks the whole way going in unweighed, said and counted; a little under a bucket still to go, the last pass on the card, in the state and the key guide; **.** clearing the total and passes and keeping the zero; **,** in the dozer saying the scale is the excavator's. (The excavator section's loading drill also checks that the scale weighed every one of its buckets and, less its zero, tracks the truck's payload to within 2 %.)
- **statics** (a journey section): the excavator's statics and sensors. First the model: its weight the class's; no cylinder passing over centre over its joint's travel (the least moment arms, the bucket's through its linkage) and the bucket's stroke; the digging forces (ISO 6015) within the class's; the holding pressures empty and with 3 t, standing and stretched out, under the relief; the load chart over the side at 3, 6 and 9 m and over the front at 6 m; 3 t stretched out moving the centre of gravity forward; the inclinometers reading each link against the horizon (the boom turning all three, the stick only its own and the bucket's) and the swing encoder; their noise; on a 10° slope the upper's pitch facing up it and roll swung across it. Then in the cab: raising the boom with 3 t in the bucket against higher pressure than empty; stretched out over the side with 9.5 t, over the load chart on the card, in a toast and on the beeper; brought in, the warnings stop; with 12 t, near tipping and the fast beep; the boom pressed down on the ground at the relief, the ground pushing the teeth up and the balance moving back.
- **hydraulics** (a journey section): the excavator's hydraulics. First the model alone: the levers' dead band and progressive response; the boom raising and the stick each taking both pumps and alone at full speed, the bucket and the swing on one pump each; boom and stick together sharing them and each slower; with the swing too, the swing served first; at 300 bar the pumps held to the engine's power; a function held against something sending the pump to the 343 bar relief, and with another lever moving the oil going to that one instead; the boom raising at P, S and E speeds in that order; the lock lever up (as the machine is left) stopping everything; travelling, the tracks on a pump each and the arm getting what is left; auto-idle after 4 s to 1050 rpm, back with a lever, and off holding the mode's speed; an hour of hard digging warming the oil into its working range; cold oil slow. Then in the cab: started with the lock lever up, ↑ moves nothing and the card and a toast say Q lowers it; Q lowers it and ↑ raises the boom; ⇧E going P → S → E → P with the engine's speed; auto-idle in the cab (the card says so) and ⇧Q turning it off; the boom held at the end of its travel over the relief, on the card, the engine pulled down a little; travel low by default and E for high, faster, shifting itself down turning on the spot; the key guide's rows; Esc parking with the lock lever still down and saying to raise it; and the start interlock (the starter won't turn with the lever down and says so; Q, then Enter, starts it).
- **realism** (a journey section): the dozer's sizes against its class (cab and stack heights, gauge, shoes, blade width, length, track pitch, grousers), its undercarriage counted (44 shoes, eight track rollers and one carrier roller a side), its small parts drawn near and dropped 70 m away, the cab view within 450 draw calls an eye, the paint worn at its edges and the machines taking the pit's baked sun, dusk (the sun 7° up, the dozer in its bench's shadow, baked again) and night or daylight after it, night's stars and lamps and the machines' reflective tape lit by the work lights (and not without them), the cab glass reflecting the sky (measured in the frame's pixels, with and without), the dozer's own lamps lit with its work lights and the parked truck's not, its dials backlit while it runs and its screens dimmed at night, the cab on its mounts (rocking back as it speeds up and forward in a shuttle, sinking on a jolt and settling, not moved by a teleport; in the truck's cab the eye going back as it drives off and forward as it brakes), the truck under its load (settling more at the bogie than the front, the tyres flattening, every wheel on the ground, a pass landing with a squat) and in a bend (leaning out of it, more at the loaded body, upright again once straight), its dump (39 t leaving as about 32 rocks that slide off the tail, fall and lie on the pile behind it, with clods of the load's fines off the tail among them) and the carry-back left in the body, every hydraulic cylinder within its stroke over the machines' whole range of movement (the truck's hoist and the dozer's lift with long strokes) and the loader's Z-bar link keeping its length to the millimetre, the loader's eight figures against its class (wheelbase, tread, width, cab height, bucket width; and measured on the model its length with the bucket down, its hinge pin's height at full lift and the teeth's clearance tipped 45° there), the background haul trucks' eight figures against their class (wheelbase, treads, length, width, canopy and cab heights, loading height), the lit screens mirrored in the cab glass at night (seen, turned up 20×, in the rear window, and none by day or from outside), the excavator's ten figures against its class (crawler length, width and gauge, tail swing, cab top, reach, digging height and depth, dumping height, bucket), the passes that fill a truck from its bucket, the 30 t excavator's fourteen figures against its class (crawlers, width, gauge, tail swing, cab top, clearance, boom, stick, reach, digging height and depth, dumping height, bucket, eye) and its sticks moving the joints the ISO way, and its bucket through a whole loading cycle never down into the truck and tipping over the body, the turbo's black puff when floored (and none at a steady load or easing off, in the model and in the truck), the cabs' light from the sky through their glass only (the floor, the roof's underside and a panel under the sill seeing a share of it, outside the cab all of it, both cabs shaded), the three machines' shapes against a baseline in the repo (each alone as a flat silhouette from fixed places outside and from the seat, glass left out; `tests/e2e/silhouettes.json`, rewritten with `VOW_UPDATE_SILHOUETTES=1` after a deliberate change, with a picture of what changed when one fails), the working speeds against the class's (the truck's hoist, the loader's raise, dump and lower), clods spilling round the ends of a loaded blade as the dozer pushes and lying either side of the cut (none from a blade carried empty or standing), a scenario starting at dusk, the seated eye's height, and what it hides from the seat: a person 12 m ahead in view, no post or the stack hiding more than 0.9 m of the circle, the ground just ahead hidden behind the carried blade, the sides in view from under 5 m. Then the truck: all eleven figures against its class (heights, lengths, axle spacings, track, width, load-over height, eye to the front, turning radius), its body's tipping angle within the class's span (66–72°), its small parts dropped 70 m away, its cab view within 410 draw calls an eye, its eye height and view (ahead over the hood, beside the cab from under 6 m past the front tyres, the body behind), what each mirror shows (the flat ones the body and rear wheels and the road, the convex ones the ground and the bogie's tyres), and that the mirrors are drawn while looked at and not otherwise. The pictures and tables for people come from `tests/realism/` (`visibility.mjs`, `shots.mjs`; see [docs/realism/](docs/realism/README.md)).
- **live** (a journey section): the instructor's live view of the operator (see *Watching the operator*): nothing sent until the console asks, the picture and where they look, a click putting the AR marker there, a recorded clip, stopping.
- **workspace** (a journey section): the resolution governor fed made-up frame times and applied to the canvas, the mine's shaders compiled ahead and its ground made ahead (switching machine and starting drills compile nothing and make no tiles), presses dropped on a lost focus or a stalled hand camera, and the head-tracking helper restarted after 4 s without a pose and on waking (a fake helper, in Node). See *Smoothness and recovery*.
- **android** (a journey section): the mine in an emulated Android browser (an Android user agent, touch, 2 device pixels a pixel, 640 × 360): it picks its lite quality, runs and draws, its processor time a frame is measured as it is and with the processor 4× slower, it is driven with a gamepad, and `?quality=full` overrides it. The figures are in [docs/PORTING.md](docs/PORTING.md).
- **product** (a journey section): the stores as files (`electron/store.ts` in Node: the keys' files, the day backups and the newest 30 kept, odd keys and names refused), the crash log (`electron/log.ts`: an entry's fields, a flood cut at 30 a minute, rotation), the Windows installer's script and, with `makensis`, an installer built from a stand-in folder, the trainees' merge (by id, number or name, twice is no change, junk refused), the update notes against the version, the setup card's welcome and what's new in the browser, and the console's Back up (a download) and Import (merged into the cab's book, again: no change, a wrong file refused). Then the real app, started with Playwright's Electron (under Xvfb on a Linux with no screen): its version and data folder and a first-run welcome, a key moved from the old local storage to its file, `trainees.json` with the day's backup, a console backup in `backups/`, errors and a crashed window in `errors.log` with the window loaded again, and the next start after 0.1.0 showing what's new with the trainees still there.
- **haul:** the haul drill end to end with an autopilot (through `mine.drive` and `mine.simulate`, so it is the same every time, steering by the same pure pursuit as truck 21). It drives three loads: wait at the queue bar while truck 21 is loaded and go in on the blast, spot, load, check the payload, horn and skim on the overload, then tip in the bay, back into the paddock and back up to the edge berm. Each load must be in the band and score over 80 %, and the loader's bucket must never pass through the body's sides (every vertex against the side walls on every frame, tipping and skimming); the edge load must stop short of the berm, square, without touching it. Then **the queue, the berm, giving way**: the way in ends at the bar, pulling past it is charged, truck 21 tips on its stockpile and parks, waits its turn when sent back while you are at the loader, goes in once you have left; and backing hard into the berm and up it is charged (reverse-fast, berm-touch, berm-climb) with the card saying stop.

The exit code is the number of failures (0 = all passed).

### All displays, main display, and mouse control

**Virtual displays.** While the app runs, `viture-display-helper` creates **VOW Virtual 1** and **VOW Virtual 2** (1920×1080@60). They disappear when the app quits, even if it crashes.

**Display bandwidth (base Apple Silicon).** Measured on an M2 MacBook Air with the glasses at 1920×1200@120:
- Virtual displays share the display engine's pixel budget with real displays. When it is exceeded, macOS silently turns an **external display off**, which blacked out the glasses.
- Two 1080p virtual displays are marginal at 60 Hz and stable at 50 Hz.
- In the glasses' SBS 3D mode (3840×1200), not even one 1280×720@30 virtual display fits.

So:
- virtual displays default to **50 Hz** (`virtualDisplayHz`);
- after creating them, the helper checks every physical display is still online and otherwise steps down through fallback tiers (30 Hz → 1600×900 → 1280×720 → one display);
- switching the glasses to 3D first `release`s the virtual displays, and switching back `create`s them again.

**Mirroring.** Every display except the one hosting the app window is captured via Electron `desktopCapturer` (ScreenCaptureKit) into its own screen. Layouts are saved per display key (`vd1`, `vd2`, `display-builtin`, `display-<CGDirectDisplayID>`). Screens without a saved spot go into the nearest free angular slot.

Mirroring needs **Screen Recording** permission: grant it to "Viture Open Walker" for the packaged app, or to "Electron" in dev, then restart the app. Press **P** in the app to open that settings page.

**Immersive mode** (only while the window is fullscreen on the VITURE display):
- The window uses Space-less "simple" fullscreen at screen-saver level.
- The helper makes VOW Virtual 1 the main display (`CGConfigureDisplayOrigin`). Physical displays keep their relative arrangement, moved as a block centred *below* the row of virtual displays. A virtual display is then leftmost and rightmost, so a left/right Dock (which lives on the leftmost/rightmost display) never covers the glasses.
- **Order matters.** The display switch happens while the window is still normal; only then does it go native fullscreen on the glasses. Leaving is the reverse: exit fullscreen first, then restore. Rearranging displays under a fullscreen window moved its fullscreen Space onto the new main (virtual) display, leaving the app running where the user couldn't see or reach it. That was verified, then fixed. The 3D toggle uses the same pattern: it steps out of fullscreen, reconfigures, and steps back in.
- The original arrangement is written to `<userData>/display-arrangement.json` first. It is restored on quit or SIGTERM, or on the next start after a crash.
- Every second, the helper moves other apps' normal windows whose centre is on the glasses to the main display. This uses the Accessibility API, so **Accessibility** permission is required.
- None of this happens when the app runs on a normal monitor (dev), so your windows are never touched there.

**Mouse control:**
- **Clicking** a live display screen warps the real cursor to the matching point on that display (`CGWarpMouseCursorPosition`). From there, clicks and typing go natively to the apps on it.
- The screen's frame turns green while the cursor is there.
- **⌃⌥⎋** (global shortcut) brings the cursor back to the app window.
- Dragging past 4 px, or ⌥-dragging, moves the screen instead of entering it. The title bar always moves it.

`CGVirtualDisplay` is **private, undocumented Apple API**, the same one Spacewalker-style apps use. The helper declares only the members it uses, with the type encodings read from the Objective-C runtime on macOS 26.6. A future macOS could change or remove it. In that case the screens show "Virtual display error" and the rest of the app keeps working.

### Configuration

Environment variables take priority over `~/Library/Application Support/viture-open-walker/settings.json` (keys shown in parentheses):

| Env | settings.json | Default | Meaning |
|---|---|---|---|
| `MOCK_HEAD=1` | — | off | force mock head |
| `VITURE_HELPER` | `helperPath` | `helper/build/viture-pose-helper` | helper binary |
| `VITURE_DOF` | `dof` | 3 | 3 or 6 |
| `VITURE_MAX_HZ` | `maxHz` | 250 | helper output cap |
| `VITURE_PREDICT_MS` | `predictMs` | 0 | pose prediction |
| `PANORAMA_PATH` | `panoramaPath` | `app/assets/panorama.{jpg,jpeg,png,webp}` | panorama image |
| `FOV_Y` | `fovY` | 29 on the VITURE display, 50 elsewhere | vertical FOV in degrees (switches automatically when the window changes display) |
| `VOW_VIRTUAL_DISPLAYS` | `virtualDisplays` | 2 | number of virtual displays (0 = off, max 4) |
| — | `virtualDisplayWidth` / `virtualDisplayHeight` | 1920 / 1080 | virtual display resolution |
| — | `virtualDisplayHiDPI` | false | Retina (2×) virtual displays |
| — | `fullscreenOnGlasses` | true | open fullscreen on the VITURE display |

The screen layout is saved to `~/Library/Application Support/viture-open-walker/layout.json`. Opening the renderer in a plain browser uses `localStorage` instead.

## Adding a panorama

You can do any of these:

- save the image as `app/assets/panorama.jpg` (or `.png` / `.webp`), then re-run `npm run package` for the app;
- in dev only, put a `bg.jpg` in the repository root;
- set `PANORAMA_PATH=/abs/path/to/image.jpg`.

Two kinds of image work:
- **2:1 equirectangular** images wrap the full sphere.
- **Any other aspect**, such as a wide landscape like `bg.JPG` (16000×5000), is placed in front of you. It is mirror-tiled to 360° so both joins match, and the sky and ground are filled with colours sampled from its top and bottom edges, with a feathered blend.

Either way, the image is downscaled to 8192 px wide, and its centre faces forward. If no image is found, the app draws a procedural gradient + 15° grid with compass labels instead.

## Controls

| Input | Action |
|---|---|
| **C** / **Space** | control center (anchor mode, recenter, 3D, 6DoF, scenery, scene, grid, cinema, see-through, 3D model, explode, open model, hands, hand camera, hand aim, debug, resolution) · in the Dozer Cab: **Tab** |
| **T** | Cinema on/off (selected screen, or the one you look at) |
| **V** | See-through: camera → outlines only → off |
| **B** | Dozer Cab: sit in a dozer at an open-pit mine · **B** again: back to the panorama |
| **Enter** (in the Dozer Cab) | drive the dozer: **W/S** go · **A/D** steer · **↑↓** blade · **←→** tilt · **Q/E** gear · **⌫** back to the start · **N** sound · **Esc** park (or a gamepad) |
| **Tab** · **⇧R** (in the Dozer Cab) | control center · recenter (C, Space and R are the machine's there, parked or driving) |
| **U** (in the Dozer Cab) | next view: cab → chase → sand table · **Z / ⇧Z** zoom out / in · **I / K** seat or height · **J / L** round |
| **Y** / **⇧Y** (in the Dozer Cab) | see through the machine (the 360° view's memory of the ground under it) / next camera on the 360° display |
| **T** / **⇧T** (in the Dozer Cab) | the training menu (drills, the haul drill, the theory quiz, an assessed run, the guided tour) / start the drill over |
| **R** · **Space** · **F** · **C** (in the Dozer Cab, parked or driving) | ripper (in the truck: retarder) · horn · work lights · seat belt |
| **O** · **X** / **⇧X** (in the Dozer Cab) | AR guidance on / off · set / clear a reference grade |
| **G** / **⇧G** (in the Dozer Cab) | start / end an assessed run (scored, saved) / replay the last run |
| **P** / **⇧P** (in the Dozer Cab) | instructor console on the laptop / import a site survey (GeoTIFF, point cloud, LandXML) |
| **M** (in the Dozer Cab) | climb across to the other machine: the dozer ↔ the articulated dump truck (at a standstill) |
| **⇧M** (in the Dozer Cab) | climb into the 30 t excavator (in it: back to the dozer) |
| **O** / **⇧O** | 3D model: open a file / show the built-in demo model |
| **X** | 3D model: explode ↔ assemble |
| drag the model (or its name pill) | move it around you, like a screen · with Hands, hold it (tap and keep the finger down, or pinch) and push / pull: farther / nearer |
| drag the ring under the model | turn it (left / right) and tilt it (up / down) · **⌥-drag** on the model does the same |
| wheel over the model | scale · **⌥ wheel**: distance |
| click a screen | put the real mouse on that display, at that point |
| **3** | 3D (SBS) on/off: glasses 3D mode when tracking, otherwise a side-by-side preview |
| **⌃⌥⎋** | bring the mouse back (global; Windows: **Ctrl+Alt+Esc**) |
| drag the pill / screen | move it around you (yaw/pitch); ⌥-drag never enters a display |
| drag a bottom-corner arc | resize (keeps aspect unless free-resize is on); shows the diagonal in inches |
| wheel over screen | scale · **⌥ wheel**: distance (push back / pull in) |
| drag empty space | look around (mock mode, or while the glasses aren't tracking) |
| **Tab** / **⇧Tab** | cycle selection |
| **G** | select the screen in the centre of view (useful with the glasses) |
| **← ↑ ↓ →** | move selected screen 2° (⇧ = 10°) |
| **+ / −** | scale selected |
| **[ ]** / **; '** | width / height |
| **, .** | distance |
| **A** | toggle aspect lock ↔ free resize (per screen) |
| **R** | recenter heading (yaw only; pitch/roll stay gravity-aligned) |
| **9 / 0** | less / more smoothing |
| **D** | debug overlay (FPS, pose rate, pose latency, helper status) |
| **H** / **⇧H** | help (in the Dozer Cab: show / fold the key guide / the floating 360° view) · **Esc** deselect · **⇧⌫** reset layout |
| **F** / **M** / **P** | fullscreen / move window to next display / setup & permissions screen (in the Dozer Cab **M** is the other machine and **P** the instructor console: leave with **B** first) |
| **⌃⌥Q** | leave the glasses view (global escape hatch; Windows: **Ctrl+Alt+Shift+Q**) |
| hand (Hands on) | point your index finger to move the dot · tap the finger (a quick dip, like a key) = click · tap and keep it down, then move = drag · a quick jab forward, or a pinch, also clicks · hold a screen and push the hand away / pull it back = move it farther / nearer in space |

### Depth: push / pull, Cinema, grid, scene

- **Push / pull** (**⌥ wheel**, **, .**, or hand pinch + push) moves a screen through space along your line of sight. Its real size stays the same, so it looks smaller as it goes back, like an object in a room, and its footprint slides along the grid. Distance limit: 0.6–60 m.
- A screen's chrome (name pill, corner arcs, rim) keeps a constant apparent size so it stays readable, but it never grows past a fraction of the screen itself. A far screen therefore looks like a small far object, not a small panel with a huge frame.
- To get **far and huge**, a screen has to be both farther and bigger (size limit 40 m). **Cinema** does that in one step:
- **Cinema** (**T** or the control-center tile) flies the selected screen, or the one you look at, to 30 m in front of you. It sizes it to fill about 85 % of the view's width (or 75 % of its height) and stands it just above the floor, so you look up at it a little. The scenery dims to about 40 %. **T** again flies it back to where it was.
- **What sells the distance:** in 3D (SBS) mode, the stereo disparity at 30 m is almost zero, and your eyes read that directly. In 2D, the cues are the grid floor and each screen's footprint on it, birds and motes passing in front of it, and parallax in 6DoF.
- **Scene** (control-center tile) cycles the background: **Panorama → Dozer Cab → Off**. Off is a black background with just the grid and the screens, the clearest way to judge the depth effect. It's saved as `skybox: 'panorama' | 'dozer' | 'off'` in `prefs.json`.

### Dozer Cab (open-pit mine)

**B**, or the **Scene** tile, puts you in the operator's seat of a crawler dozer on a working bench of an open-pit mine on a clear morning. Turn your head to look round the cab and out over the pit. The desktop screens are put away while you're in the mine (their captures stop, which saves the work of drawing them); they come back with **B**. The control center still opens as usual. Press **Enter** (or move a gamepad stick) to take the controls and drive it anywhere in the pit. Press **U** to watch from behind the dozer, or to see the mine as a sand table in front of you.

**Training menu (T, gamepad B).** A glass card straight ahead lists everything to train on: **Free driving**, the four dozer drills (each with what it asks), the **haul drill** in the articulated truck, the **theory quiz** of the machine you're in, an **assessed run** and the **guided tour**. **↑ ↓** (or **W S**, the d-pad, the left stick) choose. **Enter**, **T**, **E** or **Space** (pad **A** or **B**) start the one chosen. **Esc** or **⌫** (pad **Back**) close the menu. It opens on what comes next: the theory quiz while the trainee in the seat has the theory still to do, else the next dozer drill, or the haul drill in the truck. So **T T** starts it, and **B B** on a gamepad. Choosing a dozer drill from the truck, or the haul drill from the dozer, takes you across to that machine. It opens only at a standstill. While it is open the machine stands still and the keys that choose don't drive. On an imported site the drills are dimmed (they are in the built-in pit); choosing one says so.

**Guided tour.** The first time you're in the mine, a card above the windscreen walks you through it in ten short steps. Look round, take the controls, drive 6 m, lower and raise the blade, change gear, park, open the training menu, choose in it, and climb into the truck. Each step moves on by itself when you've done it, and names the gamepad's buttons if you use one. **End the guided tour** in the training menu stops it, and it isn't shown again (`vow.mine.tour` in local storage); **Guided tour** in the menu runs it again.

- **The cab:** corner posts, glass with a film of dust (and a clean arc where the wiper reaches), mirrors, a suspension seat, joysticks on the armrest consoles, pedals, a dash cluster (coolant, hydraulic oil and power-train oil temperatures and fuel, on scales with numbers, a red zone and warning lamps, backlit while the engine runs), and a live monitor on the right post (engine RPM, gear, fuel / coolant / hydraulic oil / DEF, blade pitch and tilt). Also a hard hat, logbook, extinguisher and flask. The engine is off until you first take the controls.
- **Sized like the real class:** the dozer is built to the published dimensions of 70 t-class dozers with a semi-U blade, all twelve figures within a few per cent:
  - the cab top 4.35 m up (4.41 m on the spec sheets), the stack 4.35 m (4.36 m);
  - the track gauge 2.55 m, the track on the ground 3.88 m;
  - 44 shoes a side at a 0.26 m pitch with 93 mm grousers, eight track rollers and one carrier roller a side, as on the sheet;
  - the blade 4.9 m wide and 2.12 m tall, its cutting edge 2.2 m ahead of the tracks (2.09 m), the hood ending over the front idlers;
  - the frame 0.72 m off the ground.

  Seated, your eyes are about 3.67 m above the ground. The figures and their sources are in `scene/mine/reference.ts`. Inside, the glass has the black ceramic band of bonded cab glass round each pane and the posts are cased in dark trim. A sun blind hangs a hand's width down the windscreen, and the hard hat now sits on the cooler behind the seat, out of the line of sight. [docs/realism/](docs/realism/README.md) has:
  - the table against the reference;
  - a plan of what the machine hides from the seat, after the 12 m test circle of ISO 5006. With the blade carried, the ground ahead is hidden behind it out past 12 m. The sides are in view from about 3.5 m. Each front post masks about 0.8 m of the circle at head height;
  - the same fixed views before and after each change.

  Inside the cab, the light from the sky comes in only through the glass. The pit's sky lights the machines from all round (an environment map), and on its own it knows nothing of the roof, so the cab was lit as if out in the open. Now every surface in the cab knows how much of the sky and ground it sees through the glass (`scene/mine/cabshade.ts`): the floor about half of it, the roof's underside a little more than that, a panel under the sill a third, a surface under the roof facing up a fifth. The light it gets from the sky is scaled by that; the sun through the glass is not touched, as its shadows are already drawn. Tinted glass and the posts cut what the glass lets through to about two thirds, and a little light is kept everywhere for what the cab's own surfaces bounce about. It costs no draw calls: it is worked out once per vertex when the machine is built. The truck's cab is done the same way.

  Outside, the undercarriage is built part by part. Each shoe has its grouser and four bolt heads, on two link rails with the bushing between them for the sprocket's teeth. The track rollers have flanges; the carrier roller stands on a post; the idler's middle flange runs between the rails, in guides, with the recoil spring's hatch behind it. Rock guards run along the rollers, an equalizer bar crosses the front, and the final drives and sprockets are bolted. The hoses to the lift, tilt and ripper cylinders bend and end in crimped fittings. The radiator guard has louvres, the hood's side doors have hinges and latches, and there are a ladder at the back, a toolbox on the left fender, work lights on the fenders, the fuel filler and sight gauge, and a heat shield round the stack. The small parts (bolts, latches, clamps) are drawn only within 45 m. From the seat the dozer costs 425 draw calls an eye (417 before).

  The articulated truck is built to its class the same way, all eleven figures within a few per cent:
  - the cab top 3.76 m up (3.762 m on the spec sheet), 11.43 m long, the body's sides 3.18 m up (the load-over height);
  - the front axle under the cab, 3.42 m behind the front of the machine, 4.59 m to the bogie's front axle, the bogie's axles 1.97 m apart, on 29.5R25 tyres (1.86 m across);
  - the hitch 2.28 m behind the front axle, so the outside of the front tyre turns on 8.64 m at full lock, as on the sheet.

  You sit over the front axle with the front tyres beside you, your eyes about 3.15 m up and 3.42 m behind the front of the machine. The body's canopy clears the cab at full lock. [docs/realism/truck/](docs/realism/truck/dims.md) has its table, its view plan and what each mirror shows.

  Outside, the truck's hitch has its vertical pin in bolted upper and lower bearings. Behind it, the oscillation tube turns in a bearing housing bolted to the rear frame, so the two units roll against each other on rough ground. The front axle hangs on an A-frame with a tie rod across, and so does each bogie axle; the walking beams' pivots have bolted caps. The hoist and steering cylinders sit in clevis brackets, with their hoses. The body has a rib along the bottom of each side, ribs across the headboard, spill plates over the tail and the stowed safety prop underneath. It tips to 70°, within the 66–72° of trucks in its class. The tyres have shoulder blocks, a lock ring and valve on the rim, and the size and construction moulded into the sidewall (29.5R25 · RADIAL · TUBELESS · L-3, no maker's name). The loader has teeth on adapters with pins, a bolted cutting edge, wear strips and side cutters under its bucket, hoses to its cylinders, a bolted hitch, handrails along its hood and lights on its counterweight. The small parts drop out from 45 m. The truck's cab view costs 384 draw calls an eye (381 before).

  **The truck under its load.** Each wheel stands on the ground under it: the front axle gives on its suspension and each side's bogie beam rocks over the bumps, so no tyre floats or sinks on rough ground. Loaded to its 39 t the truck settles about 2.4 cm at the front and 6.5 cm at the bogie (most of the load is on the bogie): the frames come down over the wheels and the tyres flatten a little where they meet the ground (`SAG` in `scene/mine/hauler.ts`, an estimate from the tyres' load and deflection, not a spec-sheet figure). Each bucket pass lands with a squat and a bob. In a turn the truck leans out of it, the loaded body more than the front (about 1° at 0.2 g, from the acceleration across the road; `LEAN`), and comes upright again once straight; the wheels stay upright on the ground under the lean. Tipped, the load leaves as rocks: about one a tonne slides down the floor, off the tail, falls, bounces once or twice and lies on the pile behind the truck, then settles into it (`scene/mine/spill.ts`, one instanced draw). The body keeps its carry-back after the dump, damp fines packed against the headboard and along the floor's corners; it is not weighed (the scale reads zero).

  **The loader against its class.** The wheel loader is checked against the spec sheets of five or six loaders of its class (about 30 t, a 5.5–6.5 m³ rock bucket, 26.5R25 tyres; `LOADER_REF` in `scene/mine/reference.ts`). Eight figures are checked: wheelbase 3.6 m (3.40–3.80), tread 2.3 m, width over the tyres 2.92 m, cab top 3.52 m, bucket width 3.3 m, and, measured on the model, the length with the bucket on the ground (9.30 m; 8.60–9.35), the hinge pin's height at full lift (4.80 m) and the teeth's clearance there tipped 45° (3.42 m). Those last two are compared with the class's high-lift arms, the arrangement fitted for loading trucks this tall (4.76–4.78 m and 3.49–3.51 m on the sheets). Before, its arms were 3.5 m long and the bucket hung on pins half a metre up its back: the loader was 10.18 m long and its hinge pin went to 5.10 m. Now the arms are 3.2 m, the pins sit just above the bucket's floor as on a real Z-bar bucket (so the teeth reach out ahead as it tips and drop less below the pins), and the counterweight is 0.15 m shorter. The arm and bucket angles, the lift and tilt cylinders, the Z-bar's link and where the loader stands at the truck were all set again from these. Its cycle stays within the class's times (raise 7.5 s, dump 1.5 s, lower 3.6 s).

  **The haul trucks in the background.** The six rigid trucks on the pit's road are built to their class too: the 180–230 t class that their 40.00R57 tyres put them in (`HAUL_REF` in `scene/mine/reference.ts`, from four or five spec sheets). Their wheelbase is now 6.1 m (5.9–6.4), the front tread 5.6 m and the rear dual pairs 4.96 m apart (they were 6.6, 6.0 and 5.2 m). The cab's top is at 5.78 m (it was 6.68 m: the deck and cab came down 0.6 m), and the body's sides are 6.04 m up over the rear axle (5.85–6.30). The length (13.7 m), width (7.66 m) and canopy (6.68 m) are within the class's spans. Up close they have rock ejector bars between the rear duals, the rear axle housing, the body's pivot pins and the hoist trunnions, a fuel tank and a hydraulic tank on the frame, a ladder beside the stair, wipers, tail and stop lights, the canopy's front lip and the wheel nuts. All of it uses the same materials, so the instanced fleet costs no more draw calls. [docs/realism/haul/](docs/realism/haul/haul-truck.jpg) has three views.

  **The excavator at the pad.** It is built to the class that loads those trucks, a 250 t hydraulic backhoe with a mining boom and stick (`EXC_REF` in `scene/mine/reference.ts`, from two or three spec sheets). Its crawlers are 7.88 m long and 6.0 m across on 1.0 m shoes 5.0 m apart, the counterweight swings out 6.28 m (it was 5.91), and the cab stands on a pedestal with its top 7.92 m up (it was 6.89). The boom is 8.6 m and the stick 4.0 m (they were 10.5 and 4.9: it reached 18.1 m and lifted its bucket to 13.1 m when tipped out), and their travel is set so the machine works within the class's range: 16.7 m reach, 13.9 m digging height, 8.1 m digging depth and an 8.8 m dumping height. Its bucket holds 15.6 m³ (heaped, measured from the model's profile), which at the 1.8 t/m³ it is rated at takes seven passes to fill a 200 t truck (it was three: right only for a machine twice its size). The loading cycle was reworked to suit: bucket open at the foot of the pile, lifted while it swings so it clears the truck's side, tipped over the middle of the body, then swung clear before the boom comes down. Through the whole cycle the bucket stays at least 0.77 m above the truck's sides. The trucks now take five to seven minutes out of the pit to the crusher and back, so the six of them match the excavator: at most about one waits (a short trip had two to four queuing under it all the time). Each cylinder is sized to its pins' travel like the other machines' (19 in all now). Up close it has track shoes and their joints, seven track rollers and two carriers a side, final drives, handrails round the deck, steps up to the cab, a roof guard, work lights, a beacon, a mirror, exhausts, air cleaners, hoses on the boom and stick, and on the bucket six teeth, a lip shroud, side cutters and wear strips. [docs/realism/excavator/](docs/realism/excavator/excavator.jpg) has three views.

  **Your lit screens in the glass at night.** After dark the cab's backlit dials and screens show faintly in its glass, as they do in a real cab (`scene/mine/cabghost.ts`). Each is drawn again as its mirror image through a pane's plane (where a plane mirror puts the image, so it stays put on the glass's far side as your head moves), only where your line of sight to it crosses that pane, and as bright as glass reflects at that angle: about 8 % face on off its two faces, more at a slant. Because the screens face you and the windscreens are nearly upright, the windscreen shows only their backs. They show in the side and rear glass instead: look back at night and the dash and the monitor are there in the rear window. At their true strength they are faint (a few levels), and against the floodlit ground they all but vanish, as real ones do. They are drawn only at dusk and at night, in the cab you sit in, so daylight costs no draw calls. Which lit thing can show in which pane is worked out once, from about where the head is (12 images in the dozer, 8 in the truck). [docs/realism/cabghost/](docs/realism/cabghost/night-rear-window.jpg) shows the rear window at night as it is and with the reflections turned up 20×.

  **Clods off the blade's ends and the truck's tail.** Push a loaded blade and lumps of the soil spill round its ends, fall, bounce once if they land hard, roll a little and lie in a row either side of the cut, as the windrows off a real blade do (`scene/mine/clods.ts`). The more heaped the blade and the faster you push, the more fall; standing still or carrying the blade empty, none. What the soil is shows: sand runs off in many small lumps, wet clay hangs on and drops fewer, bigger ones, shot rock rolls off in chunks, each in the colour of the soil you are pushing. A clod lying in the blade's path is taken back into the load. When the truck tips, two to four clods of the load's fines go with each rock off the tail and lie on the pile around it. They lie there for about 25 s and then sink into the ground. All of them are one instanced draw, and they cast no shadow pass. [docs/realism/clods/](docs/realism/clods/blade-ends.jpg) shows them beside the track and either side of a push.

  **A 30 t excavator, being built to drive (block 10).** The next machine you will sit in is a generic 30 t class hydraulic excavator, the size that digs trenches, loads the articulated trucks and trims slopes (`scene/mine/excavator30.ts`). The first part is its model, checked like the others against its class (`EXC30_REF` in `scene/mine/reference.ts`: one spec sheet for the boom and stick and their working range, the rest estimates from the class): crawlers 4.94 m long and 3.23 m across on 600 mm shoes 2.59 m apart, the counterweight swinging out 2.94 m and 1.08 m off the ground, the cab's top 3.16 m up, a 6.05 m boom and a 3.1 m stick, 10.94 m reach at the ground, 9.84 m digging height, 7.29 m digging depth and a 7.2 m dumping height (the bucket's lowest point, tipped out with its mouth facing down), and a 1.57 m³ bucket (from its profile). Fourteen figures, all within the class's range. The cab is on the front left of the upper, the seat with a joystick either side and two travel levers ahead of it, the eye 2.69 m up. The sticks are mapped as ISO controls are (left stick: swing left and right, stick out and in; right stick: boom down and up, bucket dump and curl). Its four cylinders (two on the boom, one on the stick, one on the bucket) are sized to their pins' travel like the other machines', so `cylinderSweep()` now checks 23. It stands in the pit now, and you can drive it and dig with it (see *The 30 t excavator* below). Its bucket was first drawn the wrong way round, opening away from the cab like a front shovel's; it now opens towards the cab, as a backhoe's does, curling its teeth towards you. [docs/realism/excavator30/](docs/realism/excavator30/excavator30.jpg) has three views: three-quarter front, digging, and from the seat.

  **The hydraulics.** Every cylinder is a barrel of fixed length on one pin and a rod of fixed length on the other, sliding in it (`Strut` in `scene/mine/vehicles.ts`), sized from how far apart its pins go over everything the machine can do: the rod never leaves the barrel and never bottoms in it, and fits inside it closed. Where the old pins could not have taken a real cylinder they have moved: the truck's hoist now runs nearly flat from trunnions low on the front of the rear frame to a lug under the body, so one stage of about 1.9 m tips it to 70°; the dozer's lift cylinders swing on brackets high on the hood's sides; the loader's steering cylinders sit far enough from the hitch to clear its pin at full lock. The loader's Z-bar is a rigid four-bar: the bell crank's angle is solved each frame so its link keeps one length (1.271 m) through the arms' and bucket's whole travel (`ZBAR` in `scene/mine/loader.ts`). Each stack has a turbo (`scene/mine/exhaust.ts`): floor it or load the engine down and the fuel comes at once but the boost about 0.7 s later, so the stack puffs black for a second or so, then clears to a working engine's thin grey; easing off never smokes.

  **Paint and light.** The machines' paint is worn through at the edges, in patches where it gets knocked: grey primer, and bare steel where it's worst (the cab's inside isn't). The pit's walls shade the machines as they shade the ground: a machine on a bench in a wall's shadow is out of the sun too (the terrain's baked sun shadows, as a map the machines' materials read). **Dusk** puts the sun 7° up and further round, red through the haze: the walls facing it glow, the pit floor is in their shadows (baked again, about a second), and the machines' sides facing the sun catch it. The work lights count for more at dusk, and the pre-start checks include them, as at night. At **night** the stars are out on a clear night (not in fog, rain or dust), the light towers' and the trucks' lamps glow, and the machines' red-and-white reflective tape (on the dozer under its rear lights, on the truck's tail-lamp plates, across the loader's counterweight) shines back when your own work lights are on: brightest straight on and close, as real retroreflective tape is, and dark with the lights off. Your own machine's lamps light when you switch its work lights on (the parked machine's stay dark); the dials on the dash are backlit while the engine runs, brighter in the dark, and the screens dim at night so they don't dazzle. The cab glass reflects the sky and the sun as real glass does: faintly face on (a few per cent), more at a slant, a hard glint where the sun catches it, over the film of dust.

  **The cab on its mounts.** The cab sits on rubber mounts and you on a sprung seat, so the seated eye moves a little with the machine: back as it speeds up, forward as it brakes or shuttles (under a degree, a centimetre or two at the eye), down and back up when a track or a tyre goes over a rock (about a centimetre), settled in half a second (`scene/mine/mount.ts`: two damped springs on the frame's own speed and height). It only ever moves the eye, never turns the view: where you look is always your own head, which keeps it from making you queasy. The working speeds are the class's: the truck's body rises in 11.6 s and lowers in 7.6 s (spec sheets of 39–41 t trucks: 10–12.5 s and 7–12 s), and the loader raises its bucket from the ground to the top in 6.7 s, tips it in 1.5 s and floats it down in 3.2 s (sheets of three loaders of its class: 6.5–9.1, 1.3–1.7 and 1.8–4.8 s).
- **The attitude display** on the left post, like a fighter's: an attitude ball with a pitch ladder and the horizon tilting with the roll; a roll pointer that turns amber and then red as you near the roll limit; the heading on a tape at the bottom. Beside the ball are pitch and roll against their limits, elevation, speed and **BLADE** (how far the cutting edge is above the firm ground, **CONTACT**, or how deep it's cutting). It flashes **TOO STEEP**, **SLOPE**, **EDGE**, **IMPACT**, **BLADE STALL**, **HEAVY BLADE** / **OVERLOAD** (the heap on the blade is slowing or stopping the push; it tells you to shift to 1st, or in 1st to lift) and **NOSE LIFT**.
- **Outside:** the engine hood with the exhaust stack and precleaner; the semi-U blade with spoil against it (a curved moldboard with its wings angled forward, a bolted three-piece cutting edge with end bits, box beams and ribs on the back, push arms on trunnions, the tilt cylinder and brace); the tracks and the ripper. Beyond, the pit: 15 m benches with safety berms, rock strata, two haul ramps, a waste dump, a processing plant and power line on the far rim, and mountains in the haze.
- **What moves:** six haul trucks come down a ramp to a loading point ahead on the left and wait under the excavator for seven passes. Then they climb back out over the rim (and are away at the crusher for five to seven minutes before they come down again), slower uphill and when loaded, throwing up dust. When something is parked in their lane they steer round it (see *The trucks give way* below). A light tower, a pickup and a blasthole drill stand nearby.

**Key guide.** A glass card left of the windscreen lists every key with its gamepad button and what it does, in two columns (drive and view; safety, 360° and guidance, training). Keys light up while you hold them; the drive and steer keys are dimmed while parked; beside them are the live state (gear, ripper, view, belt, lights, see-through, guidance, reference grade, drill, assessed run, replay), and at the top a blade-load bar with a hint when the push is slowing or stalled. **H** folds it to a small tab and back (remembered). It is a 3D panel, so it shows on the glasses in side-by-side stereo too.

**Floating 360° view.** The 360° display's picture also floats right of the windscreen, a mirror of the key guide and big enough to drive by: the stitched bird's-eye view, one camera's picture and the drill's numbers, the same as the display on the dash (it shares its shader, so it costs one quad). **⇧H** folds it to a tab and back (remembered). While it's in front of you the 360° cameras run every frame.

**Driving.** The look-around still works while you drive: the camera rides with the cab, so you can turn your head to watch the blade or check behind.

| Keyboard | Gamepad (standard layout, e.g. a Bluetooth Xbox or PlayStation pad) | |
|---|---|---|
| **Enter** | **Start**, or just move a stick | take the controls (the monitor shows **KEYS** or **PAD**). The first time, the starter cranks the engine for a moment, it catches with a puff of black smoke and settles to idle, and the blade comes up to carry height (0.3 m) unless you move it yourself |
| **W** / **S** | left stick up / down | forward / reverse (hold; let go to stop) |
| **A** / **D** | left stick left / right | steer: one track slows and the other speeds up; at a standstill the dozer turns on the spot |
| **↑** / **↓** | right stick pull back / push forward | raise / lower the blade (−0.45 m into the ground to +1.3 m) |
| **←** / **→** | right stick left / right | tilt the blade (one corner lower to cut a slope or a ditch) |
| **Q** / **E** | **LB** / **RB** | gear down / up: 1st to 3rd, about 3.6 / 6.5 / 11.5 km/h forward, a bit more in reverse |
| **⌫** | **Back** | start over: the dozer goes back to where it started, or to the drill's start during a drill (the soil you moved stays moved; **⇧T** lays the drill out again) |
| **N** (or **⇧N**) | | sound on / off |
| **M** | **Y** | climb across to the truck (at a standstill) |
| **⇧M** | (**T**, the menu's excavator row) | climb into the 30 t excavator (at a standstill) |
| **R** | **R3** | ripper down / up |
| **Space** | **L3** | horn (people on foot walk clear): two blasts before moving forward, three before reversing, one before starting the engine |
| **F** | | work lights |
| **C** | | seat belt |
| **X** / **⇧X** | | set a reference grade at the blade / clear it (see *AR guidance*) |
| **T** / **⇧T** | **B** | the training menu / start this drill over (see *Training menu* below) |
| **Y** / **⇧Y** | **A** | see through the machine / next camera on the 360° display (these work parked too) |
| **O** | | AR guidance on / off (works parked too) |
| **G** / **⇧G** | | start / end an assessed run · replay the last run (work parked too) |
| **P** / **⇧P** | | instructor console · import a site survey (work parked too) |
| **Esc** or **Enter** | **Start** | park (the engine keeps idling). Parked, **Enter** drives again and **Esc** is VOW's again (deselect) |
| **⇧Enter** | **Start** held 1.5 s | the key off: parks and stops the engine (the truck and the excavator take it too) |

The gamepad's buttons work parked as well as driving, like the keys: **B** starts a drill, **Y** switches machine, **Back** goes back to the start, **LB** / **RB**, **L3** and **R3** too. Only the sticks need the controls taken (moving one takes them).

**The mine keeps its keys while it is on screen, parked or driving,** so a key never means one thing parked and another driving: W A S D, Q E N T R F X C, Space, the arrow keys and ⌫ belong to the machine, and U Z I K J L Y O G P to the mine's views, 360°, guidance, assessment and console. Parked, the drive and steer keys (W A S D, the arrows) only show a hint (*Enter to drive*); the ripper, horn, lights, belt, drills and grade work parked too. VOW keeps **Tab** (the control center, in place of C / Space), **⇧R** (recenter, in place of R), **H**, **B**, **V**, **3**, **9** / **0**, and **Esc** while parked. Taking the panorama back with **B** parks the machine.

**Views.** **U** (gamepad **X**) goes from the cab to the chase view to the sand table and back. The other view keys work whenever the mine is on screen, driving or not (VOW doesn't use them), and each view keeps its settings (saved in the browser's local storage):

| Keys | Gamepad | Cab | Chase | Sand table |
|---|---|---|---|---|
| **Z** / **⇧Z** | **LT** / **RT** | field of view wider / narrower (×1 is life size, default ×1.3, up to ×2.4) | further / closer (7–70 m) | more / less of the mine (1:12 to 1:420) |
| **I** / **K** | d-pad up / down | seat forward / back (the default is 19 cm back from where it was) | higher / lower | table higher / lower |
| **J** / **L** | d-pad left / right | | round the dozer | turn the mine |

- **Cab:** the operator's seat, drawn a little wider than the display's own field of view and set back, so the cab doesn't crowd you. A wider field of view shows more but makes things look further away.
- **Chase:** life size, from behind and above, following the dozer's heading smoothly and rising over benches and walls so it can always see it. Turn your head to look round. With 6DoF, moving your head moves the camera 6 times as far, so you can lean and walk round the dozer; the eyes keep their real spacing.
- **Sand table:** the mine cut out as a 1.24 × 0.84 m model on a wooden board, 1.3 m in front of you and below eye level, with strata down its sides. With 6DoF, walk round it and lean over it. The dozer stays in the middle part of the table: the map scrolls when it gets near an edge. When you open it, it's turned so the ground falls away toward you (the benches rise beyond the dozer like seats in a theatre). Around it there's no sky: on the glasses that's see-through.

- **The machine answers.** The joysticks in the cab move with your input; the blade rises, lowers and tilts on its push arms with the lift cylinders sliding; the tracks roll, with the sprockets turning; the rpm, gear, speed, blade height and tilt and a **BLADE LOAD** bar are on the monitor. The engine note climbs with the throttle and drops under load; the exhaust darkens and puffs harder when you push.
- **The ground answers.** The dozer sits on its tracks: each track is fitted to the ground under all of its length, so it rides steadily over gravel and only pitches and rolls over real bumps, windrows, berms and its own spoil. It follows the haul ramps down and up every bench, and leaves track prints behind it and dust in the air.
- **The blade meets the ground.** The cutting edge is checked against the firm ground under it (loose soil doesn't hold it up). Pushed down at a standstill or when backing up, it rests on the ground and lifts the dozer's nose (up to 12°) instead of digging; driving forward, it bites in. While it cuts, a fine judder comes through the cab; carried clear, it doesn't. The **BLADE** readout on the attitude display shows which it is.
- **Pushing soil.** Lower the blade a little and drive: the edge cuts the ground, the soil heaps up against the moldboard, spills off the ends into windrows, falls back over the top when the pile is too high, and stays where you leave it. Back up and the pile is still there; drive into it again to push it further, or over a bench edge. Loose soil slumps to its angle of repose (about 34°). The amount of soil is kept exactly. A full blade slows the dozer; an overload stalls it with the tracks slipping. How much it can push depends on the gear, as on a real dozer (a lower gear gives more pull): the push slows from 18 / 15 / 12 m³ on the blade in 1st / 2nd / 3rd and stalls at 24 / 21 / 18 m³. The monitor's **BLADE LOAD** shows the load against the stall in this gear and turns red where it starts to slow. Cut too deep and the heap grows faster than it spills; against a face of firm ground higher than the blade it stops outright (**BLADE STALL**). Either way, raise the blade a little, back up a metre, or shift down to 1st. Small rocks in front of the blade get pushed and roll; marker stakes get knocked flat.
- **What stops you.** Big boulders, the trucks, the excavator, the pickup, the light towers, the drill and the power poles: you bump into them and stop. Too steep a slope (more than about 32° nose up or down, 30° sideways) and the dozer won't climb it. At the edge of a bench it stops with the tracks at the brink, as an operator would, and from there only lets you back away (the blade can still reach over the edge). The boundary is a little beyond the pit's rim.
- **The trucks give way, then go round.** A truck with something standing in its lane (the dozer, the parked articulated truck) stops short. If it is still there after a couple of seconds, the truck plans a way past (`traffic.ts`): it looks for the smallest swing to either side, up to 11 m, that clears the obstacle and its neighbours with some room, stays on drivable ground (no berm or bench face) and doesn't meet an oncoming truck; if the obstacle only just pokes into the lane it creeps past without swinging out. It eases out over about 16 m, passes at a crawl and eases back into its lane. Trucks behind it follow it through, and an oncoming truck in the other lane waits for it. If there is no way past (the lane blocked from wall to wall) it waits; if it gets stuck halfway it gives up and waits too. The excavator holds its swing while the dozer works within 16 m of it.

**360° view and see-through.** Like the surround-view system on a modern dozer, four wide cameras (120°) sit on the machine: over the grille looking past the blade, on the ripper frame looking back, and on the cab roof's edges looking down each side. A display on the right of the dash shows them:

- **Left: the view from above.** The four pictures are projected onto the ground (at its real heights) and stitched into one picture round the machine, forward up, with each camera covering its own sector and the seams blended at the machine's corners. A red line marks 1 m round the machine and a dashed amber line 3 m. Anything standing up (a rock, a truck, a stake) is smeared outward, as on the real thing.
- **Top right: one camera's own picture**, through its fisheye lens: the front camera, or the rear one while you reverse (shown mirrored, like a mirror). **⇧Y** steps through auto → front → right → rear → left.
- **Bottom right:** the training drill's numbers when one is on (below), otherwise a legend.
- **Seeing through the machine (Y, gamepad A).** No camera can see the ground under the machine, so the system remembers what the cameras saw: the stitched ground is kept in a map that stays put in the mine (40 × 40 m round the dozer). As you drive over ground the front camera saw a moment ago, that picture is what shows under the tracks. Press **Y** and the machine turns to glass (its edges drawn in amber, fainter close to you so the cab doesn't get in the way) and the remembered ground is drawn under it, with a faint metre grid and a cyan edge to show it's the cameras' picture, not the ground itself. The screens in the cab stay solid. Ground no camera has seen yet (right after a jump, under where the machine started) is shown dark with stripes. On the display, the machine becomes an outline over that ground. It works in every view: from the cab, look down between your feet; from the chase view, see the tracks' footprint. The cameras film only the mine, never the machine itself, so the blade doesn't hide the ground in front of it either.
- **How it's made** (`scene/mine/surround.ts`): each camera renders the mine (without the machine) from its mount into a small 384 × 288 HDR picture, one camera a frame in turn (15 Hz each at 60 fps). A shader then projects every texel of the ground map into the cameras that saw it, using the ground's real heights, and writes the result into the map, keeping the old picture where no camera sees (under the machine, and beyond 13 m). The map moves with the dozer in whole texels (7.8 cm), so it doesn't blur. The display, the see-through ground and the training's marks are on their own render layer, which the cameras don't see.

**Training yard.** Two yards are laid out on the dozer's bench, one either side of the start (about 60 m off along the bench, between the safety berm and the bench road), for practice. Start a drill from the training menu (**T**, twice for the next one): the dozer goes to its start, blade carried. **⇧T** lays the drill out again from scratch; **Free driving** in the menu turns the training off (the soil stays as you left it).

1. **Stockpile:** an irregular, lumpy heap, skewed and turned, a load dumped on one end, a hollow on top and a tongue spilling down one side. Shape it into a neat trapezoid: a flat top 9 × 4 m at 1.2 m, straight 1:2 side slopes, and a clean floor round it (±15 cm).
2. **Pad:** three dumped loads and three hollows on a 14 × 10 m pad. Spread the loads, fill the hollows and leave it level (±8 cm); push the spare soil off the end.
3. **Trench:** a 1 m deep trench with its spoil heaped alongside. Push the spoil back in and leave the ground level (±10 cm).
4. **Ground types:** six lanes of different ground (see *Ground that behaves like what it is* below).
5. **Berm:** seven loads tipped in a row on the yard. Push them into a safety berm along the line on the crest side: at least 0.93 m high all along (half the 1.86 m wheel of the biggest machine that drives past it, the articulated truck: the common rule for berms), built to 1.1 m with a 0.6 m top and sides at the loose soil's 1:1.5, and the yard behind it cleared (±15 cm). The display shows the berm's **LOW** point against what it needs; the drill isn't done until no stretch of it is lower, however much is on grade.
6. **Slot dozing:** a bank 0.6 m high and 16 m long. Cut a slot through it the blade's width plus half a metre (5.4 m), down to the floor (±10 cm), pushing the soil out of its far end; leave the walls either side standing. The walls hold the load on the blade, so each push carries more than on open ground. The display shows how much of the **WALLS** is still standing (keep 90 %).
7. **Ramp:** a platform 1.5 m high with its fill tipped short and steep off its edge and in heaps at the foot. Cut and fill the ramp up to it at a 10 % grade (1:10), 7 m wide (±10 cm). The display shows the **GRADE** end to end and its steepest 3 m; done at 10 % ±1.5, nowhere steeper than 13 %.

Each drill has its design marked as it would be on site: orange string lines (the stockpile's top, toe and edges) and pink stakes with a band at the design height. Over the ground there's a **cut / fill map**, like a grade-control system's: green is on grade, red is too high (cut), blue is too low (fill), stronger the further off. The 360° display shows the drill, how much is on grade and the best so far, the cut and fill still to do (m³), the time, and the blade's two ends against the design (▼ +0.12: 12 cm above it, cut; ▲ −0.05: below it, fill; ● on grade). At 90 % on grade it says so, with the time (for the berm, the slot and the ramp, once their own check is met too). With seven drills the training menu holds more rows than it shows: it scrolls with the choice and says where you are (▲ 6 / 12 ▼). [docs/drills/](docs/drills/berm-slot-ramp.jpg) shows the berm, slot and ramp drills as laid out. The drills are in `scene/mine/training.ts`: each is a design surface, a seed (the soil laid out at the start) and a scoring box, so new ones are easy to add.

**Ground that behaves like what it is.** The pit isn't one kind of dirt. Each spot of ground knows what it is made of in place and what lies loose on top (`scene/mine/soil.ts`), and the blade, the tracks and the loose soil act on that:

| Ground | Where | What it does |
|---|---|---|
| **Earth** | most of the bench | the reference: cuts and pushes easily |
| **Sand** | patches | cuts easily, runs off the blade ends (stands at 30°), the tracks sink and slip |
| **Wet clay** | the pit floor, patches | heavy and sticky: the blade bites less, the tracks slip and it stands steep (41°); push smaller loads in 1st |
| **Shot rock** | the blasted face | heavy, good grip, the blade judders |
| **Road base** | the haul roads | compacted: the edge skates on it; rip it or cut thin |
| **Rock** | bench faces | the blade can't cut it at all until it's ripped |

What the dozer can push is its grip on the ground under it against the weight of what's on the blade, so the same blade full of clay on clay stalls sooner than earth on earth. The cab display's **ON / CUT** line names the ground under the tracks and under the edge, and the task card says what to expect.

**The ripper (R, gamepad R3).** The ripper behind the dozer goes down into the ground and, driven forward slowly, breaks rock and road base up into ripped rock, which the blade can then take. It slows the dozer (more the harder the ground); backing up with it in the ground is barely possible and is marked down in an assessed run. Rip in passes about 1.5 m apart, then doze.

The fourth drill, **Ground types**, has six lanes side by side (sand, earth, wet clay, shot rock, road base, rock), each with a low bank to cut level and a windrow to push off the far end: you feel the push limit change from lane to lane, and in the rock lane you have to rip first.

- **Sound.** Everything is synthesised as it plays (`synth.ts`, on the audio thread), and kept quiet. The diesel is built from its six cylinders' firings, so idle has a slightly uneven throb. Add the turbo spooling up under load, the hydraulic pump whining as the blade moves and squealing over relief when you hold the blade against a stop, the drive whine, each track's shoes clanking at the rate they pass (left and right apart), the blade scraping and crackling through soil, a knock when you hit something, and a faint backup alarm from the back. Further off are the nearest haul truck, the excavator, the wind and, in the cab, the fan. Sounds are placed where they come from and turn with your head. In the cab they're muffled by its walls; in the chase view and on the sand table they're open and fade with distance (on the table the mine is heard as from far above). **N** (**⇧N** in the truck) turns it off. It starts on the first key press or click (browsers hold audio back until then) and stops while the mine isn't showing.
- **Everything is generated in code** (terrain, models, textures, sky, sound): no downloads and no licences. The mine is built the first time you open it (a few seconds; a toast says so) and kept until the app quits. Its code is in `renderer/src/scene/mine/` and loads only when you open it.
- **How it's drawn.** The mine is a separate pass with its own clip planes (0.1 m to 12 km), ACES tone mapping, sun shadows and haze. Then the depth buffer is cleared and the workspace is drawn on top, so a cab pillar never hides a screen. Sun shadows are rendered once per frame, not once per eye. The view rig (`view.ts`) is a matrix in front of the head's: the cab, the chase camera, or the room-to-mine transform of the sand table (with a scale in it). On the table, four clip planes cut the mine to the table's edges, and the table's sides and board are drawn after, unclipped. Cinema dims the mine like the panorama, and see-through replaces it. The grid and the floating scenery are hidden while you're in the cab; their own settings are kept.
- **How the ground works.** Within 48 m of the dozer the ground is a fine 0.5 m mesh (`ground.ts`) that the blade reshapes; it follows the dozer, and what you've pushed is copied into the coarse pit mesh as it moves on. The soil step runs at a steady 30 Hz, so it behaves the same at any frame rate. The driving (`vehicle.ts`) runs in steps of at most 1/60 s.
- **Tuning:** sun angle and exposure are `SUN_ELEVATION`, `SUN_AZIMUTH` and `EXPOSURE` in `scene/mine/MineScene.ts`. The pit layout (bench widths, ramps, the loading pad) is in `terrain.ts` and the dozer's proportions are in `dozer.ts`. Speeds, turning, slope limits and blade capacity are at the top of `vehicle.ts`; how soil cuts, spills and slumps is in `ground.ts` (`REPOSE` and the push steps); stick deadzone and key ramps are in `input.ts`. Views (defaults, limits, the table's size and place, chase magnification) are at the top of `view.ts`; sound levels are `sp.master` and the per-source gains and cut-offs in `MineScene.hear()`, and the voices themselves are in `synth.ts`. The 360° cameras (mounts, field of view, picture size, how many render a frame, the memory's size) are at the top of `surround.ts`; the drills, their yards and tolerances in `training.ts`. In dev builds, `__vow.mine.viewFrom({ x, y, z })` moves the viewpoint out of the cab (in the dozer's frame) to look at the models from outside, and `viewFrom(null)` puts you back. `__vow.mine.drive({ throttle, steer, lift, tilt })` drives it from the console (`drive(null)` hands back), `teleport(x, z, yaw)` moves it and `state()` reports it. `setView({ mode: 'table', tableScale: 330 })` sets a view. `drill(i)` starts a drill (`-1` stops), `seeThrough(true)` sees through the machine.

### Articulated truck and the haul drill (Dozer Cab)

The mine has a second machine to drive: a generic 40 t articulated dump truck (**ADT-12**, rated payload 39 t), parked beside the dozer on its bench. **M** (or **Switch to the truck** on the instructor console) climbs across to it, and **M** again back to the dozer. You can only switch at a standstill. The machine you leave is shut down where it stands, and it stays in the mine as an obstacle.

- **The truck:** a front unit with the engine under a sloping hood and the cab, joined by an articulation hitch to a rear unit. The rear unit has the dump body on a tandem bogie with two hoist cylinders. It steers by folding at the hitch (±45°), so the rear wheels follow the front ones round a corner. The body tips to 70°. Up takes about 12 s, down about 8 s. The load slides out past 30°.
- **The cab:** a big windscreen with a low hood ahead, a rear window to watch the body and the loader, the steering wheel, the dash cluster (coolant, transmission and brake oil temperatures, fuel, warning lamps), the F/N/R selector and the hoist lever. You sit in the middle, as in a real 40 t articulated truck (over the front axle, with the trainer's seat folded on your left).
- **Working mirrors:** two on each side, out past the body on arms, a flat one with a convex one under it. Each shows what is really behind: the scene drawn from your eye reflected in the glass, through the glass, flipped left to right, so it moves as your head moves. In the flat ones you see the body and the bogie's tyres down the side and the road behind; in the convex ones (a field about twice as wide) the ground beside the truck. A mirror is drawn only while it is in view, one glass a frame in turn (about 80 draw calls while you look at them, none when you don't). The AI trucks have plain glass. The **payload display** on the right post shows the tonnes in the body and the percentage of the rated 39 t. It also shows the passes and the last pass, a bar with the target band (35–41 t), the selector, speed, body angle and level, and the faults.
- **Driving:** an automatic gearbox, about 54 km/h flat out, 13 km/h in reverse and a crawl with the body up. Loaded it pulls and stops more slowly. Off the accelerator the engine holds it back a little; the retarder (**R**) holds it back much more, and a loaded truck needs it down a ramp (the dash shows **RET**, and **RET ▼** while it is holding the truck back). Slopes over 24° are refused. It rolls over past 26° of side slope, or 14° with the body raised.

| Keyboard | Gamepad | Truck |
|---|---|---|
| **Enter** | **Start** | take the controls (cranks the engine the first time) · again: park (N, park brake) |
| **⇧Enter** | **Start** held 1.5 s | the key off: parks and stops the engine |
| **E** / **Q** | **RB** / **LB** | selector F → N → R (changes direction only at a standstill; R sounds the reversing alarm) |
| **N** | | selector straight to N (neutral): what the loader waits for |
| **⇧N** | | sound on / off |
| **W** / **S** | left stick up / down | accelerator / service brake (both held: both pedals at once, riding the brake, which an assessed run marks) |
| **R** | **R3** | retarder on / off |
| **A** / **D** | left stick left / right | steer (the hitch folds) |
| **↑** / **↓** | right stick | raise / lower the body (hold) |
| **Space** | **L3** | horn: one blast before starting the engine, two before moving forward, three before reversing (to the loader: "overloaded, come back") |
| **T** / **⇧T** | **B** | the training menu (it opens on the haul drill: **T** again starts it) / start the haul drill over (all three loads) |
| **⌫** | **Back** | back to the start, empty, body down. During the haul drill: back to the drill's start to do **this load again** (the loads already dumped keep their scores) |
| **M** | **Y** | back to the dozer (at a standstill) |

The views (**U**, chase, sand table), the AR guidance, assessed runs, replay and the instructor console work in the truck as in the dozer. The 360° cameras and see-through belong to the dozer. The key guide shows the truck's keys and a payload bar.

**The haul drill (T, T in the truck).** This drill is laid out on the pit floor of the built-in pit (`scene/mine/haul.ts`). A **wheel loader** (generic 30 t class, about a 5.5 m³ rock bucket, `loader.ts`) works a muck pile of shot rock. It runs the V-pattern loading cycle by itself: it digs, backs out turning, drives in to the truck's side raising the arms, tips the bucket over the body, and backs away. It has the class's high-lift arms (the arm pivot at 2.4 m, 3.2 m arms, the hinge pin 4.8 m up at full lift): it lifts the bucket clear of the rim *before* it closes in (stopping 3 m short until the arms are up), dumps from above the body and keeps the bucket up and curled back until it has backed off, so nothing passes through the body's sides (the haul test checks every vertex of the bucket against the side walls on every frame of every pass).

The loader shares its time with a second truck, **truck 21**, an AI articulated truck of the same model (`aitruck.ts`, steered by pure pursuit along its own path, forward or in reverse). When the drill starts, truck 21 is under the loader taking its last pass. It pulls out, backs up to its own stockpile on the west wall, tips, lowers its body and parks. After your second load it is sent back for another load.

You haul three loads, each to a different kind of dump:

1. **To the loader.** Follow the cyan chevrons on the ground (their tips point the way to go). The limit is 30 km/h, and 10 km/h in the loading area (25 m round the loader) and at the dumps (the dash shows the limit under the speed).
2. **Queue.** While the loader is busy with truck 21 (or truck 21 is pulling in or out), the chevrons end at a red **QUEUE** bar 30 m short of the loader: stop there and wait. The loader calls you in with **one blast**; the bar turns green (**CALLED IN**) and the chevrons go on to the spot. Pulling past the bar while you are held is **queue-jumping**. If you are already at the loader, or close to it, when truck 21 comes back, truck 21 stops and **gives way**, and goes in once you have left.
3. **Spot.** Stop with the front wheels on the green bar beside the loader. You have 2.5 m along and 1.5 m across, the truck must be straight, and the selector in **N** (**N**, or **Q** from F). The loader only comes in to a truck that is spotted, still and in neutral. (If you press the accelerator with the selector in N and nothing happens, the card says so: **E** for forward, **Q** for reverse.)
4. **Load.** The loader puts in four passes. Keep still: moving while it is at the truck is a major event. Watch the payload climb on the display. When it is done, it toots twice.
5. **Check the payload.** Look at the payload display. The check is ticked once you have looked at it for most of a second. On the second load the loader overfills the truck (43–44 t). The display and the card say **OVERLOADED**: sound the horn (**Space**) and the loader comes back and skims the extra off with its bucket, back into the band.
6. **Dump.** Follow the amber chevrons to this load's dump:
   - **Load 1, the dump bay.** Drive into the bay forward. Stop with the front wheels on its green bar, brake on. Raise the body (hold **↑**): the rock slides out behind the tail into the marked box and builds a real heap in the ground.
   - **Load 2, the paddock (dumping on the flat).** Pull past the paddock on the east of the floor to the setup point, stop, select **R** and back straight into the next marked slot, beside the heap already there. Stop with the rear wheels on the bar, square to the row (within 12°), and tip. The load lands just behind the tail, against the row.
   - **Load 3, the edge dump (with a safety berm).** On the south of the floor a 6 m face drops to a lower bench, with a 1 m berm along its crest (mid-axle height for this truck). Pull up to the setup point, select **R** and back round the arc, square to the edge, slowly (**under 6 km/h** in the last 15 m), until the rear tyres stop **short of the berm**. Don't touch it: the berm is there to warn you, not to stop the truck. The card counts down the gap to the berm. Tip: the rock goes over the crest and down the face.

   Then lower the body fully (**↓**) before you move off. The AR crest warning is quiet at the edge dump (you are meant to be there); the berm card takes over.

Starting the drill (**T** or **⇧T**) takes away the heaps tipped last time (the paddock's first heap stays as the row to dump against), so every load lands on bare, level floor.

Each load is scored on five things: the spot (25 %), the payload in the band (25 %), the check (10 %), the dump (25 %) and the truck kept level while tipping (15 %). The dump counts where the load landed against the box (the bay and the paddock) or the gap left to the berm (the edge: full marks up to 1.6 m short, half if the tyres touched the berm, none if they climbed it, and less when not square). The task card shows the step, the payload against the band and the last load's result. At the end it shows the loads, the tonnes hauled and the average score. In an assessed run the drill's events are charged as well:

- moving while being loaded (major);
- driving off before the loader signalled (moderate);
- pulling past the queue bar before being called in (moderate);
- leaving without checking the payload (minor);
- hauling an overload (major) or a short load (minor);
- tipping outside the bay, or driving off part-dumped (moderate);
- reversing faster than 6 km/h in the last 15 m to a dump (minor);
- touching the berm (minor), or climbing it or backing to the brink (critical);
- driving with the body raised (major);
- raising it on a side slope over 6° (major);
- going over the zone's speed limit (moderate): 10 km/h round the loader and the dump, 30 km/h on the roads, 20 km/h loaded down a ramp.

The queue, the berm and the reversing rules are one group on the instructor console (**Haul: the queue, the berm, reversing to the dump**). The horn signals (three blasts before reversing) and looking back while reversing are checked as everywhere else.

The run's summary adds the loads, tonnes, haul score and average cycle time. On an imported site the truck and the drill are not available, because they belong to the built-in pit.

The truck's proportions, speeds, hoist rates and limits are at the top of `hauler.ts` (the model, cab and payload display are in `adt.ts`). The loader's reach, arm and bucket angles and cycle speeds are at the top of `loader.ts`. The drill's layout (the queue bar, the bay, the paddock, the edge and its berm, truck 21's stockpile), payload band and tolerances are at the top of `haul.ts`; truck 21's driving is in `aitruck.ts`. In dev builds, `__vow.mine.switchMachine('truck')` changes machine, and `drive`, `teleport` and `state` act on the machine you are in. `__vow.mine.truck` and `__vow.mine.haul` are the truck and the drill.

### The 30 t excavator (Dozer Cab)

The third machine to drive is a generic 30 t class hydraulic excavator (**EX-30**, `scene/mine/excavator30.ts` for the model, `scene/mine/digger.ts` for how it moves). It stands on the pit floor ahead and to the left of the dozer, 10 m clear of anything and 20 m off the haul road. Climb in with **⇧M**, or with the training menu's **Excavator · free digging** row (that is how a gamepad gets there). **M** takes you back to the dozer. As with the truck, you switch only at a standstill, the machine you leave is shut down where it stands, and each machine is an obstacle to the others (the AI trucks keep clear of it too).

- **In the cab:** the cab is on the front left of the upper and swings with it, so the view goes round as you swing. The seated eye is 2.69 m up, with the boom on your right, a joystick either side of the seat and two travel levers ahead. The levers in the cab move as you work them. The task card in the glass shows whether you are digging or travelling and each joint's angle.
- **The joints:** the upper swings at about the class's 10 rpm. The boom, stick and bucket each run over their travel in about 3.2, 3.6 and 2.6 s at full stick, when the pumps give each all the oil it asks for (see *Hydraulics* below). They come up to speed and stop with a little hydraulic lag, and stop dead at the ends of their travel.
- **Hydraulics** (`scene/mine/hydraulics.ts`, block E1): what stands between the levers and the joints, as on the class's machines. Two main pumps of about 254 L/min each, driven by the engine, so their oil goes up and down with its speed. One feeds the boom, the bucket and the right track; the other the stick, the swing and the left track. The boom raising and the stick also take the other pump's spare oil (merging), so either alone runs at full speed and together they share both pumps and each goes slower. The swing is served first on its pump, and travelling each track has a pump of its own so the machine runs straight while the arm gets what is left. The pumps are held to the engine's power: the harder the dig (the higher the pressure), the less oil, so a hard cut slows everything and pulls the engine down a little. A function held against something (a cylinder at the end of its travel, the teeth on rock) sends its oil over the 343 bar relief, the engine works hard and the card says so (*Over relief (343 bar): boom held against something*); while another lever moves, the oil goes the easy way, to the one that moves. **Work mode** (**⇧E**): P (power, 2000 rpm), S (standard, 1850 rpm, 90 % of the power) and E (economy, 1650 rpm, 78 %), so the boom raising, which takes both pumps, is about 20 % slower in E than in P. **Auto-idle** (**⇧Q** turns it off and on): 4 s with every lever in neutral and the engine drops to 1050 rpm; a lever brings it back in about a second. **The safety lock lever** (**Q**, **LB** on a pad) is up when you climb in: nothing moves, whatever the levers do, and the card and a toast say so. Lower it to work; raise it before you leave the seat (parking with it down, the toast reminds you). The starter turns only with it up (the start interlock). **Travel speed** (**E**, **RB**): low (3.2 km/h, the most pull, the default) or high (5.5 km/h), which shifts itself down to low while the tracks work hard (a climb, a turn on the spot). The hydraulic oil warms with the work (an hour of hard digging takes it from 25 °C to about 70 °C) and below 20 °C it is thick and everything is slower (60 % at -10 °C). On a pad the sticks act as pilot joysticks: a small dead band, then progressive, so half a stick is about a third of full speed; the keys are eased in as a lever pushed over a moment. The card shows the mode, the engine speed (and auto-idle), the pumps' flow and pressure, the oil's temperature and, travelling, the speed range.
- **Grade guidance** (`scene/mine/grade.ts`, block E7): 2D machine guidance, as machines of the class are fitted with it. The angle sensors on the boom, the stick and the bucket's link (each reads its angle to the level, as an inclinometer does) tell it where the teeth are against the machine, not in the world (it reads their noise too: a centimetre or so). Rest the teeth on the ground and press **X**: that is the benchmark, with a hub driven there (blue top) and a lath marked *BM*. The target is a depth below it: **[** / **]** 0.1 m shallower or deeper. **'** picks its kind: **FLAT** (a level floor), **SLOPE** (a plane rising or falling away from the machine: **⇧[** / **⇧]** 0.5 % at a time) or **TRENCH** (a bucket-wide bottom at that depth and fall, its sides at 1 across to 2 down; the system sees only the bottom, so you line the trench up by eye on its stakes and offset line). The monitor's **GRADE** page draws the bucket from the side over the target line and its ±3 cm band, with how far the teeth are above it (*CUT 0.24*: still to dig) or below it (*OVER 0.06*: dug too deep), *ON GRADE* between, the depth, the slope and the reach. A light bar on the cab's front right post shows the same without looking down: three amber lamps above (more than 0.3 m, 0.1–0.3, 0.03–0.1), a green one on grade, three red ones below. A tone says it too: from 0.5 m above, beeps that get faster as the teeth come down to it, a steady tone on grade and fast beeps below (**⇧'** turns it off). The task card has a line for it. Track or turn the machine and the readings no longer hold (its own height has changed): the monitor says *MOVED*, the light bar and tone go dark, until the teeth touch the hub again and **X** carries the benchmark over (miss its top and every reading is out by that much: the toast says so). On the ground the stakes are marked as a surveyor marks them: a pad's four offset stakes 1 m off its corners with their cut to the target (*C 1.02* · *O/S 1.0*) and an offset line painted round it, 1 m outside the work; a trench's stakes every 4 m along its left side, past its top edge, marked with the cut to its bottom and the offset to its centre line (*C 1.02* · *O/S 2.2 CL*), the offset line painted along them. The lines are laid on the ground as it changes. **⇧X** clears the target and pulls the stakes.
- **The ground's answer** (`scene/mine/ground.ts`, block E6): soil is in one of three states, each with its own volume: **in place** (bank), **loose** (cut or tipped: it swells, earth by 1.2, clay 1.3, sand 1.1, rock 1.5) and **compacted** (loose soil tracked over: it shrinks, earth to 0.9 of what it was in place, sand 0.95, rock 1.3). The bucket takes loose soil as it is and swells what it cuts; compacted soil swells from its compacted volume. Soil tipped out heaps under the mouth and runs down to its angle of repose (along the grid's diagonals as well, so heaps come out round): a cone. A face cut into the ground steeper than its loose angle of repose gives way: the soil off it breaks up loose and runs down. Steeper than the material stands for a while (a cut straight down, or undercut at its foot: earth 65°, wet clay 80°, sand barely above its angle of repose) it falls in within seconds; between that and the angle of repose it ravels down over half a minute or so, so a pit's sides come back to about 1:1.5. A cohesive soil also has a **critical height** (block E10): a cut no taller than it stands near vertical through the work, held by its cohesion (about 2c/γ, less the tension cracks a cut opens at its top): earth 1.8 m, wet clay 2.5 m, road base 1.5 m; sand and broken rock have none. Taller, or with spoil heaped within a metre of its edge (the heap counts towards the height), it falls in as above. So a trench 1.5 m deep in earth keeps its walls, one 2.5 m deep doesn't, and spoil tipped by its edge brings the wall in. Only faces cut by the work give way, not the pit's own benches, and rock not at all. A toast says when a cut face is falling in (cut the sides back, or bench them; don't undercut). The excavator's tracks press loose soil under them into compacted soil (a pass presses most of it). However it is moved, the soil in place, in the bucket, in a heap and pressed down by the tracks comes to the same volume as it was in place: the test checks it to the litre. The state the tests read has what has fallen in and what the tracks pressed down.
- **The load in the bucket** (`scene/mine/bucketload.ts`, block E5): the bucket is rated as ISO 7451 rates a hoe bucket: struck, level with the plane through its cutting edge and the back of its opening (1.07 m³, worked out from the bucket's own section), and heaped, with a 1:1 heap on that opening (a hip roof, L²W/4 − L³/12 on its 1.49 × 1.4 m: 0.50 m³), 1.57 m³ in all. Each soil fills it its own way (its fill factor, of heaped): earth 105 %, wet clay 100 %, sand 95 %, compacted ground 90 %, shot rock 85 %, ripped and blasted rock 70–75 %; it weighs what that soil weighs loose. The load is drawn as its shape: level in the bucket up to the struck volume, then a heap on it, a little rough; rock comes as lumps, their sizes spread round a typical size (up to 0.65 m for shot rock, 0.8 m blasted). What stays in answers to the apparent gravity on the load (gravity with the load's own acceleration: the swing picking up and stopping, the pull outwards as it swings, the arm's stops): the heap holds up to its material's angle (dry sand barely, wet clay well), and past that it runs off over the low edge (the lip when the bucket isn't curled in, the back, or a side); what runs off falls in clods on the ground where it goes over (and counts as spilled in the loading drill). The card says *Spilling over the lip: curl the bucket in* (or *ease the swing on and off*, *tuck in, swing slower*) and a toast says how much. Curled right in with the stick in, a heaped bucket of earth swings round and keeps its load; held out and not curled in, heaped sand runs off. Wet clay sticks: tipped out, some of it (up to about a third of the struck volume) stays in; the card and a toast say to knock it out on the open stop or shake it (the lever flicked each way). The bucket now turns through about 190° (curled right in, its opening comes level with the boom up and the stick in), and curling up out of the ground (the breakout) still curls a full bucket in. The swing now picks up and slows on its motor's torque (98 kN·m) against the upper's inertia, worked out from the arm's pose and the load: about 0.8 rad/s² tucked in and empty, 0.2–0.35 with the arm out and the bucket full (a quarter turn in about 3.5–5 s, as the class's).
- **Cab monitor** (`scene/mine/exmonitor.ts`, block E4): the screen in the cab's right front corner, as the class's machines have, with pages you step through with **Y** (**A** on a pad; **⇧Y** back): **HOME** shows the rear and right cameras over the left of the screen (as such monitors do by default) and beside them the engine's speed, the work mode, the travel speed, auto-idle, the lock lever, the fuel, coolant and hydraulic oil gauges and what the engine burns now (L/h); **LOAD** is the payload scale (the bucket, the truck's total against its target with a bar, the passes and any unweighed, what is still to go, the last pass, whether it is zeroed); **CAMERA** the two cameras large; **DATA** each cylinder's head and rod pressure against the relief, the pumps', each link's angle, the swing, the upper's pitch and roll, the teeth's height and where the load is on the load chart (against the rated load, the balance's margin). The header names the pages and shows the hour meter. Along the bottom, on every page, the warning lamps: red *TIPPING*, *COOLANT* (over 102 °C), *OVERLOAD* (over the chart), *HYD FAULT*, *NO FUEL*; amber *FUEL LOW* (under 10 %), *HYD OIL* (over 95 °C), *NOT WEIGHED*; and *LOCK* while the lock lever is up. The red ones sound the cab's alarm (near tipping, its fast beep), and each engine lamp is said once in a toast as it lights. The engine now has its gauges' worth of physics: a 490 L tank burnt at about 0.22 kg/kWh (about 2.4 L/h idling, 15–40 L/h working), the coolant warming from cold over a few minutes to about 84 °C (more working hard; a cooling fault from the instructor takes it past 102 °C and the engine holds itself to 1300 rpm), and the hour meter. Run dry, the engine dies and won't start; **⌫** (back to its stand) refuels it. The screen is drawn five times a second, only while you sit in the cab; the cameras are drawn only on the pages that show them.
- **Payload scale** (`scene/mine/payload.ts`, block E3): the on-board weighing a loading excavator carries, done the way the kits do it. Each bucket is weighed on the move, while the boom lifts it steadily out of the dig: the boom cylinders' head and rod pressures (from the statics above, with the transducers' noise of about 2 bar) give their moment about the boom's foot; the scale takes off its own model of the empty arm at that pose (its weights, and its inertia from the angle sensors' acceleration) and divides what is left by the load's lever. The load's own inertia is not in that model, so it weighs only once the lift has settled (0.25 s at a steady speed, out of the ground) and over 0.12 rad of it; the boom jerking (over 0.8 rad/s²) or changing speed by more than a quarter while it weighs throws the weighing out, and a toast and the card say *Weighing void: the boom jerked* (lift steadily to weigh). Lifted steadily, at full lever, half lever or swinging as it lifts, a bucket weighs within a few per cent (2–3 %). It was calibrated with a lighter general-purpose bucket than the rock bucket fitted, so until it is zeroed it reads 0.1–0.15 t heavy a bucket: **,** zeroes it on the empty bucket's last weighing (lift it empty first; with a load in the bucket it says to empty it). A weighed bucket tipped into the truck's body is added to the truck's total; tipped anywhere else it is not; one that goes in unweighed is counted as such and the toast says the total is short. The card shows the bucket weighed (or *weighing…* with the live reading), the truck's total against its target (the truck's rated 39 t; the loading drill's 20 t), the passes, what is still to go or how much over, and for the last pass how much it should carry (*Last pass: 1.5 t (69 % of a bucket)*); at the target a toast says so. **.** clears the total for the next truck (the zero stays). In the loading drill (ten real dig-and-load cycles) it tracks the truck's own payload to within a per cent once its zero is taken off.
- **Statics and sensors** (`scene/mine/statics.ts`, block E2): what each cylinder has to push or pull to hold the arm where it is, worked out every step from the boom's, the stick's, the bucket's and the load's weights (the class's: 30.9 t in all, 5.6 t of counterweight, a 2.3 t boom) and the teeth's push from the ground, in the world, so slopes and the swing count. Each cylinder's force gives its pressure on the head side (pushing) or the rod side (pulling) for its bore (the class's: two 140 mm boom cylinders, a 170 mm stick cylinder, a 140 mm bucket cylinder), and that is what the pumps work against when its lever moves it: raising the boom with 3 t in the bucket is about 190 bar against 100 empty; lowering it (the weight running ahead) only the valve's back pressure. Cutting, the teeth's resistance pushes back against the way they move; pressed on the ground at the relief, the ground pushes back as hard as the held cylinder can. With the class's cylinders and the relief, the digging forces come out within the class's (ISO 6015: about 210 kN at the bucket's teeth, 140 kN from the stick). The bucket now works through its linkage, as a backhoe's does: the cylinder pushes the joint of two side links and a connecting link to the bucket, turning it through about 190° (170° before block E5) on a stroke of about 1.6 times its length without passing over centre; the stick cylinder's pin moved up the stick's tail so its lever never passes over centre either, and the boom cylinders' foot pins moved down the upper's front. **The balance:** the machine's centre of gravity, the load's and the ground's push on the teeth with it, dropped onto the tracks' footprint; how far it is from the nearest edge. **The load chart** (ISO 10567): where the bucket is, the rated load is the less of 75 % of what would tip the machine and 87 % of what the boom and stick cylinders can hold at the relief (over the side at ground level about 9.9 t at 5 m, 7.2 t at 6 m, 3.6 t at 9 m; over the front 10.8 t at 6 m, there limited by the hydraulics). Carrying more than the chart allows where the bucket is, the card shows *Load chart … OVER*, a toast says so and the cab's beeper sounds; at about 90 % of the tipping load (the balance within 0.12 m of an edge) it says *NEAR TIPPING* with the fast beep. Pressing the boom down on the ground lightens the front of the tracks (the balance moves back); pushed past that, the machine would lift itself onto the edge of its tracks, and the push is held at that. **Sensors:** an inclinometer on the boom, on the stick and on the bucket's linkage (each link's angle to the horizon, as a machine-control or weighing kit reads them), the swing encoder, and a two-axis inclinometer on the upper (pitch along the arm, roll across it), each with a sensor's small noise (about 0.02°), and the teeth's height over the ground the tracks stand on. The in-cab display (block E4) will show them; the state the tests read has them all.
- **Digging:** the bucket cuts what it is dragged through. Put the teeth in with the boom, then pull the stick in and curl the bucket: led by its teeth and mouth, the slice it sweeps goes into it, as fast as the arm can cut (about 0.85 m³ a second in ordinary earth, less in clay and road base). If there is more in the way than that, the arm slows to a crawl and the valves go over relief. Pressed straight down with the boom it only bites in (about 0.3 m³), and dragged back on its heel the ground just stops it. Solid rock it can't cut (rip it with the dozer first), and a boulder stops the teeth. The ground goes down by what went in, and the soil swells as it breaks up (1.3 m³ of earth in the bank fills the 1.57 m³ bucket). The load shows in the bucket in the soil's colour, and the card gives how full it is, its weight and what it is. Full, it takes no more: the card says to curl, lift and swing.
- **Carrying and dumping:** the load stays in while the bucket's mouth faces up, or while it is still in the ground. Tip the bucket out (or swing round with it hanging open) and it pours, faster the further it is tipped. Over the ground it lands in a heap and slides down to the soil's angle of repose. Over the articulated truck's body it goes into the truck: its payload goes up by the load's weight and the heap shows in its body, so you can load the truck from the excavator. A curled bucket lifted with the stick far out faces back toward the cab and spills, as a real one would; keep the stick in while you swing.
- **The bucket:** a backhoe's, opening towards the cab. Curling it (**←**) tips the teeth towards you and the mouth up; dumping it (**→**) tips the mouth out and down.
- **Travelling:** **R** gives the left stick (or W / S / A / D) to the tracks, at up to the class's 3.2 km/h in low range and 5.5 km/h in high (**E**). Turning is by the tracks against each other, so it can turn on the spot. The tracks drive along the undercarriage, not the cab: with the upper swung round past 90°, pushing forward takes the machine towards your back, as on the real machine, and the card warns you. It will not climb more than 30° or stand across more than 22°.
- **Sound:** the engine behind you, rising with the levers and pulling down as the bucket cuts; the pumps and valves while a joint moves; relief when one is held against its stop or the arm is crawling through the ground; the teeth scraping through the soil, and the load sliding out as you dump; the tracks when travelling; the travel alarm reversing.

| Keyboard | Gamepad | Excavator (ISO controls) |
|---|---|---|
| **Enter** | **Start** | take the controls (cranks the engine the first time, with the lock lever up) · again: park |
| **⇧Enter** | **Start** held 1.5 s | the key off: parks and stops the engine (it warns if the lock lever is down or the bucket up) |
| **⇧G** | | replay the last shift or drill (its stages and points off on the timeline) |
| **Q** | **LB** | the safety lock lever: up (nothing moves) / down (the levers work) |
| **E** | **RB** | travel speed: low / high |
| **⇧E** | | work mode: P · S · E |
| **⇧Q** | | auto-idle on / off |
| **,** | | payload scale: zero it (the bucket empty) |
| **.** | | payload scale: next truck (the total cleared) |
| **Y** / **⇧Y** | **A** | cab monitor: next page / the one before (HOME · LOAD · CAMERA · DATA · GRADE) |
| **X** / **⇧X** | | grade guidance: the teeth on a benchmark (set one there, or touch the one set again) / clear the target |
| **[** / **]** | | grade guidance: the target 0.1 m shallower / deeper |
| **⇧[** / **⇧]** | | grade guidance: its slope 0.5 % down / up (away from the machine) |
| **'** / **⇧'** | | grade guidance: flat · slope · trench / its tone off and on |
| **Space** | **L3** | the horn; at the work face, one blast calls the next truck into a bay, two send the loaded one off (in the shift, before the loading, it is the warning before moving off) |
| **A** / **D** | left stick left / right | swing left / right (travelling: turn) |
| **W** / **S** | left stick forward / back | stick out / in (travelling: both tracks forward / back) |
| **↑** / **↓** | right stick back / forward | boom up / down |
| **←** / **→** | right stick left / right | curl the bucket in / dump it out |
| **R** | **R3** | travel ↔ dig |
| **⌫** | **Back** | back to its stand |
| **N** / **⇧N** | | sound on / off |
| **M** | **Y** | back to the dozer (at a standstill) |

The views, the horn, the lights, the belt and the AR rings round people and machines work as in the dozer. The 360° cameras are the dozer's. The assessed run, its replay and the trainee's seat time are the dozer's and the truck's until the excavator's drills come (block 11): **G** says so, and you can't climb into the excavator during an assessed run. [docs/realism/excavator30/in-the-pit.jpg](docs/realism/excavator30/in-the-pit.jpg) shows the cab view and the chase view; [digging.jpg](docs/realism/excavator30/digging.jpg) shows a full bucket over the articulated truck, from the seat and from outside.

The cab is built like the class's: a roof window with guard bars over the seat, so a bucket held high over the cab's front stays in view (look up), and the sun blind rolled up at the top of the windscreen. From the seat the left-front and the left side (the door side) are clear, the ground in view from 2 m out; the arm hides part of the right-front, and the engine deck and counterweight hide the ground to the right and behind on the 12 m test circle (that is what the mirrors and cameras are for on the real machine). The cab is lit by the sky through its glass only, like the dozer's and the truck's. [docs/realism/excavator30/visibility.svg](docs/realism/excavator30/visibility.svg) is the blind-spot map from the seat and [roof-window.jpg](docs/realism/excavator30/roof-window.jpg) the raised bucket seen through the roof.

- **Cab monitor:** the small screen at the right front corner of the cab shows two cameras side by side: on the left the one on the counterweight (the ground behind the machine), on the right the one on the right deck's rail (along the right side), mirrored like a mirror as such monitors usually are. Those are the two places the seat can't see. The pictures are drawn live only while the monitor is in view ([monitor.jpg](docs/realism/excavator30/monitor.jpg)).
- **The truck's sides are steel:** lower the bucket onto the articulated truck's side or headboard, or swing it into them, and it stops there (the card says *Bucket on the truck's side: lift it clear, then swing over the body*); lift it and it comes free. Over the middle of the body it tips in as before.

**Loading drill.** The training menu's **Excavator drill · load the truck** row puts you in the excavator at its stand with the bucket empty, and parks the articulated truck, empty, alongside on the cab's side (the usual set-up: the operator can see the truck), the middle of its body 6.3 m out, a quarter turn left of the digging face. Dig ahead, lift clear of the truck's sides, swing left, line the bucket up over the middle of the body and tip, until the payload reaches **20 t** (about ten passes; a part load, so the drill takes a few minutes rather than twice that for the truck's rated 39 t). The card keeps count (*Loading drill: 6.2 of 20 t · pass 3 · last 100% full*, with any knocks and spill). At 20 t the drill ends with a score out of 100 (`scene/mine/loadout.ts`):

- **Full passes (30):** each pass's share of a full bucket that went into the body; full marks from 90 % on average, none at 50 %.
- **Cycle time (25):** the average time from one pass into the body to the next; full marks at 25 s or less, none at 60 s.
- **Clean (25):** 8 off for each knock of the bucket against the truck (holding it against the side counts once), 10 off per cubic metre dropped beside the truck.
- **Even (20):** where the load landed, against the middle of the body: full marks within 0.4 m along it and 0.3 m across it, none from 1.6 m and 1.0 m. A load to one end or one side rides badly and spills on the road.

The score stays on the card for half a minute and the menu row shows the best this session. The trainee book and the assessed run don't include the excavator yet. The drill's truck is the articulated one you can drive; the rigid haul trucks are loaded by the big excavator, not this one.

**The work face** (`scene/mine/face.ts`, block E8). The training menu's **Excavator · the work face** row takes you to a working bench, the 15 m bench below the dozer's, where nothing else runs, and stands the excavator square to the face with the bucket empty:

- **The muckpile:** what the last blast threw down against the face: about 280 m³ of shot rock lying loose (it swells little, weighs about 1.85 t/m³ loose and stands at up to 37°), its front about 33° and rough, its ends tapering, on rock (the bench's floor, blasted under it). Three big rocks lie in it, too big for the bucket: the teeth ride up on them instead of cutting (they settle as the muck under them is dug away). The bucket bites what it is in: in the loose muck over the rock floor it is the shot rock it digs, not the rock under it.
- **Two truck bays,** one each side of the excavator, the middle of a truck's body 6.3 m out from the slew centre, level with it: double-sided loading, as a face is worked, one truck loaded while the next backs in on the other side, so the bucket never waits.
- **The trucks** (three articulated trucks of the class, fleet numbers 31–33) come along the bench from the west and wait at the hold point (a board says *HOLD · wait for the horn*), the next 14 m behind. **One blast** of the horn (**Space**) calls the first in: it pulls past the bays and backs round into the free one, the one on the side the bucket is if both are free, and stops square to the excavator (a truck backing in looks close behind it, slowly, and straightens its hitch as it stops). **Two blasts** (within 1.2 s) send off the truck in a bay with the most in it: it pulls out forward, turns east along the bench and goes round the haul, back empty about 70 s later. Only one truck manoeuvres in the loading area at a time, and a truck stops for the excavator, another truck or the one you drive in its way. (These are the face's usual signals; every site agrees its own before work starts.) The toasts say what each signal did, or why it did nothing (no truck at the hold point yet, both bays full, a truck still moving).
- **Loading:** what the bucket tips over a truck's body goes into it (its heap drawn in the body) and onto the scale; the scale's target is 38 t (the middle of the class's band), and it starts afresh when a truck stops in a bay with the other bay empty, and as each truck is sent off. The card has a line for the face (*Work face: truck 31 west bay 22.0 of 38 t · truck 32 waiting · horn: once call, twice send off*), and *Into truck 31: payload …* after each pass. About fifteen full passes fill a truck (the bucket takes shot rock at 85 % of heaped, about 2.4 t). The trucks' sides are steel as the drill's truck's are.
- **The trench and the spoil:** a stretch of trench is staked out from a benchmark hub west of the bays: 1.5 m deep, level, the width of a bucket, its stakes every 4 m along the face side. Rest the teeth by the hub and press **X**: the grade guidance takes the trench's design (its kind, depth, slope and the way it runs) and the stakes become the guidance's (miss the hub's top and the toast says by how much every reading is out); **⇧X** clears it and the design's stakes come back. The spoil goes on the other side, in the area coned off and signed *SPOIL*. The trench is there to dig in block E10.
- The bench's own safety berm runs behind its crest, outside the trucks' way out. Free driving (or another drill) packs the face up.

**The excavator's shift** (`scene/mine/shift.ts`, block E9). The training menu's **Excavator · a shift, stage by stage** row (or **Start shift** on the instructor's console) runs a shift's work in order, the way it goes on site. Each stage has its goals on the cab's card, ticked as they are met, and a last line saying what to do now. A toast at the end of each stage gives its score and the biggest points off, then names the next stage. The morning: the excavator parked overnight on the bench floor 40 m east of the face, engine off, the safety lock lever up, the bucket on the ground, the hydraulic oil at 17 °C. The face is laid out and its trucks are queued at the hold point, but they don't come yet: until the loading, the horn is a warning.

1. **Pre-start walk-around:** engine off, round the machine on foot (as the menu's walk-around, with one or two faults planted). Scored as the walk-around scores itself; starting the engine before it is done scores nothing.
2. **Start and warm up:** into the seat (**U**), the belt (**C**), the engine started with the lock lever up (**Enter**; the starter's interlock won't turn with it down), then 30 s at idle before the lever comes down (the manuals ask for a few minutes; shortened here). Warm the oil to 20 °C by holding the bucket curled against its stop, a few seconds at a time: oil pushed over the relief valve heats fastest, about 3 °C in two minutes. Below 20 °C the functions are sluggish. Then try each motion slowly, both ways (boom, stick, bucket, swing). Points off: the lever lowered before 30 s of idling (10); full lever on the boom, stick or swing with the oil still cold (2 a second, up to 20); working without the belt (5).
3. **Travel to the work face:** a blast of the horn first (**Space**), then travel (**R**) to the mark at the face. The stand is marked on the ground in AR: the two tracks' outlines and an arrow to the face. Travel with the drive sprockets behind you and the cab over the idlers, so the tracks lead the way they are meant to and the levers work the way they look. Use low range on the pit floor and carry the bucket low, 0.3 to 1 m off the ground: it can be set down at once, and the view and the balance are best. Points off: moving off without the horn (10); and, by their share of the way (the first 3 m of each forgiven), the sprockets leading or the cab backwards (up to 25), high range (up to 15), the bucket carried higher than 1.3 m or dragged (up to 25); 10 for each time the tracks run into something.
4. **Set up at the face:** on the mark (within 1.5 m), the tracks square to the face (within 5°) with the sprockets at the back, away from the rock and the digging. Stand level (under 3°), then stop and hold 3 s. The marker turns green once the machine is on it. Scored on where it stopped: off the mark by more than 0.4 m, out of square by more than 1.5°, off level by more than 1.5°.
5. **Load three trucks** (block E11): zero the scale first (lift the empty bucket steadily, then **,**: until then it reads a little heavy on every bucket, 0.15 t, and a truck loaded to the scale comes out short). One blast calls the truck at the hold point into a bay; load it from the muckpile to 38 t on the scale, within 5 % (36.1 to 39.9 t, as the truck's own scale has it), each bucket lifted steadily so the scale weighs it; two blasts send it off. Three trucks. Never swing the bucket over a truck's cab (its front unit and a little round it: the driver stays in it while it is loaded); don't knock the body's sides; spill little (off the bucket on the way, or tipped beside the body). After the third truck, clean the spill off the bays' floor (rock left there cuts a loaded truck's tyres): bucket it back onto the pile until less than 0.3 m³ is left, and the stage ends. Points off: each truck sent short (8, and half a point a per cent past the 5 %, up to 24) or overloaded (10, and a point a per cent past the 5 %, up to 30); the bucket over a cab (10 each time, up to 20); each bucket tipped in unweighed (2, up to 10); each knock (3, up to 15); spill over 0.3 m³ (5 a m³, up to 15); part buckets, under 80 % full on average (40 × the shortfall, up to 10); a mean cycle (from one bucket into a truck to the next into it, the waits for a truck left out) over 30 s (a point a second, up to 15). The card follows the trucks (*2 of 3 · 37.6, 38.4 t*), the buckets and those unweighed, the knocks and the spill, and the floor; its last line says what to do: zero the scale, call a truck, load it, the last pass (*Last pass: 2.3 t, about 90 % of a bucket*), send it off, clean up.
6. **Dig the trench to grade** (`scene/mine/trench.ts`, block E10): over to the trench staked out west of the face, 1.5 m deep and a bucket wide. Set up on its line 4 m behind its hub, facing out along it, the idlers towards it (the marker shows where; from there the bucket reaches the whole 5 m stretch, 4 to 9 m out). Rest the teeth on the hub and press **X**: the guidance takes the trench's design. Dig the first 5 m of it to grade on the light bar and the tone, lined up on the stakes and the offset line. Tip the spoil in the coned area across the trench from the stakes, at least a metre back from the edge: a heap at the edge loads the wall, and the wall falls in. The stage ends when the bottom is down to grade end to end and the bucket is lifted out. The trench is measured as a grade checker would: ten stations along it, three readings across the bottom at each. A reading is on grade within ±5 cm; above that it is still high (soil left, or loose soil left in it); more than 5 cm below the design is over-dug, cut into the ground in place, and has to be made up with bedding. Each wall's edge is taken half way down along the stretch: the walls in line (within 0.3 m of their own line), the trench no narrower than the bucket (less 0.15 m) and no wider than its design plus 0.5 m. Points off: no design taken from the hub (15); over-dug readings (40 × their share, +5 if the worst is over 15 cm, up to 25); readings left high (30 × their share, up to 15); walls out of line, too wide or too narrow at their share of the stations (up to 15, 10, 10); spoil within a metre of the edge (5 a m³, up to 20); spoil tipped outside its area (4 a m³, up to 15); a wall fallen in (5 a m³, up to 15); over the 12-minute par (2 a minute, up to 15).
7. **Backfill over the pipe:** the crew lays a 500 mm pipe on the bottom. Put the spoil back over it. Place the first of it low over the pipe, with the bucket under 1.5 m above it, until it is covered 0.3 m; don't drop it from height. Fill the trench back to the ground (within 0.1 m at nine stations in ten), not heaped more than 0.5 m: heap it a little, since it settles when it is tracked over. Then drive one track along the trench, its length, to settle the fill (the two tracks straddling it miss it): 15 % of the fill pressed down. Stop and hold 2 s. Points off: each load let go from too high over the bare pipe (5, up to 20); stations left low (up to 10); over the 7-minute par (2 a minute, up to 15).
8. **Trim the batter** (`scene/mine/slope.ts`, block E12): east of the bays, against the foot of the face, a dozer has pushed up a bank of earth and left it proud of its batter (0.4 m fat, a little rough) for the excavator to trim. The batter's design is a slope of one up for two across (50 %), rising away from the machine from a benchmark hub at its toe; its stakes are round the hub. Set up facing the bank on its middle line, on the outline on the ground (within 0.8 m, square within 5°, the sprockets behind), rest the teeth by the hub and press **X**: the grade guidance takes the batter's design. Trim the face to grade on the light bar, drawing the bucket up the slope: it is read on a grid every half metre up the face and across it (120 readings), each on grade within ±10 cm, still high, or cut under (the fill in place cut below the design: loose soil tipped back on a batter slips off, so cutting under is the worst fault). Nine readings in ten no more than 10 cm high and it is trimmed; then take the trimmings away from its toe (under 0.3 m³ left within 2 m of it: a drain runs there) and lift the bucket clear. Points off: trimmed without the design from the hub (15); readings cut under (40 × their share, and 5 more if one is over 25 cm under, up to 25); left high (30 × their share, up to 15); over the 10-minute par (2 a minute, up to 15). The card shows how much is trimmed and how much is left (m³), the readings cut under, and what is at the toe.
9. **Park and shut down:** a blast of the horn, then travel to the parking mark east of the face where the shift began (level ground, clear of the face and the trucks' way; the mark is on the ground). Lower the bucket to the ground (the teeth under 0.25 m over it), raise the safety lock lever (**Q**), then take your hands off the levers and let it idle 30 s to cool (the turbocharger: the manuals ask for a few minutes at low idle after work; shortened here), then turn the key off: **⇧Enter** (on a pad, hold **Start**). The stage ends 2 s after the engine stops, and is scored on how things were when the key was turned: moved off without the horn (5); shut down more than 2 m from the mark (10); the bucket up (10); the lock lever down (10); idled less than 30 s (15 × the share missing). Started again, it is judged at the next turn of the key.

The shift's score is the mean of its stages. When it is done the card shows its report for half a minute: each stage's score, three to a line, the biggest points off, the whole time, and that the full report is on the instructor's console; the menu row shows the score. Three rows of the menu run some of the stages on their own, as drills (the card titled *DRILL*): **Excavator · load three trucks at the face** runs stage 5, the excavator warm and running on its mark at the face, the scale not zeroed; **Excavator · trench to grade, then backfill** runs stages 6 and 7, the excavator 6 m behind the trench's set-up mark, on its line; **Excavator · trim a batter, then shut down** runs stages 8 and 9, the excavator 4 m behind the bank's set-up mark, facing it. A drill that doesn't end with the shutdown leaves the face yours: one blast calls a truck. The instructor's console has a card for the shift: **Start shift** / **End shift**, the stages with their scores (the one on now outlined), that stage's goals ticked off with their figures (the oil's temperature, the motions tried, the metres to the mark), what the trainee should do now, and every point off. Once the shift (or a drill) is done, each stage's time stands beside its score, and **Save report** keeps the report as a page to print and a spreadsheet (a row a stage, a row a point off under it) with the training records (in a browser, it downloads them). **The shift's replay** (the after-action review): the shift (or drill) is taped as it goes, ten times a second: where the excavator is and its tilt, its swing, boom, stick and bucket, what is in the bucket, the engine's speed, where the operator looks. Done, it is kept as a record, as an assessed run is, and saved with the training records (a file the console's **Replay a file…** loads again). In the excavator **⇧G** plays the last one back (from the chase camera), with the replay's keys (Space pause, ← → 5 s, ↑ ↓ marks, R speed, U free camera, ⇧G stop): the timeline marks each stage's start (a line) and each point off where it was taken (a diamond, its size the points; a stage's own figures, such as the batter's readings, at the stage's end), and ↑ ↓ jump between them, the stages too. The console's shift card has **Replay** beside **Save report**, and the review card's timeline, notes and controls work as for a run. While a shift or drill is on, ⇧G says to end it first; stopped, the excavator is back as you left it. A stage passes at 70: the record is a pass when every stage does.

### Operator assistance, safety and training (Dozer Cab)

**Pre-start walk-around (training menu).** The menu's **Pre-start walk-around** row is for the machine you are on (dozer, truck or excavator). It takes you out of the cab (the engine must be off) and onto the ground beside the machine, on foot: life size, the eye 1.7 m over the ground, 1.5 m out from the machine. Its checkpoints are ringed in AR (`scene/mine/sop.ts`, a general engine for procedures of steps with checkpoints on a machine). Each checkpoint is on its part of the machine (the truck's front or rear unit, the excavator's undercarriage, upper or bucket), so it stays there when that part moves. The dozer has ten:

- blade (cutting edge, end bits);
- work lights;
- lift cylinder hoses on the left;
- left track (shoes, rollers, idler);
- the fire extinguisher on the left walkway, by the steps up (the cab's own is checked from the seat);
- fuel tank and its sight gauge;
- ripper;
- right track;
- right engine side (oil level in its sight gauge, coolant);
- tilt cylinder hoses on the right push arm.

On foot, **J** / **L** walk round the machine at a walking pace (round a rounded outline, so the blade's corners are kept clear too), **Z** / **⇧Z** step further out or nearer (0.6–4 m), **I** / **K** stand up or crouch (eye 0.8–1.9 m, to look under the machine), and with the glasses' 6DoF your own head and steps move the eye as they are, not magnified. **U** climbs into the cab.

Look at each ring: it fills while your gaze holds on it. It only counts from that checkpoint's side of the machine, within 4 m, and looked at squarely. Once it is full, report what you saw: **1** OK, **2** fault (the card asks, and nothing else is checked until you answer). The ring then turns green. The next one in the usual round is cyan, the rest amber.

Each run plants one or two faults at random, on the machine where they would show (`scene/mine/sopfaults.ts`):

- oil leaking from a left lift cylinder hose: wet on the fitting, drips, a pool on the fender and one on the ground beside the track;
- shoe bolts backed out on the left track (heads standing proud, bright thread);
- fuel low in the tank's sight gauge;
- engine oil low in its sight gauge on the right hood door;
- the fire extinguisher's gauge needle in the red.

The articulated truck has nine checkpoints:

- headlights and bumper;
- front left tyre (cuts, bulges, wheel nuts);
- hitch and steering cylinders, left;
- left hoist cylinder;
- left bogie tyres;
- the tail of the body and the rear lights;
- right bogie tyres;
- the fire extinguisher on the platform behind the cab;
- front right tyre.

Its planted faults: a broken left headlight (lens dark, cracked, a corner gone), a cut to the cords in the front left tyre's sidewall, the left hoist cylinder leaking at its gland (a pool under it), the extinguisher in the red.

The 30 t excavator has eight checkpoints:

- the bucket (teeth, side cutters, pins), seen from any side within 7 m;
- left track;
- the cab (glass, mirrors, step, handrail);
- counterweight and rear camera;
- engine, right side (oil sight gauge);
- the fire extinguisher by the steps up to the deck, on the side of the tanks right of the boom;
- right track;
- the boom cylinder hoses.

Its planted faults: shoe bolts backed out on the left track, engine oil low, the extinguisher in the red, a boom cylinder hose leaking (oil sprayed on the tank beside it and running down, a pool under it).

The gauges are always there at their right readings when nothing is wrong, so a low one has to be read, not just noticed. A toast keeps count (*✓ Blade: OK · 1 of 10 · next: Work lights*). At the end it gives the time, the faults found and the score (100, less 35 for each fault passed as OK and 10 for each false alarm). The card then lists each fault found, missed or falsely reported. [docs/sop/walkaround.jpg](docs/sop/walkaround.jpg) shows the rings on foot; [docs/sop/leak.jpg](docs/sop/leak.jpg) shows the leaking hose; [docs/sop/truck.jpg](docs/sop/truck.jpg) and [docs/sop/excavator.jpg](docs/sop/excavator.jpg) show the truck's and the excavator's. In an assessed run, a finished walk-around also ticks the pre-start *walk round the machine* check. The key guide lists **1** / **2**. Still to come: the cab's own checks (in the seat) as a procedure, and the instructor choosing the faults.

**AR guidance (O).** What a machine-control system and a spotter would tell the operator, drawn in the mine where it applies, not on a screen to look down at (`scene/mine/guidance.ts`). It is on the overlay layer, so the 360° cameras never see it. **O** turns it off and on.

- **Lightbars** over the blade's two ends: how far each end is above or below the target, with arrows to raise or lower and a green bar on grade. The target is the drill's design, or an imported site's design surface, or a reference grade, or else the ground itself.
- **Reference grade (X, ⇧X while driving).** **X** sets a level grade at the blade's edge where it is now; a **cut / fill halo** then lies on the ground ahead of the blade: red to cut, blue to fill, green on grade. **⇧X** clears it. On a site with a design surface the halo shows the design instead.
- **Path chevrons** on the ground in a drill: to where the most is left to cut, and on from there to where it should go.
- **Crest posts**: red and white virtual delineators along the edge of any drop near the dozer; within 6.5 m the card says **CREST … KEEP BACK**.
- **Rings round people and machines** within 40 m, labelled and coloured by distance (people only while the proximity system is on).
- **A task card** floating ahead of the cab: the job and its steps, the ground under the tracks, the pre-start checklist in an assessed run, the instructor's messages, and alerts in red (struck person, rollover, fault, person close, side slope, crest).

The guidance is hidden on the sand table (it would be the size of a building there).

**People on foot.** Workers in hi-vis walk short scripts relative to where the dozer is when they appear: into the blind spot behind it, beside the left or right track, in front of the blade, or across its path. They stop a while and go (`scene/mine/workers.ts`). The proximity system warns as they come within 15, 10 and 5 m of the machine's footprint (rings, the cab beeper, the card). **Space** (gamepad **L3**) sounds the horn: anyone within 45 m looks up and walks clear of the machine. If the dozer touches someone, they fall, the machine stops dead and the run records a critical event. The instructor can turn the proximity system off, to train the lookout without it. The workers are scene objects, so the 360° cameras see them: the floating 360° view is the way to check behind.

**Crests, slopes and rollover.** Near a bench edge the crest posts show the drop, and an assessed run marks speed over 4.3 km/h within 9 m of a crest, coming within 6.2 m, and driving to the brink. Across a side slope over 18° the card warns of rollover (an assessed run marks it from 15° while moving, and over 22° as major); past 33° for 1.5 s the machine rolls over: everything stops, the card says so, and the run fails. **⌫** puts it back on its tracks at the start.

**Faults, night and fog.** The instructor can inject three faults. **Hydraulic leak:** the blade won't lift and slowly settles. **Engine overheating:** power is cut. **Brake fade:** the brakes barely bite (see *Scenarios* below). The right response, which an assessed run checks, is to stop within 10 s, lower the blade to the ground (hydraulic fault) and park within 30 s. **Night**, **fog**, **rain** and **dust** change the light and how far you can see; rain also makes the ground slippery (see *Scenarios*). **F** (while driving) turns on the work lights: two on the front of the hood and one at the back.

**Assessed runs (G).** **G** starts a run and **G** again ends it; an instructor can do the same from the console, with the operator's name. A run has two parts (`scene/mine/assessment.ts`):

1. **Pre-start checks,** listed on the task card and ticked as you do them:
   - walk round the machine (the chase view, **U**, and orbit with **J / L** so it's seen from all four sides);
   - engine on (**Enter**), then look at the gauges on the cab display;
   - fasten the seat belt (**C**, with the controls taken: parked, **C** still opens the control center);
   - look well left and right in the 10 s before moving;
   - sound the horn signal in the 10 s before moving (**Space**): two blasts to go forward, three to reverse;
   - lights on in the dark or fog (**F**).

   Moving off with a check undone is marked down.
2. **Safety rules while working.** Each broken rule deducts points: 2 for a minor event, 5 for moderate, 10 for major and 40 for critical. The rules are:
   - moving without the belt;
   - moving off without the horn, or with the wrong signal. The signals are one blast before starting the engine, two before moving forward and three before reversing; the truck signals every time it reverses. This is the common mine-site convention ([Ok Tedi road rules](https://safety.oktedi.com/wp-content/uploads/2020/06/2-Road-Safety-Rules-Awareness.pdf), [MSHA](https://WWW.MSHA.gov/sites/default/files/events/Powered%20Haulage%20Collision%20Prevention%20Flyer.pdf)); a site's own traffic rules decide, so the instructor can switch the signal rule off;
   - over the speed limit of the zone, for a second (`scene/mine/zones.ts`): the training yards 8 km/h, the loading area and the dump 10 km/h; the truck 30 km/h on the roads and 20 km/h loaded down a ramp. Driving into a zone says its limit, and the truck's dash shows it under the speed;
   - in the truck: the accelerator and the service brake together (**W** and **S** held), coasting in neutral, the selector to F or R while it still rolls, loaded down a ramp without the retarder, and riding the service brakes down it;
   - reversing without checking behind (a look over the shoulder or at the 360° view);
   - speed or distance near a crest, or driving to the brink;
   - side slope, steep slope, collisions;
   - a person within 10 or 5 m while moving;
   - striking a person, or a rollover (critical);
   - reversing with the ripper in, travelling with the blade high;
   - no lights in the dark;
   - not making safe after a fault.

   The run passes at **75** or more with no critical event. The drill's on-grade score is recorded too.

When the run ends, the record is saved: in the app as JSON and CSV in `~/Library/Application Support/viture-open-walker/runs/`, and in a plain browser as two downloads. The JSON holds the operator, the start time, the score, the checklist, every event (time, rule, severity, text, place), a summary, the conditions, and the track at 10 Hz (position, attitude, blade, ripper, speed, engine speed and the operator's head direction). The CSV is the event list with the score, for a spreadsheet.

**Replay and after-action review (⇧G).** Plays the last run back: the machine drives as it did, a beam from the seat shows where the operator was looking, and the events come up on the card as they happened. It starts at 2× in the chase view. A glass timeline below the windscreen shows who ran it, the score, the time and the speed, a bar with every deduction (a diamond coloured by severity: yellow minor, orange moderate, red major, crimson critical) and the instructor's notes (cyan flags), the playhead, and the last event. While it plays, these keys run the review:

| Key | Gamepad | In a replay |
|---|---|---|
| **Space** | **A** | pause / play (at the end: from the start) |
| **←** / **→** | d-pad left / right | back / on 5 s (hold to keep going) |
| **↑** / **↓** | **LB** / **RB** | the previous / next mark: a deduction or a note. It lands 3 s before it, so you see it coming, and says what it is |
| **R** | **R3** | speed: 0.5× · 1× · 2× · 4× |
| **U** | **X** | the views, with a **free camera** after the sand table: **W A S D** fly, **Q** / **E** down / up, **J** / **L** turn, **I** / **K** climb, **Z** / **⇧Z** slower / faster (left stick flies, right stick turns and climbs). It stays above the ground and is only offered in a replay |

The views, 360°, guidance, lights and sound keys work too; keys that would move a machine (drive, drills, ⌫, M, G) only say *a replay is playing*. **⇧G** again (or the console) stops it, leaves the free camera and puts the machine back where you left it. The console can also replay a saved record, and **Save record** during a replay saves it again with the notes added in the review.

**Instructor's notes.** The instructor can pin a note to a moment from the console: during a run (at the run's clock and the machine's place) or during a replay (at the playhead). Notes are marks on the timeline, come up on the card as the replay passes them (✎), are kept in the JSON record (`notes`: time, text, place) and are rows in the CSV (severity `note`, rule `instructor`).

**Instructor console (P).** **P** opens a second window on the laptop's own screen, for an instructor sitting beside the operator (in a plain browser it opens `instructor.html` in a new tab). It talks to the cab through the main process and shows, live:

- **Operator's view:** **Watch live** shows what the operator sees, a few times a second, with where they are looking (see *Watching the operator* below), **● Record** and **Play last clip**.
- **A top-down map** of the whole pit or site: hillshade with contours, plus a 1 m-contour close-up round the machine. On it are the machine being driven (the dozer, or the truck's two units) and where the operator is looking, its trail, the crest near it, other machines, people, and where each deduction happened. Drag to pan, scroll to zoom; **Follow**, **Whole site** and **Refresh map** (fetch the ground again, with the soil you've pushed) are above it.
- **Trainee:** who is in the seat (see *Training management* below): add one (name, employee number), pick one, or none for free practice. Under it, each course's stages with **Quiz** (puts the theory quiz on the cab's card) / **Sign off** / **Release**, the scores over time, the log, **Export dozer record** / **Export truck record**, and the record's details.
- **Assessed run:** the operator's name, start / end, the score and checklist as they go, the event list, **Save record**, **Replay last run**, **Replay a file…** and **Runs folder**. Below them, **Add note** pins the instructor's note to this moment of the run or the replay; the notes are listed with their time, and **×** takes one out.
- **After-action review** (while a replay runs): a timeline to click or drag to any moment, with every deduction and note on it (hover for what it was; click one to land 3 s before it), **⏮ Mark** / **Mark ⏭**, **−5 s** / **+5 s**, **Play** / **Pause** and the speed, and the time with the next mark.
- **Inject:** a worker into the rear blind spot, beside either track, in front, or across the path; a **light vehicle** across the path, head-on, or into the blind spot behind; **Clear people and vehicles**; the faults (**Hydraulic leak**, **Engine overheat**, **Brake fade**); the conditions (**Fog**, **Rain**, **Dust**, **Dusk**, **Night**); the proximity system; a message to the cab's task card.
- **Scenario:** build a session, save it, run it again (see *Scenarios* below).
- **Rules:** a switch for each group of rules (pre-start checks, belt, horn, horn signals, speed zones, both pedals, the selector, the retarder, the crest, slopes, collisions, people, lights, faults, the dozer's and the truck body's rules, the haul drill's own). A group switched off isn't marked. The switches are kept for the next run, a run in progress notes the change, and the record's summary lists what was off (`rules_off`). Striking a person and a rollover always count.
- **Machine:** engine, driving, speed and the limit where it is, blade and blade load, ripper, the ground, the nearest crest, where the operator is looking, the drill. In the truck: payload against the rated load, body angle, the selector and the retarder. **Switch to the truck / dozer** puts the trainee in the other machine.
- **Drills & site:** start any drill (the haul drill puts the trainee in the truck), put the machine back at the start, load a sample site or a survey file, go back to the **Built-in open pit**.

**Watching the operator.** **Watch live** on the console's first card asks the cab for its picture: the left eye's half of the frame (or the whole of it on a laptop screen), 400 px wide, as a JPEG five times a second (`scene/mine/live.ts`). The cab sends nothing until the console asks, and stops 5 s after the console stops asking (closed, or **Stop watching**), so it costs nothing when no one watches. The console draws a crosshair where the head points, the clock, the machine and where the operator is looking in words, under the picture too: *Looking out of the left side · head 90° left, 4° down · cab view* (ahead, ahead left / right, down at the blade, down at the controls, out of a side, behind over a shoulder, or the view if they're not in the cab). **Click the picture** to point at something: the cab finds that spot with the camera of that very frame (the machine, the rocks, or the ground where the line meets it; nothing nearer than the cab's own glass) and puts a magenta AR marker there for 10 s, a pulsing ring with a beam down to a ring on the ground, seen through anything. The operator gets a toast and a line on the task card: *Instructor: look here · the rocks, to your left (14 m)*. Clicking the sky marks nothing and says so. **● Record** records the live view as a WebM clip (VP8, 10 frames a second) until **■ Stop recording**, then saves it as `<date>-<trainee>.webm` in the app's `clips` folder (`~/Library/Application Support/viture-open-walker/clips/` on a Mac, `%APPDATA%\viture-open-walker\clips\` on Windows; the folder opens) or as a download in a plain browser; **Play last clip** plays it on the console, to show another trainee. The messages, injects and scenarios above are how the instructor prompts and sets up events while watching. [docs/instructor/live.jpg](docs/instructor/live.jpg) shows the console's card, [docs/instructor/point.jpg](docs/instructor/point.jpg) the marker in the cab.

**Training management.** The console keeps the trainees (`scene/mine/trainees.ts`; stored in the cab's local storage, key `vow.mine.trainees`). With a trainee in the seat, everything they do is logged: every drill done (its name, its score, the time it took), every assessed run (score, pass or not, duration; the run carries their name), and their time in the simulator (one entry a day per machine, while the mine is on screen and no replay plays). With no trainee in the seat, it is free practice: nothing is logged and nothing is held back.

Each machine is a course of three stages, each the gate to the next:

| Stage | Done when | Until then |
|---|---|---|
| **Theory** | the trainee passes the course's theory quiz in the cab (4 of 5 right; see *Theory quiz* below), or the instructor signs it off on the console | the course's drills are held back |
| **Practice** | every drill of the course is done at its pass mark: the four dozer drills at 90 % on grade; the haul drill at 70 % | the assessed run (G) is held back |
| **Assessment** | an assessed run in that machine is passed (75, no critical event) | — |

A held-back key or menu item says why in the cab, and the console shows it under the trainee. The instructor can **Release** a trainee past practice or the assessment unfinished (and **Take back**); a release is recorded and shows as *released*, not done. The training menu (T) shows who is in the seat and what their course asks next, ticks the drills they have done, and holds back what their gates hold back.

The console shows, for the trainee in the seat, both courses' stages, their time in the simulator, a chart of their scores over time (assessed runs as blue dots on a line, drills as orange squares, the pass mark dashed; hover for each), and the log beside it.

**Theory quiz.** Each course opens with five questions on the rules its machine is assessed on (`scene/mine/quiz.ts`). The dozer's: the horn before starting, before reversing, the seat belt, carrying the blade low, the crest. The truck's: the horn before moving forward, the retarder loaded downhill (under 20 km/h), the selector only at a standstill, 10 km/h at the loader and the dump, driving off only with the body fully down. **T → Theory quiz** (the menu opens on it while theory is next), or **Quiz** on the console, puts it on the glass card in front of you; the machine parks first, and it won't start while you're moving, in an assessed run or in a replay. Three options a question: **↑ ↓** (**W S**, the d-pad, the left stick) choose, **Enter** (**T**, **E**, **Space**; pad **A** or **B**) answers. The card then marks your choice ✘ if it was wrong, the right one ✔, and says why; **Enter** again goes on. After the fifth, the result: **4 of 5 right passes** (80 %). A pass does the theory stage and opens the course's drills; not yet says what's needed, and **T → Theory quiz** takes it again (the console shows the best so far). **Esc** or **⌫** (pad **Back**) leaves the quiz mid-way, and nothing is logged. While it's on the card the views, the sound and the lights still answer; the keys that would move or start anything wait. With a trainee in the seat every quiz finished is logged (its score, how long it took), on the training record and in the console's log; not on the score trend, which is for drills and runs. The console shows the quiz live under the trainee (question n of 5, how many right). The horn signals and speed limits are this simulator's site rules (see *Assessed runs*); a site's own rules come first, and the explanations say so.

**Export … record** writes the course's training record: a page to print and sign (`.html`) and a CSV, to `~/Library/Application Support/viture-open-walker/training/` in the app (it opens the page) or as downloads in a plain browser. It has the fields of an MSHA training record under [30 CFR 46.9(b)](https://www.law.cornell.edu/cfr/text/30/46.9): the trainee's printed full name, the type of training (new task training under 46.7, the machine's task, simulator sessions), its duration (the time in the simulator, or the drills' and runs' own time if that is longer), the dates, the competent person(s), the mine or contractor, its MSHA ID, the location, the false-certification statement, a line for the signature of the person responsible for health and safety training, and the trainee's acknowledgement; then every session. The instructor fills in the details once under **Training record details**. It is a draft for the person named in the training plan to check and sign: simulator time is one part of new task training, and MSHA accepts any format with those fields ([compliance guide](https://arlweb.msha.gov/training/part46/compguide/46.9.asp)).

**Scenarios.** A scenario is a session set up in advance (`scene/mine/scenario.ts`): the machine, the weather (clear, fog, rain or dust), day, dusk or night, the proximity system on or off, and a list of events at so many seconds after it starts. An event sends in a person (the five walks above) or a light vehicle, clears them, turns a fault on or off, changes the weather or the light, or puts a message on the task card. On the console's **Scenario** card, start from a ready-made one (**Wet shift on the bench**, **Night haul with dust**, **Brake fade on the ramp**), a saved one or **New**; set the conditions; add events (a time, what happens, **Add**; **×** takes one out). **Run** sends it to the cab, which checks it and plays it on its own clock: the conditions at once, each event when its time comes, paused while a replay plays. The card shows it live (its clock, how many events have fired, the next one, the last few). **Stop** ends it and leaves the conditions as they are. **Save** keeps it in the console's list and writes `scenario-<name>.json` to `~/Library/Application Support/viture-open-walker/scenarios/` in the app (a download in a plain browser). **Open file…** loads a scenario file, from another instructor say, or one written by hand: plain JSON, checked field by field, and anything that can't be read is left out and listed. During an assessed run, the scenario, the light vehicles and the faults and conditions it brings go into the run's record.

The conditions change the driving, not only the view:

| | What it does |
|---|---|
| **Rain** | Grey murk (things half fade by about 200 m and are gone by about 430 m), rain streaks round the cab. The ground soaks in about 40 s and dries over about 3 min after. Wet, the dozer pushes 30 % less before it stalls, is slower (12 %, more up a grade) and slower to stop. The truck has 40 % less grip to pull with and 30 % less braking. |
| **Dust** | Brown haze: half faded by about 90 m, gone by about 180 m. |
| **Fog** | Half faded by about 50 m, gone by about 110 m. |
| **Dusk** | The sun low and red, the pit floor in the walls' shadows: the work lights (F) help, and the pre-start checks include them. Night ends it, and it ends the night. |
| **Night** | Dark: the work lights (F) matter, and the pre-start checks include them. Stars on a clear night; the light towers and the trucks' lamps glow; the machines' reflective tape shines in your work lights. |
| **Brake fade** (fault) | The truck's service brakes bite a third as hard; the dozer takes more than twice as long to stop. Like the other faults, the assessed run expects you to stop and park. |

**Light vehicles.** A pickup (white, with an amber beacon and a buggy whip) drives in on a script round the machine where it is: across the path 22 m ahead; head-on along the path, stopping 20 m off for a few seconds and then pulling round to the right; or up from behind into the blind spot, parked there 25 s. Each point of its route is kept on the machine's level, short of a crest or bench face. It gives way: it stops rather than drive into the machine, and if held up it waits where it is or drops that part of the route. The machine can still hit it (it is an obstacle, so a collision on an assessed run). With the proximity system on, it is ringed and labelled in the AR (VEHICLE, distance, side) and drawn on the console's map. Replays don't show the light vehicles yet.

**Site surveys (⇧P).** **⇧P** (or the console) imports a real site in place of the built-in pit, so you can rehearse on the ground you'll work. Everything is read in the app (`scene/mine/site/`), with no libraries:

- **GeoTIFF DEMs** (`.tif`): classic TIFF, little- or big-endian, strips or tiles, uncompressed / Deflate / LZW / PackBits, horizontal and floating-point predictors, 8- to 64-bit integer or float heights, GDAL nodata. Georeferencing comes from ModelTransformation or PixelScale + Tiepoint, with the EPSG code and citation from the GeoKeys. Degrees are converted to metres and feet to metres.
- **Point clouds:** text `.xyz` / `.csv` / `.txt` / `.pts`, with or without a header (x y z, optional r g b), and `.ply` (ASCII or binary, with colours). The points are gridded by inverse-distance weighting at a cell suited to their spacing.
- **LandXML** (`.xml`): TIN surfaces, in metres or feet. The existing-ground surface becomes the ground. A design surface (named like *design*, *FG*, *finished*) becomes the target for the lightbars and the cut / fill halo, and the card shows how far the ground is from it.

The survey is cropped to 400 × 400 m round its middle, on cells of 0.5 m or more (at most 900 × 900). Gaps are filled, and heights are made relative to the start: the flattest spot near the middle, or near the design. Beyond the survey the ground eases to its edge height within 70 m, and you can drive up to 40 m past it. On a site, the ground is earth with patches of sand and clay (a survey can't tell); steep faces are rock. The trucks, the props and the drills are left out. The task card shows the file, its format and coordinate system, and what was filled in. **⇧P** again (or the console's **Built-in open pit**) brings the mine back. The articulated truck, the haul drill and the drill yards are in the built-in pit, so **M** and **T** on a site say so and point you to **⇧P**.

**Sample sites.** There's no survey to hand? Four samples, generated by `node app/scripts/make-sample-sites.mjs` (deterministic, no dependencies), are in `app/assets/public/sites/` and on the console's buttons:

| File | Format | What it is |
|---|---|---|
| `quarry-bench-dem.tif` | GeoTIFF, float32, Deflate + predictor, EPSG:28350, a nodata corner | a 260 × 220 m quarry: six benches, a ramp, a stockpile and a sump |
| `stockpile-drone.ply` | binary PLY, 26 k coloured points | a drone survey of three stockpiles on a pad |
| `haul-road-survey.xyz` | text E, N, Z with a header | a surveyed haul road with windrows, climbing a slope |
| `pad-design.xml` | LandXML, existing ground + "FG Design" | a pad to build at 102.4 m with 1:2 batters and a drain: the lightbars and halo show cut and fill to the design |

### See-through

**V** or the **See-through** tile shows the room through the glasses' front RGB camera instead of the panorama, scenery and grid; the screens float over it. Press again for **outlines only**, and once more to turn it off. The camera is a plain UVC device, so the renderer opens it with `getUserMedia` (the same way Hands does, and Hands can use it at the same time). No camera helper is needed, and the pose helper keeps running.

- The image hangs 100 m away, sized from the camera's horizontal FOV (`GLASSES_CAMERA_HFOV`, 75°), so it lines up roughly 1:1 with the real world.
- Each frame is placed at the head orientation from when it was **captured** (the frame's `captureTime`, else 90 ms ago), taken from a 1 s pose history. When you turn, the room stays still instead of swimming along with your head; only its edges lag.
- The camera is captured at its full 1920×1080. In camera style, a light unsharp mask on brightness makes it a bit crisper.
- **Outlines only** runs one GPU pass on the camera image (17 texture reads per pixel). It takes a Sobel gradient of brightness at two scales, each divided by the local mean so dark corners count as much as bright ones. The fine scale places a thin line, and the coarse scale has to agree, which drops fine texture (carpet, grain, noise) and keeps the outlines of things. The lines are the grid's cyan on black, and black is transparent on the glasses. `EDGE_LO` / `EDGE_HI` in `scene/Passthrough.ts` set how much detail survives.
- The Luma lenses are optical see-through, so the camera image is added on top of the real view. Set the lens tint to its darkest for a clean picture.
- Without the glasses' camera it falls back to the Mac's (useful only for testing), and says so.
- The camera's mounting angle is `PITCH_OFFSET_DEG` in `scene/Passthrough.ts`. Tune it if the image sits above or below the real world.

### 3D model viewer (exploded view)

3D models float in the room next to the screens, and each can be pulled apart into an **exploded view**. Turn them on with the **3D Model** tile in the control center. That brings out every model in the **library** (`app/assets/models/`) side by side, or a built-in demo if the library is empty: a small gear pump with 41 parts. **⇧O** adds the demo, **Open Model** (or **O**) adds a file, and you can also drop files onto the window. Several models can be out at once. Each new one goes in front of you, beside the others (right first, then left), and each has its own ring, toolbar and ✕.

**Library.** Put one folder per model in `app/assets/models/`, for example an unzipped Sketchfab glTF download (`scene.gltf`, `scene.bin`, `textures/`, `license.txt`). Loose model files work too. The app reads Sketchfab's `license.txt` and shows the author and license under the model ("by Anton Sereda · CC-BY-NC-4.0"), as Creative Commons licenses require. Everything there except its README is git-ignored. [`app/assets/models/README.md`](app/assets/models/README.md) has the steps, and the two models it was set up for: a wheel loader and a bulldozer.

- **Move it like a screen.** Drag the model or its name pill with the mouse, or pinch it with Hands. While pinching, push your hand away or pull it back to send the model farther or bring it nearer (same `PUSH_GAIN` as screens). It lives in the workspace, so Head-Locked / Smooth Follow / Spatial Anchor apply to it too. It always stays upright and faces you.
- **Turn it.** The ring under the model is a turntable. Drag or pinch it: left / right turns the model, up / down tilts it toward or away from you. **⌥-drag** on the model does the same with the mouse. **Spin** on the toolbar turns it slowly on its own.
- **Exploded view.** **Explode** on a model's toolbar eases its parts apart and back together. **X** or the **Explode** tile does it for all of them at once. The slider sets any amount in between, and it works with a pinch too. Each part moves away from the model's centre along the line from the centre to the part. The demo sets its own directions (`userData.explode`), so it comes apart cleanly along the pump's axis. Hovering a part highlights it and shows its name in the pill.
- **Toolbar** (under each model): Explode / Assemble, the explode slider, Spin, Reset (default turn and tilt, assembled), and ✕ to put that model away.
- **Wheel** over the model scales it. **⌥ wheel** changes its distance.
- **Saved:** whether models are shown, which ones are out (`prefs.json` → `modelSet`: `demo`, `file` for the last file opened with Open Model, `lib:<folder>`), and where each one is and how it is turned (`modelLayouts`). The opened file's path is in `model.json`. A dropped file isn't brought back next time, because the app never learns its path.

**Files:** glTF / GLB (Meshopt compression supported, Draco not), OBJ + MTL, USDZ / USD, STL, PLY (meshes and point clouds), FBX, 3MF and DAE. For formats that refer to other files (glTF, OBJ, FBX, DAE), the app also reads the textures, `.mtl` and `.bin` files next to the model, up to two folders deep. That means **Object Capture output works as-is**: open `model/obj/*.obj` for the textured OBJ, or `model/model.usdz`. To drop such a model, drop the model and its textures together.

**What counts as a part:** every mesh in the file. A model that is a single mesh (typical of OBJ and STL exports) is split into its connected pieces. The pieces share the original vertex buffers, so splitting is cheap. Pieces under 0.2 % of the triangles stay with the biggest piece. A scan from Object Capture is usually one connected surface, so it has nothing to explode, and the app says so. CAD exports with separate bodies come apart properly.

Lighting is a hemisphere light plus a key light that move with the model, and a `RoomEnvironment` for reflections. That only affects PBR materials, and everything else in the scene is unlit. Models over 300 k triangles are picked by their parts' bounding boxes instead of their triangles, so hovering stays fast.

### Grid floor

A glowing cyan wireframe floor 1.5 m below eye level. It runs to the horizon (in the style of The Thirteenth Floor / Tron), with 2 m and 10 m lines, a scan wave sweeping outward every 6 s, and a glow where it dissolves into the horizon. Toggle it with **Grid** in the control center (saved in `prefs.json`). It fades out under your feet, and its lines fade before they get small enough to shimmer. The floor is fixed in the world, so it shows parallax in 6DoF. Every screen casts a glowing **footprint** on the floor directly below it (fainter the higher it floats), so you can see where in the room it stands.

### Hand pointer (Hands)

Turn on **Hands** in the control center (the choice is saved in `prefs.json`). One hand is tracked by the camera chosen with the **Hand Cam** tile: **Mac** (the default, and in practice the more reliable of the two) or **Glasses** (the glasses' front RGB camera; falls back to the Mac's if it isn't connected). The Hands tile shows which camera is in use: *Mac cam* / *Glasses cam*.

**Aim (the Hand Aim tile).** Two ways to aim, saved as `handAim` in `prefs.json`:

- **Look + pinch:** Vision Pro's look-and-pinch, with the head in place of the eyes. A ring reticle sits at the centre of the view; you aim by turning your head and click by pinching (or tapping, or jabbing) anywhere the camera sees your hand. The hand doesn't have to point at anything, so aiming is as steady as your head and the hand only has to make a clean binary gesture, which MediaPipe does well even from the Mac's camera. The ring is white with no hand in view, cyan when a pinch would click, and filled while pressed. Keep pinching and move the hand (or the head) to drag; the hand moves the pointer 1:1 with the glasses camera and at half rate with the Mac's (`gazeDragGain`). The reticle moves every rendered frame, not at the camera's 30 fps. While you use the mouse it keeps the pointer for 1.5 s.
- **Fingertip** (the default): the dot follows the index fingertip, as described below.
- **Target snapping** (Look + pinch only): when the hand's ray is on nothing you can press (empty space, the control center's background, the gap in a model's toolbar), it looks for a control-center button, a screen's pill or corner arc, or a model's pill or toolbar button within 0.8°, 1.6° and 2.6° round the ray, and takes the nearest. Rings and spokes are `SNAP_RINGS_DEG` / `SNAP_SPOKES` in `Interaction.ts`.

With Look + pinch and the Mac camera, the hand outline is hidden (it would float away from the reticle); the reticle's colour shows the hand instead.

- **Glasses camera.** The Luma Pro / Cyber / Ultra RGB camera is a plain UVC camera (USB `0c45:636b`; macOS calls it "USB Camera"), so the renderer opens it with `getUserMedia`. No SDK call is needed. It looks where you look, so the ray goes from your eyes through your hand, as on the headset. Its image is not mirrored (the image's left is your left), unlike the Mac camera's. The mapping assumes the camera's horizontal FOV is 75°, which is not documented; tune `GLASSES_CAMERA_HFOV` in `HandTracker.ts` if the dot runs ahead of or lags behind your hand. Not yet verified with a hand in front of the glasses.
- The SDK also exposes the two grayscale **tracking cameras** (`XRCameraCallback` in `viture_device_carina.h`, stereo, about 25 Hz). Stereo would give true hand depth, but those frames only reach the pose helper. Using them would mean streaming frames from the helper to the renderer, and they are greyscale fisheye images that MediaPipe isn't trained on. Not done.


- **Push / pull:** while you hold a screen (tap and keep the finger down, or pinch), move your hand away from you to push the screen farther back in space, or toward you to bring it in (its real size stays the same). Depth comes from the hand's apparent size in the camera image, measured so that turning the wrist doesn't count (`PUSH_GAIN` / `PUSH_DEADZONE` in `Interaction.ts`).
- **Hand outline:** the whole tracked hand is drawn as a glowing cyan outline with a faint fill (white while pressed), on a plane at hand distance (0.6 m) in front of everything. A ring at the fingertip shows when the finger is ready to tap (straight), and fills while pressed. The dot stays the precise target. With the Mac camera the outline is shrunk around the dot to about hand size (`MAC_OUTLINE_SCALE`), because that mapping magnifies the middle of the frame. With the glasses camera it is drawn 1:1 (`ui/HandOutline.ts`).
- **Point:** the 3D dot is your index **fingertip**. A One-Euro filter keeps it steady when the hand is slow and responsive when it's fast. The middle ~60 % × 50 % of the camera image covers the whole view, so you don't have to reach the edge of the frame.
- **Tap = click.** Point at something with the index finger straight, and dip the finger quickly, like tapping a key: that's a click. Keep it down and move the hand to drag (move a screen, resize from a corner arc, use a slider), lift it to let go. The tap is read from the bend of the finger's knuckle and middle joint in MediaPipe's 3D hand model, so it works whichever way the hand faces. It must be quick (the bend rises by 30° within 0.2 s) and start from a straight finger, so curling the fingers slowly as the hand relaxes isn't a click.
- **The dot holds still while you tap.** A tap moves the fingertip, which would drag the dot off what you aimed at just as it clicks. So from the moment the press began (found by looking back at the finger's last still moment), the dot stays where the fingertip was, and moves with the hand (the knuckle, which a tap hardly moves) only past a small dead zone: a tap clicks where you pointed, a deliberate drag still drags. After you lift the finger, the dot glides back to the fingertip over 0.15 s.
- **Two more ways to click.** A quick **jab** of the whole hand toward the target and back (4–6 cm, like pressing a lift button) clicks once; reaching forward and staying, or sweeping the hand sideways, doesn't. A **pinch** (thumb on index) works as before: pinch to press, open to release. Hand and mouse use the same code path, so any of these does whatever a click does. That includes putting the real mouse on a display.
- **Pinch meter:** an arc round the pointer closes as thumb and index come together (amber), full and cyan just as it clicks, so you can see how near a pinch is to counting (`PINCH_ON` / `PINCH_OFF` in `HandGesture.ts`). Hidden while the hand is open or pressed.
- Losing the hand mid-drag drops the drag without clicking.

How it works: MediaPipe Hands (`@mediapipe/tasks-vision`, pinned to 1.1.0, `HandLandmarker`, GPU delegate with CPU fallback) runs in the renderer. Nothing is fetched at runtime. `npm install` runs `app/scripts/mediapipe-assets.mjs`, which copies the WASM runtime from `node_modules` into `app/assets/public/mediapipe/` and downloads the model once (`hand_landmarker.task`, float16 v1, SHA-256 checked). Vite serves that folder and copies it into `dist/`. Run the script by hand if the download failed. The first time you turn Hands on, macOS asks for camera access (in dev the prompt names Electron).

Limits:
- One hand only. With the Mac camera, keep your hand in front of the laptop, roughly 30–60 cm away, in decent light. It can't see your hand when you face away from the laptop, and the pointer works like a touchpad in the air rather than following where your finger points. With the glasses camera, keep your hand in front of you, in view.
- The pointer is a 2D mapping of where your hand is in the image, not a true 3D pointing direction. Push / pull depth is estimated from hand size, so it is relative and noisy, not metric.
- No scrolling (use the wheel) and no ⌥-modifier.
- The tap, jab and pinch thresholds are at the top of `renderer/src/interaction/HandGesture.ts`. They were tuned on a test bench with a simulated hand (joint angles, a pinhole camera and MediaPipe-like landmark noise of 1.5–3 mm), not yet with a real camera. On that bench, taps, double taps, soft taps, jabs, pinches, drags and tap-and-drag all register, and keeping still, waving, slow curls, slow approaches and reaching forward don't, at normal noise. At three times the noise a few slips remain (about one in 40 cases). If taps are missed on the real camera, lower `TAP_RISE`; if the hand relaxing clicks, raise it.
- While the hand is in view it costs a few ms of GPU per camera frame (30 fps). When Hands is off, the camera is fully released.

## Camera viewer (what the glasses see)

A standalone web page, separate from the app, that shows all three cameras of a Luma Ultra live:

- the **left and right tracking cameras**: grayscale, used by the glasses for 6DoF (VIO). They come from the Carina camera callback in the SDK.
- the **RGB camera**: 1920×1080 MJPEG, the one Hands can use. It comes from `xr_camera_provider` in the SDK.

```bash
make -C helper           # also builds helper/build/viture-camera-helper
npm run cameras          # → http://localhost:8787
```

Quit Viture Open Walker first, because both open the glasses through the SDK. The first time the RGB camera starts, macOS asks for camera access for your terminal. `npm run cameras -- --fake` shows synthetic frames, so you can try the page without glasses. `-- --no-rgb` streams only the tracking cameras, and `-- --port N` changes the port.

On the page you can:

- view the stereo pair as **原图** (raw), **红蓝 3D** (a red/cyan anaglyph) or **左右差异** (|L − R|, bright where the two eyes disagree, which means near objects).
- use **自动增强**, which stretches the gray levels so a dim room is visible.
- choose the **第 1 / 2 对** stereo pair. The SDK hands over two pairs per callback.
- set the tracking cameras to auto or manual **exposure** (0.01–8 ms, gain 0–15).
- pause, take a PNG snapshot of each camera, and enlarge a single camera.

When you hover over either eye, the page draws a matching horizontal line across both images, so you can compare disparity. If the RGB camera won't open through the SDK, the page offers to open it as a normal webcam in the browser instead.

`-- --log-level 3` turns on the SDK's full logging in the terminal. The VIO library may print the glasses' factory camera calibration there.

`tools/camera-viewer/server.mjs` is a dependency-free Node server. It relays the helper's packets to the page over one streaming HTTP response. The packet format is described at the top of `helper/src/camera_helper.m`.

## Live 3D reconstruction

`tools/recon/` builds a rough 3D model of what's in front of you, live, from the two tracking cameras and the glasses' 6DoF pose:

1. Each stereo pair is rectified and matched (OpenCV semi-global matching) into a depth map.
2. The depth map is moved into the world with the pose the SDK reported for that frame.
3. The depth is fused twice. The points are averaged into a 2 cm voxel map, which the three.js page draws as a point cloud. Distances to the surface are averaged into a truncated signed distance field (TSDF), whose zero crossing becomes a shaded mesh (表面). Both are drawn next to the glasses' path.

**One click:** quit Viture Open Walker, then double-click `Scan.command` in Finder, or run `npm run scan`. The launcher (`tools/scan.mjs`):

1. builds the helper if needed;
2. creates `tools/recon/.venv` with numpy and OpenCV 4 the first time (it needs `python3`, which macOS offers to install);
3. starts the camera stream (port 8787) and the reconstruction page (port 8788), and opens the page in your browser.

Ctrl-C in its terminal stops everything. Arguments after `--` go to `recon.py`; `python3 tools/recon/recon.py --help` lists them.

**First run: calibration.** The SDK doesn't publish the camera calibration, so the page calibrates the cameras first. It only needs doing once per pair of glasses:

1. Choose how the board's real size is found, then click 开始. The screen shows a checkerboard full screen. There are three ways to get the size:
   - **按屏幕尺寸 (default):** `tools/recon/screens.py` reads the Mac display's physical size and point size from CoreGraphics. The page works out the square size from that, the browser zoom, and the board's on-screen size. For example, a 13.6" MacBook Air M2 is 290.3 mm across 1470 points at the default scaling, so an 89 px square is 17.6 mm. Show the board on the Mac's own screen.
   - **尺子量:** type in a square's measured side, now or later from the status card.
   - **定位推算:** solved from the SDK's metric head poses. Move your head closer and further, not only turn it.

   With the first two, the head-pose estimate is still worked out as a cross-check. If the two differ by more than 15%, calibration stops and says so; the usual cause is browser zoom or the board being on the wrong screen. The 更改 button switches method without losing the captured views.
2. Look at the checkerboard from many angles: tilt your head, move closer and further, and put the board in every part of the view. A view is captured when both eyes see the board and you hold still for about half a second; the border flashes green.
3. After 25 views it solves on its own, or press 现在计算 once you have 12 or more. Bring the board into the edges and corners of the view as well: depth is only measured inside the angle the board reached.

The calibration solves for:

- each eye's fisheye intrinsics;
- the stereo extrinsics;
- the hand-eye transform from the left camera to the tracked pose;
- the board's size, if you chose 定位推算.

The result goes to `tools/recon/calib.json`. If the error is too large, the page asks for more views. Later runs go straight to reconstruction, and the 重新标定 button calibrates again.

**Scanning.** Move slowly. Frames are skipped while your head turns faster than 60°/s or while the SDK's pose is unstable. On the page you can:

- pause fusion, or clear the map;
- save the map as a PLY file to `tools/recon/scans/`, which opens in MeshLab or Blender;
- choose how many frames must see a voxel before it shows;
- switch between the surface (default) and the point cloud;
- scan one object: 框住眼前的物体 puts a box (20–150 cm) around what the middle of the view sees. Only that box is mapped from then on, with 5 mm voxels instead of 2 cm, and the view orbits it. Walk slowly around the object and look at it from above too;
- colour the points or surface by gray value or by height.

Saving writes `scan-….ply` (points) and `scan-…-mesh.ply` (the surface, with faces).

**The surface.** `TSDFMap` in `core.py` is plain NumPy, with no Open3D: Open3D's macOS wheels need Homebrew libraries or a long list of Python packages. It keeps 8×8×8-voxel blocks only near surfaces that have been seen, in a hash map. Each frame updates the blocks around its depth points. A voxel in front of the measured depth moves towards +1 (free space), one up to the truncation distance behind it towards the negative distance, and each voxel's value is a running average. Averaging distances, unlike points, cancels stereo noise along the line of sight. The mesh comes from surface nets: one vertex per voxel cell the surface crosses, at the mean of its edge crossings, and one quad per crossed edge. It is extracted when the page asks, about once a second. Costs on an M2: about 20 ms per frame for the room at 2 cm, 10–30 ms for an object box at 5 mm. `--surface-voxel 0.01` gives a finer room, but at about 70 ms per frame. `--object-voxel` sets the box's voxel size.

**Photo models (拍照建模).** The live map comes from the low-resolution gray tracking cameras. For a model that looks like the real thing, the page can also record the 1920×1080 RGB camera and hand the photos to Apple's Object Capture (RealityKit's `PhotogrammetrySession`), which runs on the Mac:

1. Put the object on a surface with some pattern (a plain white table gives the photos nothing to align on), click **开始录制**, and walk slowly around it: once at eye level, once a bit higher, then look down at it from above. Keep the whole object in view. The page shows the camera and counts the photos; 40–150 is a good number.
2. A photo is taken each time the head has moved 4 cm or turned 6° since the last one (every 0.6 s if there is no 6DoF pose). Of the frames in the next 0.35 s, the sharpest is kept; if they are all blurred compared with the recent ones, it waits for the next. The camera's own JPEGs are saved without re-encoding, to `tools/recon/captures/capture-…/images/`, with the head pose of each in `frames.json`. Recording turns the RGB camera on (`rgb 1` to the camera helper) and off again. The first time, macOS asks for camera access for your terminal. If the SDK can't open the camera, the page offers to open it as a webcam in the browser and sends its frames instead.
3. Pick the recording and a detail level, then **生成模型**. `tools/capture/build/object-capture` (built by `npm run scan`, or on first use) writes `model/model.usdz` and `model/obj/` (OBJ, MTL and color, normal and AO textures). **在这里查看** shows the model in the page, **用「预览」打开** opens the USDZ in Preview, and **打开文件夹** opens the capture in Finder.

On an M2 with 8 GB, 66 synthetic 1440×1080 photos took 29 s at "reduced" and 32 took about 3 min at "medium". The live map slows to a crawl meanwhile, because Object Capture takes the whole machine. If the photos don't fit together (too few, too little overlap, no texture), it fails with `processError`, and the page explains what to try. The tool also works on its own, on any folder of photos:

```
tools/capture/build/object-capture <images-dir> <out-dir> [--detail preview|reduced|medium|full|raw] [--unordered] [--high-sensitivity] [--no-masking]
```

It prints its progress as one JSON object per line. Object Capture finds the pose of each photo itself, so the head poses in `frames.json` aren't used yet; they are there for later (COLMAP / Gaussian splatting).

The image at the top has three views:

- **深度:** the rectified left eye and its disparity map.
- **校正检查:** both rectified eyes with rows marked. A point must sit on the same row in both images; if it doesn't, calibration is off.
- **原始画面:** the raw fisheye images, with the region used for matching outlined.

Below the image, the page lists the calibration's quality: reprojection error, hand-eye spread, how far out the board was seen, and the matching window size.

**Rectification on the glasses.** The glasses' eyes turn outwards, so a fixed crop of the averaged view can reach beyond where the lens model was calibrated. A fisheye model can diverge there, which leaves the rectified image mostly black and the depth meaningless. Rectification therefore covers only directions both eyes see inside the angle the board reached during calibration (stored in `calib.json` as `theta_max`), where the distortion model is still monotonic, and inside both images. Calibrations from before this was recorded still load, but the page suggests calibrating again.

What limits accuracy now is the board calibration of the rotation between the eyes. On a simulated outward-turned rig it came out within 0.2–0.5°, mostly around the vertical axis. That shifts every disparity a little, which left-right image matching alone can't detect.

**What to expect.** These are tested numbers from a simulated 9 cm fisheye rig:

- Calibration recovered the baseline and the board size to about 0.1%, and the camera-to-pose transform to about 1 mm.
- Depth is best from 0.3 to 2 m. Single-frame median error was about 1–2 cm, and the fused map's median error was about 1.2 cm.

Blank walls, glass and dark areas give no depth. Stereo matching uses only the middle of the fisheye view (`--fov-scale 0.75`) with a left-right consistency check, because the outer edges are where calibration is weakest.

The pose sent with a frame is the newest one when the frame arrives, not the exact pose at exposure, so fast motion smears the map.

## Architecture notes

- **Latency path.** The SDK has no blocking "wait for pose" call. Instead, the helper registers the Carina IMU callback and uses it only as a wake-up signal (a condition variable), then reads `get_gl_pose_carina` and writes the line. If no IMU callback arrives, there's a 4 ms timeout fallback. The output is capped at `--max-hz`. Exact repeat poses are dropped.
- **Latency measurement.** "pose latency" in the overlay is `render time − t` for the latest sample, averaged and as p95 over 250 ms windows. It measures helper read → IPC → frame. It does **not** include the time from sensor to SDK, which the SDK doesn't expose for `get_gl_pose_carina`, or display scan-out. "ipc transit" is helper read → renderer receive.
- **Smoothing** is a frame-rate-independent slerp. `smoothing` is the fraction of the remaining error kept every 1/60 s. The default of 0.2 is a time constant of about 10 ms, which adds that much perceived lag on top of the measured latency; setting it to 0 turns it off.
- **Security.** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, plus a CSP. Navigation and new windows are blocked. The preload exposes only `window.vow` (see `shared/types.ts`).
- **Screen sources.** `renderer/src/screens/ScreenSource.ts` defines `ScreenSource` (texture, pixel size, start/update/stop/dispose). There are three implementations:
  - `TestPatternSource` draws a placeholder.
  - `DisplayCaptureSource` streams a virtual display through `getUserMedia` (`chromeMediaSource: 'desktop'`) into a `VideoTexture`, and shows a status card until the stream runs.
  - `WindowCaptureSource` is still a placeholder for capturing single windows.
- **Media permission.** Media requests are only granted to the app's own page (the dev-server URL or `file://`).
- **Anchor modes.** Screens live in a `workspace` group:
  - Spatial Anchor: identity transform.
  - Head-Locked: copies the camera pose.
  - Smooth Follow: catches up in yaw once you turn more than 25°.
  Screen layouts are workspace-relative, so moving screens works in every mode.
- **Stereo (3D).** The glasses' 3D mode is set through the pose helper's `display3d` command, which calls `xr_device_provider_set_display_mode` with 0x42 / 0x45 (3840×1200 @ 60 / 90 Hz, same height and refresh as the current mode).
  - `switch_dimension` is documented as Gen1/Gen2-only and 1080p, so it is not used.
  - The original mode is restored when the helper exits.
  - The renderer draws side-by-side with three's `StereoCamera`: IPD 63 mm (`prefs.ipd`), convergence 4 m.
  - HTML overlays only reach one eye in SBS, so status, toast and debug go to a head-locked 3D HUD instead.
- **6DoF.** The control center restarts the pose helper with `--dof 6` (persisted in `settings.json`). The panorama follows the head position, so it stays at infinity; screens, birds and motes show parallax.
- **Scenery.** Clouds at 200–320 m, birds on breathing loops at 18–55 m, and motes at 3–10 m (behind the screens, so they never cover text).

## Measured with a Luma Ultra (MacBook Air M2, 3DoF)

| | |
|---|---|
| IMU callback rate | ~1000 Hz |
| Fused pose update rate (new values from `get_gl_pose_carina`) | ~200 Hz (5.0 ms median interval, p95 5.1 ms) |
| Poses reaching the renderer | ~201–204 Hz |
| Pose latency (helper read → rendered frame) | 2.3–2.6 ms avg, 4.3–4.8 ms p95 |
| IPC transit (helper → renderer) | ~0.2–0.5 ms |
| Time to `pose_status` stable after `start()` | ~1 s typical, up to ~5 s seen |
| Yaw drift while stationary | < 0.5° over 6.5 s |

Behaviour observed on the real device:

- At startup the SDK zeroes yaw, so the heading at launch becomes forward. Pitch and roll are absolute against gravity.
- While `pose_status` is unstable, the SDK returns an exact identity pose as a placeholder. The helper drops those samples so the camera doesn't snap to level and then jump.
- The SDK `printf`s its own `[CARINA]…` log lines to **stdout**. The helper's fd 1 → stderr redirect keeps them out of the JSON stream.
- At shutdown the SDK logs `get exp flag status: Host Command Invalid` / `do sync data transfer :-7`. `stop`/`shutdown` still succeed and the process exits 0.
- The latency figure compares the helper's `CLOCK_REALTIME` with Chromium's `performance.timeOrigin + now()`. Those two clocks agree to within ~0.3 ms, so short transits can display as 0.0 ms.

## Porting to the neckband

The neckband (VITURE Pro) is an Android device. The plan, what is already portable, the measured cost of a frame and what must still be cut are in [docs/PORTING.md](docs/PORTING.md) (in Chinese). In short:

- **The mine is plain web.** `renderer/src/scene/mine/` uses WebGL 2, Web Audio, the Gamepad API, keyboard events and canvas 2D, and no Electron or Node. What it keeps between sessions (trainees, rule switches, view settings, the tour) goes through `scene/mine/host.ts` (`KeyStore`), which a port replaces with `setMineHost()`; it defaults to the page's local storage.
- **The rest of the platform is behind `window.vow`** (`VowApi` in `shared/types.ts`): Electron's preload and the plain-browser fallback (`renderer/src/vow.ts`) now; an Android shell would be a third (head pose and 3D mode from VITURE's Android SDK, files, the console over the network).
- **Quality.** The mine draws in `full` quality on a computer and `lite` on Android and other mobile browsers: at most 1.5 device pixels a pixel, a 2048 shadow map (4096 in full), the 360° cameras at half the rate. `?quality=lite` or `?quality=full` in the address (or the key `vow.mine.quality`) overrides it. The pages carry a viewport meta tag, so a phone or a WebView lays them out at its own width.
- **The gap.** The mine draws about 433 times and 700 k triangles an eye a frame. That is fine on an M-series Mac but about three times a phone-class GPU's comfortable budget in stereo. Merging static props, coarser terrain detail, a shorter view and fewer shadows come next (the list is in the report).

## Smoothness and recovery

- **Resolution kept to the frame rate (the Resolution tile).** When frames come too slowly, VOW draws at a lower share of the display's pixels, a tenth at a time down to 60 %, and back up when frames keep up again (`renderer/src/perf/AutoResolution.ts`). It measures the display's refresh from the quickest frames (60, 90 or 120 Hz). It steps down after two seconds whose median frame is over 1.25 refresh intervals (under 48 fps at 60 Hz; it doesn't chase more than 72 fps on faster glasses). It steps up after 10 s on time, waiting twice as long after a step up that didn't hold, up to 2 min. A step down that doesn't make frames at least 7 % quicker (the processor is the limit, not the pixels) is taken back, and it doesn't try again for a minute. Stalls over 250 ms (a build, a hidden window) aren't counted. The first step down shows a toast. Changing scene starts it over at full resolution. The tile shows *Auto · 80 %* or *Full*; it is saved as `autoRes` in `prefs.json`. It is off in a scripted browser (the tests), whose frame times say nothing about the machine.
- **No stall when the view jumps (Dozer Cab).** Switching machine or starting a drill used to stop a frame for 50–100 ms: compiling the shaders of what came into view for the first time (15 programs over the machines and drills), and making the fine ground round the new place (up to 26 tiles of 16 m, about 2.3 ms each in a software-GL browser). Now the mine's shaders are compiled once it is built, in the background where the GPU allows it (parallel shader compile), as drawn on screen and into a texture (the mirrors, the cab cameras), with the work lights off and on (`MineScene.precompile()`). The ground round the other machines and every drill's start is made ahead, in at most 2 ms a frame (`Ground.warmPlaces`). Switching machine and the excavator's loading drill now compile nothing new and make no tiles. A drill's own markers still compile when first shown, and laying a drill out takes about 20 ms.
- **Head tracking that recovers.** If the helper says it is tracking but no pose has come for 4 s (the glasses pulled out mid-read, the USB link gone without the SDK noticing), it is restarted as after a crash; the status line says why (*no head pose for 4 s*). When the computer wakes from sleep, the helper is started afresh at once (`powerMonitor` `resume`). The 3D switch is exempt: the glasses send nothing for a few seconds while they re-sync. While tracking is down, the mouse moves the view, and stereo goes back to 2D until the glasses are back.
- **No stuck presses.** A press whose release never comes is dropped without clicking: when the pointer is taken away (`lostpointercapture`), when the window loses focus (another app, or the cursor sent onto a mirrored display), when the hand camera sends nothing for 0.6 s mid-pinch, or when Hands is turned off. A stuck press used to hold every later click and pinch off.

## Known limitations

- Tested on one machine with one pair of glasses, in 3DoF only. 6DoF (`VITURE_DOF=6`), unplug/replug and sleep recovery (the stall watchdog and the restart on waking are tested with a fake helper only), and very long sessions have not been exercised on hardware.
- Only the Luma Ultra (Carina) is supported. Gen1/Gen2/Beast devices are detected but rejected.
- 3DoF is the default. 6DoF works through `VITURE_DOF=6`, but screens are anchored at the tracking origin, and the helper doesn't use the SDK's `reset_origin`.
- Recenter happens in software and only affects yaw. The `R` key doesn't call `xr_device_provider_reset_origin_carina`.
- Default FOV (29° vertical) is an **assumption** based on a ~52° diagonal FOV and a 16:10 panel. Adjust `FOV_Y` once you try it in the glasses.
- Mono rendering only (no SBS stereo / 3D mode).
- Dozer Cab's frame rate has not been measured on the glasses yet; it was only rendered in a software-GL browser. The resolution steps down by itself when it can't keep up (see *Smoothness and recovery*). The driving and soil add about 0.3 ms of CPU a frame there. To keep it smooth the pit is drawn in three levels of detail (full near the dozer, ½ and ¼ of the grid from 50° and 110° round the pit), which takes the mine from about 765 k to 520 k triangles a frame; the sky is drawn last so the ground hides most of it; and the 360° cameras (70 m far plane, coarsest terrain, about 240 k triangles) take their pictures every 4th frame unless the 360° display (on the dash or floating) is in view or you see through the machine. The desktop screens are put away in the Dozer Cab. If it drops below 60 fps on an M-series Mac, lower `this.sun.shadow.mapSize` (4096) in `MineScene.ts` first.
- Dozer Cab's sound was checked by measuring levels and spectra of rendered audio, not by ear on the glasses. If it's too loud or quiet, change `sp.master` in `MineScene.hear()`.
- Dozer Cab driving was tested with the keyboard and a simulated gamepad, not yet with a real Bluetooth pad. Pads that don't report the standard layout (`mapping: 'standard'`) may have their sticks or buttons swapped.
- Dozer Cab's ground materials are tuned to feel right, not measured from real soils. The assessed run's rules and thresholds (`assessment.ts`) are a plausible model of common surface-mine dozer practice. They are not any site's procedure or a certified training standard, so set them to your site's rules before using a score for anything.
- Site import was tested with the four generated samples, not yet with real survey files. BigTIFF, LAS / LAZ and E57 aren't read: export a classic GeoTIFF, or XYZ / PLY points. In a software-GL browser the quarry sample took about 11 s to load, most of it rebuilding the terrain.
- The instructor console was tested in Electron on Linux, with the macOS-only accessibility call stubbed out, and in a plain browser (two tabs). It hasn't been tried on the Mac with the glasses yet.
- The articulated truck and the haul drill were tested by driving all three loads with a scripted autopilot in a headless browser. They haven't been driven on the Mac with the glasses, a keyboard or a gamepad yet. The truck's physics is simplified: the tyres don't slip and the suspension is simple. The wheel loader is scripted and doesn't steer round things in its way. It only waits when the truck moves while being loaded. A truck parked on its path is driven through. Truck 21 follows fixed paths: it only stops for a truck in its way or when you are ahead of it at the loader, and doesn't plan round anything else. The berm height, the reversing limit and the gap counted as a good stop (1.6 m) are estimates to check with an operator.
- The `.app` is for personal use on this Mac. Distributing it would mean redistributing `libglasses.dylib` + `libcarina_vio.dylib` (a licensing question for VITURE), plus proper signing and notarization.
- Virtual displays rely on private `CGVirtualDisplay` API (see above).
- **Windows has not been run on real hardware yet.** The Windows pose helper was cross-compiled with MinGW against a stand-in SDK (same headers, stub DLLs) and the packaged folder's app code was started with Electron under Linux; nobody has run `npm run helper` with MSVC, or the package, on a Windows PC with the glasses. Whether the VITURE SDK's Windows build behaves like the macOS one (the Carina callbacks, `set_display_mode`) is unverified. On Windows there are no virtual displays, mirrored monitors are view only, and the display named "VITURE" is assumed to be the glasses (as on macOS).
- AI trucks steer round a parked machine when there's room (tested with the ADT and the dozer parked in either lane, in bends and straights, and dropped into a truck's path mid-pass); they don't reverse or re-route along other roads, so a lane blocked from wall to wall stops them until it is cleared.
- **Verified with the glasses:** fullscreen on the glasses with live virtual displays, the main-display switch (switched once, restored at quit), the 3D mode switch via `set_display_mode` (0x44 → 0x42 → back), and the bandwidth fallback.
- **Not yet verified with the glasses:** 6DoF, moving windows off the glasses in practice, and stereo comfort (IPD / convergence).

  Verified without glasses: live capture of virtual and physical displays, the main-display switch and exact restore (standalone helper), click-to-enter warp accuracy, pill move, arc resize, control center, SBS rendering.
- The first click on a screen only moves the cursor there. Synthesizing the click too would need Accessibility permission, so it isn't done.
- While the cursor is on a virtual display, keyboard focus is with the app there, so the app's own shortcuts (R, D…) don't work until ⌃⌥⎋.
- Capture adds some latency (typically a frame or two) to what you see on the virtual-display screens. Head tracking is not affected.
- **No extra entitlements or sandbox settings were needed or added.** The SDK uses IOKit for USB, and a plain unsandboxed binary can access it. If you ever enable the App Sandbox, you'd need `com.apple.security.device.usb`, and that hasn't been tested. The SDK also links AVFoundation (for the VIO cameras). A packaged app might trigger a camera-permission prompt in 6DoF mode; this hasn't been tested.
- Electron 44.7.0 is affected by advisory GHSA-jr5w-w6x2-84p9 (eMudhra certificate mitigation), which is fixed in 44.9.3. The app loads no remote content, but bump the version once 44.9.3 has been out for a while.
