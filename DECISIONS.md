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
