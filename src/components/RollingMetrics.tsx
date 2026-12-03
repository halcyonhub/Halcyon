import { memo, useMemo } from "react";
import NumberFlow, { NumberFlowGroup, type Format } from "@number-flow/react";
import { tickerFlowTimings } from "../lib/motion";
import { computeLiveRuntimeEntry, useLiveSecondClock } from "../lib/liveStores";
import { useVisualPrefs } from "../lib/preferences";
import type { GameRuntimeEntry } from "../lib/tauri";
import { cn } from "../lib/utils";

const TICKER_FORMAT_PLAIN = { useGrouping: false } as const;
const TICKER_FORMAT_TWO_DIGIT = {
  minimumIntegerDigits: 2,
  useGrouping: false,
} as const;
const TICKER_CLOCK_SIXTY_DIGITS = { 1: { max: 5 } } as const;

type CounterSegment =
  | {
      kind: "number";
      key: string;
      num: number;
      prefix?: string;
      minDigits: number;
      isBase60: boolean;
    }
  | {
      kind: "text";
      key: string;
      text: string;
    };

function parseCounterSegments(value: string): CounterSegment[] {
  const tokens = value.match(/\d+|[^\d]+/g) ?? [value];
  const segments: CounterSegment[] = [];
  let numIndex = 0;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const next = tokens[i + 1];

    // Attach bare ":" directly as a NumberFlow prefix on the following numeric segment
    // so HH:MM:SS renders flush with zero extra spacing around colons.
    if (token === ":" && next !== undefined && /^\d+$/.test(next)) {
      continue;
    }

    if (/^\d+$/.test(token)) {
      const prev = tokens[i - 1];
      const precededByColon = prev === ":";
      const followedByColon = next === ":";
      const isClockSegment = precededByColon || followedByColon;
      const num = Number(token);
      const minDigits =
        token.length > 1 && token.startsWith("0")
          ? token.length
          : isClockSegment
            ? Math.max(2, token.length)
            : 1;

      segments.push({
        kind: "number",
        key: `n-${numIndex++}`,
        num,
        prefix: precededByColon ? ":" : undefined,
        minDigits,
        isBase60: precededByColon && num <= 59,
      });
    } else {
      segments.push({
        kind: "text",
        key: `t-${i}`,
        text: token,
      });
    }
  }

  return segments;
}

/**
 * Universal rolling text/clock counter (HH:MM:SS, 14h 22m, 5d 04h, plain numbers).
 * Uses a single synchronized NumberFlowGroup with tight prefix=":" colons and
 * base-60 digit caps on minutes/seconds.
 */
