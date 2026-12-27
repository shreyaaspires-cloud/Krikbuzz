import { describe, expect, it } from 'vitest';
import {
  BUCKETS,
  HIGHLIGHT_PHOTOS,
  chipFor,
  formatTime,
  highlightPhotoFor,
  initials,
  overBallName,
  predictionStateInfo,
  statusText,
  teamBadgeTone,
} from './utils';

describe('chipFor', () => {
  it('maps outcomes to chips in priority order', () => {
    expect(chipFor({ wicket: true, extra_type: null, runs_bat: 0 }).text).toBe('W');
    expect(chipFor({ wicket: false, extra_type: 'wide', runs_bat: 0 }).text).toBe('wd');
    expect(chipFor({ wicket: false, extra_type: 'no_ball', runs_bat: 1 }).text).toBe('nb');
    expect(chipFor({ wicket: false, extra_type: null, runs_bat: 4 })).toMatchObject({ text: '4', tone: 'four' });
    expect(chipFor({ wicket: false, extra_type: null, runs_bat: 6 })).toMatchObject({ text: '6', tone: 'six' });
    expect(chipFor({ wicket: false, extra_type: null, runs_bat: 0 })).toMatchObject({ text: '0', tone: 'dot' });
    expect(chipFor({ wicket: false, extra_type: null, runs_bat: 3 })).toMatchObject({ text: '3', tone: 'run' });
  });
});

describe('helpers', () => {
  it('has the three scoring buckets', () => {
    expect(BUCKETS).toEqual(['0-5', '6-10', '11+']);
  });
  it('formats initials and empty names', () => {
    expect(initials('Aarav Mehta')).toBe('AM');
    expect(initials('Virat')).toBe('VI');
    expect(initials('  ')).toBe('?');
  });
  it('labels over balls without .0 for legal balls', () => {
    expect(overBallName(1, 1)).toBe('0.1');
    expect(overBallName(1, 6)).toBe('0.6');
    expect(overBallName(2, 1)).toBe('1.1');
    expect(overBallName(1, 0)).toBe('0.0');
  });
  it('describes statuses and times', () => {
    expect(statusText('live')).toBe('LIVE');
    expect(statusText('offline')).toBe('Offline');
    expect(formatTime('not-a-date')).toBe('');
    expect(formatTime('2026-12-25T10:15:00Z')).not.toBe('');
  });
  it('maps prediction states cleanly', () => {
    expect(predictionStateInfo({ status: 'pending', points: null, over_state: 'open' }).tone).toBe('submitted');
    expect(predictionStateInfo({ status: 'pending', points: null, over_state: 'started' }).tone).toBe('locked');
    expect(predictionStateInfo({ status: 'scored', points: 10, over_state: 'completed' }).tone).toBe('correct');
    expect(predictionStateInfo({ status: 'scored', points: 3, over_state: 'completed' }).tone).toBe('partial');
    expect(predictionStateInfo({ status: 'scored', points: 0, over_state: 'completed' }).tone).toBe('incorrect');
    expect(predictionStateInfo({ status: 'void', points: null, over_state: 'void' }).tone).toBe('void');
  });
  it('assigns distinct monogram tones for both teams', () => {
    expect(teamBadgeTone('Mumbai Blues')).not.toBe(teamBadgeTone('Coastal Gold'));
  });
  it('assigns unique highlight photos across consecutive cycles', () => {
    const urls = Array.from({ length: HIGHLIGHT_PHOTOS.length }, (_, i) => highlightPhotoFor(37 - i));
    expect(new Set(urls).size).toBe(HIGHLIGHT_PHOTOS.length);
  });
});
