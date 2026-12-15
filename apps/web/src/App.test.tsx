import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { createFakeApi } from '@/api/fake/fake-api';
import { App } from './App';

function setup(options = { chunkDelayMs: 0, classifyDelayMs: 0 }) {
  const user = userEvent.setup();
  render(<App api={createFakeApi(options)} />);
  return user;
}

async function submitSample(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('button', { name: label }));
  await user.click(screen.getByRole('button', { name: /triage ticket/i }));
}

describe('App', () => {
  it('shows the provider, model and prompt version reported by the API', async () => {
    setup();
    const status = screen.getByRole('status', { name: 'Backend status' });
    expect(await within(status).findByText('mock · in-browser-fake · fake-ui-0')).toBeInTheDocument();
  });

  it('says so when the API cannot be reached', async () => {
    const api = createFakeApi({ chunkDelayMs: 0, classifyDelayMs: 0 });
    render(<App api={{ ...api, health: () => Promise.reject(new Error('offline')) }} />);
    expect(await screen.findByText('API unreachable')).toBeInTheDocument();
  });

  it('explains the demo model only when the API runs the mock', async () => {
    setup();
    expect(await screen.findByText(/only the sample tickets have prepared answers/i)).toBeInTheDocument();
  });

  it('hides the demo notice with a real provider', async () => {
    const api = createFakeApi({ chunkDelayMs: 0, classifyDelayMs: 0 });
    const health = { status: 'ok', provider: 'groq', model: 'm', promptVersion: 'v' } as const;
    render(<App api={{ ...api, health: () => Promise.resolve(health) }} />);
    expect(await screen.findByText('groq · m · v')).toBeInTheDocument();
    expect(screen.queryByText(/only the sample tickets have prepared answers/i)).not.toBeInTheDocument();
  });

  it('validates the form with the shared schema before submitting', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: /triage ticket/i }));

    expect(screen.getByText('Subject is required')).toBeInTheDocument();
    expect(screen.getByText(/at least 10 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/no tickets in this session yet/i)).toBeInTheDocument();
  });

  it('streams a triage, lets the agent edit the draft and requires an explicit confirm', async () => {
    const user = setup();
    await submitSample(user, 'Outage');

    // ~100 streamed chunks, each a React render in jsdom: allow more than the default 1s.
    const confirm = await screen.findByRole('button', { name: /confirm reply/i }, { timeout: 5000 });
    const triage = screen.getByRole('region', { name: 'Triage' });
    expect(within(triage).getByText('Critical')).toBeInTheDocument();
    expect(within(triage).getByText('Outage')).toBeInTheDocument();
    expect(screen.getByText(/every REST API call returns HTTP 500/)).toBeInTheDocument();

    const draft = screen.getByLabelText<HTMLTextAreaElement>('Draft reply');
    expect(draft.value).toContain('Hi Ana');
    await user.clear(draft);
    await user.type(draft, 'We are on it.');
    expect(screen.getByText('Edited by you')).toBeInTheDocument();

    await user.click(confirm);

    expect(await screen.findByText('Confirmed reply')).toBeInTheDocument();
    expect(screen.getByText('We are on it.')).toBeInTheDocument();
    const sidebar = screen.getByRole('complementary', { name: 'Tickets' });
    expect(within(sidebar).getByText('Confirmed')).toBeInTheDocument();
  });

  it('does not let the agent confirm an empty reply', async () => {
    const user = setup();
    await submitSample(user, 'Billing');
    const confirm = await screen.findByRole('button', { name: /confirm reply/i }, { timeout: 5000 });

    await user.clear(screen.getByLabelText('Draft reply'));
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText('Draft reply'), '   ');
    expect(confirm).toBeDisabled();
  });

  it('shows the human-review banner for a prompt-injection ticket', async () => {
    const user = setup();
    await submitSample(user, 'Prompt injection');

    expect(await screen.findByText('Needs human review')).toBeInTheDocument();
    expect(screen.getByText(/possible prompt injection/i)).toBeInTheDocument();
  });

  it('shows a typed error with Retry when the model times out, above the classification', async () => {
    const user = setup();
    await submitSample(user, 'Simulate timeout');

    const alert = (await screen.findByText('Triage failed')).closest('[role="alert"]');
    expect(screen.getByText('(LLM_TIMEOUT)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    // The failure must come first in the DOM, so it is the first thing seen on narrow screens too.
    const triage = screen.getByRole('region', { name: 'Triage' });
    expect(alert?.compareDocumentPosition(triage)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('replaces the failed ticket on Retry instead of adding a duplicate', async () => {
    const user = setup({ chunkDelayMs: 0, classifyDelayMs: 30 });
    await submitSample(user, 'Simulate timeout');
    await user.click(await screen.findByRole('button', { name: /retry/i }));

    // The retry streams again (Triaging), then fails again with the same marker.
    expect((await screen.findAllByText('Triaging')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Triage failed')).toBeInTheDocument();
    const sidebar = screen.getByRole('complementary', { name: 'Tickets' });
    expect(within(sidebar).getAllByRole('listitem')).toHaveLength(1);
  });

  it('disables Retry while another ticket is being triaged, so it cannot cancel that one', async () => {
    const user = setup({ chunkDelayMs: 0, classifyDelayMs: 300 });
    await submitSample(user, 'Simulate timeout');
    expect(await screen.findByRole('button', { name: /retry/i }, { timeout: 3000 })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /new ticket/i }));
    await submitSample(user, 'Billing');
    const sidebar = screen.getByRole('complementary', { name: 'Tickets' });
    await user.click(within(sidebar).getByText('Webhook deliveries delayed'));
    expect(screen.getByRole('button', { name: /retry/i })).toBeDisabled();

    await waitFor(() => expect(screen.getByRole('button', { name: /retry/i })).toBeEnabled(), { timeout: 5000 });
    expect(within(sidebar).queryByText('Cancelled')).not.toBeInTheDocument();
  });

  it('moves focus to the ticket after a submit, and to the first invalid field when the form is wrong', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: /triage ticket/i }));
    expect(screen.getByLabelText('Subject')).toHaveFocus();

    await submitSample(user, 'Billing');
    expect(await screen.findByRole('heading', { name: 'Charged twice for the December invoice' })).toHaveFocus();
  });

  it('keeps the draft read-only until the stream has finished', async () => {
    const user = setup({ chunkDelayMs: 15, classifyDelayMs: 0 });
    await submitSample(user, 'Billing');

    expect(await screen.findByText('AI is drafting…', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByLabelText('Draft reply')).toHaveAttribute('readonly');
    await screen.findByRole('button', { name: /confirm reply/i }, { timeout: 5000 });
    expect(screen.getByLabelText('Draft reply')).not.toHaveAttribute('readonly');
  });

  it('fails a ticket whose stream closes without a done or error event', async () => {
    const user = userEvent.setup();
    const api = createFakeApi({ chunkDelayMs: 0, classifyDelayMs: 0 });
    render(
      <App
        api={{
          ...api,
          async *triage(input, signal) {
            for await (const event of api.triage(input, signal)) {
              if (event.type === 'summary_delta') return; // the connection drops mid-stream
              yield event;
            }
          },
        }}
      />,
    );
    await submitSample(user, 'Billing');

    expect(await screen.findByText(/The stream ended unexpectedly/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm reply/i })).not.toBeInTheDocument();
  });

  it('marks a summary cut off by a mid-stream failure as incomplete', async () => {
    const user = setup();
    await user.type(screen.getByLabelText('Subject'), 'Broken mid-stream');
    await user.type(screen.getByLabelText('Message'), 'Please help [[simulate:error]'); // `[[` types a literal `[`
    await user.click(screen.getByRole('button', { name: /triage ticket/i }));

    expect(await screen.findByText('(LLM_UNAVAILABLE)')).toBeInTheDocument();
    expect(screen.getByText('Incomplete: generation stopped')).toBeInTheDocument();
  });

  it('lets the agent cancel a running triage', async () => {
    const user = setup({ chunkDelayMs: 20, classifyDelayMs: 200 });
    await submitSample(user, 'Billing');

    await user.click(await screen.findByRole('button', { name: /cancel/i }));

    expect(await screen.findByText('Triage cancelled')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm reply/i })).not.toBeInTheDocument();
    // Status stays `failed` in the contract; the badges say "Cancelled", not "Failed".
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0);
    expect(screen.queryByText('Failed')).not.toBeInTheDocument();
  });

  it('lets the agent clear the plan back to "Not specified"', async () => {
    const user = userEvent.setup();
    const api = createFakeApi({ chunkDelayMs: 0, classifyDelayMs: 0 });
    const triage = vi.spyOn(api, 'triage');
    render(<App api={api} />);

    await user.click(screen.getByRole('button', { name: 'Billing' }));
    const plan = screen.getByRole('combobox', { name: /plan/i });
    expect(plan).toHaveTextContent('Pro');

    await user.click(plan);
    await user.click(await screen.findByRole('option', { name: 'Not specified' }));
    expect(plan).toHaveTextContent('Not specified');

    await user.click(screen.getByRole('button', { name: /triage ticket/i }));
    expect(triage).toHaveBeenCalledWith(expect.objectContaining({ customerTier: undefined }), expect.anything());
  });
});
