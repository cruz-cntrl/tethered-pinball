# Decisions log

Choices made where the brief was open, with the reasoning.

1. **Real-world scale.** 1 unit = 1 decimetre: the table is 5.2 × 10.6 units and the ball radius 0.135 (27 mm).
   Speeds and gravity are real (g = 98.1 u/s², 7° slope), so tuning numbers mean something physical.
2. **Custom 2D physics, not a physics library.** Pinball needs special handling (flipper surface velocity,
   resting contact, one-way gates, elevated ramps later) that general engines get wrong or make expensive.
   The playfield is a plane, so 2D collision plus a rendered height is exact for everything except ramps,
   which Phase 2 adds as elevated paths.
3. **Speed-adaptive sub-stepping instead of swept tests.** Each 240 Hz step is split so no ball moves more
   than 0.3 ball radii relative to any surface per sub-step (up to 32 sub-steps). A centre that moves less than
   a radius can never pass a wall unseen, and it handles moving flippers and the plunger with the same code.
   Verified by `test:physics`: 0 wall crossings in 2,500 shots at up to 7 m/s; ~0.3 ms CPU per simulated second.
4. **Resting contact.** Impacts slower than 0.9 u/s get zero restitution, so cradled balls sit perfectly still
   (0.0000 drift over 10 s) instead of micro-bouncing.
5. **Inlane guides clear the flipper base by ~0.01.** The first layout let the guide line pass into the
   flipper's base circle, creating a notch that trapped the ball even with the flipper down. The guide now
   runs at the flipper's rest slope, tangent to its base, as on real machines.
6. **Plunger overtravel.** The tip overshoots its rest position by 0.08 on release (a real plunger compresses
   its end bumper). Without it a tap launch, where the ball has not settled onto the pulled-back tip, never
   touched the ball.
7. **Reflections on metals only.** three.js applies a scene-wide environment to every material at full strength,
   which washed the dark playfield out to grey. Metals get an explicit `envMap`; matte surfaces rely on lights.
8. **Touch plunger zone only exists while a ball waits on the plunger.** Otherwise the same screen area is the
   right flipper, so the right thumb never has to move.
9. **Nudge direction.** Bumping the left side of the cabinet throws the ball right (and vice versa); an up nudge
   adds upward speed. Tilt warnings arrive with the rules engine in Phase 4.
10. **Simulation physics is the default** (owner request after Phase 1). The arcade tuning is kept as a profile
    rather than deleted so the two can be compared on a phone; both share one physical model and both are
    tested on every deploy.
11. **The ball is a rolling, spinning sphere.** Playfield friction is applied as the impulse that cancels the
    contact-patch slip (J = -2/7 u, capped at mu N). That single rule reproduces both the 5/7 g sin(slope)
    rolling acceleration (measured 7.93 vs 7.93 theory) and skid-then-roll after a hit (keeps 69.8% of speed vs
    71.4% theory; the difference is rolling resistance). Wall and flipper friction act on the contact slip
    including vertical-axis spin, which is how rubbers put english on the ball.
12. **Spin about the in-plane axes from wall contacts is not modelled**: it would make the ball climb the wall,
    which the playfield prevents. Steel-on-steel ball contacts are frictionless.
13. **Flippers have inertia and a hold coil.** Ball impulses act on the flipper about its pivot. At the end of
    the stroke the drive drops to a weak hold coil (as the EOS switch does on real machines), so a 2.5 m/s ball
    knocks a raised Simulation flipper down ~1° for ~20 ms; Arcade flippers are deliberately stiff. Without the
    hold coil the flipper recovered inside a single frame and never visibly gave way.
14. **Rubber deadens with impact speed**: e = e0 / (1 + falloff x speed). A Simulation bumper returns 63% of a
    0.5 m/s hit but 42% of a 3 m/s hit.
15. **Spin is visible**: the chrome ball carries faint scuffs and a maker's band in its roughness map, and the mesh
    rotates by the simulated angular velocity, so skids, roll and english can be seen.
