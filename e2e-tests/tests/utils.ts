import {
  Browser,
  Page,
  TestInfo,
  APIRequestContext,
  expect,
} from "@playwright/test";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface UserData {
  name: string;
  username: string;
  email: string;
  password: string;
  position?: string;
  phone?: string;
}

export interface ApiContext {
  request: APIRequestContext;
  token: string;
  apiBaseUrl: string;
}

// ─── Video ───────────────────────────────────────────────────────────────────

export async function saveVideo(page: Page, name: string, testInfo: TestInfo) {
  if (!process.env.VIDEO) return;
  try {
    const video = page.video();
    if (!video) return;
    const newPath = testInfo.outputPath(`${name}.webm`);
    const dir = path.dirname(newPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    await video.saveAs(newPath);
    try {
      const originalPath = await video.path();
      if (originalPath && fs.existsSync(originalPath))
        fs.unlinkSync(originalPath);
    } catch {
      /* ignore */
    }
  } catch (err) {
    console.error(`Failed to save video ${name}:`, err);
  }
}

/** Returns the first visible instance of an element by testId (useful when mobile/desktop duplicate testids exist) */
export function visible(page: Page, testId: string) {
  return page.locator(`[data-testid="${testId}"]:visible`).first();
}

// ─── Auth & Registration ─────────────────────────────────────────────────────

export async function loginUser(page: Page, user: UserData) {
  await page.goto("/login");
  await page.getByTestId("login-email").fill(user.username);
  await page.getByTestId("login-password").fill(user.password);
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/home/, { timeout: 15000 });
  await page.waitForLoadState("networkidle");
}

export async function registerUser(page: Page, user: UserData) {
  await page.goto("/register");
  await page.getByTestId("register-name").fill(user.name);
  await page.getByTestId("register-username").fill(user.username);
  await page.getByTestId("register-email").fill(user.email);

  if (user.phone) {
    await page.getByTestId("register-phone").fill(user.phone);
  }

  await page.getByTestId("register-password").fill(user.password);

  if (user.position) {
    await page.getByTestId("register-position-select").click();
    await page.waitForTimeout(250);
    const option = page.getByTestId(`position-option-${user.position}`);
    await expect(option).toBeVisible();
    await option.click();
  }

  await page.getByTestId("register-submit").click();
  await expect(page).toHaveURL(/\/home/, { timeout: 20000 });
  await page.waitForLoadState("networkidle");
}

export async function getApiContext(
  page: Page,
  _request: APIRequestContext,
): Promise<ApiContext> {
  // Try to get token from localStorage first (might still be there in some flows or dev)
  let token = await page.evaluate(() => localStorage.getItem("authToken"));

  if (!token) {
    const cookies = await page.context().cookies();
    const authCookie = cookies.find((c) => c.name === "authToken");
    token = authCookie?.value || "";
  }

  return {
    request: page.request, // ALWAYS use page.request for shared cookies
    token: token!,
    apiBaseUrl: "", // Use relative paths to take advantage of cookies
  };
}
// ─── Organization ────────────────────────────────────────────────────────────

function execPsqlOnSchemas(queryForSchema: (schema: string) => string) {
  const composeFile = path.resolve(__dirname, "../../docker-compose.yml");
  const sql = ["e2e", "public"].map(queryForSchema).join(" ");
  try {
    const cmd = `docker compose -f "${composeFile}" exec -T postgres psql -U pelada -d peladaapp -c "${sql}"`;
    execSync(cmd, { stdio: "ignore" });
  } catch {
    /* ignore */
  }
}

/**
 * Grant allow_org_creation=true for a user by email in the e2e and public schema.
 * Required because new users default to allow_org_creation=false.
 */
export function grantOrgCreation(email: string) {
  execPsqlOnSchemas(
    (schema) =>
      `UPDATE \\"${schema}\\".\\"Users\\" SET allow_org_creation = TRUE WHERE email = '${email}';`,
  );
}

/**
 * Enable premium feature flags for an organization in the E2E and public schema.
 */
