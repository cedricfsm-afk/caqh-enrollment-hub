import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from '../../src/ui/Modal';

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      {open && (
        <Modal label="Test dialog" onClose={() => { onClose?.(); setOpen(false); }}>
          <label>Name<input /></label>
          <button type="button">Last</button>
        </Modal>
      )}
    </>
  );
}

describe('Modal', () => {
  it('is a labelled modal dialog that takes focus, traps Tab, closes on Esc and returns focus', async () => {
    const u = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await u.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'Test dialog' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByLabelText('Name')).toHaveFocus();
    await u.tab();
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await u.tab();
    expect(screen.getByLabelText('Name')).toHaveFocus();
    await u.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await u.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
  });

  it('wraps content in a form when onSubmit is given', async () => {
    const u = userEvent.setup();
    const onSubmit = vi.fn((e: { preventDefault: () => void }) => e.preventDefault());
    render(<Modal label="F" onClose={() => {}} onSubmit={onSubmit}><input aria-label="x" /><button type="submit">Go</button></Modal>);
    await u.click(screen.getByRole('button', { name: 'Go' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
