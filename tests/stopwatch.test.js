const test = require("node:test");
const assert = require("node:assert/strict");
const stopwatch = require("../assets/javascripts/stopwatch.js");

function sessionWithPeople() {
    const session = stopwatch.createSession(1000);
    stopwatch.addPerson(session, "Alex", "alex");
    stopwatch.addPerson(session, "Blair", "blair");
    return session;
}

test("switching people pauses the previous person and adds repeat turns", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "alex", 2000);
    stopwatch.startPerson(session, "blair", 5000);
    stopwatch.startPerson(session, "alex", 7000);
    stopwatch.pauseAll(session, 10000);

    assert.deepEqual(stopwatch.getReport(session, 12000), {
        rows: [
            { name: "Alex", elapsedMs: 6000, turns: 2, share: 75 },
            { name: "Blair", elapsedMs: 2000, turns: 1, share: 25 }
        ],
        totalMs: 8000
    });
    assert.ok(session.people.every(function (person) { return person.startedAt === null; }));
});

test("starting the active person or an unknown person does not interrupt a turn", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "alex", 2000);
    stopwatch.startPerson(session, "alex", 3000);
    stopwatch.startPerson(session, "missing", 4000);
    assert.equal(session.people[0].startedAt, 2000);
    assert.equal(session.people[0].turns, 1);
    assert.equal(stopwatch.getReport(session, 5000).totalMs, 3000);
});

test("showing a report pauses totals without counting time spent viewing it", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "alex", 2000);
    stopwatch.finishSession(session, 5000);
    stopwatch.finishSession(session, 9000);
    assert.equal(session.finishedAt, 5000);
    assert.equal(stopwatch.getReport(session, 20000).totalMs, 3000);
    assert.ok(session.people.every(function (person) { return person.startedAt === null; }));
});

test("any clock can restart directly after a report and keep previous totals", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "alex", 2000);
    stopwatch.finishSession(session, 5000);
    stopwatch.startPerson(session, "blair", 10000);
    assert.equal(session.finishedAt, null);
    stopwatch.startPerson(session, "alex", 20000);
    stopwatch.finishSession(session, 22000);
    assert.deepEqual(stopwatch.getReport(session, 30000).rows.map(function (row) { return row.elapsedMs; }), [5000, 10000]);
    assert.equal(session.people[0].turns, 2);
});

test("people can be added directly after a report without losing recorded time", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "alex", 2000);
    stopwatch.finishSession(session, 5000);
    stopwatch.addPerson(session, "Casey", "casey");
    assert.equal(session.finishedAt, null);
    assert.equal(session.people.length, 3);
    assert.equal(stopwatch.getReport(session, 10000).totalMs, 3000);
    assert.ok(session.people.every(function (person) { return person.startedAt === null; }));
    stopwatch.startPerson(session, "casey", 12000);
    assert.equal(stopwatch.getReport(session, 14000).totalMs, 5000);
});

test("a running timer survives reload and includes time spent away from the page", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "blair", 2000);
    const restored = stopwatch.restoreSession(JSON.stringify(session), 62000);
    assert.equal(stopwatch.getReport(restored, 122000).totalMs, 120000);
    stopwatch.startPerson(restored, "alex", 122000);
    assert.equal(restored.people[1].elapsedMs, 120000);
    assert.equal(restored.people.filter(function (person) { return person.startedAt !== null; }).length, 1);
});

test("paused and finished sessions do not accrue time after reload", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "alex", 2000);
    stopwatch.pauseAll(session, 4000);
    const paused = stopwatch.restoreSession(JSON.stringify(session), 10000);
    assert.equal(stopwatch.getReport(paused, 10000).totalMs, 2000);
    stopwatch.finishSession(paused, 11000);
    const finished = stopwatch.restoreSession(JSON.stringify(paused), 20000);
    assert.equal(stopwatch.getReport(finished, 20000).totalMs, 2000);
});

