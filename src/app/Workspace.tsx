import { providerName } from '../core/model/names';
import { useLiveQuery } from 'dexie-react-hooks';
import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Settings } from './Settings';
import { SetupCard } from './SetupCard';
import { Tips } from './Tips';
import { lock } from '../core/crypto/keyring';
import { db } from '../core/db/db';
import { ExpirationsDashboard } from '../screens/expirations/ExpirationsDashboard';
import { applyImport, planImport, type ImportPlanItem } from '../imports/caqh/import-batch';
import { blankLocation } from '../core/model/factories';
import { isTerminated, type Location } from '../core/model/types';
import { newId } from '../core/model/id';
import { enrollmentKey, loadReadinessIndex } from '../credentialing/readiness/batch';
import { DuplicatesDialog } from '../credentialing/readiness/DuplicatesDialog';
import { loadSampleData } from '../sample/sample-data';
import { AuditLogView } from '../screens/audit/AuditLogView';
import { AutoBackupDialog } from '../backup/AutoBackupDialog';
import { BackupBanner } from '../backup/BackupBanner';
import { BackupDialog } from '../backup/BackupDialog';
import { EnrollmentMatrix } from '../screens/provider/EnrollmentMatrix';
import { confirmDiscard } from '../ui/unsaved';
import { FacilityDetails } from '../screens/facility/FacilityDetails';
import { AddProvider } from '../screens/provider/AddProvider';
import { CaqhImport } from '../imports/caqh/CaqhImport';
import { FORM_CHOICES, FormsHub } from '../screens/forms/FormsHub';
import { ImportReviewModal } from '../imports/caqh/ImportReviewModal';
import { LocationEditor } from '../screens/facility/LocationEditor';
import { ProviderPanel } from '../screens/provider/ProviderPanel';
import { RosterSidebar } from '../screens/provider/RosterSidebar';
import { usePlaces, type Place } from './places';
import { TABS, TopBar } from './TopBar';
import { TodayView, useTodayTasks, type OpenTarget } from '../screens/today/TodayView';
import { LOGINS_PROVIDER, LOGINS_SEARCH, LoginsView } from '../screens/logins/LoginsView';
import { PAYERS_TAB, PayersView } from '../screens/payers/PayersView';
import { HelpDialog } from './HelpDialog';
import { TermsDialog, TermsNotice } from './Terms';
import { UnsupportedNotice } from './Unsupported';
import { EncryptionNotice } from './EncryptionNotice';
import { HqShareNotice } from '../team/ShareWithHq';
import { SendStatus } from '../team/SendStatus';
import { preset } from '../ui/remember';

const EnrollImport = lazy(() => import('../imports/enrollments/EnrollImport').then((m) => ({ default: m.EnrollImport })));
const ProviderImport = lazy(() => import('../imports/providers/ProviderImport').then((m) => ({ default: m.ProviderImport })));
const LocationImport = lazy(() => import('../imports/facilities/LocationImport').then((m) => ({ default: m.LocationImport })));
const PayerImport = lazy(() => import('../imports/payers/PayerImport').then((m) => ({ default: m.PayerImport })));

type Dialog = null | 'settings' | 'help' | 'terms' | 'backup' | 'auto-backup' | 'restore' | 'location' | 'duplicates' | 'enrollments' | 'payers' | 'caqh' | 'provider' | 'providers' | 'locations' | 'send-status';

