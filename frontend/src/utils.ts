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
  if (status === 'live') return 'bg-accent/12 text-accent border-accent/30';
  if (status === 'catching_up' || status === 'reconnecting' || status === 'offline') {
    return 'bg-warnbg text-warn border-warn/35';
  }
  return 'bg-[#172621] text-muted border-line';
}

export function statusText(status: string): string {
  switch (status) {
    case 'live':
      return 'Live';
    case 'catching_up':
      return 'Catching up';
    case 'reconnecting':
      return 'Reconnecting';
    case 'offline':
      return 'Offline';
    default:
      return 'Connecting';
  }
}

export function teamShort(name: string): string {
  const parts = name.split(' ');
  return parts.map((p) => p[0]).join('').toUpperCase().slice(0, 3);
}

export function teamBadgeTone(teamNameOrCode: string): string {
  const key = teamNameOrCode.toLowerCase();
  if (key.includes('blue') || key.includes('mumbai') || key === 'mb') {
    return 'border-[#38BDF8]/30 bg-[#102736] text-[#7DD3FC]';
  }
  if (key.includes('gold') || key.includes('coastal') || key === 'cg') {
    return 'border-warn/35 bg-warnbg text-warn';
  }
  return 'border-accent/30 bg-accent/12 text-accent';
}

export interface PredictionBadgeInfo {
  label: string;
  short: string;
  className: string;
  tone: 'open' | 'submitted' | 'locked' | 'correct' | 'partial' | 'incorrect' | 'void';
}

export function predictionStateInfo(p: Pick<Prediction, 'status' | 'points' | 'over_state'>): PredictionBadgeInfo {
  if (p.status === 'void') {
    return {
      label: 'Voided',
      short: 'Voided',
      className: 'border-line bg-[#16231F] text-muted',
      tone: 'void',
    };
  }
  if (p.status === 'pending') {
    if (p.over_state === 'started') {
      return {
        label: 'Locked · In progress',
        short: 'Locked',
        className: 'border-warn/35 bg-warnbg text-warn',
        tone: 'locked',
      };
    }
    return {
      label: 'Submitted',
      short: 'Submitted',
      className: 'border-accent/35 bg-accent/12 text-accent',
      tone: 'submitted',
    };
  }
  if (p.points === 10) {
    return {
      label: 'Correct (+10)',
      short: 'Correct +10',
      className: 'border-accent/45 bg-accent/15 text-accent',
      tone: 'correct',
    };
  }
  if (p.points === 3) {
    return {
      label: 'Partially correct (+3)',
      short: 'Partial +3',
      className: 'border-warn/40 bg-warnbg text-warn',
      tone: 'partial',
    };
  }
  return {
    label: 'Incorrect (0)',
    short: 'Incorrect 0',
    className: 'border-wicket/35 bg-wicketbg/70 text-[#FFB4B6]',
    tone: 'incorrect',
  };
}
