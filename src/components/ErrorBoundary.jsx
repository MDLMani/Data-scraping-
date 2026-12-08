import { Component } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import SpatialGlassCard from './SpatialGlassCard.jsx';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <SpatialGlassCard
          className="border-[#FFB800]/40 p-6"
          accentColor="rgba(255, 184, 0, 0.16)"
          interactive={false}
        >
          <div className="flex items-start gap-3">
            <div className="rounded-xl border border-[#FFB800]/35 bg-[#FFB800]/12 p-2.5 text-[#FFB800]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <div className="font-mono text-xs font-semibold tracking-widest text-[#FFB800] uppercase">
                UI RENDER RECOVERY
              </div>
              <p className="mt-1 text-sm text-slate-200">
                {this.state.error?.message ||
                  'A rendering error occurred while displaying this report.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  this.setState({ error: null });
                  this.props.onReset?.();
                }}
                className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-3.5 py-1.5 font-mono text-[10px] tracking-wider text-[#00F0FF] uppercase active:scale-95"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset View
              </button>
            </div>
          </div>
        </SpatialGlassCard>
      );
    }

    return this.props.children;
  }
}
