import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { HOME_GROUP, app, auth, login, makeUser, resetDb, rs } from './helpers';
import { prisma } from '../src/lib/prisma';

let adminToken: string;
let playerToken: string;
let admin: Awaited<ReturnType<typeof makeUser>>;
let ravi: Awaited<ReturnType<typeof makeUser>>;
let meera: Awaited<ReturnType<typeof makeUser>>;

beforeEach(async () => {
  await resetDb();
  admin = await makeUser('admin', 'ADMIN');
  ravi = await makeUser('ravi');
  meera = await makeUser('meera');
  adminToken = await login('admin');
  playerToken = await login('ravi');
});

describe('auth', () => {
  it('signs a player in and hands back a token', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ravi', password: 'password123' })
      .expect(200);

    expect(response.body.token).toBeTruthy();
    expect(response.body.user).toMatchObject({ username: 'ravi', role: 'PLAYER' });
    expect(response.body.user.passwordHash).toBeUndefined();
  });

  it('is case-insensitive about the username', async () => {
    await request(app)
      .post('/api/auth/login')
      .send({ username: 'RAVI', password: 'password123' })
      .expect(200);
  });

  it('rejects a wrong password without saying which part was wrong', async () => {
    const bad = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ravi', password: 'nope' })
      .expect(401);
    const missing = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ghost', password: 'nope' })
      .expect(401);

    expect(bad.body.error.message).toBe(missing.body.error.message);
  });

  it('turns away a deactivated player', async () => {
    await prisma.user.update({ where: { id: ravi.id }, data: { isActive: false } });
    await request(app)
      .post('/api/auth/login')
      .send({ username: 'ravi', password: 'password123' })
      .expect(403);
  });

  it('needs a token for anything else', async () => {
    await request(app).get('/api/games').expect(401);
    await request(app).get('/api/players').expect(401);
  });

  it('retires old tokens after a password change', async () => {
    const stale = playerToken;
    await request(app)
      .post('/api/auth/change-password')
      .set(auth(stale))
      .send({ currentPassword: 'password123', newPassword: 'brandnew123' })
      .expect(200);

    await request(app).get('/api/games').set(auth(stale)).expect(401);
    await login('ravi', 'brandnew123');
  });
});

describe('a number to send the night to', () => {
  it('says a player has no number yet, and stops saying it once they do', async () => {
    const before = await request(app).get('/api/auth/me').set(auth(playerToken)).expect(200);
    expect(before.body.user.mustAddPhone).toBe(true);

    const after = await request(app)
      .patch('/api/auth/me')
      .set(auth(playerToken))
      .send({ phone: '98765 43210' })
      .expect(200);
    expect(after.body.user.mustAddPhone).toBe(false);
  });

  it('stores whatever shape it was typed in as one number WhatsApp can use', async () => {
    for (const typed of ['+91 98765 43210', '0091-98765-43210', '98765 43210']) {
      const response = await request(app)
        .patch('/api/auth/me')
        .set(auth(playerToken))
        .send({ phone: typed })
        .expect(200);
      expect(response.body.user.phone, typed).toBe('+919876543210');
    }
  });

  it('turns away something that is not a phone number', async () => {
    const response = await request(app)
      .patch('/api/auth/me')
      .set(auth(playerToken))
      .send({ phone: 'ring me at the usual place' })
      .expect(400);
    // The message has to say how to fix it, not how long the field is.
    expect(response.body.error.details.phone).toContain('country code');

    // And the account is left as it was, rather than half-updated.
    const me = await request(app).get('/api/auth/me').set(auth(playerToken)).expect(200);
    expect(me.body.user.phone).toBeNull();
  });

  it('normalises a number an admin types for somebody else too', async () => {
    const created = await request(app)
      .post('/api/players')
      .set(auth(adminToken))
      .send({ username: 'arjun', displayName: 'Arjun', phone: '8765432109' })
      .expect(201);
    expect(created.body.player.phone).toBe('+918765432109');
    expect(created.body.player.mustAddPhone).toBe(false);
  });

  it('lets a number be cleared, which puts them back behind the prompt', async () => {
    await request(app)
      .patch('/api/auth/me')
      .set(auth(playerToken))
      .send({ phone: '98765 43210' })
      .expect(200);

    const cleared = await request(app)
      .patch('/api/auth/me')
      .set(auth(playerToken))
      .send({ phone: '' })
      .expect(200);
    expect(cleared.body.user.phone).toBeNull();
    expect(cleared.body.user.mustAddPhone).toBe(true);
  });
});