16. **Layout is a shot line.** Seven major shots sit side by side at y 4.5 to 5.8 (left orbit, Asylum ramp, zombie
    bank, Supply Crate, Transmitter ramp, relays + captive, right orbit), each lined up with a flipper. The shot-map
    test flips from a cradle at every timing and proves all nine shots (with the Cell Lock and Mother Transmitter)
    can be made.
17. **Ramps are 1D tracks.** On a ramp the ball is a point moving along a sampled 3D centre line; gravity along the
    local slope (x 5/7 for rolling) plus ramp drag drives it. This is exact for a ball confined by ramp walls,
    cannot tunnel, and makes weak shots roll back out of the mouth (about 1.4 m/s is needed at the mouth).
    Entry needs a direction within 50 degrees of the mouth; wider angles bounce off the lip or entrance posts.
18. **No flat ledges.** The stuck-ball hunt found balls resting on flat ramp-box backs, a level drop bank's backs, the
    captive channel's top and the shooter-lane gate. All are now peaked or angled (real tables do the same).
19. **No enclosed space behind a bank.** A funnel in front of the captive ball trapped balls when its targets reset.
    The captive ball now sits directly behind the relays (knock the middle one down to expose it), and a bar across
    its mouth that only play balls collide with stops a dead-centre hit squeezing a play ball between the posts.
20. **Drop-target reset pops the target up under a resting ball** after a one-second wait, shoving it clear, as a
    real reset coil does. Without this, a ball sitting in a one-target notch blocked the reset forever.
21. **Ball search.** A free ball still for 3 s away from the flippers and plunger makes the machine pulse its coils
    (pop nearby targets, fire touching bumpers, eject saucers). It fired once in five minutes of 3-ball play.
22. **Slingshots fire only on the rubber between their end posts** (the middle 76% of the face), like real sling
    switches. Firing on the end posts made the post pass almost impossible.
23. **The saucer catches balls up to 2.4 m/s** (Simulation). At 1.6 m/s it rejected almost every direct flipper shot.
24. **Kickback geometry.** The orbit exit curve's underside is a 45-degree deflector above the divider post, so a
    kickback shot up the outlane is turned right, over the post, back into play.
25. **Phase 2 house rules** live in `main.ts` until the Phase 4 rules engine: banks reset 1.5 s after clearing, the
    kickback re-arms each ball, and the DMD names each element as it is hit.
26. **Flipper drive cut 15% after the first playtest** (owner: shots felt too powerful). The coil's top speed and
    acceleration are both 15% lower in both profiles (Simulation 48 → 40.8 rad/s, 5000 → 4250 rad/s²; Arcade
    42 → 35.7, 4000 → 3400). Measured shot speed off the flipper: Simulation 3.85 → 3.23 m/s average (−16%),
    Arcade 3.38 → 2.88 m/s (−15%). All nine shots stay makeable; the hold coil and return spring are unchanged.
27. **Rules engine split.** `Game` owns everything a machine does regardless of table (balls, bonus, ball save,
    tilt, multiball launching, display priority); each table supplies `TableRules`. Both machines share it.
28. **The captive ball is the Relay Beacon on Ravenmoor**, so the Mother Transmitter is saved for Halcyon Signal
    Station, the second machine and the source of the broadcast in TETHERED's lore.
29. **No super skill shot.** The spec's "hold the flipper, then hit the right orbit" cannot happen naturally: a plunged
    ball rides the arch and comes down the left orbit. The normal skill shot (lit C-H-I-P lane) stays.
30. **Kickback relights by completing all four inlane/outlane lanes** (the spec's three-letter H-A-L did not fit four
    lanes).
31. **The Warden has 150 health** (about a dozen major shots). At 100 he fell to 8 ramp shots in testing, too soft for
    the final fight of the first machine. Losing every ball ends the fight but keeps him lit at the crate.
32. **Lamps are one instanced mesh**: ~45 inserts cost a single draw call (labels from an atlas, per-instance colour and
    brightness), keeping the table at ~59 draw calls.
33. **Debug URL flags** for playtesting: `?warden=1` starts with all missions complete; `?unlock=1` (4B) unlocks
    Halcyon. Neither is saved as real progress unless the player actually wins.
