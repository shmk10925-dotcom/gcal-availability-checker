export interface Settings {
  startDaysFromNow: number;
  numberOfDays: number;
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  bufferMinutes: number;
}

export interface CalendarEvent {
  start: string;
  end: string;
}

export interface TimeSlot {
  start: string;
  end: string;
}

export interface DayAvailability {
  date: string;
  label: string;
  slots: TimeSlot[];
}

export interface AvailabilityResult {
  days: DayAvailability[];
  debug: {
    calendarCount: number;
    eventCount: number;
    calendarIds: string[];
  };
}
