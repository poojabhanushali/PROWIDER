import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F7F8FA] text-[#17191F] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-lg border border-[#E7E9EF] bg-[#FFFFFF] p-6">
            <h1 className="font-display text-lg font-semibold mb-2">Something went wrong</h1>
            <p className="text-sm text-[#687386] mb-4 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="h-9 px-4 rounded-md bg-[#5558E8] hover:bg-[#4548CF] text-sm font-semibold text-[#FFFFFF]"
            >
              Try again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
