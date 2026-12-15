export type History<T> = { past: T[]; present: T; future: T[]; group?: string };
export type HistoryAction<T> =
  { type: "set"; value: T; group?: string } | { type: "undo" | "redo" };
export function historyReducer<T>(
  state: History<T>,
  action: HistoryAction<T>,
): History<T> {
  if (action.type === "undo") {
    if (!state.past.length) return state;
    return {
      past: state.past.slice(0, -1),
      present: state.past.at(-1)!,
      future: [state.present, ...state.future],
    };
  }
  if (action.type === "redo") {
    if (!state.future.length) return state;
    return {
      past: [...state.past, state.present].slice(-100),
      present: state.future[0],
      future: state.future.slice(1),
    };
  }
  if (
    action.type !== "set" ||
    JSON.stringify(state.present) === JSON.stringify(action.value)
  )
    return state;
  return {
    past:
      action.group && action.group === state.group
        ? state.past
        : [...state.past, state.present].slice(-100),
    present: action.value,
    future: [],
    group: action.group,
  };
}
