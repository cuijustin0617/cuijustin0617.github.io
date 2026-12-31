# 足球训练动作库 (/soccer/)

Static page, no build step. three.js r170 is vendored in `lib/`.

- `js/drills.js`: the drills. Each `build()` returns ball touches (time, foot, boot surface, ball position) plus coaching text. Written for a right-footed player; the foot option mirrors it.
- `js/engine.js`: turns touches into motion (ball roll and flight, boot contact, footsteps, pelvis, lean, gaze). No rendering, runs in Node.
- `js/gait-data.js`: running and walking cycles (trunk, arms, leg swing, hip bob) resampled from Microsoft Rocketbox motion capture (`m_walk_neutral_01`, `m_run_slow_01`, `m_run_neutral_01`, `m_run_fast_01`, MIT). The engine blends them by speed and step length.
- `js/player.js`: applies the baked motion to the rigged model with leg IK.
- `js/scene.js`, `js/main.js`: pitch, props, cameras, controls.

To add a drill, write a `build()` and an entry in `DRILLS`, then run:

    node soccer/test/check-motion.js        # optional: drill ids, -v to list every variant

It checks every option combination: boot meets ball at each touch, no boot passes through the ball, ball clears the discs, legs reach, speeds stay human, and no boot jerks between frames.

The player model is Sports_Male_02 from Microsoft Rocketbox (MIT, see `assets/player-LICENSE.md`), with the kit recoloured.