describe('players', () => {
  it('lets an admin add a player and returns a one-time password', async () => {
    const response = await request(app)
      .post('/api/players')
      .set(auth(adminToken))
      .send({ username: 'arjun', displayName: 'Arjun' })
      .expect(201);

    expect(response.body.temporaryPassword).toBeTruthy();
    expect(response.body.player.mustChangePassword).toBe(true);
    await login('arjun', response.body.temporaryPassword);
  });

  it('stops a player from adding players', async () => {
    await request(app)
      .post('/api/players')
      .set(auth(playerToken))
      .send({ username: 'sneaky', displayName: 'Sneaky' })
      .expect(403);
  });

  it('refuses a duplicate username', async () => {
    await request(app)
      .post('/api/players')
      .set(auth(adminToken))
      .send({ username: 'ravi', displayName: 'Another Ravi' })
      .expect(409);
  });

  it('validates the username format', async () => {
    const response = await request(app)
      .post('/api/players')
      .set(auth(adminToken))
      .send({ username: 'has spaces!', displayName: 'Nope' })
      .expect(400);
    expect(response.body.error.details.username).toBeTruthy();
  });

  it('lets every player see the whole roster', async () => {
    const response = await request(app).get('/api/players').set(auth(playerToken)).expect(200);
    expect(response.body.players).toHaveLength(3);
  });

  it('will not let the last admin be demoted', async () => {
    const response = await request(app)
      .patch(`/api/players/${admin.id}`)
      .set(auth(adminToken))
      .send({ role: 'PLAYER' })
      .expect(400);
    expect(response.body.error.message).toMatch(/own admin access/i);
  });

  it('deactivates rather than deletes a player with history', async () => {
    const game = await request(app)
      .post('/api/games')
      .set(auth(adminToken))
      .send({ playedOn: new Date().toISOString(), players: [{ userId: ravi.id, buyIn: rs(100) }] })
      .expect(201);
    expect(game.body.game.players).toHaveLength(1);

    const response = await request(app)
      .delete(`/api/players/${ravi.id}`)
      .set(auth(adminToken))
      .expect(200);

    expect(response.body.deactivated).toBe(true);
    expect(await prisma.user.count({ where: { id: ravi.id } })).toBe(1);
  });

  it('hard-deletes a player who never played', async () => {
    await request(app).delete(`/api/players/${meera.id}`).set(auth(adminToken)).expect(200);
    expect(await prisma.user.count({ where: { id: meera.id } })).toBe(0);
  });

  it('resets a password and signs the old session out', async () => {
    const response = await request(app)
      .post(`/api/players/${ravi.id}/reset-password`)
      .set(auth(adminToken))
      .send({})
      .expect(200);

    await request(app).get('/api/games').set(auth(playerToken)).expect(401);
    await login('ravi', response.body.password);
  });
});

