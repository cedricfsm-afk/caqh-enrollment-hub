import { useLiveQuery } from 'dexie-react-hooks';
import { Suspense, lazy, useEffect, useState } from 'react';
import { Settings } from '../app/Settings';
import { SetupCard } from '../app/SetupCard';
import { Tips } from '../app/Tips';
import { lock } from '../crypto/keyring';
import { db } from '../db/db';
import { ExpirationsDashboard } from '../expirations/ExpirationsDashboard';
import { upsert } from '../db/repo';
import { applyImport, planImport, type ImportPlanItem } from '../import/import-batch';
import { blankLocation, blankProvider } from '../model/factories';
import type { Location } from '../model/types';
import { newId } from '../model/id';
import { enrollmentKey, loadReadinessIndex } from '../readiness/batch';
import { DuplicatesDialog } from '../readiness/DuplicatesDialog';
import { loadSampleData } from '../sample/sample-data';
import { AuditLogView } from '../audit/AuditLogView';
import { AutoBackupDialog } from './AutoBackupDialog';
import { BackupBanner } from './BackupBanner';
import { BackupDialog } from './BackupDialog';
import { EnrollmentMatrix } from './EnrollmentMatrix';
import { confirmDiscard } from '../ui/unsaved';
import { FacilityDetails } from './FacilityDetails';
import { FormsHub } from './FormsHub';
import { ImportReviewModal } from './ImportReviewModal';
import { LocationEditor } from './LocationEditor';
import { ProviderPanel } from './ProviderPanel';
import { RosterSidebar } from './RosterSidebar';
import { TopBar, type View } from './TopBar';
import { TodayView, useTodayTasks, type OpenTarget } from '../today/TodayView';
import { providerName } from '../expirations/items';

const EnrollImport = lazy(() => import('./EnrollImport').then((m) => ({ default: m.EnrollImport })));
const PayerImport = lazy(() => import('./PayerImport').then((m) => ({ default: m.PayerImport })));

type Dialog = null | 'settings' | 'backup' | 'auto-backup' | 'restore' | 'location' | 'duplicates' | 'enrollments' | 'payers';

