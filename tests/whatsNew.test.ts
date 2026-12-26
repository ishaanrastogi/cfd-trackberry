import { beforeEach, describe, expect, it } from 'vitest';
import { closeNotice, noticeActive, type UpdateNotice } from '../src/utils/whatsNew';

const DAY = 24 * 3600_000;
const T0 = Date.UTC(2026, 11, 24);
const n: UpdateNotice = { id: 'a', title: '', short: '', items: [], days: 7, offerUntil: T0 + 30 * DAY };

describe("what's new notice", () => {
  beforeEach(() => localStorage.clear());

  it('shows for seven days from the first time the phone opens it', () => {
    expect(noticeActive(n, T0)).toBe(true);
    expect(noticeActive(n, T0 + 7 * DAY - 1)).toBe(true);
    expect(noticeActive(n, T0 + 7 * DAY)).toBe(false);
  });

  it('can show for 24 hours only', () => {
    const day = { ...n, days: 1 };
    expect(noticeActive(day, T0)).toBe(true);
    expect(noticeActive(day, T0 + DAY - 1)).toBe(true);
    expect(noticeActive(day, T0 + DAY)).toBe(false);
  });

  it('gives a phone that updates later its own full week', () => {
    expect(noticeActive(n, T0 + 10 * DAY)).toBe(true);
    expect(noticeActive(n, T0 + 16 * DAY)).toBe(true);
    expect(noticeActive(n, T0 + 17 * DAY)).toBe(false);
  });

  it('stays closed once closed, and a new notice still shows', () => {
    noticeActive(n, T0);
    closeNotice(n);
    expect(noticeActive(n, T0 + 1)).toBe(false);
    expect(noticeActive({ ...n, id: 'b' }, T0 + 1)).toBe(true);
  });

  it('is not offered to phones that arrive after the cut-off', () => {
    expect(noticeActive(n, T0 + 31 * DAY)).toBe(false);
  });

  it('restarts the count if the clock was ahead the first time', () => {
    noticeActive(n, T0 + 20 * DAY);
    expect(noticeActive(n, T0)).toBe(true);
    expect(noticeActive(n, T0 + 7 * DAY)).toBe(false);
  });
});
