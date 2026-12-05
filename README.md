Not much to see here...

## People Stopwatch

The standalone page is at `/stopwatch/`. Add people and start a stopwatch.
Starting another person pauses the previous person. Repeat turns add to each
person's total. Select **Pause & show report** to pause timing and download a CSV
or print the results. Start any clock to continue from the recorded totals.

The compact grid fits 32 clocks on a laptop screen. More clocks can be added;
the page scrolls when they do not fit.

The session is saved in this browser only. A running stopwatch keeps counting
when the page is closed. **Reset times** keeps the names but discards the times.

Run the stopwatch tests with `node --test tests/stopwatch.test.js`.
