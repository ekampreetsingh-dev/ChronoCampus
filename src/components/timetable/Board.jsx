import { Fragment, useCallback, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ArrowRightLeft,
  BookOpenText,
  CalendarDays as CalendarIcon,
  Clock,
  Plus,
  Sun,
} from 'lucide-react'
import { DAYS, interludesFor, PERIODS, toMinutes } from '../../lib/bellSchedule'
import { DAY_STATE, SLOT_STATE, SLOT_STATE_META, dayPlan, durationLabel, periodName, slotWindow, sortChronologically } from '../../lib/schoolClock'
import { formatKey } from '../../lib/schoolTime'
import { roomShort, subjectShort, subjectTone } from '../../lib/subjects'
import { CardHead, Chip, EmptyState, Segmented, cx } from '../ui/primitives'
import { DRAG, DRAG_LIFT } from '../../lib/motion'

/**
 * The weekly board. One engine, three readings — by class, by teacher, by room —
 * and one deliberate mobile form: a day strip over a single-column agenda.
 */

function PeriodCard({ slot, day, period, periodDef, mode, liveDay, livePeriod, editable, onClick, showClass, drag }) {
  const p = periodDef || PERIODS.find((x) => x.n === Number(period)) || { label: `P${period}`, start: '', end: '' }
  /* A grid row is one bell line, but a senior P4 and a junior P4 are not the same
     forty minutes. A filled cell is therefore timed on its own class's schedule;
     only an empty cell falls back to the row. */
  const w = slot ? slotWindow(slot) : null
  const bell = w && w.onSchedule ? w : p
  const live = liveDay === day && livePeriod === Number(period)

  if (!slot) {
    if (!editable) {
      return (
        <div className="period" data-empty="true" aria-label={`${day} ${p.label} — open slot, nothing assigned`}>
          <span className="period-title">Open slot</span>
        </div>
      )
    }
    return (
      <button
        type="button"
        className="period"
        data-empty="true"
        onClick={() => onClick?.({ day, period: p.n, slot: null })}
        aria-label={`Assign a class for ${day}, ${p.label}`}
      >
        <span className="period-title inline-flex items-center gap-1.5">
          <Plus size={13} strokeWidth={2.6} aria-hidden /> Assign
        </span>
        <span className="period-sub">{p.start}–{p.end}</span>
      </button>
    )
  }

  const sub = slot.is_substitution
  const tone = subjectTone(slot.subject)
  /* Whether *this* card is the one being held. The card under the pointer has to
     stop receiving pointer events, or `elementFromPoint` would keep reporting the
     dragged card as the thing being dragged over and no cell would ever light up. */
  const held = drag?.slotId === String(slot.id)
  const movable = Boolean(drag?.enabled)
  const headline = mode === 'teacher' ? slot.class_section : slot.subject
  const second =
    mode === 'teacher'
      ? slot.subject
      : sub
        ? `${slot.substitute_teacher_name} for ${slot.teacher_name}`
        : slot.teacher_name

  return (
    <motion.button
      type="button"
      data-tone={sub ? 'accent' : tone}
      data-now={live ? 'true' : undefined}
      data-sub={sub ? 'true' : undefined}
      data-dragging={held ? 'true' : undefined}
      data-movable={movable ? 'true' : undefined}
      className="period"
      onClick={() => onClick?.({ day, period: p.n, slot })}
      aria-label={`${day}, ${bell.label}: ${slot.subject} with ${second}${sub ? ' (substitute)' : ''}${slot.room ? ` in ${slot.room}` : ''}`}
      /* A drag is the fastest way to move a period and the worst way to be sure
         of it, so it never writes anything: it ends in a request, and the page
         that owns the board decides, explains and confirms. `dragSnapToOrigin`
         puts the card back where it came from on its own, which is what makes an
         abandoned or refused drag cost the reader nothing. */
      drag={movable}
      {...(movable ? DRAG : {})}
      whileDrag={movable ? DRAG_LIFT : undefined}
      onDragStart={() => movable && drag.onGrab({ slot, from: { day, period: p.n } })}
      onDrag={(event, info) => movable && drag.onHover(info.point)}
      onDragEnd={() => movable && drag.onRelease()}
      onKeyDown={(event) => {
        /* The keyboard equivalent of the same gesture, and it goes down the very
           same path — request, validate, confirm, write. A drag-only interaction
           is an interaction only some readers have. */
        if (!movable || !event.altKey) return
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
        if (!step) return
        event.preventDefault()
        drag.onStep({ slot, from: { day, period: p.n }, step })
      }}
    >
      <span
        className="period-time"
        title={
          w && w.onSchedule
            ? `${slot.class_section} sits ${w.label} at ${w.time}${w.durationMinutes === null ? '' : ` (${durationLabel(w.durationMinutes)})`}`
            : `${slot.class_section} has no ${p.label} bell on its own schedule`
        }
      >
        {bell.start}–{bell.end}
      </span>
      <span className="period-title" title={String(headline)}>
        {subjectShort(String(headline))}
      </span>
      <span className="flex items-end justify-between gap-1.5 min-w-0">
        <span className="period-sub" title={second}>
          {sub ? <ArrowRightLeft size={11} className="inline mr-1 -mt-0.5" aria-hidden /> : null}
          {second}
          {showClass && mode !== 'teacher' ? ` · ${slot.class_section}` : ''}
        </span>
        <span className="flex items-center gap-1 shrink-0 min-w-0">
          {slot.homework_note ? <BookOpenText size={12} aria-hidden /> : null}
          {slot.room ? (
            <span className="period-time whitespace-nowrap" title={slot.room}>
              {roomShort(slot.room)}
            </span>
          ) : null}
        </span>
      </span>
    </motion.button>
  )
}

