import { expect, type Page, type TestInfo, test } from "@playwright/test";
import { projectFolder } from "./app.ts";

const MODELS = [
  { id: "opencode/big-pickle", name: "Big Pickle", free: true, images: false },
  { id: "anthropic/claude-sonnet-5-5", name: "Claude Sonnet 5.5", free: false, images: true },
];
const LISTED = { models: MODELS, current: "opencode/big-pickle" };

const openCodeThread = async (page: Page, info: TestInfo, name: string) => {
  const registered = await page.request.post("/api/projects", {
    data: { name: `${name} ${info.project.name}`, workingDirectories: [projectFolder(info, name)] },
  });
  const { project } = await registered.json();
  const created = await page.request.post(`/api/vaults/${project.vaultId}/threads`, { data: { projectId: project.id, providerInstanceId: "opencode" } });
  const { thread } = await created.json();
  return { id: thread.id as string, href: `/vaults/${project.vaultId}?thread=${thread.id}` };
};

test("the model picker recovers from a failed and an empty list without a reload", async ({ page }, info) => {
  const thread = await openCodeThread(page, info, "model-list");
  const answers = [{ status: 502, body: "OpenCode didn't start." }, { json: { models: [], current: null } }, { json: LISTED }];
  await page.route(`**/api/threads/${thread.id}/models`, (route) => route.fulfill(answers.shift() ?? { json: LISTED }));
  await page.goto(thread.href);
  const retry = page.getByRole("button", { name: "Retry loading models" });
  await expect(page.getByText("Models unavailable")).toBeVisible();
  await retry.click();
  await expect(page.getByText("No models", { exact: true })).toBeVisible();
  await retry.click();
  await expect(page.getByRole("combobox", { name: "Model", exact: true })).toHaveValue("opencode/big-pickle");
  await expect(retry).toBeHidden();
});

test("a refused model switch keeps the picker, so another choice works", async ({ page }, info) => {
  const thread = await openCodeThread(page, info, "model-switch");
  await page.route(`**/api/threads/${thread.id}/models`, (route) => route.fulfill({ json: LISTED }));
  await page.route(`**/api/threads/${thread.id}/model`, (route) => route.fulfill({ status: 400, body: "This provider doesn't offer it" }));
  await page.goto(thread.href);
  const picker = page.getByRole("combobox", { name: "Model", exact: true });
  await picker.selectOption("anthropic/claude-sonnet-5-5");
  const alert = page.getByRole("alert").filter({ hasText: "Model not changed" });
  await expect(alert).toBeVisible();
  await expect(picker).toBeEnabled();
  await expect(picker).toHaveValue("opencode/big-pickle");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("refused.png") });

  const { thread: summary } = await (await page.request.get(`/api/threads/${thread.id}`)).json();
  await page.unroute(`**/api/threads/${thread.id}/model`);
  await page.route(`**/api/threads/${thread.id}/model`, (route) => route.fulfill({ json: { thread: { ...summary, model: "anthropic/claude-sonnet-5-5" } } }));
  await picker.selectOption("anthropic/claude-sonnet-5-5");
  await expect(alert).toBeHidden();
  await expect(picker).toHaveValue("anthropic/claude-sonnet-5-5");
});
