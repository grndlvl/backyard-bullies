const { test, expect } = require("@playwright/test");
const AxeBuilder = require("@axe-core/playwright").default;
const { readFile } = require("node:fs/promises");

const visibleRows = (page) => page.locator(".tournament-entry:visible");
const checkbox = (page, type) => page.locator(`#tournament-controls input[value="${type}"]`);
const downloadText = async (download) => readFile(await download.path(), "utf8");

async function sortSchedule(page, value) {
  const select = page.getByLabel("Sort schedule");
  if (await select.isVisible()) return select.selectOption(value);
  if (value === "date") return page.locator("#tournament-sort-date").click();
  const expected = value === "distance-asc" ? "ascending" : "descending";
  for (
    let i = 0;
    i < 2 &&
    (await page.locator("#tournament-distance-heading").getAttribute("aria-sort")) !== expected;
    i++
  ) {
    await page.locator("#tournament-sort-distance").click();
  }
  await expect(page.locator("#tournament-distance-heading")).toHaveAttribute("aria-sort", expected);
}

test.beforeEach(async ({ page }) => {
  await page.route(/googletagmanager|tiktok\.com|google\.com\/(maps|calendar)/, (route) =>
    route.abort(),
  );
  await page.goto("/#tournament-schedule", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#tournament-controls")).toBeVisible();
  await expect(page.locator("#tournament-filter-panel")).not.toHaveAttribute("open");
  await page.locator("#tournament-filter-panel summary").click();
});

test("tournament schedule is grouped under Events, separate from weekly training", async ({
  page,
}) => {
  await expect(page.locator("#camps #tournament-schedule")).toHaveCount(1);
  await expect(page.locator("#schedule #tournament-schedule")).toHaveCount(0);
  const desktopEventsMenu = page.locator("#desktopEventsMenu");
  const desktopTournamentLink = desktopEventsMenu.locator('a[href="#tournament-schedule"]');
  await expect(desktopTournamentLink).toHaveText("Tournament Schedule");
  const mobileTournamentLink = page.locator(
    'nav[aria-label="Mobile"] a[href="#tournament-schedule"]',
  );
  await expect(mobileTournamentLink).toHaveText("Tournament Schedule");
  const eventNavigation = page.getByRole("navigation", { name: "Event sections" });
  await expect(eventNavigation.getByRole("link", { name: "Tournament schedule" })).toHaveAttribute(
    "href",
    "#tournament-schedule",
  );
  await expect(page.locator('#tournament-table th[scope="colgroup"]')).toHaveCount(0);
  await expect(
    page.locator("#tournament-table [data-tournament-month] > tr:first-child > td[colspan='6']"),
  ).toHaveCount(2);
});

test("multiple types use OR, keep overlap once, and support keyboard and history", async ({
  page,
}) => {
  await expect(visibleRows(page)).toHaveCount(12);
  await checkbox(page, "hammer").focus();
  await page.keyboard.press("Space");
  await expect(visibleRows(page)).toHaveCount(3);
  await checkbox(page, "first-year").focus();
  await page.keyboard.press("Space");
  await expect(visibleRows(page)).toHaveCount(5);
  await expect(visibleRows(page).filter({ hasText: "Goldmine Classic" })).toHaveCount(1);
  await expect(page.locator("#tournament-status")).toHaveText(
    "Showing 5 of 12 schedule entries · 5 tournaments to export",
  );
  await page.goBack();
  await expect(visibleRows(page)).toHaveCount(3);
  await expect(checkbox(page, "first-year")).not.toBeChecked();
  await page.goForward();
  await expect(visibleRows(page)).toHaveCount(5);
  await page.reload();
  await page.locator("#tournament-filter-panel summary").click();
  await expect(checkbox(page, "hammer")).toBeChecked();
  await expect(checkbox(page, "first-year")).toBeChecked();
  await page.getByRole("button", { name: "All types", exact: true }).click();
  await expect(visibleRows(page)).toHaveCount(12);
});

test("past tournaments and expired cancellation alerts are absent", async ({ page }) => {
  await expect(page.locator("#club-alerts")).toHaveCount(0);
  await expect(page.locator('.tournament-entry time[datetime="2026-12-05"]')).toHaveCount(0);
  await expect(page.locator('.tournament-entry time[datetime="2026-12-06"]')).toHaveCount(0);
  const dates = await page
    .locator(".tournament-entry time")
    .evaluateAll((times) => times.map((time) => time.dateTime));
  expect(dates.every((date) => date >= "2026-12-29")).toBe(true);
  await expect(visibleRows(page).first()).toContainText("Goldmine Classic");
  await checkbox(page, "first-year").check();
  await sortSchedule(page, "distance-asc");
  await expect(visibleRows(page)).toHaveCount(2);
  await expect(page.locator("#tournament-export")).toHaveText("Download selection (2 events, ICS)");
});

test("existing schedule priority links open a filtered list, move focus, and survive a fresh load", async ({
  page,
}) => {
  const link = page
    .locator("#tournament-schedule")
    .getByRole("link", { name: "SC USAW/Palmetto", exact: true });
  await expect(page.locator("footer [data-tournament-link]")).toHaveCount(0);
  const href = await link.getAttribute("href");
  await link.click();
  await expect(visibleRows(page)).toHaveCount(1);
  await expect(page.locator("#tournament-heading")).toBeFocused();
  await expect(visibleRows(page).filter({ hasText: "Palmetto League Championship" })).toHaveCount(
    1,
  );
  await page.goto(href);
  await expect(checkbox(page, "palmetto")).toBeChecked();
  await expect(visibleRows(page)).toHaveCount(1);
});

test("distance sorting is global, shows years, and restores month grouping", async ({ page }) => {
  await expect(page.locator(".tournament-year:visible")).toHaveCount(0);
  await sortSchedule(page, "distance-asc");
  await expect(visibleRows(page).first()).toContainText("Palmetto League Championship");
  await expect(page.locator(".tournament-year:visible")).toHaveCount(12);
  await expect(page.locator("[data-tournament-month]:visible")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator("#tournament-date-heading")).toHaveAttribute("aria-sort", "ascending");
  await page.goForward();
  await expect(page.locator("#tournament-distance-heading")).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await sortSchedule(page, "distance-desc");
  await expect(visibleRows(page).first()).toContainText("Kids Folkstyle Nationals");
  const tail = await visibleRows(page).evaluateAll((rows) =>
    rows.slice(-3).map((row) => row.cells[4].textContent.trim()),
  );
  expect(tail.every((text) => text === "—" || text === "Varies")).toBe(true);
  await checkbox(page, "first-year").check();
  await expect(visibleRows(page)).toHaveCount(2);
  await expect(visibleRows(page).first()).toContainText("John Wayne Memorial 1st Year");
  await sortSchedule(page, "date");
  await expect(page.locator("[data-tournament-month]:visible")).toHaveCount(1);
  await expect(visibleRows(page).first()).toContainText("John Wayne Memorial 1st Year");
  await expect(page.locator(".tournament-year:visible")).toHaveCount(0);
});

test("type tooltips work with keyboard, hover, tap, and Escape without losing focus", async ({
  page,
}, testInfo) => {
  const trigger = page.locator(
    '.tournament-entry:visible button[aria-label="About National"]:visible',
  );
  const tooltip = page.locator("#tournament-tip-national");
  await trigger.scrollIntoViewIfNeeded();
  await trigger.focus();
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tooltip).toBeHidden();
  await expect(trigger).toBeFocused();
  if (testInfo.project.use.hasTouch) await trigger.tap();
  else await trigger.click();
  await expect(tooltip).toBeVisible();
  await page.locator("#tournament-heading").click();
  await expect(tooltip).toBeHidden();
  if (!testInfo.project.use.hasTouch) {
    await trigger.hover();
    await expect(tooltip).toBeVisible();
    await tooltip.hover();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
  }
});

