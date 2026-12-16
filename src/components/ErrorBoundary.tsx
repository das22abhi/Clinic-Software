import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isPermissionError: boolean;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isPermissionError: false,
      isQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'An unexpected error occurred.';
    let display = raw;
    let isPermissionError = false;
    let isQuotaError = false;

    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        display = `${parsed.error}${parsed.path ? ` (${parsed.operationType} on ${parsed.path})` : ''}`;
      }
    } catch {
      // Plain error message
    }

    if (/permission|insufficient/i.test(display)) {
      isPermissionError = true;
    }
    if (/quota exceeded/i.test(display)) {
      isQuotaError = true;
    }

    return {
      hasError: true,
      errorMessage: display,
      isPermissionError,
      isQuotaError,
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-3 text-red-700 mb-4">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="text-lg font-semibold text-slate-900">
              {this.state.isPermissionError
                ? 'Access Restricted by Role Permissions'
                : this.state.isQuotaError
                  ? 'Database Quota Limit Reached'
                  : 'Application Error'}
            </h1>
          </div>
          <p className="text-sm text-slate-600 leading-relaxed mb-4">
            {this.state.isPermissionError
              ? 'Your current role does not have permission to perform this database operation. Please contact your Clinic Administrator if you require expanded access.'
              : this.state.isQuotaError
                ? 'The free daily Firestore quota has been reached. Quota resets at midnight Pacific Time.'
                : 'A data operation failed unexpectedly. Reloading usually restores your session.'}
          </p>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 mb-6 font-mono text-xs text-slate-700 break-words">
            {this.state.errorMessage}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
            Reload Workspace
          </button>
        </div>
      </div>
    );
  }
}
