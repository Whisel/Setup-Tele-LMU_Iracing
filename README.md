# Setup-Tele-LMU_Iracing

A browser app that reads telemetry from **iRacing** and **Le Mans Ultimate (LMU)**, shows
where a lap was won or lost, and suggests setup changes aimed at lap time.

It runs entirely on your computer. Nothing is uploaded.

## What it does

| Tab | What you get |
|---|---|
| (recorder line) | Above the session list: what iRacing's telemetry recording is doing, with start and stop. Needs the program in `recorder/`. |
| Library | Your telemetry folders, sorted by sim, then car, then track. Opens a car and track the way you left it. |
| Lap comparison | Any number of laps overlaid: speed, pedals, steering, gear, RPM, G forces and each lap's running time difference to the reference lap, with every driven line on a map and a corner-by-corner table. Laps can come from different sessions at the same track. |
| Track map | The track drawn from your own position data, with the line coloured by speed, by throttle and brake, or by where each lap gains time. |
| Telemetry tables | Lap table, corner table, samples every 5–100 m, and tyre, brake and ride-height readings. Every table saves as CSV. |
| Setup advice | Findings from your fastest laps (balance by corner phase and speed, traction, locking, tyres, ride height, brakes, gearing), each with a confidence level, turned into specific changes to the setup that was on the car. Changes stay inside the car's known limits, and the tab shows whether your last setup change did what it was meant to. |
| Driving technique | What to change at each corner, in metres and km/h, against a quicker driver's lap or your own best pass, which corners vary most, how you apply and release the brake and pick up the throttle, and how to drive around each handling problem the setup advice found. |
| Baseline setup | A starting setup for a car and track. Before proposing anything it checks whether you already have a setup in progress for that car and track, and tells you to carry on from it if so. |
| Setups and differences | Every setup the app has seen, and a side-by-side table of how any two or more differ. |

## Library: your telemetry folders, sorted

Add a folder once with **Add a telemetry folder** (for example `Documents\iRacing\telemetry`
and Le Mans Ultimate's `UserData\Telemetry`; add as many as you like). The app then:

- **Indexes it.** It reads only the header of each recording to learn the sim, car, track
  and time, and keeps that index between visits. Setups found in the files go into the setup
  library. Nothing is copied or uploaded.
- **Sorts it.** The Library tab lists sim, then car, then track, with the number of runs,
  how many are new, when the car was last driven there and the best lap. **Runs** shows
  each recording; **Open** loads the combination.
- **Keeps it current.** New recordings are picked up when the app opens and whenever you
  come back to its window, so there is nothing to add by hand after a run. A file the sim is
  still writing is left for the next check.
- **Picks up where you left off.** For each car and track the app remembers which runs
  were open, which laps were overlaid, the reference lap and the tab. **Continue** on the
  Library tab reopens the last combination that way, and adds a run recorded since.

Opening a combination closes runs from other cars and tracks. Their history, setups and
what the app has learned stay in the library.

What the browser allows: Chrome and Edge can remember a folder. After the browser has been
restarted it may ask once to read the folder again, which takes one click (**Allow and
rescan**). Other browsers can read a folder for one visit only: the index is kept, but the
folder has to be picked again before a file can be opened. Single files can still be
dropped on the page in any browser.

## iRacing recorder: recording that starts and stops itself

`recorder/` holds a small program that runs next to iRacing on the same PC. With it, the
loop is: drive, get out of the car, and the run is already open in the app.

- **Starts recording for you.** In automatic mode it switches iRacing's disk telemetry on
  whenever the sim is running, so there is no Alt+L to remember. iRacing itself writes a
  file only while you are in the car and closes it when you get out.
- **Start, stop and split from the app.** The recorder line above the session list shows
  what is happening (waiting for iRacing, ready, recording, switched off) with **Start
  recording** / **Stop recording**, **New file**, and a **Record every run** tick box.
  Stopping by hand leaves it off until you start it again.
- **Opens the run when it is saved.** When the sim closes a file the app indexes the
  folder straight away and, with **Open a run when it is saved** ticked, opens that car and
  track with the new run added. This needs the telemetry folder in the Library.

Set it up once:

1. Double-click `recorder\Start-iRacing-Recorder.cmd` and leave its window open while you
   drive. It runs in the Windows PowerShell that comes with Windows 10 and 11, so there is
   nothing to install. To have it start with Windows, put a shortcut to it in the Startup
   folder (Win+R, `shell:startup`).
2. In the app, press **Turn on** on the recorder line.

To check it on your PC before trusting it with a session, run
`recorder\Start-iRacing-Recorder.cmd -SelfTest`. It runs 52 checks of its own logic and
web server in a couple of seconds, prints the PowerShell version it ran in, and touches
nothing in iRacing.

How it works, and what it does not do:

- It uses only what iRacing's SDK provides for add-on programs: it reads the telemetry
  memory the sim publishes, and sends the SDK's telemetry command (stop, start, restart),
  which is the same switch as Alt+L. It never writes to the sim's memory, files or
  settings.
- It talks to the app through a web server on this computer only (`127.0.0.1:8765`).
  Pages opened from disk or served from localhost may use it; other websites are refused.
  If you host the app somewhere, start the recorder with
  `-AllowOrigin https://your.site`. `-Port` changes the port, `-Manual` starts it
  without automatic recording.
- In automatic mode, pressing Alt+L to switch telemetry off will be undone within a few
  seconds. Use **Stop recording** in the app, or untick **Record every run**.
- Recordings add up: an hour of driving is several hundred megabytes at iRacing's
  default 60 Hz. The recorder does not delete anything.
- `Start-iRacing-Recorder.cmd -Simulate` runs it against a pretend sim, which is how the
  link to the app is tested.
- The launcher starts the script with `-ExecutionPolicy Bypass`, which applies to that one
  window only. On a PC where an administrator has locked the PowerShell execution policy,
  the script will be refused and that policy would have to allow it. Windows may also ask
  before running a `.cmd` file that was downloaded from the internet.
- iRacing only. Le Mans Ultimate has its own automatic recording setting in the game.

## Recorders that start with the simulator

You do not have to start a recorder by hand. A small watcher looks at the list of running
programs every three seconds:

- iRacing starts: the iRacing recorder starts. Le Mans Ultimate starts: the LMU lap
  recorder starts. Each runs in its own minimised window.
- The simulator closes: its recorder gets five seconds to save what it has, then it is
  stopped.
- A recorder that stops by itself while the simulator is still running is started again
  (at most once every 30 seconds).

Two ways to use it, both in the `recorder` folder:

- `Start-Recorders.cmd` starts the watcher now. Leave its window open (minimised is fine).
- `Install-AutoStart.cmd` adds a shortcut to your Windows Startup folder, so the watcher
  starts when you sign in. No administrator rights are needed. `Remove-AutoStart.cmd`
  takes the shortcut away again.

The watcher only reads the list of running programs. It looks for `iRacingSim64DX11`
(iRacing) and `Le Mans Ultimate` (LMU). `Start-Recorders.cmd -SelfTest` checks it on
your PC with a stand-in program.

## Le Mans Ultimate lap recorder

Le Mans Ultimate closes its own telemetry file when the session ends. To see laps
while the session is still on, run the lap recorder next to the game:

1. In the game: **Settings > Gameplay > Enable Plugins = On**, then restart the game.
2. Start `recorder/Start-LMU-Recorder.cmd` and leave its window open.
3. In the app, turn on the recorder link (top of the Library tab) and add the folder
   **Documents\\LMU live laps** to the Library once.

What happens then:

- The recorder reads the game's live data (the `LMU_Data` shared memory the game
  publishes) 50 times a second and keeps the laps of the current run in memory. It
  starts when the car leaves the pit lane.
- **When the game reports the car in the pits** (pit lane, garage, or back at the
  menus) the run is finished: its laps are written to a `.lmulaps` file and the app
  opens it a moment later. A run with no whole lap is dropped.
