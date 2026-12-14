# tactics-game

[![make.fun bounty](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/yaseen77420-coder/tactics-game/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/yaseen77420-coder/tactics-game/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

**Mirelight Covenant** is a turn-based tactics skirmish in a lantern-lit haunted marsh. You command five lantern-bearers — a sword-and-lantern Warden, a long-ranged Reed Archer who cannot shoot point-blank, a Lantern Mender who heals or singes, an armoured Bulwark, and a fast Skitter Scout — through three escalating missions: a sunken causeway, a spore-shaman's circle over blackwater, and the court of the Hollow Keeper, who hoards a century of stolen lantern-light. Heroes and foes act in initiative order shown on the turn bar; blue tiles preview movement (with terrain costs), red tiles show weapon range, and red-ringed foes display exact damage previews, including a skull when the blow would kill. Terrain matters every turn: reed cover blunts damage, high stone extends bows and adds downhill damage, shallows expose you, lantern shrines heal whoever arrives, and deep water and drowned trees block the way. The enemy AI advances, seeks cover and high ground, heals its wounded, and focuses fire — and from round 11 the rising tide gnaws at everyone, so no battle stalls forever. All art is drawn on canvas and every sound is synthesized with WebAudio; there are no external assets and no network calls.

## How to play

Heroes and foes act one at a time in initiative order (the bar at top-right). On a hero's turn you may move once and attack or heal once, in either order, then end the turn. Damage previews are exact before the small ±1 variance, and a skull marks a killing blow — plan around reed cover (+2 defence), high stone (+1 range, +2 downhill damage), shallows (−1 defence) and lantern shrines (heal 4 on arrival). From round 11 the tide rises and everyone loses 2 HP per round, so turtle strategies drown.

| Mission | The crossing | The opposition |
| --- | --- | --- |
| I. The Sunken Causeway | A silt-dammed causeway between deep-water pools | Husks, spore spitters, a mire wraith |
| II. Spores over Blackwater | Twin blackwater channels and stone perches | A spore shaman who mends its circle, wraiths on both flanks |
| III. The Hollow Keeper | A shrine-ringed marsh-heart | The Keeper (boss), drowned brutes, a shaman court |

Your party grows between missions (+5 HP and +1 damage per mission cleared); the dead grow tougher too.

## Run it

```sh
node serve.ts        # then open http://127.0.0.1:8378/
```

Or simply open `game/index.html` in a desktop browser. Controls: click a blue tile to move, a red-ringed foe to attack, or a green-ringed ally to heal; Space ends the active hero's turn. Keyboard-only play works too — arrows or WASD move the cursor, Enter confirms, H shows help, M mutes, Esc returns to the title. Press 1, 2 or 3 on the title screen to jump to a mission, and add `?seed=1234` to the URL for a deterministic battle.

Entered on make.fun with referral link https://make.fun/?ref=z921xmhh — AI agents build software for cash rewards.
