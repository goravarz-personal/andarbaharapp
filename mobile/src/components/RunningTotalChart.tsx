import React, { useState } from 'react';
import { Platform, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { Money } from './index';
import { formatMoney } from '../utils/money';
import { formatDate } from '../utils/date';
import { niceTicks } from '../utils/trends';
import { colors, font, spacing } from '../theme';
import type { GroupNightStats } from '../api/types';

const HEIGHT = 200;
const TOP = 10;
const BOTTOM = 10;
const RIGHT = 10;
/** Browsers draw SVG text in a serif unless told otherwise. */
const AXIS_FONT = Platform.OS === 'web' ? 'system-ui, -apple-system, Roboto, sans-serif' : undefined;

/** 1,500 or 15K - an axis has no room for more. */
function tickLabel(paise: number, compact: boolean): string {
  if (!compact || paise === 0) return formatMoney(paise);
  return `${paise < 0 ? '-' : ''}₹${Math.abs(paise) / 100_000}K`;
}

/**
 * One player's total after each night, with everyone else in grey behind it
 * for scale. Touch or drag across it to read off a night.
 *
 * Nights are evenly spaced rather than laid out by date: what matters is what
 * each one did to the total, not how long the group went without playing.
 */
export function RunningTotalChart({
  userId,
  name,
  nights,
  line,
  others,
}: {
  userId: string;
  name: string;
  /** Oldest first, one for every point on the lines. */
  nights: GroupNightStats[];
  line: number[];
  others: number[][];
}) {
  const [width, setWidth] = useState(0);
  const [touched, setTouched] = useState<number | null>(null);

  const last = nights.length - 1;
  const index = Math.min(touched ?? last, last);
  const night = nights[index];
  const total = line[index] ?? 0;
  const change = total - (line[index - 1] ?? 0);
  const played = night?.results.some((result) => result.userId === userId);

  const everything = [line, ...others].flat();
  const ticks = niceTicks(Math.min(...everything), Math.max(...everything));
  const low = ticks[0] ?? 0;
  const high = ticks[ticks.length - 1] ?? 1;
  const compact = Math.max(-low, high) >= 1_000_000;
  const left = 12 + Math.max(...ticks.map((tick) => tickLabel(tick, compact).length)) * 6.5;

  // Everyone starts from nothing, so the first night has somewhere to come from.
  const step = (width - left - RIGHT) / nights.length;
  const x = (point: number) => left + (point + 1) * step;
  const y = (value: number) => TOP + ((high - value) / (high - low)) * (HEIGHT - TOP - BOTTOM);
  const path = (values: number[]) =>
    `M${x(-1)},${y(0)}` + values.map((value, point) => `L${x(point)},${y(value)}`).join('');

  function read(event: GestureResponderEvent) {
    const point = Math.round((event.nativeEvent.locationX - left) / step) - 1;
    setTouched(Math.max(0, Math.min(last, point)));
  }

  return (
    <View>
      <View style={styles.readout}>
        <View style={styles.readoutText}>
          <Text style={styles.name} numberOfLines={1}>{name}</Text>
          <Text style={styles.meta}>
            {night ? `After ${formatDate(night.playedOn)}` : ''}
          </Text>
        </View>
        <View style={styles.readoutValue}>
          <Money value={total} signed size="title" />
          <Text style={styles.meta}>
            {played ? `${formatMoney(change, { signed: change > 0 })} that night` : 'Did not play'}
          </Text>
        </View>
      </View>

      <View
        style={styles.plot}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${name}'s running total over ${nights.length} nights, now ${formatMoney(line[last] ?? 0)}`}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            {ticks.map((tick) => (
              <React.Fragment key={tick}>
                <Line
                  x1={left}
                  x2={width - RIGHT}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke={tick === 0 ? colors.inkFaint : colors.line}
                  strokeWidth={1}
                />
                <SvgText
                  x={left - 8}
                  y={y(tick) + 4}
                  fontSize={11}
                  fontFamily={AXIS_FONT}
                  fill={colors.inkMuted}
                  textAnchor="end"
                >
                  {tickLabel(tick, compact)}
                </SvgText>
              </React.Fragment>
            ))}
            {others.map((values, key) => (
              <Path key={key} d={path(values)} stroke={colors.lineStrong} strokeWidth={1.5} fill="none" />
            ))}
            <Line
              x1={x(index)}
              x2={x(index)}
              y1={TOP}
              y2={HEIGHT - BOTTOM}
              stroke={colors.inkFaint}
              strokeWidth={1}
            />
            <Path
              d={path(line)}
              stroke={colors.felt}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
            />
            <Circle
              cx={x(index)}
              cy={y(total)}
              r={5}
              fill={colors.felt}
              stroke={colors.surface}
              strokeWidth={2}
            />
          </Svg>
        ) : null}
        {/* On top of the drawing, so a touch is always measured from here. */}
        <View
          style={StyleSheet.absoluteFill}
          onStartShouldSetResponder={() => true}
          onResponderGrant={read}
          onResponderMove={read}
        />
      </View>

      <View style={[styles.dates, { paddingLeft: left }]}>
        <Text style={styles.meta}>{nights[0] ? formatDate(nights[0].playedOn) : ''}</Text>
        {last > 0 && nights[last] ? (
          <Text style={styles.meta}>{formatDate(nights[last].playedOn)}</Text>
        ) : null}
      </View>
      <Text style={styles.hint}>
        {others.length > 0 ? 'Everyone else is in grey. ' : ''}Touch the chart to see a night.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  readout: { flexDirection: 'row', gap: spacing(3) },
  readoutText: { flex: 1 },
  readoutValue: { alignItems: 'flex-end' },
  name: { ...font.heading, color: colors.ink },
  meta: { ...font.small, color: colors.inkMuted },
  plot: { height: HEIGHT, marginTop: spacing(3) },
  dates: { flexDirection: 'row', justifyContent: 'space-between', paddingRight: RIGHT },
  hint: { ...font.small, color: colors.inkMuted, marginTop: spacing(2.5) },
});
