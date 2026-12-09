import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, MonitorCog, RefreshCw } from 'lucide-react';

interface ProjectLauncherProps {
  onRefreshStatus: () => Promise<void>;
}

export const ProjectLauncher: React.FC<ProjectLauncherProps> = ({
  onRefreshStatus,
}) => {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkStatus = useCallback(
    async (silent = false) => {
      if (!silent) {
        setChecking(true);
        setError(null);
      }
      try {
        await onRefreshStatus();
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Could not reach the Conspectium server.');
        }
      } finally {
        if (!silent) {
          setChecking(false);
        }
      }
    },
    [onRefreshStatus]
  );

  // Gently poll while waiting so opening a project in the Server Control Panel loads automatically
  useEffect(() => {
    const timer = window.setInterval(() => {
      void checkStatus(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [checkStatus]);

  return (
    <div className="min-h-screen w-full cx-canvas flex flex-col">
      <header className="h-14 px-6 border-b cx-border flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg cx-accent-btn flex items-center justify-center shadow-xs">
            <BookOpen className="w-4 h-4" />
          </div>
          <span className="font-display font-semibold tracking-tight text-base cx-heading">Conspectium</span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg cx-surface border cx-border rounded-2xl shadow-sm p-7 sm:p-9 space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl cx-accent-btn flex items-center justify-center shadow-xs">
              <MonitorCog className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight cx-heading">
                No Project Configured Yet
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                A Conspectium project needs to be opened in the{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  Server Control Panel
                </strong>{' '}
                before your wiki will appear here.
              </p>
            </div>
          </div>

          <div className="rounded-xl border cx-border cx-canvas p-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full cx-surface border cx-border text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <p>
                Open the <strong className="font-semibold">Conspectium Server Control Panel</strong>{' '}
                from your desktop or system tray.
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full cx-surface border cx-border text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <p>
                Choose <strong className="font-semibold">Start New Project</strong>,{' '}
                <strong className="font-semibold">Open Existing Project</strong>, or{' '}
                <strong className="font-semibold">Deploy Example Project</strong>.
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full cx-surface border cx-border text-[11px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <p>
                Once a project is active, this page will automatically load your wiki.
              </p>
            </div>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 text-center">
              {error}
            </div>
          )}

          <div className="flex justify-center">
            <button
              type="button"
              disabled={checking}
              onClick={() => void checkStatus(false)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold cx-accent-btn rounded-xl disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Checking…' : 'Check Again'}</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
