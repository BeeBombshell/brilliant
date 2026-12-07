import { useMemo, useState } from "react";
import { parseISO, startOfWeek, endOfWeek, addDays, differenceInDays, isBefore, isAfter, startOfDay } from "date-fns";
import { MultiDayEventBadge } from "./MultiDayEventBadge";
import { isMultiDayEvent, getMultiDayPosition } from "@/lib/eventLayoutUtils";
import type { CalendarEvent } from "@/types/calendar";

interface MultiDayEventsRowProps {
  events: CalendarEvent[];
  selectedDate: Date;
  onEventClick?: (eventId: string) => void;
}

/** Lay out multi-day events in non-overlapping rows above the week grid. */
export function MultiDayEventsRow({
  events,
  selectedDate,
  onEventClick,
}: MultiDayEventsRowProps) {
  const [showAll, setShowAll] = useState(false);

  const weekStart = startOfWeek(selectedDate);
  const weekEnd = endOfWeek(selectedDate);
  /** Build the date list for the week columns. */
  const weekDays = useMemo(() => Array.from({ length: 7 }, /* Offset from the start of the week to get this column's date. */ (_, i) => addDays(weekStart, i)), [weekStart]);

  // Filter to multi-day events only
  const multiDayEvents = useMemo(() => {
    return events.filter(isMultiDayEvent);
  }, [events]);

  // Process events to calculate their week-relative positions
  const processedEvents = useMemo(() => {
    return multiDayEvents
      .map((event) => {
        // Convert an event's date range to a span of week columns.
        const start = parseISO(event.startDate);
        const end = parseISO(event.endDate);

        // If event ends at midnight, treat it as ending the previous day for visual display
        const isMidnightEnd = end.getHours() === 0 && end.getMinutes() === 0 && end.getSeconds() === 0 && end.getMilliseconds() === 0;
        const displayEnd = isMidnightEnd ? new Date(end.getTime() - 1) : end;

        const adjustedStart = isBefore(start, weekStart) ? weekStart : start;
        const adjustedEnd = isAfter(displayEnd, weekEnd) ? weekEnd : displayEnd;
        const startIndex = differenceInDays(adjustedStart, weekStart);
        const endIndex = differenceInDays(adjustedEnd, weekStart);

        return {
          ...event,
          adjustedStart,
          adjustedEnd,
          startIndex,
          endIndex,
        };
      })
      .sort((a, b) => {
        // Sort by adjusted start time, then prefer longer spans.
        const startDiff = a.adjustedStart.getTime() - b.adjustedStart.getTime();
        if (startDiff !== 0) return startDiff;
        return b.endIndex - b.startIndex - (a.endIndex - a.startIndex);
      });
  }, [multiDayEvents, weekStart, weekEnd]);

  // Group events into rows to avoid overlap
  const eventRows = useMemo(() => {
    const rows: (typeof processedEvents)[] = [];

    // Place the event into an available row, creating a row when needed.
    processedEvents.forEach((event) => {
      let rowIndex = rows.findIndex(/* Accept the row only if all of its events leave room for this span. */ (row) =>
        row.every(/* Check that the existing event lies entirely outside this span. */ (e) => e.endIndex < event.startIndex || e.startIndex > event.endIndex)
      );

      if (rowIndex === -1) {
        rowIndex = rows.length;
        rows.push([]);
      }

      rows[rowIndex].push(event);
    });

    return rows;
  }, [processedEvents]);

  /** Determine whether the selected week contains any multi-day events. */
  const hasEventsInWeek = useMemo(() => {
    return multiDayEvents.some((event) => {
      // Check whether this event is visible in the selected week.
      const start = parseISO(event.startDate);
      const end = parseISO(event.endDate);

      const inWeek = (
        (start >= weekStart && start <= weekEnd) ||
        (end >= weekStart && end <= weekEnd) ||
        (start <= weekStart && end >= weekEnd)
      );

      return inWeek;
    });
  }, [multiDayEvents, weekStart, weekEnd]);

  if (!hasEventsInWeek) {
    return null;
  }

  const visibleRows = showAll ? eventRows : eventRows.slice(0, 3);
  const hiddenCount = eventRows.length - visibleRows.length;

  return (
    <div className="flex min-h-fit bg-background">
      <div className="sticky left-0 z-30 w-18 flex-none border-b border-r bg-background" />
      <div className="flex flex-1 border-b bg-background">
        {weekDays.map((day, dayIndex) => {
          // Render the stacked multi-day event segments for one date.
          return (
            <div key={day.toISOString()} className="flex flex-col gap-1 py-1 min-h-0 min-w-[140px] flex-1 border-r last:border-r-0 bg-background">
              {visibleRows.map((row, rowIndex) => {
                // Render the row's event segment for this day or reserve the empty slot.
                const event = row.find(/* Find the event in this row that spans this column. */ (e) => e.startIndex <= dayIndex && e.endIndex >= dayIndex);

                if (!event) {
                  return <div key={`${rowIndex}-${dayIndex}`} className="h-6.5" />;
                }

                const position = getMultiDayPosition(event, startOfDay(day));

                return (
                  <MultiDayEventBadge
                    key={`${event.id}-${dayIndex}`}
                    event={event}
                    position={position}
                    onClick={/* Open details for this multi-day event when a handler is provided. */ () => onEventClick?.(event.id)}
                  />
                );
              })}
              {dayIndex === 0 && hiddenCount > 0 && (
                <button
                  onClick={/* Toggle whether the overflow rows are visible. */ () => setShowAll(!showAll)}
                  className="h-6.5 mx-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  {showAll ? "Show less" : `+${hiddenCount} more`}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