test("reset discards timing data while keeping names", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "alex", 2000);
    stopwatch.finishSession(session, 5000);
    stopwatch.resetSession(session, 10000);
    assert.equal(session.createdAt, 10000);
    assert.equal(session.finishedAt, null);
    assert.deepEqual(session.people.map(function (person) {
        return [person.name, person.elapsedMs, person.startedAt, person.turns];
    }), [["Alex", 0, null, 0], ["Blair", 0, null, 0]]);
});

test("reports handle blank names, zero time, and durations longer than a day", function () {
    const session = sessionWithPeople();
    session.people[0].name = "  ";
    const report = stopwatch.getReport(session, 1000);
    assert.equal(report.rows[0].name, "Person 1");
    assert.equal(report.rows[0].share, 0);
    assert.equal(report.totalMs, 0);
    assert.equal(stopwatch.formatDuration(90061023, 3), "25:01:01.023");
    assert.equal(stopwatch.formatDuration(59999, 1), "00:00:59.9");
    assert.equal(stopwatch.formatDuration(-1, 3), "00:00:00.000");
});

test("CSV preserves names and millisecond totals and escapes spreadsheet formulas", function () {
    const session = sessionWithPeople();
    session.people[0].name = 'Alex, "A"';
    session.people[1].name = "@SUM(1,2)";
    stopwatch.addPerson(session, "  =1+1", "formula");
    stopwatch.startPerson(session, "alex", 2000);
    stopwatch.startPerson(session, "blair", 3234);
    stopwatch.finishSession(session, 5234);
    const csv = stopwatch.toCSV(session, 5234);
    assert.match(csv, /"Alex, ""A""","00:00:01.234","1.234"/);
    assert.match(csv, /"'@SUM\(1,2\)","00:00:02.000","2.000"/);
    assert.match(csv, /"'=1\+1","00:00:00.000","0.000"/);
    assert.match(csv, /"1970-01-01T00:00:05.234Z"\r\n$/);
    assert.equal(csv.split("\r\n").length, 5);
    assert.ok(csv.startsWith('"Person",'));
});

test("older named sessions restore their clocks without retaining the session name", function () {
    const session = sessionWithPeople();
    session.title = "Old session name";
    stopwatch.startPerson(session, "alex", 2000);
    const restored = stopwatch.restoreSession(JSON.stringify(session), 4000);
    assert.equal(Object.hasOwn(restored, "title"), false);
    assert.equal(restored.people[0].name, "Alex");
    assert.equal(stopwatch.getReport(restored, 5000).totalMs, 3000);
    assert.doesNotMatch(stopwatch.toCSV(restored, 5000), /Old session name/);
});

test("invalid saved sessions are rejected instead of running overlapping timers", function () {
    const session = sessionWithPeople();
    session.people.forEach(function (person) { person.startedAt = 2000; });
    assert.throws(function () { stopwatch.restoreSession(JSON.stringify(session), 3000); });
    session.people[1].startedAt = null;
    session.finishedAt = 2500;
    assert.throws(function () { stopwatch.restoreSession(JSON.stringify(session), 3000); });
    session.finishedAt = null;
    session.people[1].id = "alex";
    assert.throws(function () { stopwatch.restoreSession(JSON.stringify(session), 3000); });
    assert.throws(function () { stopwatch.restoreSession("{broken", 3000); });
    assert.throws(function () { stopwatch.restoreSession('{"version":2}', 3000); });
});

test("a clock moving backwards cannot produce negative elapsed time", function () {
    const session = sessionWithPeople();
    stopwatch.startPerson(session, "alex", 5000);
    assert.equal(stopwatch.getReport(session, 4000).totalMs, 0);
    const restored = stopwatch.restoreSession(JSON.stringify(session), 3000);
    stopwatch.pauseAll(restored, 4000);
    assert.equal(restored.people[0].elapsedMs, 1000);
});
