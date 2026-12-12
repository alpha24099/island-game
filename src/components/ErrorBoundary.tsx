import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected game error.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Tidebreak ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-[#0b1920] text-[#f5efe6] p-6">
          <div className="max-w-md w-full bg-[#141d22] border border-[#fb7185]/40 rounded-xl p-6 text-center shadow-2xl">
            <AlertTriangle className="w-10 h-10 text-[#fb7185] mx-auto mb-3" />
            <h2 className="font-display text-xl font-extrabold text-[#fff6e5] mb-2">
              Connection Interrupted
            </h2>
            <p className="text-xs text-[#c7baa5] mb-5 break-words">
              {this.state.message.slice(0, 180)}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#f5b841] hover:bg-[#fbca5c] text-[#17120b] font-display font-bold text-sm cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reload Island</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
