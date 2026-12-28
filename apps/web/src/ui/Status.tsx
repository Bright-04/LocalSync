import {
  ArrowDownUp,
  Ban,
  CircleCheck,
  CircleX,
  Clock,
  type LucideIcon,
  TriangleAlert,
} from 'lucide-react';
import type { ReactNode } from 'react';

const TONES = {
  success: [CircleCheck, 'text-success'],
  error: [CircleX, 'text-destructive'],
  warning: [TriangleAlert, 'text-warning'],
  busy: [ArrowDownUp, 'text-primary'],
  waiting: [Clock, 'text-muted-foreground'],
  stopped: [Ban, 'text-muted-foreground'],
} satisfies Record<string, [LucideIcon, string]>;

export type Tone = keyof typeof TONES;

/** A short state. The shape of the icon says it too, not only the colour. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  const [Icon, color] = TONES[tone];
  return (
    <span className={`inline-flex items-start gap-1.5 text-sm ${color}`}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
