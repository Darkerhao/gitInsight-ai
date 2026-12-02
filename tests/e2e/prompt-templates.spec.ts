import { test, expect } from './fixtures';

test('模板可另存、修改、跨项目选择并用于合篇，重开后保留', async ({ page }) => {
  await page.goto('/?aiReady#/generate');
  await page.getByRole('menuitem', { name: '自定义提示词', exact: true }).click();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('前后端合篇').click();
  await button('另存为我的模板').click();
  await expect(page.getByLabel('提示词内容')).toHaveValue(/前端日报.*后端日报/);
  await page.getByLabel('模板名称').fill('项目联调');
  await button('保存模板').click();
  await button('编辑模板').click();
  const instructions = '在今日工作内容下按前端日报和后端日报分段。';
  await page.getByLabel('提示词内容').fill(instructions);
  await button('保存模板').click();
  await button('用于写日报').click();
  const selector = page.locator('.custom-prompt-field .el-select');
  await expect(selector).toContainText('项目联调');
  await page.reload();
  await expect(selector).toContainText('项目联调');
  await selector.click();
  await page.getByRole('option', { name: '前后端合篇', exact: true }).click();
  await expect(page.getByText('选择前后端仓库后，点击「合并生成一篇」即可生成分段日报。')).toBeVisible();
  await selector.click();
  await page.getByRole('option', { name: '项目联调', exact: true }).click();
  await button('合并生成一篇').click();
  await expect.poll(() => page.evaluate(() => window.reportTest.generations.length)).toBe(1);
  expect(await page.evaluate(() => window.reportTest.generations[0])).toMatchObject({
    repoPaths: ['/workspace/a', '/workspace/b'], promptStyle: 'custom', customPrompt: instructions,
  });
  await button('管理模板').click();
  await button('删除模板').click();
  await button('删除').click();
  await expect(button('项目联调')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '通用研发日报' })).toBeVisible();
});

test('旧提示词可继续选用和编辑，新建模板不覆盖旧内容', async ({ page }) => {
  await page.goto('/#/generate');
  await page.evaluate(() => localStorage.setItem('gitinsight:daily-report-prompt', JSON.stringify({ style: 'custom', prompt: '旧版的工作摘要' })));
  await page.reload();
  await expect(page.locator('.custom-prompt-field .el-select')).toContainText('我的自定义提示词');
  await page.getByRole('button', { name: '管理模板' }).click();
  await expect(page.getByText('旧版的工作摘要', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '新建模板' }).click();
  await page.getByLabel('模板名称').fill('项目二');
  await page.getByLabel('提示词内容').fill('按功能归类');
  await page.getByRole('button', { name: '保存模板' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: '项目二', exact: true })).toBeVisible();
  await expect(page.getByText('旧版的工作摘要', { exact: true })).toBeVisible();
});
