'use client';
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Icon } from '@/components/welcome/icons';
import { FEATURE_TILES, STAGE_COPY, type FeatureTile } from './auth-content';

interface Point {
  x: number;
  y: number;
}
interface Sample extends Point {
  t: number;
}
interface DragState {
  id: string;
  offset: Point;
  samples: Sample[];
}

const FRICTION = 0.94;
const BOUNCE = 0.55;
const MIN_SPEED = 0.2;
const SAMPLE_WINDOW_MS = 100;

function initialPositions(): Record<string, Point> {
  return Object.fromEntries(FEATURE_TILES.map((tile) => [tile.id, { x: tile.x, y: tile.y }]));
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function TileMarker({ marker }: { marker: FeatureTile['marker'] }) {
  switch (marker.kind) {
    case 'dot':
      return <span className="au-tile-dot" style={{ background: marker.color }} />;
    case 'dots':
      return (
        <span className="au-tile-dots">
          {marker.colors.map((color) => (
            <span key={color} style={{ background: color }} />
          ))}
        </span>
      );
    case 'badge':
      return (
        <span
          className="au-tile-badge"
          style={{
            background: marker.color,
            borderRadius: marker.radius,
            width: marker.size,
            height: marker.size,
          }}
        >
          {marker.text}
        </span>
      );
    case 'core':
      return (
        <span className="au-tile-core-icon">
          <Icon name="fileText" size={14} strokeWidth={1.6} />
        </span>
      );
  }
}

/**
 * The "grab, toss & stack" playground from the design. Tiles can be dragged,
 * thrown (they glide and bounce off the stage edges), and put back with Re-stack.
 * It is decorative, so the tiles are hidden from assistive technology.
 */
export function FeatureTiles() {
  const stageRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<DragState | null>(null);
  const frame = useRef<number | null>(null);
  const restackTimer = useRef<number | null>(null);
  const [positions, setPositions] = useState(initialPositions);
  const [order, setOrder] = useState(() => FEATURE_TILES.map((tile) => tile.id));
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [restacking, setRestacking] = useState(false);

  const stopMotion = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
  }, []);

  useEffect(
    () => () => {
      stopMotion();
      if (restackTimer.current !== null) window.clearTimeout(restackTimer.current);
    },
    [stopMotion],
  );

  const bounds = useCallback((id: string) => {
    const stage = stageRef.current;
    const tile = tileRefs.current.get(id);
    if (!stage || !tile) return { maxX: 0, maxY: 0 };
    return {
      maxX: Math.max(0, stage.clientWidth - tile.offsetWidth),
      maxY: Math.max(0, stage.clientHeight - tile.offsetHeight),
    };
  }, []);

  const toss = useCallback(
    (id: string, start: Point, velocity: Point) => {
      const { maxX, maxY } = bounds(id);
      let { x, y } = start;
      let { x: vx, y: vy } = velocity;
      const step = () => {
        x += vx;
        y += vy;
        if (x < 0 || x > maxX) {
          x = Math.min(Math.max(x, 0), maxX);
          vx = -vx * BOUNCE;
        }
        if (y < 0 || y > maxY) {
          y = Math.min(Math.max(y, 0), maxY);
          vy = -vy * BOUNCE;
        }
        vx *= FRICTION;
        vy *= FRICTION;
        setPositions((current) => ({ ...current, [id]: { x, y } }));
        frame.current =
          Math.abs(vx) > MIN_SPEED || Math.abs(vy) > MIN_SPEED ? requestAnimationFrame(step) : null;
      };
      frame.current = requestAnimationFrame(step);
    },
    [bounds],
  );

  function pointFor(event: PointerEvent<HTMLDivElement>): Point | null {
    const stage = stageRef.current?.getBoundingClientRect();
    return stage ? { x: event.clientX - stage.left, y: event.clientY - stage.top } : null;
  }

  function onPointerDown(id: string, event: PointerEvent<HTMLDivElement>) {
    const point = pointFor(event);
    const position = positions[id];
    if (!point || !position || event.button !== 0) return;
    stopMotion();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id,
      offset: { x: point.x - position.x, y: point.y - position.y },
      samples: [{ ...point, t: event.timeStamp }],
    };
    setDraggingId(id);
    setOrder((current) => [...current.filter((item) => item !== id), id]);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    const point = pointFor(event);
    if (!state || !point) return;
    const { maxX, maxY } = bounds(state.id);
    const next = {
      x: Math.min(Math.max(point.x - state.offset.x, 0), maxX),
      y: Math.min(Math.max(point.y - state.offset.y, 0), maxY),
    };
    state.samples = [
      ...state.samples.filter((sample) => event.timeStamp - sample.t < SAMPLE_WINDOW_MS),
      { ...point, t: event.timeStamp },
    ];
    setPositions((current) => ({ ...current, [state.id]: next }));
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    drag.current = null;
    setDraggingId(null);
    if (!state || prefersReducedMotion()) return;
    const first = state.samples[0];
    const last = state.samples.at(-1);
    const position = positions[state.id];
    if (!first || !last || !position || last.t - first.t <= 0) return;
    if (event.timeStamp - last.t > SAMPLE_WINDOW_MS) return;
    const perFrame = 16 / (last.t - first.t);
    toss(state.id, position, {
      x: (last.x - first.x) * perFrame,
      y: (last.y - first.y) * perFrame,
    });
  }

  function restack() {
    stopMotion();
    setRestacking(true);
    setPositions(initialPositions());
    setOrder(FEATURE_TILES.map((tile) => tile.id));
    if (restackTimer.current !== null) window.clearTimeout(restackTimer.current);
    restackTimer.current = window.setTimeout(() => setRestacking(false), 650);
  }

  return (
    <div className="au-playground">
      <p className="au-hint">
        <Icon name="move" size={14} />
        {STAGE_COPY.dragHint}
      </p>
      <button type="button" className="au-restack" onClick={restack}>
        <Icon name="rotateCcw" size={10} strokeWidth={2.4} />
        {STAGE_COPY.restack}
      </button>
      <div
        ref={stageRef}
        className={`au-tiles${restacking ? ' is-restacking' : ''}`}
        aria-hidden="true"
      >
        {FEATURE_TILES.map((tile) => {
          const position = positions[tile.id] ?? tile;
          return (
            <div
              key={tile.id}
              ref={(node) => {
                if (node) tileRefs.current.set(tile.id, node);
                else tileRefs.current.delete(tile.id);
              }}
              className={`au-tile au-tile--${tile.tone}${draggingId === tile.id ? ' is-dragging' : ''}`}
              style={{
                transform: `translate(${position.x}px, ${position.y}px) rotate(${tile.rotate}deg)`,
                zIndex: order.indexOf(tile.id) + 1,
              }}
              onPointerDown={(event) => onPointerDown(tile.id, event)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              <TileMarker marker={tile.marker} />
              <span>{tile.label}</span>
              {tile.marker.kind === 'core' && <span className="au-tile-core-dot" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
