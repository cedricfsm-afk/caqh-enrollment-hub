export function UpdateToast({ needRefresh, onReload }: { needRefresh: boolean; onReload: () => void }) {
  if (!needRefresh) return null;
  return (
    <div className="toast" role="status">
      <span>New version available — Reload to update</span>
      <button type="button" onClick={onReload}>Reload</button>
    </div>
  );
}
