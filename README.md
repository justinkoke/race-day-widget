# Race Day widget

> Also here: [**Race Now**](RaceNow.md), a simpler widget showing the race on now and when each
> rider's next race is, and an [**Android version**](android/README.md) of it for Tasker
> (one rider). Both came from [damian-dixon's fork](https://github.com/damian-dixon/race-day-widget).

An iPhone home-screen widget that follows one or more riders at a track carnival published on
[6-v.org](https://6-v.org): latest result, the rider's program for the day, and when
their next race is on. It runs in the free [Scriptable](https://scriptable.app) app.

## Install

1. Install **Scriptable** from the App Store.
2. In Scriptable tap **+**, paste in the contents of [`RaceDay.js`](RaceDay.js), and name the script `RaceDay`.
3. Run the script once. A menu opens:
   - **Choose race** – lists the carnivals on the 6-v.org home page. **Auto** (the default)
     follows whichever one is on today, otherwise the next one coming up.
   - **Add rider** – search the start lists and pick a rider.
   - **Preview widget** – shows what the widget will look like.
4. Add a Scriptable widget to the home screen (medium is the main design; small, large and
   the lock-screen rectangle also work), long-press it, **Edit Widget**, and set **Script** to `RaceDay`.

### More than one rider

Use **Add rider** in the menu as many times as you like; **Remove rider** takes one off.
One rider gets the full layout. With several, each rider gets two lines (latest result,
next race and how far away it is): up to 4 on a medium widget, 6 on a large one.

Each widget can also override the saved choice through its **Parameter** field, so different
widgets can follow different riders. Separate riders with commas:

| Parameter | Follows |
| --- | --- |
| `Ava Stone, Ben Okoro` | those riders, at the saved race |
| `auto \| Ava Stone` | that rider, at today's race |
| `Shepparton \| Ava Stone, Ben Okoro` | those riders, at the listed race whose name contains "Shepparton" |
| `https://6-v.org/archive/2027/track/vxmas/scc/ \| Ava Stone` | that rider, at that exact meet |

## What it shows

- **Latest result** and a progress bar of results so far.
- The rider's races in program order, each with a placing, **Next** or **Pending**.
- **Next** line: event number and name, how many races are still to run before it, and a rough
  clock time. The site publishes a running order but no start times, so the time is an estimate
  from how quickly recent results have been coming in; it only appears while racing is under way.
- **Now** line: the race the meet is up to — the first one without a result after the latest
  result published. It appears once racing has started and goes when the program is finished.
- **Upcoming** list (large widget only): the rest of the space is filled with the races still
  to run, in program order, starting with the one on now. Races with a followed rider are
  highlighted and tagged with the rider's first name, and "+N more" says how many are not shown.
  Before racing starts it lists the program from the top.
- Meet name and time of the last update. Before and after racing, the result status
  (Provisional / Final) is shown as well.

## Refreshing

iOS decides when widgets refresh (typically every 5–15 minutes; the script asks for 5 while the
rider still has races to go). The round button opens Scriptable to fetch fresh data straight away.
Tapping anywhere else opens the setup menu.

## Limits

- Only meets with an event index (track carnivals) are supported; road races on the site use a
  different report layout and are left out of the race list.
- Riders are matched by name as printed in the start list.

## Development

`npm test` (Node 22+, no dependencies) runs the script from the top, as Scriptable does, on a
pretend phone against a made-up results site. The tests cover every way the followed riders can
change — adding, removing, changing race, widget parameters, results arriving, riders withdrawn,
no signal, files left by older releases — and redraw every widget size after each change.

`tools/preview.js` runs either script under Node with stand-ins for Scriptable's drawing API and
writes an approximate HTML preview:

    node tools/preview.js "Ava Stone, Ben Okoro" Shepparton --out preview.html
    node tools/preview.js "Ava Stone, Ben Okoro" --script RaceNow --demo 2 --out preview.html

`--demo N` uses the made-up meet from the tests with its first N races run, so previews need
no network and show no real riders.
