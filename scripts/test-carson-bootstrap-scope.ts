import assert from "node:assert/strict";
import { providersForRun, validateRenderedMeetingPage } from "./bootstrap-public-meeting-sources";

const selected = providersForRun({}, "carson-city-school-district");
assert.deepEqual(selected.map(row => row.id), ["carson-city-school-district"], "An explicit provider must never fall back to collecting other jurisdictions");
assert.equal(selected[0].officialSourceUrl, "https://www.carsoncityschools.com/our-district/school-board");
assert.ok(selected[0].includeHosts.includes("drive.google.com"));
assert.throws(() => providersForRun({}, "unknown-source"), /Unknown public meeting provider/);
assert.throws(() => validateRenderedMeetingPage("<title>Just a moment...</title>" + "challenge text ".repeat(100), 200), /challenge_or_error/);
assert.throws(() => validateRenderedMeetingPage("<title>School Board</title>", 403), /http_403/);
assert.doesNotThrow(() => validateRenderedMeetingPage("<title>School Board</title><h1>December 8 board agenda</h1>", 200));
console.log("Targeted browser collection and current Carson school board source passed.");
