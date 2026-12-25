import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../../src/core/db/db';
import { lock, setupPasscode } from '../../../src/core/crypto/keyring';
import { decryptSsn } from '../../../src/core/crypto/ssn-crypto';
import { blankLocation } from '../../../src/core/model/factories';
import { LocationEditor } from '../../../src/screens/facility/LocationEditor';

beforeEach(async () => {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
});

describe('location editor: Facility/Group fields', () => {
  it('saves type, schedule and an owner whose SSN is stored encrypted and shown masked', async () => {
    const u = userEvent.setup();
    render(<LocationEditor location={blankLocation('l1')} onClose={() => {}} />);
    await u.type(screen.getByLabelText('Facility/Group type'), 'FQHC');
    await u.type(screen.getByLabelText('Credentialing contact name'), 'SAMPLE Casey');
    await u.click(screen.getByLabelText('Wed open'));
    expect(screen.getByLabelText('Wed start')).toHaveValue('08:00');
    await u.click(screen.getByRole('button', { name: 'Add owner' }));
    await u.type(screen.getByLabelText('Owner 1 Full name'), 'SAMPLE Owner');
    await u.type(screen.getByLabelText('Owner 1 Ownership %'), '50%');
    await u.click(screen.getByRole('button', { name: 'Add SSN' }));
    // 123-45-6789 is the well-known example number, not a real person's.
    await u.type(screen.getByLabelText('Owner 1 SSN'), '123-45-6789');
    await u.click(screen.getByRole('button', { name: 'Save SSN' }));
    expect(await screen.findByTestId('owner-ssn-1')).toHaveTextContent('***-**-6789');
    expect(document.body.textContent).not.toContain('123456789');
    await u.click(screen.getByRole('button', { name: 'Save location' }));
    const l = await db.locations.get('l1');
    expect(l?.group_type).toBe('FQHC');
    expect(l?.cred_contact_name).toBe('SAMPLE Casey');
    expect(l?.schedule?.Wed).toEqual({ open: true, start: '08:00', end: '17:00' });
    const o = l!.ownership_interests![0];
    expect(o).toMatchObject({ full_name: 'SAMPLE Owner', ownership_pct: '50', ssn_last4: '6789' });
    expect(JSON.stringify(o)).not.toContain('123456789');
    expect(await decryptSsn(o.ssn_encrypted!)).toBe('123456789');
  });
});
