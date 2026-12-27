import type { Ball, Bucket, Prediction } from './types';

export type ChipTone = 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'extra';

export function chipFor(ball: Pick<Ball, 'wicket' | 'extra_type' | 'runs_bat'>): { text: string; tone: ChipTone; label: string } {
  if (ball.wicket) return { text: 'W', tone: 'wicket', label: 'Wicket' };
  if (ball.extra_type === 'wide') return { text: 'wd', tone: 'extra', label: 'Wide' };
  if (ball.extra_type === 'no_ball') return { text: 'nb', tone: 'extra', label: 'No ball' };
  if (ball.runs_bat === 4) return { text: '4', tone: 'four', label: 'Four runs' };
  if (ball.runs_bat === 6) return { text: '6', tone: 'six', label: 'Six runs' };
  if (ball.runs_bat === 0) return { text: '0', tone: 'dot', label: 'Dot ball' };
  return { text: String(ball.runs_bat), tone: 'run', label: `${ball.runs_bat} run${ball.runs_bat === 1 ? '' : 's'}` };
}

export const CHIP_CLASS: Record<ChipTone, string> = {
  dot: 'chip-dot',
  run: 'chip-run',
  four: 'chip-four',
  six: 'chip-six',
  wicket: 'chip-wicket',
  extra: 'chip-extra',
};

export const BUCKETS: Bucket[] = ['0-5', '6-10', '11+'];

export function bucketLabel(bucket: Bucket): string {
  return bucket;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function overBallName(over: number, ball: number): string {
  return `${over - 1}.${ball === 0 ? 0 : ball}`;
}

export function statusClass(status: string): string {
  if (status === 'live') return 'text-live border-transparent bg-transparent';
  if (status === 'catching_up' || status === 'reconnecting' || status === 'offline') {
    return 'text-warn border-warn/25 bg-warnbg';
  }
  return 'text-muted border-line bg-card2';
}

export function statusText(status: string): string {
  switch (status) {
    case 'live':
      return 'LIVE';
    case 'catching_up':
      return 'Catching up';
    case 'reconnecting':
      return 'Connection lost · Retrying';
    case 'offline':
      return 'Offline';
    default:
      return 'Connecting';
  }
}

export function formatUpdatedTime(ts: number | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
}

export function teamShort(name: string): string {
  const parts = name.split(' ');
  return parts.map((p) => p[0]).join('').toUpperCase().slice(0, 3);
}

export function teamBadgeTone(teamNameOrCode: string): string {
  const key = teamNameOrCode.toLowerCase();
  if (key.includes('blue') || key.includes('mumbai') || key === 'mb') {
    return 'border-[#0B4EA2]/25 bg-[#0B4EA2] text-white';
  }
  if (key.includes('gold') || key.includes('coastal') || key === 'cg') {
    return 'border-[#C89B12]/30 bg-[#E6C44D] text-[#1A1F1C]';
  }
  if (key.includes('pune') || key === 'pf') {
    return 'border-[#07543D]/25 bg-[#07543D] text-white';
  }
  if (key.includes('delhi') || key === 'dr') {
    return 'border-[#5B3B8C]/25 bg-[#5B3B8C] text-white';
  }
  if (key.includes('chennai') || key === 'cw') {
    return 'border-[#B45309]/25 bg-[#D97706] text-white';
  }
  if (key.includes('kolkata') || key === 'kk') {
    return 'border-[#4C1D95]/25 bg-[#4C1D95] text-white';
  }
  if (key.includes('bengaluru') || key === 'bs') {
    return 'border-[#991B1B]/25 bg-[#B91C1C] text-white';
  }
  if (key.includes('hyderabad') || key === 'hc') {
    return 'border-[#9A3412]/25 bg-[#C2410C] text-white';
  }
  return 'border-accent/25 bg-accent text-white';
}

export interface PredictionBadgeInfo {
  label: string;
  short: string;
  className: string;
  tone: 'open' | 'submitted' | 'locked' | 'correct' | 'partial' | 'incorrect' | 'void';
}

export const HIGHLIGHT_PHOTOS: readonly string[] = [
  '/art/highlight-drive.jpg',
  '/art/highlight-bowler.jpg',
  '/art/highlight-boundary.jpg',
  '/art/highlight-six.jpg',
  '/art/highlight-pitch.jpg',
  '/art/recap-celebration.jpg',
  '/art/recap-gold.jpg',
];

/** Stable, non-repeating photo assignment per completed match cycle. */
export function highlightPhotoFor(cycle: number): string {
  const safe = Number.isFinite(cycle) ? Math.abs(Math.trunc(cycle)) : 0;
  return HIGHLIGHT_PHOTOS[safe % HIGHLIGHT_PHOTOS.length];
}

export function predictionStateInfo(p: Pick<Prediction, 'status' | 'points' | 'over_state'>): PredictionBadgeInfo {
  if (p.status === 'void') {
    return {
      label: 'Voided',
      short: 'Voided',
      className: 'border-line bg-card2 text-muted',
      tone: 'void',
    };
  }
  if (p.status === 'pending') {
    if (p.over_state === 'started') {
      return {
        label: 'Locked · In progress',
        short: 'Locked',
        className: 'border-warn/30 bg-warnbg text-warn',
        tone: 'locked',
      };
    }
    return {
      label: 'Submitted',
      short: 'Submitted',
      className: 'border-sage2 bg-sage text-accent',
      tone: 'submitted',
    };
  }
  if (p.points === 10) {
    return {
      label: 'Correct (+10)',
      short: 'Correct +10',
      className: 'border-accent/30 bg-sage text-accent',
      tone: 'correct',
    };
  }
  if (p.points === 3) {
    return {
      label: 'Partially correct (+3)',
      short: 'Partial +3',
      className: 'border-warn/30 bg-warnbg text-warn',
      tone: 'partial',
    };
  }
  return {
    label: 'Incorrect (0)',
    short: 'Incorrect 0',
    className: 'border-wicket/30 bg-wicketbg text-wicket',
    tone: 'incorrect',
  };
}
