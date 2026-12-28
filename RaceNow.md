# Race Now widget

A simpler companion to [Race Day](README.md) for following one rider at a track carnival on
[6-v.org](https://6-v.org). It shows three things, large enough to read at a glance:

1. **On now** – the event the meet is up to
2. **Next race** – the rider's next event, and how many races away it is
3. **Est. time** – roughly when that event will be on

## Credit

Race Now is based on [**Race Day** by @justinkoke](https://github.com/justinkoke/race-day-widget).
The code that reads and parses the 6-v.org results, the race list, rider search, storage and
setup menu come from Race Day, some of them adapted. The three-item summary and the widget
layouts are new. The changes were made with Claude Code.

Race Day has no licence file at the time of writing, so this fork does not add one: please ask
its author before reusing the code elsewhere.

Results come from [6-v.org](https://6-v.org). This is an unofficial widget.

## Install

1. Install [Scriptable](https://scriptable.app) from the App Store.
2. Tap **+**, paste in the contents of [`RaceNow.js`](RaceNow.js), and name the script `RaceNow`.
3. Run it, tap **Choose rider**, and pick a race if you don't want **Auto**.
4. Add a Scriptable widget to the home screen, long-press it, **Edit Widget**, and set
   **Script** to `RaceNow`. Medium is the easiest to read.

To follow another rider in a second widget, set its **Parameter** to `Ava Stone` or
`Shepparton | Ava Stone`. Tap a widget to refresh it.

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