- The setup on the car is asked from the game's own local web service (read only), once
  when the run starts and again when it is saved. Two of the game's pages carry it
  (`/rest/garage/getPlayerGarageData` and `/rest/garage/UIScreen/CarSetupOverview`) and
  both are tried. If neither gives it, the run is saved without the setup, the recorder
  window says why ("did not answer", "answered with an error", "answered, but without
  setup values"), and the app shows the same reason next to the run. Setup advice is
  hidden for a run without a setup.
- "Save laps now" in the app saves the laps so far without waiting for the pits.
- These runs also carry the car's own forward and sideways velocity and yaw rate,
  which the game's `.duckdb` file does not, so **oversteer is measured** for them the
  same way as for iRacing (see "Understeer or oversteer").

Good to know:

- It uses the same port (8765) as the iRacing recorder, so run one of them at a time.
- Nothing is installed into the game and nothing is changed in it.
- `Start-LMU-Recorder.cmd -SelfTest` checks the script on your PC;
  `-DemoFile demo.lmulaps` writes a made-up three-lap run you can open in the app.
- The positions of the values in the game's memory were worked out from the layout in
  the game's plugin kit. The kit's header file is not part of this repository. A game
  update that changes the layout will need the recorder updated.
- Not yet tried against the game itself: see "Known limits".

## Tabs appear when they have something to show

- **Library** is always there.
- **Lap comparison, Track map, Telemetry tables, Driving technique** appear once a
  session is open.
- **Setup advice** appears when the open session has a setup. A run without one (for
  example an LMU lap-recorder run saved while the game did not answer) does not show it.
- **Baseline setup** and **Setups and differences** appear once at least one setup is
  known, from a recording or a setup file.

If the tab you were on is no longer there, the app moves to Lap comparison, or to the
Library when no session is open.

## Sessions: a stack, grouped by weather

With two or more sessions loaded, the sidebar shows one button, "Sessions · 5", with the
active session's card on top of a stack. Press the button and every session is listed,
grouped under its weather ("Dry (4)", "Wet (1)"), in the order they were driven inside each
group. Choosing a session makes it active and closes the list; Escape closes it too. Each
card leads with the date and the time the recording started (in your computer's time zone),
then the track, car, weather, file, setup name and best lap.

## Weather

Every session carries a weather record, read from the recording:

| | iRacing (`.ibt`) | Le Mans Ultimate (`.duckdb`) | The app's LMU recorder (`.lmulaps`) |
| :- | :- | :- | :- |
| Air temperature | yes, through the run | yes, through the run | one figure for the run |
| Track surface temperature | yes, through the run | yes, through the run | one figure for the run |
| How wet the track is | yes (`TrackWetness`) | yes (`Minimum Path Wetness`) | not recorded |
| Rain | yes (`Precipitation`, "declared wet") | no | not recorded |
| Sky, wind, humidity | yes | sky and wind | no |

Readings are taken from the start of the first timed lap to the end of the last. The label
comes from how wet the track was at the start, at the end and in between:

| Start | End | Label |
| :- | :- | :- |
| dry | dry, never wet in between | Dry |
| wet | wet | Wet |
| wet | dry | Wet to dry |
| dry | wet | Dry to wet |
| dry | dry, wet at some point | Mixed |
| no wetness reading | | Not recorded (LMU), or Dry when iRacing shows no rain and the track was not declared wet |

"Wet" starts at iRacing's "very lightly wet"; "mostly dry" counts as dry. The label is never
guessed from cloud cover or temperature. A card shows it with the temperatures:
`Dry · air 21 °C · track 36 °C`, and the Setup advice tab repeats it beside the run.

**A wet run and a dry run are not compared for lap time.** The lap record, "you are quicker
than before you moved it" and "Did the last change work?" only use runs in the same kind of
weather; when the run before was in different weather the tab says so and gives no verdict.

## Other cars: tow and traffic

A lap driven behind another car is not a clean measure of the setup, so each lap is
labelled from the recording and the lap times the app compares leave those laps out.

- **What is read.** Every iRacing `.ibt` has `CarDistAhead`: the distance along the track to
  the nearest car ahead. Divided by your speed it is the time gap. The recording does not
  say which car it is, or whether you are lapping it.
- **The labels.** *Tow*: within 1 s of the car ahead on a tenth or more of the lap's
  full-throttle straights. *Following*: within 1 s on a quarter or more of its cornering.
  *Traffic*: less than either, but not none. Everything else is clear. Laps in Offline
  Testing and Lone Qualify are always clear (in Lone Qualify the channel reports cars that
  are not on your track).
- **Where you see it.** A tag on the lap in the lap list and on its lap chip, with the shares
  in the tooltip; "best 44.584 (following)" on the Setup advice tab when the best lap was
  not clear; and how many of the analysed laps were in traffic.
- **What it changes.** The typical lap and its scatter, which is what "quicker than the run
  before" and the lap record rest on, leave out laps in a tow or following when the run has
  at least three other laps. So do the clean laps used for fuel, tyre wear and the lap-time
  cost of a problem. With fewer than three other laps every lap is kept, and when half or
  more of them were in traffic the comparison says so and counts as weak evidence.
- **What it does not change.** The best lap stays the best lap. The findings (balance,
  locking, wheelspin) are still measured on the fastest laps, traffic or not: on the
  owner's recordings cornering was no different when following, and leaving those laps out
  halved the evidence in the runs it touched.

Where the 1 s comes from: on the owner's FF1600 recordings the car gains about 0.13 to
0.17 m/s² under full throttle within 1 s of the car ahead and nothing measurable beyond it
(two separate computations agree). The SF23 showed a larger gain out to about
1.5 s on few files; the other cars had too little close running to measure. On these
recordings a lap in a tow was not quicker and a lap spent following was not slower, so the
labels say where the car was, not that the lap was helped or hurt.

## Overlaying laps

The lap list shows every lap in the file. When a session opens, its **three fastest** laps
are overlaid (fewer if it has fewer). To change that:

- **Show** picks the fastest 1, 2, 3, 5 or 10, or all of them, in one go. It replaces the
  laps from this session and leaves laps from other sessions alone. When you have ticked
  your own mix it reads "your pick".
- **Tick a lap** (or click anywhere on its row) to add it or take it off.
- **Fastest first / In lap order** sorts the list. The choice is remembered.
- **Clear** takes every lap off.

Every overlaid lap gets a letter and a colour that it keeps until you remove it. One lap is the **reference** (the **Ref** button): time differences
and the corner table are measured against it, and you can change it at any time without
the other laps changing colour.

The first eight laps have their own colour. Laps beyond that are drawn in grey, because
more colours than that cannot be told apart reliably; point at a lap in the bar above the
charts to pick it out in the traces and on the map. The Telemetry tables tab shows the
reference lap and the next overlaid lap; all laps appear in the Lap comparison tab.

## The track in 3D

On the **Track map** tab, switch **Flat map** to **3D**. The reference lap is drawn as a
line in space with a wall standing on it: its height is the pedal. Brake is the red part
from the road up; throttle is the green part stacked on top. A braking peak is a tall red
fin before a corner, and mid-corner throttle is a green wall that starts at or after the
apex. It is a different way to look at the lap, not a replay.

- **Moving around.** Drag to turn the view, right-drag or Shift-drag to move it, scroll to
  zoom. Click the line to turn around that point; double-click or **Reset view** to start
  again; **From above** looks straight down. With the view selected, the arrow keys turn it
  and + and − zoom.
- **Linked to the traces.** The speed, throttle and brake traces of every overlaid lap sit
  below the view. Moving over either one shows the same point in both, with the values
  in the panel on the right.
- **Wall height** sets how tall a full pedal is drawn; **Steepness** exaggerates the hills
  (twice as steep by default), so small climbs and drops can be seen.
- **Height data.** iRacing files carry the car's altitude, and runs from the LMU lap
  recorder carry the game's own height. Le Mans Ultimate's own `.duckdb` recording has
  none, so those laps are drawn flat and the view says so.
- **What it is not.** There is no circuit model: the files do not say where the track
  edges are, so the view shows the line you drove on a plain ground. Perspective also
  makes near walls look taller than far ones; read exact values from the traces.

It is drawn on the page's ordinary canvas with no 3D library (a full redraw takes about
4 ms for a 4.7 km lap), so it works from a double-clicked `index.html` like the rest of
the app.

## One map per track

Corners used to be found again in every file, from the cornering force on its best lap. On the
owner's recordings the corner count changed from run to run at 12 of 14 tracks, so "C7" in one
run could be another corner in the next. Now each track has one stored map.

- **Stored by track name.** The map is kept on this device (browser storage) under the sim and
  the track name with its layout. The length has to agree within 1%, and in iRacing the track id
  too, or the run gets a map of its own.
- **The same for every lap and run.** Opening a run at a known track looks the map up instead of
  finding corners again. Every run there gets the same corners, the same length and the same
  zero point for position, so laps from different files line up by distance and on the map.
- **Built from curvature.** Speed and cornering force give the road's curvature, which depends on
  the track and far less on the lap. The median of up to 12 laps within 5% of the best is used. A corner is a
  bend tighter than 350 m radius, at least 15 m long, turning at least 12 degrees; bends the
  same way less than 25 m apart are one corner.
- **It settles at three laps.** A map from one or two laps is replaced by the first run with
  more, and open runs are brought up to date. After that it stays as it is until you rebuild it.
- **Slow, medium or fast is kept per car**, from that car's slowest speed in each corner, so a
  corner does not change group because one lap was slower.
- **Where to see it.** Library, "Track maps on this device": outline, corners, length, each car's
  slowest speeds, search, and Rebuild (or Forget when no run there is open). Maps are part of the
  library export; an import never replaces a map you have.

Checked on the owner's 137 recordings (25 December 2026): 14 tracks, 14 maps, in driven and in
reverse order. Paths from two runs lay a median 1.7 m apart before (6.6 m at worst; 10.4 m in
reverse order) and 0.6 m after (1.2 m at worst), which is the driven line itself. Looking a map
up takes about 3 ms.

Limits:

- **The numbers are the app's own.** iRacing states a turn count, shown beside the map. It is the
  same at 3 of 14 tracks (Mugello, Montreal, Okayama Short); elsewhere the app joins double
  corners and leaves out gentle bends (Le Mans: 27 against 38). An equal count is not equal
  numbering: the Montreal hairpin is C11 here and turn 10 officially, because the app counts a
  kink before it.
- **The first run with three laps decides the map.** Built from another run, it can have a corner
  more or less at a few tracks (Sebring 17 to 19). On one device it stays the same.
- **Records of closed runs keep the corners they were made with.** Records from before
  25 December 2026 are not compared finding for finding with new ones; load those runs again.
- **Le Mans Ultimate has no track id**, so name and length are the only check. The maps have
  not been run on a real recording from it yet.

## Ground strikes on the map

On the Track map tab, "Colour the line by" has "Ground strikes on this run" for any recording
with ride-height channels. It shows where the car touches the ground, how often, what the car
was doing, and whether that points to a car that is too low or one that is too soft.

- **The line** of the reference lap is coloured clear, close (within 4 mm of the mark), at the
  ground, or over a kerb or paint. "End" picks the front, the rear or either.
- **Dots** mark the places where it happens on two or more laps of the run, larger when on more
  laps, coloured by what the place points to.
- **The table** lists up to eight places: which end, where (metres, and the corner), speed, what
  the car was doing (over a kerb, over a bump, braking, cornering, on the straight), on how many
  laps, and what it points to. Places on the same share of laps are ordered by the time spent
  under the mark.
- **The readout** at the cursor adds the front and rear height.
- On the Setup advice tab, each "close to the ground" finding has "Show where on the map".

How a strike is found:

- **The middle of the axle, not the lowest wheel.** The mark is on the mean of the left and
  right ride-height channel. One wheel reading low in a fast corner is roll, and in the
  recordings it carries no extra load.
- **The mark differs by car.** Where the load on the car shows that the floor is carrying
  weight: Super Formula SF23 front under 5 mm, rear under 2 mm; Super Formula Lights front under
  0 mm with left and right within 8 mm. Any other car or axle uses 0 mm with left and right
  within 8 mm, and the panel says "by the channel alone for this car".
- **Kerbs are told apart.** iRacing's surface-material channel says when the car is on paint or a
  rumble strip (codes from the SDK header, linked in `js/analysis/ground.js`). A reading under the
  mark within 0.15 s of one is "over a kerb or paint": the line, not the setup. A recording
  without that channel says so.
- **Found on the raw samples.** A strike lasts one or two samples at 60 Hz. The 1 m lap grid
  loses about a tenth of them.
- **What the car was doing**, first that applies: over a kerb; over a bump (the axle fell faster
  than in 99% of the run's samples on asphalt); braking (brake over 20% and more than 0.5 g);
  cornering (1 g or more); on the straight (at 80% of top speed or more); other.
- **Too low or too soft.** The platform is the car's usual height at that speed (the median
  within 10 km/h, on asphalt). When the platform is itself within 4 mm of the mark, the place
  reads "too low": raise that end, or hold it up with the third spring. When the platform has
  more room and the car fell through it, it reads "too soft": stiffer springs, more bump damping
  or packers.

Checked on the owner's 137 recordings (21 December 2026):

- Measured by Opus 5.6, built by Opus 5.6 to a written design, counts recomputed by the
  coordinator: SF23 at Montreal, 23 November 21:43, 27 laps: 874 front and 1,127 rear strikes,
  37.55 s and 46.58 s under the mark, the same from three separate scripts.
- Repeating strikes on asphalt: SF23 in 25 of 25 runs (about 1.6 to 1.7 s per lap under the
  mark), Super Formula Lights in 6 of 17. The Formula Ford (52 runs), F4, Valkyrie, R8 and 718:
  none.
- The Montreal rear place at 2,450 to 2,475 m is found on every lap of all seven runs.
- The advice is unchanged: the offered changes are identical on all 109 runs.

Limits:

- **The marks rest on a load balance, not on a contact channel.** No channel records the floor
  touching. Confidence is medium for the SF23 front and the SF Lights front (three runs at the
  Nürburgring), low for the SF23 rear at Montreal. No other car in the recordings strikes, so
  the default mark is untested on a car that does.
- **Too low against too soft is not confirmed by the owner's runs.** In 16 pairs of runs with the
  setup untouched the strikes moved as much as when a height or a spring was changed, and the
  4 mm line between the two is the "close" band, not a measured figure. One case cuts across
  the split: on the SF Lights at the Nürburgring a front third spring from 0 to 60 N/mm ended
  strikes that read "too low". The panel says the split is not confirmed.
- **The "close to the ground" finding still counts the lowest wheel under 4 mm.** It is raised
  for all 17 SF Lights runs, 11 of which have no repeating strike by the measure above. The
  panel says so when the two differ. The finding feeds the advice, so changing it is a change to
  the advice and was not part of this work.
- **Le Mans Ultimate is read the same way but has not been run on a real recording**, and its
  files do not say where the kerbs are.
- Found on the way and not changed: the SF23's front shock channels have another name
  (`LFSHshockDefl`), so its shock travel is not read; the centre ride-height channel
  (`CFSRrideHeight`) is requested and not used.

## Running it

1. Download or clone this repository.
2. Open `index.html` in Chrome or Edge. No install and no build step.
3. Drop telemetry files onto the page, or use **Choose files**.

The first time you open an LMU recording, the app downloads the DuckDB engine (about
35 MB) from the jsDelivr CDN so it can read LMU's database format; the browser caches it
afterwards. iRacing files need no internet at all. To run LMU files fully offline, see
`vendor/duckdb/README.md`.

The app is a plain static site, so it can also be served by GitHub Pages or any web server.

## Getting telemetry out of the sims

**iRacing.** Turn on telemetry recording while in the car (Alt+L unless you have changed
the key). Each time you get in the car a new `.ibt` file is written to
`Documents\iRacing\telemetry`. The file contains the telemetry and the setup that was on
the car.

**Le Mans Ultimate (version 1.2 or later).** Turn on telemetry recording in the game's
gameplay settings (automatic recording, or bind the record key). Each session is written
as a `.duckdb` file to `Le Mans Ultimate\UserData\Telemetry`. The file contains the
telemetry and the setup that was on the car.

**Setups on their own.** LMU setup files (`.svm`, in `UserData\player\Settings\<track>`)
can be dropped in directly. Adding the folder to the Library reads the setup out of every
`.svm`, `.ibt` and `.duckdb` file in it without loading the telemetry, which is the quickest
way to fill the setup library. The values in an iRacing `.sto` file are encrypted and this app
does not read or write them; load an `.ibt` recorded with that setup instead, which carries every
one of them (see "What iRacing's setup files hold"). Telemetry recording is off until you press Alt+L, and the telemetry folder
does not exist until the first recording.

## How the setup advice works

The advice does not know which car you are driving. It applies general racing-car
engineering rules to what the telemetry shows, then looks for the matching setting in the
setup that was on the car.

- **Balance.** In gentle cornering, steering follows road curvature and lateral load in a
  straight-line way. The app fits that relationship from your laps, then measures how far
  your steering departs from it near the grip limit: more lock than expected means the
  front is sliding (understeer), less lock or opposite lock means the rear is (oversteer).
  This is split by corner phase (entry, middle, exit) and corner speed (slow, medium,
  fast), because the fix for a slow-corner problem is mechanical and the fix for a
  fast-corner problem is usually aerodynamic.
- **Other checks**, used when the file has the channel: wheel speeds (locking, wheelspin),
  traction-control activity, throttle lifts on exit, tyre temperature spread across the
  tread, ride height, brake temperatures, and the gearing (see "Gearing").
- **A locked wheel is a brake-balance matter only when the axle locks.** Both wheels of an
  axle slowing, or one in a straight line, counts as locking. One wheel slowing while the
  car is turning in is the inside, unloaded wheel: it is reported as a note and does not
  ask for a brake-bias change.
- **Suggestions** are ordered most useful first. Where the sim stores a setting as a step
  number (most LMU settings), the app tells you how many steps to move rather than
  inventing a value.
- **When a change cannot be made, the app looks for another way to get the same effect.**
  A setting the car does not have, or one already at the end of its range, is skipped and
  the nearest equivalent is used instead: for example, if the rear anti-roll bar is
  already disconnected, the app stiffens the front bar, or softens the rear springs,
  rather than asking for a softer rear bar. What was skipped, and why, is listed under the
  suggestions.
- **Contesting a change.** Every suggestion has **Contest this change**. Pick a reason:
  you do not want the trade-off, you tried it and it did not help, you tried it and it
  made the car worse, or the car cannot do it. The change is taken out and the next way to
  get the same effect is offered in its place, marked as the alternative to what you
  contested. You can contest the alternative too. When no setup route is left for a
  problem, the app says so and shows the driving-side options instead. Contested changes
  are remembered per car (at every track), apply to the baseline as well, are listed under
  the suggestions with **Allow again**, and are included in the library export. Each
  change in a proposed baseline has its own **Contest** link; a change that only existed
  to balance a contested one (front aero trimmed to match a smaller rear wing) is dropped
  with it.
- **"Not possible on this car".** This is the fourth reason in the contest menu. LMU reports each setting's range, so the app knows its
  limits. iRacing does not, so there the app only knows a limit when the value itself says
  so (a bar that reads "Disconnected", a setting at zero) or when it is built in: a
  differential's friction plates (also called clutch plates or friction faces) are never taken
  below 2. If the app still suggests something the garage will not allow, choose **Not
  possible on this car** for that suggestion. The app records the current value as the
  limit in that direction for that car, stops suggesting the change, and re-plans around
  it. The limit is tied to the value: if "cannot go below 2" is recorded and a later setup
  has 4, a reduction is offered again. Limits can be removed from the list under the
  suggestions, and they are included in the library export.
- **Wings and flaps.** Which end of the car a wing or flap belongs to is read from its own
  name ("Front flap angle", "RWSetting") or, when the name does not say, from the garage
  section it sits in: on the Super Formula SF23 the front wing is "Front aero / Flap
  angle" and the rear is "Rear aero / Wing angle". The main element at each end is the
  one the advice moves. Gurneys, wickers, beam wings, flap types and aero packages are
  fixed choices, so the advice leaves them alone, but a change to any of them between
  two runs is picked up and judged on lap time like a wing change.

## Understeer or oversteer: how the balance is read

- **Oversteer is measured, not averaged (iRacing).** iRacing logs the car's forward and
  sideways velocity and its yaw rate. From those the app works out the slip angle of the
  rear axle, and from the steering the slip angle of the front. A moment counts as the
  rear letting go when the rear is far beyond the angle it normally works at (1.8 times,
  or 2.5° more), or when it is at a bigger slip angle than the front **and** either the
  driver is on opposite lock or the rear is clearly past its normal angle: 1.3 times with
  the throttle on, 1.5 times on the brakes or with both pedals released. Oversteer is
  reported from how often that happens near the limit in each part of the corner ("rear
  lets go for 16% of the time near the limit, repeats in C5, C12"), so a car that steps
  out and is caught shows up even when most of the corner is tidy.
- **Turning the car in is not a slide, and neither is a spinning inside wheel.** Until
  16 December 2026 the rear at a bigger slip angle than the front counted by itself. On
  the owner's FF1600 that read a fifth of every slow-corner entry at Winton, more than
  half at Okayama, and a third of every slow-corner exit there as the rear sliding, with
  the rear at its normal 5 to 6° and no opposite lock, while he reported nothing but
  understeer and the steering showed 30 to 40% more lock than the car needs mid-corner.
  Where the two numbers come from, on his 92 recordings: on the brakes or off the pedals,
  a moment with the rear under 1.5 times its normal angle is followed by opposite lock or
  a rear far past normal within 0.6 s in 13 to 23% of cases on the FF1600 and 10 to 30%
  on the other cars; from 1.5 times up it is 31 to 50%. With the throttle on, the FF1600's
  moments have the rear at 0.95 to 1.18 times normal and the rear wheels spinning (the
  inside wheel of an open differential); on the cars with a locking differential they
  have it at 1.3 to 1.9 times, and those are still counted.
- **Why this was changed.** The earlier reading compared the driver's steering with what
  a gentle corner needs and took the middle value. A slide that is caught lasts a
  fraction of a second, so the middle value never saw it, while holding the car at the
  limit mid-corner always takes more lock than the gentle-corner line. The result was
  "understeer" on cars that were loose, and changes that made them looser. On a public
  recording of a prototype whose rear slides for 46% of slow-corner exits, the old
  reading led with "soften the front bar, move brake bias rearward, take off rear wing,
  stiffen the rear bar"; the current one leads with traction control and rear toe-in
  (see the next section for why not the rear bar).
- **The bigger problem in a part of the corner comes first.** When the rear lets go on
  the brakes, off the pedals or at steady throttle **in the same part of the corner and
  the same corners as a push, and at least as severely**, the push is ranked below it and
  marked "after the rear is settled", and only front-end changes that do not take load or
  stability from the rear are offered for it (front camber, toe, pressures, dampers, front
  wing). Otherwise the push keeps its weight and is cured from the front axle (bar and
  springs included), and nothing offered for it, a take-back included, may take grip from
  the rear. Until 16 December 2026 any loose-rear finding anywhere in the corner pushed
  every understeer finding down and last in the advice.
- **A rear that comes round when you lift follows the push.** Through the middle or on
  the way out of corners where the front pushes more than the rear slides, a slide with
  both pedals released is the driver lifting to make a pushing car turn: cure the push
  first. On the way in it stays a problem of its own.
- **Wheelspin follows a push in the same corners.** When at least half of the rear
  wheelspin (or of the corners you lift out of) is in corners that push on the way in or
  through the middle, it counts at 0.6 of its weight and says so: a front that pushes
  leaves steering on when the power goes down.
- **Changes your own laps argue against go last.** A change tagged "against your lap
  record" (you moved it the other way and the laps did not get slower) is listed with the
  changes that have not worked on this car, not among the first choices.
- **A rear that only steps out on the throttle does not.** See the next section.
- **Le Mans Ultimate, and files without those channels.** The older steering-only reading
  is still used there, so treat an "understeer" finding on a car that feels loose with
  suspicion and contest the change.

## Keeping one fix from causing the next problem

Following the advice run after run used to walk a car into understeer: a slide on exit
was answered with a softer rear bar, the slide was still there next run (because it came
from the throttle), so the bar was softened again, and any understeer earlier in the corner
was held back "until the rear is settled". Three checks now stop that.

**1. Why the rear slides.** Every moment the rear lets go is filed by what the driver's
feet were doing: on the throttle, on the brakes, or off both pedals. On the three real
iRacing recordings used to check this (a Ligier JS P320, a BMW M Hybrid V8 and an FIA F4),
88–100% of the sliding on the exit of slow and medium corners was above half throttle,
with the rear wheels turning over 4% faster than the fronts in 85–100% of it; none of it
was off the throttle. That is power oversteer: the tyres are asked for cornering and
drive at once.

- The finding says so: "It starts on the throttle: 100% of it is with the throttle on. A
  slide typically begins at 75% throttle with 21% of the corner's steering still on."
- **Or change the driving** is shown under the changes, with what to do from the seat.
- The changes offered for it are the ones that act only under power: traction control,
  rear slow bump damping, rear toe-in, the power side of the differential, rear camber
  and pressure. The rear bar and springs come last in that list.
- Exit oversteer on the throttle, wheelspin and a busy traction control are the same
  problem measured three ways. They used to add up, which is what pushed "soften the rear
  bar" to the top. They now count once.
- **Understeer earlier in the corner comes first** on such a car, and is cured from the
  front axle alone (front bar and springs included). A driver waiting on a front that
  pushes still has steering on when the power goes down, and that is what turns the car.
  Ross Bentley describes exactly this ("the understeer is a car problem, and the oversteer
  was caused by the driver"), and HP Academy's alignment notes list exit oversteer as often
  the result of entry or mid-corner understeer.
- A slide on the brakes or as the driver lifts is answered with what acts off the
  throttle (brake bias, engine braking, the coast side of the differential, rear rebound),
  even when it carries on to the middle of the corner.

**2. Where a setting acts.** Bars and springs decide how the load is shared between the
axles for as long as the car is cornering, so they move the balance in every part of the
corner. Dampers only act while the car is still rolling or pitching: the way in and the
way out. Brake bias and engine braking act on the way in. The app holds this as a small
table (`SHIFT` in `js/analysis/advisor.js`) and checks every change against the balance
measured in the other parts of the corner:

- **Harm lowers the rank.** The harm is the size of the problem it adds to, times how much of
  the change acts there. A change's score is multiplied by 1 minus harm over the size of the
  problem it cures, and among the usual answers the one that costs least comes first. One that
  gives back more than 70% of what it cures is never a first choice.
- From 0.4 of the problem it cures the harm is said on the change ("Side effect") and the
  change is not ticked by default.
- **Three things are still left out on purpose**, and listed with the reason ("Soften the rear
  anti-roll bar: would add understeer mid-corner, where the front already pushes (+41%), and
  that is the bigger problem"): from the same 0.4, a change that adds to a problem bigger than
  the one it cures, or to anything you said you felt; and always one that harms at least as
  much as it cures.
- A floor that hits the ground or a locking wheel still has to be fixed, so those changes
  are kept and the side effect is shown on them instead. They are not ticked by default.
- If you want a left-out change anyway, add it as your own idea: it is weighed against
  what it costs and listed as yours.

**3. What has already been tried.** From the sessions in the library (same car, same
track, in the order they were driven) the app works out how each setting has moved:

- The same change is **not offered a third time in a row** when the problem it is for has
  not shrunk by a third since before the first. The next route is offered instead.
- A usual answer that takes an earlier change back is **marked as such** when the part of the
  corner it pushes on has got worse since ("Rear anti-roll bar went from 4 to 2, and since then
  mid-corner understeer has gone from +10% to +41%"). It wins a close call and nothing more.
- For a slide that starts with the driver's feet, **three steps without it shrinking** end
  the setup changes for it: the app says the car is not what causes it and gives the
  driving advice instead.

On the P320 recording the advice went from "raise traction control, soften the rear bar,
add front camber" to "soften the front bar, raise traction control", with the rear bar
left out for the reason above. In the test suite a simulated driver who always gets on the
throttle too early follows the ticked changes run after run: the front bar is softened
twice (the push mid-corner goes from 63% to nothing), traction control raised twice, rear
toe once, and on the fourth run the app stops changing the car.

## What iRacing's setup files hold

Looked at on 27 December 2026: 34 setup files for 14 cars from the owner's `setups` folder.

| Part | Content |
| :- | :- |
| 16 bytes | Four numbers: the version (3), the length, the size of the block, the size of the notes |
| The block | The setup values, encrypted: always a multiple of 16 bytes, no 16-byte piece repeated in 4,627 |
| The notes | Plain text (UTF-16): iRacing's own setup notes for that car, in every file but two bought ones |

The encryption is left alone. It is also not needed: the setup in an `.ibt` carries every garage
value by name. The notes are what was new. They cover ten cars and were compared with iRacing's
manuals and with the 177 recorded setups before anything was used, because **they are not always
right**: the Ray FF1600's say positive pushrod clicks lower the car, and in the owner's setups a
higher pushrod offset went with a higher car every time.

What changed because of them, and because of going through every setting on nine cars by name:

- **Settings read as the wrong thing.** The SF23's rear third spring (written `RdSpringRate`) was
  advised together with the corner springs, 37 times in 139 runs. A splitter height was taken for
  a front wing, and heave dampers for corner dampers.
- **Settings read the wrong way round.** On a differential ramp a lower angle locks more, so
  "increase lock" is a lower coast or drive angle, and the change now says so. A bump-rubber gap
  is the same: a smaller gap adds support.
- **Friction plates are their own setting.** More plates lock more in both directions: more
  understeer off the throttle, more oversteer on it (the notes for GT3 cars, and the manuals for
  the Super Formula Lights and the SF23). Exit understeer is answered with more plates, not fewer.
  For the drive ramp alone iRacing's two manuals disagree, so it stays a late option.
- **Bar positions are read**: "P3" is one softer than "P4", "2-3" is softer than "2-4", and
  "3-3" is stiffer than "2-5" because the two blades work in series and the softer one decides.
  On the Porsche 911 Cup (992.2) the numbers are not in order of stiffness, so the order comes
  from the notes. Arm lengths written "Position 2" are not read: the manual contradicts itself.
- **The front heave spring moves the aero balance.** A stiffer one holds the nose up at speed,
  which adds understeer there. That now counts as a side effect when it is offered for a front
  that touches the ground, and a softer one is a late option for understeer in fast corners, held
  back while the front is close to the ground.
- **Preload** is an option for a rear that steps out on entry.
- **Ride height names the control.** iRacing's ride height is a result, not a setting. The change
  says which control to turn and which way, and by how much once three pairs of your setups that
  differ only in that control agree: 1 mm of pushrod moved the SF23 by 1.00 mm and the front of
  the Ray by 0.45 mm.
- **Lower tyre pressure is not offered below the lowest you have run** on that car, once three
  different setups sit at that same lowest value. It had been offered 116 times in 139 runs at
  the lowest pressure ever used, 27 times as the first change on the Ray, for which the notes
  advise that very pressure. iRacing does not publish a minimum for these cars, so this says "may
  be the garage minimum". One run at a lower pressure lifts it, and so does your own idea.
- **Wheelspin is not answered with the whole corner.** A softer rear bar or softer rear springs
  act on the way in and in the middle too. Where the car already pushes there, they are left out
  with that reason and the driving advice stands; elsewhere only one of the two is offered.

Checked on 177 recordings (139 usable, 30 of them recorded after the earlier rules
were written), before and after:

| | Before | After |
| :- | :- | :- |
| Changes under Do next, per run | 1.6 | 1.5 |
| Lower tyre pressure under Do next | 52, first 36 times | 3, first once |
| Changes offered that push a car already understeering | 76 | 61 |
| A change under Do next is in the other half's first three | 76% | 72% |
| Offered changes against the stopwatch, right and wrong | 83 and 36 | 81 and 32 |
| Changes you made, read by the app | 647 | 682 |

- **It is not shown to be quicker.** The stopwatch score is the same within chance. On the new
  tracks the advice was right 28 times and wrong 9 before and after, and doing the opposite of it
  was followed by a faster run more often still, because a driver gets faster run by run.
- **It is a little less steady**, because a suggestion that was the same every time, and could not
  be carried out, is gone.
- **Assumptions that remain:** that more millimetres on the Ray's bar arm is stiffer, and that
  blades work in series. Le Mans Ultimate files were not available for this check.

## Wings and ride height: when an aero change is not offered

More front wing moves the aero balance forward, which cures understeer at speed. It does
that only while the conditions below hold, so the app checks them before it offers an aero
change. A change that fails one moves to "Not offered, and why" with the reason.

- **That end of the car is not already on the ground.** More downforce pushes the car
  lower. At a critical height the front wing or the floor stalls, front downforce stops
  rising, and the car pushes more, not less.
  - Lowering an end that has a "close to the ground" finding is never offered, whatever the
    size of the finding.
  - Adding wing at that end ("Add front downforce" for the front, "Add rear wing" for the
    rear) is not offered when the finding is at its full size (under 4 mm for 2.4% of the
    lap or more) or when you reported the car bottoming. Below that it is offered, and the
    cost line carries the warning. The reason for the two levels is under "Checked" below.
  - The same holds for taking back an earlier change, for one more step of a change your
    lap times rewarded, and for your own idea under "Try one anyway", which is marked "try"
    with the reason.
  - Lowering the other end is never offered as the answer to a "close to the ground"
    finding.
- **The opposite of a held wing change is not offered either.** When "Add rear wing" is held
  because the rear is on the ground, "Take off rear wing" is not offered for a smaller
  finding: the balance still asks for the wing, and it is only waiting. Raising that end is
  still offered.
- **The car does not push as much in slow corners.** Downforce does little at low speed.
  When the understeer in slow corners (under 100 km/h) is at least 0.67 of what it is in the
  faster ones in the same part of the corner, or it is found in all corners, or you report
  feeling it in slow corners, the cause is mechanical. No wing change is offered for it, nor
  more rake as an aero answer in fast corners, and the mechanical changes stand alone. The
  count of corners where you lift on exit is not a measure of slow-corner understeer and is
  left out. The baseline builder applies the same test to a car's recurring tendencies.
- **A finding held this way is not called a dead end.** "No setup route left: drive around
  it" is not shown for a finding whose usual answers are waiting on one of these conditions:
  the route is to fix the condition first.
- **What the change costs is said.** The cost line reads: more drag, the front runs lower
  under the load, and little changes in slow corners.

A front made stiff enough to carry more wing gives up grip in slow corners. The app does not
measure that, so it is in the cost line only.

The ride-height channel is height above the ground. On the Super Formula SF23 at Watkins
Glen the garage front height was 22.1 mm and the channel's median was 14.2 mm at 120 to
180 km/h, 11.7 mm at 180 to 240 and 8.8 mm above 240: it falls as the load rises, as ground
clearance does. Readings below zero are short compressions at the same places each lap. An
earlier version of this rule ignored a "close to the ground" finding when the lowest reading
was more than 2 mm below zero; that was wrong and is removed.

Sources, read 21 December 2026 (the first three in full, the fourth from its abstract):

- Newbon, Sims-Williams and Dominy, "Aerodynamic Analysis of Grand Prix Cars Operating in
  Wake Flows", SAE 2017: too little front downforce gives understeer at speed; nose-down
  pitch moves the balance forward. https://durham-repository.worktribe.com/OutputFile/1374051
- Gary Anderson in The Race, 2 September 2020: a front wing pushed to its critical height
  stalls, and stiffening the car to prevent it adds low-speed understeer.
  https://www.the-race.com/formula-1/gary-anderson-what-renault-should-do-about-its-downforce-oddity.md
- James Allison (Mercedes) in Autosport, 9 September 2024: springs stiff enough for peak
  downforce cost performance at low speed.
  https://www.autosport.com/f1/news/from-red-bulls-monster-to-ferraris-high-speed-bouncing-whats-behind-f1s-car-balance-problems/10652642/
- University of Southampton wind-tunnel study of rake on a body with a diffuser: downforce
  rises as the gap closes only down to a critical height. https://eprints.soton.ac.uk/509221/

Checked on the owner's 109 runs (21 December 2026), against the code before the change:

- Why a wing is held only at the full size of the finding. The owner added front and rear
  wing together four times with that end close to the ground for 0.6 to 1.5% of the lap.
  The lap fell every time (0.13 to 0.84%, fuel-adjusted) and the "close to the ground"
  finding grew every time (for example from 0.44 to 0.69 of full size). So more wing does
  push the car lower, as the sources say, but at that level it paid. A first version that
  held the wing for any such finding scored 3 right and 14 wrong on the Watkins Glen series
  against 9 and 18 before; it was replaced. No run adds wing from a full-size finding, so
  that level rests on the sources alone.
- 43 runs have a "close to the ground" finding, 25 of them at full size. Before, 17 changes
  were offered that lower a low end or add wing at an end on the ground; now none is.
- The offered list changed in 11 runs: 5 in the Super Formula SF23, 4 in the Super Formula
  Lights, 2 in the F4. "Add front downforce" is offered 10 times, down from 14; a lower ride
  height 22, down from 37; a higher one 84, up from 76; "Add rear wing" 7, as before.
- Reasons given: on the ground 34 times (rear height 10, front height 4, front wing 8, rear
  wing 12); the opposite of a held change 11; as much understeer in slow corners 5, all in
  the F4.
- "No setup route left" is shown for 149 findings, down from 159, and for none it was not
  shown for before.
- `tools/replay.js` over the six series of winged cars: where the advice took a side on a
  change the owner then made, it was right 34 times and wrong 37, against 37 and 41 before.
  That is no real difference: the stopwatch neither supports nor contradicts these
  conditions.
- The Formula Ford, which has no wings, is unchanged in all 52 runs.

Limits:

- These conditions say when an aero change is unlikely to do what the rule expects. The
  owner always moved the front and rear wings together, so his runs cannot show what the
  front wing does alone.
- Holding "Add rear wing" for a rear on the ground follows from the same load reasoning as
  the front; the sources above describe the front and the floor, not the rear wing by name.
- The rake condition did not act on any of the 109 runs.
- The slow-corner test is applied to understeer only. Oversteer in fast corners beside equal
  oversteer in slow ones still gets "Add rear wing": the sources read are about the front,
  and the owner's request was about front wing and understeer.
- "Slow" is a fixed 100 km/h. On a high-downforce car a 95 km/h corner still has some aero
  load, which is why the cost line says "little" and not "nothing".

## Fuel, tyre wear, and race or qualifying

The Setup advice tab asks what the setup is for:

- **A race run** draws the advice from clean laps across the whole run (up to 12, spread
  from the first to the last), and checks every change against both ends of the run: a
  change that cures a push on a full tank but loosens the rear on the last laps is left
  out, with the reason.
- **Qualifying** draws it from your fastest laps, as before. Problems that only show on a
  full tank are marked and count half.

A recording with at least eight clean laps over which the fuel drops by a quarter or more
starts on *A race run*; anything shorter starts on *Qualifying* (and *A race run* is greyed
out, with the reason). Your choice is kept per car.

**Fuel and tyre wear** (a panel on the same tab) shows:

- fuel used per lap, and how many laps the fuel in the setup lasts;
- tyre wear per lap for each tyre and which axle wears faster. Le Mans Ultimate records
  wear all the time; iRacing only when the car stops in its pit box, so it needs a stop
  after the run;
- the start of the run against the end: balance in each part of the corner and speed
  band, how often the rear slides, peak grip, ride height in the car's lowest moments (the
  height it is under for 0.5% of the lap, not one sample) and average lap time.

Tyre age is counted from the last time fresh tyres went on (the tread left goes back up),
not from the last pass through the pit lane. Where a recording cannot tell, each run is
taken to start on fresh tyres. A finding is tied to one end of the run only when what it
measures really differs between the ends, not when it crosses its threshold by a hair.

Within one run the fuel burns off while the tyres wear, so a recording cannot say how much
of a change comes from each. The panel says so, and labels the two groups "start of the
run" and "end of the run". Where the tyres are the same age in both (separate runs on
different fuel loads), it labels them "full tank" and "light tank" instead. If one axle
wears much faster and its end of the car gives up as the run goes on, it says the two fit.

Findings and changes that only show at one end of the run carry a tag ("For late in the
run (light tank, older tyres)"). When those are brake bias or traction control, the panel
suggests changing them from the cockpit during the run instead of in the garage. When the
car rides lower on a full tank, it reminds you to set ride heights for the heaviest fuel
you will run.

On the real recordings: the BMW M Hybrid V8 at Sebring goes from +52% mid-corner push at
the start of a 14-lap run to −39% on slow-corner exits at the end, with rear sliding rising
in every part of the corner; the race advice (as it was before 25 December 2026) left out
every change that would loosen the rear and tagged the brake-bias change as for late in the run. The F4 at Tsukuba (pit wear
readings) wears its left tyres faster than its right ones. The LMU file has the live wear
(fronts 1.4 times as fast as the rears) but only four clean laps, too few to compare.

## Car limits

A suggestion is never allowed to take a setting past what the car allows, and a setting
that is already outside the limit is the first thing the app tells you to fix.

- **Le Mans Ultimate.** Every recording carries the allowed range of every setting, so
  limits are known for any LMU car with nothing to maintain.
- **iRacing.** iRacing does not put ranges in its telemetry. The app carries a table
  (`js/data/car-limits.js`) of limits taken from
  [iRacing's per-car user manuals](https://www.iracing.com/resources/user-manuals/):
  legal ride-height windows, spring-rate ranges, and the click ranges of anti-roll bars,
  dampers, traction control, ABS and wings, for 44 cars. Each entry links the manual it
  came from, and the Setup advice tab shows the limits in force for the loaded car.
  A limit that only applies at one circuit (the 70 mm minimum ride height for GT3 cars on
  the Nürburgring Nordschleife) is only applied there.
- **Reported by a driver.** A limit that is real but not in a manual is marked as such.
  The Super Formula Lights front ride height (no more than 20 mm) is one.
- **A limit that depends on another setting.** On the Super Formula SF23 the only limit is
  the front flap angle, and how high it can go depends on the rear wing angle: at 18.5 deg
  of rear wing the flap stops at 24 deg (reported by a driver). The app keeps such a limit
  as points, one per rear wing angle. It applies the limit at a recorded angle, draws a
  straight line between two recorded angles (shown as an estimate), and assumes nothing
  outside them: there the Limits panel says the limit is not known yet. When the garage
  stops you at another rear wing angle, choose **Not possible on this car** on the
  suggestion, or enter the value under "Limits for the …"; it is stored for that rear
  wing angle. A suggestion to change the rear wing on this car carries a note that the
  front flap limit moves with it.
- **Your own limits.** Under "Limits for the …" on the Setup advice tab, pick a setting,
  choose "cannot go above" or "cannot go below" and enter the value. It is stored per car,
  applies to the same setting on both sides of the car, takes effect immediately in the
  advice and the baseline, and replaces a built-in limit for that setting if the built-in
  one is wrong or out of date.

When the usual step would cross a limit, the step is shortened to land on it ("Raise the
front ride height to 20 mm, the limit for this car"). At the limit the change is not
offered and the app uses the next route to the same effect.

The manuals are uneven: some state every range, some state none, and iRacing can change a
car at any season build. A car or setting with no entry simply has no known limit. To add
one permanently, add a line to `js/data/car-limits.js`; the format is described at the
top of that file.

## Driving technique

The Driving technique tab is about the driver, not the car. It has two parts.

**Measured from your laps** (timed laps within 5% of your best):

- **Against a quicker driver's lap**, when you have added one (next section): what to change
  at each corner, in metres and km/h, ranked by the time it is worth.
- **Against your own quickest pass**, when you have not: the same instructions, with your own
  best pass through that corner as the target. The app no longer says "copy your quicker lap".
- **Repeatability.** Which corners vary most from lap to lap. Until laps repeat, a setup
  change worth a tenth cannot be told apart from normal variation.
- **Braking.** How long you take to reach peak pressure in big stops, whether you finish
  braking before turning in, and whether you release the pedal abruptly.
- **Throttle.** Picking it up early and waiting on part throttle, and going back off it
  after applying it.
- **Steering.** Repeated corrections inside a corner.

There is no "you coast too much" advice any more. All six quick laps it was checked on spend 5
to 9.5% of the lap on neither pedal, two of them more than the owner, and the old rule fired
on every one. The slow brake build-up rule stays: the quick laps reach peak pressure in 0.11
to 0.29 s and none of them sets it off.

**Driving around what the car is doing.** For every handling finding there is a short list
of what to try from the seat: for entry understeer, slow the car more and trail the brake;
for exit oversteer, squeeze the throttle and take a gear higher; and so on. Use these when
a setup change did not do what was expected, when the setting you need is at its limit, or
in a fixed-setup series.

## A quicker lap to aim at

Add a lap from Garage 61 and the Driving technique tab measures you against it: "C7–C8: carry 22
km/h more through C7, brake 14 m later. 134 km/h in the middle of C7, not 112. Build up to it, a
few km/h each lap. Brake about 100 m before C7, not 115 m. Same on 12 of 12 laps."

**Getting one.** On Garage 61 open the lap list for your car and track, open the menu beside
Analyze and choose Export to CSV, then drop the file on the app. Pick a lap on the fixed setup
if there is one, so the car is the same as yours. The app never contacts Garage 61. The laps
stay in this browser: they are left out of a library export and never go into this repository.

**Which lap is used.** The quickest one that is at the same track, in the same car, quicker than
your best and within 8% of it, for a dry run. The track is matched by position on the road, not
by name. Car names have to be the same, or one of three pairs that Garage 61 and iRacing spell
differently; for any other the app asks first. A file whose name states another lap time than the
lap inside is refused (one of the first seven was the Montreal lap saved under a Silverstone
name), and so is one that covers less than 97% of the lap.

**How the comparison works** (`js/analysis/coach.js`)

- The lap is cut at each slow point of the quicker lap, from the lift for that corner to the
  lift for the next, so the time a better exit gains down the straight counts for the corner.
- What the car does by itself is taken out first. Where both cars are flat out and not cornering,
  the app compares how hard each accelerates at the same speed, straight by straight. At least two
  straights and three quarters of them have to agree, or it counts as nothing. Between laps of one
  run it reads over 0.2 s in 4 of 333 pairs; where push to pass differed it had the right sign in
  33 of 45 and never the wrong one.
- What is left is the time in the corner. The instruction is picked by where it was lost: on the
  way in, off the slowest point, or down the following straight.
- The brake point is where the stop reaches 20% of its peak pressure, not the first touch. Full
  throttle is where it stays full for 1.5 s, not the first stab. A lift after that, where the
  quicker lap has none, is its own instruction: "stay flat through C6".
- In linked corners the speed through the corner before the slowest one is checked too.
- Only differences that matter are named: 5 m of brake point, 2 km/h at the slowest point, 8 m of
  full throttle, or a corner the quicker lap takes without lifting. With three or more laps, a
  difference on fewer than half of them is left out. Big steps say to build up to them.

**Push to pass.** The Super Formula SF23 laps on Garage 61 had it on for the whole lap. In the
owner's recordings it is unlimited in practice, not available in qualifying and 200 s in a race,
and outside races it was used for 8 seconds in all. The app states what the car gained on the
straights and keeps it out of the time to find.

**What was checked.** Six laps, and the owner's 17 dry runs at those tracks with five or more
clean laps. Inside a run, on the corners the app gives advice for, was the corner quicker on laps
that did more of what it says? The control asks the same of the rest of the lap.

| Instruction | Quicker corner | Control |
| :- | :- | :- |
| Carry more speed at the slowest point | 57 of 78 | 33 of 78 |
| Carry more speed through a linked corner | 10 of 11 | 6 of 11 |
| Full throttle earlier | 21 of 29 | 12 of 29 |
| Brake later | 17 of 28 | 14 of 28 |

So speed can be rated high; throttle and braking are medium at most. Part of the speed result is
arithmetic, since a slow point driven faster takes less time. "Coast less", "brake harder" and
"do not brake" did not go with time, so they are not given.

**Limits.** The file holds no fuel load, track temperature or setup. A target from one lap shows
what one driver did, not the only way. The times are what the difference is worth, not what the
next lap will gain. The gain on the straights also holds wind and tows, not only the car. Where a
corner starts can move by up to 8 m with the runs loaded, so distances are rounded to 5 m. Speeds
are in km/h whatever unit is chosen.

## Your line through each corner

The app works out a reference line for each corner from your own driving and tells you where
this run differs from it in a way that costs time.

- **The reference: your quickest passes.** For each corner, the three quickest passes across
  the runs you have loaded for that car and track. Each pass is judged against its own run's
  typical time through that corner, so a run with a better setup or less fuel does not supply
  all three. Laps in a tow or following another car are left out. A corner needs 15 passes,
  and a reference that has stopped moving, before anything is said about it; until then the
  table shows "9 of 15 passes".
- **What it tells you.** Where you are slower at the slowest point of a corner (by 1 m/s or
  more), or on a tighter arc (by 10% or more), than your quickest passes on more than half of
  this run's passes: "C7: carry more speed through the middle. Your quickest passes there are
  5 km/h faster at the slowest point. You were slower there on 23 of 34 passes this run."
  These join "On the next lap" on the Driving technique tab, ranked by what your own quick
  passes are worth in seconds.
- **Beside the setup advice.** On the Setup advice tab the same items can appear under "Or
  change the driving", and a setup change aimed at the same kind of corner carries one line:
  "Line: you also carry less speed through the middle than your quickest passes at C7." The
  setup changes themselves, their order and their weight do not change.
- **The table.** Driving technique → "Your line, corner by corner": every corner, with this
  run's speed at the slowest point, arc, and any difference of 1 m or more across the road at
  turn-in, the apex or the exit.
- **On the map.** Track map → tick "Your quickest passes" to draw the reference over the lap.

Why it says so little about where the car is across the road: on the owner's recordings (40
corners, 30 to 77 passes each) a quicker pass had more speed at its slowest point in 21
corners and a wider arc in 10 of the 11 where the arc showed anything. Where the car sat
across the road at turn-in, apex or exit mostly did not go with time, and a wider exit went
with slower passes in 7 of 9 corners. The driver's own lap-to-lap scatter across the road is
about 0.5 m, so nothing under 1 m is shown, and position alone is never turned into
something to do. The recordings also cannot tell "drove a different line" from "the car
would not hold the line", so no line difference is blamed on the setup.

**A computed ideal line is not shown.** One was built (the line of least curvature inside
the known road: the road you have used in iRacing, the real track edges in Le Mans Ultimate)
and then checked against the driver's own quickest passes. It had a tighter smallest radius
than those passes at 3 of 6 corners at Tsukuba, 5 of 8 at Oran Park and 5 to 7 of 11 at
Fuji. Least curvature over a whole lap trades one corner against the next and knows nothing
about what the car can do, so calling it the ideal line would send a driver to a slower
line. The solver stays in `js/analysis/line.js`, tested, for when there is a lap-time model
to drive it: a speed profile from the car's own measured grip, braking and power limits.

## Lap time is the yardstick

The goal is a faster lap, so that is what every change is measured against.

- **Pace profile.** Each session's best lap is kept as the time taken over every 10 m,
  tagged with what the car was doing there: straight, braking, slow corner (under
  100 km/h), medium corner or fast corner (over 160 km/h), plus the top speed.
- **Where the lap moved.** Two runs of the same car and track are laid over each other:
  "straights -0.31 s, fast corners +0.08 s, top speed +6 km/h". The zones come from the
  earlier lap, so both are measured over the same pieces of track.
- **Each change is judged where it acts.** Wing: straights, fast corners and braking.
  Brakes: braking. Differential and traction control: slow and medium corners and the
  straight after them. Springs, bars, dampers, geometry and pressures: every corner, the
  braking into it and the straight out of it. When the wing was changed in the same run,
  time on the straights is credited to the wing.
- **Result = time.** Helped means faster where the change acts; worse means slower. A
  handling problem that got smaller without the lap getting faster is reported as exactly
  that, not as having helped, and it is not held against the change either.
- **A wing change is a pace change.** Unless it answers a handling problem found in the
  earlier run, or you say otherwise, taking wing off is read as "top speed and time on
  the straights" and judged on the trade: what the straights gained against what the
  fast corners and braking lost.
- **The wing level gets its own entry, below the measured problems.** Every wing level run at this
  track is kept with its lap time against the others. On a slower level it offers the step
  back toward the fastest one ("Wing 3 was 0.47 s a lap faster than 1 here"). On the
  fastest level it offers one more step the same way only while the other side is
  untried; once it is slower both ways it offers nothing. Where the wing has never been
  changed here, half the lap or more is on the straights and the rear is stable in fast
  corners, it offers one step less as an experiment.

What to keep in mind: this compares one best lap with another, so a better-driven lap or
a cooler track shows up as time gained too. Time is counted where it shows on the track,
and a slow corner costs time on the straight after it as well as in the corner. Sessions
loaded before this was added have no pace profile until their file is opened again; they
are judged on overall lap time as before.

## What you felt, and what you want to try

At the top of the **Setup advice** tab, note for each run:

- **How the car felt**: understeer, oversteer or balanced (corner entry, mid-corner or exit;
  slow, medium, fast or all corners; a little or a lot), fronts locking, the rear locking or
  stepping out under braking, wheelspin on exit, bottoming out, or that it felt good.
- **Changes you want to try**: a setting, which way, and what it is for (one of the things
  you felt, lap time, or just trying it).

How the advice uses them:

- **Your feel comes first where it disagrees.** If you felt oversteer where the telemetry
  reads understeer (or the car felt balanced there), the telemetry reading is set aside and
  listed as such. Where both agree, the problem counts for more. What you felt that the
  telemetry did not show is added.
- **Each idea gets a verdict**: *Good idea*, *Worth one run*, *Held back* or *Not possible*,
  with the reason. It is checked against the rules, the car's limits, the other problems on
  the car (does it make one of them worse, and does that matter more?) and what happened when
  it was made on this car before. A held-back idea names the app's own answer instead.
- **Ideas are ranked with the app's changes.** A sound idea the app also suggests is marked
  *Your idea*, ticked and moved up; one it does not suggest is added. Where the app wanted the
  opposite and that change works against what you felt, your idea replaces it. App changes
  that work against what you felt move down the list.
- **Learning.** When the next run's setup contains your idea, it is judged against the reason
  you gave, by what you note after that run. That is why it pays to note how the car felt
  after every run, including "felt good". Notes are kept per run in this browser and are
  included in the library export.

What you felt counts a quarter more than a reading only the telemetry made. The app cannot
check your feel; if a note is wrong, remove it and the advice changes with it.

## Learning from your sessions

Every session you load leaves a short record in the library: the balance in each corner
phase, the findings, typical lap time and which setup was on the car. No raw telemetry is
kept. The app uses those records in three ways.

- **Did the last change work?** When the run before this one (same car, same track) used a
  different setup, every changed setting is treated as an experiment and shown as one row:
  - **What it was for.** Your reason, when you noted the change as your idea (see "What you
    felt, and what you want to try"); otherwise the app's reading from its rules (the change
    is a usual answer to something measured or felt in the earlier run). The app no longer
    asks about each change.
  - **Got**: how that measure moved. A problem you felt is judged by what you noted after
    the next run (gone, less, the same, more, or now the other way); that comes before the
    telemetry. Without a note, the telemetry decides.
  - **Result**: helped, no clear difference, or worse.
  - **What the app makes of it** when the expectation was missed:
    - right direction but too small
    - this setting does not drive the problem on this car (the next kind of setting is named)
    - it went the wrong way
    - your laps show a driving habit that produces the same problem
    - the problem got smaller but the lap did not get faster, so it was not what was costing time
- **Unexpected gains.** When a problem got better and nothing was aimed at it, the change
  is credited.
- **What your runs have taught the app about this car.** The current understanding in
  plain sentences, each with a confidence level: what works and by how much, what does not,
  what was newly learned, and what a single change was worth in lap time.
- **History only breaks ties.** See the next section.
- **Recurring problems shape the baseline.** A balance problem seen in two or more earlier
  sessions with a car is leaned against when a new baseline is built.

The more before-and-after pairs the library holds, the more the order of suggestions
reflects your car where the rules call it close. To get evidence that counts, change
one or two things at a time and keep loading the files, including runs where nothing
changed.

What this cannot do: lap time also moves with track temperature, fuel, tyre wear and
practice, so one comparison is weak evidence, and when several settings change at once the
app cannot tell which one did what. It says so on the page when that applies. What it
learns is limited to what it can measure: which change moved which problem, in which
direction, and whether one step was enough. It does not model the car, and it only knows
why you changed something if the rules explain it or you noted it as your idea.

## History only breaks ties

Since 25 December 2026 (owner's decision) earlier runs do not add, remove or re-score a change.
What is wrong on the car now decides; history only orders changes that are a close call.

- **A close call** is changes of the same standing whose scores are within 0.1. Among those, one
  with a good record goes first and one with a bad record last, tagged "Close call: placed by your
  own runs". The record is still said beside every change it concerns.
- **Only runs with at most two setup changes count.** With more, nobody can say which one did what.
- **Taking an earlier change back** is marked as such when it is one of the usual answers to what
  is wrong now. It is no longer offered for its own sake.

Three things from earlier runs still act, because they stop the app going in circles:

- a change made twice in a row for a problem that has not shrunk is not offered a third time for it;
- three or more changes spent on a slide that starts with your feet end in driving advice;
- a rear-wing experiment for lap time follows from the wing levels you have already tried. It is
  never a first choice.

Why. In a test on the owner's 109 runs, history changed the first suggestion in 59% of them, on
230 verdicts of which 3 came from a run with a single change. The next verdict on the same change
and problem agreed with the record 58% of the time. After the change, on the same runs:

| | Before | After |
| :- | :- | :- |
| First suggestion changed by history | 59% | 18% |
| A top-three setting reversed from one run to the next, setup changed between | 27% | 9% |
| The same between two halves of one run | 15% | 8% |
| The first suggestion agrees between two halves of one run | 41% | 37% |
| Advice against the stopwatch, right and wrong | 68 and 60 | 64 and 55 |

So the advice turns round less. It is not shown to be quicker (53% right before, 54% after), and it
is no steadier between two halves of one run: that comes from few laps and from the side-effect
check. The next section is about those.

## A change has to hold up with any one lap left out

Most runs are short, and one lap can decide the pick. So the app repeats the analysis and the
advice once for each lap it used, with that lap left out.

- A change among the first three stays under **Do next** only if it is among the first three
  every time. The others go to **Needs more laps**, closed, right below.
- With one lap nothing can be checked, and the app says so and asks for more laps on the same
  setup. It also says so when no change holds up.
- Your own ideas and settings outside the rules are always shown.
- Under six laps a line says how many laps the changes rest on. Six, because in the test below
  that is where surviving meant most.
- A long run takes a few seconds; the page shows how far it is and stays usable.

Together with the softer side-effect check (see "Keeping one fix from causing the next problem"),
on the owner's 109 runs, 71 of which could be split into two halves of alternate laps
(25 December 2026):

| | Before | After |
| :- | :- | :- |
| A change under Do next is in the other half's first three | 48% | 70% |
| The first change under Do next agrees between the halves (58 of 71 show one in both) | 37% | 60% |
| Do next reverses a setting from one run to the next | 6% | 1% |
| Changes under Do next, per run | 3.0 | 1.5 |
| Runs with nothing under Do next | 0 | 16, eight of them with one lap |
| Changes offered that add to a bigger problem than they cure | 3 | 3 |
| Offered changes against the stopwatch, right and wrong | 63 and 55 | 63 and 55 |

What that does and does not show:

- **Most of the gain comes from showing fewer changes and from the softer check.** The old advice
  cut to the same number of changes reaches 55%; the new advice cut to the same number by rank
  alone reaches 67%. Leaving laps out adds the last three points, which is within chance. What it
  does add is a reason for how many to show, run by run.
- **By laps used:** 35 of 39 surviving changes came back with six laps or more, 26 of 42 with
  three, 76 of 116 with two. There were only four with four or five laps.
- **The whole list is no steadier**: its first change agrees between the halves in 38% of runs,
  from 37%.
- **Steadier is not quicker.** The changes under Do next are right 15 times and wrong 14.
- A first version of the softer check scored one point higher and offered 62 changes that added to
  a bigger problem, and 74 that added to something felt when feel notes were tried on every run.
  That is what the check was made to prevent, so those stay out.

## How the advice is laid out

Both advice tabs follow ten rules for writing that a person can act on, taken from the
[i-have-adhd](https://github.com/ayghri/i-have-adhd) skill: lead with the next action, number
the steps, end on one next action, keep tangents a click away, say where things stand, give
times in figures, make a gain visible, state a problem as its cause and its fix, cap what is
shown first, and no preamble.

**Setup advice**, top to bottom:

1. One strip: race or qualifying, which run this is at the track, best and typical lap, the
   weather, and what the last change did in one sentence ("Quicker than the run before:
   typical lap 0.31 s down", or "Same pace as the run before", with what you changed).
2. **Do next**: at most three numbered changes. Each leads with the action, written as the
   setting and its new value where that can be worked out (`Brake bias: 57.0% → 57.5%`),
   then one line for what it fixes and at most one caveat. "More" under a change holds how it
   works, what it costs, every other note, and "Contest this change". Changes that hang on a
   single lap sit under "Needs more laps (n)", further ones under "More changes (n)".
3. One closing line: save the ticked changes, drive 6 or more clean laps (with the minutes that
   takes at your pace), load the run.
4. **Or change the driving**: at most two things to do from the seat.
5. Everything else in closed sections that say what is inside and how many: "Not offered, and
   why" (left out on purpose, no setup route left, contested, marked not possible), "What the
   telemetry shows", "Did the last change work? Full detail", what the app has learned, fuel
   and tyre wear, the car's limits, and how the result was worked out. "What you felt, and
   what you want to try" opens from one line: "Felt something different, or want to try a
   change of your own?"

**Driving technique** has the same shape: the laps compared and the lap you are aiming at, "On the
next lap" with at most three things to try, each leading with the action and what it is worth
in seconds, one closing line, then "Driving around the car", "Tyre temperatures" and "How these
are measured" closed. Nothing shown before the change was removed; it is one click away.

Each finding carries a confidence level:

- **High**: measured directly on three or more laps (for example wheel speeds), or a
  steering-based finding that tyre temperatures agree with.
- **Medium**: steering-based balance over three or more laps.
- **Low**: based on one or two laps, or on a general threshold that varies by car (tyre
  temperature spread, ride height, brake temperature).

Treat every suggestion as something to test: change one or two things, drive three to
five clean laps, load the new file and compare.

## The three-run plan

The owner's requirement is that the setup changes reach their end within three runs at a
track, with the stopwatch deciding, and a goal of 3.0 s off the lap by run 3. The owner's own
recordings support one part of that, and this section says which.

A **visit** is the runs with one car at one track with no gap over three hours; runs in other
weather are not counted. The strip at the top of Setup advice says where you are:
`Three-run plan: run 2 of 3 this visit · 0.49 s of the 3.0 s goal`. The gain is run 1's
typical lap minus the typical lap of the quickest run of the visit so far.

One block above **Do next** carries the rest, and is left out when it has nothing to say:

- **Set before the next run**: settings this car ended up moving the same way on every one of
  three or more earlier visits, each set to the middle of the values it had on the quickest run
  of those visits (`Front ride height: 56.0 mm → 52.3 mm`), with the tracks and values
  underneath. It comes from your own quickest runs, not from this run's telemetry. Brakes,
  wings, gearing, tyre pressures and driver aids are set for the track and are never carried.
  A change in the list below on a setting the package sets moves to "Not offered, and why".
- **A setting you have moved on this visit is yours.** Once a setting has differed from run 1
  in any run of the visit, the package stops offering it, whichever way you moved it and even
  if you put it back.
- **From run 2: the quickest run so far** (the lowest typical lap of the visit, marked when it
  came from fewer than three laps near its best), and how far this run is from it with the
  fuel allowed for, against the scatter between two runs. It is a fact to weigh, not an
  instruction.

What it was checked on (the owner's 137 recordings: 109 runs with a timed lap, 16 visits,
18 December 2026):

- **The package.** For each Formula Ford visit with three or more earlier ones, the package was
  built from the earlier visits only and compared with where that visit ended. Two visits
  produced a package, of the same four settings (front and rear ride height, front toe, rear
  anti-roll bar): 8 items, all 8 the way the driver ended up moving them, 7 closer to the end
  value (a rear bar went past it). Over every run of those visits: 26 right, none wrong. That
  was 8 of the 26 settings the driver ended up moving.
- **Three rules that came from that check.** With two earlier visits one item was wrong, so
  three is the minimum. Without "a setting you have moved is yours" the package pulled 9
  settings the wrong way on later runs. Brake bias agreed on three visits and was wrong on the
  fourth, which is why brakes are not carried.
- **Why nothing is sized from the balance reading.** Between two runs with a setup change, the
  rule table's prediction of which way the steering index would move was right about half the
  time (97 of 187 readings where it predicted a clear move; correlation -0.04 over 264). So a
  change is not sized or corrected from that reading.
- **Why there is no list of settings to put back.** One was built (after run 2 if it was
  slower, and from run 3 back to the quickest run's setup) and taken out after an independent
  review on the same recordings. Of 160 such items, 92 pointed toward where the visit ended and
  68 away; 10 of 22 lists left out a changed setting the app cannot read; 39 ordinary
  suggestions shown under them said the opposite; and no second run was slower than the first
  by more than the scatter in 15 visits.
- **The 3.0 s goal.** 2 of 11 visits with three or more runs dropped 3.0 s by run 3, both after
  a one-lap first run. The median drop by run 3 was 0.66 s, about half of what the visit gained
  in the end.

Limits:

- **The plan does not reach a final setup in three runs.** It makes the opening move larger
  where the car's record supports it. Springs, dampers and cambers ended in different places at
  different tracks, and nothing the app measures sizes them.
- **The package can be wrong.** Leaving one earlier visit out, the Winton package was 17 right
  and 1 wrong (front springs 31 → 39 N/mm, where the driver ended at 26). Only the two ride
  heights, front toe and the rear bar held under every variation tried.
- **One car, one driver.** Only the Formula Ford has enough visits (six). "The setup you were
  quickest on" is usually the last of a visit, when the driver also knew the track best.
- **One run against another is weak evidence.** Only 4 of 93 consecutive runs had an untouched
  setup; their typical laps moved 0.01 to 0.42 s, and three of the four include a one-lap run.
- Not tried on Le Mans Ultimate setups, which store most settings as a step number.

## How the baseline works

For the chosen sim, car and track, the app looks through its library in this order:

1. A setup you have already used for this car at this track. If there is one, the app
   says so and recommends continuing from it. You can still ask for a new baseline.
2. A setup of yours for the same car at another track, to be adapted.
3. The sim's own baseline for the car, to be adapted. A setup counts as the sim baseline
   if its name contains "baseline", "default" or "fixed", or if you mark it as such.

The new baseline is the starting setup plus a small number of changes driven by the track
(share of the lap at full throttle, mix of slow and fast corners, bumpiness, all measured
from telemetry when the app has seen the track, or chosen by you), by whether you prefer a
stable or a lively car, and by balance problems that keep appearing in your earlier
sessions with that car. The result is saved next to the sim baseline so the differences
can be seen in **Setups and differences**. With nothing to react to, the baseline is the
starting setup and the app says so.

## Where your data is kept

Setups and a short summary of each session (track, car, best lap, track character,
findings) are stored in the browser's own storage on this computer, per browser. Raw
telemetry is never stored; drop the file again to see its traces. Use **Export library**
and **Import library** in the Setups tab to back the library up or move it to another
browser or computer.

## Tyre temperatures

**On the track map.** Choose *Tyre temperature* under "Colour the line by", then a tyre or
*Hottest at each point*. Blue is the cold side, grey is normal, red is the hot side, each in
two steps. Moving over the line shows all four tyres at that point, for every overlaid lap.

The two sims record tyre temperatures differently, so the colours mean different things:

- **iRacing** records the tread surface (inner, middle, outer) all the way round the lap.
  It swings hard: 10–30 °C up in a corner and down again on the straight. On the real
  files checked, the on-track surface average read 20–35 °C under the carcass readings
  iRacing takes in the pits, so holding it to a window would show every tyre as cold. On
  the map each tyre is instead compared with its own average over the lap: red is where
  that tyre heats up. Whether the tyres are in their window comes from the pit readings
  (below).
- **Le Mans Ultimate** records temperatures that move slowly and sit within a few degrees
  of the carcass, so the map compares them with the window directly. They are too smooth
  to show short spikes.

**On the Driving technique tab**, the *Tyre temperatures* panel has:

- **The working window for the car.** The app uses, in this order: the window you set for
  the car, a published window for the car or class, and a general guide of 80–100 °C. The
  panel says which one is in use. The window you set is kept with the car's limits and goes
  into the export; in LMU the pit menu shows the ideal temperature for each compound.

  Published windows were searched for in December 2026, for every class in both sims:

  | Sim | Car or class | Default | Why |
  | :- | :- | :- | :- |
  | LMU | LMP3 | 85–95 °C | [Studio 397's LMP3 Quick Setup Guide](https://lemansultimate.com/?p=3955) (22 December 2025) gives this window for the Ligier and the Ginetta. It does not name a compound or say which temperature it means. |
  | LMU | Hypercar, LMP2, LMGT3, GTE | 80–100 °C, general guide | No published figure found. The game holds an optimal temperature for the fitted tyre in its shared memory (`mOptimalTemp`, with the compound, in the wheel data the recorder already reads); recording it would give the exact figure per car and compound. Not built: it is a recorder change that cannot be tested here. |
  | iRacing | GT3 | 80–100 °C, general guide | Coaching sites give 80–90 °C ([Coach Dave Academy](https://coachdaveacademy.com/tutorials/understanding-tire-pressures-in-iracing/), last updated April 2025) and 85–105 °C ([SimRacingCockpit](https://simracingcockpit.gg/the-science-of-tyre-warming-in-iracing-testing-shows-braking-beats-weaving/), October 2025). They disagree, and both are for readings on track, not the pit readings the app judges by. |
  | iRacing | every other car | 80–100 °C, general guide | No published figure found. Nine iRacing manuals were opened (among them the Audi R8 GT3, Porsche 718 GT4, Super Formula Lights and SF23); none states a target temperature, only how to compare the readings with each other. |

  For scale, the pit readings in the owner's own recordings: Ray FF1600 62–89 °C (median 74,
  19 runs), Super Formula Lights 71–83 °C (median 76, 8 runs), SF23 65–104 °C (median 92,
  18 runs), Aston Martin Valkyrie 88–94 °C (2 runs). These are what the tyres reached, not
  what is optimal, and are not used as defaults.
- **Against the window.** LMU: each tyre's average over the analysed laps and the share of
  the lap spent under, in and over the window. iRacing: the carcass readings taken in the
  pits after the run, per edge, against the window. Stop in your pit box after a run so
  iRacing takes them; without them the app says it cannot tell.
- **Where the tyres heat up most.** Corners where one tyre gets much hotter than it does in
  that tyre's other corners (iRacing), or goes over the window (LMU), seen on at least half
  of the analysed laps. Each comes with when it happens (braking, mid-corner or on the way
  out, from where the temperature climbs fastest), a driving tip, and a link that opens the
  map on that tyre.
- **Warming up.** For each run (a run starts when the car leaves the pits or is reset):
  the lap on which all four tyres came in, which tyre was last, and any laps within 3% of
  your best before then. In LMU "came in" means reached the window; in iRacing it means
  reached the temperature the tyre settles at on that run, because the surface reading
  cannot be held to the window. The lap-by-lap averages are under *Tyre temperature lap by
  lap*.
- **Warm-up routine.** Built from those runs: brake hard into every corner on the out lap
  and keep good speed between corners; extra work for whichever axle comes in last; the
  lap of a run to start pushing from; and how to check the result (pit menu in LMU, pit
  box readings in iRacing). The braking advice follows a back-to-back iRacing test
  (simracingcockpit.gg) in which heavy braking warmed the tyres more than weaving and
  stop-and-go did not help.

If both tyres on an axle sit under or over the window, the setup advice gets a *tyres below
/ above their window* finding, answered with the brake ducts (hotter brakes pass a little
heat into the wheel and tyre). It is low confidence with the general window and medium with
one you set.

The camber and pressure checks (inner versus outer edge, middle versus edges) are written
for carcass readings. For iRacing they now use the pit readings after the run instead of
the last value in the file; with no pit reading they are left out rather than guessed.

## Your lap times are weighed against the rules

Three checks sit between a measured problem and a suggested change. Each exists because a
general setup rule can be wrong for a particular car: a low-powered car with an open
differential is quick when it is kept turning with a little slide, and "curing" that slide
can make it slower.

- **Does it cost time on these laps?** For every balance finding the app compares your own
  clean laps corner by corner: is the corner slower on the laps where the car understeered
  or slid more there? Fuel load is taken out first. The finding is then tagged:
  *costs time* (ranked up), *no link to lap time* (ranked down), or *not shown to cost
  time*, when the laps with more of it are the quicker ones. Cures for the last kind stay in
  the list but go last, are not ticked, and say "only if it is hard to drive". The slide is
  also protected less by the side-effect check, so it stops blocking changes elsewhere. If
  you say you felt it under "What you felt", it is treated as a problem like any other. The
  test needs six clean laps; with fewer the finding is ranked as before.
- **Which way have you been going, and what did the stopwatch say?** At each track the app
  follows every setting you move from run to run and compares this run with the run before
  the move began (typical lap, fuel taken out).
  - Quicker by more than your laps vary, and the run in which you made the move was not
    itself a slower one: a suggestion to turn it round says so ("against your lap record", with
    the figures) and loses a close call.
  - Quicker, but by less than your laps vary: it is tagged "your own direction" and loses a
    close call too.
  - Not quicker, or more than two settings differ since then: nothing is said.
- **What followed each change you made, over all your runs?** Every change between two runs
  of the same car is kept with what the lap time did next, whatever the change was for, when
  at most two settings changed. A change made alone counts one; made with one other, a half. The
  typical lap has to move by more than the usual lap-to-lap scatter, and a gain only counts
  when it beats the best typical lap you had already set at that track (quicker than a poor
  run before it is getting back to where you were, not a gain).
  A loss likewise only counts when the run is slower than your usual pace there, not merely
  slower than one very good run.
  - Counts adding up to one or more are said beside the change and decide a close call. No change
    is left out or added because of them.
  - The latest result counts most: once a step in one direction is followed by slower laps,
    that direction no longer counts as having paid. When both directions paid (you were
    still finding time), the record says nothing and the rules stand.
  - Wing and gearing records count only at the track they were made at.
- **Fuel between runs.** A lighter car is quicker whatever the setup. On the clean laps of
  the real recordings a litre was worth 0.027% of the lap (Ligier P320) and 0.025% (FIA F4);
  the BMW hybrid showed no slope. The app takes 0.03% per litre off the comparison in the
  direction it acts: a run that was heavier and still quicker is a gain, and a lighter run
  has to beat what the fuel alone would give.

What to keep in mind: "followed by faster laps" is not proof the change caused it. You also
get quicker as you learn a track, and the track itself changes. The same goes for "your
quicker laps have more of it": the laps where you push harder are both quicker and looser.
That is why neither removes a cure for something measured to cost time.

## Gearing

The rule: gear the car so top gear is near the top of its revs at the fastest point of the
lap. A track without a long straight wants shorter gearing, a track with one wants longer.

The Setup advice tab shows the reading under "Gearing": the speed, gear and revs at the
fastest point, as a share of where you change up in the lower gears, and a table of each
gear's share of the lap, revs at full throttle and top speed. Your own change-up point is
used because the sims' figures are not reliable for this: iRacing's shift light comes on
early and Le Mans Ultimate's "maximum revs" can be far above where the engine is used.

| Reading | Suggestion |
| :- | :- |
| Top gear below the power band at the fastest point | Shorter final drive or ratios |
| The car's highest gear is never used, and the gear below is not run out of revs | Shorter final drive or ratios |
| Out of revs in the car's highest gear (2% past your change-up revs, or at the limiter) for more than 1.5% of the lap | Longer final drive or top gear |
| Under 55% of your change-up revs at full throttle out of slow corners | Shorter low gear, or use the gear below |

The power band is taken to start at 90% of your own change-up revs or, in iRacing, just under
the revs at which the car's shift lights say to change, whichever is lower. The second matters
on an engine that is revved well past its power peak between widely spaced gears: a Formula
Ford is changed up at about 7000 rpm, its lights say 6000, and top gear at 6000 at the end of
the straight is in the band.

Out of revs in a gear that is not the car's highest is reported as a missed change, not as
gearing. A gear stack already on "Short" is not asked to go shorter.

A suggestion is only made when the setup in the recording has a final drive, gear ratios or a
gear stack to change; otherwise the reading is shown and nothing is asked. A gearing change
you make is learned from like any other when its direction can be read: a word ("Short",
"Tall") or a ratio written as a decimal. Tooth counts and bare list positions are not
guessed at.

## Known limits

- **The balance reading still leans toward settling the rear on the owner's FF1600.** After
  the changes of 16 December 2026, in the 30 FF1600 runs where the car needs 25% or more
  extra steering mid-corner, 67 of the 88 top-three changes still add understeer (75 of
  90 before; at Winton 13 of 18, from 18 of 18). What is left is real in the recordings: the
  rear does let go on slow-corner entry about a tenth of the time near the limit, and
  front-end changes the driver has tried without a measurable effect are listed last.
  When the car feels different from what the app says, enter it under "What you felt":
  a part of the corner you mark as understeer or balanced sets the telemetry reading
  aside there, and on the last Winton run that puts mid-corner understeer first.
- **The two thresholds for "the rear clearly past its normal angle" (1.3 and 1.5 times)
  come from one driver's recordings**, five cars. The nominal distance from the centre of
  gravity to the rear axle (1.35 m) overstates the rear slip angle by up to about 1° in a
  hairpin on a short car.
- **A rear that lets go on under 8% of a part of the corner raises no finding**, so a
  change that loosens it there is not held back.
- **Records made before 25 December 2026 are not compared finding for finding** with new
  ones (the definitions changed). Load the earlier runs again for the app to learn from
  them; lap times are still compared.

- **The line reference only uses the runs loaded now.** Raw telemetry is not stored, so
  passes from earlier visits are not kept; load the runs of a car at a track together to
  give each corner its 15 passes. On the owner's recordings one corner in fourteen had not
  settled after 55 passes.
- **The turn-in point is not reported in multi-apex or flat corners** (it varies by 40 m or
  more there), and "early or late apex" is not reported at all: it could not be measured
  repeatably.
- **iRacing records no track edges**, so how much road is left unused cannot be known. Le
  Mans Ultimate records them (`Track Edge`); the app keeps the channel but does not use it
  yet.

- **Tow and traffic are iRacing only.** Le Mans Ultimate's own recording has a "Time Behind
  Next" channel, but it is the gap to the car one place ahead in the standings, not the
  nearest car on track, and in the one race recording available it is negative most of the
  time, so it is not read. The app's LMU recorder could write the distance to the nearest
  car ahead from the positions of all cars in the game's shared memory; that is a change to
  `recorder/lmu-recorder.ps1` that has to be made and tested where PowerShell is available.
- **The tow range is one number, 1 s, for every car**, measured on the FF1600. The cut-offs
  for the labels (a tenth of the straights, a quarter of the cornering) were chosen, not
  fitted: only a handful of the owner's laps sit above each. What a tow is worth in lap time
  or top speed could not be measured, so no lap time is corrected for it.
- **The session type shown for an iRacing file names the first session of the event**
  ("Practice") even when the laps are from qualifying or the race: 14 of the owner's 73
  files. The traffic labels use the right one; the rest of the app does not yet.

- **The wet weather labels have not met a wet recording.** All 73 of the owner's iRacing
  files and the LMU reference file are dry, so Wet, Wet to dry, Dry to wet and Mixed are
  tested on made-up channel data only. iRacing's wetness values above "dry" are taken from
  its SDK, and whether LMU writes path wetness as 0–1 or 0–100 is not known from data (both
  are accepted).
- **The LMU recorder does not record rain or wetness**, so its runs are "Not recorded" with
  one air and one track temperature. LMU's shared memory has both next to the temperatures
  the recorder already reads; adding them is a change to `recorder/lmu-recorder.ps1` and to
  the `.lmulaps` format that has to be made and tested where PowerShell is available.
- **Temperatures are shown in °C only.**

- **The lap-time rules lean on short runs.** On the owner's own recordings a run is four to
  six timed laps and three to eight settings change between runs, so a single run cannot say
  which change did what, and the lap-time cost test (six clean laps) rarely has enough to give
  a verdict. That is why one run only tags a change and two are needed to leave one out.
  Changing fewer things per run, or driving longer runs, gives the app more to go on.
- **"Quicker than before you moved it" follows the driver.** A setting you moved while your
  laps got quicker is not turned round, even though you would probably have got quicker anyway
  while learning a track. The app sides with the stopwatch and your direction over a general
  rule; it does not claim the change was the cause. It also leaves more findings with "no setup
  route left" than before on the owner's FF1600 runs (39 against 30 over 22 runs).
- **The lap-time cost test is run one session at a time.** See "A measurement that points at
  the cause" under "What has been checked independently": pooled over a day it has something to
  say, and the app does not pool yet.
- **The gearing power band leans on the sim's shift-light figure.** The owner changes up 5–17%
  above it on all five cars, so "just under the shift lights" is an assumption about where the
  power is, not a measurement.
- **Inside-wheel locking is split at fixed cornering loads** (0.3 g rear, 0.8 g front), chosen
  from one car's data and an argument about load transfer under braking.
- **Balance findings sit at the top of their scale for some drivers.** On the owner's cars the
  rear-slide measure is at its maximum in most sessions (a rear sliding for a third of the time
  near the limit), so it cannot rank one run against the next. The scale tops out at a quarter
  of the time and has not been widened yet.
- **Settings whose direction the app cannot read are counted, not judged**: an anti-roll bar arm
  written as "Position 2" or "Med #2", a coast/drive pair of ramp angles. They share the
  credit for a run but the app learns nothing about them.
- **"Not shown to cost time" is a statistical call, and can be wrong.** The independent
  review found that with eight findings tested, pure noise gives at least one such call in
  a quarter to a third of sessions at the first threshold tried; the threshold was raised and
  the call no longer removes a cure. On the one real case (FIA F4, sliding out of slow
  corners) the link weakens when corner minimum speed is held equal, so part of it is the
  driver pushing harder on those laps.
- **Lap records for everything except wing and gearing are pooled across tracks** for the
  same car. A change that paid at one circuit counts at the next.

- **The LMU lap recorder has not been run against the game.** It was built and tested
  without Le Mans Ultimate: the self-test and a made-up session played into a copy of
  the game's memory exercise the reading, the pit detection, the file and the app. What
  that cannot show is whether the game puts every value where the recorder expects it,
  whether "in the pits" switches at the moment you expect, and whether the game's web
  service answers with the setup. If a first real run shows odd values, that is where
  to look.
- **iRacing lap handling has been checked against simulated files, not a full real
  session.** The `.ibt` reader itself was checked against a real iRacing file, but that
  file is a few seconds long. Lap splitting, lap times and corner detection on the iRacing
  side are covered by the test suite using recordings generated in iRacing's file layout.
  The LMU side was checked against a real multi-lap LMU recording.
- **iRacing tyre data.** The surface temperatures change all the way round the lap; the
  carcass temperatures, pressures and wear only change in the pits. The 20–35 °C gap
  between the two was measured on one car (FIA F4 at Tsukuba, two runs with pit readings);
  the other two real files had no pit reading after driving. The relative map colours do
  not depend on that gap, but the warm-up in iRacing is "settled", not "in the window".
- **Tyre windows** are a general guide until you set one per car, except LMU's LMP3 class
  (see "Tyre temperatures"). The class text LMU writes for LMP3 has not been seen in a
  recording, so that default is matched on "LMP3", "P3" and the two car names, and has not
  been checked on a real LMP3 run. The hot-spot thresholds
  (a corner 8 °C hotter than that tyre's typical corner, and at least 12 °C over its lap
  average) were set from three real iRacing files, not tuned per car.
- **LMU car names.** LMU's telemetry names the entry (team and number), not the car model,
  so two liveries of the same car look like different cars. A `.svm` file names the car
  differently again. The baseline tab shows same-class setups at the track separately for
  that reason.
- **Corner numbers** are assigned in driving order from the telemetry (C1, C2 …) and will
  not always match a circuit's official turn numbers.
- **Mislabelled channels.** LMU stores lateral and longitudinal G under each other's
  names. The app checks both against speed and the driven path and swaps them when needed,
  and tells you when it has.
- **iRacing limits are only as complete as the manuals.** The built-in table was read from
  iRacing's manuals in November 2026 and covers 43 cars, with ride-height limits for 18 of
  them. It has not been checked against the garage screen of each car. If the app and the
  garage disagree, the garage is right: enter the real limit on the Setup advice tab.
- **Driving advice uses general thresholds** (for example, more than 0.3 s to reach peak
  brake pressure counts as slow). They are not tuned per car, and a car without ABS or
  with heavy downforce is driven differently from a road-based one.
- **The advice is general.** It has no per-car targets for tyre pressures, temperatures or
  ride heights, and it cannot tell you the lap time a change is worth.
- **Where a setting acts is a general table, not a model of your car.** The sizes in it
  are rules of thumb agreed by the usual references, not measurements, and three kinds of
  setting are left out because their direction depends on the car (tyre pressure, the
  power side of the differential, traction control). The thresholds for "starts on the
  throttle" (three quarters of the sliding with the throttle on) and for stopping (two
  steps of one setting, three steps in all) were set from three real iRacing recordings
  and a simulation; none of this has been checked on a run of your own sessions yet.
- **A problem's cost in lap time is only measured for balance findings**, and only with six
  clean laps or more. With few laps most findings come back "unknown" and are ranked by how
  much they show, as before. On the three real recordings: mid-corner understeer costs time
  on the P320, sliding on the way in costs time on the BMW, and sliding on the way out of
  slow corners goes with quicker laps on the F4.
- **The fuel allowance between runs is one figure for every car** (0.03% of the lap per
  litre). Two of three real recordings support it and the third shows no fuel effect at all,
  so it will be too small or too large for some cars.
  Comparing runs that start on the same fuel is still the cleaner test.
- **Rules that depend on the car** (ten of them, mostly dampers and the differential under
  power) are offered late and say so. A differential set by a coast/drive pair of ramp angles
  is not advised on: a lower angle locks more, and the app cannot tell the two apart.
- **Le Mans Ultimate laps.** A standing-start first lap can be missing from the lap list, and
  lap numbers are one lower than the game shows. Lap times are right.
- **Fuel and tyre wear are not separated.** In one run they change together. Telling them
  apart needs runs that start on different fuel loads with tyres of the same age (or the
  reverse); the comparison labels the groups by what actually differs but does not yet
  model each effect on its own.
- **Le Mans Ultimate has no slip-angle channels**, so the cause of oversteer there is read
  from the pedals at the moments the steering shows it, which is coarser.

## Replaying your own recordings

    node tools/replay.js <folder with .ibt files> "<file-name prefix>" ["<track>"]

A development tool. It runs a folder of iRacing recordings through the app in the order they
were driven and prints, run by run, what you changed, what the lap did, and how each change
stood against the advice given after the run before; then a score table. It is how the figures
under "What has been checked independently" were produced. It reads the files and writes
nothing.

## Tests

    npm test

Needs Node.js 20 or later and has no dependencies. The tests build recordings from a small
driving simulation with known answers (lap length, lap times, corner positions, an
understeering car and a neutral one) and run them through the same code the browser uses,
in both sims' formats. To write one of those simulated iRacing files to disk for trying
the app without your own data:

    node tests/helpers/make-ibt.js sample.ibt

The recorder tests itself: `recorder\Start-iRacing-Recorder.cmd -SelfTest` (52 checks; they
cover everything except the two Windows calls that open iRacing's memory and send the
command).

## What has been checked independently

On 9 December 2026 the reading of telemetry and the advice rules were checked by reviewers that
did not write the code (see the routing record in `CLAUDE.md`).

- **iRacing reading.** A separate reader written from the file layout was compared with the app on
  three real recordings (Ligier JS P320, BMW M Hybrid V8, FIA F4). Every channel the app uses is
  identical after the stated unit conversions; lap times agree with the file to 0.003 s; setup
  entries: none dropped out of 95, 110 and 54. Lateral acceleration against speed × yaw rate
  correlates at 0.96–0.99, integrated speed matches track length to 0.3%, and wheel order and
  left/right are confirmed from ride heights in corners.
- **Le Mans Ultimate reading.** The app was compared with the raw database of one recording
  (Fuji). Every channel matches, wheel order and tyre edges are right, and the five full laps match
  the game's own times exactly. The recorder's file format reads back exactly; its reading of the
  live game's memory cannot be checked without the game.
- **Advice rules.** All 86 rule options and 20 rows of the "where a setting acts" table were held
  against published references (iRacing's car manuals, HP Academy, Coach Dave Academy, Virtual
  Racing School, Michelin's simulation articles and others): 75 supported, 10 that depend on the
  car, 1 wrong. The wrong one (less differential preload for understeer on exit) is corrected.

On 15 December 2026 the lap-time checks and the gearing reading were reviewed the same way
before release, by a reviewer that had not seen them written. It reproduced eight problems, all
fixed: the lap record could leave out the cure for a problem measured to cost time and offer its
opposite; it could count a gain smaller than the normal scatter; a hold outlasted the result
that contradicted it; "quicker with more of it" removed cures on a correlation; the fuel
allowance ignored direction; the gearing reading called one lap both too long and too short,
and lost top gear behind a slow gear change; a ranking factor was stored as if the car had
changed. Each has a test named "review N" in `tests/`. Of four more it suspected, three are
fixed (the "out of revs" margin, the low-revs rule using the sim's maximum, gear-stack words
read too loosely) and one is listed under Known limits (lap records pooled across tracks).

On 16 December 2026 the advice was replayed over the owner's own iRacing recordings in the order
they were driven: 22 runs of a Ray FF1600 at three tracks, and 45 runs of a Super Formula SF23, a
Super Formula Lights, an Aston Martin Valkyrie, an Audi GT3 and a Porsche GT4. For every change
the driver made between runs the replay asks: was it what the app had advised after the run
before, the opposite, or neither, and were the next laps quicker (typical lap and best lap) or
slower? Counts for the four cars with a series of runs:

| | Before | After |
| :- | :- | :- |
| FF1600: changes opposite to the advice, then quicker laps | 12 | 8 (2 of them tagged) |
| FF1600: "take that change back" offered | 24 | 11 |
| Four cars: "take that change back" offered | 109 | 74 |
| Four cars: as advised, then slower laps | 36 | 23 |
| Four cars: as advised, then quicker laps | 57 | 43 |
| Four cars: opposite to the advice, then quicker laps | 29 | 29 |

**What this does and does not show.** The driver got quicker through most of these days, so most
changes of any kind were followed by quicker laps. Of the changes with a clear result, those the
app had advised were followed by quicker laps 61% of the time before and 65% after; those it said
nothing about, 61%; and those that went against it, 76% (29 of 38). On these recordings, then,
going against the app's balance advice was followed by quicker laps more often than following it.
The samples are small and a run is four to six laps, but that is the owner's complaint in numbers,
and these changes narrow it without closing it. Both tables above count changes differently before
and after (a camber that moves 0.01° when a spring is changed used to count as a change), so the
rows are a guide, not a controlled comparison.

**A measurement that points at the cause.** Pooling every run at a track (each run's corners
compared only with themselves) gives the lap-time cost test hundreds of corner-laps instead of
thirty. For the FF1600 it says: rear sliding on the way *into* corners has no link to corner time
at any of the three tracks (458, 194 and 97 corner-laps); on the way *out* of slow corners none
either, though out of medium-speed corners it costs time at two tracks; and *mid-corner* it costs
time at two tracks and leans that way at the third. The app raises all of these at full strength
and answers the first with brake bias and rear toe. Pooling is not built into the app yet; the
numbers are from a one-off script.

What the replay found and what was changed:

- **Take-backs against the stopwatch.** After a quicker run the app asked for the changes just
  made to be reversed whenever a balance figure had gone up, and the figures swing from run to
  run on a handful of laps. See "Which way have you been going".
- **One quick run after a poor one read as proof.** A gain now has to beat the best typical lap
  already set at the track, a loss has to be worse than the usual pace there, and one run only
  tags a change.
- **The inside rear wheel read as rear locking.** On the FF1600 over 90% of "rear locking" was
  the inside rear wheel while turning in; it stayed at 13–18% of hard braking through three steps
  of brake bias forward. It is now a note, and a move of brake bias says so when the inside wheel
  at the end it loads is already stopping.
- **Gearing judged against revs the engine is not best at.** See "Gearing". With the change the
  app agrees with both of the driver's own choices: the short stack at Oran Park, the standard
  one at Tsukuba.
- **A lap the sim had timed thrown out** (Le Mans, after a tow): the track length was taken from
  the middle of two unequal gaps. The file's own figure now decides.
- **Readings counted as changes.** Twelve litres of fuel out of the FF1600 raised it 0.7 and
  0.9 mm and took 0.1° of camber off the rear with nothing touched, and the app then asked for
  those "changes" to be taken back. On a pushrod car the ride height now counts only when the
  pushrod or a spring was moved.
- **Spring gaps, torsion-bar preload and pushrods read as something else**; advice built from a
  lap through the pits; a degree sign read as two characters, which left camber without a unit;
  a ride height raised four times with the reading unchanged and a fifth step still offered.
- **Measured, not assumed:** which way the FF1600's rear anti-roll bar setting goes. Body roll
  per g from the shock travel rises by about 3% for each 5 mm the setting comes down (three
  comparisons, same springs), so a smaller number is a softer bar, as the app had it.

The second independent review (same day, before release) reproduced eight problems in the first
version of these changes, all fixed: "you have been quicker since" was claimed in 41 of 116 cases
where the laps did not show it by the app's own test, and never lapsed; a rule that skipped
ride-height channels reading below zero removed the clearest bottoming on one car; front locking
was dropped while brake bias forward was advised; fuel knock-ons passed the filter; a run with no
timed lap made every finding "appear"; records stored before the change were compared as if
measured the same way; a pushrod was counted beside the ride height it moves; and the pace level
was applied to gains only.

Found and fixed by the 9 December checks: a reset to the pits was read as two crossings of the line (a
fake part lap); garage readings such as spring deflection were treated as the spring setting;
brake-bias migration, the fuel warning level and a damper slope were mistaken for the settings
they resemble.

## Working on this with Claude

`CLAUDE.md` in the repository root holds the working rules for Claude sessions on this
project, including the table that decides which model a delegated task runs on (planning
and judgment on the coordinating model, research and reviews on Opus, well-specified small
tasks on Sonnet, lookups on Haiku) and a record of the tasks delegated so far.

## Layout

    index.html            page shell
    css/app.css           styles, light and dark themes
    js/core/util.js       maths and formatting helpers
    js/io/ibt.js          iRacing .ibt reader
    js/io/yaml-lite.js    reader for the session info inside an .ibt
    js/io/lmu.js          LMU .duckdb reader
    js/model/session.js   laps, distance grids, track map
    js/model/trackmap.js  the stored map of each track and its corners
    js/model/setup.js     setups from both sims, roles, differences
    js/data/car-limits.js per-car limits for iRacing, with their sources
    js/analysis/          handling analysis, advice rules, driving technique, what the
                          driver felt (feel.js), tyre temperatures (tyres.js), fuel and
                          tyre wear over a run (stint.js), learning from earlier
                          sessions, the three-run plan (plan.js), changes that
                          hold up lap by lap (steady.js), ground strikes
                          (ground.js), baseline
    js/io/recorder.js     talks to the iRacing recorder on this PC
    js/io/garage61.js     reads a lap exported from Garage 61 and matches it to a run
    recorder/             the iRacing recorder (PowerShell, Windows), with a built-in self-test
    js/store/folders.js   watched folders, the file index, where you left off
    js/store/library.js   browser-side setup and session library
    js/ui/                charts, the 3D view (track3d.js), DuckDB loader, app shell and tabs
    vendor/duckdb/        bundled DuckDB browser client (see its README)
    tests/                unit tests and the simulation that feeds them

## Third-party code

The way advice is laid out follows the response rules of
[i-have-adhd](https://github.com/ayghri/i-have-adhd) by Ayoub Ghriss (MIT). No code or text from
it is included.

`vendor/duckdb/duckdb-browser.iife.js` bundles [duckdb-wasm](https://github.com/duckdb/duckdb-wasm)
(MIT) and [Apache Arrow JS](https://github.com/apache/arrow) (Apache-2.0). The pairing of
LMU setup-file keys with the keys in LMU's recorded setup was cross-checked against the
key table in [LMU-LoadTelemetry](https://github.com/marekwolny/LMU-LoadTelemetry), which
credits the LMU Telemetry Lab project, and against a real LMU recording.