export function Workspace() {
  const providers = useLiveQuery(() => db.providers.toArray(), []) ?? [];
  const locations = useLiveQuery(() => db.locations.toArray(), []) ?? [];
  const assignments = useLiveQuery(() => db.assignments.toArray(), []) ?? [];
  const readiness = useLiveQuery(loadReadinessIndex, []);
  const openDups = readiness ? readiness.duplicates.filter((d) => d.kind === 'exact' || !readiness.ignored.has(d.key)) : [];
  const [locationId, setLocationId] = useState('');
  const [providerId, setProviderId] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [plan, setPlan] = useState<ImportPlanItem[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const [view, setView] = useState<View>('workspace');
  const [tabClicks, setTabClicks] = useState(0);
  const tasks = useTodayTasks();
  const [focus, setFocus] = useState<{ payerId: string; n: number } | null>(null);

  useEffect(() => {
    if (!locations.some((l) => l.location_id === locationId) && locations[0]) setLocationId(locations[0].location_id);
  }, [locations, locationId]);
  useEffect(() => {
    if (!providers.some((p) => p.provider_id === providerId) && providers[0]) setProviderId(providers[0].provider_id);
  }, [providers, providerId]);

  const provider = providers.find((p) => p.provider_id === providerId);
  const location = locations.find((l) => l.location_id === locationId);
  /** Closes whatever is open, then goes on. Unsaved edits ask first. */
  const leave = (go: () => void) => {
    if (!confirmDiscard()) return;
    setDialog(null);
    setEditing(null);
    setPlan(null);
    go();
  };
  const importFiles = (files: File[]) => {
    if (files.length) leave(() => void planImport(files).then(setPlan));
  };
  const editLocation = (l: Location | undefined) => leave(() => { setEditing(l ?? null); setDialog('location'); });
  /** From Today: goes to the record that needs work, with the payer's details open. */
  const openTarget = (t: OpenTarget) => leave(() => {
    if (t.locationId) setLocationId(t.locationId);
    if (t.providerId) setProviderId(t.providerId);
    setFocus((f) => (t.payerId ? { payerId: t.payerId, n: (f?.n ?? 0) + 1 } : null));
    setView(t.providerId ? 'workspace' : 'facility');
  });
  const addProvider = async () => {
    const id = newId();
    await upsert('providers', blankProvider(id), 'ui');
    setProviderId(id);
  };

  return (
    <div
      data-testid="workspace"
      className={dragging ? 'workspace dragging' : 'workspace'}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); importFiles([...e.dataTransfer.files]); }}
    >
      <TopBar
        locations={locations} locationId={locationId} onLocation={setLocationId}
        onImport={importFiles} onImportEnrollments={() => leave(() => setDialog('enrollments'))} onImportPayers={() => leave(() => setDialog('payers'))} onSample={() => void loadSampleData()}
        view={view}
        todayCount={tasks?.filter((t) => t.when === 'now').length}
        onView={(v) => leave(() => { setFocus(null); setView(v); setTabClicks((n) => n + 1); })}
        onAutoBackup={() => leave(() => setDialog('auto-backup'))}
        onBackup={() => leave(() => setDialog('backup'))} onRestore={() => leave(() => setDialog('restore'))}
        onSettings={() => leave(() => setDialog('settings'))} onLock={() => leave(lock)}
        onEditLocation={() => editLocation(locations.find((l) => l.location_id === locationId))}
        onAddLocation={() => editLocation(blankLocation(newId()))}
      />
      <div className="notices">
        <BackupBanner onExport={() => setDialog('backup')} />
        <Tips />
      </div>
      {view !== 'workspace' ? (
        <main className="view">
          {view === 'today' ? <TodayView tasks={tasks} onOpen={openTarget} />
            : view === 'expirations' ? <ExpirationsDashboard />
            : view === 'forms' ? <FormsHub onFix={() => setView('workspace')} closeSignal={tabClicks} />
            : view === 'audit' ? <AuditLogView />
            : <FacilityDetails location={locations.find((l) => l.location_id === locationId)} />}
        </main>
      ) : (
      <div className="panes">
        <RosterSidebar providers={providers} locations={locations} assignments={assignments} selectedId={providerId} onSelect={(id) => { setFocus(null); setProviderId(id); }} onAdd={() => void addProvider()}
          duplicateCount={openDups.length} onResolveDuplicates={() => setDialog('duplicates')} />
        <main className="center">
          <SetupCard onAddLocation={() => editLocation(blankLocation(newId()))} onSample={() => void loadSampleData()} onImportPdfs={importFiles}
            onImportEnrollments={() => leave(() => setDialog('enrollments'))} onImportPayers={() => leave(() => setDialog('payers'))} />
          {provider ? <ProviderPanel provider={provider} locations={locations} readiness={readiness?.byProvider.get(provider.provider_id)} /> : <p className="empty">Select or add a provider.</p>}
        </main>
        <aside className="right" aria-label="Payer enrollment matrix">
          {provider && locationId ? <EnrollmentMatrix key={`${provider.provider_id}|${locationId}`} state={location?.service_state} focus={focus} who={providerName(provider)} where={location ? location.service_location_name || location.group_name : ''}
            providerId={provider.provider_id} locationId={locationId}
            readinessFor={(payer) => readiness?.byEnrollment.get(enrollmentKey(provider.provider_id, locationId, payer.payer_id))} /> : null}
        </aside>
      </div>
      )}
      {dialog === 'location' && editing && <LocationEditor key={editing.location_id} location={editing} onClose={() => { setDialog(null); setEditing(null); }} />}
      {dialog === 'duplicates' && readiness && (
        <DuplicatesDialog pairs={readiness.duplicates} ignored={readiness.ignored} onClose={() => setDialog(null)} />
      )}
      {dialog === 'enrollments' && (
        <Suspense fallback={null}>
          <EnrollImport onClose={() => setDialog(null)} onAudit={() => { setDialog(null); setView('audit'); }} />
        </Suspense>
      )}
      {dialog === 'payers' && (
        <Suspense fallback={null}>
          <PayerImport onClose={() => setDialog(null)} onAudit={() => { setDialog(null); setView('audit'); }} />
        </Suspense>
      )}
      {dialog === 'settings' && <Settings onClose={() => setDialog(null)} />}
      {dialog === 'auto-backup' && <AutoBackupDialog onClose={() => setDialog(null)} />}
      {(dialog === 'backup' || dialog === 'restore') && (
        <BackupDialog mode={dialog === 'backup' ? 'export' : 'restore'} onClose={() => setDialog(null)} />
      )}
      {plan && (
        <ImportReviewModal
          key={plan[0]?.id}
          plan={plan}
          onCancel={() => setPlan(null)}
          onApply={async (accepted) => { await applyImport(plan, accepted); setPlan(null); }}
        />
      )}
    </div>
  );
}
