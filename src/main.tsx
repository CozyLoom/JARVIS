import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-dvh bg-[#050B1A] text-[#EAF4FF] flex items-center justify-center p-6">
          <div className="glass-panel max-w-md w-full rounded-3xl p-6 text-center space-y-3">
            <h1 className="font-display text-lg font-bold text-[#4FC3FF]">JARVIS</h1>
            <p className="text-sm text-[#EAF4FF]/80">
              Something went wrong loading the app: {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-2 rounded-2xl bg-[#2F80FF] px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
