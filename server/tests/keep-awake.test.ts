import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { activity } from '../src/lib/activity';
import { isQuiet, keepAwake } from '../src/lib/keepAwake';

const MINUTE = 60 * 1000;
const inIndia = (time: string) => new Date(`2027-01-15T${time}:00+05:30`);

describe('keeping the server awake', () => {
  let timer: NodeJS.Timeout | null = null;
  afterEach(() => {
    if (timer) clearInterval(timer);
    timer = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('visits its own health check at least twice in any 15 minutes', async () => {
    const visits: string[] = [];
    const server = http.createServer((req, res) => {
      visits.push(req.url!);
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: inIndia('21:00') });

    timer = keepAwake(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    vi.advanceTimersByTime(14 * MINUTE);
    await vi.waitFor(() => expect(visits).toEqual(['/api/health', '/api/health']));
    server.close();
  });

  it('carries on after a visit that fails', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const complaint = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'));
    vi.useFakeTimers({ now: inIndia('21:00') });

    timer = keepAwake('https://example.test');
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(complaint).toHaveBeenCalledTimes(2);
  });

  it('lets itself sleep from 4am to 6am and 11am to 8pm in India', () => {
    for (const time of ['04:00', '05:00', '11:00', '15:00', '19:00']) {
      expect(isQuiet(inIndia(time)), time).toBe(true);
    }
    for (const time of ['00:00', '03:59', '06:00', '10:59', '20:00', '23:59']) {
      expect(isQuiet(inIndia(time)), time).toBe(false);
    }
  });

  it('stays awake once it has been woken shortly before the end of a quiet spell', () => {
    for (const time of ['05:27', '05:59', '19:27', '19:59']) {
      expect(isQuiet(inIndia(time)), time).toBe(false);
    }
  });

  it('stops visiting when a quiet spell begins, and starts again if still running', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'));
    vi.useFakeTimers({ now: inIndia('10:52') });

    timer = keepAwake('https://example.test');
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.setSystemTime(inIndia('19:28'));
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it('does nothing on a computer that is not Render', () => {
    expect(keepAwake(undefined)).toBeNull();
  });

  it('does not count its own visits as somebody using the app', async () => {
    const app = createApp();
    activity.sinceBackup = false;
    await request(app).get('/api/health').expect(200);
    expect(activity.sinceBackup).toBe(false);
    await request(app).get('/api/home').expect(401);
    expect(activity.sinceBackup).toBe(true);
  });
});
