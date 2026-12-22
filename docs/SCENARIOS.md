# Scenarios the game can stage

What the game stages now, and what is left. Rules follow the MCC Laws and the ICC playing conditions as of December
2026. Check the exact numbers against the current ICC documents before building a rule-heavy scenario.

Key: **in** = in the phone preview now · **next** = a small step from what exists · **later** = needs new animation,
models, rules work or a server.

## 1. LBW — what the generator stages

Every ball is a real flight (swing in the air, dip, deviation off the pitch, pitch bounce) aimed at the batter's pad,
then read by the same DRS logic the review shows. The generator first picks *what kind of shout* to stage, then searches
for a delivery from this bowler on this pitch that produces it, so the mix stays balanced and every ball is physically
possible.

| Shout | DRS reads | Result | Status |
|---|---|---|---|
| Plumb | in line · in line · hitting | Out | in |
| Out, but only just: hitting the edge or the top of the stumps | in line · in line · hitting | Out | in |
| Umpire's call on wickets (less than half the ball in the zone) | … · … · umpire's call | On-field call stands | in |
| Umpire's call on impact | … · umpire's call · hitting | On-field call stands | in |
| Pitched outside off, struck in line, hitting | outside off · in line · hitting | Out | in |
| Pitched outside leg | outside leg | Not out, whatever else | in |
| Struck outside off, shot played | … · outside off | Not out | in |
| Struck outside off, no shot offered (padding up, Law 36.1.4) | … · outside off · hitting | Out | in |
| Missing leg / missing off | … · missing | Not out | in |
| Bouncing over the stumps: struck high on the pad by a ball still climbing | … · missing | Not out | in |
| Struck on the full: tracking reads the line only, from the impact on (top-down view) | full toss · … | Hitting stays umpire's call | in |
| Yorker on the boot | as tracked | As tracked | in |
| Struck a long way down: 3 m or more from the stumps, or over 2.5 m having pitched under 40 cm before (ICC DRS 3.4.6) | … · hitting | On-field call stands | in |
| Inside edge, bat first | edge check | Not out, whatever tracking says | in |
| Pad first, then bat | edge check, then tracking | As tracked | in |

