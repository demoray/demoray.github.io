(function () {
    "use strict";

    const STORAGE_KEY = "people-stopwatch-v1";

    function createSession(now) {
        return { version: 1, createdAt: now, finishedAt: null, people: [] };
    }

    function addPerson(session, name, id) {
        session.finishedAt = null;
        session.people.push({
            id: id,
            name: name.trim() || "Person " + (session.people.length + 1),
            elapsedMs: 0,
            startedAt: null,
            turns: 0
        });
    }

    function elapsed(person, now) {
        return person.elapsedMs + (person.startedAt === null ? 0 : Math.max(0, now - person.startedAt));
    }

    function pauseAll(session, now) {
        session.people.forEach(function (person) {
            person.elapsedMs = elapsed(person, now);
            person.startedAt = null;
        });
    }

    function startPerson(session, id, now) {
        const person = session.people.find(function (item) { return item.id === id; });
        if (!person || person.startedAt !== null) return;
        pauseAll(session, now);
        session.finishedAt = null;
        person.startedAt = now;
        person.turns += 1;
    }

    function finishSession(session, now) {
        if (session.finishedAt !== null) return;
        pauseAll(session, now);
        session.finishedAt = now;
    }

    function resetSession(session, now) {
        session.createdAt = now;
        session.finishedAt = null;
        session.people.forEach(function (person) {
            person.elapsedMs = 0;
            person.startedAt = null;
            person.turns = 0;
        });
    }

    function personName(person, index) {
        return person.name.trim() || "Person " + (index + 1);
    }

    function getReport(session, now) {
        const rows = session.people.map(function (person, index) {
            return { name: personName(person, index), elapsedMs: elapsed(person, now), turns: person.turns };
        });
        const totalMs = rows.reduce(function (total, row) { return total + row.elapsedMs; }, 0);
        rows.forEach(function (row) {
            row.share = totalMs === 0 ? 0 : row.elapsedMs / totalMs * 100;
        });
        return { rows: rows, totalMs: totalMs };
    }

    function formatDuration(milliseconds, precision) {
        const ms = Math.max(0, Math.floor(milliseconds));
        const hours = Math.floor(ms / 3600000);
        const minutes = Math.floor(ms / 60000) % 60;
        const seconds = Math.floor(ms / 1000) % 60;
        const fraction = String(ms % 1000).padStart(3, "0").slice(0, precision);
        return [hours, minutes, seconds].map(function (part) {
            return String(part).padStart(2, "0");
        }).join(":") + (fraction ? "." + fraction : "");
    }

    function csvCell(value) {
        let text = String(value);
        // Quoting alone does not stop spreadsheets from evaluating names as formulas.
        if (/^\s*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
        return '"' + text.replace(/"/g, '""') + '"';
    }

    function toCSV(session, now) {
        const rows = [[
            "Person", "Time (HH:MM:SS.mmm)", "Total seconds",
            "Share (%)", "Turns", "Session opened (UTC)", "Report time (UTC)"
        ]];
        getReport(session, now).rows.forEach(function (row) {
            rows.push([
                row.name, formatDuration(row.elapsedMs, 3),
                (row.elapsedMs / 1000).toFixed(3), row.share.toFixed(1), row.turns,
                new Date(session.createdAt).toISOString(),
                session.finishedAt === null ? "" : new Date(session.finishedAt).toISOString()
            ]);
        });
        return rows.map(function (row) { return row.map(csvCell).join(","); }).join("\r\n") + "\r\n";
    }

    function restoreSession(serialized, now) {
        const session = JSON.parse(serialized);
        const validTime = function (value) {
            return Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
        };
        if (!session || session.version !== 1 ||
            !validTime(session.createdAt) ||
            (session.finishedAt !== null && !validTime(session.finishedAt)) ||
            !Array.isArray(session.people)) {
            throw new Error("Invalid saved session");
        }
        const ids = new Set();
        let running = 0;
        session.people.forEach(function (person) {
            if (!person || typeof person.id !== "string" || !person.id || ids.has(person.id) ||
                typeof person.name !== "string" || !validTime(person.elapsedMs) ||
                !Number.isSafeInteger(person.turns) || person.turns < 0 ||
                (person.startedAt !== null && !validTime(person.startedAt))) {
                throw new Error("Invalid saved stopwatch");
            }
            ids.add(person.id);
            person.name = person.name.slice(0, 80);
            if (person.startedAt !== null) {
                running += 1;
                person.startedAt = Math.min(person.startedAt, now);
            }
        });
        if (running > 1 || (session.finishedAt !== null && running)) {
            throw new Error("Invalid running stopwatches");
        }
        delete session.title;
        return session;
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            createSession: createSession, addPerson: addPerson, elapsed: elapsed,
            pauseAll: pauseAll, startPerson: startPerson, finishSession: finishSession,
            resetSession: resetSession, getReport: getReport, formatDuration: formatDuration,
            toCSV: toCSV, restoreSession: restoreSession
        };
    }

    if (typeof document === "undefined") return;
    const app = document.getElementById("stopwatch-app");
    if (!app) return;

    const byId = function (id) { return document.getElementById(id); };
    const peopleList = byId("people");
    const nameInput = byId("person-name");
    const reportSection = byId("report");
    const cards = new Map();
    let session = createSession(Date.now());

    function showStorageWarning(message) {
        const notice = byId("storage-notice");
        notice.textContent = message;
        notice.classList.add("stopwatch-warning");
        notice.setAttribute("role", "alert");
        byId("stopwatch-notes").open = true;
    }

    try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) session = restoreSession(saved, Date.now());
    } catch (error) {
        showStorageWarning("Saved timing data could not be loaded. This page has started a new session. Download your report to keep a copy.");
    }

    function save() {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
        } catch (error) {
            showStorageWarning("Changes cannot be saved in this browser. Keep this page open and download the report before you leave.");
        }
    }

    function updateClocks() {
        const now = Date.now();
        let total = 0;
        session.people.forEach(function (person) {
            const time = elapsed(person, now);
            total += time;
            const output = cards.get(person.id).querySelector('[data-field="time"]');
            const value = formatDuration(time, 1);
            if (output.textContent !== value) output.textContent = value;
        });
        const totalOutput = byId("total-time");
        const totalValue = formatDuration(total, 1);
        if (totalOutput.textContent !== totalValue) totalOutput.textContent = totalValue;
    }

    function renderReport() {
        const report = getReport(session, session.finishedAt);
        const body = byId("report-rows");
        body.replaceChildren();
        report.rows.forEach(function (row) {
            const tr = document.createElement("tr");
            [row.name, formatDuration(row.elapsedMs, 3), row.share.toFixed(1) + "%", row.turns].forEach(function (value, index) {
                const cell = document.createElement(index === 0 ? "th" : "td");
                if (index === 0) cell.scope = "row";
                cell.textContent = value;
                tr.appendChild(cell);
            });
            body.appendChild(tr);
        });
        byId("report-dates").textContent = "Session opened: " + new Date(session.createdAt).toLocaleString() +
            ". Report time: " + new Date(session.finishedAt).toLocaleString() + ".";
        byId("report-total").textContent = formatDuration(report.totalMs, 3);
        byId("report-share").textContent = report.totalMs ? "100.0%" : "0.0%";
        byId("report-turns").textContent = report.rows.reduce(function (total, row) { return total + row.turns; }, 0);
    }

    function render() {
        const showReport = session.finishedAt !== null;
        let active = null;
        const currentIds = new Set(session.people.map(function (person) { return person.id; }));
        cards.forEach(function (card, id) {
            if (!currentIds.has(id)) {
                card.remove();
                cards.delete(id);
            }
        });
        session.people.forEach(function (person, index) {
            let card = cards.get(person.id);
            if (!card) {
                card = byId("person-template").content.firstElementChild.cloneNode(true);
                card.dataset.id = person.id;
                cards.set(person.id, card);
                peopleList.appendChild(card);
            }
            const name = personName(person, index);
            const running = person.startedAt !== null;
            if (running) active = name;
            card.classList.toggle("is-running", running);
            const input = card.querySelector("input");
            if (input.value !== person.name) input.value = person.name;
            input.setAttribute("aria-label", "Name for person " + (index + 1));
            input.title = name;
            const toggle = card.querySelector('[data-action="toggle"]');
            toggle.textContent = running ? "Pause" : "Start";
            toggle.setAttribute("aria-label", (running ? "Pause " : "Start ") + name);
            toggle.setAttribute("aria-pressed", String(running));
            const remove = card.querySelector('[data-action="remove"]');
            remove.setAttribute("aria-label", "Remove " + name);
            remove.title = "Remove " + name;
            card.querySelector('[data-field="time"]').setAttribute("aria-label", "Time for " + name);
            card.querySelector('[data-field="status"]').textContent =
                running ? "Timing now" : person.turns ? "Paused" : "Ready";
        });
        byId("empty-state").hidden = session.people.length !== 0;
        byId("pause-timing").disabled = active === null;
        byId("finish-session").disabled = !session.people.length;
        byId("reset-session").disabled = !session.people.length;
        byId("people-count").textContent = session.people.length + (session.people.length === 1 ? " stopwatch" : " stopwatches");
        byId("session-status").textContent = showReport ? "Timing paused. Start any clock to continue." :
            active === null ? "No one is being timed." : "Timing " + active + ". Everyone else is paused.";
        reportSection.hidden = !showReport;
        if (showReport) renderReport();
        updateClocks();
    }

    function commit() {
        save();
        render();
    }

    byId("add-person-form").addEventListener("submit", function (event) {
        event.preventDefault();
        addPerson(session, nameInput.value, window.crypto.randomUUID());
        nameInput.value = "";
        commit();
        nameInput.focus();
    });

    peopleList.addEventListener("input", function (event) {
        if (!event.target.matches('[data-field="name"]')) return;
        const id = event.target.closest("[data-id]").dataset.id;
        const person = session.people.find(function (item) { return item.id === id; });
        person.name = event.target.value;
        commit();
    });

    peopleList.addEventListener("click", function (event) {
        const button = event.target.closest("button[data-action]");
        if (!button) return;
        const id = button.closest("[data-id]").dataset.id;
        const person = session.people.find(function (item) { return item.id === id; });
        if (button.dataset.action === "toggle") {
            if (person.startedAt !== null) pauseAll(session, Date.now());
            else startPerson(session, id, Date.now());
        } else {
            const index = session.people.indexOf(person);
            if ((person.turns || person.elapsedMs) &&
                !window.confirm("Remove " + personName(person, index) + " and discard their recorded time?")) return;
            session.people.splice(index, 1);
        }
        commit();
        if (button.dataset.action === "remove") nameInput.focus();
    });

    byId("pause-timing").addEventListener("click", function () {
        pauseAll(session, Date.now());
        commit();
    });

    byId("finish-session").addEventListener("click", function () {
        finishSession(session, Date.now());
        commit();
        byId("report-heading").focus();
    });

    byId("back-to-clocks").addEventListener("click", function () {
        session.finishedAt = null;
        commit();
        const firstStart = peopleList.querySelector('[data-action="toggle"]');
        if (firstStart) firstStart.focus();
    });

    byId("reset-session").addEventListener("click", function () {
        const hasTimes = session.finishedAt !== null || session.people.some(function (person) { return person.turns > 0; });
        if (hasTimes && !window.confirm("Reset all times and discard the current report? Names will be kept. Download the report first if you need a copy.")) return;
        resetSession(session, Date.now());
        commit();
    });

    byId("download-report").addEventListener("click", function () {
        const blob = new Blob(["\uFEFF", toCSV(session, session.finishedAt)], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "time-report-" + new Date(session.finishedAt).toISOString().slice(0, 10) + ".csv";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });

    byId("print-report").addEventListener("click", function () { window.print(); });

    window.addEventListener("storage", function (event) {
        if (event.key !== STORAGE_KEY && event.key !== null) return;
        try {
            session = event.newValue ? restoreSession(event.newValue, Date.now()) : createSession(Date.now());
            render();
        } catch (error) {
            showStorageWarning("Saved timing data changed in another tab but could not be loaded. Download this tab's report to keep a copy.");
        }
    });

    app.hidden = false;
    render();
    window.setInterval(updateClocks, 100);
}());
