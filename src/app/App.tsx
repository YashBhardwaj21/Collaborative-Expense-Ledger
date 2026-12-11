import { AppShell } from "./AppShell";
import { LedgerProvider } from "./providers/LedgerProvider";

export function App() {
  return (
    <LedgerProvider>
      <AppShell />
    </LedgerProvider>
  );
}

export default App;
