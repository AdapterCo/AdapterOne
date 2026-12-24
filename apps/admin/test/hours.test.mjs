// MORG-002: conversion between the periods on the panel and the API's weekly windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toPeriods, toWindows } from '../lib/hours.ts';

const week = days => Array.from({ length: 7 }, (_, d) => days[d] ?? []);

test('a period that passes midnight becomes two windows and comes back as one', () => {
  const days = week({ 1: [{ start: 660, end: 900 }, { start: 1080, end: 120 }], 6: [{ start: 1200, end: 60 }] });
  const ws = toWindows(days);
  assert.deepEqual(ws, [
    { weekday: 1, startMinute: 660, endMinute: 900 }, { weekday: 1, startMinute: 1080, endMinute: 1440 }, { weekday: 2, startMinute: 0, endMinute: 120 },
    { weekday: 6, startMinute: 1200, endMinute: 1440 }, { weekday: 0, startMinute: 0, endMinute: 60 },
  ]);
  assert.deepEqual(toPeriods(ws), days);
});

test('saving what the panel shows never changes the hours', () => {
  const sort = ws => [...ws].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
  const cases = [
    [], Array.from({ length: 7 }, (_, d) => ({ weekday: d, startMinute: 0, endMinute: 1440 })),
    [{ weekday: 1, startMinute: 0, endMinute: 1440 }, { weekday: 2, startMinute: 0, endMinute: 120 }],
    [{ weekday: 1, startMinute: 1080, endMinute: 1440 }, { weekday: 2, startMinute: 0, endMinute: 1200 }],
    [{ weekday: 5, startMinute: 1080, endMinute: 1440 }, { weekday: 6, startMinute: 0, endMinute: 120 }, { weekday: 6, startMinute: 1080, endMinute: 1440 }],
  ];
  // As in the form: <input type="time"> shows 1440 as 00:00, read back as minute 0.
  for (const ws of cases) {
    assert.deepEqual(sort(toWindows(toPeriods(ws).map(ps => ps.map(p => ({ start: p.start, end: p.end % 1440 }))))), sort(ws));
  }
});
