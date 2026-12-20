import { Component, type ReactNode } from "react";
import { localLedgerApi } from "../../api/localLedgerApi";
import { serializeBackup } from "../../shared/ui/backupExport";
import { downloadText } from "../../shared/ui/download";

interface RecoveryState {
  hasError: boolean;
  isExporting: boolean;
  exportError: string | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, RecoveryState> {
  override state: RecoveryState = { hasError: false, isExporting: false, exportError: null };

  static getDerivedStateFromError(): Partial<RecoveryState> {
    return { hasError: true };
  }

  private async downloadBackup(): Promise<void> {
    this.setState({ isExporting: true, exportError: null });
    try {
      const backup = await localLedgerApi.exportBackup();
      downloadText(serializeBackup(backup), "untangle-emergency-backup.json", "application/json");
    } catch (error) {
      this.setState({
        exportError: error instanceof Error ? error.message : "Unable to export the local ledger.",
      });
    } finally {
      this.setState({ isExporting: false });
    }
  }

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="main-content">
        <section className="surface-card placeholder-card" aria-labelledby="recovery-heading">
          <h1 className="placeholder-title" id="recovery-heading">Unable to display Untangle</h1>
          <p className="placeholder-copy">Reload the app or download a copy of your local ledger.</p>
          <div className="backup-action-row">
            <button type="button" className="btn-secondary" onClick={() => window.location.reload()}>
              Reload App
            </button>
            <button type="button" className="btn-primary" disabled={this.state.isExporting}
              onClick={() => void this.downloadBackup()}>
              Download Emergency JSON Backup
            </button>
          </div>
          {this.state.exportError && <p role="alert">{this.state.exportError}</p>}
        </section>
      </main>
    );
  }
}
