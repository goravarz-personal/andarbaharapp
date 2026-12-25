import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { HOME_GROUP, app, auth, login, makeUser, resetDb, rs } from './helpers';
import { ensureAdminExists } from '../src/bootstrap';
import { hashPassword } from '../src/lib/password';
import { prisma } from '../src/lib/prisma';

type Person = Awaited<ReturnType<typeof makeUser>> & { token: string };

/** Somebody signed in, optionally looking at one group in particular. */
const as = (who: { token: string }, groupId?: string) => {
  const headers = { ...auth(who.token), ...(groupId ? { 'X-Group-Id': groupId } : {}) };
  return {
    get: (path: string) => request(app).get(`/api${path}`).set(headers),
    post: (path: string, body = {}) => request(app).post(`/api${path}`).set(headers).send(body),
    patch: (path: string, body = {}) => request(app).patch(`/api${path}`).set(headers).send(body),
    delete: (path: string) => request(app).delete(`/api${path}`).set(headers),
  };
};

let admin: Person;
let ravi: Person;
let meera: Person;

const person = async (name: string, role: 'ADMIN' | 'PLAYER' = 'PLAYER'): Promise<Person> => {
  const user = await makeUser(name, role);
  return { ...user, token: await login(name) };
};

beforeEach(async () => {
  await resetDb();
  admin = await person('admin', 'ADMIN');
  ravi = await person('ravi');
  meera = await person('meera');
});

async function signUp(username: string) {
  const response = await request(app)
    .post('/api/auth/signup')
    .send({ username, displayName: username, password: 'password123', phone: '98765 43210' })
    .expect(201);
  return { id: response.body.user.id as string, token: response.body.token as string };
}

async function startGroup(who: { token: string }, name = 'Office') {
  const response = await as(who).post('/groups', { name }).expect(201);
  return response.body.group.id as string;
}

async function join(boss: { token: string }, groupId: string, who: { token: string }, username: string) {
  await as(boss).post(`/groups/${groupId}/invitations`, { username }).expect(201);
  const { invitations } = (await as(who).get('/groups').expect(200)).body;
  const mine = invitations.find((row: { group: { id: string } }) => row.group.id === groupId);
  await as(who).post(`/invitations/${mine.id}/accept`).expect(200);
}

/** A finished night. The first person listed wins 100 off each of the others. */
async function playNight(boss: { token: string }, groupId: string, userIds: string[]) {
  const me = as(boss, groupId);
  const created = await me.post('/games', { playedOn: new Date().toISOString() }).expect(201);
  const base = `/games/${created.body.game.id}`;
  let game;
  for (const userId of userIds) {
    game = (await me.post(`${base}/players`, { userId, buyIn: rs(1000) }).expect(201)).body.game;
  }
  for (const [index, seat] of game.players.entries()) {
    const amount = index === 0 ? rs(1000 + 100 * (userIds.length - 1)) : rs(900);
    await me.post(`${base}/players/${seat.id}/cash-out`, { amount }).expect(200);
  }
  return created.body.game.id as string;
}

const roleOf = async (groupId: string, userId: string) => {
  const row = await prisma.membership.findUnique({ where: { groupId_userId: { groupId, userId } } });
  return row && !row.leftAt ? row.role : null;
};

describe('signing up', () => {
  it('gives anybody an account, in no group until they start one', async () => {
    const zoya = await signUp('zoya');
    const home = (await as(zoya).get('/home').expect(200)).body;
    expect(home).toMatchObject({ groups: [], invitations: [], recentGames: [] });
    const refused = await as(zoya).get('/games').expect(409);
    expect(refused.body.error.code).toBe('no_group');

    const groupId = await startGroup(zoya);
    expect(await roleOf(groupId, zoya.id)).toBe('ADMIN');
    const me = (await as(zoya).get('/auth/me').expect(200)).body;
    expect(me.groups).toEqual([{ id: groupId, name: 'Office', role: 'ADMIN' }]);
  });

  it('cannot be used to take a name or a role', async () => {
    const taken = await request(app)
      .post('/api/auth/signup')
      .send({ username: 'RAVI', displayName: 'Not Ravi', password: 'password123' })
      .expect(409);
    expect(taken.body.error.details.username).toBeTruthy();

    const pushy = await request(app)
      .post('/api/auth/signup')
      .send({ username: 'pushy', displayName: 'P', password: 'password123', role: 'ADMIN', isSuperAdmin: true })
      .expect(201);
    expect(pushy.body.user).toMatchObject({ role: 'PLAYER', isSuperAdmin: false });
  });
});