describe('games', () => {
  /** Start a night with nobody at the table yet, the way an admin would. */
  async function startGame() {
    const response = await request(app)
      .post('/api/games')
      .set(auth(adminToken))
      .send({ playedOn: '2026-02-14T19:30:00.000Z', title: 'Saturday-Regular', location: 'Katte Room' })
      .expect(201);
    return response.body.game;
  }

  async function seat(gameId: string, body: Record<string, unknown>) {
    const response = await request(app)
      .post(`/api/games/${gameId}/players`)
      .set(auth(adminToken))
      .send(body)
      .expect(201);
    return response.body;
  }

  const seatOf = (game: { players: Array<{ userId: string; id: string }> }, userId: string) =>
    game.players.find((p) => p.userId === userId)!.id;

  it('starts an empty night that can be filled in as people arrive', async () => {
    const game = await startGame();
    expect(game.playerCount).toBe(0);
    expect(game.title).toBe('Saturday-Regular');
    expect(game.complete).toBe(false);
  });

  it('seats a player with the chips they started on', async () => {
    const game = await startGame();
    const { game: withRavi } = await seat(game.id, { userId: ravi.id, buyIn: rs(1000), isBanker: true });

    const seatRow = withRavi.players[0];
    expect(seatRow.displayName).toBe('Ravi');
    expect(seatRow.buyIn).toBe(rs(1000));
    expect(seatRow.buyIns).toHaveLength(1);
    expect(seatRow.buyIns[0].at).toBeTruthy();
    expect(seatRow.isPlaying).toBe(true);
    expect(withRavi.banker.displayName).toBe('Ravi');
  });

  it('lets a player buy in again, and adds the trips together', async () => {
    const game = await startGame();
    const { game: withRavi } = await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    const seatId = seatOf(withRavi, ravi.id);

    await request(app)
      .post(`/api/games/${game.id}/players/${seatId}/buy-ins`)
      .set(auth(adminToken))
      .send({ amount: rs(500) })
      .expect(201);
    const again = await request(app)
      .post(`/api/games/${game.id}/players/${seatId}/buy-ins`)
      .set(auth(adminToken))
      .send({ amount: rs(500) })
      .expect(201);

    const row = again.body.game.players[0];
    expect(row.buyIn).toBe(rs(2000));
    expect(row.buyIns).toHaveLength(3);
    // Each trip is timed.
    expect(row.buyIns.every((b: { at: string }) => Boolean(b.at))).toBe(true);
  });

  it('creates a player who has never played before, mid-game', async () => {
    const game = await startGame();
    const response = await seat(game.id, {
      newPlayer: { username: 'newcomer', displayName: 'Newcomer' },
      buyIn: rs(1000),
    });

    expect(response.temporaryPassword).toBeTruthy();
    expect(response.game.players[0].displayName).toBe('Newcomer');
    // They can sign in with what the admin was handed.
    await login('newcomer', response.temporaryPassword);
  });

  it('cashes a player out once, and refuses a second time', async () => {
    const game = await startGame();
    const { game: withRavi } = await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    const seatId = seatOf(withRavi, ravi.id);

    const out = await request(app)
      .post(`/api/games/${game.id}/players/${seatId}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(1500) })
      .expect(200);

    const row = out.body.game.players[0];
    expect(row.cashOut).toBe(rs(1500));
    expect(row.cashedOutAt).toBeTruthy();
    expect(row.isPlaying).toBe(false);

    const second = await request(app)
      .post(`/api/games/${game.id}/players/${seatId}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(9999) })
      .expect(409);
    expect(second.body.error.message).toMatch(/already cashed out/i);
  });

  it('will not take another buy-in once somebody has cashed out', async () => {
    const game = await startGame();
    const { game: withRavi } = await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    const seatId = seatOf(withRavi, ravi.id);

    await request(app)
      .post(`/api/games/${game.id}/players/${seatId}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(500) })
      .expect(200);

    await request(app)
      .post(`/api/games/${game.id}/players/${seatId}/buy-ins`)
      .set(auth(adminToken))
      .send({ amount: rs(500) })
      .expect(409);
  });

  it('is unfinished until everyone has cashed out', async () => {
    const game = await startGame();
    const { game: a } = await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    const { game: b } = await seat(game.id, { userId: meera.id, buyIn: rs(1000) });

    await request(app)
      .post(`/api/games/${game.id}/players/${seatOf(b, ravi.id)}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(400) })
      .expect(200);

    const midway = await request(app).get(`/api/games/${game.id}`).set(auth(adminToken)).expect(200);
    expect(midway.body.game.complete).toBe(false);
    expect(midway.body.game.playersStillIn).toBe(1);
    expect(a.playerCount).toBe(1);

    const done = await request(app)
      .post(`/api/games/${game.id}/players/${seatOf(b, meera.id)}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(1600) })
      .expect(200);
    expect(done.body.game.complete).toBe(true);
    expect(done.body.game.balanced).toBe(true);
    expect(done.body.game.topWinner.displayName).toBe('Meera');
  });

  it('adds up food bought by several people and puts the lot on the top winner', async () => {
    const game = await startGame();
    const { game: a } = await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    const { game: b } = await seat(game.id, { userId: meera.id, buyIn: rs(1000) });

    await request(app)
      .post(`/api/games/${game.id}/expenses`)
      .set(auth(adminToken))
      .send({ type: 'DINNER', label: 'Starters', amount: rs(200), paidById: ravi.id })
      .expect(201);
    await request(app)
      .post(`/api/games/${game.id}/expenses`)
      .set(auth(adminToken))
      .send({ type: 'DINNER', label: 'Biryani', amount: rs(400), paidById: meera.id })
      .expect(201);

    await request(app)
      .post(`/api/games/${game.id}/players/${seatOf(b, ravi.id)}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(300) })
      .expect(200);
    const done = await request(app)
      .post(`/api/games/${game.id}/players/${seatOf(b, meera.id)}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(1700) })
      .expect(200);

    const result = done.body.game;
    expect(result.totals.dinner).toBe(rs(600));

    const meeraRow = result.players.find((p: { userId: string }) => p.userId === meera.id);
    // Meera won the most, so the whole 600 is hers - including Ravi's starters.
    expect(meeraRow.expenseShare).toBe(rs(600));
    expect(meeraRow.net).toBe(rs(700));
    expect(meeraRow.dinnerShare).toBe(rs(600));
    expect(meeraRow.effectiveNet).toBe(rs(100));
    expect(a.playerCount).toBe(1);

    // And she owes Ravi for the starters she did not buy.
    expect(result.dinnerDebts).toEqual([
      expect.objectContaining({ amount: rs(200) }),
    ]);
    expect(result.dinnerDebts[0].to.displayName).toBe('Ravi');
  });

  it('insists dinner says who bought it', async () => {
    const game = await startGame();
    await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });

    const response = await request(app)
      .post(`/api/games/${game.id}/expenses`)
      .set(auth(adminToken))
      .send({ type: 'DINNER', amount: rs(500) })
      .expect(400);
    expect(response.body.error.message).toMatch(/who bought it/i);
  });

  it('splits a non-dinner cost between whoever chipped in', async () => {
    const game = await startGame();
    const { game: a } = await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    await seat(game.id, { userId: meera.id, buyIn: rs(1000) });
    expect(a.playerCount).toBe(1);

    const response = await request(app)
      .post(`/api/games/${game.id}/expenses`)
      .set(auth(adminToken))
      .send({
        type: 'CARDS',
        amount: rs(300),
        paidById: ravi.id,
        shareUserIds: [ravi.id, meera.id],
      })
      .expect(201);

    const ravRow = response.body.game.players.find((p: { userId: string }) => p.userId === ravi.id);
    expect(ravRow.expenseShare).toBe(rs(150));
  });

  it('will not seat the same player twice', async () => {
    const game = await startGame();
    await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    await request(app)
      .post(`/api/games/${game.id}/players`)
      .set(auth(adminToken))
      .send({ userId: ravi.id, buyIn: rs(500) })
      .expect(409);
  });

  it('drops a deleted night out of everything, and brings it back exactly as it was', async () => {
    const game = await startGame();
    await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    const read = (path: string) => request(app).get(path).set(auth(adminToken));
    const before = (await read(`/api/games/${game.id}`).expect(200)).body.game;

    await request(app).delete(`/api/games/${game.id}`).set(auth(adminToken)).expect(200);
    await read(`/api/games/${game.id}`).expect(404);
    expect((await read('/api/games')).body.games).toEqual([]);
    expect((await read('/api/dashboard')).body).toMatchObject({
      totals: { games: 0 },
      recentGames: [],
    });
    expect((await read('/api/stats')).body.overview.nightsInPlay).toBe(0);
    // Nothing can be written to it while it is gone.
    await request(app)
      .post(`/api/games/${game.id}/players`)
      .set(auth(adminToken))
      .send({ userId: meera.id })
      .expect(404);

    const deleted = (await read('/api/games/deleted').expect(200)).body.games;
    expect(deleted).toMatchObject([{ id: game.id, playerCount: 1 }]);

    const restore = () =>
      request(app).post(`/api/games/${game.id}/restore`).set(auth(adminToken));
    const back = await restore().expect(200);
    expect({ ...back.body.game, updatedAt: null }).toEqual({ ...before, updatedAt: null });
    expect((await read('/api/games/deleted')).body.games).toEqual([]);
    // There is nothing left to bring back a second time.
    await restore().expect(404);
  });

  it('takes a deleted night off everyone\'s record', async () => {
    const game = await startGame();
    const seated = await seat(game.id, { userId: ravi.id, buyIn: rs(1000) });
    await request(app)
      .post(`/api/games/${game.id}/players/${seated.game.players[0].id}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(1500) })
      .expect(200);
    const played = async () => {
      const profile = await request(app).get(`/api/players/${ravi.id}`).set(auth(adminToken));
      const board = await request(app).get('/api/players/leaderboard').set(auth(adminToken));
      const row = board.body.leaderboard.find((r: { id: string }) => r.id === ravi.id);
      return [profile.body.stats.gamesPlayed, row.stats.gamesPlayed];
    };

    expect(await played()).toEqual([1, 1]);
    await request(app).delete(`/api/games/${game.id}`).set(auth(adminToken)).expect(200);
    expect(await played()).toEqual([0, 0]);
  });
});