export const RollingCounter = memo(function RollingCounter({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const { enableAnimations, enableRollingNumbers } = useVisualPrefs();
  const shouldRoll = enableAnimations && enableRollingNumbers;
  const segments = useMemo(() => parseCounterSegments(value), [value]);

  return (
    <span
      className={cn("tabular-nums-ui inline-flex items-baseline", className)}
      aria-label={value}
    >
      <span aria-hidden="true" className="inline-flex items-baseline">
        <NumberFlowGroup>
          {segments.map((seg) => {
            if (seg.kind === "text") {
              return (
                <span key={seg.key} className="whitespace-pre">
                  {seg.text}
                </span>
              );
            }
            const format =
              seg.minDigits === 1
                ? TICKER_FORMAT_PLAIN
                : seg.minDigits === 2
                  ? TICKER_FORMAT_TWO_DIGIT
                  : { minimumIntegerDigits: seg.minDigits, useGrouping: false };

            return (
              <NumberFlow
                key={seg.key}
                value={seg.num}
                prefix={seg.prefix}
                format={format}
                digits={seg.isBase60 ? TICKER_CLOCK_SIXTY_DIGITS : undefined}
                animated={shouldRoll}
                respectMotionPreference
                {...tickerFlowTimings}
              />
            );
          })}
        </NumberFlowGroup>
      </span>
    </span>
  );
});

/**
 * Universal single rolling numeric readout backed by tickerFlowTimings.
 */
export const RollingValue = memo(function RollingValue({
  value,
  format,
  prefix,
  suffix,
  className,
  animated: animatedProp,
}: {
  value: number;
  format?: Format;
  prefix?: string;
  suffix?: string;
  className?: string;
  animated?: boolean;
}) {
  const { enableAnimations, enableRollingNumbers } = useVisualPrefs();
  const shouldRoll = enableAnimations && enableRollingNumbers;
  const animated = (animatedProp ?? true) && shouldRoll;

  return (
    <NumberFlow
      value={value}
      format={format}
      prefix={prefix}
      suffix={suffix}
      animated={animated}
      respectMotionPreference
      className={cn("tabular-nums-ui", className)}
      {...tickerFlowTimings}
    />
  );
});

/**
 * Universal rolling fraction readout (e.g. 200/200, 4/4, 180/240).
 * Animates the current value via tickerFlowTimings while keeping the denominator
 * cleanly styled inside a synchronized NumberFlowGroup so digits never collide.
 */
export const RollingFraction = memo(function RollingFraction({
  current,
  max,
  className,
  currentClassName,
  maxClassName,
  animated: animatedProp,
}: {
  current: number;
  max: number;
  className?: string;
  currentClassName?: string;
  maxClassName?: string;
  animated?: boolean;
}) {
  const { enableAnimations, enableRollingNumbers } = useVisualPrefs();
  const shouldRoll = enableAnimations && enableRollingNumbers;
  const animated = (animatedProp ?? true) && shouldRoll;

  return (
    <span
      className={cn("tabular-nums-ui inline-flex items-baseline", className)}
    >
      <NumberFlowGroup>
        <NumberFlow
          value={current}
          animated={animated}
          respectMotionPreference
          className={currentClassName}
          {...tickerFlowTimings}
        />
        <span
          className={cn(
            "font-normal text-[var(--text-subtle)] whitespace-nowrap",
            maxClassName
          )}
        >
          /{max}
        </span>
      </NumberFlowGroup>
    </span>
  );
});

/**
 * Universal rolling playtime readout (0m, < 1m, 42m, 3h 15m, 14.2 hrs).
 */
export const RollingPlaytime = memo(function RollingPlaytime({
  seconds,
  animated: animatedProp,
  className,
}: {
  seconds?: number | null;
  animated?: boolean;
  className?: string;
}) {
  const { enableAnimations, enableRollingNumbers } = useVisualPrefs();
  const shouldRoll = enableAnimations && enableRollingNumbers;
  const animated = (animatedProp ?? true) && shouldRoll;

  if (!seconds || seconds <= 0 || Number.isNaN(seconds)) {
    return (
      <NumberFlow
        value={0}
        suffix="m"
        animated={animated}
        respectMotionPreference
        className={cn("tabular-nums-ui", className)}
        {...tickerFlowTimings}
      />
    );
  }
  const total = Math.floor(seconds);
  if (total < 60) {
    return <span className={cn("tabular-nums-ui", className)}>{"< 1m"}</span>;
  }
  if (total < 3600) {
    return (
      <NumberFlow
        value={Math.floor(total / 60)}
        suffix="m"
        animated={animated}
        respectMotionPreference
        className={cn("tabular-nums-ui", className)}
        {...tickerFlowTimings}
      />
    );
  }
  const hrs = total / 3600;
  if (hrs < 10) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return (
      <span
        className={cn("inline-flex items-baseline gap-1 tabular-nums-ui", className)}
      >
        <NumberFlowGroup>
          <NumberFlow
            value={h}
            suffix="h"
            animated={animated}
            respectMotionPreference
            {...tickerFlowTimings}
          />
          {m > 0 && (
            <NumberFlow
              value={m}
              suffix="m"
              animated={animated}
              respectMotionPreference
              {...tickerFlowTimings}
            />
          )}
        </NumberFlowGroup>
      </span>
    );
  }
  return (
    <NumberFlow
      value={Number(hrs.toFixed(1))}
      format={{ minimumFractionDigits: 1, maximumFractionDigits: 1 }}
      suffix=" hrs"
      animated={animated}
      respectMotionPreference
      className={cn("tabular-nums-ui", className)}
      {...tickerFlowTimings}
    />
  );
});

/**
 * Isolated 1-second live session clock (05:11 or 1:05:11).
 * Subscribes to useLiveSecondClock internally so parent views never re-render
 * every second. Uses tight zero-space ":" prefixes and tickerFlowTimings.
 */
export const LiveSessionClock = memo(function LiveSessionClock({
  entry,
  runtimeSyncedAtMs,
  prefix,
  className,
}: {
  entry: GameRuntimeEntry | null | undefined;
  runtimeSyncedAtMs: number;
  prefix?: string;
  className?: string;
}) {
  const { enableAnimations, enableRollingNumbers } = useVisualPrefs();
  const shouldRoll = enableAnimations && enableRollingNumbers;
  const isRunning = Boolean(entry?.running);
  const nowMs = useLiveSecondClock(isRunning);
  const live = computeLiveRuntimeEntry(
    entry ?? undefined,
    runtimeSyncedAtMs,
    nowMs
  );
  const total = Math.max(0, Math.floor(live?.current_session_secs ?? 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;

  return (
    <span
      className={cn("inline-flex items-baseline gap-0 tabular-nums-ui", className)}
    >
      {prefix ? <span className="whitespace-pre">{prefix}</span> : null}
      <NumberFlowGroup>
        {h > 0 && (
          <NumberFlow
            value={h}
            format={TICKER_FORMAT_PLAIN}
            animated={shouldRoll}
            respectMotionPreference
            {...tickerFlowTimings}
          />
        )}
        <NumberFlow
          prefix={h > 0 ? ":" : undefined}
          value={m}
          digits={TICKER_CLOCK_SIXTY_DIGITS}
          format={TICKER_FORMAT_TWO_DIGIT}
          animated={shouldRoll}
          respectMotionPreference
          {...tickerFlowTimings}
        />
        <NumberFlow
          prefix=":"
          value={s}
          digits={TICKER_CLOCK_SIXTY_DIGITS}
          format={TICKER_FORMAT_TWO_DIGIT}
          animated={shouldRoll}
          respectMotionPreference
          {...tickerFlowTimings}
        />
      </NumberFlowGroup>
    </span>
  );
});
