import { type Browser, expect, type Page } from '@playwright/test';

export async function twoDevices(
  browser: Browser,
  prepareReceiver?: (page: Page) => Promise<unknown>,
) {
  const senderContext = await browser.newContext();
  const receiverContext = await browser.newContext({ acceptDownloads: true });
  const sender = await senderContext.newPage();
  const receiver = await receiverContext.newPage();
  await prepareReceiver?.(receiver);

  const problems: string[] = [];
  for (const page of [sender, receiver]) {
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (m) => {
      if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
    });
  }

  await sender.goto('/');
  await sender.getByLabel("This device's name").fill('Laptop');
  await sender.getByRole('button', { name: 'Create a room' }).click();
  const code = await sender.getByTestId('room-code').innerText();
  await receiver.goto('/');
  await receiver.getByLabel("This device's name").fill('Phone');
  await receiver.getByLabel('Or join with a code').fill(code.toLowerCase());
  await receiver.getByRole('button', { name: 'Join' }).click();
  await expect(sender.getByText('Connected directly')).toBeVisible({ timeout: 20_000 });
  await expect(receiver.getByText('Connected directly')).toBeVisible();

  return {
    sender,
    receiver,
    problems,
    close: async () => {
      await senderContext.close();
      await receiverContext.close();
    },
  };
}
