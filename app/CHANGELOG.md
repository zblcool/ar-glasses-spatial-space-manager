# Update notes

The newest version comes first. The app shows the first section's points after an update
(the setup card: "What's new"), so keep each one short. The full story of each change is in
the git log and in the README.

## 0.2.0 — 2026-12-21

- One mode at a time: Desktop, Curved Display, Dozer Cab, Holo Room. Switch in the control center's top row, with ⇧1–⇧4 from any of them, or with ⌘1–⌘4 in the Mac's Mode menu.
- W: a curved display, one screen wrapped round you by a mountain lake; Standard, Wide and Ultrawide.
- The Holo Room (Y): a furnished hall above a valley, with trees, a pool and a fire, and a hologram table in it. Over the table: the live mine, in laser lines or as it is, or your 3D models.
- On its table each kind of machine has its colour and a tag; a board counts the pit's work live (loads out, trucks in line), and a truck's road is drawn before it.
- 3D models stand on a lit turntable there, can be cut open, and show the names of their parts.
- Reviews at the table: an assessed run played back on the hologram, a number where each point was lost (⇧G), and scenarios laid out round the machine and run there (⇧T). Space stops time, X draws on the ground.
- Your screens in the Holo Room (⇧Q): let down from the ceiling behind the table, to work with the hologram in view. They hang where you put them, apart from their places in the open workspace.
- The Holo Room is made ready a little at a time instead of freezing the picture, leaves out what is too small to see, and gives up detail before sharpness when frames come too slowly. D shows what each part of a frame takes.
- STL and PLY files open (they failed before), and stand upright.
- An installer for Windows (Setup.exe: Start menu, uninstall from Settings) and a disk image for macOS, made by `npm run package`.
- A first-run card: the version, where your trainees and settings are kept, the crash log; after an update, what's new.
- Trainees are kept in a file in the app's data folder (no longer in the window's browser storage), with a daily backup; the console backs them up to a file and imports them, combining logs, so they move between computers.
- A local crash log (errors.log, nothing uploaded); a window that crashes is reloaded by itself.
- Resolution follows the frame rate; the mine is compiled and its ground made ahead, so its first minute is smooth.
- The instructor watches the operator's view live, points into the cab and records clips.
- Pre-start walk-arounds on foot for the dozer, the truck and the excavator, counted in the assessed run.
- A 30 t excavator to drive and dig with, and its loading drill.
- Dozer drills for a safety berm, slot dozing and a ramp to grade.
- The dozer, the truck, the loader and the haul trucks sized to their class from spec sheets, with cabs, glass, worn paint, dusk and night lighting.
- Haul drill v2: edge dump, paddock dump, the queue at the loader, reverse spotting.
- Training: trainees, stages and sign-offs, a theory quiz, an after-action review, training records to print and sign.
- The mine runs in a phone-class browser (the neckband's) at a lighter quality; see docs/PORTING.md.

## 0.1.0

- The spatial desktop: your displays around you in the glasses, 3DoF and 6DoF, a panorama, Cinema.
- The Dozer Cab: a crawler dozer in an open-pit mine, an articulated truck, a wheel loader, an instructor's console.
