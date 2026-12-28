import { expect, type Page, test } from '@playwright/test';
import { sendFiles, twoDevices } from './devices.ts';

const text = (name: string, body: string) => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(body),
});
const accept = (page: Page) => page.getByRole('button', { name: 'Accept', exact: true });

/** Stands in for the folder dialog, which a test cannot operate. */
function fakeFolder() {
  const pick = async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('Inbox', { create: true });
    const old = await (await folder.getFileHandle('a.txt', { create: true })).createWritable();
    await old.write('old');
    await old.close();
    const open = folder.getFileHandle.bind(folder);
    folder.getFileHandle = (name, options) =>
      name.endsWith('.odd') ? Promise.reject(new TypeError('Not allowed')) : open(name, options);
    return folder;
  };
  Object.defineProperty(window, 'showDirectoryPicker', { value: pick });
}

const folderContents = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('Inbox');
    const found: Record<string, string> = {};
    // Not in the TypeScript library of the tests.
    const entries = (
      folder as unknown as { entries: () => AsyncIterable<[string, unknown]> }
    ).entries();
    for await (const [name] of entries) {
      found[name] = await (await (await folder.getFileHandle(name)).getFile()).text();
    }
    return found;
  });

test('saves into a chosen folder without replacing anything', async ({ browser }) => {
  const { sender, receiver, problems, close } = await twoDevices(browser, (page) =>
    page.addInitScript(fakeFolder),
  );
  const downloads: string[] = [];
  receiver.on('download', (download) => downloads.push(download.suggestedFilename()));
  await receiver.getByRole('button', { name: 'Choose a folder' }).click();
  await expect(receiver.getByText('the folder Inbox')).toBeVisible();

  await sendFiles(sender, [text('a.txt', 'new'), text('b.txt', 'bee'), text('c.odd', 'odd')]);
  await accept(receiver).click();
  await expect(
    receiver.getByText('Verified and saved to Inbox, 1 in your downloads'),
  ).toBeVisible();
  expect(await folderContents(receiver)).toEqual({
    'a.txt': 'old',
    'a (2).txt': 'new',
    'b.txt': 'bee',
  });
  expect(downloads).toEqual(['c.odd']);

  // Clearing the list must not touch files the person already has.
  await receiver.getByRole('button', { name: 'Remove' }).click();
  await receiver.getByRole('button', { name: 'Use downloads' }).click();
  const download = receiver.waitForEvent('download');
  await sendFiles(sender, text('d.txt', 'dee'));
  await accept(receiver).click();
  expect((await download).suggestedFilename()).toBe('d.txt');
  expect(Object.keys(await folderContents(receiver)).sort()).toEqual([
    'a (2).txt',
    'a.txt',
    'b.txt',
  ]);
  expect(problems).toEqual([]);
  await close();
});

test('hands received photos to the share sheet of a phone', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser, (page) =>
    page.addInitScript(() => {
      const native = window.matchMedia.bind(window);
      window.matchMedia = (query) =>
        query === '(pointer: coarse)' ? ({ matches: true } as MediaQueryList) : native(query);
      Object.defineProperty(navigator, 'canShare', { value: () => true });
      Object.defineProperty(navigator, 'share', {
        value: async ({ files }: { files: File[] }) => {
          const seen = files.map(({ name, type, size }) => `${name} ${type} ${size}`);
          document.documentElement.dataset.shared = seen.join();
        },
      });
    }),
  );
  await sendFiles(sender, [text('IMG_1.JPG', 'pixels'), text('notes.txt', 'words')]);
  await accept(receiver).click();
  await receiver.getByRole('button', { name: 'Save to Photos' }).click();
  await expect(receiver.locator('html')).toHaveAttribute('data-shared', 'IMG_1.JPG image/jpeg 6');
  await close();
});

test('keeps a history without contents, until told not to', async ({ browser }) => {
  const { sender, receiver, code, close } = await twoDevices(browser);
  await sendFiles(sender, text('plan.txt', 'x'));
  await accept(receiver).click();
  await expect(sender.getByText('Delivered and verified')).toBeVisible();
  await sender.getByRole('button', { name: 'Send text' }).click();
  await sender.getByLabel('Text', { exact: true }).fill('my secret words');
  await sender.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(receiver.getByText('my secret words')).toBeVisible();

  const history = async (page: Page) => {
    await page.getByRole('link', { name: 'LocalSync' }).click();
    await page.getByRole('link', { name: 'History' }).click();
  };
  await history(receiver);
  await expect(receiver.getByRole('listitem')).toHaveCount(2);
  await expect(receiver.getByRole('listitem').first()).toContainText('Plain text');
  await expect(receiver.getByRole('listitem').last()).toContainText('plan.txt');
  await expect(receiver.getByRole('listitem').last()).toContainText('From Laptop');
  await expect(receiver.getByText('my secret words')).toHaveCount(0);
  await receiver.getByRole('button', { name: 'Clear history' }).click();
  await expect(receiver.getByText('Nothing here yet')).toBeVisible();

  await receiver.getByLabel('Keep a history').uncheck();
  await receiver.goto(`/#${code}`);
  // The sender may still show the old connection. The receiver can only show the new one.
  for (const page of [receiver, sender]) {
    await expect(page.getByText('Connected directly')).toBeVisible({ timeout: 20_000 });
  }
  await sendFiles(sender, text('second.txt', 'x'));
  await accept(receiver).click();
  await expect(receiver.getByText('Received and verified')).toBeVisible();
  await history(receiver);
  await expect(receiver.getByText('Nothing here yet')).toBeVisible();

  await history(sender);
  await expect(sender.getByRole('listitem')).toHaveCount(3);
  await expect(sender.getByRole('listitem').last()).toContainText('To Phone');
  await close();
});
