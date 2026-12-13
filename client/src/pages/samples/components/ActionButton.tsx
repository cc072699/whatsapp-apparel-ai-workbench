import type { ComponentProps, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

type ActionButtonProps = Omit<ComponentProps<typeof Button>, 'children'> & {
  children: string;
  busy?: boolean;
  busyLabel?: string;
  icon: ReactNode;
};

/** Stable element siblings keep icon replacement independent of translated text nodes. */
export default function ActionButton({ children, busy, busyLabel, icon, disabled, ...props }: ActionButtonProps) {
  return (
    <Button {...props} disabled={disabled || busy} aria-busy={busy || undefined}>
      <span className="inline-flex shrink-0" aria-hidden="true">
        {busy ? <Loader2 className="size-4 animate-spin" /> : icon}
      </span>
      <span>{busy && busyLabel ? busyLabel : children}</span>
    </Button>
  );
}
