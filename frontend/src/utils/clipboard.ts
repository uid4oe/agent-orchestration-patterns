export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to off-screen textarea copy in non-HTTPS or restricted contexts
    }
  }

  if (typeof document === "undefined" || !document.body) {
    return false;
  }

  const previousFocus =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const selection = document.getSelection();
  const savedRanges: Range[] = [];
  if (selection) {
    for (let i = 0; i < selection.rangeCount; i += 1) {
      try {
        savedRanges.push(selection.getRangeAt(i).cloneRange());
      } catch {
        // Ignore unreadable selection ranges
      }
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.tabIndex = -1;
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";

  document.body.appendChild(textarea);

  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return (
      typeof document.execCommand === "function" &&
      Boolean(document.execCommand("copy"))
    );
  } catch {
    return false;
  } finally {
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    if (selection) {
      try {
        selection.removeAllRanges();
        for (const range of savedRanges) {
          try {
            selection.addRange(range);
          } catch {
            // Ignore ranges whose anchor nodes are no longer attached
          }
        }
      } catch {
        // Ignore selection restoration errors so focus still returns cleanly
      }
    }
    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
  }
}