describe('keeping groups apart', () => {
  it('shows one group nothing of another', async () => {
    const zoya = await signUp('zoya');
    const office = await startGroup(zoya);
    const theirs = await playNight(admin, HOME_GROUP, [ravi.id, meera.id]);
    const outsider = as(zoya, office);

    expect((await outsider.get('/games')).body.games).toEqual([]);
    expect((await outsider.get('/players')).body.players).toHaveLength(1);
    expect((await outsider.get('/stats')).body.overview.nights).toBe(0);
    expect((await outsider.get('/players/leaderboard')).body.leaderboard).toHaveLength(1);
    expect((await outsider.get('/changes')).body.changes).toHaveLength(1);
    await outsider.get(`/players/${ravi.id}`).expect(404);
    await outsider.get(`/games?playerId=${ravi.id}`).expect(200, { games: [] });

    // Being an admin somewhere is no help, and neither is asking by name.
    const nosy = as(zoya, HOME_GROUP);
    for (const path of ['/games', '/players', '/stats', '/changes', '/dashboard', `/games/${theirs}`]) {
      await nosy.get(path).expect(404);
    }
    await outsider.get(`/games/${theirs}`).expect(404);
    await outsider.delete(`/games/${theirs}`).expect(404);
    await outsider.post(`/games/${theirs}/end`).expect(404);
    await outsider.patch(`/players/${ravi.id}`, { displayName: 'Hacked' }).expect(404);
    await outsider.post(`/players/${ravi.id}/reset-password`).expect(404);
    await outsider.patch(`/groups/${HOME_GROUP}`, { name: 'Mine' }).expect(404);
    await outsider.post(`/groups/${HOME_GROUP}/invitations`, { username: 'zoya' }).expect(404);
  });

  it('only seats people who are in the group', async () => {
    const zoya = await signUp('zoya');
    const office = as(zoya, await startGroup(zoya));
    const { game } = (await office.post('/games', { playedOn: new Date().toISOString() })).body;
    await office.post(`/games/${game.id}/players`, { userId: ravi.id }).expect(400);
    await office
      .post('/games', { playedOn: new Date().toISOString(), players: [{ userId: ravi.id }] })
      .expect(400);
  });

  it('judges a game by its own group, whichever one the app was looking at', async () => {
    const office = await startGroup(ravi);
    const home = await playNight(admin, HOME_GROUP, [ravi.id, meera.id]);
    const work = await playNight(ravi, office, [ravi.id]);

    // An admin at the office, a player at home.
    const looking = as(ravi, office);
    expect((await looking.get(`/games/${home}`).expect(200)).body.game).toMatchObject({
      canManage: false,
      group: { id: HOME_GROUP },
    });
    await looking.delete(`/games/${home}`).expect(403);
    expect((await as(ravi).get(`/games/${work}`).expect(200)).body.game.canManage).toBe(true);
  });

  it('adds up each group on its own and all of them together', async () => {
    const office = await startGroup(ravi);
    await join(ravi, office, meera, 'meera');
    await playNight(admin, HOME_GROUP, [ravi.id, meera.id]);
    await playNight(ravi, office, [meera.id, ravi.id]);
    await playNight(ravi, office, [meera.id, ravi.id]);

    const home = (await as(ravi).get('/home').expect(200)).body;
    expect(home.stats).toMatchObject({ gamesPlayed: 3, netProfit: rs(-100) });
    expect(home.groups).toMatchObject([
      { id: HOME_GROUP, role: 'PLAYER', rank: 1, stats: { gamesPlayed: 1, netProfit: rs(100) } },
      { id: office, role: 'ADMIN', rank: 2, stats: { gamesPlayed: 2, netProfit: rs(-200) } },
    ]);
    expect(home.recentGames).toHaveLength(3);
    expect(home.recentGames[0].group).toEqual({ id: office, name: 'Office' });

    // A profile opened from one group only knows that group.
    const profile = (await as(meera, office).get(`/players/${ravi.id}`).expect(200)).body;
    expect(profile.stats.gamesPlayed).toBe(2);
  });
});

