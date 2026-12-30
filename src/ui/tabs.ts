export interface TabController {
  selectTab: (tabId: string, focusTabButton?: boolean) => void;
  getActiveTabId: () => string;
}

/**
 * Wires WAI-ARIA compliant tablist semantics and keyboard navigation:
 * ArrowLeft / ArrowRight / Home / End move selection and focus cleanly.
 */
export function initTabs(
  tablist: HTMLElement,
  buttons: readonly HTMLButtonElement[],
  panels: ReadonlyMap<string, HTMLElement>,
  initialTabId: string,
  onChange?: (tabId: string) => void,
): TabController {
  tablist.setAttribute('role', 'tablist');

  let activeId = initialTabId;

  function applySelection(nextId: string, moveFocus: boolean): void {
    if (!panels.has(nextId)) return;
    activeId = nextId;

    for (const btn of buttons) {
      const id = btn.dataset.tabId ?? '';
      const isSelected = id === activeId;
      btn.setAttribute('aria-selected', String(isSelected));
      btn.setAttribute('tabindex', isSelected ? '0' : '-1');
      if (isSelected && moveFocus) {
        btn.focus();
      }
    }

    for (const [id, panel] of panels.entries()) {
      const isVisible = id === activeId;
      panel.hidden = !isVisible;
    }

    onChange?.(activeId);
  }

  buttons.forEach((btn, index) => {
    const id = btn.dataset.tabId ?? '';
    const panel = panels.get(id);
    btn.setAttribute('role', 'tab');
    btn.type = 'button';
    if (panel) {
      btn.setAttribute('aria-controls', panel.id);
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', btn.id);
      panel.setAttribute('tabindex', '0');
    }

    btn.addEventListener('click', () => {
      applySelection(id, false);
    });

    btn.addEventListener('keydown', (event) => {
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIndex = (index + 1) % buttons.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (index - 1 + buttons.length) % buttons.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = buttons.length - 1;
      }

      if (nextIndex !== null) {
        event.preventDefault();
        const target = buttons[nextIndex];
        const targetId = target?.dataset.tabId;
        if (targetId) {
          applySelection(targetId, true);
        }
      }
    });
  });

  applySelection(initialTabId, false);

  return {
    selectTab: (tabId: string, focusTabButton = false) => applySelection(tabId, focusTabButton),
    getActiveTabId: () => activeId,
  };
}