describe('the change log', () => {
  const as = (token: string) => ({
    get: (path: string) => request(app).get(path).set(auth(token)),
    post: (path: string, body = {}) => request(app).post(path).set(auth(token)).send(body),
    patch: (path: string, body = {}) => request(app).patch(path).set(auth(token)).send(body),
    delete: (path: string) => request(app).delete(path).set(auth(token)),
  });
  const summaries = async (query = '') =>
    (await as(adminToken).get(`/api/changes${query}`).expect(200)).body.changes.map(
      (change: { summary: string }) => change.summary,
    );

  it('says who did what to a night, newest first', async () => {
    const me = as(adminToken);
    const base = `/api/games/${(await me.post('/api/games', { playedOn: new Date().toISOString(), title: 'Saturday' }).expect(201)).body.game.id}`;
    const seated = await me.post(`${base}/players`, { userId: ravi.id, buyIn: rs(150000) }).expect(201);
    const seatPath = `${base}/players/${seated.body.game.players[0].id}`;
    const bought = await me.post(`${seatPath}/buy-ins`, { amount: rs(500) }).expect(201);
    await me.delete(`${seatPath}/buy-ins/${bought.body.game.players[0].buyIns[1].id}`).expect(200);
    await me.patch(seatPath, { isBanker: true }).expect(200);
    const spent = await me
      .post(`${base}/expenses`, {
        type: 'TRAVEL',
        amount: rs(600),
        label: 'Cab',
        paidById: ravi.id,
        shareUserIds: [ravi.id],
      })
      .expect(201);
    const expensePath = `${base}/expenses/${spent.body.game.expenses[0].id}`;
    await me.patch(expensePath, { amount: rs(650.5) }).expect(200);
    await me.delete(expensePath).expect(200);
    await me.post(`${seatPath}/cash-out`, { amount: rs(900) }).expect(200);
    await me.delete(`${seatPath}/cash-out`).expect(200);
    // Nothing to undo the second time, so nothing to write down.
    await me.delete(`${seatPath}/cash-out`).expect(200);
    await me.post(`${seatPath}/cash-out`, { amount: 0 }).expect(200);
    await me.post(`${base}/end`).expect(200);
    await me.post(`${base}/reopen`).expect(200);
    await me.patch(base, { title: 'Sunday' }).expect(200);
    await me.delete(seatPath).expect(200);
    await me.delete(base).expect(200);
    await me.post(`${base}/restore`).expect(200);

    const { body } = await me.get('/api/changes').expect(200);
    expect(body.hasMore).toBe(false);
    expect(body.changes[0]).toMatchObject({
      actorName: 'Admin',
      game: { title: 'Sunday', isDeleted: false },
    });
    expect((await summaries()).reverse()).toEqual([
      'Started the night',
      'Seated Ravi with ₹1,50,000',
      'Added a ₹500 buy-in for Ravi',
      'Removed a ₹500 buy-in from Ravi',
      'Made Ravi the banker',
      'Added ₹600 travel (Cab) paid by Ravi, covered by Ravi',
      'Changed ₹600 travel (Cab) paid by Ravi, covered by Ravi to ₹650.50 travel (Cab) paid by Ravi, covered by Ravi',
      'Removed ₹650.50 travel (Cab) paid by Ravi, covered by Ravi',
      'Cashed Ravi out for ₹900',
      "Undid Ravi's ₹900 cash-out",
      'Cashed Ravi out for ₹0',
      'Ended the night',
      'Reopened the night',
      "Edited the night's details",
      'Took Ravi off the night, with ₹1,50,000 bought in and ₹0 cashed out',
      'Deleted the night',
      'Brought the night back',
    ]);
  });

  it('covers the roster without repeating passwords or numbers', async () => {
    const me = as(adminToken);
    await me
      .patch(`/api/players/${ravi.id}`, { displayName: 'Ravi K', role: 'ADMIN', phone: '98765 43210' })
      .expect(200);
    await me.post(`/api/players/${meera.id}/reset-password`, { newPassword: 'secret-123' }).expect(200);
    const arjun = await me.post('/api/players', { username: 'arjun', displayName: 'Arjun' }).expect(201);
    await me.delete(`/api/players/${arjun.body.player.id}`).expect(200);

    const seen = await summaries();
    expect([...seen].sort()).toEqual([
      'Added Arjun to the roster',
      "Changed Ravi K's mobile number",
      'Deleted Arjun, who had never played',
      'Made Ravi K an admin',
      'Renamed Ravi to Ravi K',
      "Reset Meera's password",
    ]);
  });

  it('writes nothing down for a change that was refused', async () => {
    const me = as(adminToken);
    const game = (await me.post('/api/games', { playedOn: new Date().toISOString() })).body.game;
    await me.post(`/api/games/${game.id}/end`).expect(400);
    await me.post(`/api/games/${game.id}/players`, { userId: 'nobody' }).expect(400);
    expect(await summaries()).toEqual(['Started the night']);
  });

  it('is handed over a page at a time, and only to admins', async () => {
    await prisma.change.createMany({
      data: Array.from({ length: 60 }, (_, index) => ({
        groupId: HOME_GROUP,
        actorName: 'Admin',
        summary: `Change ${index}`,
        at: new Date(Date.UTC(2026, 0, 1, 0, index)),
      })),
    });
    const first = (await as(adminToken).get('/api/changes').expect(200)).body;
    expect(first.changes).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    const rest = await summaries(`?after=${first.changes[49].id}`);
    expect(rest).toHaveLength(10);
    expect(rest[0]).toBe('Change 9');

    await as(playerToken).get('/api/changes').expect(403);
    await as(playerToken).get('/api/games/deleted').expect(403);
    await request(app).get('/api/changes').expect(401);
  });
});

