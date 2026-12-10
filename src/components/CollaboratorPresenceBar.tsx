import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, User, Users } from 'lucide-react';
import {
  COLLABORATOR_COLORS,
  type CollaboratorIdentity,
  type CollaboratorPresence,
} from '../lib/collabClient';
import type { WikiPage } from '../types/wiki';

interface CollaboratorPresenceBarProps {
  currentUser: CollaboratorIdentity;
  onlineUsers: CollaboratorPresence[];
  activePageId: string | null;
  pages: WikiPage[];
  onUpdateIdentity: (next: { name: string; color: string }) => void;
  onNavigatePage: (pageId: string) => void;
}

function getInitials(name: string): string {
  const parts = (name || 'A').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return (parts[0]?.slice(0, 2) || 'AU').toUpperCase();
}

export function CollaboratorPresenceBar({
  currentUser,
  onlineUsers,
  activePageId,
  pages,
  onUpdateIdentity,
  onNavigatePage,
}: CollaboratorPresenceBarProps) {
  const [open, setOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(currentUser.name);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNameDraft(currentUser.name);
  }, [currentUser.name]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const pageMap = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);

  const otherUsers = useMemo(
    () => onlineUsers.filter((u) => u.id !== currentUser.id),
    [onlineUsers, currentUser.id]
  );

  const samePageOthers = useMemo(
    () => otherUsers.filter((u) => activePageId && u.activePageId === activePageId),
    [otherUsers, activePageId]
  );

  const elsewhereOthers = useMemo(
    () => otherUsers.filter((u) => !activePageId || u.activePageId !== activePageId),
    [otherUsers, activePageId]
  );

  const visibleAvatars = useMemo(() => {
    const ordered: CollaboratorIdentity[] = [...samePageOthers, currentUser];
    return ordered.slice(0, 4);
  }, [samePageOthers, currentUser]);

  const overflowCount = Math.max(0, samePageOthers.length + 1 - visibleAvatars.length);

  const commitName = (nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) {
      setNameDraft(currentUser.name);
      return;
    }
    if (trimmed !== currentUser.name) {
      onUpdateIdentity({ name: trimmed, color: currentUser.color });
    }
  };

  return (
    <div ref={popoverRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="cx-header-btn inline-flex items-center justify-center sm:justify-start gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[38px] min-w-[38px] sm:min-w-0"
        title={
          samePageOthers.length > 0
            ? `${samePageOthers.length + 1} authors on this page — click to edit your collaborator name & color`
            : `Collaborator identity (${currentUser.name}) — click to customize`
        }
        aria-label="Collaborators and your display profile"
      >
        <User
          className="w-4 h-4 sm:hidden shrink-0"
          style={{ color: currentUser.color }}
          aria-hidden="true"
        />
        <div className="hidden sm:flex items-center -space-x-1.5">
          {visibleAvatars.map((u) => (
            <span
              key={u.id}
              className="w-6 h-6 rounded-full text-[10px] font-bold text-white flex items-center justify-center ring-2 ring-[var(--cx-bg)] shadow-xs"
              style={{ backgroundColor: u.color }}
              title={u.id === currentUser.id ? `${u.name} (You)` : u.name}
            >
              {getInitials(u.name)}
            </span>
          ))}
          {overflowCount > 0 && (
            <span className="w-6 h-6 rounded-full text-[10px] font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center ring-2 ring-[var(--cx-bg)]">
              +{overflowCount}
            </span>
          )}
        </div>
        {samePageOthers.length > 0 && (
          <span className="hidden md:inline text-[11px] font-medium cx-muted pl-0.5 tabular-nums">
            {samePageOthers.length + 1} editing
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1.5 z-50 sm:w-72 rounded-xl border cx-border cx-canvas shadow-xl p-3.5 space-y-3.5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider cx-muted">
                Your Cursor Identity
              </span>
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-white"
                style={{ backgroundColor: currentUser.color }}
              >
                {currentUser.name}
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitName(nameDraft);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={nameDraft}
                maxLength={32}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={() => commitName(nameDraft)}
                placeholder="Your display name"
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:border-[var(--cx-accent)]"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg cx-accent-btn shrink-0"
              >
                Save
              </button>
            </form>

            <div className="grid grid-cols-10 gap-1 pt-0.5">
              {COLLABORATOR_COLORS.map((swatch) => {
                const selected =
                  swatch.value.toLowerCase() === currentUser.color.toLowerCase();
                return (
                  <button
                    key={swatch.value}
                    type="button"
                    onClick={() =>
                      onUpdateIdentity({
                        name: nameDraft.trim() || currentUser.name,
                        color: swatch.value,
                      })
                    }
                    title={swatch.label}
                    aria-label={`Set cursor color to ${swatch.label}`}
                    className="w-5 h-5 rounded-full flex items-center justify-center transition-transform hover:scale-110 ring-1 ring-black/15"
                    style={{ backgroundColor: swatch.value }}
                  >
                    {selected && <Check className="w-3 h-3 text-white" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2.5 border-t cx-border space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider cx-muted">
              <Users className="w-3.5 h-3.5" />
              <span>Active Collaborators ({otherUsers.length + 1})</span>
            </div>

            <div className="space-y-1 max-h-52 overflow-y-auto">
              {/* Current User */}
              <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg cx-surface">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-5 h-5 rounded-full text-[9px] font-bold text-white flex items-center justify-center shrink-0"
                    style={{ backgroundColor: currentUser.color }}
                  >
                    {getInitials(currentUser.name)}
                  </span>
                  <span className="text-xs font-medium cx-heading truncate">
                    {currentUser.name}
                  </span>
                </div>
                <span className="text-[10px] cx-muted shrink-0">You · this page</span>
              </div>

              {/* Others on the same page */}
              {samePageOthers.map((user) => (
                <div
                  key={user.id}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg cx-surface"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-5 h-5 rounded-full text-[9px] font-bold text-white flex items-center justify-center shrink-0"
                      style={{ backgroundColor: user.color }}
                    >
                      {getInitials(user.name)}
                    </span>
                    <span className="text-xs font-medium cx-heading truncate">{user.name}</span>
                  </div>
                  <span className="text-[10px] font-medium text-[var(--cx-accent)] shrink-0">
                    Editing here
                  </span>
                </div>
              ))}

              {/* Others on different pages */}
              {elsewhereOthers.map((user) => {
                const targetPage = user.activePageId ? pageMap.get(user.activePageId) : null;
                return (
                  <button
                    key={user.id}
                    type="button"
                    disabled={!targetPage}
                    onClick={() => {
                      if (targetPage) {
                        onNavigatePage(targetPage.id);
                        setOpen(false);
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-70 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-5 h-5 rounded-full text-[9px] font-bold text-white flex items-center justify-center shrink-0"
                        style={{ backgroundColor: user.color }}
                      >
                        {getInitials(user.name)}
                      </span>
                      <span className="text-xs font-medium cx-heading truncate">{user.name}</span>
                    </div>
                    <span className="text-[10px] cx-muted truncate max-w-[110px]">
                      {targetPage ? `${targetPage.icon} ${targetPage.title}` : 'Browsing'}
                    </span>
                  </button>
                );
              })}

              {otherUsers.length === 0 && (
                <p className="text-[11px] cx-muted px-2 py-1 leading-relaxed">
                  Only you are connected right now. Anyone else opening this wiki on your network
                  will appear here with live colored cursors.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