34. **Halcyon shares Ravenmoor's cabinet and lower third** (flippers, slings, inlanes, shooter lane), as real machines
    from one maker do. Everything above the slings is new, so the two machines play differently while the
    flipper feel the player has learned carries over.
35. **The Radar Dish uses the existing friction model**: the ball's slip is measured against the disc's moving
    surface, so a rolling ball takes on about 2/7 of the surface speed (0.1 units of drift crossing it at
    9 rad/s), with no special-case code. Rules spin it up to 22 rad/s in modes and the boss fight.
36. **The Signal Magnet's pull fades to zero at its core**, like a real coil's field. A constant-strength pull made a
    caught ball chatter across the centre and never settle.
37. **Subways teleport after the hold**: the Generator scoop holds the ball 0.8 s, then it appears at the upper
    flipper rolling onto it (tested: the upper flipper then reaches the Array on 8 to 9 flip timings).
38. **Upper flippers share their side's button**, as on real machines.
39. **Machine select gates on saved progress**; `?unlock=1` previews Halcyon without saving anything, so testing never
    fakes a real unlock.
40. **The DMD opens the pause menu** (resume, physics, restart, machines). Phones have no Esc key, and the menu is
    the one control that must never be hit by accident while flipping (the DMD sits above the playfield).
    It opens on `click`, not `pointerdown`: otherwise the same tap's click landed on the new backdrop and closed it.
41. **Halcyon's stuck-ball pocket** between the Antenna ramp box and the FUSE bank was sealed with a sloping roof
    (found by the stuck-ball hunt).
42. **Render interpolation** (after playtest: "the ball looks like it's glitching"). Physics already ran at 240 Hz
    (plus speed-based sub-steps), so more updates would not have helped: the screen showed the *latest* step, and
    a 60 Hz phone frame holds 3, 4 or 5 steps depending on timing jitter, so a fast ball jumped back and forth by
    up to one step (~7 px). Every moving part now keeps its previous step and the view draws it blended to the
    frame's exact moment ("fix your timestep"). Measured with jittery 60 Hz timing and a dropped frame: worst
    frame-to-frame error 6.9 px → 0.35 px. Subway teleports snap instead of sliding across the table.
43. **Campaign progress between games** (owner: "I can't beat the first machine"). Reaching the Warden in one
    3-ball game took ~50 precise shots, and the Supply Crate (the mission-start shot) is one of the hardest
    Simulation shots. Completed missions (Ravenmoor) and secured pylons + decoded keypad digits (Halcyon) are now
    saved on the device until that machine's boss is beaten, then the log starts over. The extra ball still needs
    two missions/pylons *in one game*, so it cannot be farmed from saved progress. The machine-select cards show the
    log ("MISSIONS 2/5", "PYLONS 1/3 · CODE 2/4"). The Supply Crate and SIGNAL length were deliberately left as
    they are.
44. **Sound is a separate layer fed by events.** Physics impacts (by surface and speed), element events, flipper
    coil edges, the plunger and rule cues (`Game.cue`) drive a `SoundBridge`; the game logic never touches audio,
    so the headless tests are unaffected.
45. **Phone voicing, verified by measurement.** The first pass had 22 of 40 sounds with most of their energy below
    300 Hz, which an iPhone speaker barely plays (the same finding as TETHERED). Every thump now carries a "bark"
    at 3x and 5x its pitch, stingers sit an octave higher, the bank has a -12 dB low shelf below 260 Hz, and the
    ball roll leans on its mid grain. `npm run check:audio` requires >= 50% of each sound's energy above 300 Hz:
    all 40 pass (flipper 15% -> 71%, bumper 41% -> 73%).
46. **The audio check's own bug.** It first analysed each sound under a Hann window, which is zero at t = 0 and so
    erased the attack of every hit, flattering some sounds and condemning others. It now tapers only the last 5%;
    with the honest measurement 10 impacts failed and were re-voiced.
47. **Loops cross-fade their tail into their head** (equal power, 80 ms) and modulations use whole cycles per loop,
    so they repeat without clicks (seam jumps 0.1x to 0.8x of the loop's own 99th-percentile step).
