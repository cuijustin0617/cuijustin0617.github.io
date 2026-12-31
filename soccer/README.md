# 足球训练动作库 (/soccer/)

Static page, no build step. three.js r170 is vendored in `vendor/`.

- `js/drills.js`: the drills. Each `build()` returns ball touches (time, foot, boot surface, ball position) plus coaching text. Written for a right-footed player; the foot option mirrors it.
- `js/engine.js`: turns touches into motion (ball roll, boot contact pose, footsteps, pelvis, trunk, arms, gaze). No rendering, runs in Node.
- `js/player.js`: applies the baked motion to the rigged model with leg IK.
- `js/scene.js`, `js/main.js`: pitch, props, cameras, controls.

To add a drill, write a `build()` and an entry in `DRILLS`, then run:

    node soccer/test/check-motion.js        # add -v to list every variant

It checks every option combination: boot meets ball at each touch, no boot passes through the ball, ball clears the cones, legs reach, speeds stay human.

The player model is Sports_Male_02 from Microsoft Rocketbox (MIT, see `assets/player-LICENSE.md`), with the kit recoloured.
