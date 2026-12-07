import { useCallback } from "react";
import { useAtom } from "jotai";
import { v4 as uuid } from "uuid";

import {
  actionHistoryAtom,
  eventsAtom,
  redoStackAtom,
  selectedEventIdAtom,
  selectedDateAtom,
  viewAtom,
} from "@/state/calendarAtoms";
import type {
  CalendarAction,
  CalendarEvent,
  CalendarView,
} from "@/types/calendar";
import {
  executeCalendarActionAtom,
  emitCalendarActionEffectAtom,
} from "@/state/calendarEffects";

/** Create a UTC timestamp for a calendar action. */
const nowIso = () => new Date().toISOString();

/** Expose calendar edits, undo and redo, and view navigation. */
export function useCalendarActions() {
  const [events, setEvents] = useAtom(eventsAtom);
  const [, setSelectedEventId] = useAtom(selectedEventIdAtom);
  const [history, setHistory] = useAtom(actionHistoryAtom);
  const [redoStack, setRedoStack] = useAtom(redoStackAtom);
  const [selectedDate, setSelectedDate] = useAtom(selectedDateAtom);
  const [view, setView] = useAtom(viewAtom);
  const [, executeAction] = useAtom(executeCalendarActionAtom);
  const [, emitEffect] = useAtom(emitCalendarActionEffectAtom);

  /** Assign an ID to the new event and record the creation for history and sync. */
  const addEvent = useCallback(
    (partial: Omit<CalendarEvent, "id">) => {
      const event: CalendarEvent = { ...partial, id: uuid() };
      const action: CalendarAction = {
        id: uuid(),
        type: "ADD_EVENT",
        timestamp: nowIso(),
        source: partial.meta?.source ?? "user",
        payload: { event },
      };

      // Append the created event to the current calendar.
      setEvents((prev) => [...prev, event]);
      executeAction(action);
    },
    [executeAction, setEvents],
  );

  /** Apply a caller-supplied edit and record the previous and updated event. */
  const updateEvent = useCallback(
    (
      id: string,
      updater: (event: CalendarEvent) => CalendarEvent,
      explanation?: string,
    ) => {
      // Locate the event and queue its edit before replacing it in state.
      setEvents((prev) => {
        const existing = prev.find(/* Find the calendar event with the requested ID. */ (e) => e.id === id);
        if (!existing) return prev;
        const updated = updater(existing);

        const action: CalendarAction = {
          id: uuid(),
          type: "UPDATE_EVENT",
          timestamp: nowIso(),
          source: updated.meta?.source ?? "user",
          explanation,
          payload: { before: existing, after: updated },
        };

        executeAction(action);
        return prev.map(/* Replace the matching event with its updated version. */ (e) => (e.id === id ? updated : e));
      });
    },
    [executeAction, setEvents],
  );

  /** Delete an event, record it for undo and sync, and clear its selection. */
  const deleteEvent = useCallback(
    (id: string, explanation?: string) => {
      // Record the deleted event before removing it from state.
      setEvents((prev) => {
        const existing = prev.find(/* Find the calendar event with the requested ID. */ (e) => e.id === id);
        if (!existing) return prev;

        const action: CalendarAction = {
          id: uuid(),
          type: "DELETE_EVENT",
          timestamp: nowIso(),
          source: "user",
          explanation,
          payload: { event: existing },
        };

        executeAction(action);
        return prev.filter(/* Keep events other than the one being removed. */ (e) => e.id !== id);
      });
      // Clear the selection only if it points to the deleted event.
      setSelectedEventId((current) => (current === id ? null : current));
    },
    [executeAction, setEvents, setSelectedEventId],
  );

  /** Move the event to the requested dates and record the change. */
  const moveEvent = useCallback(
    (id: string, newStart: string, newEnd: string, explanation?: string) => {
      // Capture the event before and after moving it for undo and sync.
      setEvents((prev) => {
        const existing = prev.find(/* Find the calendar event with the requested ID. */ (e) => e.id === id);
        if (!existing) return prev;
        const after: CalendarEvent = {
          ...existing,
          startDate: newStart,
          endDate: newEnd,
        };

        const action: CalendarAction = {
          id: uuid(),
          type: "MOVE_EVENT",
          timestamp: nowIso(),
          source: after.meta?.source ?? "user",
          explanation,
          payload: { before: existing, after },
        };

        executeAction(action);
        return prev.map(/* Replace the original event with the moved event. */ (e) => (e.id === id ? after : e));
      });
    },
    [executeAction, setEvents],
  );

  /**
   * Undo the last action.
   *
   * FIX #6: Previously this mutated multiple atoms inside setHistory's updater
   * callback, which is an anti-pattern (stale closures, unpredictable ordering).
   * Now we read the current values first, then make all mutations at the top level.
   */
  const undo = useCallback(() => {
    if (history.length === 0) return;

    const last = history[history.length - 1];

    // Build inverse action for Google sync
    const inverseAction: CalendarAction = (() => {
      switch (last.type) {
        case "ADD_EVENT":
          return {
            id: uuid(),
            type: "DELETE_EVENT" as const,
            timestamp: nowIso(),
            source: "user" as const,
            explanation: "Undo: remove created event",
            payload: { event: last.payload.event },
          };
        case "DELETE_EVENT":
          return {
            id: uuid(),
            type: "ADD_EVENT" as const,
            timestamp: nowIso(),
            source: "user" as const,
            explanation: "Undo: restore deleted event",
            payload: { event: last.payload.event },
          };
        case "UPDATE_EVENT":
        case "MOVE_EVENT":
          return {
            id: uuid(),
            type: "UPDATE_EVENT" as const,
            timestamp: nowIso(),
            source: "user" as const,
            explanation: "Undo: revert event changes",
            payload: { before: last.payload.after, after: last.payload.before },
          };
        default:
          return last;
      }
    })();

    // Apply state changes at the top level (not inside updater callbacks)
    // Restore the local calendar state that preceded the last action.
    setEvents((prevEvents) => {
      switch (last.type) {
        case "ADD_EVENT":
          return prevEvents.filter(/* Remove the event added by the action being undone. */ (e) => e.id !== last.payload.event.id);
        case "DELETE_EVENT":
          return [...prevEvents, last.payload.event];
        case "UPDATE_EVENT":
        case "MOVE_EVENT":
          return prevEvents.map(/* Restore the event's saved state before the edit or move. */ (e) =>
            e.id === last.payload.after.id ? last.payload.before : e,
          );
        default:
          return prevEvents;
      }
    });

    // Remove the undone action from active history.
    setHistory((prev) => prev.slice(0, -1));
    // Save the undone action for redo.
    setRedoStack((prev) => [...prev, last]);
    emitEffect(inverseAction);
  }, [history, emitEffect, setEvents, setHistory, setRedoStack]);

  /**
   * Redo the last undone action.
   * Same fix as undo — all mutations at the top level.
   */
  const redo = useCallback(() => {
    if (redoStack.length === 0) return;

    const last = redoStack[redoStack.length - 1];

    // Reapply the saved action to the current local events.
    setEvents((prevEvents) => {
      switch (last.type) {
        case "ADD_EVENT":
          return [...prevEvents, last.payload.event];
        case "DELETE_EVENT":
          return prevEvents.filter(/* Remove the event whose deletion is being redone. */ (e) => e.id !== last.payload.event.id);
        case "UPDATE_EVENT":
        case "MOVE_EVENT":
          return prevEvents.map(/* Restore the event's saved state after the edit or move. */ (e) =>
            e.id === last.payload.before.id ? last.payload.after : e,
          );
        default:
          return prevEvents;
      }
    });

    // Add the reapplied action to calendar history.
    setHistory((prev) => [...prev, last]);
    // Remove the action just reapplied from the redo stack.
    setRedoStack((prev) => prev.slice(0, -1));

    emitEffect({
      ...last,
      id: uuid(),
      timestamp: nowIso(),
      source: "user",
      explanation: "Redo: reapply event change",
    });
  }, [redoStack, emitEffect, setEvents, setHistory, setRedoStack]);

  /** Set the active calendar view. */
  const changeView = useCallback(
    (nextView: CalendarView) => {
      setView(nextView);
    },
    [setView],
  );

  /** Set the calendar's selected date. */
  const changeDate = useCallback(
    (date: Date) => {
      setSelectedDate(date);
    },
    [setSelectedDate],
  );

  return {
    events,
    history,
    redoStack,
    view,
    selectedDate,
    setSelectedEventId,
    addEvent,
    updateEvent,
    deleteEvent,
    moveEvent,
    undo,
    redo,
    changeView,
    changeDate,
  };
}
