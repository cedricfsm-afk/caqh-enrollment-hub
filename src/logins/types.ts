import type { EncryptedValue } from '../model/types';

/**
 * One website login of one provider. The username, password, code contact and notes exist only encrypted
 * under the app's key. What stays readable here is what the page needs before anything is opened.
 */
export interface ProviderLogin {
  login_id: string;
  provider_id: string;
  site: string;
  url: string;
  /** JSON of LoginWho. */
  who_encrypted: EncryptedValue | null;
  /** JSON of LoginSecret. */
  secret_encrypted: EncryptedValue | null;
  has_password: boolean;
  has_notes: boolean;
  /** Day the password was last typed in here. */
  password_set_on: string;
}
/** Opened for the list, so it can be read and searched. */
export interface LoginWho { username: string; code_to: string }
/** Opened only on Show, Copy or Edit. */
export interface LoginSecret { password: string; notes: string }

/** Fields that follow the encrypted values. The Audit Log never holds them, except in the undo copy of a delete. */
export const LOGIN_SECRET_FIELDS = ['who_encrypted', 'secret_encrypted', 'has_password', 'has_notes', 'password_set_on'] as const;