describe('joining', () => {
  it('is up to whoever was invited', async () => {
    const zoya = await signUp('zoya');
    const boss = as(admin, HOME_GROUP);
    await boss.post(`/groups/${HOME_GROUP}/invitations`, { username: 'Zoya' }).expect(201);
    await boss.post(`/groups/${HOME_GROUP}/invitations`, { username: 'zoya' }).expect(409);
    await boss.post(`/groups/${HOME_GROUP}/invitations`, { username: 'ravi' }).expect(409);
    await boss.post(`/groups/${HOME_GROUP}/invitations`, { username: 'ghost' }).expect(404);
    await as(ravi).post(`/groups/${HOME_GROUP}/invitations`, { username: 'zoya' }).expect(403);

    // Being asked is not being in.
    await as(zoya, HOME_GROUP).get('/players').expect(404);
    const invitation = (await as(zoya).get('/home')).body.invitations[0];
    expect(invitation).toMatchObject({ group: { name: 'Home' }, invitedBy: 'Admin' });
    // And nobody else can answer for them.
    await as(ravi).post(`/invitations/${invitation.id}/accept`).expect(404);

    await as(zoya).post(`/invitations/${invitation.id}/decline`).expect(200);
    await as(zoya).post(`/invitations/${invitation.id}/accept`).expect(404);
    await join(admin, HOME_GROUP, zoya, 'zoya');
    expect(await roleOf(HOME_GROUP, zoya.id)).toBe('PLAYER');
  });

  it('can be called off before it is answered', async () => {
    const zoya = await signUp('zoya');
    const base = `/groups/${HOME_GROUP}/invitations`;
    await as(admin).post(base, { username: 'zoya' }).expect(201);
    const { invitations } = (await as(admin).get(base).expect(200)).body;
    await as(admin).delete(`${base}/${invitations[0].id}`).expect(200);
    await as(zoya).post(`/invitations/${invitations[0].id}/accept`).expect(404);
  });
});

describe('whose account it is', () => {
  it('stops an admin taking over somebody who plays elsewhere too', async () => {
    // Anybody can start a group and invite people, so this must open no doors.
    const crook = await signUp('crook');
    const trap = await startGroup(crook, 'Trap');
    await join(crook, trap, ravi, 'ravi');

    await as(crook, trap).post(`/players/${ravi.id}/reset-password`).expect(403);
    await as(crook, trap).patch(`/players/${ravi.id}`, { phone: '98765 00000' }).expect(403);
    // Taking him out of their own group is theirs to do.
    await as(crook, trap).patch(`/players/${ravi.id}`, { isActive: false }).expect(200);
    await as(ravi, HOME_GROUP).get('/games').expect(200);
    await as(crook, trap).post(`/players/${ravi.id}/reset-password`).expect(403);
    await as(crook, trap).patch(`/players/${ravi.id}`, { isActive: true }).expect(409);
  });

  it('leaves people who signed themselves up to look after themselves', async () => {
    const zoya = await signUp('zoya');
    await join(admin, HOME_GROUP, zoya, 'zoya');
    await as(admin).post(`/players/${zoya.id}/reset-password`).expect(403);
  });

  it('keeps a login only while its admin is the only one who could want it', async () => {
    await as(admin).post(`/players/${meera.id}/reset-password`).expect(200);
    await startGroup(ravi);
    await as(admin).post(`/players/${ravi.id}/reset-password`).expect(403);
    const { players } = (await as(admin).get('/players').expect(200)).body;
    const canManage = Object.fromEntries(
      players.map((p: { username: string; canManageAccount: boolean }) => [p.username, p.canManageAccount]),
    );
    expect(canManage).toEqual({ admin: true, meera: true, ravi: false });
  });

  it('never deletes an account that is in use somewhere else', async () => {
    await startGroup(ravi);
    await as(admin, HOME_GROUP).delete(`/players/${ravi.id}`).expect(200);
    expect(await prisma.user.count({ where: { id: ravi.id } })).toBe(1);
    expect(await roleOf(HOME_GROUP, ravi.id)).toBeNull();
    await as(ravi).get('/games').expect(200);
  });
});

