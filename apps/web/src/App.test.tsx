import { render, screen } from '@testing-library/react';
import { App } from './App';

describe('App', () => {
  it('renders the workspace shell', () => {
    render(<App />);

    expect(screen.getByRole('heading', { level: 1, name: 'StrataTriage' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Tickets' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Submit a ticket' })).toBeInTheDocument();
  });
});
