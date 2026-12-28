# Race Now widget

A simpler companion to [Race Day](README.md) for following riders at a track carnival on
[6-v.org](https://6-v.org). It shows three things, large enough to read at a glance:

1. **On now** – the event the meet is up to
2. **Next race** – the rider's next event, and how many races away it is
3. **Est. time** – roughly when that event will be on

With one rider you get the three numbers at full size. With several, the race on now is shown
once at the top and each rider gets a row — next event, how many races away, estimated time —
with whoever races soonest first.

## Credit

Race Now was written in [damian-dixon's fork](https://github.com/damian-dixon/race-day-widget)
of this repository and brought back here; following several riders was added afterwards. It
reuses Race Day's code for reading the 6-v.org results, the race list, rider search, storage
and setup menu, some of it adapted. The three-item summary, the time estimate and the widget
layouts are Race Now's own. Both were made with Claude Code.

Results come from [6-v.org](https://6-v.org). This is an unofficial widget.

## Install

1. Install [Scriptable](https://scriptable.app) from the App Store.
2. Tap **+**, paste in the contents of [`RaceNow.js`](RaceNow.js), and name the script `RaceNow`.
3. Run it, tap **Add rider** (as many times as you like), and pick a race if you don't want
   **Auto**. **Remove rider** takes one off.
4. Add a Scriptable widget to the home screen, long-press it, **Edit Widget**, and set
   **Script** to `RaceNow`. Medium is the easiest to read.

To follow different riders in another widget, set its **Parameter** to `Ava Stone`,
`Ava Stone, Ben Okoro` or `Shepparton | Ava Stone, Ben Okoro`. Tap a widget to refresh it.

### Several riders

| Widget | Shows |
| --- | --- |
| Medium | 2 riders with the event name under each, or 3 on one line each. More are counted as "+N". |
| Large | up to 8 riders, with event names |
| Small | the race on now and up to 3 riders by first name |
| Lock screen rectangle | the race on now and the 2 riders racing soonest |
| Lock screen line and circle | the rider racing soonest |

Riders with no races left come after those still to race, and riders not found in the start
lists come last.

## Good to know

- "On now" is the first event after the latest published result, so it lags if results are late.
- The site publishes no start times. The estimate uses the listed length of each race still to
  run and how fast today is going, so it is rougher the further away the race is.
- **or later** means a break or presentation is listed before the race. Its length isn't
  published and isn't included, so the race could be well after the time shown.
- **+25m after start** is shown before racing begins: about 25 minutes after the first race.
- **if resuming** means there has been no result for 45 minutes: the time assumes racing
  starts again now.
- iOS decides when widgets refresh. Check the "Updated" time.