export function enableFeatureFlags(orgId: string) {
  execPsqlOnSchemas(
    (schema) =>
      `UPDATE \\"${schema}\\".\\"OrganizationFeatureFlags\\" SET finance_control = TRUE, waha_communications = TRUE, player_characteristics = TRUE, monthly_substitutions = TRUE, org_statistics = TRUE, peer_voting = TRUE WHERE organization_id = '${orgId}';`,
  );
}

/**
 * Promote user to global admin (super admin) in the E2E and public schema.
 */
export function promoteToGlobalAdmin(email: string) {
  execPsqlOnSchemas(
    (schema) =>
      `UPDATE \\"${schema}\\".\\"Users\\" SET is_super_admin = TRUE WHERE email = '${email}';`,
  );
}

export async function createOrganization(page: Page, orgName: string) {
  await page.goto("/home");
  await page.waitForLoadState("networkidle");
  await page
    .getByTestId("create-org-open-dialog")
    .or(page.getByTestId("create-org-button"))
    .click();
  await page.getByTestId("org-name-input").fill(orgName);
  await page.getByTestId("org-submit-button").click();

  await expect(page.getByTestId(`org-link-${orgName}`)).toBeVisible({
    timeout: 15000,
  });
  await page.getByTestId(`org-link-${orgName}`).click();
  await expect(page).toHaveURL(/\/organizations\/[^\/]+/, { timeout: 15000 });
  await page.waitForLoadState("networkidle");
}

/** Register user + create org in one call. Returns the org URL. */
export async function registerAndCreateOrg(
  page: Page,
  user: UserData,
  orgName: string,
): Promise<string> {
  await registerUser(page, user);
  // Grant org creation permission since new users default to false.
  grantOrgCreation(user.email);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await createOrganization(page, orgName);

  // Enable feature flags to unlock all tabs for tests by default
  const orgId = getOrgIdFromUrl(page.url());
  enableFeatureFlags(orgId);
  await page.reload();
  await page.waitForLoadState("networkidle");

  return page.url();
}

export function getOrgIdFromUrl(url: string): string {
  const parts = url.split("/");
  const idx = parts.indexOf("organizations");
  if (idx !== -1 && parts[idx + 1]) {
    return parts[idx + 1].split("?")[0];
  }
  throw new Error(`Could not extract organization ID from URL: ${url}`);
}

export function getPeladaIdFromUrl(url: string): string {
  const parts = url.split("/");
  const idx = parts.indexOf("peladas");
  if (idx !== -1 && parts[idx + 1]) {
    return parts[idx + 1].split("?")[0].split("/")[0];
  }
  throw new Error(`Could not extract pelada ID from URL: ${url}`);
}

// ─── Invitation & Player Setup ───────────────────────────────────────────────

