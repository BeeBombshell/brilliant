import { useMemo } from "react";
import { startOfMonth, addDays, parseISO, format, isToday, startOfWeek, startOfDay, endOfDay } from "date-fns";
import { useAtom } from "jotai";

import { selectedDateAtom, expandedEventsAtom } from "@/state/calendarAtoms";
import { MultiDayEventBadge } from "@/components/calendar/MultiDayEventBadge";
import { calculateMonthEventSlots, getMultiDayPosition } from "@/lib/eventLayoutUtils";
import { cn } from "@/lib/utils";
import { useCalendarActions } from "@/hooks/useCalendarActions";

const WEEK_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Render the month grid with event segments and navigation into individual days. */
export function CalendarMonthView() {
  const [selectedDate] = useAtom(selectedDateAtom);
  const [events] = useAtom(expandedEventsAtom);
  const { changeView, changeDate, setSelectedEventId } = useCalendarActions();

  const monthStart = startOfMonth(selectedDate);
  // const monthEnd = endOfMonth(selectedDate);
  const calendarStart = startOfWeek(monthStart);

  // Generate 6 weeks (42 days) for consistent grid
  const days = Array.from({ length: 42 }, (_, i) => addDays(calendarStart, i));

  // Calculate event slot positions for the month
  const eventPositions = useMemo(() => calculateMonthEventSlots(events, selectedDate), [events, selectedDate]);

  /** Get the visible event segments for a day in display order. */
  const eventsForDay = (day: Date) => {
    const dayStartTime = startOfDay(day);
    const dayEndTime = endOfDay(day);

    return events
      .filter(event => {
        // Test whether an event intersects the day.
        const start = parseISO(event.startDate);
        const end = parseISO(event.endDate);
        // Event overlaps with this day
        return start <= dayEndTime && end >= dayStartTime;
      })
      .map(/* Attach the segment position and precomputed slot for this day. */ event => ({
        ...event,
        position: getMultiDayPosition(event, day),
        slot: eventPositions[event.id] ?? -1,
      }))
      .filter(/* Keep only events that were assigned a visible slot. */ event => event.slot !== -1) // Only show events with assigned slots
      .sort(/* Order the event segments by their display slots. */ (a, b) => a.slot - b.slot);
  };

  /** Set the selected date and open its day view. */
  const handleDayClick = (day: Date) => {
    changeDate(day);
    changeView("day");
  };

  return (
    <>
      <div className="h-full">
        {/* Week day headers */}
        <div className="grid grid-cols-7 divide-x border-b">
          {WEEK_DAYS.map(/* Render a weekday heading for the month grid. */ day => (
            <div key={day} className="flex items-center justify-center py-2">
              <span className="text-xs font-medium text-muted-foreground hidden sm:inline">{day}</span>
              <span className="text-xs font-medium text-muted-foreground sm:hidden">{day.charAt(0)}</span>
            </div>
          ))}
        </div>

        {/* Calendar grid */}
        <div className="grid h-[calc(100%-40px)] grid-cols-7">
          {days.map((day) => {
            // Render a date cell and the events it can display.
            const dayKey = format(day, "yyyy-MM-dd");
            const inMonth = day.getMonth() === selectedDate.getMonth();
            const isSunday = day.getDay() === 0;
            const dayEvents = eventsForDay(day).slice(0, 3);
            const extraCount = Math.max(
              0,
              eventsForDay(day).length - dayEvents.length
            );

            return (
              <div
                key={dayKey}
                className={cn(
                  "flex min-h-[80px] sm:min-h-27.5 flex-col gap-1 border-b border-l py-1 sm:py-1.5",
                  isSunday && "border-l-0",
                  !inMonth && "bg-muted/30"
                )}
              >
                {/* Day number button */}
                <button
                  onClick={/* Open the day view for this date. */ () => handleDayClick(day)}
                  className={cn(
                    "flex size-5 sm:size-6 translate-x-1 items-center justify-center rounded-full text-[10px] sm:text-xs font-semibold hover:bg-accent",
                    "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    !inMonth && "opacity-40",
                    isToday(day) && "bg-primary font-bold text-primary-foreground hover:bg-primary"
                  )}
                >
                  {format(day, "d")}
                </button>

                {/* Events */}
                <div className={cn("flex flex-1 flex-col gap-1 overflow-hidden", !inMonth && "opacity-50")}>
                  {/* Desktop: Badges */}
                  <div className="hidden sm:flex flex-col gap-1">
                    {dayEvents.map(/* Render an event segment in its assigned date cell. */ event => (
                      <MultiDayEventBadge
                        key={`${event.id}-${dayKey}`}
                        event={event}
                        position={event.position}
                        onClick={/* Open the selected event's details. */ () => setSelectedEventId(event.id)}
                        className="text-[0.7rem]"
                      />
                    ))}
                    {extraCount > 0 && (
                      <button
                        onClick={/* Open the day view for this date. */ () => handleDayClick(day)}
                        className="w-full rounded-md px-1 py-0.5 text-left text-[0.7rem] font-semibold text-primary transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        +{extraCount} more
                      </button>
                    )}
                  </div>

                  {/* Mobile: Dots */}
                  <div className="flex sm:hidden flex-wrap gap-0.5 px-1 justify-center">
                    {eventsForDay(day).slice(0, 4).map(/* Render a compact event indicator using the event's color. */ event => (
                      <div
                        key={`${event.id}-dot-${dayKey}`}
                        className={cn(
                          "size-1 rounded-full",
                          event.color === "blue" && "bg-sky-500",
                          event.color === "green" && "bg-emerald-500",
                          event.color === "red" && "bg-rose-500",
                          event.color === "yellow" && "bg-amber-500",
                          event.color === "purple" && "bg-violet-500",
                          event.color === "orange" && "bg-orange-500",
                          event.color === "gray" && "bg-slate-500"
                        )}
                      />
                    ))}
                    {eventsForDay(day).length > 4 && (
                      <div className="size-1 rounded-full bg-muted-foreground" />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

