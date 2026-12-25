import {
  Component,
  createContext,
  createElement,
  lazy,
  useContext,
  type ComponentProps,
  type ComponentType,
  type ErrorInfo,
  type LazyExoticComponent,
  type ReactNode,
} from "react";

const RetryGenerationContext = createContext(0);
let nextRetryToken = 1;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function retryableLazy<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
): ComponentType<ComponentProps<T>> {
  let currentLazy: LazyExoticComponent<T> | null = null;
  let status: "idle" | "pending" | "resolved" | "failed" = "idle";
  const failedGenerations = new Set<number>();

  const createLazy = (generation: number): LazyExoticComponent<T> => {
    status = "pending";
    failedGenerations.add(generation);
    return lazy(() =>
      loader()
        .catch(() => loader())
        .then(
          (mod) => {
            status = "resolved";
            failedGenerations.clear();
            return mod;
          },
          (retryError: unknown) => {
            status = "failed";
            throw retryError;
          },
        ),
    );
  };

  function RetryableLazyComponent(props: ComponentProps<T>) {
    const retryGeneration = useContext(RetryGenerationContext);

    if (
      currentLazy === null ||
      (status === "failed" && !failedGenerations.has(retryGeneration))
    ) {
      currentLazy = createLazy(retryGeneration);
    } else if (status === "pending") {
      failedGenerations.add(retryGeneration);
    }

    return createElement(currentLazy, props);
  }

  return RetryableLazyComponent;
}

interface ErrorBoundaryProps {
  children: ReactNode;
  name?: string;
  compact?: boolean;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  retryGeneration: number;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = {
    error: null,
    retryGeneration: nextRetryToken++,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error captured in state for user recovery UI
  }

  private handleRetry = (): void => {
    this.setState({
      error: null,
      retryGeneration: nextRetryToken++,
    });
  };

  private handleReload = (): void => {
    if (typeof window !== "undefined") {
      window.location.reload();
    }
  };

  override render(): ReactNode {
    const { error, retryGeneration } = this.state;
    if (!error) {
      return (
        <RetryGenerationContext.Provider value={retryGeneration}>
          {this.props.children}
        </RetryGenerationContext.Provider>
      );
    }

    if (this.props.fallback !== undefined) {
      return this.props.fallback;
    }

    const label = this.props.name ?? "This section";

    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50/90 px-3 py-2 text-xs text-red-900"
        >
          <span>{label} could not be rendered.</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={this.handleRetry}
              className="shrink-0 min-h-[44px] lg:min-h-0 rounded-lg bg-red-700 hover:bg-red-800 motion-safe:active:scale-[0.98] px-2.5 py-1 text-[11px] font-medium text-white transition-[background-color,scale] duration-150"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="shrink-0 min-h-[44px] lg:min-h-0 rounded-lg border border-red-300 bg-white hover:bg-red-50 motion-safe:active:scale-[0.98] px-2.5 py-1 text-[11px] font-medium text-red-900 transition-[background-color,scale] duration-150"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="h-full flex items-center justify-center p-6">
        <div
          role="alert"
          className="w-full max-w-md rounded-2xl border border-red-200 bg-red-50/90 p-5 text-center text-red-900 shadow-xs space-y-3"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-red-900">
              {label} encountered an error
            </h2>
            <p className="text-xs text-red-800 break-words">
              {error.message || "An unexpected rendering error occurred."}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="min-h-[44px] lg:min-h-0 rounded-lg bg-red-700 hover:bg-red-800 motion-safe:active:scale-[0.98] px-3 py-1.5 text-xs font-medium text-white transition-[background-color,scale] duration-150"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="min-h-[44px] lg:min-h-0 rounded-lg border border-red-300 bg-white hover:bg-red-50 motion-safe:active:scale-[0.98] px-3 py-1.5 text-xs font-medium text-red-900 transition-[background-color,scale] duration-150"
            >
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
