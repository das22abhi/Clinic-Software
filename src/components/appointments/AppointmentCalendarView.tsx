import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
} from 'lucide-react';
import { findScheduleConflict, getPriorityRank } from '../../lib/clinicService';
import {
  getTodayIsoDate,
  type AppointmentRecord,
  type AppointmentStatus,
  type ScheduleBlockRecord,
  type StaffRoleRecord,
} from '../../types/clinic';

export type CalendarSubView = 'day' | 'week' | 'month';

const DAY_SLOTS = [
  '09:00 AM',
  '09:30 AM',
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '12:00 PM',
  '12:30 PM',
  '02:00 PM',
  '03:00 PM',
  '04:00 PM',
  '04:30 PM',
  '05:00 PM',
  '05:30 PM',
  '06:00 PM',
  '06:30 PM',
  '07:00 PM',
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const STATUS_TEXT: Record<AppointmentStatus, { label: string; cls: string }> = {
  waitlisted: { label: 'Waitlisted', cls: 'text-purple-700' },
  scheduled: { label: 'Scheduled', cls: 'text-sky-700' },
  'checked-in': { label: 'Checked-In', cls: 'text-amber-700' },
  'in-consultation': { label: 'In Consult', cls: 'text-teal-700' },
  completed: { label: 'Completed', cls: 'text-emerald-700' },
  cancelled: { label: 'Cancelled', cls: 'text-slate-400' },
};

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

function toIsoDate(dt: Date): string {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate(),
  ).padStart(2, '0')}`;
}

function addDays(iso: string, delta: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(dt.getDate() + delta);
  return toIsoDate(dt);
}

function addMonths(iso: string, delta: number): string {
  const dt = parseIsoDate(iso);
  dt.setDate(1);
  dt.setMonth(dt.getMonth() + delta);
  return toIsoDate(dt);
}

function getMondayOfWeek(iso: string): string {
  const dt = parseIsoDate(iso);
  const day = dt.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diff);
  return toIsoDate(dt);
}

function getMonthGridDates(iso: string): Array<{ iso: string; inMonth: boolean }> {
  const dt = parseIsoDate(iso);
  const year = dt.getFullYear();
  const month = dt.getMonth();
  const firstOfMonth = new Date(year, month, 1);
  const firstDayOfWeek = firstOfMonth.getDay(); // 0=Sun..6=Sat
  const offsetToMonday = firstDayOfWeek === 0 ? -6 : 1 - firstDayOfWeek;
  const start = new Date(year, month, 1 + offsetToMonday);

  const cells: Array<{ iso: string; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    cells.push({
      iso: toIsoDate(cur),
      inMonth: cur.getMonth() === month,
    });
  }
  return cells;
}

function formatDisplayDate(iso: string, options: Intl.DateTimeFormatOptions): string {
  return parseIsoDate(iso).toLocaleDateString('en-IN', options);
}

function sortByPriorityAndToken(list: AppointmentRecord[]): AppointmentRecord[] {
  return [...list].sort((a, b) => {
    const pr = getPriorityRank(a.priority) - getPriorityRank(b.priority);
    if (pr !== 0) return pr;
    return a.tokenNumber.localeCompare(b.tokenNumber);
  });
}

interface AppointmentCalendarViewProps {
  appointments: AppointmentRecord[];
  scheduleBlocks: ScheduleBlockRecord[];
  doctors: StaffRoleRecord[];
  selectedDoctorId: string;
  selectedDate: string;
  onSelectDate: (iso: string) => void;
  onBookSlot: (dateIso: string, timeSlot?: string) => void;
  onSelectAppointment: (apt: AppointmentRecord) => void;
}

export function AppointmentCalendarView({
  appointments,
  scheduleBlocks,
  doctors,
  selectedDoctorId,
  selectedDate,
  onSelectDate,
  onBookSlot,
  onSelectAppointment,
}: AppointmentCalendarViewProps) {
  const [subView, setSubView] = useState<CalendarSubView>('week');
  const todayIso = getTodayIsoDate();
  const activeIso = selectedDate || todayIso;

  // Map appointments by date
  const appointmentsByDate = useMemo(() => {
    const map = new Map<string, AppointmentRecord[]>();
    for (const apt of appointments) {
      if (apt.status === 'cancelled') continue;
      const list = map.get(apt.appointmentDate) || [];
      list.push(apt);
      map.set(apt.appointmentDate, list);
    }
    for (const [key, list] of map.entries()) {
      map.set(key, sortByPriorityAndToken(list));
    }
    return map;
  }, [appointments]);

  // Blocks active on a date (filtered by doctor if a single doctor is selected)
  const getBlocksForDate = (dateIso: string): ScheduleBlockRecord[] => {
    return scheduleBlocks.filter((b) => {
      if (!b.active) return false;
      if (dateIso < b.startDate || dateIso > b.endDate) return false;
      if (b.blockType === 'clinic-holiday') return true;
      if (selectedDoctorId && selectedDoctorId !== 'all') {
        return b.doctorId === selectedDoctorId;
      }
      return true;
    });
  };

  const handlePrev = () => {
    if (subView === 'day') onSelectDate(addDays(activeIso, -1));
    else if (subView === 'week') onSelectDate(addDays(activeIso, -7));
    else onSelectDate(addMonths(activeIso, -1));
  };

  const handleNext = () => {
    if (subView === 'day') onSelectDate(addDays(activeIso, 1));
    else if (subView === 'week') onSelectDate(addDays(activeIso, 7));
    else onSelectDate(addMonths(activeIso, 1));
  };

  const weekDates = useMemo(() => {
    const mon = getMondayOfWeek(activeIso);
    return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  }, [activeIso]);

  const monthCells = useMemo(() => getMonthGridDates(activeIso), [activeIso]);

  const headerLabel = useMemo(() => {
    if (subView === 'day') {
      return formatDisplayDate(activeIso, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    }
    if (subView === 'week') {
      const start = formatDisplayDate(weekDates[0], { day: 'numeric', month: 'short' });
      const end = formatDisplayDate(weekDates[6], {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
      return `${start} – ${end}`;
    }
    return formatDisplayDate(activeIso, { month: 'long', year: 'numeric' });
  }, [subView, activeIso, weekDates]);

  const dayAppointments = appointmentsByDate.get(activeIso) || [];
  const dayBlocks = getBlocksForDate(activeIso);
  const clinicHolidayOnDay =
    selectedDoctorId && selectedDoctorId !== 'all'
      ? findScheduleConflict(scheduleBlocks, selectedDoctorId, activeIso)
      : dayBlocks.find((b) => b.blockType === 'clinic-holiday') || null;

  const daySlotBuckets = useMemo(() => {
    const slotMap = new Map<string, AppointmentRecord[]>();
    const unscheduled: AppointmentRecord[] = [];
    for (const apt of dayAppointments) {
      const slot = (apt.timeSlot || '').trim();
      if (DAY_SLOTS.includes(slot)) {
        const list = slotMap.get(slot) || [];
        list.push(apt);
        slotMap.set(slot, list);
      } else {
        unscheduled.push(apt);
      }
    }
    return { slotMap, unscheduled };
  }, [dayAppointments]);

  const selectedDoctorName =
    selectedDoctorId && selectedDoctorId !== 'all'
      ? doctors.find((d) => d.uid === selectedDoctorId)?.displayName || ''
      : '';

  return (
    <div className="p-4 sm:p-5 space-y-4 bg-slate-50/40">
      {/* Calendar Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrev}
            className="p-1.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg text-slate-600"
            aria-label="Previous period"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectDate(todayIso)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-50 rounded-lg text-slate-700 whitespace-nowrap"
          >
            Today
          </button>
          <button
            type="button"
            onClick={handleNext}
            className="p-1.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg text-slate-600"
            aria-label="Next period"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <div className="ml-1 flex items-center gap-2">
            <CalendarIcon className="w-4 h-4 text-teal-700 hidden sm:block" />
            <h2 className="text-sm sm:text-base font-semibold text-slate-900">{headerLabel}</h2>
            {selectedDoctorName && (
              <span className="text-xs text-slate-500 hidden md:inline">
                · {selectedDoctorName}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'day', label: 'Daily' },
              { id: 'week', label: 'Weekly' },
              { id: 'month', label: 'Monthly' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                subView === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* DAILY VIEW */}
      {subView === 'day' && (
        <div className="space-y-4">
          {dayBlocks.length > 0 && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
              {dayBlocks.map((b) => (
                <div key={b.id} className="flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span className="font-semibold">
                    {b.blockType === 'clinic-holiday' ? 'Clinic Holiday' : `Doctor Leave (${b.doctorName})`}:
                  </span>
                  <span>{b.title}</span>
                  {b.notes && <span className="text-amber-700">· {b.notes}</span>}
                </div>
              ))}
            </div>
          )}

          {/* Flexible Walk-In / Emergency / Referral Strip */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700">
                Walk-in, Emergency &amp; Referral Queue
                <span className="ml-2 font-mono text-slate-500 tabular-nums">
                  ({daySlotBuckets.unscheduled.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => onBookSlot(activeIso, 'Walk-in')}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add to Day
              </button>
            </div>
            {daySlotBuckets.unscheduled.length === 0 ? (
              <div className="px-4 py-3 text-xs text-slate-400">
                No walk-in, referral, or emergency tokens queued for this date.
              </div>
            ) : (
              <div className="p-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {daySlotBuckets.unscheduled.map((apt) => {
                  const isEmg = apt.priority === 'emergency';
                  const st = STATUS_TEXT[apt.status];
                  return (
                    <button
                      key={apt.id}
                      type="button"
                      onClick={() => onSelectAppointment(apt)}
                      className={`text-left p-3 rounded-lg border transition-colors ${
                        isEmg
                          ? 'bg-red-50/70 border-red-200 hover:border-red-300'
                          : 'bg-white border-slate-200 hover:border-teal-600/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                        <span className={isEmg ? 'font-bold text-red-700' : 'font-semibold text-slate-900'}>
                          {apt.tokenNumber}
                        </span>
                        <span className={`font-sans font-medium ${st.cls}`}>{st.label}</span>
                      </div>
                      <div className="mt-1 text-sm font-medium text-slate-900 truncate">
                        {apt.patientName}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                        {isEmg && <span className="font-semibold text-red-700">EMERGENCY · </span>}
                        {apt.visitType} · {apt.doctorName || 'Unassigned'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Timed Clinic Slots */}
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {DAY_SLOTS.map((slot) => {
              const items = daySlotBuckets.slotMap.get(slot) || [];
              return (
                <div
                  key={slot}
                  className="grid grid-cols-1 sm:grid-cols-[110px_1fr] items-stretch"
                >
                  <div className="px-4 py-3 bg-slate-50/70 border-b sm:border-b-0 sm:border-r border-slate-100 flex items-center justify-between sm:justify-start gap-1.5 text-xs font-mono text-slate-600 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {slot}
                    </span>
                    <button
                      type="button"
                      onClick={() => onBookSlot(activeIso, slot)}
                      className="sm:hidden text-teal-700 font-sans font-medium text-[11px]"
                    >
                      + Book
                    </button>
                  </div>
                  <div className="p-2.5 flex flex-wrap items-center gap-2 min-h-[52px]">
                    {items.length === 0 ? (
                      <button
                        type="button"
                        disabled={Boolean(clinicHolidayOnDay?.blockType === 'clinic-holiday')}
                        onClick={() => onBookSlot(activeIso, slot)}
                        className="w-full text-left px-3 py-1.5 text-xs text-slate-400 hover:text-teal-700 hover:bg-teal-50/40 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        + Available slot — click to book {slot}
                      </button>
                    ) : (
                      <>
                        {items.map((apt) => {
                          const isEmg = apt.priority === 'emergency';
                          const st = STATUS_TEXT[apt.status];
                          return (
                            <button
                              key={apt.id}
                              type="button"
                              onClick={() => onSelectAppointment(apt)}
                              className={`text-left px-3 py-2 rounded-lg border transition-colors min-w-[220px] flex-1 max-w-sm ${
                                isEmg
                                  ? 'bg-red-50/70 border-red-200 hover:border-red-300'
                                  : apt.status === 'waitlisted'
                                    ? 'bg-purple-50/50 border-purple-200 hover:border-purple-300'
                                    : 'bg-slate-50/60 border-slate-200 hover:border-teal-600/50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span
                                  className={`font-mono tabular-nums font-semibold ${
                                    isEmg ? 'text-red-700' : 'text-slate-900'
                                  }`}
                                >
                                  {apt.tokenNumber}
                                </span>
                                <span className={`font-medium ${st.cls}`}>{st.label}</span>
                              </div>
                              <div className="text-xs font-semibold text-slate-900 truncate mt-0.5">
                                {apt.patientName}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {isEmg && <span className="font-semibold text-red-700">EMERGENCY · </span>}
                                {apt.doctorName || 'Unassigned'} · {apt.visitType}
                              </div>
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => onBookSlot(activeIso, slot)}
                          className="px-2.5 py-2 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-lg border border-dashed border-slate-200 whitespace-nowrap"
                        >
                          + Add
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* WEEKLY VIEW */}
      {subView === 'week' && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5 items-start">
          {weekDates.map((iso) => {
            const list = appointmentsByDate.get(iso) || [];
            const blocks = getBlocksForDate(iso);
            const isToday = iso === todayIso;
            const isSelected = iso === activeIso;
            const emgCount = list.filter((a) => a.priority === 'emergency').length;
            const waitCount = list.filter((a) => a.status === 'waitlisted').length;
            const hasHoliday = blocks.some((b) => b.blockType === 'clinic-holiday');

            return (
              <div
                key={iso}
                className={`bg-white border rounded-xl overflow-hidden flex flex-col min-h-[260px] ${
                  isSelected
                    ? 'border-teal-600/70'
                    : isToday
                      ? 'border-slate-300'
                      : 'border-slate-200'
                }`}
              >
                <div
                  className={`px-3 py-2.5 border-b flex items-center justify-between gap-1 ${
                    isToday ? 'bg-teal-50/70 border-teal-200/70' : 'bg-slate-50/70 border-slate-200/80'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectDate(iso);
                      setSubView('day');
                    }}
                    className="text-left min-w-0"
                  >
                    <div className="text-[11px] font-medium text-slate-500">
                      {formatDisplayDate(iso, { weekday: 'short' })}
                    </div>
                    <div
                      className={`text-sm font-semibold font-mono tabular-nums ${
                        isToday ? 'text-teal-800' : 'text-slate-900'
                      }`}
                    >
                      {formatDisplayDate(iso, { day: '2-digit', month: 'short' })}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onBookSlot(iso)}
                    className="p-1 text-slate-400 hover:text-teal-700 hover:bg-white rounded"
                    title={`Book appointment on ${iso}`}
                    aria-label={`Book on ${iso}`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {blocks.length > 0 && (
                  <div className="px-2.5 py-1.5 bg-amber-50 border-b border-amber-200/80 text-[11px] text-amber-900 truncate">
                    {hasHoliday ? 'Holiday: ' : 'Leave: '}
                    {blocks[0].title}
                    {blocks.length > 1 ? ` +${blocks.length - 1}` : ''}
                  </div>
                )}

                <div className="p-2 space-y-1.5 flex-1">
                  {list.length === 0 ? (
                    <div className="py-8 text-center text-[11px] text-slate-400">No bookings</div>
                  ) : (
                    list.slice(0, 7).map((apt) => {
                      const isEmg = apt.priority === 'emergency';
                      return (
                        <button
                          key={apt.id}
                          type="button"
                          onClick={() => onSelectAppointment(apt)}
                          className={`w-full text-left p-2 rounded-lg border text-xs transition-colors ${
                            isEmg
                              ? 'bg-red-50/70 border-red-200 hover:border-red-300'
                              : apt.status === 'waitlisted'
                                ? 'bg-purple-50/50 border-purple-200 hover:border-purple-300'
                                : 'bg-slate-50/60 border-slate-200 hover:border-teal-600/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 font-mono text-[10px] tabular-nums">
                            <span className={isEmg ? 'font-bold text-red-700' : 'font-semibold text-slate-700'}>
                              {apt.tokenNumber}
                            </span>
                            <span className="text-slate-500 truncate">{apt.timeSlot}</span>
                          </div>
                          <div className="mt-0.5 font-medium text-slate-900 truncate">
                            {apt.patientName}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {apt.doctorName || 'Unassigned'}
                          </div>
                        </button>
                      );
                    })
                  )}
                  {list.length > 7 && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDate(iso);
                        setSubView('day');
                      }}
                      className="w-full py-1 text-[11px] font-medium text-teal-700 hover:text-teal-900 text-center"
                    >
                      +{list.length - 7} more
                    </button>
                  )}
                </div>

                <div className="px-2.5 py-1.5 border-t border-slate-100 text-[11px] text-slate-500 font-mono tabular-nums flex items-center justify-between">
                  <span>{list.length} total</span>
                  {emgCount > 0 ? (
                    <span className="text-red-700 font-semibold">{emgCount} EMG</span>
                  ) : waitCount > 0 ? (
                    <span className="text-purple-700">{waitCount} WL</span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MONTHLY VIEW */}
      {subView === 'month' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
            {WEEKDAYS.map((wd) => (
              <div
                key={wd}
                className="py-2 px-2.5 text-xs font-medium text-slate-500 text-center"
              >
                {wd}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {monthCells.map((cell) => {
              const list = appointmentsByDate.get(cell.iso) || [];
              const blocks = getBlocksForDate(cell.iso);
              const isToday = cell.iso === todayIso;
              const emgCount = list.filter((a) => a.priority === 'emergency').length;
              const hasHoliday = blocks.some((b) => b.blockType === 'clinic-holiday');

              return (
                <div
                  key={cell.iso}
                  className={`min-h-[104px] p-2 flex flex-col justify-between transition-colors ${
                    !cell.inMonth
                      ? 'bg-slate-50/70 text-slate-400'
                      : hasHoliday
                        ? 'bg-amber-50/40'
                        : 'bg-white hover:bg-slate-50/50'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDate(cell.iso);
                          setSubView('day');
                        }}
                        className={`text-xs font-mono tabular-nums px-1.5 py-0.5 rounded ${
                          isToday
                            ? 'bg-teal-700 text-white font-semibold'
                            : cell.inMonth
                              ? 'text-slate-800 hover:bg-slate-100 font-medium'
                              : 'text-slate-400'
                        }`}
                      >
                        {parseInt(cell.iso.slice(8, 10), 10)}
                      </button>
                      <button
                        type="button"
                        onClick={() => onBookSlot(cell.iso)}
                        className="p-0.5 text-slate-300 hover:text-teal-700 rounded"
                        title={`Book on ${cell.iso}`}
                        aria-label={`Book on ${cell.iso}`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    {blocks.length > 0 && (
                      <div className="mt-1 text-[10px] font-medium text-amber-800 truncate">
                        {hasHoliday ? 'Holiday' : 'Leave'}: {blocks[0].title}
                      </div>
                    )}

                    <div className="mt-1 space-y-0.5">
                      {list.slice(0, 2).map((apt) => (
                        <button
                          key={apt.id}
                          type="button"
                          onClick={() => onSelectAppointment(apt)}
                          className={`w-full text-left text-[11px] truncate block px-1 py-0.5 rounded ${
                            apt.priority === 'emergency'
                              ? 'text-red-700 font-semibold bg-red-50'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span className="font-mono text-[10px] mr-1">{apt.tokenNumber}</span>
                          {apt.patientName}
                        </button>
                      ))}
                    </div>
                  </div>

                  {list.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDate(cell.iso);
                        setSubView('day');
                      }}
                      className="mt-1 text-left text-[10px] font-mono tabular-nums text-slate-500 hover:text-teal-700"
                    >
                      {list.length} appt{list.length === 1 ? '' : 's'}
                      {emgCount > 0 && (
                        <span className="text-red-700 font-semibold"> · {emgCount} EMG</span>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
