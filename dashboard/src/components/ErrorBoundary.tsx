'use client';

import { Component, ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center p-8 text-center gap-3 bg-spear-bg-card border border-spear-border rounded-lg m-2">
          <AlertTriangle size={32} className="text-amber-500" />
          <h3 className="text-sm font-semibold text-spear-text">
            {this.props.fallbackTitle || 'Something went wrong'}
          </h3>
          <p className="text-xs text-spear-text-muted max-w-sm">
            {this.state.error?.message || 'An unexpected error occurred in this section.'}
          </p>
          <button
            onClick={this.handleReset}
            className="mt-2 flex items-center gap-2 px-3 py-1.5 text-xs bg-spear-bg-elevated hover:bg-spear-bg-dark border border-spear-border rounded-lg transition-colors text-spear-text"
          >
            <RefreshCw size={12} />
            Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