function Interlude({ after, before, minutes }) {
  const lunch = minutes >= 40
  return (
    <tr>
      <td colSpan={DAYS.length + 1} className="p-1.5">
        <div className="interlude">
          {lunch ? <Sun size={12} aria-hidden /> : <Clock size={12} aria-hidden />}
          <span>{lunch ? 'Lunch' : 'Break'}</span>
          <span className="h-px flex-1 bg-[color:var(--color-line)]" />
          <span className="num tabular-nums normal-case tracking-normal">
            {after} → {before} · {minutes} min
          </span>
        </div>
      </td>
    </tr>
  )
}

function DesktopBoard({ slots, byCell, rows, gaps, drag, ...cell }) {
  return (
    <div className="board" data-dragging={drag?.slotId ? 'true' : undefined}>
      <table className="w-full table-fixed border-separate border-spacing-0">
        <caption className="sr-only">Weekly timetable grid</caption>
        <thead>
          <tr className="board-head">
            <th scope="col" className="w-[74px] px-2 py-2.5 text-right">
              <span className="eyebrow">Time</span>
            </th>
            {DAYS.map((d) => {
              const today = cell.liveDay === d
              return (
                <th key={d} scope="col" className="px-1.5 py-2.5">
                  <span className={`day-head inline-flex items-center gap-1.5 ${today ? '' : ''}`} data-today={today}>
                    <span className="day-pill px-2 py-0.5 rounded-lg">{d.slice(0, 3)}</span>
                    {today ? <span className="badge" data-tone="brand">now</span> : null}
                  </span>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((p, ri) => {
            const gap = gaps.find((g) => g.after === p.n)
            const next = rows[ri + 1]
            return (
              <Fragment key={p.n}>
                <tr
                  /* The row the school is in right now. Marked on the row rather
                     than painted per cell, so the whole line lights and the gutter
                     is not the only place that says so. A comment in JSX children
                     position is not a comment — it is a text node in a tbody, and
                     only the console-noise gate would ever have told us. */
                  data-now={cell.livePeriod === p.n ? 'true' : undefined}
                >
                  <th scope="row" className="p-0">
                    <div className="time-rail h-full flex flex-col items-end justify-center gap-0.5 py-1" data-now={cell.livePeriod === p.n ? 'true' : undefined}>
                      <span className="inline-flex items-center gap-1.5">
                        {cell.livePeriod === p.n ? <span className="dot" data-tone="brand" aria-hidden /> : null}
                        <span>{p.label}</span>
                        {cell.livePeriod === p.n ? <span className="text-2xs font-bold">(Now)</span> : null}
                      </span>
                      <span className="opacity-70 font-normal">{p.start}</span>
                    </div>
                  </th>
                  {DAYS.map((d) => {
                    const slot = byCell.get(`${d}|${p.n}`)
                    /* A cell is a drop target while something is in the air. The
                       verdict is the page's, not the board's: the board knows
                       where the pointer is, and the page knows every other class,
                       every teacher and every room. `data-drop` is what the
                       stylesheet paints, so a valid destination and a refused one
                       are different colours and not merely different opinions. */
                    const over = drag?.slotId && drag.over?.day === d && drag.over?.period === p.n
                    const state = over ? (drag.verdict?.ok ? 'valid' : 'invalid') : undefined
                    return (
                      <td
                        key={`${d}-${p.n}`}
                        className="board-cell"
                        data-cell={`${d}|${p.n}`}
                        /* Today's column, so a week drawn as a grid still has a
                           place the reader's eye goes first. */
                        data-today={cell.liveDay === d ? 'true' : undefined}
                        data-drop={state}
                        data-origin={drag?.from?.day === d && drag?.from?.period === p.n ? 'true' : undefined}
                        title={over && !drag.verdict?.ok ? drag.verdict?.reason : undefined}
                      >
                        <PeriodCard slot={slot} day={d} period={p.n} periodDef={p} drag={drag} {...cell} />
                      </td>
                    )
                  })}
                </tr>
                {gap && next ? <Interlude after={p.end} before={next.start} minutes={gap.minutes} /> : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function MobileAgenda({ slots, byCell, rows, gaps, liveDay, ...cell }) {
  const first = liveDay && DAYS.includes(liveDay) ? liveDay : DAYS[0]
  const [day, setDay] = useState(first)
  const shown = rows.map((p) => ({ p, slot: byCell.get(`${day}|${p.n}`) }))

  return (
    <div className="board p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2 mb-3 overflow-x-auto scroll">
        <Segmented
          label="Day"
          value={day}
          onChange={setDay}
          items={DAYS.map((d) => ({ id: d, label: d.slice(0, 3), icon: liveDay === d ? Clock : undefined }))}
        />
      </div>
      <ol className="list-none m-0 p-0 space-y-2">
        {shown.map(({ p, slot }) => {
          const gap = gaps.find((g) => g.after === p.n)
          const next = rows[rows.findIndex((r) => r.n === p.n) + 1]
          return (
            <Fragment key={p.n}>
              <li className="flex gap-3 items-stretch">
                <div className="w-[54px] shrink-0 pt-2 text-right">
                  <p className="num text-2xs font-bold t1 leading-tight">{p.start}</p>
                  <p className="meta leading-tight opacity-80">{p.label}</p>
                </div>
                <div className="flex-1 min-w-0">
                  <PeriodCard slot={slot} day={day} period={p.n} periodDef={p} liveDay={day} {...cell} />
                </div>
              </li>
              {gap && next ? (
                <li className="pl-[70px]">
                  <div className="interlude">
                    {gap.minutes >= 40 ? <Sun size={12} aria-hidden /> : <Clock size={12} aria-hidden />}
                    <span>{gap.minutes >= 40 ? 'Lunch' : 'Break'}</span>
                    <span className="h-px flex-1 bg-[color:var(--color-line)]" />
                    <span className="num normal-case tracking-normal tabular-nums">
                      {p.end} → {next.start}
                    </span>
                  </div>
                </li>
              ) : null}
            </Fragment>
          )
        })}
      </ol>
    </div>
  )
}

export function TimetableBoard({
  slots = [],
  mode = 'class',
  liveDay,
  livePeriod,
  onCellClick,
  editable = false,
  readOnly = false,
  showClass = false,
  periods,
  onMoveRequest,
  onMoveBlocked,
  canDrop,
  emptyTitle = 'Nothing on the board yet',
  emptyHint = 'The office has not published periods for this selection.',
}) {
  const rows = periods?.length ? periods : PERIODS
  const byCell = useMemo(() => new Map(slots.map((s) => [`${s.day}|${Number(s.period)}`, s])), [slots])
  const gaps = useMemo(() => interludesFor(rows), [rows])

  /**
   * One period in the air.
   *
   * The board owns the gesture and nothing else: where the pointer is, which cell
   * that is, and whether the page will take it. It never writes. `verdict` is
   * recomputed only when the cell under the pointer changes, because a move is a
   * question about the whole school and asking it on every pointer event would be
   * asking it sixty times for one answer.
   */
  const [drag, setDrag] = useState(null)

  const cellAt = useCallback((point) => {
    /* The dragged card cannot be the thing found under itself — the stylesheet
       turns its pointer events off for as long as it is in the air. */
    const found = typeof document !== 'undefined' ? document.elementFromPoint(point.x, point.y) : null
    const td = found?.closest?.('[data-cell]')
    if (!td) return null
    const [day, period] = String(td.getAttribute('data-cell')).split('|')
    return { day, period: Number(period) }
  }, [])

  const verdictFor = useCallback(
    (held, to) => {
      if (!to) return null
      if (held.from.day === to.day && Number(held.from.period) === Number(to.period)) {
        return { ok: false, reason: `It is already in ${to.day} period ${to.period}.` }
      }
      const occupant = byCell.get(`${to.day}|${Number(to.period)}`)
      if (occupant) {
        return { ok: false, reason: `${to.day} period ${to.period} already holds ${occupant.subject}${occupant.class_section && showClass ? ` for ${occupant.class_section}` : ''}.` }
      }
      return canDrop?.({ slot: held.slot, to }) || { ok: true }
    },
    [byCell, canDrop, showClass],
  )

  const dragApi = useMemo(() => {
    if (!editable || readOnly || !onMoveRequest) return { enabled: false }
    return {
      enabled: true,
      slotId: drag ? String(drag.slot.id) : null,
      from: drag?.from,
      over: drag?.over,
      verdict: drag?.verdict,
      onGrab: ({ slot, from }) => setDrag({ slot, from, over: null, verdict: null }),
      onHover: (point) =>
        setDrag((held) => {
          if (!held) return held
          const over = cellAt(point)
          const same = over && held.over && over.day === held.over.day && over.period === held.over.period
          if (same || (!over && !held.over)) return held
          return { ...held, over, verdict: verdictFor(held, over) }
        }),
      onRelease: () =>
        setDrag((held) => {
          if (held?.over) {
            if (held.verdict?.ok) onMoveRequest({ slot: held.slot, from: held.from, to: held.over })
            else onMoveBlocked?.({ slot: held.slot, from: held.from, to: held.over, reason: held.verdict?.reason })
          }
          return null
        }),
      /** Alt + arrow: the same request, one cell at a time, from the keyboard. */
      onStep: ({ slot, from, step }) => {
        const di = DAYS.indexOf(from.day)
        const pi = rows.findIndex((r) => Number(r.n) === Number(from.period))
        const day = DAYS[di + step[0]]
        const row = rows[pi + step[1]]
        if (day === undefined || !row) {
          onMoveBlocked?.({ slot, from, to: null, reason: 'There is no cell that way — it is the edge of the week.' })
          return
        }
        const to = { day, period: row.n }
        const verdict = verdictFor({ slot, from }, to)
        if (verdict?.ok) onMoveRequest({ slot, from, to })
        else onMoveBlocked?.({ slot, from, to, reason: verdict?.reason })
      },
    }
  }, [editable, readOnly, onMoveRequest, onMoveBlocked, drag, cellAt, verdictFor, rows])

  if (!slots.length && !editable) {
    return (
      <div className="board">
        <EmptyState icon={CalendarIcon} title={emptyTitle} hint={emptyHint} />
      </div>
    )
  }

  const cell = {
    mode,
    liveDay,
    livePeriod,
    editable: editable && !readOnly,
    onClick: onCellClick,
    showClass,
  }

  return (
    <>
      {dragApi.enabled ? (
        /* One line, where the gesture is available and nowhere else. The phone
           agenda below has no cells to drop into, and a reader on a touch device
           gets the editor instead — so neither is told about a drag it cannot
           make. */
        <p className="meta mb-2">
          Drag a period to another cell to move it, or focus one and hold Alt with an arrow key. Nothing is
          written until the move is confirmed.
        </p>
      ) : null}
      <div className="hidden lg:block">
        <DesktopBoard slots={slots} byCell={byCell} rows={rows} gaps={gaps} drag={dragApi} {...cell} />
      </div>
      <div className="lg:hidden">
        <MobileAgenda slots={slots} byCell={byCell} rows={rows} gaps={gaps} liveDay={liveDay} {...cell} />
      </div>
    </>
  )
}


/**
 * Live Now / Up Next, shared by the teacher and student overviews.
 *
 * It used to work out the day, the running bell and the next bell itself, from
 * whichever list it was handed: `DAYS[(now.getDay() + 6) % 7]` is `undefined` on
 * a Sunday, "now" fell back to the day's first bell and "next" fell back to
 * 23:59, so a finished day printed "Between periods — 10:20 am, the next period
 * is at 11:20 am" beside "Last period of the day." Everything now comes from one
 * plan (`lib/schoolClock`), whose states are mutually exclusive, and every time
 * is the one on *this* row's own bell schedule.
 */
/* A period the office withdrew keeps its own word: it is not "completed", and
   calling it "upcoming" would send someone to a room where nothing happens. */
const CANCELLED_STATE = { label: 'Cancelled', pill: 'pill-danger', mod: 'is-cancelled' }

/**
 * Today's timetable, drawn the way the reference draws it: one row per period,
 * each with its own time gutter and the state the school clock gives it.
 *
 * A cancelled period stays in the list. A row that disappears is a row nobody
 * can tell was withdrawn, and the office withdrawing a period is exactly the
 * kind of change a reader has to be able to see.
 *
 * `rows` takes an already-shaped day — the student board builds its own rows,
 * complete with cover and cancellation records. Without it the list is derived
 * from raw slots against `plan`, which is what a teacher or an administrator
 * has to hand.
 */
export function DayRows({
  slots = [],
  rows,
  plan,
  title = "Today's timetable",
  sub,
  showClass = false,
  /* A teacher reading their own day does not need their own name on every row;
     a student or an administrator does need to know who holds the period. */
  showTeacher = true,
  right,
  action,
  actionTo,
  emptyTitle,
  emptyHint,
}) {
  const day = plan
  const list = useMemo(() => {
    if (Array.isArray(rows)) return rows
    /* A closed day lists nothing: a holiday or a weekly off still has a weekday,
       and the board still holds rows for it, but nothing runs. */
    if (!plan?.runs) return []
    return sortChronologically((slots || []).filter((s) => s.day === plan.dayName), { at: plan.dateKey }).map((s) => {
      const w = slotWindow(s)
      return {
        id: s.id,
        slot: s,
        periodLabel: w.label,
        time: w.time,
        durationMinutes: w.durationMinutes,
        subject: s.subject || '',
        /* A teacher's own day list arrives pre-marked with `isCover`; a raw
           board row carries `is_substitution`. Both mean the same thing, and in
           both cases the name worth printing is the colleague being covered for. */
        teacher: s.is_substitution || s.isCover
          ? `covering for ${s.absent_teacher_name || s.teacher_name || 'a colleague'}`
          : s.teacher_name || '',
        room: s.room || '',
        classSection: s.class_section || '',
        covered: Boolean(s.is_substitution || s.isCover),
        cancelled: Boolean(s.is_cancelled),
        state: slotStateOf(s, plan),
      }
    })
  }, [rows, slots, plan])

  /* One honest sentence about the day, in the card's own head: what the clock
     says right now, and what that costs or leaves. A bell can be running
     school-wide while this reader has nothing in it, and that is a free period —
     never a class they do not have. */
  const liveRow = list.find((r) => !r.cancelled && r.state === SLOT_STATE.LIVE) || null
  const status = !day
    ? null
    : liveRow
      ? {
          tone: 'brand',
          headline: `Live now${day.current ? ` · ${periodName(day.current)}` : ''}`,
          detail: `${liveRow.subject}${showClass && liveRow.classSection ? ` · ${liveRow.classSection}` : ''} · ${durationLabel(day.minutesLeft)} left`,
        }
      : day.state === DAY_STATE.IN_PROGRESS
        ? {
            tone: 'neutral',
            headline: 'Live now · free period',
            detail: `A bell is running school-wide${day.current ? ` (${periodName(day.current)})` : ''}, and nothing of yours is scheduled inside it.`,
          }
        : { tone: 'neutral', ...planSummaryOf(day, list.map((r) => r.slot || r)) }

  const held = list.filter((r) => !r.cancelled)
  const done = held.filter((r) => r.state === SLOT_STATE.COMPLETED).length
  const live = held.find((r) => r.state === SLOT_STATE.LIVE) || null
  const toCome = held.filter((r) => r.state === SLOT_STATE.UPCOMING).length
  const cancelled = list.length - held.length
  const line = sub || `${list.length} period${list.length === 1 ? '' : 's'} published${
    plan?.dayName ? ` for ${plan.dayName}${plan.dateKey ? ` ${formatKey(plan.dateKey)}` : ''}` : ''
  } · ${done} completed · ${live ? '1 running' : 'nothing running'} · ${toCome} to come${
    cancelled ? ` · ${cancelled} cancelled by the office` : ''
  }`

  return (
    <div className="card min-w-0">
      <CardHead
        title={title}
        sub={line}
        icon={CalendarIcon}
        right={right}
        action={action}
        actionTo={actionTo}
      />
      {status ? (
        <div className="px-4 pb-3">
          <div className="card-flat px-3 py-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0" data-tone={status.tone}>
            <span className="dot shrink-0" data-tone={status.tone} aria-hidden />
            <span className="text-2xs font-bold t1 shrink-0">{status.headline}</span>
            {status.detail ? (
              <span className="text-2xs t3 min-w-0" title={status.detail}>
                {status.detail}
              </span>
            ) : null}
            {status.next ? (
              <span className="text-2xs t3 min-w-0 ml-auto shrink-0">{status.next}</span>
            ) : null}
          </div>
        </div>
      ) : null}
      {list.length ? (
        <ul className="list-none m-0 p-0 px-4 pb-4 space-y-1.5">
          {list.map((r) => {
            const st = r.cancelled ? CANCELLED_STATE : SLOT_STATE_META[r.state] || SLOT_STATE_META[SLOT_STATE.UPCOMING]
            const parts = (room) => [
              r.periodLabel,
              showClass && r.classSection ? r.classSection : '',
              room,
              showTeacher ? r.teacher || 'no teacher assigned' : '',
            ]
              .filter(Boolean)
              .join(' · ')
            /* The row shortens a room name so the line survives a narrow card;
               the tooltip keeps the name the office actually wrote. */
            const meta = parts(r.room ? `Room ${roomShort(r.room)}` : 'no room assigned')
            const metaFull = parts(r.room ? `Room ${r.room}` : 'no room assigned')
            return (
              <li
                key={r.id}
                className={cx('day-row', st.mod)}
                title={`${r.periodLabel} ${r.time} · ${r.subject} · ${metaFull}${
                  r.cancelled ? ' · cancelled by the office' : r.state === SLOT_STATE.LIVE && plan?.minutesLeft ? ` · ${durationLabel(plan.minutesLeft)} left` : ''
                }`}
              >
                {/* The gutter carries the whole window, not just the bell: two
                    periods that start alike but run differently must not read
                    alike. */}
                <span className="shrink-0 w-[86px] pt-0.5">
                  <span className="num text-2xs t2 block leading-tight">{r.time}</span>
                  <span className="meta block leading-tight">{durationLabel(r.durationMinutes)}</span>
                </span>
                <span className="dot shrink-0 mt-1.5" data-tone={r.cancelled ? 'danger' : subjectTone(r.subject)} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold t1 truncate" title={r.subject}>
                    {r.subject}
                  </p>
                  <p className="text-2xs t3 truncate" title={metaFull}>
                    {meta}
                  </p>
                </div>
                {r.covered ? (
                  <ArrowRightLeft
                    size={13}
                    className="text-[color:var(--color-accent-ink)] shrink-0 mt-1"
                    aria-label="you are covering this period"
                  />
                ) : null}
                {r.state === SLOT_STATE.LIVE && !r.cancelled && plan?.minutesLeft ? (
                  <span className="pill pill-brand shrink-0 hidden sm:inline">{durationLabel(plan.minutesLeft)} left</span>
                ) : null}
                <span className={cx('pill shrink-0', st.pill)}>{st.label}</span>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="px-4 pb-4">
          <EmptyState
            icon={CalendarIcon}
            title={emptyTitle || status?.headline || (day?.runs ? `Nothing published for ${day.dayName}` : `Nothing runs on ${day?.dayName || 'this day'}`)}
            hint={
              emptyHint ||
              [status?.detail, status?.next].filter(Boolean).join(' ') ||
              'The office has published no period for today.'
            }
          />
        </div>
      )}
    </div>
  )
}

/** Where one of the reader's own rows sits against the clock. */
function slotStateOf(slot, day) {
  if (!day.runs || slot.day !== day.dayName) return SLOT_STATE.NOT_TODAY
  const w = slotWindow(slot)
  if (w.startMinutes === null) return SLOT_STATE.UPCOMING
  if (day.minutes >= w.endMinutes) return SLOT_STATE.COMPLETED
  if (day.minutes >= w.startMinutes) return SLOT_STATE.LIVE
  return SLOT_STATE.UPCOMING
}

/**
 * The three sentences this card may say when nothing of the reader's is running.
 * Each state has exactly one, so the rail can never claim a next bell that does
 * not exist and never call a finished day "between periods".
 */
function planSummaryOf(day, mine) {
  const nextDay = day.nextOccurrence && !day.nextOccurrence.today
    ? `${day.nextOccurrence.dayName} ${formatKey(day.nextOccurrence.dateKey)}`
    : ''
  switch (day.state) {
    case DAY_STATE.HOLIDAY:
      return {
        headline: day.holiday?.title || 'School holiday',
        detail: `${day.dayName} ${formatKey(day.dateKey)} is a school holiday — no period runs${nextDay ? `, and the next school day is ${nextDay}` : ''}.`,
        next: `Nothing runs on ${day.dayName}. ${nextDay ? `The next school day is ${nextDay}.` : ''}`.trim(),
      }
    case DAY_STATE.WEEKLY_OFF:
      return {
        headline: `${day.dayName} is not a school day`,
        detail: nextDay ? `The school runs again on ${nextDay}, first bell at ${day.first?.start || '—'}.` : 'No further school day is configured.',
        next: nextDay ? `Your next period is on ${nextDay}.` : 'No further school day is configured.',
      }
    case DAY_STATE.NO_SCHEDULE:
      return {
        headline: 'No bell schedule',
        detail: `${day.dayName} has no periods configured, so there is nothing to be in or between.`,
        next: 'No bell schedule is configured for these classes.',
      }
    case DAY_STATE.BEFORE_SCHOOL:
      return {
        headline: 'Before the first bell',
        detail: `${day.dayName} starts at ${day.first?.start || '—'} (${periodName(day.first)})${
          day.nextOccurrence ? ` — in ${durationLabel(day.nextOccurrence.startsIn)}` : ''
        }${mine.length ? `. You have ${mine.length} period${mine.length === 1 ? '' : 's'} today, the first at ${slotWindow(mine[0]).start}.` : '.'}`,
        next: mine.length ? `Your first period is at ${slotWindow(mine[0]).start} (${slotWindow(mine[0]).label}).` : 'You have no period today.',
      }
    case DAY_STATE.BETWEEN_PERIODS:
      return {
        headline: day.interlude ? day.interlude.label : 'Between periods',
        detail: `${day.previousToday ? `${periodName(day.previousToday)} ended at ${day.previousToday.end}` : 'No bell has rung yet'}${
          day.nextToday ? ` · ${periodName(day.nextToday)} starts at ${day.nextToday.start} (in ${durationLabel(toMinutes(day.nextToday.start) - day.minutes)})` : ''
        }${mine.length && !upcomingOf(mine, day).length ? '. Nothing of yours is left today.' : '.'}`,
        next: upcomingOf(mine, day).length
          ? ''
          : mine.length
            ? 'That was your last period today.'
            : 'You have no period today.',
      }
    case DAY_STATE.AFTER_SCHOOL:
    default:
      return {
        headline: mine.length ? 'Nothing left today' : 'No periods today',
        detail: `${day.dayName} finished at ${day.last?.end || '—'}${nextDay ? ` · the next school day is ${nextDay}` : ''}.`,
        next: mine.length ? `That was the last bell of ${day.dayName}${nextDay ? ` — you are back on ${nextDay}` : ''}.` : `You have no period on ${day.dayName}.`,
      }
  }
}

const upcomingOf = (mine, day) => mine.filter((s) => slotStateOf(s, day) === SLOT_STATE.UPCOMING)

/** Legend explaining the colour coding and the substitute marker. */
export function BoardLegend({ subjects = [], className }) {
  if (!subjects.length) return null
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className || ''}`}>
      {subjects.map((s) => (
        <Chip key={s} tone={subjectTone(s)}>
          {subjectShort(s)}
        </Chip>
      ))}
    </div>
  )
}

export default TimetableBoard
