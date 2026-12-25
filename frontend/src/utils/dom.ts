export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function isInteractiveEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (isEditableEventTarget(target)) return true;
  return (
    target.closest(
      'button, a[href], summary, [role="button"], [role="tab"], [role="link"], [role="slider"], [role="menuitem"], [role="textbox"]',
    ) !== null
  );
}

export function isScrollableContainerTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.closest(
      '[role="tabpanel"], pre[tabindex="0"], [role="region"][tabindex="0"]',
    ) !== null
  );
}

export function isArrowNavTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.closest('[data-arrow-nav="true"]') !== null;
}