describe('leaving', () => {
  it('hands the group to whoever has played the most nights', async () => {
    await playNight(admin, HOME_GROUP, [admin.id, ravi.id, meera.id]);
    await playNight(admin, HOME_GROUP, [admin.id, meera.id]);
    // A deleted night is not attendance.
    for (let night = 0; night < 2; night += 1) {
      await as(admin).delete(`/games/${await playNight(admin, HOME_GROUP, [ravi.id])}`).expect(200);
    }

    const left = await as(admin).post(`/groups/${HOME_GROUP}/leave`).expect(200);
    expect(left.body.newAdmin).toMatchObject({ displayName: 'Meera' });
    expect(await roleOf(HOME_GROUP, meera.id)).toBe('ADMIN');
    expect(await roleOf(HOME_GROUP, ravi.id)).toBe('PLAYER');
    await as(admin, HOME_GROUP).get('/games').expect(404);

    // The nights stay, and so does whoever left them.
    const stats = (await as(meera, HOME_GROUP).get('/stats').expect(200)).body;
    expect(stats.players.map((p: { displayName: string }) => p.displayName)).toContain('Admin');
    const log = (await as(meera, HOME_GROUP).get('/changes').expect(200)).body.changes;
    expect(log.slice(0, 2).map((row: { summary: string }) => row.summary).sort()).toEqual([
      'Left the group',
      'Meera became the admin, having played the most nights',
    ]);
  });

  it('settles a tie in favour of whoever joined first', async () => {
    await playNight(admin, HOME_GROUP, [meera.id, ravi.id]);
    const left = await as(admin).post(`/groups/${HOME_GROUP}/leave`).expect(200);
    expect(left.body.newAdmin).toMatchObject({ displayName: 'Ravi' });
  });

  it('changes nothing when there is another admin', async () => {
    await as(admin).patch(`/players/${ravi.id}`, { role: 'ADMIN' }).expect(200);
    await playNight(admin, HOME_GROUP, [meera.id]);
    const left = await as(admin).post(`/groups/${HOME_GROUP}/leave`).expect(200);
    expect(left.body.newAdmin).toBeNull();
    expect(await roleOf(HOME_GROUP, meera.id)).toBe('PLAYER');
  });

  it('still leaves somebody in charge when the last two admins go at once', async () => {
    await as(admin).patch(`/players/${ravi.id}`, { role: 'ADMIN' }).expect(200);
    await Promise.all(
      [admin, ravi].map((who) => as(who).post(`/groups/${HOME_GROUP}/leave`).expect(200)),
    );
    expect(await roleOf(HOME_GROUP, meera.id)).toBe('ADMIN');
  });

  it('does not bring admin access back with somebody who returns', async () => {
    await as(admin).patch(`/players/${ravi.id}`, { role: 'ADMIN' }).expect(200);
    await as(admin).post(`/groups/${HOME_GROUP}/leave`).expect(200);
    await as(ravi).patch(`/players/${admin.id}`, { isActive: true }).expect(200);
    expect(await roleOf(HOME_GROUP, admin.id)).toBe('PLAYER');
  });

  it('empties the group with the last one out, invitations included', async () => {
    const zoya = await signUp('zoya');
    const office = await startGroup(ravi);
    await as(ravi).post(`/groups/${office}/invitations`, { username: 'zoya' }).expect(201);
    const left = await as(ravi).post(`/groups/${office}/leave`).expect(200);
    expect(left.body.newAdmin).toBeNull();
    expect((await as(zoya).get('/home')).body.invitations).toEqual([]);
    await as(ravi).post(`/groups/${office}/leave`).expect(404);
  });
});

