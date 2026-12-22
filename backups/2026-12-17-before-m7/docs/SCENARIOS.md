# Scenarios the game can stage

This lists what is in the game now and suggestions for later. The suggestions are not implemented yet; pick the ones to build next.
Rules follow the MCC Laws and the ICC playing conditions as of December 2026. Check the exact numbers against the
current ICC documents before building a rule-heavy scenario.

Key: **in** = in the phone preview now · **next** = suggested, small step from what exists · **later** = needs new
animation, UI or rules work.

## 1. LBW — what the generator stages now

Every ball is a real flight (swing in the air, dip, deviation off the pitch, pitch bounce) aimed at the batter's pad,
then read by the same DRS logic the review shows. The generator first picks *what kind of shout* to stage, then searches
for a delivery from this bowler on this pitch that produces it, so the mix stays balanced and every ball is physically
possible.

| Shout | DRS reads | Result | Status |
|---|---|---|---|
| Plumb | in line · in line · hitting | Out | in |
| Clipping, more than half the ball in the zone | in line · in line · hitting | Out | in |
| Umpire's call on wickets (less than half the ball in the zone) | … · … · umpire's call | On-field call stands | in |
| Umpire's call on impact | … · umpire's call · hitting | On-field call stands | in |
| Pitched outside off, struck in line, hitting | outside off · in line · hitting | Out | in |
| Pitched outside leg | outside leg | Not out, whatever else | in |
| Struck outside off, shot played | … · outside off | Not out | in |
| Missing leg / missing off | … · missing | Not out | in |
| Bouncing over the stumps: struck high on the pad by a ball still climbing (most often on a fast & bouncy pitch) | … · missing | Not out | in |

Deliveries now: quicks bowl inswing, outswing, seam-up and the slower ball (two pace bands). The off-spinner bowls the
off-break and the arm ball. The leg-spinner bowls the leg-break and the googly. Spinners drift before they turn.

Pitches now: **flat** (true bounce), **fast & bouncy** (hard, cracked, carries), **green seamer** (grass, more seam
and swing), **dry turner** (dusty, big turn, the odd ball keeps low). One pitch per match. Spinners get more overs on a
turner, quicks on a green top.

Match now: a real innings state (T20 or ODI, batting first or chasing a target). The score, overs, this over's balls
and "need N" change every ball. A new over brings a new bowler; a finished innings starts a new match on a new pitch.

The call: 3 seconds from the appeal. No call in time is not out on the field and a wasted ball (no XP, streak lost). The replay is a half-speed look at the bounce and the impact on the same clock.

DRS: panels in the ICC order (Original decision, Pitching, Impact, Wickets, Final decision). The wicket zone uses the
2021 ICC change (zone up to the top of the bails). A ball shown hitting knocks the bails off and rocks the struck stump.
Speed, swing and deviation are shown as Hawk-Eye shows them.

## 2. More LBW situations

| Scenario | What makes it interesting | Status |
|---|---|---|
| **No shot offered** | Struck outside the line of off stump can still be out if the batter made no genuine attempt to play (Law 36). The player must judge intent. | next |
| **Inside edge onto the pad** | Bat first means not out, whatever ball tracking says. Show UltraEdge / Real-Time Snicko; the player listens for the spike. | next |
| **Pad first, then bat** | Still LBW if the rest holds, and a bat-pad catch may also be on. | next |
| **Full toss on the pad / yorker on the toe** | No pitching point: the pitching panel does not apply; tracking projects from impact only. | next |
| **Back-foot LBW, ball keeping low** | Shooters on a worn dry pitch; the batter goes back and is trapped. | next |
| **Batter well down the pitch** | Long projection from impact to the stumps. ICC conditions handle long and very short projections specially; check the current numbers before building. | later |
| **Sweep, reverse sweep, switch hit** | The off side is fixed by the batter's stance when the ball comes into play, not by where they end up. | later |
| **Left-handed batter** | Off and leg swap; mixed partnerships swap every single run. | next |
| **Left-arm bowlers** | Left-arm seam angling across, left-arm orthodox and left-arm wrist spin. | later |
| **Round the wicket** | The angle makes "pitched outside leg" and "impact in line" much closer calls. | next |
| **Reverse swing** | Old ball, late swing the other way; appears later in an innings. | next |
| **Wobble seam / variable bounce** | Unpredictable deviation off the pitch; up-and-down bounce on day 4–5 pitches. | next |
| **Footmarks / rough** | Spinners aim at the rough outside a left-hander's off stump; big, irregular turn. | later |
| **More spin variations** | Doosra, carrom ball, top-spinner, slider, flipper. | next |
| **Dew / damp ball** | Less grip: the spinner's ball skids on instead of turning. | next |
| **Caught and LBW together (2025 ICC change)** | Given out caught, replay shows no bat: the TV umpire now checks LBW instead of defaulting to not out. | next |
| **LBW and run-out appealed together (2025)** | LBW is checked first. If it is out, the ball is dead and the run-out is not checked. | later |