export function Workspace() {
  const providers = useLiveQuery(() => db.providers.toArray(), []) ?? [];
  const locations = useLiveQuery(() => db.locations.toArray(), []) ?? [];
  const assignments = useLiveQuery(() => db.assignments.toArray(), []) ?? [];
  const readiness = useLiveQuery(loadReadinessIndex, []);
  const openDups = readiness ? readiness.duplicates.filter((d) => d.kind === 'exact' || !readiness.ignored.has(d.key)) : [];
  const [dialog, setDialog] = useState<Dialog>(null);
  const [plan, setPlan] = useState<ImportPlanItem[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState<Location | null>(null);
  const [tabClicks, setTabClicks] = useState(0);
  const tasks = useTodayTasks();
  const [focus, setFocus] = useState<{ payerId: string; n: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const { place, go, correct, backTo, forwardTo } = usePlaces(root, () => setFocus(null));
  const { view, locationId, providerId } = place;
  // Once opened, Forms & Exports stays in the background, so a half-filled form is still there after a visit elsewhere.
  const [formsOpened, setFormsOpened] = useState(false);
  if (view === 'forms' && !formsOpened) setFormsOpened(true);

  useEffect(() => {
    if (!locations[0] || locations.some((l) => l.location_id === locationId)) return;
    let alive = true;
    // The list can be a moment behind a record that was just added.
    void db.locations.get(locationId).then((l) => { if (alive && !l) correct({ locationId: (locations.find((x) => !isTerminated(x)) ?? locations[0]).location_id }); });
    return () => { alive = false; };
  }, [locations, locationId, correct]);
  useEffect(() => {
    if (!providers[0] || providers.some((p) => p.provider_id === providerId)) return;
    let alive = true;
    void db.providers.get(providerId).then((p) => { if (alive && !p) correct({ providerId: providers[0].provider_id }); });
    return () => { alive = false; };
  }, [providers, providerId, correct]);

  const provider = providers.find((p) => p.provider_id === providerId);
  const location = locations.find((l) => l.location_id === locationId);
  const locationLabel = (l: Location | undefined) => (l ? l.service_location_name || l.group_name : '');
  const describe = (to: Place): string => {
    const p = providers.find((x) => x.provider_id === to.providerId);
    const detail = to.view === 'workspace' ? (p ? providerName(p) : '')
      : to.view === 'facility' ? locationLabel(locations.find((l) => l.location_id === to.locationId))
      : to.view === 'forms' ? FORM_CHOICES.find((c) => c.id === to.form)!.label : '';
    return [TABS.find((t) => t.view === to.view)?.label ?? 'Audit Log', detail].filter(Boolean).join(': ');
  };
  /** The open location if the provider works there, else one where they do, so their enrollments show. */
  const worksAt = (id: string): string => {
    const own = assignments.filter((a) => a.provider_id === id);
    if (!own.length || own.some((a) => a.location_id === locationId)) return locationId;
    return (own.find((a) => a.is_primary_location) ?? own[0]).location_id;
  };
  /** Closes whatever is open, then goes on. Unsaved edits ask first. */
  const leave = (then: () => void) => {
    if (!confirmDiscard()) return;
    setDialog(null);
    setEditing(null);
    setPlan(null);
    then();
  };
  const importFiles = (files: File[]) => {
    if (files.length) leave(() => void planImport(files).then(setPlan));
  };
  const editLocation = (l: Location | undefined) => leave(() => { setEditing(l ?? null); setDialog('location'); });
  /** From Today: goes to the record that needs work, with the payer's details open. */
  const openTarget = (t: OpenTarget) => leave(() => {
    setFocus((f) => (t.payerId ? { payerId: t.payerId, n: (f?.n ?? 0) + 1 } : null));
    go({ ...(t.locationId ? { locationId: t.locationId } : {}), ...(t.providerId ? { providerId: t.providerId } : {}), view: t.providerId ? 'workspace' : 'facility' }, { top: true });
  });
  const addProvider = () => leave(() => setDialog('provider'));
  const importProviders = () => leave(() => setDialog('providers'));
  const importLocations = () => leave(() => setDialog('locations'));

  return (
    <div
      ref={root}
      data-testid="workspace"
      className={dragging ? 'workspace dragging' : 'workspace'}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); importFiles([...e.dataTransfer.files]); }}
    >
      <TopBar
        locations={locations} locationId={locationId} onLocation={(id) => leave(() => go({ locationId: id }))}
        backTo={backTo && (backTo === true ? 'Back' : `Back to ${describe(backTo)}`)} forwardTo={forwardTo && `Forward to ${describe(forwardTo)}`}
        onImportPdfs={() => leave(() => setDialog('caqh'))} onImportProviders={importProviders} onImportLocations={importLocations} onImportEnrollments={() => leave(() => setDialog('enrollments'))} onImportPayers={() => leave(() => setDialog('payers'))}
        view={view}
        todayCount={tasks?.filter((t) => t.when === 'now').length}
        onView={(v) => leave(() => { setFocus(null); go({ view: v }); setTabClicks((n) => n + 1); })}
        onAutoBackup={() => leave(() => setDialog('auto-backup'))}
        onBackup={() => leave(() => setDialog('backup'))} onRestore={() => leave(() => setDialog('restore'))} onSendStatus={() => leave(() => setDialog('send-status'))}
        onSettings={() => leave(() => setDialog('settings'))} onLock={() => leave(lock)}
        onEditLocation={() => editLocation(locations.find((l) => l.location_id === locationId))}
        onAddLocation={() => editLocation(blankLocation(newId()))}
      />
      <div className="notices">
        <UnsupportedNotice onBackup={() => setDialog('backup')} />
        <EncryptionNotice />
        <TermsNotice onRead={() => leave(() => setDialog('terms'))} />
        <HqShareNotice />
        <BackupBanner onExport={() => setDialog('backup')} />
        <Tips />
      </div>
      {(formsOpened || view === 'forms') && (
        <main className="view" hidden={view !== 'forms'}>
          <FormsHub active={view === 'forms'} choice={place.form} onChoice={(form) => go({ form })} onFix={() => go({ view: 'workspace' })} closeSignal={tabClicks} />
        </main>
      )}
      {view === 'forms' ? null : view !== 'workspace' ? (
        <main className="view">
          {view === 'today' ? <TodayView tasks={tasks} onOpen={openTarget} onPayers={(tab) => leave(() => { preset(PAYERS_TAB, tab); go({ view: 'payers' }, { top: true }); })} />
            : view === 'expirations' ? <ExpirationsDashboard />
            : view === 'logins' ? <LoginsView onOpenProvider={(id) => go({ view: 'workspace', providerId: id, locationId: worksAt(id) }, { top: true })} onAddProvider={addProvider} />
            : view === 'payers' ? <PayersView onOpen={openTarget} />
            : view === 'audit' ? <AuditLogView />
            : <FacilityDetails location={locations.find((l) => l.location_id === locationId)} onAdd={() => editLocation(blankLocation(newId()))} onImport={importLocations} />}
        </main>
      ) : (
      <div className="panes">
        <RosterSidebar providers={providers} locations={locations} assignments={assignments} selectedId={providerId} locationId={locationId} onSelect={(id, at) => leave(() => { setFocus(null); go({ providerId: id, ...(at ? { locationId: at } : {}) }); })} onAdd={addProvider}
          duplicateCount={openDups.length} onResolveDuplicates={() => setDialog('duplicates')} />
        <main className="center">
          <SetupCard onAddLocation={() => editLocation(blankLocation(newId()))} onImportLocations={importLocations} onSample={() => void loadSampleData()} onImportPdfs={() => leave(() => setDialog('caqh'))}
            onAddProvider={addProvider} onImportProviders={importProviders} onImportEnrollments={() => leave(() => setDialog('enrollments'))} onImportPayers={() => leave(() => setDialog('payers'))} />
          {provider ? <ProviderPanel provider={provider} locations={locations} readiness={readiness?.byProvider.get(provider.provider_id)}
            onLogins={() => leave(() => { preset(LOGINS_PROVIDER, provider.provider_id); preset(LOGINS_SEARCH, ''); go({ view: 'logins' }, { top: true }); })} /> : <p className="empty">Select or add a provider.</p>}
        </main>
        <aside className="right" aria-label="Payer enrollment matrix">
          {provider && location ? <EnrollmentMatrix key={`${provider.provider_id}|${locationId}`} state={location.service_state} focus={focus} who={providerName(provider)} where={location.service_location_name || location.group_name}
            providerId={provider.provider_id} locationId={locationId}
            readinessFor={(payer) => readiness?.byEnrollment.get(enrollmentKey(provider.provider_id, locationId, payer.payer_id))} />
            : <p className="empty">{provider ? 'Add a Facility/Group to enroll this provider with payers.' : "A provider's payer enrollments show here."}</p>}
        </aside>
      </div>
      )}
      {dialog === 'location' && editing && <LocationEditor key={editing.location_id} location={editing} onClose={() => { setDialog(null); setEditing(null); }} />}
      {dialog === 'duplicates' && readiness && (
        <DuplicatesDialog pairs={readiness.duplicates} ignored={readiness.ignored} onClose={() => setDialog(null)} />
      )}
      {dialog === 'caqh' && (
        <CaqhImport onNoCaqh={addProvider} onClose={() => setDialog(null)} onFiles={async (files) => { const next = await planImport(files); setDialog(null); setPlan(next); }} />
      )}
      {dialog === 'provider' && (
        <AddProvider locations={locations} locationId={locationId} onClose={() => setDialog(null)} onImport={() => setDialog('providers')}
          onAdded={(id) => go({ view: 'workspace', providerId: id }, { top: true })} />
      )}
      {dialog === 'providers' && (
        <Suspense fallback={null}>
          <ProviderImport onClose={() => setDialog(null)} onAudit={() => { setDialog(null); go({ view: 'audit' }); }} onAddOne={() => setDialog('provider')}
            onOpen={(id) => go({ view: 'workspace', providerId: id }, { top: true })} />
        </Suspense>
      )}
      {dialog === 'locations' && (
        <Suspense fallback={null}>
          <LocationImport onClose={() => setDialog(null)} onAudit={() => { setDialog(null); go({ view: 'audit' }); }} onAddOne={() => editLocation(blankLocation(newId()))}
            onOpen={(id) => go({ view: 'facility', locationId: id }, { top: true })} />
        </Suspense>
      )}
      {dialog === 'enrollments' && (
        <Suspense fallback={null}>
          <EnrollImport onClose={() => setDialog(null)} onAudit={() => { setDialog(null); go({ view: 'audit' }); }} />
        </Suspense>
      )}
      {dialog === 'payers' && (
        <Suspense fallback={null}>
          <PayerImport onClose={() => setDialog(null)} onAudit={() => { setDialog(null); go({ view: 'audit' }); }} />
        </Suspense>
      )}
      {dialog === 'help' && <HelpDialog onClose={() => setDialog(null)} />}
      {dialog === 'terms' && <TermsDialog ask onClose={() => setDialog(null)} />}
      {dialog === 'settings' && <Settings onClose={() => setDialog(null)} onHelp={() => setDialog('help')} onTerms={() => setDialog('terms')} onSample={() => { setDialog(null); void loadSampleData(); }} />}
      {dialog === 'send-status' && <SendStatus onClose={() => setDialog(null)} />}
      {dialog === 'auto-backup' && <AutoBackupDialog onClose={() => setDialog(null)} />}
      {(dialog === 'backup' || dialog === 'restore') && (
        <BackupDialog mode={dialog === 'backup' ? 'export' : 'restore'} onClose={() => setDialog(null)} />
      )}
      {plan && (
        <ImportReviewModal
          key={plan[0]?.id}
          plan={plan}
          onCancel={() => setPlan(null)}
          onApply={async (accepted) => { await applyImport(plan, accepted);
            setPlan(null);
            // Show what came in.
            const first = plan.find((p) => p.kind !== 'error')?.providerId;
            if (first) go({ view: 'workspace', providerId: first });
          }}
        />
      )}
    </div>
  );
}
