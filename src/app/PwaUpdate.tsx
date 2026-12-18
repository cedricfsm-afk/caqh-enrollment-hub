import { useRegisterSW } from 'virtual:pwa-register/react';
import { UpdateToast } from './UpdateToast';

/** Never reloads on its own: the user picks the moment so no edit is lost. */
export function PwaUpdate() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();
  return <UpdateToast needRefresh={needRefresh} onReload={() => void updateServiceWorker(true)} />;
}
