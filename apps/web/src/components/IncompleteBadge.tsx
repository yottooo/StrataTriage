import { CircleDashed } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { CardAction } from '@/components/ui/card';

/** Marks text that stopped mid-generation, so a partial result is never read as a finished one. */
export function IncompleteBadge() {
  return (
    <CardAction>
      <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">
        <CircleDashed aria-hidden />
        Incomplete: generation stopped
      </Badge>
    </CardAction>
  );
}
