# Race Now for Android

A home screen widget for one rider at a [6-v.org](https://6-v.org) track carnival: the event on
now, the rider's next event and how many races away it is, and an estimated time.

The Android version of [Race Now](../RaceNow.md), from
[damian-dixon's fork](https://github.com/damian-dixon/race-day-widget). It shares the iPhone
script's code for results, race list and riders; the Tasker widget is its own. It follows one
rider (the iPhone widget can follow several). Unofficial.

## Install

1. Install **Tasker** (paid) from Google Play, open it and accept its set-up prompts.
2. Save `RaceNow.prj.xml` on the phone, for example in Downloads.
3. In Tasker, if there are no tabs along the bottom, turn off **Beginner Mode** in
   Preferences > UI.
4. Long-press the house icon at the bottom left, choose **Import Project**, and pick the file.
   Allow it to be enabled if asked.
5. Open the new **Race Now** tab, tap **Tasks** at the top, open **Race Now Setup**, and press
   the play button. Pick the race, then the rider. Each list can take up to a minute to load.
6. The phone should offer to add the widget. If it doesn't, long-press the home screen >
   Widgets > Tasker > **Widget v2**, name it exactly `Race Now`, then run the **Race Now** task.
7. Resize it to about 4 columns by 2 rows.
8. Set Tasker to **Unrestricted** battery use in Android's app settings, or updates will stop
   when the phone is idle. Then press the tick in Tasker to save.

## Use

- Tap the widget to refresh it. Tap the rider's name to change rider or race.
- It checks every 5 minutes during racing and less often otherwise.
- **or later**: a break is listed before the race and isn't included in the time.
- **+25m after start**: racing hasn't begun; about 25 minutes after the first race.
- Text too big or small? In Tasker's **Vars** tab add `%RNScale` and set it to, say, `0.9` or `1.2`.

## Rebuild

From the top folder, `node android/src/build.js` combines the iPhone script's data code with
`android/src/tasker.js` to make `RaceNow.prj.xml`.