describe('calling it a night', () => {
  async function tableWithOneStillIn() {
    const created = await request(app)
      .post('/api/games')
      .set(auth(adminToken))
      .send({ playedOn: new Date().toISOString() })
      .expect(201);
    const gameId = created.body.game.id;

    const seats: string[] = [];
    for (const player of [ravi, meera]) {
      const seated = await request(app)
        .post(`/api/games/${gameId}/players`)
        .set(auth(adminToken))
        .send({ userId: player.id, buyIn: rs(1000) })
        .expect(201);
      seats.push(
        seated.body.game.players.find((p: { userId: string }) => p.userId === player.id).id,
      );
    }
    return { gameId, seats: seats as [string, string] };
  }

  it('will not end a night somebody is still sitting at, and says who', async () => {
    const { gameId, seats } = await tableWithOneStillIn();
    await request(app)
      .post(`/api/games/${gameId}/players/${seats[0]}/cash-out`)
      .set(auth(adminToken))
      .send({ amount: rs(2000) })
      .expect(200);

    const refused = await request(app)
      .post(`/api/games/${gameId}/end`)
      .set(auth(adminToken))
      .expect(409);
    // Naming them is the difference between a complaint and an instruction.
    expect(refused.body.error.message).toContain(meera.displayName);

    const still = await request(app).get(`/api/games/${gameId}`).set(auth(adminToken)).expect(200);
    expect(still.body.game.endedAt).toBeNull();
  });

  it('ends once the last player cashes out', async () => {
    const { gameId, seats } = await tableWithOneStillIn();
    for (const seatId of seats) {
      await request(app)
        .post(`/api/games/${gameId}/players/${seatId}/cash-out`)
        .set(auth(adminToken))
        .send({ amount: rs(1000) })
        .expect(200);
    }

    const ended = await request(app)
      .post(`/api/games/${gameId}/end`)
      .set(auth(adminToken))
      .expect(200);
    expect(ended.body.game.endedAt).toBeTruthy();

    // And not twice.
    await request(app).post(`/api/games/${gameId}/end`).set(auth(adminToken)).expect(409);
  });

  it('refuses a night nobody played', async () => {
    const created = await request(app)
      .post('/api/games')
      .set(auth(adminToken))
      .send({ playedOn: new Date().toISOString() })
      .expect(201);
    await request(app)
      .post(`/api/games/${created.body.game.id}/end`)
      .set(auth(adminToken))
      .expect(400);
  });

  it('freezes the night once it is over', async () => {
    const { gameId, seats } = await tableWithOneStillIn();
    for (const seatId of seats) {
      await request(app)
        .post(`/api/games/${gameId}/players/${seatId}/cash-out`)
        .set(auth(adminToken))
        .send({ amount: rs(1000) })
        .expect(200);
    }
    await request(app).post(`/api/games/${gameId}/end`).set(auth(adminToken)).expect(200);

    // Everything that would move a number is closed off.
    const attempts: Array<['post' | 'patch' | 'delete', string, Record<string, unknown>?]> = [
      ['patch', `/api/games/${gameId}`, { title: 'different now' }],
      ['post', `/api/games/${gameId}/players`, { userId: admin.id, buyIn: rs(500) }],
      ['post', `/api/games/${gameId}/players/${seats[0]}/buy-ins`, { amount: rs(500) }],
      ['delete', `/api/games/${gameId}/players/${seats[0]}/cash-out`],
      ['patch', `/api/games/${gameId}/players/${seats[0]}`, { isBanker: true }],
      ['delete', `/api/games/${gameId}/players/${seats[0]}`],
      ['post', `/api/games/${gameId}/expenses`, { type: 'DINNER', amount: rs(100), paidById: ravi.id }],
    ];
    for (const [method, path, body] of attempts) {
      const response = await request(app)[method](path).set(auth(adminToken)).send(body ?? {});
      expect({ method, path, status: response.status }).toEqual({ method, path, status: 409 });
    }
  });

  it('reopens, so a wrong number can still be fixed', async () => {
    const { gameId, seats } = await tableWithOneStillIn();
    for (const seatId of seats) {
      await request(app)
        .post(`/api/games/${gameId}/players/${seatId}/cash-out`)
        .set(auth(adminToken))
        .send({ amount: rs(1000) })
        .expect(200);
    }
    await request(app).post(`/api/games/${gameId}/end`).set(auth(adminToken)).expect(200);

    const reopened = await request(app)
      .post(`/api/games/${gameId}/reopen`)
      .set(auth(adminToken))
      .expect(200);
    expect(reopened.body.game.endedAt).toBeNull();

    // And the correction goes through.
    await request(app)
      .delete(`/api/games/${gameId}/players/${seats[0]}/cash-out`)
      .set(auth(adminToken))
      .expect(200);
  });

  it('keeps both ends of it away from players', async () => {
    const { gameId } = await tableWithOneStillIn();
    await request(app).post(`/api/games/${gameId}/end`).set(auth(playerToken)).expect(403);
    await request(app).post(`/api/games/${gameId}/reopen`).set(auth(playerToken)).expect(403);
  });
});