export async function invitePlayerByEmail(
  page: Page,
  email: string,
): Promise<string> {
  const inviteBtn = page.getByTestId("members-invite-button");

  // If we're already on the management page, skip navigation
  if (!(await inviteBtn.isVisible())) {
    const mgmtTarget = page
      .getByTestId("org-management-button")
      .or(page.getByRole("button", { name: /ELENCO|ROSTER/i }))
      .or(page.getByRole("link", { name: /MANAGEMENT|GERENCIAMENTO/i }))
      .first();

    if (await mgmtTarget.isVisible()) {
      await mgmtTarget.click();
    } else {
      try {
        const orgId = getOrgIdFromUrl(page.url());
        await page.goto(`/organizations/${orgId}/management?tab=members`);
      } catch {
        /* fallback */
      }
    }
  }

  await expect(inviteBtn).toBeVisible({ timeout: 15000 });
  await inviteBtn.click();
  await page.getByTestId("invite-email-input").fill(email);
  await page.getByTestId("send-invite-button").click();
  await expect(page.getByTestId("invite-success-alert")).toBeVisible({
    timeout: 15000,
  });

  // The UI displays the token/link in 'invitation-link-text'
  const linkText = await page.getByTestId("invitation-link-text").innerText();
  await page.getByTestId("invite-dialog-close-button").click();

  const rawText = linkText.trim();
  let token = "";

  if (rawText.includes("token=")) {
    const match = rawText.match(/[?&]token=([^&?#]+)/);
    if (match) token = match[1];
  } else if (rawText.includes("t=")) {
    const match = rawText.match(/[?&]t=([^&?#]+)/);
    if (match) token = match[1];
  } else if (rawText.startsWith("http")) {
    try {
      const url = new URL(rawText);
      token = url.searchParams.get("token") || url.searchParams.get("t") || "";
      if (!token) {
        const segments = url.pathname.split("/").filter((s) => s !== "");
        const last = segments.pop();
        if (last && last !== "first-access") token = last;
      }
    } catch (e) {
      const parts = rawText.split("/").filter((s) => s !== "");
      const last = parts.pop() || "";
      token = last.split("?")[0];
    }
  } else {
    token = rawText;
  }

  // Cleanup if we somehow took 'first-access' as token
  if (token === "first-access") token = "";

  // Return the relative link with ONLY the clean token
  return `/first-access?token=${token}&email=${encodeURIComponent(email)}`;
}

/** Register an invited player via first-access link and accept the invitation. */
export async function setupInvitedPlayer(
  browser: Browser,
  inviteLink: string,
  player: UserData,
  orgName: string,
  videoOptions: object = {},
): Promise<void> {
  const ctx = await browser.newContext(videoOptions);
  const page = await ctx.newPage();

  // Navigate to the invite link (relative or absolute)
  await page.goto(inviteLink);

  // Robust wait for form
  await expect(page.getByTestId("first-access-name")).toBeVisible({
    timeout: 15000,
  });

  // Extra check: ensure we didn't end up on a broken URL
  const currentUrl = page.url();

  await page.getByTestId("first-access-name").fill(player.name);
  await page.getByTestId("first-access-username").fill(player.username);
  await page.getByTestId("first-access-password").fill(player.password);

  if (player.position) {
    const posLabel = page.getByTestId("first-access-position-select");
    if (await posLabel.isVisible()) {
      await posLabel.click();
      await page.getByTestId(`position-option-${player.position}`).click();
    }
  }

  await page.getByTestId("first-access-submit").click();

  // Wait for success and redirect
  await expect(page).toHaveURL(/\/home/, { timeout: 20000 });

  await acceptPendingInvitation(page, orgName);
  await ctx.close();
}

export async function acceptPendingInvitation(page: Page, orgName: string) {
  await page.goto("/home");
  await page.waitForLoadState("networkidle");

  const orgLink = page.getByTestId(`org-link-${orgName}`);
  const inviteCard = page.getByTestId(`invitation-card-${orgName}`);

  await expect(async () => {
    if (!(await inviteCard.isVisible()) && !(await orgLink.isVisible())) {
      await page.reload();
      await page.waitForLoadState("networkidle");
    }
    expect(
      (await inviteCard.isVisible()) || (await orgLink.isVisible()),
    ).toBeTruthy();
  }).toPass({ timeout: 15000 });

  if (await inviteCard.isVisible()) {
    await page.getByTestId(`accept-invitation-${orgName}`).click();
    await expect(async () => {
      if (!(await orgLink.isVisible())) {
        await page.goto("/home");
        await page.waitForLoadState("networkidle");
      }
      await expect(orgLink).toBeVisible({ timeout: 5000 });
    }).toPass({ timeout: 15000 });
  }

  await orgLink.click();
}

/** Create players via API (faster than UI invitation flow). */
export async function createPlayerViaApi(
  api: ApiContext,
  orgId: string,
  name: string,
): Promise<number> {
  const res = await api.request.post(
    `${api.apiBaseUrl}/api/organizations/${orgId}/invite`,
    {
      data: { name },
    },
  );
  const data = await res.json();
  const userId = data.user_id;

  await api.request.post(`${api.apiBaseUrl}/api/players`, {
    data: { organization_id: orgId, user_id: userId, grade: 5 },
  });

  return userId;
}

// ─── Membership ──────────────────────────────────────────────────────────────

export async function makeMensalista(page: Page, playerName: string) {
  const mgmtBtn = page.getByTestId("org-management-button");
  const mgmtContainer = page.getByTestId("org-mgmt-container");

  if (!(await mgmtContainer.isVisible())) {
    await mgmtBtn.click();
    await expect(page.getByTestId("org-mgmt-container")).toBeVisible({
      timeout: 10000,
    });
  }

  // Make sure we are on the members tab (default)
  const membersTab = page.getByTestId("mgmt-tab-members");
  if (await membersTab.isVisible()) {
    await membersTab.click();
  }

  const memberRow = page.locator("li").filter({ hasText: playerName });
  await expect(memberRow).toBeVisible({ timeout: 10000 });

  const combobox = memberRow.getByRole("combobox");
  const currentValue = await combobox.innerText();
  if (currentValue.trim() === "Mensalista") {
    return;
  }

  await combobox.click();

  const responsePromise = page.waitForResponse(
    (resp) =>
      resp.url().includes("/api/players/") &&
      resp.request().method() === "PUT" &&
      resp.status() === 200,
    { timeout: 15000 },
  );

  await page.getByRole("option", { name: "Mensalista", exact: true }).click();
  await responsePromise;
  await expect(page.locator("#menu-")).toBeHidden();
}

export async function addPlayerBySearch(page: Page, query: string) {
  const mgmtBtn = page
    .getByTestId("org-management-button")
    .or(page.getByRole("link", { name: /MANAGEMENT|GERENCIAMENTO/i }));
  await expect(mgmtBtn).toBeVisible({ timeout: 10000 });
  await mgmtBtn.click();
  await page.getByTestId("members-add-button").click();

  const searchInput = page.locator('input[placeholder="Name / Email"]');
  await searchInput.fill(query);
  await page.waitForTimeout(1000); // Debounce
  await page.getByRole("checkbox").first().click();
  await page
    .getByRole("button", { name: /Add selected|Adicionar selecionados/i })
    .click();
}

// ─── Pelada Lifecycle ────────────────────────────────────────────────────────

/** Creates a pelada from the org detail page. Returns the pelada ID. */
export async function createPelada(
  page: Page,
  notifyCasualPlayers?: boolean,
): Promise<string> {
  const switchInput = page.locator('input[name="notifyCasualPlayers"]');
  if (await switchInput.isVisible()) {
    await expect(switchInput).toBeChecked();
    if (notifyCasualPlayers === false) {
      await switchInput.uncheck();
    }
  }
  await page
    .getByTestId("create-pelada-submit")
    .or(page.getByRole("button", { name: /Criar pelada|Create pelada/i }))
    .click();
  await expect(page).toHaveURL(/\/peladas\/[^\/]+\/attendance/, {
    timeout: 15000,
  });
  return getPeladaIdFromUrl(page.url());
}

/** Confirms the current user's attendance and closes the attendance list. */
export async function confirmAndCloseAttendance(page: Page): Promise<void> {
  await page
    .getByTestId("attendance-confirm-button")
    .or(page.getByTestId("attendance-card-confirm"))
    .first()
    .click();
  await closeAttendance(page);
}

/** Close attendance without confirming (for tests that don't need the owner confirmed). */
export async function closeAttendance(page: Page): Promise<void> {
  await page.getByTestId("close-attendance-button").click();
  await page.getByTestId("confirm-close-attendance-button").click();
  const nextToTeamsBtn = page.getByTestId("wizard-next-to-teams");
  const teamsViewBtn = page.getByTestId("wizard-next-to-schedule");
  await expect(nextToTeamsBtn.or(teamsViewBtn).first()).toBeVisible({
    timeout: 15000,
  });
  if (await nextToTeamsBtn.isVisible()) {
    await nextToTeamsBtn.click();
  }
  await expect(page).toHaveURL(/\/peladas\/[^\/]+$/, { timeout: 15000 });
}
/** Batch-confirm players and close attendance via API. */
export async function confirmAndCloseAttendanceViaApi(
  api: ApiContext,
  orgId: string,
  peladaId: string,
): Promise<void> {
  const playersRes = await api.request.get(
    `${api.apiBaseUrl}/api/organizations/${orgId}/players`,
  );
  if (!playersRes.ok()) {
    throw new Error(
      `Failed to fetch players: ${playersRes.status()} ${await playersRes.text()}`,
    );
  }
  const players = await playersRes.json();

  await api.request.post(
    `${api.apiBaseUrl}/api/peladas/${peladaId}/attendance/batch`,
    {
      data: { player_ids: players.map((p: any) => p.id), status: "confirmed" },
    },
  );

  const closeRes = await api.request.put(
    `${api.apiBaseUrl}/api/peladas/${peladaId}`,
    {
      data: { status: "open" },
    },
  );
  if (!closeRes.ok()) {
    throw new Error(
      `Failed to close attendance: ${closeRes.status()} ${await closeRes.text()}`,
    );
  }
}

// ─── Teams & Schedule ────────────────────────────────────────────────────────

export async function setupTeams(
  page: Page,
  options: {
    count?: number;
    playersPerTeam?: number;
    randomize?: boolean;
  } = {},
) {
  const { count = 2, playersPerTeam, randomize = false } = options;

  // Use the placeholder button to create teams
  const initialCount = await page.getByTestId("team-card-name").count();
  for (let i = 0; i < count; i++) {
    await page
      .getByText(/Adicionar Time|Add Team/i)
      .first()
      .click();
    await expect(page.getByTestId("team-card-name")).toHaveCount(
      initialCount + i + 1,
      { timeout: 10000 },
    );
  }

  if (playersPerTeam) {
    const perTeamValueLoc = page
      .locator("text=/PER TEAM|POR TIME/i")
      .locator("xpath=..")
      .locator("h6");
    let currentValueStr = await perTeamValueLoc.innerText();
    let currentValue = parseInt(currentValueStr, 10);

    const incrementBtn = page.getByTestId("players-per-team-increment");
    const decrementBtn = page.getByTestId("players-per-team-decrement");

    while (currentValue < playersPerTeam) {
      await incrementBtn.click();
      await page.waitForTimeout(200);
      currentValue++;
    }
    while (currentValue > playersPerTeam) {
      await decrementBtn.click();
      await page.waitForTimeout(200);
      currentValue--;
    }
  }

  if (randomize) {
    await page
      .getByTestId("randomize-teams-button")
      .or(page.getByTestId("draw-again-button"))
      .click();
    // Handle the confirmation dialog
    const confirmRandBtn = page.getByTestId("confirm-randomize-button");
    if (await confirmRandBtn.isVisible({ timeout: 3000 })) {
      await confirmRandBtn.click();
    }
    const confirmBtn = page.getByTestId("pretty-confirm-button");
    if (await confirmBtn.isVisible({ timeout: 2000 })) {
      await confirmBtn.click();
    }
    await expect(page.getByRole("dialog")).not.toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId("team-card-name").first()).toBeVisible({
      timeout: 10000,
    });
  }
}

export async function buildAndUseSchedule(page: Page) {
  await page.getByTestId("wizard-next-to-schedule").click();
  await expect(page.locator("tbody tr").first()).toBeVisible({
    timeout: 15000,
  });

  const useBtn = page.getByTestId("save-schedule-button");
  await expect(useBtn).toBeEnabled({ timeout: 15000 });
  await useBtn.click();
  await expect(page).toHaveURL(/\/peladas\/[^\/]+$/, { timeout: 15000 });
}

export async function startPelada(page: Page) {
  if (!page.url().includes("/build-schedule") && !page.url().includes("/summary")) {
    const nextBtn = page.getByTestId("wizard-next-to-schedule");
    await expect(nextBtn).toBeVisible({ timeout: 15000 });
    await nextBtn.click();
    await expect(page).toHaveURL(/\/peladas\/[^\/]+\/build-schedule/, {
      timeout: 15000,
    });
  }
  if (page.url().includes("/build-schedule")) {
    const nextSummaryBtn = page.getByTestId("wizard-next-to-summary");
    await expect(nextSummaryBtn).toBeVisible({ timeout: 15000 });
    await expect(nextSummaryBtn).toBeEnabled({ timeout: 15000 });
    await nextSummaryBtn.click();
    await expect(page).toHaveURL(/\/peladas\/[^\/]+\/summary/, {
      timeout: 15000,
    });
  }
  const startBtn = page.getByTestId("start-pelada-button");
  await expect(startBtn).toBeVisible({ timeout: 15000 });
  await expect(startBtn).toBeEnabled({ timeout: 15000 });
  await startBtn.click();
  await expect(page).toHaveURL(/\/peladas\/[^\/]+\/matches/, {
    timeout: 15000,
  });
}

// ─── Composite Setup Helpers ─────────────────────────────────────────────────

/** Full setup: register, create org, create pelada, confirm attendance, close attendance. */
export async function setupOrgAndPelada(
  page: Page,
  user: UserData,
  orgName: string,
): Promise<{ orgUrl: string; peladaId: string }> {
  await registerAndCreateOrg(page, user, orgName);
  const orgUrl = page.url();

  // Navigate to org detail to create pelada
  await page.goto("/home");
  await page.getByTestId(`org-link-${orgName}`).click();
  await page.waitForURL(/\/organizations\/[^\/]+/, { timeout: 15000 });

  const peladaId = await createPelada(page);
  return { orgUrl, peladaId };
}

/** Full match-day setup: org, players, pelada, teams, schedule, start. */
export async function setupMatchDay(
  page: Page,
  browser: Browser,
  user: UserData,
  orgName: string,
  player2: UserData,
): Promise<{ peladaId: string; orgId: string }> {
  await registerAndCreateOrg(page, user, orgName);

  const p2Invite = await invitePlayerByEmail(page, player2.email);
  await setupInvitedPlayer(browser, p2Invite, player2, orgName);

  await page.goto("/home");
  await page.getByTestId(`org-link-${orgName}`).click();
  await page.waitForURL(/\/organizations\/[^\/]+/, { timeout: 15000 });
  const orgId = getOrgIdFromUrl(page.url());

  const peladaId = await createPelada(page);

  // Confirm owner + confirm pending player
  await page
    .getByTestId("attendance-confirm-button")
    .or(page.getByTestId("attendance-card-confirm"))
    .first()
    .click();
  await page.getByRole("tab", { name: /Pendente|Pending/i }).click();
  await page.getByTestId("attendance-card-confirm").first().click();

  await closeAttendance(page);

  await setupTeams(page, { count: 2, playersPerTeam: 1, randomize: true });
  await buildAndUseSchedule(page);
  await startPelada(page);

  return { peladaId, orgId };
}

export function expirePeladaVotingWindow(peladaId: string) {
  const sql = `UPDATE \\"e2e\\".\\"Peladas\\" SET closed_at = NOW() - INTERVAL '26 hours' WHERE id = '${peladaId}'; UPDATE \\"public\\".\\"Peladas\\" SET closed_at = NOW() - INTERVAL '26 hours' WHERE id = '${peladaId}';`;
  execSync(
    `docker compose exec -T postgres psql -U pelada -d peladaapp -c "${sql}"`,
    { stdio: "ignore" },
  );
}

export async function voteFiveStarsForAllVisibleCards(page: Page) {
  const cards = page.getByTestId(/^voting-card-/);
  const count = await cards.count();
  for (let i = 0; i < count; i++) {
    const card = cards.nth(i);
    await card.scrollIntoViewIfNeeded();
    await card.locator("label").nth(4).click();
  }
}
