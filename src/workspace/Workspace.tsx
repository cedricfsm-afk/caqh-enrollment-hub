import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Settings } from '../app/Settings';
import { Tips } from '../app/Tips';
import { lock } from '../crypto/keyring';
import { RosterExportDialog } from '../export/RosterExportDialog';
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
import { BackupBanner } from './BackupBanner';
import { BackupDialog } from './BackupDialog';
import { EnrollmentMatrix } from './EnrollmentMatrix';
import { FacilityDetails } from './FacilityDetails';
import { ImportReviewModal } from './ImportReviewModal';
import { LocationEditor } from './LocationEditor';
import { ProviderPanel } from './ProviderPanel';
import { RosterSidebar } from './RosterSidebar';
import { TopBar } from './TopBar';

// PDF and Excel form tools pull in pdf-lib and JSZip: load them only when opened.
const PdfFormFiller = lazy(() => import('../pdfform/PdfFormFiller').then((m) => ({ default: m.PdfFormFiller })));
const SheetFormFiller = lazy(() => import('../sheetform/SheetFormFiller').then((m) => ({ default: m.SheetFormFiller })));

type Dialog = null | 'settings' | 'backup' | 'restore' | 'location' | 'roster' | 'duplicates';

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
  const [view, setView] = useState<'workspace' | 'expirations' | 'pdf' | 'sheet' | 'audit' | 'facility'>('workspace');

  useEffect(() => {
    if (!locations.some((l) => l.location_id === locationId) && locations[0]) setLocationId(locations[0].location_id);
  }, [locations, locationId]);
  useEffect(() => {
    if (!providers.some((p) => p.provider_id === providerId) && providers[0]) setProviderId(providers[0].provider_id);
  }, [providers, providerId]);

  const provider = providers.find((p) => p.provider_id === providerId);
  const importFiles = async (files: File[]) => {
    if (files.length) setPlan(await planImport(files));
  };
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
      onDrop={(e) => { e.preventDefault(); setDragging(false); void importFiles([...e.dataTransfer.files]); }}
    >
      <TopBar
        locations={locations} locationId={locationId} onLocation={setLocationId}
        onImport={(f) => void importFiles(f)} onSample={() => void loadSampleData()}
        onRosterExport={() => setDialog('roster')}
        onExpirations={() => setView('expirations')}
        onPdfForms={() => setView('pdf')}
        onSheetForms={() => setView('sheet')}
        onAuditLog={() => setView('audit')}
        onBackup={() => setDialog('backup')} onRestore={() => setDialog('restore')}
        onSettings={() => setDialog('settings')} onLock={lock}
        onEditLocation={() => { setEditing(locations.find((l) => l.location_id === locationId) ?? null); setDialog('location'); }}
        onAddLocation={() => { const l = blankLocation(newId()); setEditing(l); setDialog('location'); }}
        onFacility={() => { setDialog(null); setView('facility'); }}
        away={view !== 'workspace' || dialog !== null || plan !== null}
        onBackToWorkspace={() => { setDialog(null); setEditing(null); setPlan(null); setView('workspace'); }}
      />
      <BackupBanner onExport={() => setDialog('backup')} />
      <Tips />
      {view !== 'workspace' ? (
        <main className="view">
          <Suspense fallback={<p className="empty" role="status">Loading…</p>}>
            {view === 'expirations' ? <ExpirationsDashboard />
              : view === 'pdf' ? <PdfFormFiller />
              : view === 'sheet' ? <SheetFormFiller />
              : view === 'audit' ? <AuditLogView />
              : <FacilityDetails location={locations.find((l) => l.location_id === locationId)}
                  onEdit={() => { setEditing(locations.find((l) => l.location_id === locationId) ?? null); setDialog('location'); }} />}
          </Suspense>
        </main>
      ) : (
      <div className="panes">
        <RosterSidebar providers={providers} locations={locations} assignments={assignments} selectedId={providerId} onSelect={setProviderId} onAdd={() => void addProvider()}
          readiness={readiness?.byProvider} duplicateCount={openDups.length} onResolveDuplicates={() => setDialog('duplicates')} />
        <main className="center">
          {provider ? <ProviderPanel provider={provider} locations={locations} /> : <p className="empty">Select or add a provider.</p>}
        </main>
        <aside className="right" aria-label="Payer enrollment matrix">
          {provider && locationId ? <EnrollmentMatrix providerId={provider.provider_id} locationId={locationId}
            readinessFor={(payer) => readiness?.byEnrollment.get(enrollmentKey(provider.provider_id, locationId, payer.payer_id))} /> : null}
        </aside>
      </div>
      )}
      {dialog === 'location' && editing && <LocationEditor location={editing} onClose={() => { setDialog(null); setEditing(null); }} />}
      {dialog === 'roster' && <RosterExportDialog onClose={() => setDialog(null)} />}
      {dialog === 'duplicates' && readiness && (
        <DuplicatesDialog pairs={readiness.duplicates} ignored={readiness.ignored} onClose={() => setDialog(null)} />
      )}
      {dialog === 'settings' && <Settings onClose={() => setDialog(null)} />}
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
