import { CloseCode, MAX_PEERS, type ServerMessage } from '@localsync/protocol';
import { expect, test } from '@playwright/test';

class Client {
  readonly messages: ServerMessage[] = [];
  readonly closed: Promise<number>;
  readonly #socket: WebSocket;

  constructor(base: string, code: string) {
    this.#socket = new WebSocket(`${base.replace('http', 'ws')}/api/rooms/${code}/socket`);
    this.#socket.onmessage = (event) => this.messages.push(JSON.parse(event.data as string));
    this.closed = new Promise((resolve) => {
      this.#socket.onclose = (event) => resolve(event.code);
    });
  }

  async hello(secret: string, name = 'x', pin?: string): Promise<this> {
    if (this.#socket.readyState !== WebSocket.OPEN) {
      await new Promise((resolve) => this.#socket.addEventListener('open', resolve));
    }
    this.send({ t: 'hello', secret: secret.padEnd(20, '-'), name, instance: 'i', pin });
    return this;
  }

  send(message: unknown): void {
    this.#socket.send(JSON.stringify(message));
  }

  async expectMessage<T extends ServerMessage['t']>(t: T) {
    await expect.poll(() => this.messages.some((m) => m.t === t)).toBe(true);
    return this.messages.find((m) => m.t === t) as Extract<ServerMessage, { t: T }>;
  }

  close(): void {
    this.#socket.close();
  }
}

test('relays signals to the right member and stamps the true sender', async ({
  request,
  baseURL,
}) => {
  const { code } = await (await request.post('/api/rooms')).json();
  const a = await new Client(baseURL!, code).hello('a', 'Ann');
  const { id: idA } = await a.expectMessage('welcome');
  const b = await new Client(baseURL!, code).hello('b', 'Bob');
  const welcome = await b.expectMessage('welcome');
  expect(welcome.peers).toMatchObject([{ id: idA, name: 'Ann' }]);
  expect((await a.expectMessage('joined')).peer).toMatchObject({ id: welcome.id, name: 'Bob' });

  b.send({ t: 'signal', to: idA, from: 'forged', data: { hi: 1 } });
  expect(await a.expectMessage('signal')).toEqual({
    t: 'signal',
    from: welcome.id,
    data: { hi: 1 },
  });

  b.close();
  expect((await a.expectMessage('left')).id).toBe(welcome.id);
  a.close();
});

test('refuses unknown rooms, a ninth member and bad messages', async ({ request, baseURL }) => {
  expect(await new Client(baseURL!, 'ZZZZZZ').closed).toBe(CloseCode.RoomNotFound);

  const { code } = await (await request.post('/api/rooms')).json();
  const members: Client[] = [];
  for (let i = 0; i < MAX_PEERS; i += 1) {
    const member = await new Client(baseURL!, code).hello(`member-${i}`);
    await member.expectMessage('welcome');
    members.push(member);
  }
  expect(await (await new Client(baseURL!, code).hello('ninth')).closed).toBe(CloseCode.RoomFull);

  members[0]!.send({ t: 'nonsense' });
  expect(await members[0]!.closed).toBe(CloseCode.BadMessage);
  for (const member of members) member.close();
});

test('a reconnecting tab replaces its old socket without appearing to leave', async ({
  request,
  baseURL,
}) => {
  const { code } = await (await request.post('/api/rooms')).json();
  const watcher = await new Client(baseURL!, code).hello('watcher');
  await watcher.expectMessage('welcome');
  const first = await new Client(baseURL!, code).hello('tab');
  const { id } = await first.expectMessage('welcome');
  const second = await new Client(baseURL!, code).hello('tab');
  expect((await second.expectMessage('welcome')).id).toBe(id);
  expect(await first.closed).toBe(CloseCode.Replaced);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(watcher.messages.some((m) => m.t === 'left')).toBe(false);
  watcher.close();
  second.close();
});

test('a PIN keeps others out, and wrong tries run out', async ({ request, baseURL }) => {
  expect((await request.post('/api/rooms', { data: '12' })).status()).toBe(400);
  const { code } = await (await request.post('/api/rooms', { data: '4821' })).json();
  const join = (pin?: string) => new Client(baseURL!, code).hello(`s${pin}`, 'x', pin);

  expect(await (await join()).closed).toBe(CloseCode.PinNeeded);
  const member = await join('4821');
  await member.expectMessage('welcome');

  for (let i = 0; i < 10; i += 1) {
    expect(await (await join(`000${i}`)).closed).toBe(CloseCode.PinWrong);
  }
  // Even the right PIN has to wait now, or guessing could simply go on.
  expect(await (await join('4821')).closed).toBe(CloseCode.PinLocked);
  member.close();
});

test('a pair room needs no creation and no other code length works', async ({ baseURL }) => {
  const pair = 'ABCDEFGHJKMNPQRSTUVWXYZ234';
  const member = await new Client(baseURL!, pair).hello('a');
  await member.expectMessage('welcome');
  member.close();
  const response = await fetch(`${baseURL}/api/rooms/${pair}5/socket`);
  expect(response.status).toBe(404);
});
