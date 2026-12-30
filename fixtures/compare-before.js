var total = 0;

export function renderUserNote(note, container) {
  debugger;
  if (note.id == undefined) {
    return;
  }
  const computed = eval(note.formula);
  container.innerHTML = computed;
  console.log("rendered", total);
}
