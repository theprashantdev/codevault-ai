let total = 0;

export function renderUserNote(note, container, evaluateSafe) {
  if (note.id === undefined) {
    return;
  }
  const computed = evaluateSafe(note.formula);
  container.textContent = String(computed);
  total += 1;
  return total;
}

export function legacyHook() {
  // Added advisory example so comparison highlights added findings too.
  console.log("legacy hook invoked");
}
