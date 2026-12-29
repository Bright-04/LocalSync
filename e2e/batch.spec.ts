import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join as joinPath } from 'node:path';
import { type Download, expect, type Page, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import { dropConnectionOnce, join, panel, sendFiles, twoDevices } from './devices.ts';

const MB = 1024 * 1024;
const accept = (page: Page) => page.getByRole('button', { name: 'Accept', exact: true });

async function writeTree(root: string, tree: Record<string, Buffer>) {
  for (const [path, data] of Object.entries(tree)) {
    const target = joinPath(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);
  }
}

async function sendFolder(page: Page, folder: string) {
  await page
    .getByLabel('Files to send')
    .setInputFiles({ name: 'mistake.txt', mimeType: 'text/plain', buffer: Buffer.from('no') });
  await page.getByRole('button', { name: 'Remove mistake.txt' }).click();
  await page.getByLabel('More folders').setInputFiles(folder);
  await panel(page).getByRole('button', { name: 'Send', exact: true }).click();
}

async function expectZip(download: Download, tree: Record<string, Buffer>) {
  const opened = unzipSync(await readFile(await download.path()));
  expect(Object.keys(opened).sort()).toEqual(Object.keys(tree).sort());
  for (const [path, data] of Object.entries(tree)) {
    expect(Buffer.from(opened[path] as Uint8Array).equals(data), path).toBe(true);
  }
}

test('sends a folder, and the receiver chooses and renames', async ({ browser }, info) => {
  const { sender, receiver, problems, close } = await twoDevices(browser);
  const photo = randomBytes(2 * MB + 5);
  const notes = Buffer.from('notes');
  await writeTree(info.outputPath('trip'), {
    'day 1/photo.jpg': photo,
    'day 1/.settings': notes,
    'unwanted.bin': randomBytes(100),
    'empty.txt': Buffer.alloc(0),
  });
  await sendFolder(sender, info.outputPath('trip'));

  await expect(receiver.getByTestId('card').getByText('trip', { exact: true })).toBeVisible();
  await expect(receiver.getByTestId('card')).toContainText('From Laptop · 4 files');
  await receiver.getByRole('button', { name: 'Choose or rename' }).click();
  await receiver.getByLabel('Receive trip/unwanted.bin').uncheck();
  await receiver.getByLabel('Name for trip/day 1/photo.jpg').fill('../best.jpg');
  const download = receiver.waitForEvent('download');
  await receiver.getByRole('button', { name: 'Accept 3 of 4' }).click();

  expect((await download).suggestedFilename()).toBe('trip.zip');
  await expectZip(await download, {
    'trip/day 1/_best.jpg': photo,
    'trip/day 1/.settings': notes,
    'trip/empty.txt': Buffer.alloc(0),
  });
  await expect(sender.getByText('Delivered and verified, 1 not wanted')).toBeVisible();
  await expect(receiver.getByText('Received and verified, 1 not wanted')).toBeVisible();
  expect(problems).toEqual([]);
  await close();
});

test('sends to two devices, who answer separately', async ({ browser }) => {
  const { sender, receiver, code, close } = await twoDevices(browser);
  const context = await browser.newContext();
  const tablet = await context.newPage();
  await join(tablet, 'Tablet', code);
  await expect(sender.getByText('Connected directly')).toHaveCount(2, { timeout: 20_000 });

  await sender
    .getByLabel('Files to send')
    .setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await sender.getByRole('checkbox', { name: 'Phone' }).check();
  await sender.getByRole('checkbox', { name: 'Tablet' }).check();
  await panel(sender).getByRole('button', { name: 'Send', exact: true }).click();

  await accept(receiver).click();
  await tablet.getByRole('button', { name: 'Decline' }).click();
  await expect(sender.getByText('Delivered and verified')).toHaveCount(1);
  await expect(sender.getByText('Declined')).toHaveCount(1);
  await context.close();
  await close();
});

test('saves many loose files as one ZIP', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  const files = Array.from({ length: 150 }, (_, i) => ({
    name: `file ${i % 75}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from(`content ${i}`),
  }));
  await sendFiles(sender, files);
  const download = receiver.waitForEvent('download');
  await accept(receiver).click();
  const expected = files.map(({ name, buffer }, i) => [
    i < 75 ? name : name.replace('.txt', ' (2).txt'),
    buffer,
  ]);
  await expectZip(await download, Object.fromEntries(expected));
  await close();
});

/** Deleting the file would not do: Firefox can still read it afterwards. */
function failToRead(name: string) {
  const slice = File.prototype.slice;
  File.prototype.slice = function (...range) {
    if (this.name !== name) return slice.apply(this, range);
    const failing = new Blob();
    failing.arrayBuffer = () => Promise.reject(new DOMException('Gone', 'NotReadableError'));
    return failing;
  };
}

test('delivers the rest when one file cannot be read', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser, undefined, (page) =>
    page.addInitScript(failToRead, 'gone.txt'),
  );
  const text = (name: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(name) });
  await sendFiles(sender, [text('gone.txt'), text('ok.txt')]);

  const download = receiver.waitForEvent('download');
  await accept(receiver).click();
  expect((await download).suggestedFilename()).toBe('ok.txt');
  await expect(sender.getByText('1 of 2 files could not be read.')).toBeVisible();
  await expect(receiver.getByText('1 of 2 files could not be sent.')).toBeVisible();
  await close();
});

test('continues a folder after losing the link', async ({ browser }, info) => {
  const { sender, receiver, close } = await twoDevices(browser, (page) =>
    page.addInitScript(dropConnectionOnce, 'link'),
  );
  const tree = {
    'a.bin': randomBytes(9 * MB + 1),
    'b/c.bin': randomBytes(9 * MB + 2),
    'b/d.txt': Buffer.from('small'),
  };
  await writeTree(info.outputPath('set'), tree);
  await sendFolder(sender, info.outputPath('set'));
  const download = receiver.waitForEvent('download');
  await accept(receiver).click();
  await expectZip(
    await download,
    Object.fromEntries(Object.entries(tree).map(([path, data]) => [`set/${path}`, data])),
  );
  await expect(receiver.locator('html')).toHaveAttribute('data-dropped', 'link');
  await expect(sender.getByText('Delivered and verified')).toBeVisible();
  await close();
});

test('asks again when the receiver reloads halfway', async ({ browser }, info) => {
  const { sender, receiver, close } = await twoDevices(browser);
  const data = randomBytes(60 * MB);
  await writeFile(info.outputPath('big.bin'), data);
  await sendFiles(sender, info.outputPath('big.bin'));
  await accept(receiver).click();
  await expect(receiver.getByText(/^[1-9]\d?%/)).toBeVisible();
  await receiver.reload();

  const download = receiver.waitForEvent('download');
  await accept(receiver).click({ timeout: 30_000 });
  const saved = await readFile(await (await download).path());
  expect(saved.equals(data)).toBe(true);
  await expect(sender.getByText('Delivered and verified')).toBeVisible();
  await close();
});