describe('the SuperAdmin', () => {
  let root: Person;
  beforeEach(async () => {
    const user = await prisma.user.create({
      data: {
        username: 'root',
        displayName: 'Root',
        passwordHash: await hashPassword('password123'),
        isSuperAdmin: true,
      },
    });
    root = { ...user, token: await login('root') } as Person;
  });

  it('is an admin everywhere without being in any group', async () => {
    const game = await playNight(admin, HOME_GROUP, [ravi.id]);
    const inside = as(root, HOME_GROUP);
    expect((await inside.get(`/games/${game}`).expect(200)).body.game.canManage).toBe(true);
    await inside.post(`/games/${game}/end`).expect(200);
    await inside.patch(`/groups/${HOME_GROUP}`, { name: 'Renamed' }).expect(200);
    // Not counted among the players, all the same.
    expect((await inside.get('/players')).body.players).toHaveLength(3);
    // The last admin still cannot be demoted out from under the group.
    await inside.patch(`/players/${admin.id}`, { role: 'PLAYER' }).expect(400);
  });

  it('sees every group and account, which nobody else does', async () => {
    const { groups } = (await as(root).get('/admin/groups').expect(200)).body;
    expect(groups).toMatchObject([{ id: HOME_GROUP, players: 3, admins: ['Admin'] }]);
    const { users } = (await as(root).get('/admin/users?q=RAV').expect(200)).body;
    expect(users).toMatchObject([{ username: 'ravi', groups: [{ id: HOME_GROUP, role: 'PLAYER' }] }]);

    await as(admin).get('/admin/groups').expect(403);
    await as(admin).get('/admin/users').expect(403);
    await as(admin).patch(`/admin/users/${ravi.id}`, { isSuperAdmin: true }).expect(403);
    await as(admin).post(`/admin/users/${ravi.id}/reset-password`).expect(403);
  });

  it('can switch an account off, and the group it ran finds a new admin', async () => {
    await playNight(admin, HOME_GROUP, [meera.id]);
    await as(root).patch(`/admin/users/${admin.id}`, { isActive: false }).expect(200);
    await as(admin).get('/games').expect(403);
    expect(await roleOf(HOME_GROUP, meera.id)).toBe('ADMIN');
  });

  it('can reset anybody and share the job, but not give up their own', async () => {
    const { password } = (await as(root).post(`/admin/users/${ravi.id}/reset-password`).expect(200)).body;
    await login('ravi', password);
    await as(root).patch(`/admin/users/${meera.id}`, { isSuperAdmin: true }).expect(200);
    await as(meera).get('/admin/users').expect(200);
    await as(root).patch(`/admin/users/${root.id}`, { isSuperAdmin: false }).expect(400);
    // Nor can the admin of a group they are in get at them.
    await as(admin).post(`/players/${meera.id}/reset-password`).expect(403);
  });

  it('is the ADMIN_USERNAME account in a database from before there was one', async () => {
    await prisma.user.updateMany({ data: { isSuperAdmin: false } });
    await ensureAdminExists();
    const chosen = await prisma.user.findMany({ where: { isSuperAdmin: true } });
    expect(chosen.map((user) => user.username)).toEqual(['admin']);
    // Decided once: starting again does not hand it out a second time.
    await prisma.user.update({ where: { id: admin.id }, data: { isSuperAdmin: false } });
    await prisma.user.update({ where: { id: ravi.id }, data: { isSuperAdmin: true } });
    await ensureAdminExists();
    expect(await prisma.user.count({ where: { isSuperAdmin: true } })).toBe(1);
  });
});
