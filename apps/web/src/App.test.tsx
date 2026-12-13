import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

  it('shows the human-review banner for a prompt-injection ticket', async () => {
    const user = setup();
    await submitSample(user, 'Prompt injection');

    expect(await screen.findByText('Needs human review')).toBeInTheDocument();
    expect(screen.getByText(/possible prompt injection/i)).toBeInTheDocument();
  });

  it('shows a typed error with Retry when the model times out', async () => {
    const user = setup();
    await submitSample(user, 'Simulate timeout');

    expect(await screen.findByText('Triage failed')).toBeInTheDocument();
    expect(screen.getByText('(LLM_TIMEOUT)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('lets the agent cancel a running triage', async () => {
    const user = setup({ chunkDelayMs: 20, classifyDelayMs: 200 });
    await submitSample(user, 'Billing');

    await user.click(await screen.findByRole('button', { name: /cancel/i }));

    expect(await screen.findByText('Triage cancelled')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /confirm reply/i })).not.toBeInTheDocument();
  });
});
