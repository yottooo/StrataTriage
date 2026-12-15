import { useState, type FormEvent } from 'react';
import {
  CUSTOMER_TIERS,
  SAMPLE_TICKETS,
  TICKET_LIMITS,
  TicketInputSchema,
  type ApiErrorBody,
  type CustomerTier,
  type TicketInput,
} from '@strata/shared';
import { CircleAlert, Info, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { TIER_LABEL } from './labels';

const NO_TIER = 'none';

type FieldErrors = Partial<Record<keyof TicketInput, string>>;

interface NewTicketFormProps {
  onSubmit: (input: TicketInput) => void;
  busy: boolean;
  submitError: ApiErrorBody | null;
  /** The API runs the scripted mock, which cannot analyse a ticket it does not know. */
  demoModel: boolean;
}

export function NewTicketForm({ onSubmit, busy, submitError, demoModel }: NewTicketFormProps) {
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerTier, setCustomerTier] = useState<CustomerTier | undefined>();
  const [errors, setErrors] = useState<FieldErrors>({});

  function loadSample(input: TicketInput) {
    setSubject(input.subject);
    setBody(input.body);
    setCustomerName(input.customerName ?? '');
    setCustomerTier(input.customerTier);
    setErrors({});
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // Same Zod schema the API enforces, so the agent sees problems before a request is made.
    const result = TicketInputSchema.safeParse({
      subject,
      body,
      customerName: customerName.trim() || undefined,
      customerTier,
    });
    if (!result.success) {
      const fieldErrors: FieldErrors = {};
      for (const issue of result.error.issues) {
        const field = issue.path[0] as keyof TicketInput;
        fieldErrors[field] ??= issue.message;
      }
      setErrors(fieldErrors);
      // Move focus to the first invalid field; its error is linked with aria-describedby, so it is read out.
      const first = (['subject', 'body', 'customerName'] as const).find((field) => fieldErrors[field]);
      if (first) document.getElementById(first)?.focus();
      return;
    }
    setErrors({});
    onSubmit(result.data);
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="mx-auto w-full max-w-2xl p-4 md:p-8">
      <Card>
        <CardHeader>
          <CardTitle>New ticket</CardTitle>
          <CardDescription>
            Paste an incoming ticket. The AI streams a summary, a classification and a draft reply for you to review.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          {demoModel && (
            <Alert role="note">
              <Info aria-hidden />
              <AlertTitle>Demo model: only the sample tickets have prepared answers</AlertTitle>
              <AlertDescription>
                Answers are scripted for the unedited samples. Any other or edited ticket gets the same low-confidence result. To
                triage your own tickets, set LLM_PROVIDER=groq and GROQ_API_KEY (see the README).
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Try a sample</p>
            <div className="flex flex-wrap gap-2">
              {SAMPLE_TICKETS.map((sample) => (
                <Button
                  key={sample.id}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => loadSample(sample.input)}
                >
                  {sample.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="subject">Subject</Label>
            <Input
              id="subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={TICKET_LIMITS.subjectMax}
              aria-invalid={errors.subject ? true : undefined}
              aria-describedby={errors.subject ? 'subject-error' : undefined}
              placeholder="e.g. API returning 500 for all requests"
            />
            {errors.subject && (
              <p id="subject-error" className="text-xs text-destructive">
                {errors.subject}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="body">Message</Label>
              <span className="text-xs text-muted-foreground tabular-nums">
                {body.length} / {TICKET_LIMITS.bodyMax}
              </span>
            </div>
            <Textarea
              id="body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={TICKET_LIMITS.bodyMax}
              rows={7}
              aria-invalid={errors.body ? true : undefined}
              aria-describedby={errors.body ? 'body-error' : undefined}
              placeholder="The customer's message"
            />
            {errors.body && (
              <p id="body-error" className="text-xs text-destructive">
                {errors.body}
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="customerName">
                Customer name <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id="customerName"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                maxLength={TICKET_LIMITS.customerNameMax}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="customerTier">
                Plan <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              {/* Radix forbids an item with value "", so "Not specified" uses a sentinel mapped to undefined. */}
              <Select
                value={customerTier ?? NO_TIER}
                onValueChange={(value) => setCustomerTier(value === NO_TIER ? undefined : (value as CustomerTier))}
              >
                <SelectTrigger id="customerTier" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_TIER}>Not specified</SelectItem>
                  {CUSTOMER_TIERS.map((tier) => (
                    <SelectItem key={tier} value={tier}>
                      {TIER_LABEL[tier]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {submitError && (
            <Alert variant="destructive">
              <CircleAlert aria-hidden />
              <AlertTitle>Could not start triage</AlertTitle>
              <AlertDescription>{submitError.message}</AlertDescription>
            </Alert>
          )}
        </CardContent>

        <CardFooter className="justify-between gap-4">
          <p className="text-xs text-muted-foreground">
            {busy ? 'Another ticket is being triaged. Wait for it or cancel it first.' : 'Nothing is sent to the customer.'}
          </p>
          <Button type="submit" disabled={busy}>
            <Sparkles aria-hidden />
            Triage ticket
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}
