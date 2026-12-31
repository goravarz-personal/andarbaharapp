import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { HOME_GROUP, app, auth, login, makeUser, resetDb, rs } from './helpers';
import { ensureAdminExists } from '../src/bootstrap';
import { prisma } from '../src/lib/prisma';

type Person = Awaited<ReturnType<typeof makeUser>> & { token: string };
let admin: Person;
let ravi: Person;
let meera: Person;

const person = async (name: string, role: 'ADMIN' | 'PLAYER' = 'PLAYER'): Promise<Person> => {
  const user = await makeUser(name, role);
  return { ...user, token: await login(name) };
};

const remove = (who: Person, password = 'password123') =>
  request(app).post('/api/auth/delete-account').set(auth(who.token)).send({ password });

const get = (who: Person, path: string) => request(app).get(`/api${path}`).set(auth(who.token));

/** Ravi wins 500 off Meera. */
async function playNight(): Promise<string> {
  const post = (path: string, body: object) =>
    request(app).post(`/api${path}`).set(auth(admin.token)).send(body);
  const { id } = (await post('/games', { playedOn: new Date().toISOString() }).expect(201)).body.game;
  await post(`/games/${id}/players`, { userId: ravi.id, buyIn: rs(1000) }).expect(201);
  const { game } = (await post(`/games/${id}/players`, { userId: meera.id, buyIn: rs(1000) }).expect(201)).body;
  for (const seat of game.players) {
    const amount = seat.userId === ravi.id ? rs(1500) : rs(500);
    await post(`/games/${id}/players/${seat.id}/cash-out`, { amount }).expect(200);
  }
  return id;
}

beforeEach(async () => {
  await resetDb();
  admin = await person('admin', 'ADMIN');
  ravi = await person('ravi');
  meera = await person('meera');
});

describe('deleting your account', () => {
  it('needs the right password', async () => {
    await remove(ravi, 'wrong').expect(400);
    await get(ravi, '/auth/me').expect(200);
  });

  it('removes somebody who never played altogether, and frees their username', async () => {
    await remove(ravi).expect(200);
    expect(await prisma.user.findUnique({ where: { id: ravi.id } })).toBeNull();
    await get(ravi, '/auth/me').expect(401);
    await request(app)
      .post('/api/auth/signup')
      .send({ username: 'ravi', displayName: 'Ravi', password: 'password123' })
      .expect(201);
  });

  it('keeps the nights they played, without saying whose they were', async () => {
    await prisma.user.update({
      where: { id: ravi.id },
      data: { phone: '+919876543210', email: 'ravi@example.com' },
    });
    const gameId = await playNight();
    await remove(ravi).expect(200);

    const left = await prisma.user.findUniqueOrThrow({ where: { id: ravi.id } });
    expect(left).toMatchObject({ displayName: 'Former player', phone: null, email: null, isActive: false });
    expect(left.username).not.toContain('ravi');

    const { game } = (await get(meera, `/games/${gameId}`).expect(200)).body;
    const seat = game.players.find((row: { userId: string }) => row.userId === ravi.id);
    expect(seat.displayName).toBe('Former player');
    expect(JSON.stringify(game)).not.toMatch(/ravi/i);

    await get(ravi, '/auth/me').expect(403);
    await request(app)
      .post('/api/auth/login')
      .send({ username: 'ravi', password: 'password123' })
      .expect(401);
  });

  it('cannot be undone by an admin or a SuperAdmin', async () => {
    await playNight();
    await remove(ravi).expect(200);
    await prisma.user.update({ where: { id: admin.id }, data: { isSuperAdmin: true } });

    const roster = (await get(admin, '/players?includeInactive=true').expect(200)).body.players;
    expect(roster.map((row: { id: string }) => row.id)).not.toContain(ravi.id);
    const accounts = (await get(admin, '/admin/users').expect(200)).body;
    expect(accounts.total).toBe(2);

    const as = (method: 'post' | 'patch', path: string, body = {}) =>
      request(app)[method](`/api${path}`).set(auth(admin.token)).send(body);
    await as('patch', `/players/${ravi.id}`, { isActive: true }).expect(409);
    await as('patch', `/players/${ravi.id}`, { displayName: 'Ravi' }).expect(409);
    await as('post', `/players/${ravi.id}/reset-password`).expect(409);
    await as('patch', `/admin/users/${ravi.id}`, { isActive: true }).expect(404);
    await as('post', `/admin/users/${ravi.id}/reset-password`).expect(404);
  });

  it('finds the group a new admin', async () => {
    await playNight();
    await remove(admin).expect(200);
    const admins = await prisma.membership.findMany({
      where: { groupId: HOME_GROUP, role: 'ADMIN', leftAt: null },
    });
    expect(admins).toHaveLength(1);
    expect([ravi.id, meera.id]).toContain(admins[0]?.userId);
  });

  it('is refused to a SuperAdmin until somebody else has the job', async () => {
    await prisma.user.update({ where: { id: admin.id }, data: { isSuperAdmin: true } });
    await remove(admin).expect(409);

    await prisma.user.update({ where: { id: ravi.id }, data: { isSuperAdmin: true } });
    await request(app)
      .patch(`/api/admin/users/${admin.id}`)
      .set(auth(ravi.token))
      .send({ isSuperAdmin: false })
      .expect(200);
    await remove(admin).expect(200);

    // The next start must not bring it back with the password it began with.
    await ensureAdminExists();
    expect(await prisma.user.findUnique({ where: { username: 'admin' } })).toBeNull();
  });
});