test("downloaded and filtered calendars preserve dates and exclude rest and duplicates", async ({
  page,
}) => {
  const allDownload = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download upcoming schedule (ICS)" }).click();
  const all = await downloadText(await allDownload);
  expect(all.match(/BEGIN:VEVENT/g)).toHaveLength(9);
  expect(all).not.toContain("SUMMARY:Life U Kid 1st Year");
  expect(all).not.toContain("SUMMARY:Kids Folkstyle Nationals");
  const currentDownload = page.waitForEvent("download");
  await page.locator("#tournament-export").click();
  const current = await downloadText(await currentDownload);
  expect(all).not.toMatch(/DTSTART;VALUE=DATE:2026/);
  expect(current.match(/BEGIN:VEVENT/g)).toHaveLength(9);
  expect(current).toContain("SUMMARY:RAF Next Gen Charlotte");
  expect(current).toContain("DTSTART;VALUE=DATE:20270123\r\nDTEND;VALUE=DATE:20270124");
  expect(current).not.toContain("SUMMARY:Kids Folkstyle Nationals");
  expect(current).not.toContain("SUMMARY:Preseason Nationals");
  expect(current).toContain("DTSTART;VALUE=DATE:20270102\r\nDTEND;VALUE=DATE:20270103");
  expect(current).toContain("DTSTART;VALUE=DATE:20270227\r\nDTEND;VALUE=DATE:20270301");
  await checkbox(page, "hammer").check();
  await checkbox(page, "first-year").check();
  const filteredDownload = page.waitForEvent("download");
  await page.locator("#tournament-export").click();
  const filtered = await downloadText(await filteredDownload);
  expect(filtered.match(/BEGIN:VEVENT/g)).toHaveLength(5);
  expect(new Set(filtered.match(/^UID:.+/gm)).size).toBe(5);
  expect(filtered).not.toContain("SUMMARY:Preseason Nationals");
  expect(filtered).not.toContain("SUMMARY:Life U Kid 1st Year");
  await page.getByRole("button", { name: "All types", exact: true }).click();
  await checkbox(page, "rest").check();
  await expect(visibleRows(page)).toHaveCount(2);
  await expect(page.locator("#tournament-export")).toBeDisabled();
});

