import { AppShell } from "./AppShell";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ToastProvider } from "./providers/ToastProvider";
import { LedgerProvider } from "./providers/LedgerProvider";

export function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <LedgerProvider>
          <AppShell />
        </LedgerProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

export default App;
