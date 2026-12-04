import { expect, test } from "@playwright/test";

// The golden journey shared by every Formbricks SDK. e2e/server/seed.sh created the survey: NPS
// (qa_nps) then open text (qa_feedback), triggered by `qa-action` and targeted to plan = pro.
// e2e/server/assert-response.sh then checks the stored response through the V1 API, so it needs the
// same E2E_USER_ID and E2E_FEEDBACK.
const userId = process.env.E2E_USER_ID ?? `qa-user-local-${Date.now()}`;
const feedback = process.env.E2E_FEEDBACK ?? "Golden journey feedback";

// The JS loader loads the web shell and falls back to the old JS Core once when the server has no
// web shell (Formbricks before 6.3). E2E_EXPECT_SCRIPT ("web-shell" or "old-js-core") pins which one
// this server must end up with, so a run against the pinned pre-6.3 image proves the fallback ran.
const appUrl = process.env.FORMBRICKS_URL ?? "http://localhost:3000";
const webShellUrl = `${appUrl}/js/sdk/web.umd.cjs`;
const oldJsCoreUrl = `${appUrl}/js/formbricks.umd.cjs`;
const expectedScript = process.env.E2E_EXPECT_SCRIPT;

test("golden journey: identify, target, trigger, answer, close", async ({
  page,
  request,
}) => {
  const formbricksLogs: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Formbricks")) {
      formbricksLogs.push(message.text());
      console.log(`[browser ${message.type()}] ${message.text()}`);
    }
  });
  const scriptRequests: string[] = [];
  page.on("request", (pageRequest) => {
    if (pageRequest.resourceType() === "script") {
      scriptRequests.push(pageRequest.url());
    }
  });

  const serverHasWebShell = (await request.get(webShellUrl)).ok();
  if (expectedScript) {
    expect(serverHasWebShell ? "web-shell" : "old-js-core").toBe(
      expectedScript,
    );
  }

  // 1. Set up the SDK (the playground calls setup() on load).
  await page.goto("/");
  await expect(
    page.getByText("formbricks_setup_successful").first(),
  ).toBeVisible();

  // The loader always tries the web shell first, and logs the script it ended up with.
  expect(scriptRequests).toContain(webShellUrl);
  if (serverHasWebShell) {
    expect(formbricksLogs).toContain(`🧱 Formbricks - Loaded ${webShellUrl}`);
    expect(scriptRequests).not.toContain(oldJsCoreUrl);
  } else {
    expect(formbricksLogs).toContainEqual(
      expect.stringContaining(`loaded ${oldJsCoreUrl} instead`),
    );
  }

  // 2. setUserId, then setAttribute(plan = pro).
  await page.getByLabel("User ID", { exact: true }).fill(userId);
  await page.getByRole("button", { name: "Set user ID" }).click();
  await page.getByLabel("Attribute key", { exact: true }).fill("plan");
  await page.getByLabel("Attribute value", { exact: true }).fill("pro");
  await page.getByRole("button", { name: "Set attribute" }).click();

  // 3. track('qa-action').
  await page.getByLabel("Action", { exact: true }).fill("qa-action");
  await page.getByRole("button", { name: "Track action" }).click();

  // 4. The survey targeted to plan = pro appears.
  const survey = page.locator("#formbricks-modal-container #fbjs");
  const npsCard = survey.locator("#questionCard-0");
  await expect(npsCard).toContainText("How likely are you to recommend us?");

  // 5. Answer NPS 9 and the open text, finish, then close the ending card.
  await npsCard.locator('label:has(> input[name="qa_nps"][value="9"])').click();
  await npsCard.locator('[data-fb-part="button-primary"]').click();

  const textCard = survey.locator("#questionCard-1");
  await textCard.locator("#qa_feedback-input").fill(feedback);
  await textCard.locator('[data-fb-part="button-primary"]').click();

  await expect(survey.getByText("Thanks!")).toBeVisible();
  await expect(
    page.getByText("formbricks_response_submitted").first(),
  ).toBeVisible();
  await survey.locator('[data-fb-part="button-close"]').click();
  await expect(survey).toHaveCount(0);
  await expect(
    page.getByText("formbricks_survey_closed").first(),
  ).toBeVisible();
});