test("filtered controls and visible tooltip have no axe violations or horizontal overflow", async ({
  page,
}) => {
  await checkbox(page, "hammer").check();
  await checkbox(page, "first-year").check();
  await sortSchedule(page, "distance-asc");
  await page.locator(".tournament-entry:visible .tournament-type:visible").first().focus();
  const scan = await new AxeBuilder({ page })
    .include("#tournament-schedule")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(scan.violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test("without JavaScript the upcoming schedule and downloadable calendar remain available", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(`${baseURL}/?tournament-type=hammer#tournament-schedule`, {
      waitUntil: "domcontentloaded",
    });
    await expect(visibleRows(page)).toHaveCount(12);
    await expect(page.locator("#tournament-controls")).toBeHidden();
    const response = await page.request.get(`${baseURL}/2026-27-tournament-schedule.ics`);
    expect(response.ok()).toBe(true);
    expect((await response.text()).match(/BEGIN:VEVENT/g)).toHaveLength(9);
  } finally {
    await context.close();
  }
});

test("schema matches the upcoming schedule after past tournaments are removed", async ({
  page,
}) => {
  const result = await page.evaluate(() => {
    const schema = JSON.parse(document.getElementById("tournament-schema").textContent);
    const rows = [...document.querySelectorAll(".tournament-entry")].filter(
      (row) => !row.dataset.tournamentTypes.split(" ").includes("rest"),
    );
    return {
      schema,
      entries: rows.map((row) => ({
        name: row.cells[1].querySelector("p").textContent.trim(),
        dates: [...row.cells[0].querySelectorAll("time")].map((time) => time.dateTime),
        place: row.cells[2].textContent.trim(),
        state: row.cells[3].textContent.trim(),
        kind: row.dataset.tournamentKind,
        canceled: row.dataset.tournamentStatus === "canceled",
      })),
    };
  });
  expect(result.schema.numberOfItems).toBe(10);
  expect(result.schema.itemListElement).toHaveLength(10);
  result.schema.itemListElement.forEach(({ item, position }, index) => {
    const entry = result.entries[index];
    expect(position).toBe(index + 1);
    expect(item["@type"]).toBe("SportsEvent");
    expect(item.name).toBe(entry.name);
    expect(item.startDate).toBe(entry.dates[0]);
    expect(item.endDate).toBe(entry.dates.at(-1));
    expect(item.location.name).toBe(entry.place);
    expect(item.location.address.addressRegion).toBe(entry.state);
    expect(item.description).toContain(entry.kind);
    expect(item.description).toMatch(/tentative/i);
    if (entry.canceled) expect(item.eventStatus).toBe("https://schema.org/EventCancelled");
    else expect(item.eventStatus).toBeUndefined();
  });
  expect(await page.content()).not.toMatch(
    /trunk.?or.?treat|beach[ -]worlds|beach wrestling world|thanksgiving|preseason nationals|white knoll open/i,
  );
  await page
    .locator("#tournament-schedule")
    .getByRole("link", { name: "Protected", exact: true })
    .click();
  await expect(visibleRows(page)).toHaveCount(3);
  await expect(page.locator("#tournament-filter-summary")).toHaveText("1 type selected");
});

test("Nationals is still happening but club nonattendance is explicit and disables its export", async ({
  page,
}) => {
  await checkbox(page, "national").check();
  const row = visibleRows(page);
  await expect(row).toHaveCount(1);
  await expect(row.locator("s")).toHaveText("Kids Folkstyle Nationals");
  await expect(row).toContainText("Club not attending.");
  await expect(row).toContainText("Event still happening.");
  await expect(row).not.toContainText("Canceled");
  await expect(page.locator("#tournament-export")).toBeDisabled();
  await expect(page.locator("#tournament-status")).toContainText(
    "0 tournaments to export · 1 club not attending",
  );
});
