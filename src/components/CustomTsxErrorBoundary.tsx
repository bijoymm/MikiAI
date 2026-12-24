import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AbsoluteFill } from 'remotion';

interface CustomTsxErrorBoundaryProps {
  children: ReactNode;
  resetKey: string | number;
  onError?: (message: string) => void;
}

interface CustomTsxErrorBoundaryState {
  errorMessage: string | null;
}

/**
 * Isolates runtime errors inside user-authored Remotion TSX compositions so
 * Video Studio never crashes when experimenting with custom code.
 */
export class CustomTsxErrorBoundary extends Component<
  CustomTsxErrorBoundaryProps,
  CustomTsxErrorBoundaryState
> {
  state: CustomTsxErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: Error): CustomTsxErrorBoundaryState {
    return { errorMessage: error?.message || 'Runtime error in custom TSX.' };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    this.props.onError?.(error?.message || 'Runtime error in custom TSX.');
  }

  componentDidUpdate(prevProps: CustomTsxErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.errorMessage) {
      this.setState({ errorMessage: null });
    }
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <AbsoluteFill
          style={{
            background: '#080e1a',
            color: '#fda4af',
            fontFamily: 'ui-monospace, SFMono-Regular, monospace',
            padding: 36,
            justifyContent: 'center',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, color: '#fb7185' }}>
            Custom TSX Runtime Error
          </div>
          <div style={{ fontSize: 15, color: '#fecdd3', lineHeight: 1.5, wordBreak: 'break-word' }}>
            {this.state.errorMessage}
          </div>
        </AbsoluteFill>
      );
    }
    return this.props.children;
  }
}
