import { lock, setupPasscode } from '../src/core/crypto/keyring';
import { db } from '../src/core/db/db';

/** An empty database with a passcode set and the app unlocked: records can't be read or saved otherwise. */
export async function unlocked(): Promise<void> {
  lock();
  await db.delete();
  await db.open();
  await setupPasscode('long enough');
}