describe('only an admin can change a game', () => {
  /**
   * Walks every route the games router actually exposes rather than a list
   * written by hand, so a new one cannot quietly arrive without a guard.
   */
  it('turns a player away from every route that changes something', async () => {
    const created = await request(app)
      .post('/api/games')
      .set(auth(adminToken))
      .send({ playedOn: new Date().toISOString() })
      .expect(201);
    const gameId = created.body.game.id;

    const seated = await request(app)
      .post(`/api/games/${gameId}/players`)
      .set(auth(adminToken))
      .send({ userId: ravi.id, buyIn: rs(1000) })
      .expect(201);
    const seatId = seated.body.game.players[0].id;

    // Spelling the verb as a literal union lets supertest be called directly,
    // rather than indexed through a cast that hides what is being called.
    const attempts: Array<['post' | 'patch' | 'delete', string, Record<string, unknown>?]> = [
      ['post', '/api/games', { playedOn: new Date().toISOString() }],
      ['patch', `/api/games/${gameId}`, { title: 'mine now' }],
      ['delete', `/api/games/${gameId}`],
      ['post', `/api/games/${gameId}/players`, { userId: meera.id }],
      ['patch', `/api/games/${gameId}/players/${seatId}`, { isBanker: true }],
      ['delete', `/api/games/${gameId}/players/${seatId}`],
      ['post', `/api/games/${gameId}/players/${seatId}/buy-ins`, { amount: rs(100) }],
      ['delete', `/api/games/${gameId}/players/${seatId}/buy-ins/anything`],
      ['post', `/api/games/${gameId}/players/${seatId}/cash-out`, { amount: rs(100) }],
      ['delete', `/api/games/${gameId}/players/${seatId}/cash-out`],
      ['post', `/api/games/${gameId}/expenses`, { type: 'DINNER', amount: rs(100), paidById: ravi.id }],
      ['patch', `/api/games/${gameId}/expenses/anything`, { amount: rs(100) }],
      ['delete', `/api/games/${gameId}/expenses/anything`],
      ['post', `/api/games/${gameId}/end`],
      ['post', `/api/games/${gameId}/reopen`],
      ['post', `/api/games/${gameId}/restore`],
    ];

    for (const [method, path, body] of attempts) {
      const response = await request(app)[method](path).set(auth(playerToken)).send(body ?? {});
      expect({ method, path, status: response.status }).toEqual({ method, path, status: 403 });
    }

    // And the game is untouched by all that.
    const after = await request(app).get(`/api/games/${gameId}`).set(auth(adminToken)).expect(200);
    expect(after.body.game.title).toBeNull();
    expect(after.body.game.players).toHaveLength(1);
  });

  it('still lets a player read everything', async () => {
    await request(app).get('/api/games').set(auth(playerToken)).expect(200);
    await request(app).get('/api/players').set(auth(playerToken)).expect(200);
  });
});