## 3. Other dismissals

| Scenario | What the player decides | Status |
|---|---|---|
| **Caught behind** | Faint edge or not: UltraEdge spike, bat hitting the ground or pad at the same time, glove off the handle (it doesn't count as bat). | next |
| **Bat-pad catch close in** | Which came first, bat or pad; did it carry. | next |
| **Low catch** | Clean or grounded. There has been no soft signal since June 2023: the third umpire decides from the replays alone. | later |
| **Boundary catch** | Foot on the rope; relay catches. Under the 2025 ICC condition (in the MCC Laws from October 2026), a fielder who leaves the ground from outside the boundary may touch the ball only once while airborne, and must then land inside the field of play. | later |
| **Stumping** | Back foot in the air or on the line when the bails come off; the keeper must take the ball behind the stumps. | next |
| **Run-out, striker's end** | Bat grounded before or after the bails (bat always grounded, as agreed). | in |
| **Run-out, non-striker's end** | Direct hit from the ring; the bowler breaking the stumps with the ball in hand, or with the empty hand (not out). | next |
| **Bat bounce** | Bat grounded, then in the air as the bails come off: still in (Law 30). | next |
| **Non-striker leaving early** | Out of the ground before the bowler's release: run out (moved into Law 38 in 2022). | later |
| **Hit wicket** | Bat or foot breaks the wicket while playing the shot or setting off. | later |

## 4. Calls on every ball

| Scenario | Status |
|---|---|
| **Front-foot no-ball**: some part of the front foot behind the popping crease, grounded or in the air. In internationals the TV umpire checks this now. Off a no-ball the batter can't be bowled, caught, LBW or stumped; a run-out still stands. | next |
| **Back-foot no-ball**: back foot touching the return crease. | next |
| **High full toss**: above waist height without bouncing is a no-ball. | next |
| **Bouncers**: per-over limits differ by format; a ball over head height is called. | later |
| **Wides**: leg-side wides in white-ball cricket; off-side guideline lines; the batter moving across changes the call (2022 Law change). | next |
| **Free hit** after a no-ball in white-ball cricket: the batter can be out only in the ways allowed off a no-ball (run out, obstructing the field, hitting the ball twice). | later |
| **Leg byes**: only if the batter played a shot or tried to avoid the ball. | later |
| **Dead ball**: ball lodged in the helmet or clothing, the bowler losing the ball in the run-up. | later |
| **Penalty runs**: the ball hits a helmet left on the field behind the keeper. | later |

## 5. Pressure and match situations

| Scenario | Status |
|---|---|
| **Player reviews**: the fielding captain reviews your not out, or the batter reviews your out. Each team has limited reviews per innings, and a review isn't lost when the outcome is umpire's call. | next |
| **Hat-trick ball, last over of a chase, batter on 99**: bigger XP and streak stakes; the crowd reacts. | next |
| **Light**: day, dusk, under lights (lighting presets exist). | next |
| **Rain and bad light**: interruptions; a target recalculated. | later |

## 6. Ways to use the generator in modes

- **Daily challenge**: one fixed seed, the same ten balls for everyone, a global leaderboard. *next*
- **Career**: club cricket with no DRS (your call is final), then first-class, then internationals with DRS. *later*
- **Difficulty ramp**: more marginal cases (umpire's call, edges, no-shot) as the umpire's rating rises. *next*
- **Drills**: only inside edges, only spinners on a turner, only no-balls. *next*
- **Multiplayer** (planned): both players judge the same ball. Points for being right first, a bonus for matching Hawk-Eye on the marginal ones, head-to-head ladders. *later*

Sources for the recent rule changes: ICC, [Several changes made to ICC Playing Conditions](https://www.icc-cricket.com/news/several-changes-made-to-icc-playing-conditions) (2025); ESPNcricinfo, [Stop clock for Tests, no ball change after use of saliva, new DRS protocols and more](https://www.espncricinfo.com/story/icc-playing-conditions-stop-clock-for-tests-no-ball-change-after-use-of-saliva-and-more-1491925); ESPN, [MCC changes law to make boundary catches with 'bunny hops' illegal](https://www.espn.co.uk/cricket/story/_/id/45506991/mcc-changes-rule-make-boundary-catching-bunny-hops-illegal).