The attack: four quicks (one left-armer) bowl inswing, outswing, seam-up, the slower ball, the wobble seam and, once
the ball is old, reverse swing. Five spinners: an off-spinner (off-break, arm ball), a mystery spinner (carrom ball,
doosra), a leg-spinner (googly, top-spinner, flipper, slider), slow left-arm orthodox and left-arm wrist-spin (the
wrong'un). Spinners drift before they turn. Bowlers come over or round the wicket; batters are right- or left-handed.

Pitches: **flat**, **fast & bouncy**, **green seamer**, **dry turner** and **slow & low**, one per match. On top of
the pitch: cloud (the ball swings more), dew under lights (the spinner's ball skids on), the old ball (reverse swing),
and in a Test the wear of five days (more turn, variable bounce, the odd ball keeping low).

Grounds (milestone 8) decide the pitch:

| Ground | Pitch | Cloud | What it means for LBW |
|---|---|---|---|
| **Lord's** | fast & bouncy | 45% of matches | more balls over the top of the stumps; more swing under cloud |
| **MCG** | fast & bouncy | 15% | more balls over the top |
| **Sharjah** | slow & low | 2%, midday sun | the ball keeps low on 30% of balls and hits the stumps more; spinners bowl half the overs, with more turn |
| **City Oval** (home) | any of the five | the format's usual odds | |

The slow & low pitch has the lowest bounce of the five: pitch restitution 0.42 (fast & bouncy 0.61, dry turner 0.45).
It keeps 78% of the pace off the pitch (fast & bouncy 90%), turns × 1.35, and has less seam and swing.

Match: a real innings (T20, ODI or Test, batting first or chasing). The score, overs, this over's balls and "need N"
change every ball, and your decisions take wickets.

The call: 3 seconds from the appeal at first, falling to 2 as your rank rises (easy and hard settings too). No call
in time is not out on the field and a wasted ball. The replay is a half-speed look at the bounce and the impact on the
same clock.

The review: panels in the ICC order (Original decision, Pitching, Impact, Wickets, Final decision), with the 2021 wicket
zone (up to the top of the bails). The pitch map shows at the pitching stage. A question of height is shown side on.
A ball shown hitting knocks the bails off and rocks the struck stump. Edges get the edge-detection trace and then a
thermal-style replay.

## 2. More LBW situations

| Scenario | What makes it interesting | Status |
|---|---|---|
| **Inside edge onto the pad** | Bat first is not out, whatever ball tracking says. The review plays the sound trace against the frames, then the thermal-style replay with the mark on the bat. | in |
| **Pad first, then bat** | Still LBW if the rest holds; the trace shows the pad first. (The bat-pad catch that may follow isn't staged.) | in |
| **No shot offered** | Struck outside the line of off stump can still be out when the batter made no genuine attempt to play (Law 36.1.4). | in |
| **Full toss on the pad / yorker on the toe** | No pitching point for the full toss: tracking reads the line only. | in |
| **Back-foot LBW, ball keeping low** | The batter goes back and across; on a worn or dry pitch the odd ball keeps low. | in |
| **Batter well down the pitch** | The 3 m / 2.5 m rule: the on-field call stands. | in |
| **Left-handed batter** | Off and leg swap; the panels, the pitch map and the labels mirror. | in |
| **Left-arm bowlers** | Left-arm seam angling across, slow left-arm orthodox, left-arm wrist-spin. | in |
| **Round the wicket** | The angle makes "pitched outside leg" and "impact in line" much closer calls. | in |
| **Reverse swing** | The old ball swings late the other way (T20 after 15 overs, ODI after 34, Tests in the second half of each 80). | in |
| **Wobble seam / variable bounce** | Unpredictable deviation; up-and-down bounce on a worn Test pitch. | in |
| **More spin variations** | Doosra, carrom ball, top-spinner, flipper, slider. | in |
| **Dew / damp ball** | Under lights the ball skids on instead of turning. | in |
| **Footmarks / rough** | Spinners aim at the rough outside a left-hander's off stump; big, irregular turn. Needs the marks on the pitch. | next |
| **Caught and LBW together (2025 ICC change)** | Given out caught, replay shows no bat: the TV umpire now checks LBW instead of defaulting to not out. | next |
| **Sweep, reverse sweep, switch hit** | The off side is fixed by the batter's stance when the ball comes into play, not by where they end up. Needs new batting clips. | later |
| **LBW and run-out appealed together (2025)** | LBW is checked first. If it is out, the ball is dead and the run-out is not checked. | later |

## 3. Other dismissals

| Scenario | What the player decides | Status |
|---|---|---|
| **Caught behind** | A thin edge or nothing; the noise may be bat on pad. The review plays the ball past the outside edge at 1/80 speed over the sound trace, then the thermal-style replay. The side that lost the call may review it. | in |
| **Stumping** | Back foot in the air, on the line, or grounded behind it when the bails come off. Every stumping is referred: the side-on look closes in on the back foot. Not off a no-ball; a free hit can't be stumped. | in |
| **Run-out, striker's end** | Bat grounded before or after the bails (bat always grounded, as agreed). | in |
| **Glove off the handle** | A catch off a hand that isn't holding the bat isn't off the bat. | next |
| **Bat bounce** | Bat grounded, then in the air as the bails come off: still in (Law 30). | next |
| **Bat-pad catch close in** | Which came first, bat or pad; did it carry. | later |
| **Low catch** | Clean or grounded. There has been no soft signal since June 2023: the third umpire decides from the replays alone. | later |
| **Boundary catch** | Foot on the rope; relay catches. Under the 2025 ICC condition (in the MCC Laws from October 2026), a fielder who leaves the ground from outside the boundary may touch the ball only once while airborne, and must then land inside the field of play. | later |
| **Run-out, non-striker's end** | Direct hit from the ring; the bowler breaking the stumps with the ball in hand, or with the empty hand (not out). | later |
| **Non-striker leaving early** | Out of the ground before the bowler's release: run out (moved into Law 38 in 2022). | later |
| **Hit wicket** | Bat or foot breaks the wicket while playing the shot or setting off. | later |

Club cricket has no TV umpire: there the umpire's call stands for every dismissal, and the replay shows what it was.

## 4. Calls on every ball

| Scenario | Status |
|---|---|
| **Front-foot no-ball**: no part of the front foot, grounded or in the air, behind the popping crease. The TV umpire checks it first after a dismissal (and on a review of a not out). Off a no-ball the batter can't be bowled, caught, LBW or stumped; a run-out still stands. | in |
| **Free hit** after a no-ball in white-ball cricket (none in Tests): out only in the ways allowed off a no-ball. | in |
| **Wides** in white-ball cricket, judged against the off-side guideline. They can't be reviewed: the call stands, and tracking shows what it was. | in |
| **Leg-side wides** | next |
| **Back-foot no-ball**: back foot touching the return crease. | next |
| **High full toss**: above waist height without bouncing is a no-ball. | next |
| **Bouncers**: per-over limits differ by format; a ball over head height is called. | later |
| **Leg byes**: only if the batter played a shot or tried to avoid the ball. (The scorebook already runs leg byes off the pad.) | later |
| **Dead ball**: ball lodged in the helmet or clothing, the bowler losing the ball in the run-up. | later |
| **Penalty runs**: the ball hits a helmet left on the field behind the keeper. | later |

## 5. Pressure and match situations

| Scenario | Status |
|---|---|
| **Player reviews**: the fielding side reviews your not out, or the batter your out. Two an innings in ODIs and T20Is, three in Tests; a review isn't lost when the outcome is umpire's call. The DRS chip counts them down. | in |
| **Pressure balls**: the hat-trick ball, a batter in the nineties, the last over of a chase. Bonus XP. | in |
| **Light and weather**: day, overcast, golden hour and night under lights. | in |
| **The crowd and the big screen**: the screen shows the score, "decision pending" and the decision; after a wicket or an overturned call the camera cuts to the crowd under it. | in |
| **Rain and bad light**: interruptions; a target recalculated. | later |

## 6. Modes

| Mode | Status |
|---|---|
| **Quick match**: endless T20, ODI or Test. | in |
| **Career**: club cricket with no DRS (your call is final), then domestic, international and the final, with less time and finer margins at each step. | in |
| **Daily challenge**: one fixed seed, the same ten balls for everyone; your best for the day is kept on the phone. | in |
| **Survival** (three lives), **time attack** (90 seconds), a **Test match** on a pitch that wears over five days. | in |
| **Tutorial** (five balls) and **drills**: spin, pace and swing, inside edges, no balls, umpire's call, left-handers, run-outs, caught behind, stumpings, wides, full tosses and yorkers, padding up, the back foot. | in |
| **Shareable result card** with the frame of the last decision. | in |
| **Global leaderboards, multiplayer** (head-to-head, async challenges, leagues). | later: needs a server |

Sources for the recent rule changes: ICC, [Several changes made to ICC Playing Conditions](https://www.icc-cricket.com/news/several-changes-made-to-icc-playing-conditions) (2025); ESPNcricinfo, [Stop clock for Tests, no ball change after use of saliva, new DRS protocols and more](https://www.espncricinfo.com/story/icc-playing-conditions-stop-clock-for-tests-no-ball-change-after-use-of-saliva-and-more-1491925); ESPN, [MCC changes law to make boundary catches with 'bunny hops' illegal](https://www.espn.co.uk/cricket/story/_/id/45506991/mcc-changes-rule-make-boundary-catching-bunny-hops-illegal).
ICC, [Men's Test Match Appendix D: DRS and third umpire protocol](https://www.icc-cricket.com/news/mens-test-match-appendix-d-decision-review-system-drs-and-third-umpire-protocol-3-player-review); ICC, [Men's ODI Clause 22: wide ball](https://icc-cricket.com/news/mens-odi-match-clause-22-wide-ball); MCC, [Law 39: stumped](https://www.lords.org/mcc/the-laws/stumped).