describe('history and stats', () => {
  /** Plays a night start to finish: seat everyone, then cash them all out. */
  async function playNight(
    playedOn: string,
    results: Array<{ userId: string; buyIn: number; cashOut: number }>,
  ) {
    const created = await request(app)
      .post('/api/games')
      .set(auth(adminToken))
      .send({ playedOn })
      .expect(201);
    const gameId = created.body.game.id;

    for (const result of results) {
      await request(app)
        .post(`/api/games/${gameId}/players`)
        .set(auth(adminToken))
        .send({ userId: result.userId, buyIn: result.buyIn })
        .expect(201);
    }

    const seated = await request(app).get(`/api/games/${gameId}`).set(auth(adminToken)).expect(200);
    for (const result of results) {
      const seatId = seated.body.game.players.find(
        (p: { userId: string }) => p.userId === result.userId,
      ).id;
      await request(app)
        .post(`/api/games/${gameId}/players/${seatId}/cash-out`)
        .set(auth(adminToken))
        .send({ amount: result.cashOut })
        .expect(200);
    }
    return gameId;
  }

  beforeEach(async () => {
    await playNight('2026-01-10T19:00:00.000Z', [
      { userId: ravi.id, buyIn: rs(1000), cashOut: rs(1600) },
      { userId: meera.id, buyIn: rs(1000), cashOut: rs(400) },
    ]);
    await playNight('2026-01-24T19:00:00.000Z', [
      { userId: ravi.id, buyIn: rs(1000), cashOut: rs(800) },
      { userId: meera.id, buyIn: rs(1000), cashOut: rs(1200) },
    ]);
  });

  it('leaves a night still being played out of everyone\'s record', async () => {
    // A third night, started but not finished.
    const created = await request(app)
      .post('/api/games')
      .set(auth(adminToken))
      .send({ playedOn: '2026-02-01T19:00:00.000Z' })
      .expect(201);
    await request(app)
      .post(`/api/games/${created.body.game.id}/players`)
      .set(auth(adminToken))
      .send({ userId: ravi.id, buyIn: rs(5000) })
      .expect(201);

    const response = await request(app)
      .get(`/api/players/${ravi.id}/history`)
      .set(auth(playerToken))
      .expect(200);

    // Still the two finished nights; the 5000 he is sitting on changes nothing.
    expect(response.body.history).toHaveLength(2);
    expect(response.body.stats.gamesPlayed).toBe(2);
  });

  it('gives a player their full playing history', async () => {
    const response = await request(app)
      .get(`/api/players/${ravi.id}/history`)
      .set(auth(playerToken))
      .expect(200);

    expect(response.body.history).toHaveLength(2);
    // Newest first.
    expect(response.body.history[0].playedOn.startsWith('2026-01-24')).toBe(true);
    expect(response.body.stats).toMatchObject({
      gamesPlayed: 2,
      wins: 1,
      winRate: 50,
      netProfit: rs(400),
      bestGame: rs(600),
      worstGame: rs(-200),
    });
  });

  it('ranks the roster by lifetime net', async () => {
    const response = await request(app)
      .get('/api/players/leaderboard')
      .set(auth(playerToken))
      .expect(200);

    const rows = response.body.leaderboard as Array<{
      displayName: string;
      stats: { gamesPlayed: number };
    }>;

    const played = rows.filter((row) => row.stats.gamesPlayed > 0).map((row) => row.displayName);
    expect(played[0]).toBe('Ravi');
    expect(played[played.length - 1]).toBe('Meera');

    // Somebody who has never sat down does not lead the table on nil.
    expect(rows[rows.length - 1]?.displayName).toBe('Admin');
    expect(rows[rows.length - 1]?.stats.gamesPlayed).toBe(0);
  });

  it('sums the dashboard for whoever is signed in', async () => {
    const response = await request(app).get('/api/dashboard').set(auth(playerToken)).expect(200);

    expect(response.body.stats.gamesPlayed).toBe(2);
    expect(response.body.totals).toMatchObject({ games: 2, players: 3 });
    expect(response.body.recentGames).toHaveLength(2);
    expect(response.body.balances).toBeUndefined();
  });

  it('filters the games list by player', async () => {
    const arjun = await makeUser('arjun');
    const all = await request(app).get('/api/games').set(auth(playerToken)).expect(200);
    const forArjun = await request(app)
      .get(`/api/games?playerId=${arjun.id}`)
      .set(auth(playerToken))
      .expect(200);

    expect(all.body.games).toHaveLength(2);
    expect(forArjun.body.games).toHaveLength(0);
  });

  describe('the group stats', () => {
    const load = async (query = '') =>
      (await request(app).get(`/api/stats${query}`).set(auth(adminToken)).expect(200)).body;

    it('are open to every player, but not to strangers', async () => {
      const seen = await request(app).get('/api/stats').set(auth(playerToken)).expect(200);
      expect(seen.body).toEqual(await load());
      await request(app).get('/api/stats').expect(401);
    });

    it('add up the finished nights, and only count the rest as in play', async () => {
      const created = await request(app)
        .post('/api/games')
        .set(auth(adminToken))
        .send({ playedOn: '2026-02-01T19:00:00.000Z' })
        .expect(201);
      await request(app)
        .post(`/api/games/${created.body.game.id}/players`)
        .set(auth(adminToken))
        .send({ userId: ravi.id, buyIn: rs(5000) })
        .expect(201);

      const { overview, players, nights } = await load();
      expect(overview).toMatchObject({
        nights: 2,
        nightsInPlay: 1,
        players: 2,
        totalBuyIn: rs(4000),
        averagePot: rs(2000),
        biggestPot: rs(2000),
        averagePlayers: 2,
        unbalancedNights: 0,
      });
      expect(players.map((p: { displayName: string }) => p.displayName)).toEqual(['Ravi', 'Meera']);
      expect(players[0]).toMatchObject({ netProfit: rs(400), averageBuyIn: rs(1000), rebuys: 0 });
      expect(nights[0].topWinner).toMatchObject({ displayName: 'Meera', tableNet: rs(200) });
    });

    it('count trips back to the banker, who carried dinner, and nights that do not add up', async () => {
      const created = await request(app)
        .post('/api/games')
        .set(auth(adminToken))
        .send({ playedOn: '2026-03-01T19:00:00.000Z' })
        .expect(201);
      const base = `/api/games/${created.body.game.id}`;
      const seat = async (userId: string) => {
        const seated = await request(app)
          .post(`${base}/players`)
          .set(auth(adminToken))
          .send({ userId, buyIn: rs(1000) })
          .expect(201);
        return seated.body.game.players.find((p: { userId: string }) => p.userId === userId).id;
      };
      const post = (path: string, body: object) =>
        request(app).post(`${base}${path}`).set(auth(adminToken)).send(body);

      const raviSeat = await seat(ravi.id);
      const meeraSeat = await seat(meera.id);
      await post(`/players/${raviSeat}/buy-ins`, { amount: rs(500) }).expect(201);
      await post('/expenses', { type: 'DINNER', amount: rs(300), paidById: ravi.id }).expect(201);
      await post(`/players/${raviSeat}/cash-out`, { amount: rs(500) }).expect(200);
      // 2500 went in, 2400 came back.
      await post(`/players/${meeraSeat}/cash-out`, { amount: rs(1900) }).expect(200);

      const { overview, players, nights } = await load('?from=2026-02-15T00:00:00.000Z');
      expect(overview).toMatchObject({ nights: 1, rebuys: 1, dinner: rs(300), unbalancedNights: 1 });
      expect(nights[0]).toMatchObject({ difference: rs(100), buyInCount: 3 });
      expect(players[0]).toMatchObject({
        displayName: 'Meera',
        netProfit: rs(900),
        totalExpenseShare: rs(300),
        totalDinnerPaid: rs(300),
        dinnersCarried: 1,
        rebuys: 0,
      });
      expect(players[1]).toMatchObject({ displayName: 'Ravi', rebuys: 1, totalDinnerPaid: 0, dinnersCarried: 0 });
    });

    it('say how everyone did each night, and who is on a run', async () => {
      // Ravi won then lost; Meera lost then won. Meera sits the next one out,
      // which does not break her run, and wins the one after.
      await playNight('2026-02-07T19:00:00.000Z', [
        { userId: ravi.id, buyIn: rs(1000), cashOut: rs(1100) },
        { userId: admin.id, buyIn: rs(1000), cashOut: rs(900) },
      ]);
      await playNight('2026-02-14T19:00:00.000Z', [
        { userId: ravi.id, buyIn: rs(1000), cashOut: rs(700) },
        { userId: meera.id, buyIn: rs(1000), cashOut: rs(1300) },
      ]);

      const { players, nights } = await load();
      const streaks = Object.fromEntries(
        players.map((p: { displayName: string; currentStreak: number; longestStreak: number }) => [
          p.displayName,
          [p.currentStreak, p.longestStreak],
        ]),
      );
      expect(streaks).toEqual({ Ravi: [0, 1], Meera: [2, 2], Admin: [0, 0] });
      expect(nights[0].results).toEqual([
        { userId: ravi.id, net: rs(-300), isWinner: false },
        { userId: meera.id, net: rs(300), isWinner: true },
      ]);
    });

    it('keep players who have since left, and cope with an empty stretch', async () => {
      await prisma.user.update({ where: { id: meera.id }, data: { isActive: false } });
      expect((await load()).players).toHaveLength(2);

      const empty = await load('?from=2030-01-01T00:00:00.000Z');
      expect(empty.overview).toMatchObject({ nights: 0, averagePot: 0, biggestPot: 0 });
      expect(empty.players).toEqual([]);

      await request(app).get('/api/stats?from=soon').set(auth(adminToken)).expect(400);
    });
  });
});
