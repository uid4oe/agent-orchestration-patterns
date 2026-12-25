import { useEffect, useRef, type RefObject } from "react";
import {
  isArrowNavTarget,
  isEditableEventTarget,
  isInteractiveEventTarget,
  isScrollableContainerTarget,
} from "../utils/dom.ts";
import type { InspectorTab, PrimaryView } from "../utils/url-state.ts";
import type { MobileExplorePane } from "./useAppUrlState.ts";

export interface UseExploreShortcutsOptions {
  enabled?: boolean;
  activeView: PrimaryView;
  mobileExplorePane: MobileExplorePane;
  demoMode: boolean;
  selectedPattern: string | null;
  isStreaming: boolean;
  isPlaybackActive: boolean;
  canReplay: boolean;
  currentStep: number;
  totalSteps: number;
  hasTrace: boolean;
  isInspectorOpen: boolean;
  inspectorTab: InspectorTab;
  inspectorContainerRef: RefObject<HTMLDivElement | null>;
  onTogglePause: () => void;
  onReplay: () => void;
  onPlayDefaultDemo: () => void;
  onScrubToStep: (step: number) => void;
  onSelectInspectorTab: (tab: InspectorTab) => void;
}

export function useExploreShortcuts(options: UseExploreShortcutsOptions): void {
  const latestRef = useRef(options);

  useEffect(() => {
    latestRef.current = options;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;

    const onKeyDown = (e: KeyboardEvent) => {
      const current = latestRef.current;

      if (current.enabled === false) return;
      if (e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (isEditableEventTarget(e.target)) return;
      if (current.activeView !== "explore") return;
      if (window.innerWidth < 1024 && current.mobileExplorePane === "learn") {
        return;
      }

      if (e.code === "Space" || e.key === " ") {
        if (
          isInteractiveEventTarget(e.target) ||
          isScrollableContainerTarget(e.target)
        ) {
          return;
        }
        if (
          current.isPlaybackActive ||
          (current.canReplay && current.currentStep < current.totalSteps)
        ) {
          e.preventDefault();
          current.onTogglePause();
        } else if (current.canReplay) {
          e.preventDefault();
          current.onReplay();
        } else if (
          current.demoMode &&
          current.selectedPattern &&
          !current.isStreaming
        ) {
          e.preventDefault();
          current.onPlayDefaultDemo();
        }
        return;
      }

      if (
        current.totalSteps > 0 &&
        (!current.isStreaming || current.isPlaybackActive)
      ) {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          if (
            isInteractiveEventTarget(e.target) ||
            isScrollableContainerTarget(e.target) ||
            isArrowNavTarget(e.target)
          ) {
            return;
          }
          e.preventDefault();
          const delta = e.key === "ArrowLeft" ? -1 : 1;
          current.onScrubToStep(
            Math.max(
              0,
              Math.min(
                current.totalSteps,
                Math.min(current.currentStep, current.totalSteps) + delta,
              ),
            ),
          );
          return;
        }
      }

      if (current.isInspectorOpen && current.hasTrace) {
        if (e.key === "1" || e.key === "2" || e.key === "3") {
          if (isInteractiveEventTarget(e.target)) return;
          if (isScrollableContainerTarget(e.target)) {
            const closestScrollable =
              e.target instanceof HTMLElement
                ? e.target.closest(
                    '[role="tabpanel"], pre[tabindex="0"], [role="region"][tabindex="0"]',
                  )
                : null;
            const isTabPanelScrollRegion =
              closestScrollable?.getAttribute("role") === "region" &&
              closestScrollable.closest('[role="tabpanel"]') !== null;
            if (
              closestScrollable?.getAttribute("role") !== "tabpanel" &&
              !isTabPanelScrollRegion
            ) {
              return;
            }
          }
          const nextTab: InspectorTab =
            e.key === "1"
              ? "flow"
              : e.key === "2"
                ? "waterfall"
                : "events";
          const wasInTabPanel =
            (e.target instanceof HTMLElement &&
              e.target.closest('[role="tabpanel"]') !== null) ||
            (typeof document !== "undefined" &&
              document.activeElement instanceof HTMLElement &&
              document.activeElement.closest('[role="tabpanel"]') !== null);
          current.onSelectInspectorTab(nextTab);
          if (wasInTabPanel && nextTab !== current.inspectorTab) {
            requestAnimationFrame(() => {
              const selectedTabEl =
                latestRef.current.inspectorContainerRef.current?.querySelector<HTMLElement>(
                  '[role="tab"][aria-selected="true"]',
                );
              selectedTabEl?.focus();
            });
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);
}
