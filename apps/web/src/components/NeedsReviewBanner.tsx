import type { TriageAssessment } from '@strata/shared';
import { TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

/** Surfaces low confidence and sanity warnings instead of letting the agent trust the result blindly. */
export function NeedsReviewBanner({ assessment }: { assessment: TriageAssessment }) {
  if (!assessment.needsHumanReview) return null;
  const confidence = Math.round(assessment.metadata.confidence * 100);

  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-900">
      <TriangleAlert aria-hidden />
      <AlertTitle>Needs human review</AlertTitle>
      <AlertDescription className="text-amber-900/90">
        <p>Model confidence is {confidence}%. Check the classification before relying on it.</p>
        {assessment.warnings.length > 0 && (
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {assessment.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
      </AlertDescription>
    </Alert>
  );
}
